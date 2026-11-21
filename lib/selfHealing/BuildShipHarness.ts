/**
 * Multi-AI panel client helpers. Real sources only: the S3v3n private panel
 * (lib/s3v3n-panel) and, when configured, an external BuildShip panel.
 * The former mock-model fallback was removed; an empty result means no seat answered.
 */

export type PanelSource = "none" | "buildship-live" | "s3v3n-live"

export type PrivacyMode = "PRIVATE_LOCAL" | "PRIVATE_VENICE" | "OWNED_CLOUD" | "NO_SEAT_ANSWERED"

export type PanelResponse = {
  model: string
  response: string
  /** Measured agreement (S3v3n panel) or the external panel's own score; null when not provided. */
  confidence: number | null
  timestamp?: string
  metadata?: Record<string, unknown>
}

/** UI helper: derive source badge from harness responses */
export function getPanelSource(responses: PanelResponse[] | null | undefined): PanelSource {
  const raw = responses?.[0]?.metadata?.source
  if (raw === "s3v3n-live") return "s3v3n-live"
  if (raw === "buildship-live") return "buildship-live"
  return "none"
}

/** UI helper: privacy mode badge */
export function getPrivacyMode(
  responses: PanelResponse[] | null | undefined,
  fallback?: PrivacyMode,
): PrivacyMode {
  const raw = responses?.[0]?.metadata?.privacy
  if (raw === "PRIVATE_VENICE" || raw === "PRIVATE_LOCAL" || raw === "OWNED_CLOUD" || raw === "NO_SEAT_ANSWERED") {
    return raw
  }
  const src = getPanelSource(responses)
  if (src === "none") return "NO_SEAT_ANSWERED"
  if (src === "s3v3n-live") return fallback || "PRIVATE_LOCAL"
  return fallback || "PRIVATE_LOCAL"
}

function normalizePanelRows(data: unknown): PanelResponse[] {
  const root = data as Record<string, unknown> | unknown[] | null
  const rows: unknown[] = Array.isArray(root)
    ? root
    : Array.isArray((root as any)?.responses)
      ? ((root as any).responses as unknown[])
      : Array.isArray((root as any)?.models)
        ? ((root as any).models as unknown[])
        : Array.isArray((root as any)?.results)
          ? ((root as any).results as unknown[])
          : Array.isArray((root as any)?.data)
            ? ((root as any).data as unknown[])
            : []

  return rows
    .map((r: any) => ({
      model: String(r?.model || r?.provider || r?.name || "unknown"),
      response: String(r?.response || r?.output || r?.text || r?.content || ""),
      confidence: Number.isFinite(Number(r?.confidence ?? r?.score)) && (r?.confidence ?? r?.score) != null ? Number(r?.confidence ?? r?.score) : null,
      timestamp: r?.timestamp || new Date().toISOString(),
      metadata: {
        ...(typeof r?.metadata === "object" && r.metadata ? r.metadata : {}),
        source: "buildship-live" as const,
      },
    }))
    .filter((r) => r.response.length > 0 || r.model !== "unknown")
}

/**
 * Try live BuildShip panel.
 * - Server (BUILDSHIP_PANEL_URL set): fetch shipped URL directly (optional bearer).
 * - Client / no env: POST /api/panel (server proxy; never exposes URL).
 * Returns null on 503 / missing config / empty / network error.
 */
export async function tryLivePanel(
  prompt: string,
  sessionId?: string,
): Promise<PanelResponse[] | null> {
  try {
    const serverUrl = typeof process !== "undefined" ? process.env.BUILDSHIP_PANEL_URL : undefined

    if (serverUrl && typeof window === "undefined") {
      const headers: Record<string, string> = { "content-type": "application/json" }
      const secret = process.env.BUILDSHIP_PANEL_SECRET
      if (secret) headers.authorization = `Bearer ${secret}`

      const res = await fetch(serverUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ prompt, sessionId }),
      })
      if (!res.ok) return null
      const data = await res.json()
      const normalized = normalizePanelRows(data)
      return normalized.length > 0 ? normalized : null
    }

    // Browser (or server without env): use local proxy so URL stays server-side
    const res = await fetch("/api/panel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, sessionId }),
    })
    if (res.status === 503 || !res.ok) return null
    const payload = await res.json()
    const raw = payload?.data ?? payload
    const normalized = normalizePanelRows(raw)
    return normalized.length > 0 ? normalized : null
  } catch {
    return null
  }
}

export type UnavailableSeat = { seat: string; status: string; needs: string | null; detail: string }

/**
 * Real panel outcome: answered responses plus every seat that could not answer and why.
 * Order: S3v3n private panel → BuildShip (only if BUILDSHIP_PANEL_URL / proxy answers).
 * There is no mock fallback: when nothing answers, responses is [] and `unavailable`
 * says what each seat needs.
 */
export async function getPanelOutcome(
  prompt: string,
  sessionId?: string,
): Promise<{ responses: PanelResponse[]; unavailable: UnavailableSeat[]; source: PanelSource }> {
  let unavailable: UnavailableSeat[] = []
  try {
    let payload: { ok?: boolean; responses?: PanelResponse[]; adapters?: UnavailableSeat[] } | null = null
    if (typeof window === "undefined") {
      const { runS3v3nPanel } = await import("@/lib/selfHealing/S3v3nPanel")
      payload = (await runS3v3nPanel(prompt)) as unknown as typeof payload
    } else {
      const res = await fetch("/api/s3v3n-panel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt, sessionId }),
      })
      if (res.ok) payload = await res.json()
      else unavailable.push({ seat: "s3v3n-panel", status: "error", needs: null, detail: `HTTP ${res.status}` })
    }
    unavailable = [...unavailable, ...(payload?.adapters || []).filter((a) => a.status !== "live")]
    if (payload?.ok && Array.isArray(payload.responses) && payload.responses.length > 0) {
      return { responses: payload.responses, unavailable, source: "s3v3n-live" }
    }
  } catch {
    unavailable.push({ seat: "s3v3n-panel", status: "error", needs: null, detail: "panel request failed" })
  }

  const live = await tryLivePanel(prompt, sessionId)
  if (live && live.length > 0) return { responses: live, unavailable, source: "buildship-live" }
  unavailable.push({
    seat: "buildship",
    status: "unavailable",
    needs: "BUILDSHIP_PANEL_URL (optional external panel)",
    detail: "not configured or no answer",
  })
  return { responses: [], unavailable, source: "none" }
}

/**
 * Answered responses only ([] when no seat answered — never fabricated).
 * Use getPanelOutcome to show why seats were unavailable.
 */
export async function getMultiModelResponses(prompt: string, sessionId?: string): Promise<PanelResponse[]> {
  return (await getPanelOutcome(prompt, sessionId)).responses
}
