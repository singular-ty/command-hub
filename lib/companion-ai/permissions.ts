/**
 * Companion AI — per-capability permission layer (chain of command).
 *
 * Every capability starts OFF. Only the operator (hub token) can change a grant. Modes:
 *   off  — the companion may not even propose it (proposals are refused and logged)
 *   ask  — it may propose; each action waits for the operator to approve it (default when turned on)
 *   auto — proposals run without per-action approval until the grant expires (max 4 h); still audited
 * Grants are revocable at any time. Every grant change, proposal, approval, denial and execution is appended to
 * the signed audit stream "companion-ai" (lib/security/audit-log).
 * Destructive capabilities (data.write, code.write, code.delete) never accept "auto".
 */
import fs from "node:fs"
import path from "node:path"
import { appendAudit } from "@/lib/security/audit-log"
import { companionDataDir } from "./config"

export const CAPABILITIES = {
  "hub.observe": { label: "See every hub page, module, service health and recent activity", destructive: false },
  "data.read": { label: "Read hub data stores (data/, local-data/ JSON, JSONL, SQLite) — secrets excluded", destructive: false },
  "data.write": { label: "Write or delete hub data files", destructive: true },
  "code.read": { label: "Read hub source code", destructive: false },
  "code.write": { label: "Write/develop hub code in the companion dev worktree (branch, never main)", destructive: true },
  "code.delete": { label: "Delete files in the companion dev worktree", destructive: true },
  "shell": { label: "Dedicated sandbox shell: bash, PowerShell (pwsh), cmd-compat", destructive: false },
  "code.run": { label: "Write and run its own code (python, node, bash) in the sandbox", destructive: false },
  "web": { label: "Search the web, visit and read pages", destructive: false },
  "lab.local": { label: "Create/run/destroy isolated lab workspaces in the sandbox", destructive: false },
  "lab.pod": { label: "Use the pod ladder (free_only spend gate, tunnel-only)", destructive: false },
  "signalframe.read": { label: "Read SignalFrame / WhisperMesh messages, incl. the operator's outgoing messages", destructive: false },
  "signalframe.write": { label: "Post to SignalFrame channels and send window-control commands", destructive: false },
} as const

export type Capability = keyof typeof CAPABILITIES
export type GrantMode = "off" | "ask" | "auto"
export interface Grant {
  mode: GrantMode
  updatedAt: string | null
  expiresAt: string | null
}
export type Grants = Record<Capability, Grant>

export const MAX_AUTO_MS = 4 * 3600_000

export function isCapability(x: unknown): x is Capability {
  return typeof x === "string" && Object.prototype.hasOwnProperty.call(CAPABILITIES, x)
}

function file(env?: Record<string, string | undefined>) {
  return path.join(companionDataDir(env), "grants.json")
}

export function defaultGrants(): Grants {
  const g = {} as Grants
  for (const k of Object.keys(CAPABILITIES) as Capability[]) g[k] = { mode: "off", updatedAt: null, expiresAt: null }
  return g
}

export function readGrants(env?: Record<string, string | undefined>, now = Date.now()): Grants {
  const g = defaultGrants()
  try {
    const j = JSON.parse(fs.readFileSync(file(env), "utf8")) as Partial<Grants>
    for (const k of Object.keys(g) as Capability[]) {
      const v = j[k]
      if (v && (v.mode === "ask" || v.mode === "auto" || v.mode === "off")) g[k] = { mode: v.mode, updatedAt: v.updatedAt ?? null, expiresAt: v.expiresAt ?? null }
    }
  } catch {
    /* default all off */
  }
  // expired auto grants fall back to ask (never silently to off-then-on)
  for (const k of Object.keys(g) as Capability[]) {
    if (g[k].mode === "auto" && (!g[k].expiresAt || Date.parse(g[k].expiresAt!) <= now)) g[k] = { ...g[k], mode: "ask", expiresAt: null }
  }
  return g
}

export function setGrant(
  cap: Capability,
  mode: GrantMode,
  opts: { ttlMs?: number; env?: Record<string, string | undefined>; actor?: string } = {},
  now = Date.now(),
): { ok: true; grants: Grants } | { ok: false; error: string } {
  if (!isCapability(cap)) return { ok: false, error: "unknown_capability" }
  if (!["off", "ask", "auto"].includes(mode)) return { ok: false, error: "bad_mode" }
  if (mode === "auto" && CAPABILITIES[cap].destructive) return { ok: false, error: "auto_not_allowed_for_destructive" }
  const g = readGrants(opts.env, now)
  const ttl = Math.min(Math.max(60_000, opts.ttlMs ?? 3600_000), MAX_AUTO_MS)
  g[cap] = { mode, updatedAt: new Date(now).toISOString(), expiresAt: mode === "auto" ? new Date(now + ttl).toISOString() : null }
  const f = file(opts.env)
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  fs.writeFileSync(f, JSON.stringify(g, null, 2), { mode: 0o600 })
  safeAudit("grant", { cap, mode, expiresAt: g[cap].expiresAt, actor: opts.actor ?? "operator" })
  return { ok: true, grants: g }
}

export function revokeAll(env?: Record<string, string | undefined>, actor = "operator"): Grants {
  const g = defaultGrants()
  const f = file(env)
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  fs.writeFileSync(f, JSON.stringify(g, null, 2), { mode: 0o600 })
  safeAudit("revoke_all", { actor })
  return g
}

export function safeAudit(event: string, data: Record<string, unknown>) {
  try {
    appendAudit("companion-ai", event, data)
  } catch {
    /* audit dir unwritable — callers still proceed only within their own gates */
  }
}
