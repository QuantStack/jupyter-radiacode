import { BytesBuffer } from '../radiacode/protocol/bytesBuffer';
import {
  buildRequest,
  chunkRequest,
  concatBytes,
  decodeDataBuf,
  decodeSpectrum,
  detectRealtimeSize,
  encodeSetTime,
  le16,
  le32,
  leF32,
  parseSpecFormatVersion,
  requestHeader,
  ResponseAssembler,
  scaleCountRate,
  scaleDose,
  unwrapResponse
} from '../radiacode/protocol/codec';
import {
  COMMAND,
  EventId,
  VS,
  VSFR,
  VSFR_FORMATS
} from '../radiacode/protocol/types';

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

describe('BytesBuffer', () => {
  it('unpacks little-endian values', () => {
    const br = new BytesBuffer(
      concatBytes(bytes(1, 2, 3), le16(0x0807), le32(0xdeadbeef), leF32(1.5))
    );
    expect(br.unpack('<BBB')).toEqual([1, 2, 3]);
    expect(br.unpack('<H')).toEqual([0x0807]);
    expect(br.unpack('<I')).toEqual([0xdeadbeef]);
    expect(br.unpack('<f')).toEqual([1.5]);
    expect(br.size()).toBe(0);
  });

  it('supports padding, booleans and signed values', () => {
    const br = new BytesBuffer(bytes(0, 0, 0, 1, 0xff, 0xfe, 0xff, 0xff));
    expect(br.unpack('<3x?')).toEqual([true]);
    expect(br.unpack('<b')).toEqual([-1]);
    expect(br.unpack('<h')).toEqual([-2]);
  });

  it('decodes low-end register formats (bool/u8 in byte 0, u16 in bytes 0-1)', () => {
    // The significant bytes of a VSFR value are in the low end of the u32.
    const boolTrue = new BytesBuffer(le32(1));
    expect(boolTrue.unpack(VSFR_FORMATS[VSFR.DS_UNITS]!)).toEqual([true]);
    const boolFalse = new BytesBuffer(le32(0));
    expect(boolFalse.unpack(VSFR_FORMATS[VSFR.DS_UNITS]!)).toEqual([false]);
    const u8val = new BytesBuffer(le32(43));
    expect(u8val.unpack(VSFR_FORMATS[VSFR.DISP_BRT]!)).toEqual([43]);
  });

  it('reads length-prefixed strings', () => {
    // GET_VERSION strings: one length byte followed by ASCII bytes.
    const br = new BytesBuffer(bytes(0x02, 0x61, 0x62, 0x63));
    expect(br.unpackString()).toBe('ab');
    expect(br.size()).toBe(1);
  });

  it('throws on underflow', () => {
    const br = new BytesBuffer(bytes(1, 2));
    expect(() => br.unpack('<I')).toThrow();
  });
});

describe('request encoding', () => {
  it('builds the SET_EXCHANGE init request', () => {
    // Mirror of the Python client init: execute(SET_EXCHANGE, b'\x01\xff\x12\xff')
    const request = buildRequest(
      COMMAND.SET_EXCHANGE,
      0,
      bytes(0x01, 0xff, 0x12, 0xff)
    );
    expect(Array.from(request)).toEqual([
      0x08,
      0x00,
      0x00,
      0x00, // length prefix: 8 bytes follow
      0x07,
      0x00, // command 0x0007
      0x00,
      0x80, // 0x00, seq 0x80 + 0
      0x01,
      0xff,
      0x12,
      0xff // args
    ]);
  });

  it('cycles the sequence number in 0..31', () => {
    expect(Array.from(requestHeader(COMMAND.GET_STATUS, 0))).toEqual([
      0x05, 0x00, 0x00, 0x80
    ]);
    expect(Array.from(requestHeader(COMMAND.GET_STATUS, 31))).toEqual([
      0x05, 0x00, 0x00, 0x9f
    ]);
    expect(Array.from(requestHeader(COMMAND.GET_STATUS, 32))).toEqual([
      0x05, 0x00, 0x00, 0x80
    ]);
  });

  it('builds a RD_VIRT_STRING request for the data buffer', () => {
    const request = buildRequest(COMMAND.RD_VIRT_STRING, 1, le32(VS.DATA_BUF));
    expect(Array.from(request)).toEqual([
      0x08, 0x00, 0x00, 0x00, 0x26, 0x08, 0x00, 0x81, 0x00, 0x01, 0x00, 0x00
    ]);
  });

  it('splits requests into 18-byte chunks', () => {
    const request = new Uint8Array(40).map((_, i) => i);
    const chunks = chunkRequest(request);
    expect(chunks.length).toBe(3);
    expect(chunks[0].length).toBe(18);
    expect(chunks[1].length).toBe(18);
    expect(chunks[2].length).toBe(4);
    expect(concatBytes(...chunks)).toEqual(request);
  });

  it('encodes the SET_TIME payload', () => {
    const date = new Date(2024, 2, 5, 12, 30, 45);
    expect(Array.from(encodeSetTime(date))).toEqual([
      5, 3, 24, 0, 45, 30, 12, 0
    ]);
  });
});

