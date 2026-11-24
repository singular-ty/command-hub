/**
 * Truth Lens runner — spawns the Python tools in scripts/truth-lens with a fixed argv (no shell),
 * validated targets, contained run directories and hard timeouts. Offline (--from-run) by default;
 * the network is only touched when the operator explicitly asks for live.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { spawn } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import { AXIOS_COMMANDS, BOARD_COLUMNS, SONG_PHASES, type AxiosCommand, isAxiosCommand } from "./catalog"

export const OFFLINE_TIMEOUT_MS = 60_000
export const LIVE_TIMEOUT_MS = 12 * 60_000
const MAX_TARGET = 400
const MAX_OUT = 2_000_000

export function repoRoot(): string {
  return process.env.TRUTH_LENS_REPO_ROOT?.trim() || process.cwd()
}
export function scriptsDir(): string {
  return path.join(repoRoot(), "scripts", "truth-lens")
}
export function fixtureRunsDir(): string {
  return path.join(scriptsDir(), "fixtures", "runs")
}
export function dataRoot(): string {
  return process.env.TRUTH_LENS_DATA?.trim() || "/workspace/deliverables/truth-lens"
}
export function pythonBin(): string {
  return process.env.TRUTH_LENS_PYTHON?.trim() || "python3"
}
export function memoryFile(): string {
  return process.env.TRUTH_LENS_MEMORY?.trim() || path.join(dataRoot(), "axios", "memory.jsonl")
}

export function resonanceDir(): string {
  return process.env.TRUTH_LENS_RESONANCE_DIR?.trim() || path.join(dataRoot(), "resonance")
}

/** Commands axios.py in this checkout actually accepts (RESONANCE / PATTERN_BOARD land with the resonance engine). */
export function availableCommands(): AxiosCommand[] {
  let src = ""
  try {
    src = fs.readFileSync(path.join(scriptsDir(), "axios.py"), "utf8")
  } catch {
    return []
  }
  const m = src.match(/COMMANDS = \(([\s\S]*?)\)\n/)
  const py = m ? [...m[1].matchAll(/"([A-Z_]+)"/g)].map((x) => x[1]) : []
  return AXIOS_COMMANDS.filter((c) => py.includes(c.id)).map((c) => c.id)
}

/** Writable output root for hub-initiated runs (falls back to the OS temp dir). */
export function outRoot(): string {
  const preferred = path.join(dataRoot(), "hub-runs")
  try {
    fs.mkdirSync(preferred, { recursive: true })
    fs.accessSync(preferred, fs.constants.W_OK)
    return preferred
  } catch {
    const tmp = path.join(os.tmpdir(), "truth-lens-hub")
    fs.mkdirSync(tmp, { recursive: true })
    return tmp
  }
}

export class InputError extends Error {}

export function validateTarget(t: unknown): string {
  if (typeof t !== "string") throw new InputError("target must be a string")
  const s = t.trim()
  if (!s) throw new InputError("target is empty")
  if (s.length > MAX_TARGET) throw new InputError(`target longer than ${MAX_TARGET} chars`)
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s)) throw new InputError("target has control characters")
  if (s.startsWith("-")) throw new InputError("target may not start with '-'")
  return s
}

function realOrNull(p: string): string | null {
  try {
    return fs.realpathSync(p)
  } catch {
    return null
  }
}

export function allowedRunRoots(): string[] {
  return [fixtureRunsDir(), dataRoot()].map(realOrNull).filter((x): x is string => Boolean(x))
}

/** A run dir must exist, contain graph.json and resolve (after symlinks) inside an allowed root. */
export function resolveRunDir(p: unknown): string {
  if (typeof p !== "string" || !p.trim()) throw new InputError("runDir must be a path string")
  const raw = path.isAbsolute(p) ? p : path.join(fixtureRunsDir(), p)
  const real = realOrNull(raw)
  if (!real) throw new InputError("runDir not found")
  const ok = allowedRunRoots().some((root) => real === root || real.startsWith(root + path.sep))
  if (!ok) throw new InputError("runDir is outside the Truth Lens run roots")
  if (!fs.existsSync(path.join(real, "graph.json"))) throw new InputError("runDir has no graph.json (not a hunt run)")
  return real
}

