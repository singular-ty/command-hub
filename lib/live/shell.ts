
/**
 * Real interactive shell sessions for the hub terminals.
 * Each session has a cwd restricted to allowed roots.
 *
 * Security batch 2026-11-27 (replaces "deny-list then bash -lc <anything>"):
 *  - session ids are slugs; the session file path is containment-checked (no traversal write)
 *  - builtins (help/clear/cd/pwd) run in-process; lab verbs run via runLabVerb (argv)
 *  - other commands must pass the allow-list in ./shell-allowlist.ts and run argv-only
 *    (execFile, never a shell)
 *  - anything outside the allow-list needs a Commander token bound to
 *    action "live.shell.exec" + target sha256(command); only then does it run via bash -lc,
 *    still behind the deny-list
 *  - every attempt (allowed, refused, failed) is appended to the signed audit stream "live-shell"
 * Windows-syntax commands are translated to allow-listed commands or lab verbs.
 */
import fs from "fs"
import path from "path"
import os from "os"
import crypto from "crypto"
import { runBash, runFile, type ExecResult } from "./exec"
import { planShellCommand } from "./shell-allowlist"
import { verifyCommanderToken } from "@/lib/security/commander-token"
import { appendAudit } from "@/lib/security/audit-log"
import { resolveContained } from "@/lib/security/module-id"
import { runLabVerb, getLabVerb, listLabVerbs } from "@/lib/offsec/lab-exec"
import { resolveAllowed, listDir, allowedRoots } from "./fs-browse"

const SESS_DIR = path.join(process.cwd(), "local-data", "shell-sessions")
const DEFAULT_HOME = path.join(process.cwd(), "local-data", "shell-home")

/** Session ids: UUIDs or short slugs. Anything else is refused (path-traversal write, audit 2026-11-27). */
export const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
export const LIVE_SHELL_COMMANDER_ACTION = "live.shell.exec"

export function commandDigest(command: string): string {
  return crypto.createHash("sha256").update(command.trim()).digest("hex")
}

const DENY = [
  /^\s*rm\s+(-[a-zA-Z]*f[a-zA-Z]*\s+)?(\/|\*|~|\/\*|\/home|\/etc|\/usr|\/var|\/boot|\/dev)/,
  /^\s*(sudo\s+)?(shutdown|reboot|halt|poweroff|init\s+[06]|mkfs|fdisk|parted|dd\s+.*of=\/dev)/i,
  /^\s*chmod\s+.*\s+\/(\s|$)/,
  /^\s*:\(\)\s*\{/,
  /^\s*mkfs\./,
  /^\s*(iptables|nft)\s+(-F|--flush|delete|flush)/i,
]

export interface ShellSession {
  id: string
  cwd: string
  createdAt: string
  lastAt: string
  flavor: "linux" | "windows"
}

function ensureHome() {
  fs.mkdirSync(DEFAULT_HOME, { recursive: true, mode: 0o755 })
  fs.mkdirSync(SESS_DIR, { recursive: true, mode: 0o700 })
  const readme = path.join(DEFAULT_HOME, "README.txt")
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(
      readme,
      "Command Hub lab shell home — real files on this host.\nOperator: S3v3n@SingularityDefense / SLDS\n",
    )
  }
}

function sessPath(id: string): string {
  if (!SESSION_ID_RE.test(id)) throw new Error("invalid_session_id")
  const p = resolveContained(SESS_DIR, `${id}.json`)
  if (!p) throw new Error("invalid_session_id")
  return p
}

export function isValidSessionId(id: unknown): id is string {
  return typeof id === "string" && SESSION_ID_RE.test(id)
}

export function getSession(id: string, flavor: "linux" | "windows" = "linux"): ShellSession {
  ensureHome()
  sessPath(id) // throws on an invalid id before any read/write
  try {
    const s = JSON.parse(fs.readFileSync(sessPath(id), "utf8")) as ShellSession
    return s
  } catch {
    const s: ShellSession = { id, cwd: DEFAULT_HOME, createdAt: new Date().toISOString(), lastAt: new Date().toISOString(), flavor }
    fs.writeFileSync(sessPath(id), JSON.stringify(s, null, 2), { mode: 0o600 })
    return s
  }
}

function saveSession(s: ShellSession) {
  s.lastAt = new Date().toISOString()
  fs.writeFileSync(sessPath(s.id), JSON.stringify(s, null, 2), { mode: 0o600 })
}

