import { BytesBuffer } from './bytesBuffer';
import { BLE_WRITE_CHUNK_SIZE, DataRecord, ISpectrum } from './types';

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
 * Decode the `DATA_BUF` virtual string into a list of records.
 *
 * Ported from `decode_VS_DATA_BUF` in the Python `radiacode` library.
 * `baseTimeMs` is the host-derived base time (ms since epoch); record
 * timestamps are `baseTimeMs + tsOffset * 10`.
 */
export function decodeDataBuf(
  data: Uint8Array,
  baseTimeMs: number
): DataRecord[] {
  const br = new BytesBuffer(data);
  const records: DataRecord[] = [];
  let nextSeq: number | null = null;

  while (br.size() >= 7) {
    const [seq, eid, gid, tsOffset] = br.unpack('<BBBi');
    const dt = baseTimeMs + tsOffset * 10;
    if (nextSeq !== null && nextSeq !== seq) {
      // Sequence jump: stop decoding, as the Python library does when
      // ignoring errors.
      break;
    }
    nextSeq = (seq + 1) % 256;

    if (eid === 0 && gid === 0) {
      // GRP_RealTimeData
      const [countRate, doseRate, countRateErr, doseRateErr, flags, rtFlags] =
        br.unpack('<ffHHHB');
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
    } else if (eid === 0 && gid === 1) {
      // GRP_RawData
      const [countRate, doseRate] = br.unpack('<ff');
      records.push({ kind: 'raw', dt, countRate, doseRate });
    } else if (eid === 0 && gid === 2) {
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
    } else if (eid === 0 && gid === 3) {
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
    } else if (eid === 0 && gid === 7) {
      // GRP_Event
      const [event, eventParam1, flags] = br.unpack('<BBH');
      records.push({ kind: 'event', dt, event, eventParam1, flags });
    } else if (eid === 1 && gid === 1) {
      const [samplesNum] = br.unpack('<HI');
      br.skip(8 * samplesNum);
    } else if (eid === 1 && gid === 2) {
      const [samplesNum] = br.unpack('<HI');
      br.skip(16 * samplesNum);
    } else if (eid === 1 && gid === 3) {
      const [samplesNum] = br.unpack('<HI');
      br.skip(14 * samplesNum);
    } else {
      // Unknown record group: stop decoding.
      break;
    }
  }
  return records;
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
 */
export function decodeSpectrum(
  payload: Uint8Array,
  formatVersion: number
): ISpectrum {
  const br = new BytesBuffer(payload);
  const [ts, a0, a1, a2] = br.unpack('<Ifff');
  let counts: number[];
  if (formatVersion === 0) {
    counts = decodeCountsV0(br);
  } else if (formatVersion === 1) {
    counts = decodeCountsV1(br);
  } else {
    throw new Error(`Unsupported spectrum format version ${formatVersion}`);
  }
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