export interface RunInfo {
  dir: string
  label: string
  source: "fixture" | "data"
  target: string | null
  nodes: number | null
  mtime: string
}

function walkRuns(root: string, depth: number, acc: string[]) {
  if (depth < 0 || acc.length > 200) return
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return
  }
  if (entries.some((e) => e.isFile() && e.name === "graph.json")) acc.push(root)
  for (const e of entries) {
    if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "raw" && e.name !== "node_modules") walkRuns(path.join(root, e.name), depth - 1, acc)
  }
}

export function listRuns(): RunInfo[] {
  const out: RunInfo[] = []
  const roots: Array<[string, RunInfo["source"]]> = [
    [fixtureRunsDir(), "fixture"],
    [dataRoot(), "data"],
  ]
  for (const [root, source] of roots) {
    const dirs: string[] = []
    walkRuns(root, 5, dirs)
    for (const d of dirs) {
      let target: string | null = null
      let nodes: number | null = null
      try {
        const run = JSON.parse(fs.readFileSync(path.join(d, "run.json"), "utf8"))
        const t = run.target ?? run.result?.target ?? run.result?.query
        target = typeof t === "string" ? t : null
      } catch {
        /* no run.json */
      }
      try {
        const st = fs.statSync(path.join(d, "graph.json"))
        if (st.size < 8_000_000) {
          const g = JSON.parse(fs.readFileSync(path.join(d, "graph.json"), "utf8"))
          nodes = Array.isArray(g.nodes) ? g.nodes.length : g.nodes ? Object.keys(g.nodes).length : null
        }
      } catch {
        /* unreadable graph */
      }
      out.push({ dir: d, label: path.relative(root, d) || path.basename(d), source, target, nodes, mtime: fs.statSync(d).mtime.toISOString() })
    }
  }
  return out.sort((a, b) => (a.source === b.source ? b.mtime.localeCompare(a.mtime) : a.source === "fixture" ? -1 : 1))
}

export interface AxiosRequest {
  command: AxiosCommand
  target: string
  runDir?: string
  live?: boolean
}

export interface BuiltCall {
  argv: string[]
  outDir: string
  live: boolean
  timeoutMs: number
}

function slug(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60) || "target"
}