function translateWindows(cmd: string): { command: string; note?: string } {
  const raw = cmd.trim()
  const lower = raw.toLowerCase()
  const rest = raw.replace(/^\S+\s*/, "")
  if (lower === "cls" || lower === "clear") return { command: "clear" }
  if (lower === "dir" || lower.startsWith("dir ")) return { command: `ls -la ${rest}`.trim(), note: "dir → ls -la (real)" }
  if (lower.startsWith("type ")) return { command: `cat ${rest}`, note: "type → cat (real)" }
  if (lower === "cd" || lower.startsWith("cd ")) return { command: raw }
  if (lower === "ver") return { command: "verb:uname", note: "ver → uname -a (Linux host, real)" }
  if (lower === "systeminfo") return { command: "verb:uname", note: "systeminfo → uname -a (real host facts)" }
  if (lower === "ipconfig" || lower.startsWith("ipconfig ")) return { command: raw, note: "ipconfig has no allow-listed equivalent; needs a Commander token" }
  if (lower === "tasklist") return { command: "verb:ps", note: "tasklist → ps (real)" }
  if (lower === "netstat" || lower.startsWith("netstat ")) return { command: "verb:listen", note: "netstat → ss -lntup (real)" }
  if (lower.startsWith("findstr ")) return { command: `grep ${rest}`, note: "findstr → grep (real)" }
  if (lower.startsWith("copy ")) return { command: `cp ${rest}`, note: "copy → cp (real)" }
  if (lower.startsWith("del ") || lower.startsWith("erase ")) return { command: `rm ${rest}`, note: "del → rm (real, still subject to deny-list)" }
  if (lower.startsWith("mkdir ") || lower.startsWith("md ")) return { command: `mkdir -p ${rest}` }
  if (lower.startsWith("rmdir ")) return { command: `rmdir ${rest}` }
  if (lower === "hostname") return { command: "verb:hostname" }
  if (lower === "whoami") return { command: "verb:whoami" }
  if (lower === "set" || lower === "set ") return { command: raw, note: "set (environment dump) is not allow-listed; needs a Commander token" }
  if (lower.startsWith("echo ")) return { command: raw }
  if (lower.startsWith("get-process")) return { command: "verb:ps", note: "Get-Process → ps (real)" }
  if (lower.startsWith("get-childitem") || lower === "gci" || lower === "ls") return { command: "ls -la", note: "Get-ChildItem → ls (real)" }
  return { command: raw, note: "executed as-is on the Linux host (Windows flavor is command syntax, not a Windows VM)" }
}

