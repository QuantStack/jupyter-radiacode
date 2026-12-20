/**
 * Protocol constants and data types for the RadiaCode-10x devices, ported
 * from the Python `radiacode` library (https://github.com/cdump/radiacode)
 * and the Arduino `RadiaCode` library (https://github.com/mkgeiger/RadiaCode).
 */

/** BLE GATT service and characteristics of the RadiaCode devices. */
export const RADIACODE_SERVICE_UUID = 'e63215e5-7003-49d8-96b0-b024798fb901';
export const RADIACODE_WRITE_CHARACTERISTIC_UUID =
  'e63215e6-7003-49d8-96b0-b024798fb901';
export const RADIACODE_NOTIFY_CHARACTERISTIC_UUID =
  'e63215e7-7003-49d8-96b0-b024798fb901';

/** Maximum payload of a single BLE write, as used by the device firmware. */
export const BLE_WRITE_CHUNK_SIZE = 18;

/** Low-level command identifiers. */
export enum COMMAND {
  GET_STATUS = 0x0005,
  SET_EXCHANGE = 0x0007,
  GET_VERSION = 0x000a,
  GET_SERIAL = 0x000b,
  FW_SIGNATURE = 0x0101,
  RD_VIRT_SFR = 0x0824,
  WR_VIRT_SFR = 0x0825,
  RD_VIRT_STRING = 0x0826,
  WR_VIRT_STRING = 0x0827,
  RD_VIRT_SFR_BATCH = 0x082a,
  WR_VIRT_SFR_BATCH = 0x082b,
  SET_TIME = 0x0a04
}

/** Virtual-string identifiers (read with RD_VIRT_STRING). */
export enum VS {
  CONFIGURATION = 2,
  FW_DESCRIPTOR = 3,
  SERIAL_NUMBER = 8,
  TEXT_MESSAGE = 0x0f,
  DATA_BUF = 0x100,
  SFR_FILE = 0x101,
  SPECTRUM = 0x200,
  ENERGY_CALIB = 0x202,
  SPEC_ACCUM = 0x205
}

/** Virtual special-function register identifiers. */
export enum VSFR {
  DEVICE_ON = 0x0503,
  DEVICE_TIME = 0x0504,
  DISP_BRT = 0x0511,
  SOUND_ON = 0x0522,
  VIBRO_ON = 0x0531,
  PLAY_SIGNAL = 0x05e1,
  DS_UNITS = 0x8004,
  DOSE_RESET = 0x8007,
  CR_LEV1_cp10s = 0x8008,
  CR_LEV2_cp10s = 0x8009,
  USE_nSv_h = 0x800c,
  CH_N_TO_keV_A0 = 0x8010,
  CH_N_TO_keV_A1 = 0x8011,
  CH_N_TO_keV_A2 = 0x8012,
  CR_UNITS = 0x8013,
  CPS = 0x8020,
  DR_uR_h = 0x8021,
  DS_uR = 0x8022,
  TEMP_degC = 0x8024
}

/**
 * Struct formats of the VSFR values, used to decode batch register reads.
 *
 * The significant byte(s) of a register value are in the LOW end of the
 * returned u32 (verified against captured device sessions, see
 * https://github.com/cdump/radiacode/pull/67): booleans and u8 values live
 * in byte 0, u16 values in bytes 0-1.
 */
export const VSFR_FORMATS: Partial<Record<VSFR, string>> = {
  [VSFR.DEVICE_ON]: '?3x',
  [VSFR.DEVICE_TIME]: 'I',
  [VSFR.DISP_BRT]: 'B3x',
  [VSFR.SOUND_ON]: '?3x',
  [VSFR.VIBRO_ON]: '?3x',
  [VSFR.PLAY_SIGNAL]: 'B3x',
  [VSFR.DS_UNITS]: '?3x',
  [VSFR.DOSE_RESET]: '?3x',
  [VSFR.USE_nSv_h]: '?3x',
  [VSFR.CR_UNITS]: '?3x',
  [VSFR.CPS]: 'I',
  [VSFR.DR_uR_h]: 'I',
  [VSFR.DS_uR]: 'I',
  [VSFR.TEMP_degC]: 'f',
  [VSFR.CH_N_TO_keV_A0]: 'f',
  [VSFR.CH_N_TO_keV_A1]: 'f',
  [VSFR.CH_N_TO_keV_A2]: 'f'
};

/** A real-time measurement record (data buffer, eid=0, gid=0). */
export interface IRealTimeData {
  kind: 'real-time';
  /** Timestamp in milliseconds since the Unix epoch. */
  dt: number;
  /** Count rate, in counts per second (raw protocol value). */
  countRate: number;
  /** Count rate error, in percent. */
  countRateErr: number;
  /**
   * Dose rate, in raw protocol units: multiply by 1e7 for nSv/h, 1e4 for
   * µSv/h, 1e6 for µR/h (see `scaleDose` in codec.ts).
   */
  doseRate: number;
  /** Dose rate error, in percent. */
  doseRateErr: number;
  flags: number;
  realTimeFlags: number;
}

/** A raw measurement record (data buffer, eid=0, gid=1). */
export interface IRawData {
  kind: 'raw';
  dt: number;
  countRate: number;
  doseRate: number;
}

