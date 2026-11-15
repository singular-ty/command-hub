/**
 * RIFF/WAVE reader: PCM 8/16/24/32-bit and IEEE float 32/64, any channel count.
 * Returns per-channel Float64 samples in [-1, 1] and a mono mixdown.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface WavData {
  sampleRate: number
  channels: number
  bitsPerSample: number
  format: "pcm" | "float"
  frames: number
  durationSeconds: number
  mono: Float64Array
  /** when a 2-channel WAV is declared as IQ by the caller, channel 0 = I, channel 1 = Q */
  channelData: Float64Array[]
}

function tag(b: Uint8Array, o: number): string {
  return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])
}

export function isWav(b: Uint8Array): boolean {
  return b.length >= 12 && tag(b, 0) === "RIFF" && tag(b, 8) === "WAVE"
}

export function parseWav(b: Uint8Array): WavData {
  if (!isWav(b)) throw new Error("not a RIFF/WAVE file")
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let off = 12
  let fmtTag = 0
  let channels = 0
  let sampleRate = 0
  let bits = 0
  let dataOff = -1
  let dataLen = 0
  while (off + 8 <= b.length) {
    const id = tag(b, off)
    const size = dv.getUint32(off + 4, true)
    const body = off + 8
    if (id === "fmt ") {
      fmtTag = dv.getUint16(body, true)
      channels = dv.getUint16(body + 2, true)
      sampleRate = dv.getUint32(body + 4, true)
      bits = dv.getUint16(body + 14, true)
      if (fmtTag === 0xfffe && size >= 26) fmtTag = dv.getUint16(body + 24, true) // WAVE_FORMAT_EXTENSIBLE subformat
    } else if (id === "data") {
      dataOff = body
      dataLen = Math.min(size, b.length - body)
    }
    off = body + size + (size & 1)
  }
  if (!channels || !sampleRate || dataOff < 0) throw new Error("WAV missing fmt or data chunk")
  const isFloat = fmtTag === 3
  if (!isFloat && fmtTag !== 1) throw new Error(`unsupported WAV format tag ${fmtTag}`)
  const bytesPer = bits / 8
  const frames = Math.floor(dataLen / (bytesPer * channels))
  const channelData = Array.from({ length: channels }, () => new Float64Array(frames))
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < channels; c++) {
      const o = dataOff + (f * channels + c) * bytesPer
      let v: number
      if (isFloat) v = bits === 64 ? dv.getFloat64(o, true) : dv.getFloat32(o, true)
      else if (bits === 8) v = (b[o] - 128) / 128
      else if (bits === 16) v = dv.getInt16(o, true) / 32768
      else if (bits === 24) {
        let x = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)
        if (x & 0x800000) x |= ~0xffffff
        v = x / 8388608
      } else if (bits === 32) v = dv.getInt32(o, true) / 2147483648
      else throw new Error(`unsupported PCM bit depth ${bits}`)
      channelData[c][f] = v
    }
  }
  const mono = new Float64Array(frames)
  for (let f = 0; f < frames; f++) {
    let s = 0
    for (let c = 0; c < channels; c++) s += channelData[c][f]
    mono[f] = s / channels
  }
  return { sampleRate, channels, bitsPerSample: bits, format: isFloat ? "float" : "pcm", frames, durationSeconds: frames / sampleRate, mono, channelData }
}

/** Encode mono float samples as 16-bit PCM WAV (used to build labeled test signals). */
export function encodeWav16(samples: ArrayLike<number>, sampleRate: number): Uint8Array {
  const n = samples.length
  const out = new Uint8Array(44 + n * 2)
  const dv = new DataView(out.buffer)
  const w = (o: number, s: string) => [...s].forEach((ch, i) => (out[o + i] = ch.charCodeAt(0)))
  w(0, "RIFF")
  dv.setUint32(4, 36 + n * 2, true)
  w(8, "WAVE")
  w(12, "fmt ")
  dv.setUint32(16, 16, true)
  dv.setUint16(20, 1, true)
  dv.setUint16(22, 1, true)
  dv.setUint32(24, sampleRate, true)
  dv.setUint32(28, sampleRate * 2, true)
  dv.setUint16(32, 2, true)
  dv.setUint16(34, 16, true)
  w(36, "data")
  dv.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), true)
  return out
}
