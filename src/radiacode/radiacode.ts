import {
  BluetoothManager,
  buildCompleteIdentifier
} from '@jupyter-bluetooth-manager/bluetooth';
import { BytesBuffer } from './protocol/bytesBuffer';
import {
  buildRequest,
  chunkRequest,
  concatBytes,
  decodeDataBuf,
  decodeSpectrum,
  encodeSetTime,
  le32,
  parseSpecFormatVersion,
  ResponseAssembler,
  scaleCountRate,
  scaleDose,
  unwrapResponse
} from './protocol/codec';
import {
  COMMAND,
  DataRecord,
  defaultDeviceInfo,
  IDeviceInfo,
  IFirmwareVersion,
  IRareData,
  IRealTimeData,
  ISpectrum,
  RADIACODE_NOTIFY_CHARACTERISTIC_UUID,
  RADIACODE_SERVICE_UUID,
  RADIACODE_WRITE_CHARACTERISTIC_UUID,
  VS,
  VSFR,
  VSFR_FORMATS
} from './protocol/types';

const RESPONSE_TIMEOUT_MS = 10000;
/** Interval between two data buffer polls. */
const POLL_INTERVAL_MS = 1000;
/** Interval between two DEVICE_TIME=0 keepalive writes. */
const KEEPALIVE_INTERVAL_MS = 60000;
/** Minimum firmware version supported by this extension. */
const MIN_FIRMWARE_MAJOR = 4;
const MIN_FIRMWARE_MINOR = 8;

interface IPendingRequest {
  resolve: (response: Uint8Array) => void;
  reject: (error: any) => void;
}

/**
 * A RadiaCode-10x radiation detector connected over Bluetooth Low Energy.
 *
 * The protocol is ported from the Python `radiacode` library
 * (https://github.com/cdump/radiacode): requests are written to the write
 * characteristic in 18-byte chunks, and responses come back as a stream of
 * notifications on the notify characteristic.
 */
export class RadiaCode extends BluetoothManager.Device {
  public deviceInfo: IDeviceInfo;

  private _writeCharacteristic: BluetoothRemoteGATTCharacteristic;
  private _notifyCharacteristic: BluetoothRemoteGATTCharacteristic;
  private _assembler = new ResponseAssembler();
  private _pending: IPendingRequest | null = null;
  private _responseQueue: Uint8Array[] = [];
  private _seq = 0;
  /** Serializes the command/response exchanges. */
  private _executeLock: Promise<any> = Promise.resolve();
  private _specFormatVersion = 0;
  private _pollTimer: any = null;
  private _keepaliveTimer: any = null;

  constructor(native: BluetoothDevice) {
    super(native);
    this.deviceInfo = { ...defaultDeviceInfo };
    this.contextCommands = [
      'jupyter-radiacode:add-radiacode-control-panel',
      'bluetooth-manager:copy-device-id',
      'jupyter-radiacode:disconnect-radiacode'
    ];
    this.isConnected = false;
  }

  /* ---------------------------------------------------------------- */
  /* Connection                                                       */
  /* ---------------------------------------------------------------- */

  async initDevice(): Promise<void> {
    this.connected.connect(async (sender, connected: boolean) => {
      if (connected) {
        this.deviceInfo.connected = true;
        this.isConnected = true;
      }
      this.deviceInfo.identifier = buildCompleteIdentifier(this.native);
    });
    this.disconnected.connect(async (sender, disconnected: boolean) => {
      if (disconnected) {
        this.deviceInfo.connected = false;
        this.isConnected = false;
        this._stopPolling();
        this._responseQueue = [];
        this._failPending(new Error('Bluetooth connection lost'));
      }
    });

    const service = await this.getService(RADIACODE_SERVICE_UUID);
    if (!service) {
      throw new Error('The RadiaCode service is not available on this device.');
    }
    this._writeCharacteristic = await service.getCharacteristic(
      RADIACODE_WRITE_CHARACTERISTIC_UUID
    );
    this._notifyCharacteristic = await service.getCharacteristic(
      RADIACODE_NOTIFY_CHARACTERISTIC_UUID
    );

    this._notifyCharacteristic.addEventListener(
      'characteristicvaluechanged',
      this._onNotification
    );
    await this._notifyCharacteristic.startNotifications();

    await this._initialize();
    this._startPolling();
  }

