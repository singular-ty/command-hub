/**
 * Locate the SYMTRAIN engines checkout + Python used for real training/identify.
 *   SYMTRAIN_ENGINES_DIR  singular-ty-engines checkout (needs symtrain/python/train_real.py + identify.py)
 *   SYMTRAIN_PYTHON       interpreter with numpy, pillow, jsonschema (default python3)
 * Nothing is faked when these are missing: status says what is missing.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { enginesPath, g18Path } from "@/lib/paths/data-roots"

export interface EnginesInfo {
  found: boolean
  dir: string | null
  python: string
  trainScript: string | null
  identifyScript: string | null
  candidates: string[]
}

export function resolveEngines(env: Record<string, string | undefined> = process.env): EnginesInfo {
  const python = env.SYMTRAIN_PYTHON?.trim() || "python3"
  const candidates = [env.SYMTRAIN_ENGINES_DIR?.trim(), path.resolve(process.cwd(), "..", "singular-ty-engines"), enginesPath()].filter(
    (x): x is string => Boolean(x),
  )
  for (const dir of candidates) {
    const train = path.join(dir, "symtrain", "python", "train_real.py")
    const identify = path.join(dir, "symtrain", "python", "identify.py")
    if (existsSync(train) && existsSync(identify)) return { found: true, dir, python, trainScript: train, identifyScript: identify, candidates }
  }
  return { found: false, dir: null, python, trainScript: null, identifyScript: null, candidates }
}

export interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  json: Record<string, any> | null
  timedOut: boolean
}

/** Run a Python script; parse the last JSON object printed on stdout. */
export function runPython(python: string, args: string[], opts: { timeoutMs?: number; env?: Record<string, string | undefined>; onStderr?: (s: string) => void } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(python, args, { env: { ...process.env, ...opts.env, PYTHONDONTWRITEBYTECODE: "1" }, stdio: ["ignore", "pipe", "pipe"] })
    let stdout = "", stderr = "", timedOut = false
    const t = setTimeout(() => {
      timedOut = true
      child.kill("SIGKILL")
    }, opts.timeoutMs ?? 30 * 60 * 1000)
    child.stdout.on("data", (d) => (stdout += d.toString()))
    child.stderr.on("data", (d) => {
      const s = d.toString()
      stderr += s
      opts.onStderr?.(s)
    })
    child.on("error", (err) => {
      clearTimeout(t)
      resolve({ code: null, stdout, stderr: stderr + String(err), json: null, timedOut })
    })
    child.on("close", (code) => {
      clearTimeout(t)
      let json: Record<string, any> | null = null
      const start = stdout.indexOf("{")
      if (start >= 0) {
        try {
          json = JSON.parse(stdout.slice(start))
        } catch {
          json = null
        }
      }
      resolve({ code, stdout, stderr, json, timedOut })
    })
  })
}

export async function probePythonDeps(info = resolveEngines()): Promise<{ ok: boolean; detail: string }> {
  const r = await runPython(info.python, ["-c", "import numpy, PIL, jsonschema, json; print(json.dumps({'ok': True}))"], { timeoutMs: 20_000 })
  return r.json?.ok ? { ok: true, detail: "numpy, pillow, jsonschema importable" } : { ok: false, detail: (r.stderr || "python not runnable").slice(-300) }
}