describe('ResponseAssembler', () => {
  it('reassembles a response split over several notifications', () => {
    const assembler = new ResponseAssembler();
    // Response payload: 4-byte header echo + 2 bytes of data (6 bytes).
    const first = assembler.feed(
      bytes(0x06, 0x00, 0x00, 0x00, 0x07, 0x00, 0x00, 0x80)
    );
    expect(first).toBeNull();
    const second = assembler.feed(bytes(0xaa, 0xbb));
    expect(second).not.toBeNull();
    expect(Array.from(second!)).toEqual([0x07, 0x00, 0x00, 0x80, 0xaa, 0xbb]);
  });

  it('handles a response received in a single notification', () => {
    const assembler = new ResponseAssembler();
    const response = assembler.feed(
      bytes(0x06, 0x00, 0x00, 0x00, 0x07, 0x00, 0x00, 0x80, 0xaa, 0xbb)
    );
    expect(response).not.toBeNull();
    expect(Array.from(response!)).toEqual([0x07, 0x00, 0x00, 0x80, 0xaa, 0xbb]);
  });

  it('can be reset between exchanges', () => {
    const assembler = new ResponseAssembler();
    assembler.feed(bytes(0x06, 0x00, 0x00, 0x00, 0x07, 0x00));
    expect(assembler.inProgress).toBe(true);
    assembler.reset();
    expect(assembler.inProgress).toBe(false);
  });
});

describe('unwrapResponse', () => {
  it('strips the header echo when it matches the request', () => {
    const response = bytes(0x07, 0x00, 0x00, 0x80, 0xaa, 0xbb);
    const payload = unwrapResponse(response, COMMAND.SET_EXCHANGE, 0);
    expect(Array.from(payload.data())).toEqual([0xaa, 0xbb]);
  });

  it('throws when the header echo does not match', () => {
    const response = bytes(0x07, 0x00, 0x00, 0x81, 0xaa, 0xbb);
    expect(() => unwrapResponse(response, COMMAND.SET_EXCHANGE, 0)).toThrow();
  });
});

