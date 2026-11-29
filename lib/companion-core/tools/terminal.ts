/**
 * Companion Core — command execution inside a designated workspace: terminal.*, git.*, dev.* and the
 * Windows / WSL2 bridges. Commands run as child processes of the hub (never the live container's checkout — policy
 * enforces that), with a scrubbed environment (no tokens/keys), a timeout, bounded output, and cancellation via the
 * task's AbortSignal or terminal.cancel_job. Destructive / privileged command shapes are escalated so policy routes
 * them to a human approval (Heimdall) instead of running.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import { spawn, spawnSync } from "node:child_process"
import type { RiskClass, ToolContext, ToolDef, ToolResult } from "../types"
import { int, obj, str } from "./registry"
import { resolveIn } from "./workspace"

const MAX_OUT = 64_000
const SECRET_ENV = /(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE|CREDENTIAL|COOKIE|SESSION|MNEMONIC|SEED|AUTH)/i

/** Command shapes that are destructive (irreversible in the workspace or its history). */
const DESTRUCTIVE = [
  /\brm\s+(-[a-z]*r[a-z]*f?|-[a-z]*f[a-z]*r)\b/i, /\bgit\s+reset\s+--hard\b/, /\bgit\s+clean\s+-[a-z]*f/, /\bgit\s+branch\s+-D\b/,
  /\bgit\s+push\b[^|;&]*(--force|-f\b|--delete|:)/, /\bgit\s+checkout\s+--\s+\./, /\bgit\s+stash\s+(drop|clear)\b/, /\bfind\b[^|;&]*-delete\b/,
  /\bRemove-Item\b[^|;&]*-Recurse/i, /\brmdir\s+\/s\b/i, /\bdel\s+\/[sq]\b/i, /\btruncate\b/, /\bshred\b/, />\s*\/dev\/sd/, /\bdd\s+if=/,
]
/** Privileged: OS/admin, production deploy, paid compute, credentials, publishing, network exposure, any push. */
const PRIVILEGED = [
  /\bsudo\b/, /\bsu\s/, /\bdoas\b/, /\bchown\b/, /\bmkfs/, /\bmount\b/, /\bsystemctl\b/, /\bservice\s+\S+\s+(start|stop|restart)/, /\bshutdown\b|\breboot\b/,
  /\bdocker\b|\bpodman\b|\bkubectl\b/, /\bdeploy\.sh\b|\bvercel\b[^|;&]*--prod|\bnpm\s+publish\b|\bpnpm\s+publish\b|\bcargo\s+publish\b/,
  /\bgit\s+push\b/, /\bgh\s+(pr\s+merge|release|secret|auth)\b/, /\b(ngrok|cloudflared|tailscale\s+(up|funnel|serve))\b/, /0\.0\.0\.0/, /\bufw\b|\biptables\b|\bnetsh\b/i,
  /\breg(\.exe)?\s+(add|delete)\b/i, /\bSet-ExecutionPolicy\b|\bNew-Service\b|\bStart-Process\b[^|;&]*-Verb\s+RunAs/i, /\bbcdedit\b|\bdiskpart\b/i,
  /\b(runpodctl|vastai|akash)\b/, /\bssh-keygen\b|\bgpg\s+--(gen-key|delete)/, /\bpasswd\b/, /\bcurl\b[^|;&]*\|\s*(ba)?sh\b|\bwget\b[^|;&]*\|\s*(ba)?sh\b|\biwr\b[^|;&]*\|\s*iex\b/i,
  /\bwsl(\.exe)?\s+--(unregister|shutdown|install|import)\b/i, /\bchmod\s+[0-7]*[67][0-7]{2}\s+\//,
]