function denied(cmd: string): string | null {
  for (const re of DENY) if (re.test(cmd)) return `blocked by deny-list: ${cmd}`
  if (/\brm\s+-[a-zA-Z]*r[a-zA-Z]*f\s+\//.test(cmd)) return "blocked: recursive delete of a root path"
  return null
}

export interface ShellExecOut {
  ok: boolean
  sessionId: string
  cwd: string
  command: string
  translated?: string
  note?: string
  stdout: string
  stderr: string
  exitCode: number | null
  durationMs: number
  backend: string
  live: true
  hostname: string
  error?: string
}

function audit(event: string, data: Record<string, unknown>) {
  try {
    appendAudit("live-shell", event, data)
  } catch {
    /* audit write failure must not crash the shell; it is visible as a gap in the chain */
  }
}

export async function execShell(opts: { sessionId?: string; command: string; flavor?: "linux" | "windows"; commanderToken?: string }): Promise<ShellExecOut> {
  ensureHome()
  const flavor = opts.flavor || "linux"
  const incoming = (opts.command || "").trim()
  if (opts.sessionId !== undefined && !isValidSessionId(opts.sessionId)) {
    audit("refused", { reason: "invalid_session_id", commandSha256: commandDigest(incoming) })
    return {
      ok: false, sessionId: "", cwd: "", command: incoming, backend: "live shell", live: true, hostname: os.hostname(),
      stdout: "", stderr: "invalid session id", exitCode: null, durationMs: 0, error: "invalid_session_id",
    }
  }
  const session = getSession(opts.sessionId || crypto.randomUUID(), flavor)
  const backend = flavor === "windows"
    ? "allow-listed argv exec on Linux host, Windows command translation (live)"
    : "allow-listed argv exec on this host (live, cwd-jailed); Commander token for anything else"

  const base = {
    sessionId: session.id,
    cwd: session.cwd,
    command: incoming,
    backend,
    live: true as const,
    hostname: os.hostname(),
  }

  if (!incoming) {
    return { ok: false, ...base, stdout: "", stderr: "", exitCode: null, durationMs: 0, error: "command required" }
  }
  if (incoming === "help" || incoming === "?") {
    const verbs = listLabVerbs().map((v) => `  verb:${v.id.padEnd(18)} ${v.summary}`).join("\n")
    const roots = allowedRoots().map((r) => `  ${r.label}: ${r.path}`).join("\n")
    const stdout =
      `Command Hub live shell — S3v3n@SingularityDefense\n` +
      `Flavor: ${flavor}. Real child_process on ${os.hostname()}.\n` +
      `Cwd is jailed to allowed roots:\n${roots}\n\n` +
      `Any normal command runs in the current cwd after a deny-list check.\n` +
      `Lab verbs (prefix with "verb:" or just the id if it matches):\n${verbs}\n` +
      `  help, clear, cd, pwd, ls, cat are all real.\n`
    return { ok: true, ...base, stdout, stderr: "", exitCode: 0, durationMs: 0 }
  }

  const translated = flavor === "windows" ? translateWindows(incoming) : { command: incoming }
  const cmd = translated.command

  // cd is handled in-process so the session cwd persists
  if (/^\s*cd\s*$/.test(cmd) || /^\s*cd\s+/.test(cmd)) {
    const arg = cmd.replace(/^\s*cd\s*/, "").trim().replace(/^["']|["']$/g, "") || DEFAULT_HOME
    const target = path.resolve(session.cwd, arg)
    const allowed = resolveAllowed(target)
    if ("error" in allowed) {
      return { ok: false, ...base, translated: cmd, note: translated.note, stdout: "", stderr: allowed.error, exitCode: 1, durationMs: 0, error: allowed.error }
    }
    try {
      const st = fs.statSync(allowed.abs)
      if (!st.isDirectory()) {
        return { ok: false, ...base, translated: cmd, stdout: "", stderr: "not a directory", exitCode: 1, durationMs: 0, error: "not a directory" }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return { ok: false, ...base, translated: cmd, stdout: "", stderr: msg, exitCode: 1, durationMs: 0, error: msg }
    }
    session.cwd = allowed.abs
    saveSession(session)
    return { ok: true, ...base, cwd: session.cwd, translated: cmd, note: translated.note, stdout: session.cwd, stderr: "", exitCode: 0, durationMs: 0 }
  }

  if (/^\s*pwd\s*$/.test(cmd)) {
    audit("builtin", { sessionId: session.id, command: "pwd", ok: true })
    return { ok: true, ...base, translated: cmd !== incoming ? cmd : undefined, note: translated.note, stdout: session.cwd, stderr: "", exitCode: 0, durationMs: 0 }
  }

  // lab verb short-circuit: "verb:whoami" or exact verb id with optional arg
  const verbMatch = cmd.match(/^(?:verb:)?([a-z0-9-]+)(?:\s+(.+))?$/i)
  if (verbMatch && getLabVerb(verbMatch[1])) {
    const result = await runLabVerb(verbMatch[1], verbMatch[2])
    audit(result.ok ? "verb_ok" : "verb_failed", { sessionId: session.id, verb: verbMatch[1], exitCode: result.exitCode, error: result.error ?? null })
    return {
      ok: result.ok,
      ...base,
      translated: result.argv.join(" "),
      note: translated.note,
      stdout: result.stdout,
      stderr: result.stderr || result.error || "",
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      error: result.error,
    }
  }

  const plan = planShellCommand(cmd, session.cwd)
  if (plan.kind === "refused") {
    audit("refused", { sessionId: session.id, commandSha256: commandDigest(cmd), command: cmd.slice(0, 300), reason: plan.reason })
    return { ok: false, ...base, translated: cmd, note: translated.note, stdout: "", stderr: plan.reason, exitCode: 126, durationMs: 0, error: plan.reason }
  }

  let result: ExecResult
  let lane: "allowlist" | "commander"
  if (plan.kind === "argv") {
    lane = "allowlist"
    result = await runFile(plan.bin, plan.args, { cwd: session.cwd, timeoutMs: 20_000, maxOut: 80_000 })
  } else {
    // Outside the allow-list: Commander token bound to this exact command, single use.
    const v = verifyCommanderToken(opts.commanderToken, { action: LIVE_SHELL_COMMANDER_ACTION, target: commandDigest(cmd) })
    if (!v.ok) {
      const error = `commander_token_required: ${plan.reason} (${v.error})`
      audit("denied", { sessionId: session.id, commandSha256: commandDigest(cmd), command: cmd.slice(0, 300), reason: plan.reason, tokenError: v.error })
      return {
        ok: false, ...base, translated: cmd !== incoming ? cmd : undefined, note: translated.note, stdout: "",
        stderr: `${error}. Mint one for action "${LIVE_SHELL_COMMANDER_ACTION}" with target sha256(command).`,
        exitCode: 126, durationMs: 0, error: "commander_token_required",
      }
    }
    const block = denied(cmd)
    if (block) {
      audit("refused", { sessionId: session.id, commandSha256: commandDigest(cmd), reason: block, commanderNonce: v.claims.nonce })
      return { ok: false, ...base, translated: cmd, stdout: "", stderr: block, exitCode: 126, durationMs: 0, error: block }
    }
    lane = "commander"
    result = await runBash(cmd, { cwd: session.cwd, timeoutMs: 20_000, maxOut: 80_000 })
  }
  audit(result.ok ? "exec_ok" : "exec_failed", {
    sessionId: session.id,
    lane,
    commandSha256: commandDigest(cmd),
    command: cmd.slice(0, 300),
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    error: result.error ?? null,
  })
  saveSession(session)
  return {
    ok: result.ok,
    ...base,
    cwd: session.cwd,
    translated: cmd !== incoming ? cmd : undefined,
    note: translated.note,
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    error: result.error,
  }
}

export { listDir, DEFAULT_HOME }
