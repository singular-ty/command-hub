/**
 * EXPERIMENTAL sonification: a glyph node's chord (signature.chord.midi) → Standard MIDI File (format 0) + 16-bit
 * mono WAV (additive sine, 1/k harmonics, short attack/release). A rendering/mnemonic layer only — not a channel,
 * not compression, not a physical claim. Written only when HR_SONIFY_ENABLED=1 (HARMONIC_DATA_DIR/sonify/).
 * USER-ORIGINATED (glyph → tone): Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * CO-DESIGNED + IMPLEMENTED with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"
import { midiToHz } from "@/lib/sigil-channel/encoding/tone"
import { harmonicDataDir } from "./spiral"

export const SONIFY_LABEL = "EXPERIMENTAL rendering — not a channel, not a physical claim" as const

const vlq = (n: number) => {
  const b = [n & 0x7f]
  while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80)
  return b
}

/** chords: array of MIDI-note arrays played in sequence, `beatTicks` each (480 ticks per quarter). */
export function midiFile(chords: number[][], beatTicks = 480, velocity = 80): Buffer {
  const ev: number[] = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20] // tempo 120 bpm
  for (const ch of chords) {
    ch.forEach((n) => ev.push(0x00, 0x90, n & 0x7f, velocity))
    ch.forEach((n, i) => ev.push(...vlq(i === 0 ? beatTicks : 0), 0x80, n & 0x7f, 0x40))
  }
  ev.push(0x00, 0xff, 0x2f, 0x00)
  const head = Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (480 >> 8) & 0xff, 480 & 0xff])
  const len = Buffer.alloc(4)
  len.writeUInt32BE(ev.length)
  return Buffer.concat([head, Buffer.from([0x4d, 0x54, 0x72, 0x6b]), len, Buffer.from(ev)])
}

export function wavFile(chords: number[][], secondsPerChord = 0.8, sampleRate = 22050): Buffer {
  const per = Math.floor(secondsPerChord * sampleRate)
  const total = per * chords.length
  const pcm = Buffer.alloc(total * 2)
  const ramp = Math.floor(0.02 * sampleRate)
  chords.forEach((ch, ci) => {
    const fs_ = ch.map((m) => midiToHz(m))
    for (let i = 0; i < per; i++) {
      let s = 0
      for (const f of fs_) for (let k = 1; k <= 3; k++) s += Math.sin((2 * Math.PI * f * k * i) / sampleRate) / k
      const env = Math.min(1, i / ramp, (per - i) / ramp)
      const v = Math.max(-1, Math.min(1, (s / (fs_.length * 1.83 || 1)) * env * 0.8))
      pcm.writeInt16LE(Math.round(v * 32767), (ci * per + i) * 2)
    }
  })
  const h = Buffer.alloc(44)
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12)
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(sampleRate, 24)
  h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}

export function sonifyEnabled() {
  return process.env.HR_SONIFY_ENABLED === "1"
}

export function writeSonification(id: string, chords: number[][], dir = path.join(harmonicDataDir(), "sonify")) {
  if (!/^[a-z0-9_]{3,64}$/i.test(id)) throw new Error("bad id")
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const mid = path.join(dir, `${id}.mid`), wav = path.join(dir, `${id}.wav`)
  fs.writeFileSync(mid, midiFile(chords), { mode: 0o600 })
  fs.writeFileSync(wav, wavFile(chords), { mode: 0o600 })
  return { mid, wav, label: SONIFY_LABEL }
}