/** A command that names an authorization/identity path is privileged (best-effort text match; file tools check exactly). */
const AUTHZ_IN_CMD = /((^|[\s/"'])companion\/(identity\.yaml|SOUL\.md|USER\.md|MEMORY\.md|METHODOLOGY\.md)|companion-state|lib\/security\/|lib\/policy-engine\/|companion-core\/policy\/|companion-core\/identity\/|middleware\.ts|INTEGRITY_BASELINE|scripts\/integrity\/|(^|[\s/])\.env\b)/

export function classifyCommand(cmd: string): RiskClass {
  if (PRIVILEGED.some((re) => re.test(cmd))) return "privileged"
  if (AUTHZ_IN_CMD.test(cmd)) return "privileged"
  const st = process.env.COMPANION_STATE_DIR?.trim()
  if (/(^|[\s/"'])identity\/(identity\.yaml|SOUL\.md|USER\.md|MEMORY\.md|METHODOLOGY\.md)\b/.test(cmd) || (st && cmd.includes(st))) return "privileged"
  if (DESTRUCTIVE.some((re) => re.test(cmd))) return "destructive"
  return "exec"
}

export function scrubbedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const out: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(process.env)) if (!SECRET_ENV.test(k)) out[k] = v
  return { ...out, CI: "1", FORCE_COLOR: "0", ...extra } as unknown as NodeJS.ProcessEnv
}

interface Job {
  id: string
  command: string
  cwd: string
  startedAt: string
  endedAt: string | null
  exitCode: number | null
  signal: string | null
  stdout: string
  stderr: string
  pid: number | null
  done: Promise<void>
  kill: () => void
}
const jobs = new Map<string, Job>()

function cap(s: string): string {
  return s.length > MAX_OUT ? s.slice(0, 4000) + `\n…[${s.length - MAX_OUT} bytes elided]…\n` + s.slice(-(MAX_OUT - 4000)) : s
}

export function startProcess(file: string, args: string[], cwd: string, opts: { timeoutMs: number; signal?: AbortSignal; input?: string }): Job {
  const jid = `job_${crypto.randomBytes(5).toString("hex")}`
  const child = spawn(file, args, { cwd, env: scrubbedEnv(), detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"] })
  const job: Job = { id: jid, command: [file, ...args].join(" ").slice(0, 2000), cwd, startedAt: new Date().toISOString(), endedAt: null, exitCode: null, signal: null, stdout: "", stderr: "", pid: child.pid ?? null, done: Promise.resolve(), kill: () => {} }
  const kill = () => {
    try {
      if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGTERM")
      else child.kill("SIGTERM")
    } catch {
      /* already gone */
    }
  }
  job.kill = kill
  const timer = setTimeout(kill, opts.timeoutMs)
  const onAbort = () => kill()
  opts.signal?.addEventListener("abort", onAbort, { once: true })
  child.stdout.on("data", (d: Buffer) => (job.stdout = cap(job.stdout + d.toString("utf8"))))
  child.stderr.on("data", (d: Buffer) => (job.stderr = cap(job.stderr + d.toString("utf8"))))
  if (opts.input !== undefined) child.stdin.end(opts.input)
  else child.stdin.end()
  job.done = new Promise((resolve) => {
    child.on("error", (e) => {
      job.stderr += `\nspawn error: ${e.message}`
      job.exitCode = -1
    })
    child.on("close", (code, sig) => {
      clearTimeout(timer)
      opts.signal?.removeEventListener("abort", onAbort)
      job.exitCode = code ?? (job.exitCode ?? null)
      job.signal = sig
      job.endedAt = new Date().toISOString()
      resolve()
    })
  })
  jobs.set(jid, job)
  if (jobs.size > 200) jobs.delete(jobs.keys().next().value as string)
  return job
}

const view = (j: Job) => ({ jobId: j.id, command: j.command, cwd: j.cwd, running: j.endedAt === null, exitCode: j.exitCode, signal: j.signal, startedAt: j.startedAt, endedAt: j.endedAt, stdout: j.stdout, stderr: j.stderr })

function wsCwd(ctx: ToolContext, sub?: unknown): string {
  if (!ctx.workspace) throw new Error("no workspace selected for this task")
  return sub ? resolveIn(ctx.workspace, String(sub)).abs : fs.realpathSync(ctx.workspace)
}

async function runAndWait(file: string, args: string[], ctx: ToolContext, opts: { cwd?: unknown; timeoutMs?: unknown; background?: unknown; input?: string }): Promise<ToolResult> {
  try {
    const cwd = wsCwd(ctx, opts.cwd)
    const timeoutMs = Math.min(Math.max(Number(opts.timeoutMs) || 120_000, 1000), 900_000)
    const job = startProcess(file, args, cwd, { timeoutMs, signal: ctx.signal, input: opts.input })
    if (opts.background) return { ok: true, data: { jobId: job.id, running: true, note: "poll terminal.get_job_status" } }
    await job.done
    const v = view(job)
    return { ok: v.exitCode === 0, data: v, ...(v.exitCode === 0 ? {} : { error: `exit ${v.exitCode}${v.signal ? ` (${v.signal})` : ""}` }) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

function which(bin: string): string | null {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [bin], { encoding: "utf8" })
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() || null : null
}

export function detectEnvironments() {
  let procVersion = ""
  try {
    procVersion = fs.readFileSync("/proc/version", "utf8")
  } catch {
    /* not linux */
  }
  const isWsl = /microsoft/i.test(procVersion) || Boolean(process.env.WSL_DISTRO_NAME)
  const inContainer = fs.existsSync("/.dockerenv") || fs.existsSync("/run/.containerenv")
  const pwsh = which("pwsh") || which("powershell.exe") || which("powershell")
  const wslExe = which("wsl.exe") || which("wsl")
  return {
    current: { platform: process.platform, arch: process.arch, release: os.release(), wsl: isWsl, wslDistro: process.env.WSL_DISTRO_NAME ?? null, container: inContainer, node: process.version },
    windows: { reachable: process.platform === "win32" || Boolean(pwsh && /\.exe$|^\/mnt\/c\//i.test(pwsh)), powershell: pwsh },
    wsl: { reachable: isWsl || Boolean(wslExe), wslExe },
    shells: { bash: which("bash"), sh: which("sh"), cmd: which("cmd.exe") },
  }
}

const cmdParams = obj({ command: str("shell command line", 8000), cwd: str("subdirectory of the workspace", 500), timeoutMs: int("timeout ms (≤900000)", 1000, 900_000), background: { type: "boolean", description: "return a jobId immediately" } }, ["command"])
const classifyCmd = (a: Record<string, unknown>) => classifyCommand(String(a.command ?? ""))

export const TERMINAL_TOOLS: ToolDef[] = [
  {
    name: "terminal.run_workspace_command",
    risk: "exec",
    description: "Run a bash command inside the selected designated workspace (scrubbed env, timeout, bounded output). Destructive/privileged shapes are escalated to human approval",
    parameters: cmdParams,
    classify: classifyCmd,
    run: (a, ctx) => runAndWait(process.platform === "win32" ? "cmd.exe" : "bash", process.platform === "win32" ? ["/d", "/s", "/c", String(a.command)] : ["-c", String(a.command)], ctx, a),
  },
  {
    name: "terminal.get_job_status",
    risk: "read",
    description: "Status and captured output of a background job",
    parameters: obj({ jobId: str("job id", 40) }, ["jobId"]),
    run: async (a) => {
      const j = jobs.get(String(a.jobId))
      return j ? { ok: true, data: view(j) } : { ok: false, error: "unknown job" }
    },
  },
  {
    name: "terminal.cancel_job",
    risk: "exec",
    description: "Cancel a running background job (SIGTERM to its process group)",
    parameters: obj({ jobId: str("job id", 40) }, ["jobId"]),
    run: async (a) => {
      const j = jobs.get(String(a.jobId))
      if (!j) return { ok: false, error: "unknown job" }
      j.kill()
      await Promise.race([j.done, new Promise((r) => setTimeout(r, 3000))])
      return { ok: true, data: view(j) }
    },
  },
  { name: "os.list_environments", risk: "read", description: "Which execution environments this hub process can reach (Linux/WSL2/Windows/container) — detected, not assumed", parameters: obj(), run: async () => ({ ok: true, data: detectEnvironments() }) },
  {
    name: "os.get_resources",
    risk: "read",
    description: "CPU, memory, load and uptime of the host running the hub process",
    parameters: obj(),
    run: async () => ({ ok: true, data: { cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model ?? null, loadavg: os.loadavg(), totalMemMB: Math.round(os.totalmem() / 1048576), freeMemMB: Math.round(os.freemem() / 1048576), uptimeS: Math.round(os.uptime()), hostname: os.hostname() } }),
  },
  {
    name: "wsl.run_workspace_command",
    risk: "exec",
    description: "Run a command in WSL2 (via wsl.exe from Windows, or directly when the hub already runs inside WSL)",
    parameters: obj({ command: str("bash command", 8000), distro: str("WSL distribution", 80), cwd: str("subdirectory of the workspace", 500), timeoutMs: int("timeout ms", 1000, 900_000) }, ["command"]),
    classify: classifyCmd,
    run: async (a, ctx) => {
      const env = detectEnvironments()
      if (env.current.wsl) return runAndWait("bash", ["-c", String(a.command)], ctx, a)
      if (!env.wsl.wslExe) return { ok: false, error: "WSL is not reachable from this host (no wsl.exe; not running inside WSL)" }
      return runAndWait(env.wsl.wslExe, [...(a.distro ? ["-d", String(a.distro)] : []), "--", "bash", "-c", String(a.command)], ctx, a)
    },
  },
  {
    name: "windows.run_workspace_command",
    risk: "exec",
    description: "Run a PowerShell command on Windows (native, or through WSL interop powershell.exe)",
    parameters: obj({ command: str("PowerShell command", 8000), cwd: str("subdirectory of the workspace", 500), timeoutMs: int("timeout ms", 1000, 900_000) }, ["command"]),
    classify: classifyCmd,
    run: async (a, ctx) => {
      const env = detectEnvironments()
      if (!env.windows.reachable || !env.windows.powershell) return { ok: false, error: "Windows PowerShell is not reachable from this host" }
      return runAndWait(env.windows.powershell, ["-NoProfile", "-NonInteractive", "-Command", String(a.command)], ctx, a)
    },
  },
  { name: "git.status", risk: "read", description: "git status --short --branch of the workspace", parameters: obj(), run: (_a, ctx) => runAndWait("git", ["status", "--short", "--branch"], ctx, {}) },
  { name: "git.diff", risk: "read", description: "git diff (unstaged + staged) of the workspace, optionally for one path", parameters: obj({ path: str("optional path", 500), staged: { type: "boolean" } }), run: (a, ctx) => runAndWait("git", ["diff", ...(a.staged ? ["--cached"] : []), "--", ...(a.path ? [resolveIn(wsCwd(ctx), String(a.path)).rel] : [])], ctx, {}) },
  { name: "git.log", risk: "read", description: "Recent commits (oneline)", parameters: obj({ n: int("count", 1, 200) }), run: (a, ctx) => runAndWait("git", ["log", "--oneline", "--decorate", "-n", String(Number(a.n ?? 20))], ctx, {}) },
  {
    name: "git.branch",
    risk: "write",
    description: "Create and switch to a new local branch (never deletes, never pushes)",
    parameters: obj({ name: str("branch name", 120) }, ["name"]),
    run: async (a, ctx) => {
      const n = String(a.name)
      if (!/^[A-Za-z0-9._/-]{1,120}$/.test(n) || n.startsWith("-") || /^(main|master)$/.test(n)) return { ok: false, error: "invalid branch name" }
      return runAndWait("git", ["switch", "-c", n], ctx, {})
    },
  },
  {
    name: "git.commit",
    risk: "write",
    description: "Stage the given paths (or all changes) and commit on the current local branch. Never pushes; refuses on main/master",
    parameters: obj({ message: str("commit message", 2000), paths: { type: "array", items: str("path", 500) } }, ["message"]),
    run: async (a, ctx) => {
      try {
        const cwd = wsCwd(ctx)
        const br = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd, encoding: "utf8" }).stdout.trim()
        if (/^(main|master)$/.test(br)) return { ok: false, error: `refusing to commit on ${br}; create a branch first (git.branch)` }
        const paths = Array.isArray(a.paths) && a.paths.length ? (a.paths as string[]).map((p) => resolveIn(cwd, p).rel) : ["-A"]
        const add = spawnSync("git", ["add", ...(paths[0] === "-A" ? ["-A"] : ["--", ...paths])], { cwd, encoding: "utf8" })
        if (add.status !== 0) return { ok: false, error: add.stderr.slice(0, 600) }
        // Use the repo's configured identity; fall back to an explicit companion identity (never invents the operator's)
        const hasId = spawnSync("git", ["config", "user.email"], { cwd, encoding: "utf8" }).stdout.trim()
        const who = (process.env.COMPANION_CORE_GIT_AUTHOR?.trim() || "Companion Core <companion-core@localhost>").match(/^(.*?)\s*<([^>]+)>$/)
        const idArgs = hasId || !who ? [] : ["-c", `user.name=${who[1]}`, "-c", `user.email=${who[2]}`]
        return runAndWait("git", [...idArgs, "commit", "-m", String(a.message)], ctx, {})
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    },
  },
  {
    name: "dev.run_tests",
    risk: "exec",
    description: "Run the workspace's tests: vitest when configured (optional file pattern), else npm test",
    parameters: obj({ pattern: str("test file or pattern", 300), timeoutMs: int("timeout ms", 1000, 900_000) }),
    run: async (a, ctx) => {
      const cwd = wsCwd(ctx)
      const pat = String(a.pattern ?? "").replace(/[^\w./*@-]/g, "")
      const hasVitest = fs.existsSync(`${cwd}/node_modules/.bin/vitest`)
      return hasVitest ? runAndWait(`${cwd}/node_modules/.bin/vitest`, ["run", ...(pat ? [pat] : [])], ctx, { timeoutMs: a.timeoutMs ?? 600_000 }) : runAndWait("npm", ["test", "--silent"], ctx, { timeoutMs: a.timeoutMs ?? 600_000 })
    },
  },
  {
    name: "dev.typecheck",
    risk: "exec",
    description: "TypeScript typecheck (tsc --noEmit) of the workspace",
    parameters: obj({ timeoutMs: int("timeout ms", 1000, 900_000) }),
    run: (a, ctx) => runAndWait("npx", ["--no-install", "tsc", "--noEmit", "-p", "."], ctx, { timeoutMs: a.timeoutMs ?? 600_000 }),
  },
  {
    name: "dev.run_script",
    risk: "exec",
    description: "Run an npm script declared in the workspace package.json (e.g. lint, build)",
    parameters: obj({ script: str("script name", 80), timeoutMs: int("timeout ms", 1000, 900_000), background: { type: "boolean" } }, ["script"]),
    classify: (a) => (/deploy|publish|release|prod/i.test(String(a.script)) ? "privileged" : "exec"),
    run: async (a, ctx) => {
      try {
        const cwd = wsCwd(ctx)
        const pkg = JSON.parse(fs.readFileSync(`${cwd}/package.json`, "utf8")) as { scripts?: Record<string, string> }
        const s = String(a.script)
        if (!pkg.scripts?.[s]) return { ok: false, error: `no npm script "${s}" in package.json` }
        const body = pkg.scripts[s]
        if (classifyCommand(body) !== "exec") return { ok: false, error: `script "${s}" runs a ${classifyCommand(body)} command; use terminal.run_workspace_command so policy can gate it` }
        return runAndWait("npm", ["run", s, "--silent"], ctx, a)
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    },
  },
]
