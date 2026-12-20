import { BytesBuffer } from './bytesBuffer';
import {
  BLE_WRITE_CHUNK_SIZE,
  DataRecord,
  IEventData,
  ISpectrum,
  RATE_EVENT_IDS
} from './types';

/* ------------------------------------------------------------------ */
/* Little-endian encoding helpers                                      */
/* ------------------------------------------------------------------ */

export function le16(value: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, true);
  return out;
}

export function le32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, true);
  return out;
}

export function leF32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setFloat32(0, value, true);
  return out;
}

export function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(arrays.reduce((sum, a) => sum + a.length, 0));
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Request encoding                                                    */
/* ------------------------------------------------------------------ */

/**
 * The 4-byte request header: `[u16 command][u8 0x00][u8 seq]`, where the
 * sequence byte is `0x80 + seq` with `seq` cycling in `0..31`.
 */
export function requestHeader(command: number, seq: number): Uint8Array {
  return concatBytes(le16(command), new Uint8Array([0x00, 0x80 + (seq % 32)]));
}

/**
 * Build a full request frame: `[u32 length][header][args]`, where the
 * length covers the header and the arguments.
 */
export function buildRequest(
  command: number,
  seq: number,
  args: Uint8Array = new Uint8Array(0)
): Uint8Array {
  const body = concatBytes(requestHeader(command, seq), args);
  return concatBytes(le32(body.length), body);
}

/** Split a request frame into BLE write chunks. */
export function chunkRequest(request: Uint8Array): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let pos = 0; pos < request.length; pos += BLE_WRITE_CHUNK_SIZE) {
    chunks.push(request.subarray(pos, pos + BLE_WRITE_CHUNK_SIZE));
  }
  return chunks;
}

/** Encode the `SET_TIME` command payload for a given date. */
export function encodeSetTime(date: Date): Uint8Array {
  return new Uint8Array([
    date.getDate(),
    date.getMonth() + 1,
    date.getFullYear() - 2000,
    0,
    date.getSeconds(),
    date.getMinutes(),
    date.getHours(),
    0
  ]);
}

/* ------------------------------------------------------------------ */
/* Response reassembly                                                 */
/* ------------------------------------------------------------------ */

/**
 * Reassembles a response from the stream of BLE notifications.
 *
 * The first notification of a response starts with a `u32` length prefix
 * (covering the rest of the response, header echo included); following
 * notifications are continuation chunks. Feed every notification to
 * `feed`; it returns the complete response once the last chunk arrived,
 * or `null` while more chunks are expected.
 */
export class ResponseAssembler {
  private _expected = 0;
  private _buffer: Uint8Array = new Uint8Array(0);

  /** Reset the assembler, e.g. before sending a new request. */
  reset(): void {
    this._expected = 0;
    this._buffer = new Uint8Array(0);
  }

  get inProgress(): boolean {
    return this._expected !== 0;
  }

  /**
   * Feed one notification chunk.
   *
   * @returns the complete response payload (still including the 4-byte
   *   header echo) when the response is complete, `null` otherwise.
   */
  feed(chunk: Uint8Array): Uint8Array | null {
    if (this._expected === 0) {
      if (chunk.length < 4) {
        throw new Error('Malformed response: missing length prefix');
      }
      const view = new DataView(
        chunk.buffer,
        chunk.byteOffset,
        chunk.byteLength
      );
      // The prefix counts the bytes following it; the transport-level
      // accounting also consumes the 4 prefix bytes themselves.
      this._expected = 4 + view.getInt32(0, true);
      this._buffer = chunk.subarray(4);
    } else {
      this._buffer = concatBytes(this._buffer, chunk);
    }
    this._expected -= chunk.length;
    if (this._expected < 0) {
      this.reset();
      throw new Error('Malformed response: received more bytes than expected');
    }
    if (this._expected === 0) {
      const response = this._buffer;
      this.reset();
      return response;
    }
    return null;
  }
}

/**
 * Verify that a reassembled response echoes the request header, and
 * return the response payload (header echo stripped).
 */
export function unwrapResponse(
  response: Uint8Array,
  command: number,
  seq: number
): BytesBuffer {
  const expected = requestHeader(command, seq);
  if (
    response.length < 4 ||
    response[0] !== expected[0] ||
    response[1] !== expected[1] ||
    response[2] !== expected[2] ||
    response[3] !== expected[3]
  ) {
    throw new Error(
      `Response header mismatch: expected ${Array.from(expected)
        .map(b => b.toString(16))
        .join(' ')}, got ${Array.from(response.subarray(0, 4))
        .map(b => b.toString(16))
        .join(' ')}`
    );
  }
  return new BytesBuffer(response.subarray(4));
}

