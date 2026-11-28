/**
 * Live shell allow-list (security batch 2026-11-27, replaces deny-list + `bash -lc`).
 * A command line is tokenized WITHOUT a shell; any shell metacharacter is refused. The first
 * token must be an allow-listed read-only command, every flag must be in that command's flag
 * list, and every path argument must resolve inside the allowed roots and not name a secret.
 * The result is an argv array executed with execFile (never a shell).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import path from "path"
import { resolveAllowed, SECRET_NAME } from "./fs-browse"

export interface AllowedCommand {
  bin: string
  flags: RegExp
  /** max positional args */
  maxArgs: number
  /** positional args that are NOT paths (e.g. grep pattern) */
  leadingNonPath?: number
  /** require at least one path arg */
  needsPath?: boolean
}

export const SHELL_ALLOWLIST: Record<string, AllowedCommand> = {
  ls: { bin: "ls", flags: /^-[alhtrSR1AF]{1,8}$/, maxArgs: 4 },
  cat: { bin: "cat", flags: /^-[nA]$/, maxArgs: 4, needsPath: true },
  head: { bin: "head", flags: /^-(n|c)?\d{1,6}$|^-n$/, maxArgs: 2, needsPath: true },
  tail: { bin: "tail", flags: /^-(n|c)?\d{1,6}$|^-n$/, maxArgs: 2, needsPath: true },
  wc: { bin: "wc", flags: /^-[lwc]{1,3}$/, maxArgs: 4, needsPath: true },
  stat: { bin: "stat", flags: /^$/, maxArgs: 4, needsPath: true },
  file: { bin: "file", flags: /^-b$/, maxArgs: 4, needsPath: true },
  grep: { bin: "grep", flags: /^-[inlcvwF]{1,6}$/, maxArgs: 3, leadingNonPath: 1, needsPath: true },
  sha256sum: { bin: "sha256sum", flags: /^$/, maxArgs: 4, needsPath: true },
  du: { bin: "du", flags: /^-[sh]{1,2}$/, maxArgs: 2 },
  echo: { bin: "echo", flags: /^-n$/, maxArgs: 16, leadingNonPath: 16 },
}

const META = /[;&|`$<>(){}\\\n\r*?!#~]/

export type ShellPlan =
  | { kind: "argv"; bin: string; args: string[] }
  | { kind: "refused"; reason: string }
  | { kind: "not_allowlisted"; reason: string }

/** Split on whitespace honouring simple single/double quotes. Returns null on unbalanced quotes. */
export function tokenize(line: string): string[] | null {
  const out: string[] = []
  let cur = ""
  let q: '"' | "'" | null = null
  let has = false
  for (const ch of line) {
    if (q) {
      if (ch === q) q = null
      else cur += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      q = ch
      has = true
      continue
    }
    if (/\s/.test(ch)) {
      if (has || cur) out.push(cur)
      cur = ""
      has = false
      continue
    }
    cur += ch
    has = true
  }
  if (q) return null
  if (has || cur) out.push(cur)
  return out
}

export function planShellCommand(line: string, cwd: string): ShellPlan {
  const raw = line.trim()
  if (!raw) return { kind: "refused", reason: "empty" }
  // Mask quoted spans: single quotes are literal; double quotes are literal unless they hold $ ` \
  const masked = raw.replace(/"[^"]*"|'[^']*'/g, (m) => (m.startsWith('"') ? (/[$`\\]/.test(m) ? "$" : '""') : "''"))
  if (META.test(masked)) {
    return { kind: "not_allowlisted", reason: "shell metacharacters require a Commander token" }
  }
  const toks = tokenize(raw)
  if (!toks) return { kind: "refused", reason: "unbalanced quotes" }
  const [cmd, ...rest] = toks
  const spec = SHELL_ALLOWLIST[cmd]
  if (!spec) return { kind: "not_allowlisted", reason: `"${cmd}" is not on the live-shell allow-list` }
  const args: string[] = []
  let positional = 0
  let sawPath = false
  let endOfFlags = false
  for (const t of rest) {
    if (!endOfFlags && t === "--") {
      endOfFlags = true
      args.push(t)
      continue
    }
    if (!endOfFlags && t.startsWith("-") && t.length > 1) {
      if (!spec.flags.test(t)) return { kind: "not_allowlisted", reason: `flag ${t} is not allowed for ${cmd}` }
      args.push(t)
      continue
    }
    positional++
    if (positional > spec.maxArgs) return { kind: "refused", reason: `too many arguments for ${cmd}` }
    if (positional <= (spec.leadingNonPath ?? 0)) {
      if (t.length > 512) return { kind: "refused", reason: "argument too long" }
      args.push(t)
      continue
    }
    const abs = path.resolve(cwd, t)
    const ok = resolveAllowed(abs)
    if ("error" in ok) return { kind: "refused", reason: ok.error }
    if (SECRET_NAME.test(path.basename(abs)) || abs.split(path.sep).includes("secrets")) {
      return { kind: "refused", reason: "refusing to touch a secret path" }
    }
    sawPath = true
    // a leading "-" path is passed after "--" by construction
    args.push(t.startsWith("-") ? `./${t}` : t)
  }
  if (spec.needsPath && !sawPath) return { kind: "refused", reason: `${cmd} needs a file argument` }
  return { kind: "argv", bin: spec.bin, args }
}