/** Pure argv builder (unit-tested). Throws InputError on anything the kernel command cannot take. */
export function buildAxiosCall(body: unknown, now = new Date()): BuiltCall {
  const b = (body ?? {}) as Record<string, unknown>
  if (!isAxiosCommand(b.command)) throw new InputError(`command must be one of ${AXIOS_COMMANDS.map((c) => c.id).join(", ")}`)
  const spec = AXIOS_COMMANDS.find((c) => c.id === b.command)!
  const target = validateTarget(b.target)
  const live = b.live === true
  if (live && !spec.canLive) throw new InputError(`${spec.id} has no live mode`)
  if (spec.requires && !availableCommands().includes(spec.id)) throw new InputError(`${spec.id} is not in this checkout yet (lands with the ${spec.requires} engine)`)
  if (spec.id === "MEMORY_UPLOAD" && !/^[[{]/.test(target)) throw new InputError("MEMORY_UPLOAD takes inline JSON (object or array), not a path")
  if (spec.id === "MEMORY_UPLOAD") {
    try {
      JSON.parse(target)
    } catch {
      throw new InputError("MEMORY_UPLOAD target is not valid JSON")
    }
  }
  const runDir = b.runDir ? resolveRunDir(b.runDir) : undefined
  if (spec.needsRun === "required" && !runDir) throw new InputError(`${spec.id} reads a hunt graph: pick a saved run`)
  if (!runDir && ["OSINT_RECON", "NEGATIVE_SPACE", "PATENT_HUNT"].includes(spec.id) && !live)
    throw new InputError(`${spec.id} without a saved run starts a live hunt: pick a run or set live:true`)
  const stamp = now.toISOString().replace(/[:.]/g, "-")
  if (spec.id === "SONG" && b.phase !== undefined && !(SONG_PHASES as readonly string[]).includes(String(b.phase)))
    throw new InputError(`phase must be one of ${SONG_PHASES.join(", ")}`)
  // SONG keeps one case dir per target so start / end / return stamps accumulate across sessions.
  const outDir =
    spec.requires === "resonance"
      ? resonanceDir()
      : spec.id === "SONG"
        ? path.join(outRoot(), "song", slug(target))
        : path.join(outRoot(), spec.id.toLowerCase(), `${slug(target)}-${stamp}`)
  const argv = [path.join(scriptsDir(), "axios.py"), spec.id, target, "--out", outDir]
  if (spec.id === "SONG") argv.push("--phase", b.phase === undefined ? "auto" : String(b.phase))
  if (spec.requires === "resonance" || spec.id === "GLYPH") argv.push("--resonance-memory", path.join(resonanceDir(), "resonance_memory.jsonl"))
  if (spec.id === "GLYPH" && b.asAgent !== undefined) {
    // AXIOGLYPH-X PriestGate: which agent speaks (role comes from the roster in glyph_private.py; keys never leave the box)
    if (typeof b.asAgent !== "string" || !/^[A-Za-z][A-Za-z0-9:_-]{1,31}$/.test(b.asAgent)) throw new InputError("asAgent must look like AXIOS, HEIMDALL or SQUAD:NAME")
    argv.push("--as-agent", b.asAgent.toUpperCase())
  }
  if (spec.id === "PATTERN_BOARD" && b.move) {
    const mv = b.move as Record<string, unknown>
    if (typeof mv.patternId !== "string" || !/^pat:[A-Za-z0-9_-]{4,40}$/.test(mv.patternId)) throw new InputError("move.patternId must look like pat:xxxx")
    if (!(BOARD_COLUMNS as readonly string[]).includes(String(mv.column))) throw new InputError(`move.column must be one of ${BOARD_COLUMNS.join(", ")}`)
    const why = typeof mv.why === "string" ? mv.why.trim().slice(0, 500) : ""
    if (!why) throw new InputError("a board move needs a why")
    argv.push("--move", mv.patternId, String(mv.column), "--why", why)
    if (typeof mv.source === "string" && mv.source.trim()) argv.push("--source", validateTarget(mv.source))
  }
  if (runDir) argv.push("--from-run", runDir)
  if (live && ["SHADOW_DRIFT_TRACE", "CONTRADICTION_SCAN", "DISCONFIRM"].includes(spec.id)) argv.push("--live")
  if (spec.id === "MEMORY_UPLOAD" || spec.id === "MEMORY_RECALL") argv.push("--memory", memoryFile())
  const touchesNet = live && (!runDir || ["SHADOW_DRIFT_TRACE", "CONTRADICTION_SCAN", "DISCONFIRM"].includes(spec.id))
  return { argv, outDir, live: touchesNet, timeoutMs: touchesNet ? LIVE_TIMEOUT_MS : OFFLINE_TIMEOUT_MS }
}

export function buildHuntCall(body: unknown, now = new Date()): BuiltCall {
  const b = (body ?? {}) as Record<string, unknown>
  if (b.live !== true) throw new InputError("hunt is always live (it searches the web): set live:true to confirm")
  const target = validateTarget(b.target)
  const it = Number.isInteger(b.iterations) ? Math.min(Math.max(b.iterations as number, 1), 4) : 2
  const stamp = now.toISOString().replace(/[:.]/g, "-")
  const outDir = path.join(outRoot(), "hunt", `${slug(target)}-${stamp}`)
  const argv = [path.join(scriptsDir(), "hunt.py"), target, "--iterations", String(it), "--out", outDir]
  if (b.absence === true) argv.push("--absence")
  if (b.deeper === true) argv.push("--deeper")
  return { argv, outDir, live: true, timeoutMs: LIVE_TIMEOUT_MS }
}

export function sanitize(text: string): string {
  return text
    .replace(/sk-[a-zA-Z0-9_-]{10,}/g, "[redacted]")
    .replace(/\b(BSA|xai-|gsk_)[A-Za-z0-9_-]{16,}/g, "[redacted]")
    .replace(/-----BEGIN[\s\S]*?-----END[^-]+-----/g, "[redacted-pem]")
}

export interface PyResult {
  ok: boolean
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  ms: number
}

export function runPython(argv: string[], timeoutMs: number, cwd = scriptsDir()): Promise<PyResult> {
  const t0 = Date.now()
  return new Promise((resolve) => {
    const child = spawn(pythonBin(), argv, {
      cwd,
      env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8" },
      stdio: ["ignore", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill("SIGKILL")
    }, timeoutMs)
    child.stdout.on("data", (d) => {
      if (stdout.length < MAX_OUT) stdout += d.toString()
    })
    child.stderr.on("data", (d) => {
      if (stderr.length < MAX_OUT) stderr += d.toString()
    })
    child.on("error", (err) => {
      clearTimeout(timer)
      resolve({ ok: false, exitCode: null, stdout: "", stderr: sanitize(err.message), timedOut: false, ms: Date.now() - t0 })
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ ok: code === 0 && !timedOut, exitCode: code, stdout: sanitize(stdout), stderr: sanitize(stderr).slice(-8000), timedOut, ms: Date.now() - t0 })
    })
  })
}

/** Collect the JSON/markdown artifacts a run wrote (top level of outDir only, size-capped). */
export function readArtifacts(outDir: string): { json: Record<string, unknown>; markdown: Record<string, string> } {
  const json: Record<string, unknown> = {}
  const markdown: Record<string, string> = {}
  let names: string[] = []
  try {
    names = fs.readdirSync(outDir)
  } catch {
    return { json, markdown }
  }
  for (const n of names) {
    const p = path.join(outDir, n)
    let st: fs.Stats
    try {
      st = fs.statSync(p)
    } catch {
      continue
    }
    if (!st.isFile() || st.size > MAX_OUT) continue
    if (n.endsWith(".json")) {
      try {
        json[n] = JSON.parse(fs.readFileSync(p, "utf8"))
      } catch {
        /* partial file */
      }
    } else if (n.endsWith(".md")) markdown[n] = sanitize(fs.readFileSync(p, "utf8"))
  }
  return { json, markdown }
}

const MEDIA_TYPES: Record<string, string> = { ".wav": "audio/wav", ".png": "image/png" }
const MAX_MEDIA = 40_000_000

/** Song / glyph media a run wrote: .wav / .png only, resolved (after symlinks) inside the data / hub-run roots. */
export function resolveMediaFile(p: unknown): { file: string; contentType: string; size: number } {
  if (typeof p !== "string" || !p.trim()) throw new InputError("file must be a path string")
  if (!path.isAbsolute(p)) throw new InputError("file must be an absolute path from a run result")
  const ext = path.extname(p).toLowerCase()
  const contentType = MEDIA_TYPES[ext]
  if (!contentType) throw new InputError("only .wav and .png artifacts are served")
  const real = realOrNull(p)
  if (!real) throw new InputError("file not found")
  const roots = [dataRoot(), outRoot(), resonanceDir()].map(realOrNull).filter((x): x is string => Boolean(x))
  if (!roots.some((root) => real.startsWith(root + path.sep))) throw new InputError("file is outside the Truth Lens data roots")
  const st = fs.statSync(real)
  if (!st.isFile() || st.size > MAX_MEDIA) throw new InputError("not a servable file")
  return { file: real, contentType, size: st.size }
}

export async function bridge(op: "taxonomy" | "grade" | "tier" | "recall" | "engagement", arg: Record<string, unknown> = {}) {
  const r = await runPython([path.join(scriptsDir(), "hub_bridge.py"), op, JSON.stringify(arg)], OFFLINE_TIMEOUT_MS)
  try {
    const parsed = JSON.parse(r.stdout.trim().split("\n").pop() || "{}")
    return { ...parsed, ms: r.ms } as { ok: boolean; result?: unknown; error?: string; ms: number }
  } catch {
    return { ok: false, error: r.stderr || `bridge exit ${r.exitCode}`, ms: r.ms }
  }
}