/* ------------------------------------------------------------------ */
/* Data buffer decoding                                                */
/* ------------------------------------------------------------------ */

/**
 * RealTimeData (gid 0) body size. Firmware <= 4.14 uses 15 bytes
 * (`cr(f) dr(f) cr_err(u16) dr_err(u16) flags(u16) rt_flags(u8)`);
 * firmware 4.15 appends one further byte after `rt_flags` (observed always
 * 0x00, meaning undetermined), making the body 16 bytes. The size is
 * auto-detected per buffer.
 */
const RT_LEGACY_SIZE = 15;
const RT_NEW_SIZE = 16;

/** Per-gid body size for single-sample groups (after the 7-byte header). */
const SINGLE_SIZE: Record<number, number> = {
  0: RT_LEGACY_SIZE,
  1: 8,
  2: 16,
  3: 14,
  4: 6
};
/** Per-gid body size for multi-sample groups (after header + samples_num/smpl_time). */
const MULTI_SIZE: Record<number, number> = { 1: 8, 2: 16, 3: 14, 4: 6 };

function singleSize(gid: number, realtimeSize: number): number {
  return gid === 0 ? realtimeSize : SINGLE_SIZE[gid];
}

/**
 * Return the body size (after the 7-byte header) of the record at `off`,
 * or null if it doesn't look like a plausible record.
 */
function recordSize(
  data: Uint8Array,
  off: number,
  realtimeSize: number
): number | null {
  const n = data.length;
  if (off + 7 > n) {
    return null;
  }
  const eid = data[off + 1];
  const gid = data[off + 2];
  let size: number;
  if (eid === 0) {
    if (gid in SINGLE_SIZE) {
      size = singleSize(gid, realtimeSize);
    } else if (gid === 7) {
      if (off + 8 > n) {
        // The event byte is at off+7; the 7-byte header alone is not enough.
        return null;
      }
      const event = data[off + 7];
      size = 4 + (RATE_EVENT_IDS.has(event) ? 6 : 0);
    } else {
      return null;
    }
  } else if (eid === 1) {
    if (!(gid in MULTI_SIZE)) {
      return null;
    }
    if (off + 13 > n) {
      return null;
    }
    const samplesNum = new DataView(
      data.buffer,
      data.byteOffset + off + 7,
      2
    ).getUint16(0, true);
    size = 6 + MULTI_SIZE[gid] * samplesNum;
  } else {
    return null;
  }
  if (off + 7 + size > n) {
    return null;
  }
  return size;
}

/**
 * Strictly walk `data` assuming a RealTimeData body of `realtimeSize`.
 * Returns whether the walk landed exactly on the end of the buffer, and how
 * many records were decoded before the first malformed/truncated one.
 */
function probe(
  data: Uint8Array,
  realtimeSize: number
): { consumedExactly: boolean; nRecords: number } {
  let off = 0;
  const n = data.length;
  let nrec = 0;
  while (true) {
    const size = recordSize(data, off, realtimeSize);
    if (size === null) {
      return { consumedExactly: false, nRecords: nrec };
    }
    off += 7 + size;
    nrec += 1;
    if (off >= n) {
      return { consumedExactly: off === n, nRecords: nrec };
    }
  }
}

/**
 * Pick the RealTimeData body size (15 or 16) that best explains `data`.
 *
 * A buffer that contains RealTimeData records parses cleanly end-to-end
 * under exactly one of the two sizes; the other misaligns on the first such
 * record. When no RealTimeData record is present both sizes parse
 * identically and the legacy size is returned. For a corrupt or truncated
 * buffer (neither size reaches the end) the size that decoded more records
 * wins.
 */
export function detectRealtimeSize(data: Uint8Array): number {
  if (data.length < 7) {
    return RT_LEGACY_SIZE;
  }
  const r15 = probe(data, RT_LEGACY_SIZE);
  const r16 = probe(data, RT_NEW_SIZE);
  if (r15.consumedExactly && !r16.consumedExactly) {
    return RT_LEGACY_SIZE;
  }
  if (r16.consumedExactly && !r15.consumedExactly) {
    return RT_NEW_SIZE;
  }
  if (r15.consumedExactly && r16.consumedExactly) {
    return RT_LEGACY_SIZE;
  }
  return r15.nRecords >= r16.nRecords ? RT_LEGACY_SIZE : RT_NEW_SIZE;
}

