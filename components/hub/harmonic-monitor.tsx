"use client"

import { useState, useEffect, useRef } from "react"

// Design-constant watch frequencies (not measurements). Amplitudes below are measured
// from the microphone with a Web Audio FFT only after the operator presses LISTEN.
const FREQUENCIES = [
  { hz: 7.83, name: "Schumann", color: "#22c55e" },
  { hz: 33, name: "Shadow", color: "#8b5cf6" },
  { hz: 42, name: "PRIME", color: "#06b6d4" },
  { hz: 44, name: "Diamond", color: "#3b82f6" },
  { hz: 46, name: "GLM46", color: "#f59e0b" },
  { hz: 108, name: "Nexus", color: "#ec4899" },
  { hz: 432, name: "Harmonic", color: "#10b981" },
]

const DB_FLOOR = -110
const DB_CEIL = -30

/** dB at the FFT bin nearest `hz`. Exported for tests. */
export function dbAtHz(spectrum: Float32Array, sampleRate: number, fftSize: number, hz: number): number {
  const bin = Math.round((hz * fftSize) / sampleRate)
  const v = spectrum[Math.max(0, Math.min(spectrum.length - 1, bin))]
  return Number.isFinite(v) ? v : DB_FLOOR
}

export function HarmonicMonitor() {
  const [levels, setLevels] = useState<number[] | null>(null) // dB per frequency, null = not listening
  const [status, setStatus] = useState("not measuring — press LISTEN to analyse the microphone")
  const stopRef = useRef<(() => void) | null>(null)

  useEffect(() => () => stopRef.current?.(), [])

  const listen = async () => {
    if (stopRef.current) {
      stopRef.current()
      stopRef.current = null
      setLevels(null)
      setStatus("not measuring — press LISTEN to analyse the microphone")
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } })
      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 32768
      analyser.smoothingTimeConstant = 0.6
      ctx.createMediaStreamSource(stream).connect(analyser)
      const buf = new Float32Array(analyser.frequencyBinCount)
      const timer = setInterval(() => {
        analyser.getFloatFrequencyData(buf)
        setLevels(FREQUENCIES.map((f) => dbAtHz(buf, ctx.sampleRate, analyser.fftSize, f.hz)))
      }, 500)
      setStatus(`measuring mic · ${ctx.sampleRate} Hz · FFT bin ${(ctx.sampleRate / analyser.fftSize).toFixed(2)} Hz (most mics roll off below ~20 Hz)`)
      stopRef.current = () => {
        clearInterval(timer)
        stream.getTracks().forEach((t) => t.stop())
        void ctx.close()
      }
    } catch (e) {
      setStatus(`microphone unavailable: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-gray-500 font-mono">{status}</span>
        <button onClick={listen} className="text-xs font-mono border border-gray-700 rounded px-2 py-0.5 text-gray-300 hover:border-cyan-500">
          {stopRef.current ? "STOP" : "LISTEN"}
        </button>
      </div>
      {FREQUENCIES.map((freq, i) => {
        const db = levels ? levels[i] : null
        const frac = db === null ? 0 : Math.max(0, Math.min(1, (db - DB_FLOOR) / (DB_CEIL - DB_FLOOR)))
        return (
          <div key={freq.hz} className="flex items-center gap-3">
            <div className="w-16 text-xs text-gray-500 font-mono">{freq.hz}Hz</div>
            <div className="w-16 text-xs text-gray-400">{freq.name}</div>
            <div className="flex-1 h-4 bg-gray-800 rounded overflow-hidden">
              <div
                className="h-full transition-all duration-300 rounded"
                style={{ width: `${frac * 100}%`, backgroundColor: freq.color, boxShadow: `0 0 10px ${freq.color}50` }}
              />
            </div>
            <div className="w-16 text-xs text-gray-500 font-mono text-right">{db === null ? "—" : `${db.toFixed(0)} dB`}</div>
          </div>
        )
      })}
    </div>
  )
}
