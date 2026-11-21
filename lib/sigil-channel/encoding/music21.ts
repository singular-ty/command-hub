/**
 * Real music21 analysis through SYMTRAIN_PYTHON (scripts/sigil-channel/music21_analyze.py).
 * When SYMTRAIN_PYTHON is unset, the interpreter is missing, or music21 is not importable, this
 * returns { available: false, reason } — callers show that honestly and fall back to the
 * TS interval classifier, which is labelled as such.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

export type Music21Analysis =
  | {
      available: true
      analyzer: "music21"
      music21Version: string
      commonName: string
      pitchedCommonName: string
      quality: string
      isConsonant: boolean
      forteClass: string
      root: string
      normalOrder: number[]
    }
  | { available: false; analyzer: "music21"; reason: string }

export function music21ScriptPath(): string {
  return path.join(process.cwd(), "scripts", "sigil-channel", "music21_analyze.py")
}

function runPython(python: string, input: string, timeoutMs: number): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    let out = "", err = ""
    // Minimal child env: no hub secrets are inherited by the analyzer.
    const childEnv = Object.fromEntries(["PATH", "HOME", "LANG"].flatMap((k) => (process.env[k] ? [[k, process.env[k] as string]] : []))) as unknown as NodeJS.ProcessEnv
    const child = spawn(python, [music21ScriptPath()], { stdio: ["pipe", "pipe", "pipe"], env: childEnv })
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs)
    child.stdout.on("data", (b: Buffer) => (out += b))
    child.stderr.on("data", (b: Buffer) => (err += b))
    child.on("error", (e) => {
      clearTimeout(timer)
      resolve({ code: -1, out, err: e.message })
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ code, out, err })
    })
    child.stdin.end(input)
  })
}

export async function analyzeWithMusic21(midi: number[], env: Record<string, string | undefined> = process.env, timeoutMs = 30_000): Promise<Music21Analysis> {
  const python = env.SYMTRAIN_PYTHON?.trim()
  if (!python) return { available: false, analyzer: "music21", reason: "SYMTRAIN_PYTHON is not set" }
  if (!fs.existsSync(python)) return { available: false, analyzer: "music21", reason: `SYMTRAIN_PYTHON not found: ${python}` }
  if (!fs.existsSync(music21ScriptPath())) return { available: false, analyzer: "music21", reason: "music21_analyze.py missing" }
  const r = await runPython(python, JSON.stringify({ midi }), timeoutMs)
  let j: any = null
  try {
    j = JSON.parse(r.out.trim().split("\n").pop() || "")
  } catch {
    /* fallthrough */
  }
  if (!j) return { available: false, analyzer: "music21", reason: `python exited ${r.code}: ${(r.err || "no output").slice(-300)}` }
  if (!j.ok) return { available: false, analyzer: "music21", reason: String(j.error || "music21 failed").slice(0, 300) }
  return {
    available: true,
    analyzer: "music21",
    music21Version: String(j.music21Version),
    commonName: String(j.commonName),
    pitchedCommonName: String(j.pitchedCommonName),
    quality: String(j.quality),
    isConsonant: Boolean(j.isConsonant),
    forteClass: String(j.forteClass),
    root: String(j.root),
    normalOrder: Array.isArray(j.normalOrder) ? j.normalOrder.map(Number) : [],
  }
}