  /**
   * Device initialization sequence, mirroring the Python library:
   * exchange setup, time sync, firmware check, configuration readout.
   */
  private async _initialize(): Promise<void> {
    // Init the data exchange interface.
    await this.execute(
      COMMAND.SET_EXCHANGE,
      new Uint8Array([0x01, 0xff, 0x12, 0xff])
    );
    // Sync the device clock with the host.
    await this.setLocalTime(new Date());
    await this.writeVSFR(VSFR.DEVICE_TIME, le32(0));

    const version = await this.fwVersion();
    const { major, minor } = version.target;
    if (
      major < MIN_FIRMWARE_MAJOR ||
      (major === MIN_FIRMWARE_MAJOR && minor < MIN_FIRMWARE_MINOR)
    ) {
      throw new Error(
        `Incompatible firmware version ${major}.${minor}, >=${MIN_FIRMWARE_MAJOR}.${MIN_FIRMWARE_MINOR} required.`
      );
    }
    this.deviceInfo.firmwareVersion = `${major}.${minor}`;

    const configuration = await this.configuration();
    this._specFormatVersion = parseSpecFormatVersion(configuration);

    this.deviceInfo.serialNumber = await this.serialNumber();

    // Read the configured display units and feedback settings.
    const [dsUnits, crUnits, useNSvH, soundOn, vibroOn] =
      await this.readVSFRBatch([
        VSFR.DS_UNITS,
        VSFR.CR_UNITS,
        VSFR.USE_nSv_h,
        VSFR.SOUND_ON,
        VSFR.VIBRO_ON
      ]);
    // DS_UNITS selects the Sievert vs Roentgen display family; when Sv is
    // selected, USE_nSv_h selects nSv/h instead of µSv/h. The raw protocol
    // dose values are scaled to the display unit in refresh() (raw × 1e7 =
    // nSv/h, × 1e4 = µSv/h, × 1e6 = µR/h; the device uses a fixed
    // 1 Sv = 100 R conversion).
    this.deviceInfo.doseRateUnit = dsUnits
      ? useNSvH
        ? 'nSv/h'
        : 'µSv/h'
      : 'µR/h';
    this.deviceInfo.countRateUnit = crUnits ? 'cpm' : 'cps';
    this.deviceInfo.soundOn = soundOn;
    this.deviceInfo.vibroOn = vibroOn;

    this.deviceInfo.identifier = buildCompleteIdentifier(this.native);
    this.deviceInfo.error = '';
  }

  dispose(): void {
    this._stopPolling();
    this._responseQueue = [];
    this._failPending(new Error('Device disposed'));
    if (this._notifyCharacteristic) {
      this._notifyCharacteristic.removeEventListener(
        'characteristicvaluechanged',
        this._onNotification
      );
    }
    super.dispose();
  }

  /* ---------------------------------------------------------------- */
  /* Low-level transport                                              */
  /* ---------------------------------------------------------------- */