/**
 * Decode the `DATA_BUF` virtual string into a list of records.
 *
 * Ported from `decode_VS_DATA_BUF` in the Python `radiacode` library,
 * with the capture-verified improvements of
 * https://github.com/cdump/radiacode/pull/67: RealTimeData body size
 * auto-detection (firmware 4.15), DoseCounter records (gid 4), variable
 * length alarm events, and multi-sample block expansion.
 *
 * `baseTimeMs` should be the host wall-clock time at the moment the buffer
 * was read (ms since epoch); record timestamps are `baseTimeMs + tsOffset * 10`.
 * Decoding stops at the first malformed record: the buffer has no framing,
 * so there is nothing to re-align from.
 */
export function decodeDataBuf(
  data: Uint8Array,
  baseTimeMs: number,
  realtimeSize?: number
): DataRecord[] {
  const br = new BytesBuffer(data);
  const records: DataRecord[] = [];
  const rtSize = realtimeSize ?? detectRealtimeSize(data);
  let nextSeq: number | null = null;

  while (br.size() >= 7) {
    const [seq, eid, gid, tsOffset] = br.unpack('<BBBi');
    const dt = baseTimeMs + tsOffset * 10;
    if (nextSeq !== null && nextSeq !== seq) {
      // Sequence jump: stop decoding at the first malformed record.
      break;
    }
    nextSeq = (seq + 1) % 256;

    try {
      decodeEntry(br, eid, gid, dt, rtSize, records);
    } catch {
      // Malformed / truncated record: stop decoding.
      break;
    }
  }
  return records;
}