describe('decodeDataBuf', () => {
  const baseTime = 1_000_000;

  function realTimeRecord(seq: number, tsOffset: number): Uint8Array {
    return concatBytes(
      bytes(seq, 0x00, 0x00),
      le32(tsOffset),
      leF32(12.5), // count rate
      leF32(0.123), // dose rate
      le16(55), // count rate error, in 0.1 %
      le16(22), // dose rate error, in 0.1 %
      le16(0), // flags
      bytes(0) // real-time flags
    );
  }

  function rareRecord(seq: number, tsOffset: number): Uint8Array {
    return concatBytes(
      bytes(seq, 0x00, 0x03),
      le32(tsOffset),
      le32(60), // duration
      leF32(1.5), // dose
      le16(2150), // temperature: (2150 - 2000) / 100 = 1.5 °C
      le16(8550), // charge level: 85.5 %
      le16(0) // flags
    );
  }

  it('decodes real-time and rare records', () => {
    const data = concatBytes(realTimeRecord(0, 100), rareRecord(1, 200));
    const records = decodeDataBuf(data, baseTime);
    expect(records.length).toBe(2);

    const realTime = records[0];
    expect(realTime.kind).toBe('real-time');
    if (realTime.kind === 'real-time') {
      expect(realTime.dt).toBe(baseTime + 1000);
      expect(realTime.countRate).toBeCloseTo(12.5);
      expect(realTime.doseRate).toBeCloseTo(0.123);
      expect(realTime.countRateErr).toBeCloseTo(5.5);
      expect(realTime.doseRateErr).toBeCloseTo(2.2);
    }

    const rare = records[1];
    expect(rare.kind).toBe('rare');
    if (rare.kind === 'rare') {
      expect(rare.dt).toBe(baseTime + 2000);
      expect(rare.duration).toBe(60);
      expect(rare.dose).toBeCloseTo(1.5);
      expect(rare.temperature).toBeCloseTo(1.5);
      expect(rare.chargeLevel).toBeCloseTo(85.5);
    }
  });

  it('stops decoding on a sequence jump', () => {
    const data = concatBytes(
      realTimeRecord(0, 100),
      realTimeRecord(5, 200) // expected seq would be 1
    );
    const records = decodeDataBuf(data, baseTime);
    expect(records.length).toBe(1);
  });

  it('decodes event records', () => {
    const data = concatBytes(
      bytes(0, 0x00, 0x07),
      le32(0),
      bytes(0x01, 0x2a),
      le16(0) // event 1 (power on), param 42, flags 0
    );
    const records = decodeDataBuf(data, baseTime);
    expect(records.length).toBe(1);
    expect(records[0].kind).toBe('event');
    if (records[0].kind === 'event') {
      expect(records[0].event).toBe(1);
      expect(records[0].eventParam1).toBe(42);
    }
  });

  it('decodes alarm events with their extra rate payload', () => {
    // Event id 9 (dose rate alarm 1) carries rate(f) + err(u16) after the
    // base header; a following record must stay aligned.
    const data = concatBytes(
      bytes(0, 0x00, 0x07),
      le32(0),
      bytes(EventId.DOSE_RATE_ALARM1, 0x00),
      le16(0),
      leF32(0.5), // rate
      le16(33), // rate error, in 0.1 %
      rareRecord(1, 200)
    );
    const records = decodeDataBuf(data, baseTime);
    expect(records.length).toBe(2);
    const event = records[0];
    expect(event.kind).toBe('event');
    if (event.kind === 'event') {
      expect(event.event).toBe(EventId.DOSE_RATE_ALARM1);
      expect(event.rate).toBeCloseTo(0.5);
      expect(event.rateErr).toBeCloseTo(3.3);
    }
    expect(records[1].kind).toBe('rare');
  });

  it('decodes dose counter records (gid 4)', () => {
    const data = concatBytes(
      bytes(0, 0x00, 0x04),
      le32(0),
      le32(123456),
      le16(0)
    );
    const records = decodeDataBuf(data, baseTime);
    expect(records.length).toBe(1);
    expect(records[0].kind).toBe('dose-counter');
    if (records[0].kind === 'dose-counter') {
      expect(records[0].doseCounter).toBe(123456);
    }
  });

  it('expands multi-sample blocks into individual records', () => {
    // eid=1, gid=2 (DoseRateDB): samples_num(u16) + smpl_time(u32) then
    // samples_num 16-byte records. smpl_time is in 10 ms units.
    const sample = (count: number) =>
      concatBytes(le32(count), leF32(10.0), leF32(0.001), le16(0), le16(0));
    const data = concatBytes(
      bytes(0, 0x01, 0x02),
      le32(50), // ts_offset
      le16(2), // samples_num
      le32(100), // smpl_time: 100 * 10 ms = 1 s between samples
      sample(100),
      sample(200)
    );
    const records = decodeDataBuf(data, baseTime);
    expect(records.length).toBe(2);
    expect(records[0].kind).toBe('dose-rate-db');
    expect(records[1].kind).toBe('dose-rate-db');
    if (
      records[0].kind === 'dose-rate-db' &&
      records[1].kind === 'dose-rate-db'
    ) {
      expect(records[0].count).toBe(100);
      expect(records[1].count).toBe(200);
      expect(records[0].dt).toBe(baseTime + 500);
      expect(records[1].dt).toBe(baseTime + 500 + 1000);
    }
  });

  it('auto-detects the firmware 4.15 real-time record size (16 bytes)', () => {
    // Firmware 4.15 appends one byte after rt_flags.
    const realTimeV415 = (seq: number, tsOffset: number) =>
      concatBytes(realTimeRecord(seq, tsOffset), bytes(0x00));
    const data = concatBytes(realTimeV415(0, 100), rareRecord(1, 200));
    expect(detectRealtimeSize(data)).toBe(16);
    const records = decodeDataBuf(data, baseTime);
    expect(records.length).toBe(2);
    expect(records[0].kind).toBe('real-time');
    expect(records[1].kind).toBe('rare');
    if (records[0].kind === 'real-time') {
      expect(records[0].countRate).toBeCloseTo(12.5);
    }
  });

  it('detects the legacy 15-byte real-time record size', () => {
    const data = concatBytes(realTimeRecord(0, 100), rareRecord(1, 200));
    expect(detectRealtimeSize(data)).toBe(15);
  });
});

