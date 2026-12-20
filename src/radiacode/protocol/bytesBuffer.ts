/**
 * A byte buffer with a small `struct.unpack`-like reader, ported from the
 * Python `radiacode` library (https://github.com/cdump/radiacode).
 *
 * Only the little-endian formats used by the RadiaCode protocol are
 * supported: `x b B h H i I f ? s` with optional repeat counts.
 */
export class BytesBuffer {
  private _data: Uint8Array;
  private _view: DataView;
  private _pos = 0;

  constructor(data: Uint8Array) {
    this._data = data;
    this._view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  /** Number of unread bytes remaining. */
  size(): number {
    return this._data.length - this._pos;
  }

  /** The unread bytes. */
  data(): Uint8Array {
    return this._data.subarray(this._pos);
  }

  skip(n: number): void {
    this._check(n);
    this._pos += n;
  }

  private _check(n: number): void {
    if (this.size() < n) {
      throw new Error(
        `BytesBuffer underflow: need ${n} bytes, have ${this.size()}`
      );
    }
  }

  private _u8(): number {
    this._check(1);
    return this._view.getUint8(this._pos++);
  }

  private _i8(): number {
    this._check(1);
    return this._view.getInt8(this._pos++);
  }

  private _u16(): number {
    this._check(2);
    const v = this._view.getUint16(this._pos, true);
    this._pos += 2;
    return v;
  }

  private _i16(): number {
    this._check(2);
    const v = this._view.getInt16(this._pos, true);
    this._pos += 2;
    return v;
  }

  private _u32(): number {
    this._check(4);
    const v = this._view.getUint32(this._pos, true);
    this._pos += 4;
    return v;
  }

  private _i32(): number {
    this._check(4);
    const v = this._view.getInt32(this._pos, true);
    this._pos += 4;
    return v;
  }

  private _f32(): number {
    this._check(4);
    const v = this._view.getFloat32(this._pos, true);
    this._pos += 4;
    return v;
  }

  /**
   * Unpack values according to a struct-like format string, e.g. `'<BBBi'`.
   * Returns the list of unpacked values (`s` yields a Uint8Array).
   */
  unpack(format: string): any[] {
    let fmt = format;
    if (fmt.startsWith('<') || fmt.startsWith('>') || fmt.startsWith('=')) {
      fmt = fmt.slice(1);
    }
    const values: any[] = [];
    let i = 0;
    while (i < fmt.length) {
      let numStr = '';
      while (i < fmt.length && fmt[i] >= '0' && fmt[i] <= '9') {
        numStr += fmt[i];
        i++;
      }
      const count = numStr === '' ? 1 : parseInt(numStr, 10);
      const code = fmt[i];
      i++;
      switch (code) {
        case 'x':
          this.skip(count);
          break;
        case 'B':
          for (let k = 0; k < count; k++) {
            values.push(this._u8());
          }
          break;
        case 'b':
          for (let k = 0; k < count; k++) {
            values.push(this._i8());
          }
          break;
        case 'H':
          for (let k = 0; k < count; k++) {
            values.push(this._u16());
          }
          break;
        case 'h':
          for (let k = 0; k < count; k++) {
            values.push(this._i16());
          }
          break;
        case 'I':
          for (let k = 0; k < count; k++) {
            values.push(this._u32());
          }
          break;
        case 'i':
          for (let k = 0; k < count; k++) {
            values.push(this._i32());
          }
          break;
        case 'f':
          for (let k = 0; k < count; k++) {
            values.push(this._f32());
          }
          break;
        case '?':
          for (let k = 0; k < count; k++) {
            values.push(this._u8() !== 0);
          }
          break;
        case 's': {
          this._check(count);
          values.push(this._data.subarray(this._pos, this._pos + count));
          this._pos += count;
          break;
        }
        default:
          throw new Error(`Unsupported format code '${code}' in '${format}'`);
      }
    }
    return values;
  }

  /**
   * Read a length-prefixed ASCII string: a single length byte followed by
   * that many ASCII bytes (the format used by GET_VERSION and
   * FW_SIGNATURE responses).
   */
  unpackString(): string {
    const length = this._u8();
    this._check(length);
    const bytes = this._data.subarray(this._pos, this._pos + length);
    this._pos += length;
    return new TextDecoder('ascii').decode(bytes);
  }
}