function decodeEntry(
  br: BytesBuffer,
  eid: number,
  gid: number,
  dt: number,
  realtimeSize: number,
  records: DataRecord[]
): void {
  if (eid === 0) {
    // Single-sample groups.
    switch (gid) {
      case 0: {
        // GRP_RealTimeData
        const [countRate, doseRate, countRateErr, doseRateErr, flags, rtFlags] =
          br.unpack('<ffHHHB');
        // Firmware 4.15 appends one further byte after rt_flags; consume it
        // so the next record stays aligned (its meaning is undetermined).
        const extra = realtimeSize - RT_LEGACY_SIZE;
        if (extra > 0) {
          br.skip(extra);
        }
        records.push({
          kind: 'real-time',
          dt,
          countRate,
          doseRate,
          countRateErr: countRateErr / 10,
          doseRateErr: doseRateErr / 10,
          flags,
          realTimeFlags: rtFlags
        });
        break;
      }
      case 1: {
        // GRP_RawData
        const [countRate, doseRate] = br.unpack('<ff');
        records.push({ kind: 'raw', dt, countRate, doseRate });
        break;
      }
      case 2: {
        // GRP_DoseRateDB
        const [count, countRate, doseRate, doseRateErr, flags] =
          br.unpack('<IffHH');
        records.push({
          kind: 'dose-rate-db',
          dt,
          count,
          countRate,
          doseRate,
          doseRateErr: doseRateErr / 10,
          flags
        });
        break;
      }
      case 3: {
        // GRP_RareData
        const [duration, dose, temperature, chargeLevel, flags] =
          br.unpack('<IfHHH');
        records.push({
          kind: 'rare',
          dt,
          duration,
          dose,
          temperature: (temperature - 2000) / 100,
          chargeLevel: chargeLevel / 100,
          flags
        });
        break;
      }
      case 4: {
        // GRP_DoseCounter
        const [doseCounter, flags] = br.unpack('<IH');
        records.push({ kind: 'dose-counter', dt, doseCounter, flags });
        break;
      }
      case 7: {
        // GRP_Event
        const [event, eventParam1, flags] = br.unpack('<BBH');
        const record: IEventData = {
          kind: 'event',
          dt,
          event,
          eventParam1,
          flags
        };
        if (RATE_EVENT_IDS.has(event)) {
          // Alarm / off-scale events carry an extra rate + error payload.
          const [rate, rateErr] = br.unpack('<fH');
          record.rate = rate;
          record.rateErr = rateErr / 10;
        }
        records.push(record);
        break;
      }
      default:
        throw new Error(`Unknown eid:${eid} gid:${gid}`);
    }
  } else {
    // eid === 1: multi-sample groups, expanded into per-sample records.
    // `smplTime` is the interval between consecutive samples, in the same
    // 10 ms units as ts_offset. The samples run oldest to newest starting at
    // the group timestamp `dt`, so sample i is at dt + i*smplTime*10 ms.
    const [samplesNum, smplTime] = br.unpack('<HI');
    const step = smplTime * 10;
    switch (gid) {
      case 1:
        for (let i = 0; i < samplesNum; i++) {
          const [countRate, doseRate] = br.unpack('<ff');
          records.push({ kind: 'raw', dt: dt + i * step, countRate, doseRate });
        }
        break;
      case 2:
        for (let i = 0; i < samplesNum; i++) {
          const [count, countRate, doseRate, doseRateErr, flags] =
            br.unpack('<IffHH');
          records.push({
            kind: 'dose-rate-db',
            dt: dt + i * step,
            count,
            countRate,
            doseRate,
            doseRateErr: doseRateErr / 10,
            flags
          });
        }
        break;
      case 3:
        for (let i = 0; i < samplesNum; i++) {
          const [duration, dose, temperature, chargeLevel, flags] =
            br.unpack('<IfHHH');
          records.push({
            kind: 'rare',
            dt: dt + i * step,
            duration,
            dose,
            temperature: (temperature - 2000) / 100,
            chargeLevel: chargeLevel / 100,
            flags
          });
        }
        break;
      case 4:
        for (let i = 0; i < samplesNum; i++) {
          const [doseCounter, flags] = br.unpack('<IH');
          records.push({
            kind: 'dose-counter',
            dt: dt + i * step,
            doseCounter,
            flags
          });
        }
        break;
      default:
        throw new Error(`Unknown eid:${eid} gid:${gid}`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Unit conversions                                                    */
/* ------------------------------------------------------------------ */

/**
 * Scale a raw protocol dose value to a display unit.
 *
 * The device protocol returns dose rates (and accumulated doses) as raw
 * floats: raw × 1e7 = nSv/h (verified against captured device sessions and
 * the reference Python library examples). Derived factors:
 * raw × 1e4 = µSv/h, raw × 1e6 = µR/h (the device uses a fixed 1 Sv = 100 R
 * conversion).
 */
export function scaleDose(raw: number, unit: string): number {
  switch (unit) {
    case 'nSv/h':
    case 'nSv':
      return raw * 1e7;
    case 'µSv/h':
    case 'µSv':
      return raw * 1e4;
    case 'µR/h':
    case 'µR':
      return raw * 1e6;
    default:
      return raw;
  }
}

/** Scale a raw count rate (cps) to the display unit ('cps' or 'cpm'). */
export function scaleCountRate(raw: number, unit: string): number {
  return unit === 'cpm' ? raw * 60 : raw;
}

/* ------------------------------------------------------------------ */
/* Spectrum decoding                                                   */
/* ------------------------------------------------------------------ */

function decodeCountsV0(br: BytesBuffer): number[] {
  const counts: number[] = [];
  while (br.size() >= 4) {
    counts.push(br.unpack('<I')[0]);
  }
  return counts;
}

function decodeCountsV1(br: BytesBuffer): number[] {
  const counts: number[] = [];
  let last = 0;
  while (br.size() >= 2) {
    const u16 = br.unpack('<H')[0];
    const count = (u16 >> 4) & 0x0fff;
    const vlen = u16 & 0x0f;
    for (let i = 0; i < count; i++) {
      let v: number;
      switch (vlen) {
        case 0:
          v = 0;
          break;
        case 1:
          v = br.unpack('<B')[0];
          break;
        case 2:
          v = last + br.unpack('<b')[0];
          break;
        case 3:
          v = last + br.unpack('<h')[0];
          break;
        case 4: {
          const [a, b, c] = br.unpack('<BBb');
          v = last + ((c << 16) | (b << 8) | a);
          break;
        }
        case 5:
          v = last + br.unpack('<i')[0];
          break;
        default:
          throw new Error(
            `Unsupported vlen=${vlen} in spectrum format version 1`
          );
      }
      last = v;
      counts.push(v);
    }
  }
  return counts;
}

/**
 * Decode the payload of the `SPECTRUM` (or `SPEC_ACCUM`) virtual string.
 *
 * Ported from `decode_RC_VS_SPECTRUM` in the Python `radiacode` library.
 * Format version 0 uses raw u32 counts; version 1 uses run-length
 * compression. A device reporting a higher version is treated as version 1,
 * since no other encoding has been observed in captured sessions.
 */
export function decodeSpectrum(
  payload: Uint8Array,
  formatVersion: number
): ISpectrum {
  const br = new BytesBuffer(payload);
  const [ts, a0, a1, a2] = br.unpack('<Ifff');
  const counts = formatVersion === 0 ? decodeCountsV0(br) : decodeCountsV1(br);
  return { duration: ts, a0, a1, a2, counts };
}

/* ------------------------------------------------------------------ */
/* Configuration string                                                */
/* ------------------------------------------------------------------ */

/**
 * Extract the spectrum format version from the device configuration
 * string (a CP1251-encoded key=value text).
 */
export function parseSpecFormatVersion(configuration: string): number {
  for (const line of configuration.split('\n')) {
    if (line.startsWith('SpecFormatVersion')) {
      const value = parseInt(line.split('=')[1], 10);
      if (!isNaN(value)) {
        return value;
      }
    }
  }
  return 0;
}