describe('unit scaling', () => {
  it('scales raw dose values to display units (raw x 1e7 = nSv/h)', () => {
    // 0.06 µSv/h on the device screen is raw 6e-6.
    expect(scaleDose(6e-6, 'µSv/h')).toBeCloseTo(0.06);
    expect(scaleDose(6e-6, 'µR/h')).toBeCloseTo(6.0);
    expect(scaleDose(6e-6, 'nSv/h')).toBeCloseTo(60.0);
    expect(scaleDose(6e-6, 'µSv')).toBeCloseTo(0.06);
  });

  it('scales count rates to cpm when configured', () => {
    expect(scaleCountRate(10, 'cps')).toBe(10);
    expect(scaleCountRate(10, 'cpm')).toBe(600);
  });
});

describe('decodeSpectrum', () => {
  function spectrumHeader(): Uint8Array {
    return concatBytes(
      le32(120), // live time
      leF32(0.5), // a0
      leF32(0.01), // a1
      leF32(0.0001) // a2
    );
  }

  it('decodes format version 0 (u32 counts)', () => {
    const payload = concatBytes(spectrumHeader(), le32(10), le32(20), le32(30));
    const spectrum = decodeSpectrum(payload, 0);
    expect(spectrum.duration).toBe(120);
    expect(spectrum.a0).toBeCloseTo(0.5);
    expect(spectrum.a1).toBeCloseTo(0.01);
    expect(spectrum.a2).toBeCloseTo(0.0001);
    expect(spectrum.counts).toEqual([10, 20, 30]);
  });

  it('decodes format version 1 (compressed counts)', () => {
    // Encodes the counts [5, 5, 7, 0, 300]:
    // - group (2<<4)|2: two i8 deltas +5, 0  -> 5, 5
    // - group (1<<4)|2: one i8 delta +2     -> 7
    // - group (1<<4)|0: one implicit zero    -> 0
    // - group (1<<4)|3: one i16 delta +300   -> 300
    const payload = concatBytes(
      spectrumHeader(),
      le16((2 << 4) | 2),
      bytes(5, 0),
      le16((1 << 4) | 2),
      bytes(2),
      le16((1 << 4) | 0),
      le16((1 << 4) | 3),
      le16(300)
    );
    const spectrum = decodeSpectrum(payload, 1);
    expect(spectrum.counts).toEqual([5, 5, 7, 0, 300]);
  });

  it('treats higher format versions as version 1', () => {
    // No encoding other than v0/v1 has been observed in captured sessions;
    // a device reporting a higher SpecFormatVersion is decoded as v1.
    const payload = concatBytes(
      spectrumHeader(),
      le16((1 << 4) | 1),
      bytes(42)
    );
    const spectrum = decodeSpectrum(payload, 7);
    expect(spectrum.counts).toEqual([42]);
  });
});

describe('parseSpecFormatVersion', () => {
  it('extracts the version from the configuration string', () => {
    expect(
      parseSpecFormatVersion('Foo=bar\nSpecFormatVersion=1\nBaz=qux')
    ).toBe(1);
  });

  it('defaults to 0 when absent', () => {
    expect(parseSpecFormatVersion('Foo=bar')).toBe(0);
  });
});
