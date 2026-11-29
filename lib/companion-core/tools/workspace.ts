/**
 * Companion Core — designated-workspace filesystem tools (list/read/search/write/apply_patch).
 * Every path is resolved inside the task's workspace and realpath-checked (no "..", no symlink escape). Secret-shaped
 * files are never read or written. The workspace must also be designated in policy for write/exec to be allowed.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { designatedWorkspaces, touchesAuthz } from "../policy/engine"
import type { RiskClass, ToolContext, ToolDef, ToolResult } from "../types"
import { int, obj, str } from "./registry"

const MAX_READ = 200_000
const MAX_WRITE = 400_000
const SECRET_FILE = /(^|\/)(\.env(\..*)?|.*\.pem|.*\.key|id_(rsa|ed25519|ecdsa)(\.pub)?|.*\.p12|.*\.pfx|credentials(\.json)?|\.npmrc|\.netrc|secrets?\/.*)$/i
const SKIP_DIRS = new Set([".git", "node_modules", ".next", "dist", "build", "coverage", ".turbo", "target", "local-data"])

export class WorkspacePathError extends Error {}

/** Resolve rel inside ws; throws on escape. Works for not-yet-existing files (checks nearest existing parent). */
export function resolveIn(ws: string, rel: string): { abs: string; rel: string } {
  if (typeof rel !== "string" || rel.includes("\0")) throw new WorkspacePathError("bad path")
  const root = fs.realpathSync(ws)
  const abs = path.resolve(root, rel)
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new WorkspacePathError(`path escapes workspace: ${rel}`)
  let probe = abs
  while (!fs.existsSync(probe)) probe = path.dirname(probe)
  const realProbe = fs.realpathSync(probe)
  if (realProbe !== root && !realProbe.startsWith(root + path.sep)) throw new WorkspacePathError(`symlink escapes workspace: ${rel}`)
  const r = path.relative(root, abs).replace(/\\/g, "/") || "."
  if (r.split("/").includes(".git") && r !== ".git") throw new WorkspacePathError("direct .git edits are not allowed; use git.* tools")
  return { abs, rel: r }
}

function needWs(ctx: ToolContext): string {
  if (!ctx.workspace) throw new WorkspacePathError("no workspace selected for this task")
  return ctx.workspace
}

function guard<T>(fn: () => T | Promise<T>): Promise<ToolResult> {
  return Promise.resolve()
    .then(fn)
    .then((data) => ({ ok: true, data }))
    .catch((e: Error) => ({ ok: false, error: e.message }))
}

function walk(root: string, dir: string, depth: number, out: string[], max: number) {
  if (out.length >= max || depth < 0) return
  let ents: fs.Dirent[] = []
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  ents.sort((a, b) => a.name.localeCompare(b.name))
  for (const e of ents) {
    if (out.length >= max) return
    if (SKIP_DIRS.has(e.name)) continue
    const p = path.join(dir, e.name)
    const rel = path.relative(root, p).replace(/\\/g, "/")
    out.push(e.isDirectory() ? rel + "/" : rel)
    if (e.isDirectory()) walk(root, p, depth - 1, out, max)
  }
}

const authzEscalate = (a: Record<string, unknown>): RiskClass => (typeof a.path === "string" && touchesAuthz(a.path) ? "privileged" : "write")

