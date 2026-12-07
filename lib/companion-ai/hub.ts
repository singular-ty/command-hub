/**
 * Companion AI — hub awareness + hub data access (server-side, inside the hub process).
 * Read paths exclude secrets (keys, tokens, .env, audit HMAC key, companion memory key, privacy vault).
 * Writes/deletes are confined to data/ and local-data/ and never touch excluded paths.
 */
import fs from "node:fs"
import path from "node:path"
import { listModules } from "@/lib/modules/registry"
import { auditDir, readAudit } from "@/lib/security/audit-log"
import { listTeamMessages, teamBusStatus, postTeamMessage, type TeamChannel } from "@/lib/signalframe/team-bus"

const ROOT = () => process.cwd()
export const DATA_ROOTS = ["data", "local-data"]
export const SECRET_PATH = /(\.env|secret|token|passw|\.pem$|\.key$|private|credential|commander|hmac|privacy-vault|companion\/(memory\.key|spiral\.enc|sessions\.enc|learned\.enc|grants\.json|pii-denylist)|registry-signing|wallet|seed|mnemonic)/i

function walkPages(dir: string, base: string, out: string[]) {
  let ents: fs.Dirent[] = []
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of ents) {
    if (e.name === "api" || e.name.startsWith("_")) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walkPages(p, `${base}/${e.name}`, out)
    else if (e.name === "page.tsx") out.push(base || "/")
  }
}

export function hubPages(): string[] {
  const out: string[] = []
  walkPages(path.join(ROOT(), "app"), "", out)
  return out.sort()
}

export function hubModules() {
  return listModules({ includeDevOnly: true }).map((m) => ({ id: m.id, name: m.name, route: m.route ?? null, enabled: m.enabled !== false, description: m.description.slice(0, 200) }))
}

export function hubActivity(limit = 40) {
  let streams: string[] = []
  try {
    streams = fs.readdirSync(auditDir()).filter((f) => f.endsWith(".jsonl")).map((f) => f.replace(/\.jsonl$/, ""))
  } catch {
    /* none */
  }
  const events: Array<{ stream: string; at: string; event: string }> = []
  for (const s of streams) {
    try {
      for (const r of readAudit(s, 20)) events.push({ stream: s, at: String((r as unknown as { at?: string; ts?: string }).at ?? (r as unknown as { ts?: string }).ts ?? ""), event: String((r as unknown as { event?: string }).event ?? "") })
    } catch {
      /* skip */
    }
  }
  events.sort((a, b) => (a.at < b.at ? 1 : -1))
  return { streams, recent: events.slice(0, limit), teamBus: teamBusStatus() }
}

/** Resolve a path inside data/ or local-data/; refuses traversal and secret paths. */
export function resolveDataPath(rel: string): { ok: true; abs: string; rel: string } | { ok: false; error: string } {
  const clean = String(rel ?? "").replace(/^\/+/, "").replace(/\\/g, "/")
  const root = DATA_ROOTS.find((r) => clean === r || clean.startsWith(`${r}/`))
  if (!root) return { ok: false, error: "path must start with data/ or local-data/" }
  const abs = path.resolve(ROOT(), clean)
  const rootAbs = path.resolve(ROOT(), root)
  if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) return { ok: false, error: "path_traversal" }
  if (SECRET_PATH.test(clean)) return { ok: false, error: "secret_path_excluded" }
  return { ok: true, abs, rel: clean }
}

export function dataList(rel = "data", depth = 2) {
  const r = resolveDataPath(rel)
  if (!r.ok) return r
  const out: Array<{ path: string; size: number; dir: boolean }> = []
  const walk = (abs: string, relp: string, d: number) => {
    let ents: fs.Dirent[] = []
    try {
      ents = fs.readdirSync(abs, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      const rp = `${relp}/${e.name}`
      if (SECRET_PATH.test(rp)) continue
      const ap = path.join(abs, e.name)
      let size = 0
      try {
        size = e.isDirectory() ? 0 : fs.statSync(ap).size
      } catch {
        /* */
      }
      out.push({ path: rp, size, dir: e.isDirectory() })
      if (e.isDirectory() && d > 1 && out.length < 400) walk(ap, rp, d - 1)
    }
  }
  walk(r.abs, r.rel, depth)
  return { ok: true as const, entries: out.slice(0, 400) }
}

export function dataRead(rel: string, maxBytes = 64_000) {
  const r = resolveDataPath(rel)
  if (!r.ok) return r
  try {
    const st = fs.statSync(r.abs)
    if (st.isDirectory()) return dataList(rel, 1)
    const buf = fs.readFileSync(r.abs)
    if (buf.subarray(0, 16).toString("latin1").startsWith("SQLite format 3")) return { ok: false as const, error: "sqlite_file: no SQLite driver in the hub image (PLANNED); size " + st.size }
    return { ok: true as const, path: r.rel, size: st.size, text: buf.subarray(0, maxBytes).toString("utf8"), truncated: st.size > maxBytes }
  } catch (e) {
    return { ok: false as const, error: (e as Error).message.slice(0, 120) }
  }
}

export function dataWrite(rel: string, content: string) {
  const r = resolveDataPath(rel)
  if (!r.ok) return r
  fs.mkdirSync(path.dirname(r.abs), { recursive: true, mode: 0o700 })
  fs.writeFileSync(r.abs, String(content ?? ""), { mode: 0o600 })
  return { ok: true as const, path: r.rel, bytes: Buffer.byteLength(String(content ?? "")) }
}

export function dataDelete(rel: string) {
  const r = resolveDataPath(rel)
  if (!r.ok) return r
  if (DATA_ROOTS.includes(r.rel)) return { ok: false as const, error: "refuse_root_delete" }
  try {
    const st = fs.statSync(r.abs)
    if (st.isDirectory()) return { ok: false as const, error: "directories are not deleted by the companion" }
    fs.unlinkSync(r.abs)
    return { ok: true as const, path: r.rel }
  } catch (e) {
    return { ok: false as const, error: (e as Error).message.slice(0, 120) }
  }
}

export function sfRead(channel: TeamChannel | "all" = "all", limit = 30) {
  return { ok: true as const, messages: listTeamMessages({ channel, limit }).map((m) => ({ id: m.id, channel: m.channel, from: m.from, at: m.createdAt, body: m.body.slice(0, 2000) })) }
}

export function sfPost(channel: TeamChannel, body: string) {
  return postTeamMessage({ channel, body, from: "companion", displayName: "EchoNexus" })
}