/** A dose rate database record (data buffer, eid=0, gid=2). */
export interface IDoseRateDB {
  kind: 'dose-rate-db';
  dt: number;
  count: number;
  countRate: number;
  doseRate: number;
  doseRateErr: number;
  flags: number;
}

/** A periodic status record (data buffer, eid=0, gid=3). */
export interface IRareData {
  kind: 'rare';
  dt: number;
  /** Duration of the dose accumulation, in seconds. */
  duration: number;
  /** Accumulated dose, in raw protocol units (same scaling as dose rate). */
  dose: number;
  /** Device temperature, in degrees Celsius. */
  temperature: number;
  /** Battery charge level, in percent (0-100). */
  chargeLevel: number;
  flags: number;
}

/** A dose counter record (data buffer, eid=0, gid=4). */
export interface IDoseCounter {
  kind: 'dose-counter';
  dt: number;
  doseCounter: number;
  flags: number;
}

/** Device event identifiers (data buffer, eid=0, gid=7). */
export enum EventId {
  POWER_OFF = 0,
  POWER_ON = 1,
  LOW_BATTERY_SHUTDOWN = 2,
  CHANGE_DEVICE_PARAMS = 3,
  DOSE_RESET = 4,
  USER_EVENT = 5,
  BATTERY_EMPTY_ALARM = 6,
  CHARGE_START = 7,
  CHARGE_STOP = 8,
  DOSE_RATE_ALARM1 = 9,
  DOSE_RATE_ALARM2 = 10,
  DOSE_RATE_OFFSCALE = 11,
  DOSE_ALARM1 = 12,
  DOSE_ALARM2 = 13,
  DOSE_OFFSCALE = 14,
  TEMPERATURE_TOO_LOW = 15,
  TEMPERATURE_TOO_HIGH = 16,
  TEXT_MESSAGE = 17,
  MEMORY_SNAPSHOT = 18,
  SPECTRUM_RESET = 19,
  COUNT_RATE_ALARM1 = 20,
  COUNT_RATE_ALARM2 = 21,
  COUNT_RATE_OFFSCALE = 22
}

/**
 * Event ids that carry an extra `rate(f) err(u16)` payload after the base
 * event header (alarm / off-scale events, ids 9-14 and 20-22).
 */
export const RATE_EVENT_IDS: ReadonlySet<number> = new Set([
  EventId.DOSE_RATE_ALARM1,
  EventId.DOSE_RATE_ALARM2,
  EventId.DOSE_RATE_OFFSCALE,
  EventId.DOSE_ALARM1,
  EventId.DOSE_ALARM2,
  EventId.DOSE_OFFSCALE,
  EventId.COUNT_RATE_ALARM1,
  EventId.COUNT_RATE_ALARM2,
  EventId.COUNT_RATE_OFFSCALE
]);

/** A device event record (data buffer, eid=0, gid=7). */
export interface IEventData {
  kind: 'event';
  dt: number;
  event: number;
  eventParam1: number;
  flags: number;
  /** Present on alarm / off-scale events (see RATE_EVENT_IDS). */
  rate?: number;
  rateErr?: number;
}

export type DataRecord =
  | IRealTimeData
  | IRawData
  | IDoseRateDB
  | IRareData
  | IDoseCounter
  | IEventData;

/** An energy spectrum returned by the `SPECTRUM` virtual string. */
export interface ISpectrum {
  /** Measurement live time, in seconds. */
  duration: number;
  /** Energy calibration coefficients: energy_keV = a0 + a1*ch + a2*ch^2. */
  a0: number;
  a1: number;
  a2: number;
  /** Counts per channel. */
  counts: number[];
}

/** Firmware version of the device. */
export interface IFirmwareVersion {
  boot: { major: number; minor: number; date: string };
  target: { major: number; minor: number; date: string };
}

/** State of the device, pushed to the panel and to the kernel widget. */
export interface IDeviceInfo {
  connected: boolean;
  identifier: string;
  serialNumber: string;
  firmwareVersion: string;
  doseRate: number | null;
  doseRateErr: number | null;
  countRate: number | null;
  countRateErr: number | null;
  /** 'nSv/h', 'µSv/h' or 'µR/h', depending on the device configuration. */
  doseRateUnit: string;
  /** 'cps' or 'cpm', depending on the device configuration. */
  countRateUnit: string;
  temperature: number | null;
  batteryLevel: number | null;
  accumulatedDose: number | null;
  soundOn: boolean | null;
  vibroOn: boolean | null;
  flags: number;
  error: string;
  /** Incremented each time the device info is refreshed. */
  pollingFrame: number;
}

export const defaultDeviceInfo: IDeviceInfo = {
  connected: false,
  identifier: '',
  serialNumber: '',
  firmwareVersion: '',
  doseRate: null,
  doseRateErr: null,
  countRate: null,
  countRateErr: null,
  doseRateUnit: 'µSv/h',
  countRateUnit: 'cps',
  temperature: null,
  batteryLevel: null,
  accumulatedDose: null,
  soundOn: null,
  vibroOn: null,
  flags: 0,
  error: '',
  pollingFrame: 0
};