  private _onNotification = (event: Event): void => {
    const characteristic = event.target as BluetoothRemoteGATTCharacteristic;
    const value = characteristic.value;
    if (!value) {
      return;
    }
    const chunk = new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength
    );
    try {
      const response = this._assembler.feed(chunk);
      if (response !== null) {
        if (this._pending) {
          const pending = this._pending;
          this._pending = null;
          pending.resolve(response);
        } else {
          // No exchange is waiting right now: queue the response so a
          // response arriving in a burst is not lost.
          this._responseQueue.push(response);
        }
      }
    } catch (error) {
      this._failPending(error);
    }
  };

  private _failPending(error: any): void {
    if (this._pending) {
      const pending = this._pending;
      this._pending = null;
      pending.reject(error);
    }
  }

  private async _write(chunk: Uint8Array): Promise<void> {
    const characteristic = this._writeCharacteristic as any;
    if (typeof characteristic.writeValueWithoutResponse === 'function') {
      await characteristic.writeValueWithoutResponse(chunk);
    } else {
      // Fallback for browsers without writeValueWithoutResponse.
      await this._writeCharacteristic.writeValue(chunk);
    }
  }

  /**
   * Execute a low-level protocol command and return the response payload
   * (the 4-byte header echo is verified and stripped).
   *
   * Commands are serialized: only one exchange runs at a time.
   */
  execute(
    command: COMMAND,
    args: Uint8Array = new Uint8Array(0)
  ): Promise<BytesBuffer> {
    const run = this._executeLock.then(() =>
      this._executeLocked(command, args)
    );
    this._executeLock = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async _executeLocked(
    command: COMMAND,
    args: Uint8Array
  ): Promise<BytesBuffer> {
    if (!this.isConnected) {
      throw new Error('The RadiaCode is not connected.');
    }
    const seq = this._seq;
    this._seq = (this._seq + 1) % 32;
    const request = buildRequest(command, seq, args);

    // Drop anything left over from previous exchanges (e.g. stale
    // responses queued by the device from an earlier session).
    this._assembler.reset();
    this._responseQueue = [];
    const deadline = Date.now() + RESPONSE_TIMEOUT_MS;

    // Start waiting before writing, so responses arriving during the
    // write are captured.
    let waiter = this._nextResponse(deadline, command);

    for (const chunk of chunkRequest(request)) {
      await this._write(chunk);
    }

    // Wait for the response echoing our request header. Responses with a
    // different header are stale or crossed (e.g. queued by the device
    // from a previous session): discard them and keep waiting until the
    // deadline.
    while (true) {
      const response = await waiter;
      try {
        return unwrapResponse(response, command, seq);
      } catch (error) {
        console.warn(
          `Discarding unexpected response for command ${command}:`,
          error
        );
        if (Date.now() >= deadline) {
          throw error;
        }
        waiter = this._nextResponse(deadline, command);
      }
    }
  }

  /**
   * Wait for the next complete response, either from the queue of
   * already-received responses or from the next notifications, until
   * the given deadline.
   */
  private _nextResponse(
    deadline: number,
    command: COMMAND
  ): Promise<Uint8Array> {
    const queued = this._responseQueue.shift();
    if (queued) {
      return Promise.resolve(queued);
    }
    return new Promise<Uint8Array>((resolve, reject) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        reject(new Error(`Response timeout for command ${command}`));
        return;
      }
      const timer = setTimeout(() => {
        this._pending = null;
        reject(new Error(`Response timeout for command ${command}`));
      }, remaining);
      this._pending = {
        resolve: response => {
          clearTimeout(timer);
          resolve(response);
        },
        reject: error => {
          clearTimeout(timer);
          reject(error);
        }
      };
    });
  }

  /* ---------------------------------------------------------------- */
  /* High-level protocol commands                                     */
  /* ---------------------------------------------------------------- */

  /** Read a virtual string (RD_VIRT_STRING). */
  async readVS(vs: VS): Promise<BytesBuffer> {
    const r = await this.execute(COMMAND.RD_VIRT_STRING, le32(vs));
    const [retcode, flen] = r.unpack('<II');
    if (retcode !== 1) {
      throw new Error(
        `Read of virtual string ${vs} failed: retcode ${retcode}`
      );
    }
    let payload = r.data();
    // Workaround for a firmware quirk: an extra trailing 0x00 byte.
    if (payload.length === flen + 1 && payload[payload.length - 1] === 0x00) {
      payload = payload.subarray(0, payload.length - 1);
    }
    if (payload.length !== flen) {
      throw new Error(
        `Read of virtual string ${vs}: got ${payload.length} bytes, expected ${flen}`
      );
    }
    return new BytesBuffer(payload);
  }

  /** Write a virtual special-function register (WR_VIRT_SFR). */
  async writeVSFR(
    vsfr: VSFR,
    data: Uint8Array = new Uint8Array(0)
  ): Promise<void> {
    const r = await this.execute(
      COMMAND.WR_VIRT_SFR,
      concatBytes(le32(vsfr), data)
    );
    const [retcode] = r.unpack('<I');
    if (retcode !== 1) {
      throw new Error(`Write of register ${vsfr} failed: retcode ${retcode}`);
    }
  }

  /** Read several registers in one command (RD_VIRT_SFR_BATCH). */
  async readVSFRBatch(vsfrs: VSFR[]): Promise<any[]> {
    if (vsfrs.length === 0) {
      throw new Error('No VSFRs specified');
    }
    const msg = concatBytes(
      le32(vsfrs.length),
      ...vsfrs.map(vsfr => le32(vsfr))
    );
    const r = await this.execute(COMMAND.RD_VIRT_SFR_BATCH, msg);
    const [validFlags] = r.unpack('<I');
    const expectedFlags = (1 << vsfrs.length) - 1;
    if (validFlags !== expectedFlags) {
      throw new Error(
        `Unexpected validity flags reading VSFRs: ${validFlags.toString(2)} != ${expectedFlags.toString(2)}`
      );
    }
    const raw = r.unpack(`<${vsfrs.length}I`);
    return raw.map((value, i) => {
      const format = VSFR_FORMATS[vsfrs[i]] ?? 'I';
      const buffer = new BytesBuffer(le32(value));
      return buffer.unpack(format)[0];
    });
  }

  /** Set the device clock from a host date. */
  async setLocalTime(date: Date): Promise<void> {
    await this.execute(COMMAND.SET_TIME, encodeSetTime(date));
  }

  /** Firmware versions of the bootloader and the target firmware. */
  async fwVersion(): Promise<IFirmwareVersion> {
    const r = await this.execute(COMMAND.GET_VERSION);
    const [bootMinor, bootMajor] = r.unpack('<HH');
    const bootDate = r.unpackString();
    const [targetMinor, targetMajor] = r.unpack('<HH');
    const targetDate = r.unpackString();
    return {
      boot: { major: bootMajor, minor: bootMinor, date: bootDate },
      target: { major: targetMajor, minor: targetMinor, date: targetDate }
    };
  }

  /** The device configuration text (CP1251-encoded key=value lines). */
  async configuration(): Promise<string> {
    const r = await this.readVS(VS.CONFIGURATION);
    return new TextDecoder('windows-1251').decode(r.data());
  }

  /** The device serial number. */
  async serialNumber(): Promise<string> {
    const r = await this.readVS(VS.SERIAL_NUMBER);
    return new TextDecoder('ascii').decode(r.data());
  }

  /** Buffered measurement records (DATA_BUF virtual string). */
  async dataBuf(): Promise<DataRecord[]> {
    const r = await this.readVS(VS.DATA_BUF);
    // Record timestamps are relative to the host wall-clock time at the
    // moment the buffer is read; refresh the base time on every read.
    return decodeDataBuf(r.data(), Date.now());
  }

  /** The current energy spectrum. */
  async spectrum(vs: VS = VS.SPECTRUM): Promise<ISpectrum> {
    const r = await this.readVS(vs);
    return decodeSpectrum(r.data(), this._specFormatVersion);
  }

  /* ---------------------------------------------------------------- */
  /* Device controls                                                  */
  /* ---------------------------------------------------------------- */

  async setDeviceOn(on: boolean): Promise<void> {
    await this.writeVSFR(VSFR.DEVICE_ON, le32(on ? 1 : 0));
  }

  async setSoundOn(on: boolean): Promise<void> {
    await this.writeVSFR(VSFR.SOUND_ON, le32(on ? 1 : 0));
    this.deviceInfo.soundOn = on;
  }

  async setVibroOn(on: boolean): Promise<void> {
    await this.writeVSFR(VSFR.VIBRO_ON, le32(on ? 1 : 0));
    this.deviceInfo.vibroOn = on;
  }

  async setDisplayBrightness(brightness: number): Promise<void> {
    if (brightness < 0 || brightness > 9) {
      throw new Error('Brightness must be between 0 and 9');
    }
    await this.writeVSFR(VSFR.DISP_BRT, le32(brightness));
  }

  /** Make the device beep and vibrate (locator signal). */
  async beep(): Promise<void> {
    await this.writeVSFR(VSFR.PLAY_SIGNAL, le32(1));
  }

  /** Reset the accumulated dose measurement. */
  async doseReset(): Promise<void> {
    await this.writeVSFR(VSFR.DOSE_RESET);
  }

  /** Reset the current spectrum measurement. */
  async spectrumReset(): Promise<void> {
    const r = await this.execute(
      COMMAND.WR_VIRT_STRING,
      concatBytes(le32(VS.SPECTRUM), le32(0))
    );
    const [retcode] = r.unpack('<I');
    if (retcode !== 1) {
      throw new Error(`Spectrum reset failed: retcode ${retcode}`);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Polling                                                          */
  /* ---------------------------------------------------------------- */

  private _startPolling(): void {
    this._stopPolling();
    this._pollTimer = setInterval(() => {
      this.refresh().catch(error => {
        console.warn('RadiaCode polling failed', error);
      });
    }, POLL_INTERVAL_MS);
    // Reassert DEVICE_TIME=0 every ~60 s for the whole session: this keeps
    // the device's internal timestamp base pinned to the host "now" so the
    // data-buffer ts_offset values stay small and don't drift.
    this._keepaliveTimer = setInterval(() => {
      this.writeVSFR(VSFR.DEVICE_TIME, le32(0)).catch(error => {
        console.warn('RadiaCode DEVICE_TIME keepalive failed', error);
      });
    }, KEEPALIVE_INTERVAL_MS);
  }

  private _stopPolling(): void {
    if (this._pollTimer !== null) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    if (this._keepaliveTimer !== null) {
      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = null;
    }
  }

  /**
   * Poll the data buffer once and update `deviceInfo` with the latest
   * real-time and status records, scaled to the device-configured display
   * units.
   */
  async refresh(): Promise<void> {
    try {
      const records = await this.dataBuf();
      let realTime: IRealTimeData | undefined;
      let rare: IRareData | undefined;
      for (const record of records) {
        if (record.kind === 'real-time') {
          realTime = record;
        } else if (record.kind === 'rare') {
          rare = record;
        }
      }
      if (realTime) {
        // Raw protocol dose values are scaled to the display unit
        // (raw × 1e7 = nSv/h, × 1e4 = µSv/h, × 1e6 = µR/h).
        this.deviceInfo.doseRate = scaleDose(
          realTime.doseRate,
          this.deviceInfo.doseRateUnit
        );
        this.deviceInfo.doseRateErr = realTime.doseRateErr;
        this.deviceInfo.countRate = scaleCountRate(
          realTime.countRate,
          this.deviceInfo.countRateUnit
        );
        this.deviceInfo.countRateErr = realTime.countRateErr;
        this.deviceInfo.flags = realTime.flags;
      }
      if (rare) {
        this.deviceInfo.temperature = rare.temperature;
        this.deviceInfo.batteryLevel = rare.chargeLevel;
        // The accumulated dose uses the same raw scaling as the dose rate.
        this.deviceInfo.accumulatedDose = scaleDose(
          rare.dose,
          this.deviceInfo.doseRateUnit.replace('/h', '')
        );
      }
      this.deviceInfo.error = '';
    } catch (error) {
      this.deviceInfo.error = String(error);
      throw error;
    } finally {
      this.deviceInfo.pollingFrame += 1;
    }
  }
}
