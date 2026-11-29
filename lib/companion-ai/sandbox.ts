/**
 * Companion AI — client for the dedicated sandbox container (deploy/companion-sandbox).
 * The sandbox runs as an unprivileged user with no host mounts except the companion dev worktree (/repo), no docker
 * socket, dropped capabilities, memory/pid limits, on an internal network. The hub talks to it with a bearer token.
 */
export interface SandboxResult {
  ok: boolean
  stdout?: string
  stderr?: string
  exitCode?: number | null
  timedOut?: boolean
  durationMs?: number
  error?: string
  [k: string]: unknown
}

export async function sandboxCall(route: string, body: Record<string, unknown>, timeoutMs = 130_000): Promise<SandboxResult> {
  const url = (process.env.COMPANION_SANDBOX_URL?.trim() || "http://companion-sandbox:7811").replace(/\/$/, "")
  const token = process.env.COMPANION_SANDBOX_TOKEN?.trim()
  if (!token) return { ok: false, error: "COMPANION_SANDBOX_TOKEN not set (.env.local) — sandbox disabled" }
  try {
    const r = await fetch(`${url}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const j = (await r.json().catch(() => ({}))) as SandboxResult
    return r.ok ? j : { ...j, ok: false, error: j.error ?? `sandbox HTTP ${r.status}` }
  } catch (e) {
    return { ok: false, error: `sandbox unreachable: ${String((e as Error)?.name || e).slice(0, 80)}` }
  }
}

export async function sandboxHealth(): Promise<{ ok: boolean; detail: string; shells?: string[] }> {
  const r = await sandboxCall("/health", {}, 4000)
  return r.ok ? { ok: true, detail: "up", shells: (r.shells as string[]) ?? [] } : { ok: false, detail: r.error ?? "down" }
}
