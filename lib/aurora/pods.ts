/**
 * AURORA BLACK — hub node ("pod") registry + live health probe.
 * Sources: AURORA_PODS env ("handle=http://100.x.y.z:3100,handle2=...") and
 * <data>/aurora-black/pods.json (managed from the admin page). Pods are expected to be reachable
 * over a private Tailscale tailnet; nothing here opens a public tunnel.
 */
import fs from "node:fs"
import path from "node:path"
import { auroraDataDir } from "./hub-key"

export type Pod = { handle: string; url: string; source: "env" | "file" | "self" }
export type PodHealth = Pod & { status: "up" | "down" | "unknown"; latencyMs: number | null; detail: string | null; checkedAt: string }

function podsFile(): string {
  return path.join(auroraDataDir(), "pods.json")
}

export function nodeHandle(): string {
  return (process.env.AURORA_NODE_HANDLE || "aurora-node").trim().slice(0, 40)
}

export function validPodUrl(u: string): boolean {
  try {
    const url = new URL(u)
    if (!(url.protocol === "http:" || url.protocol === "https:")) return false
    // Loopback, RFC1918, Tailscale CGNAT (100.64/10) or *.ts.net MagicDNS only.
    const h = url.hostname
    if (h === "127.0.0.1" || h === "localhost" || h.endsWith(".ts.net")) return true
    const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h)
    if (!m) return false
    const [a, b] = [Number(m[1]), Number(m[2])]
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127)
  } catch {
    return false
  }
}

export function listPods(): Pod[] {
  const out: Pod[] = []
  for (const part of (process.env.AURORA_PODS || "").split(",")) {
    const [handle, url] = part.split("=").map((s) => s?.trim())
    if (handle && url && validPodUrl(url)) out.push({ handle: handle.slice(0, 40), url, source: "env" })
  }
  try {
    const raw = JSON.parse(fs.readFileSync(podsFile(), "utf8"))
    if (Array.isArray(raw)) {
      for (const p of raw) {
        if (p && typeof p.handle === "string" && typeof p.url === "string" && validPodUrl(p.url) && !out.some((o) => o.handle === p.handle)) {
          out.push({ handle: p.handle.slice(0, 40), url: p.url, source: "file" })
        }
      }
    }
  } catch {
    /* none saved */
  }
  return out
}

export function savePod(handle: string, url: string): { ok: true } | { ok: false; error: string } {
  const h = String(handle || "").trim()
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(h)) return { ok: false, error: "invalid_handle" }
  if (!validPodUrl(url)) return { ok: false, error: "url_must_be_loopback_lan_or_tailnet" }
  const file = podsFile()
  let list: Array<{ handle: string; url: string }> = []
  try {
    list = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    list = []
  }
  list = list.filter((p) => p.handle !== h)
  list.push({ handle: h, url })
  fs.mkdirSync(auroraDataDir(), { recursive: true, mode: 0o700 })
  fs.writeFileSync(file, JSON.stringify(list, null, 2) + "\n", { mode: 0o600 })
  return { ok: true }
}

export function removePod(handle: string): boolean {
  const file = podsFile()
  try {
    const list = JSON.parse(fs.readFileSync(file, "utf8")) as Array<{ handle: string; url: string }>
    const next = list.filter((p) => p.handle !== handle)
    fs.writeFileSync(file, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 })
    return next.length !== list.length
  } catch {
    return false
  }
}

export async function probePod(p: Pod, timeoutMs = 2500): Promise<PodHealth> {
  const t0 = Date.now()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(new URL("/api/aurora/node", p.url), { signal: ctrl.signal, cache: "no-store" })
    const body = (await res.json().catch(() => null)) as { ok?: boolean; handle?: string } | null
    return {
      ...p,
      status: res.ok && body?.ok ? "up" : "down",
      latencyMs: Date.now() - t0,
      detail: res.ok ? (body?.handle ? `reports handle ${body.handle}` : null) : `HTTP ${res.status}`,
      checkedAt: new Date().toISOString(),
    }
  } catch (e) {
    return { ...p, status: "down", latencyMs: null, detail: (e as Error).name === "AbortError" ? "timeout" : "unreachable", checkedAt: new Date().toISOString() }
  } finally {
    clearTimeout(timer)
  }
}
