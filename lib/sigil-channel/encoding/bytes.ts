/**
 * Tiny bounds-checked byte writer/reader for the sigil packet codec.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export class ByteWriter {
  private parts: number[] = []
  u8(n: number): this {
    if (!Number.isInteger(n) || n < 0 || n > 255) throw new Error(`u8 out of range: ${n}`)
    this.parts.push(n)
    return this
  }
  i8(n: number): this {
    if (!Number.isInteger(n) || n < -128 || n > 127) throw new Error(`i8 out of range: ${n}`)
    this.parts.push(n & 0xff)
    return this
  }
  u16(n: number): this {
    if (!Number.isInteger(n) || n < 0 || n > 0xffff) throw new Error(`u16 out of range: ${n}`)
    this.parts.push((n >>> 8) & 0xff, n & 0xff)
    return this
  }
  f32(n: number): this {
    if (!Number.isFinite(n)) throw new Error("f32 not finite")
    const b = new Uint8Array(4)
    new DataView(b.buffer).setFloat32(0, n, false)
    this.parts.push(...b)
    return this
  }
  bytes(b: Uint8Array): this {
    for (const x of b) this.parts.push(x)
    return this
  }
  /** u8 length-prefixed UTF-8 string (max 255 bytes). */
  str8(s: string): this {
    const b = new TextEncoder().encode(s)
    if (b.length > 255) throw new Error("string too long")
    this.u8(b.length)
    return this.bytes(b)
  }
  done(): Uint8Array {
    return Uint8Array.from(this.parts)
  }
}

export class ByteReader {
  private o: number
  constructor(private b: Uint8Array, offset = 0) {
    this.o = offset
  }
  get offset(): number {
    return this.o
  }
  private need(n: number) {
    if (this.o + n > this.b.length) throw new Error("truncated sigil packet")
  }
  u8(): number {
    this.need(1)
    return this.b[this.o++]
  }
  i8(): number {
    const v = this.u8()
    return v > 127 ? v - 256 : v
  }
  u16(): number {
    this.need(2)
    const v = (this.b[this.o] << 8) | this.b[this.o + 1]
    this.o += 2
    return v
  }
  f32(): number {
    this.need(4)
    const v = new DataView(this.b.buffer, this.b.byteOffset + this.o, 4).getFloat32(0, false)
    this.o += 4
    return v
  }
  bytes(n: number): Uint8Array {
    this.need(n)
    const s = this.b.slice(this.o, this.o + n)
    this.o += n
    return s
  }
  str8(): string {
    const n = this.u8()
    return new TextDecoder("utf-8", { fatal: true }).decode(this.bytes(n))
  }
  end(): void {
    if (this.o !== this.b.length) throw new Error("trailing bytes in sigil packet")
  }
}