export const WORKSPACE_TOOLS: ToolDef[] = [
  {
    name: "workspace.list_workspaces",
    risk: "read",
    description: "Designated dev workspaces the companion may edit (from operator config), and the one selected for this task",
    parameters: obj(),
    run: async (_a, ctx) => ({ ok: true, data: { designated: designatedWorkspaces(), selected: ctx.workspace } }),
  },
  {
    name: "workspace.list_files",
    risk: "read",
    description: "List files under a directory of the selected workspace (skips .git, node_modules, build output)",
    parameters: obj({ path: str("directory relative to the workspace root", 500), depth: int("recursion depth", 0, 6), max: int("max entries", 1, 2000) }),
    run: (a, ctx) =>
      guard(() => {
        const { abs, rel } = resolveIn(needWs(ctx), String(a.path ?? "."))
        const out: string[] = []
        walk(fs.realpathSync(needWs(ctx)), abs, Number(a.depth ?? 2), out, Number(a.max ?? 400))
        return { path: rel, entries: out, truncated: out.length >= Number(a.max ?? 400) }
      }),
  },
  {
    name: "workspace.read_file",
    risk: "read",
    description: "Read a text file (optionally a 1-based line range) from the selected workspace",
    parameters: obj({ path: str("file path relative to the workspace", 500), start: int("first line (1-based; 0 is treated as 1)", 0), end: int("last line (0 = to the end of the window)", 0) }, ["path"]),
    run: (a, ctx) =>
      guard(() => {
        const { abs, rel } = resolveIn(needWs(ctx), String(a.path))
        if (SECRET_FILE.test(rel)) throw new Error(`refusing to read secret-shaped file ${rel}`)
        const st = fs.statSync(abs)
        if (!st.isFile()) throw new Error(`${rel} is not a file`)
        const text = fs.readFileSync(abs, "utf8").slice(0, MAX_READ * 4)
        const lines = text.split("\n")
        const s = Math.max(1, Number(a.start ?? 1))
        const e = Math.min(lines.length, Number(a.end) > 0 ? Math.max(Number(a.end), s) : s + 399)
        const body = lines.slice(s - 1, e).map((l, i) => `${s + i}|${l}`).join("\n").slice(0, MAX_READ)
        return { path: rel, totalLines: lines.length, start: s, end: e, content: body }
      }),
  },
  {
    name: "workspace.search",
    risk: "read",
    description: "Regex search across the selected workspace (ripgrep when installed, else grep). Returns file:line:text",
    parameters: obj({ query: str("regular expression", 300), glob: str("optional glob filter, e.g. *.ts", 80), max: int("max matches", 1, 500) }, ["query"]),
    run: (a, ctx) =>
      guard(() => {
        const ws = fs.realpathSync(needWs(ctx))
        const max = Number(a.max ?? 100)
        const hasRg = spawnSync("rg", ["--version"], { encoding: "utf8" }).status === 0
        const args = hasRg
          ? ["-n", "--no-heading", "-m", "20", "-g", "!node_modules", "-g", "!.git", "-g", "!.env*", ...(a.glob ? ["-g", String(a.glob)] : []), "-e", String(a.query), "."]
          : ["-rnE", "--exclude-dir=node_modules", "--exclude-dir=.git", "--exclude=.env*", ...(a.glob ? [`--include=${a.glob}`] : []), "-e", String(a.query), "."]
        const r = spawnSync(hasRg ? "rg" : "grep", args, { cwd: ws, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, timeout: 30_000 })
        if (r.status !== 0 && r.status !== 1) throw new Error((r.stderr || r.error?.message || "search failed").slice(0, 400))
        const lines = (r.stdout || "").split("\n").filter(Boolean)
        return { engine: hasRg ? "ripgrep" : "grep", matches: lines.slice(0, max).map((l) => l.slice(0, 400)), total: lines.length, truncated: lines.length > max }
      }),
  },
  {
    name: "workspace.write_file",
    risk: "write",
    description: "Create or overwrite a text file in the selected (designated) workspace",
    classify: authzEscalate,
    parameters: obj({ path: str("file path relative to the workspace", 500), content: str("full file content", MAX_WRITE) }, ["path", "content"]),
    run: (a, ctx) =>
      guard(() => {
        const { abs, rel } = resolveIn(needWs(ctx), String(a.path))
        if (SECRET_FILE.test(rel)) throw new Error(`refusing to write secret-shaped file ${rel}`)
        const existed = fs.existsSync(abs)
        fs.mkdirSync(path.dirname(abs), { recursive: true })
        const tmp = `${abs}.${process.pid}.tmp`
        fs.writeFileSync(tmp, String(a.content))
        fs.renameSync(tmp, abs)
        return { path: rel, bytes: Buffer.byteLength(String(a.content)), created: !existed }
      }),
  },
  {
    name: "workspace.apply_patch",
    risk: "write",
    description:
      'Edit a file with exact find/replace pairs ({"path","edits":[{"find","replace"}]}, each find must match exactly once) OR apply a unified diff ({"diff"}) via git apply --check then git apply',
    classify: (a) => {
      if (typeof a.path === "string" && touchesAuthz(a.path)) return "privileged"
      if (typeof a.diff === "string") for (const m of a.diff.matchAll(/^\+\+\+ b\/(.+)$/gm)) if (touchesAuthz(m[1])) return "privileged"
      return "write"
    },
    parameters: obj({
      path: str("file for find/replace edits", 500),
      edits: { type: "array", items: obj({ find: str("exact existing text", 100_000), replace: str("replacement text", 100_000) }, ["find", "replace"]) },
      diff: str("unified diff (git format, paths a/ b/)", MAX_WRITE),
    }),
    run: (a, ctx) =>
      guard(() => {
        const ws = fs.realpathSync(needWs(ctx))
        if (typeof a.diff === "string") {
          for (const m of a.diff.matchAll(/^(?:\+\+\+|---) [ab]\/(.+)$/gm)) resolveIn(ws, m[1])
          const check = spawnSync("git", ["apply", "--check", "--whitespace=nowarn", "-"], { cwd: ws, input: a.diff, encoding: "utf8" })
          if (check.status !== 0) throw new Error(`git apply --check failed: ${(check.stderr || "").slice(0, 600)}`)
          const r = spawnSync("git", ["apply", "--whitespace=nowarn", "-"], { cwd: ws, input: a.diff, encoding: "utf8" })
          if (r.status !== 0) throw new Error(`git apply failed: ${(r.stderr || "").slice(0, 600)}`)
          const files = [...a.diff.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1])
          return { mode: "diff", files }
        }
        const { abs, rel } = resolveIn(ws, String(a.path ?? ""))
        if (SECRET_FILE.test(rel)) throw new Error(`refusing to edit secret-shaped file ${rel}`)
        let text = fs.readFileSync(abs, "utf8")
        const edits = (a.edits as Array<{ find: string; replace: string }>) ?? []
        if (!edits.length) throw new Error("provide edits[] or diff")
        edits.forEach((e, i) => {
          const n = text.split(e.find).length - 1
          if (n !== 1) throw new Error(`edit ${i}: find text matched ${n} times (must be exactly 1)`)
          text = text.replace(e.find, () => e.replace)
        })
        fs.writeFileSync(abs, text)
        return { mode: "edits", path: rel, applied: edits.length }
      }),
  },
]
