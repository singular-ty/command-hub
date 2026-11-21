/**
 * S3v3n native multi-AI Panel of Experts (private mirror of BuildShip UX).
 * One prompt → parallel fan-out over REAL seats → aggregate.
 *
 * Seats run in lib/s3v3n-panel (local seats through the GhostRelay PRIVATE
 * route, remote seats through GhostRelay HTTP adapters, retrieval seats through
 * the Twin index and the Ghostlight Vault client). A seat that cannot answer
 * reports `unavailable` with what it needs. There is no mock fallback and no
 * invented confidence: `confidence` is the measured lexical agreement between
 * generative answers, or null.
 *
 * Privacy threat model:
 * - Local seats never leave the box (GhostRelay route class PRIVATE).
 * - Remote seats only with Operator-owned keys and includeOwnedCloud:true;
 *   vault/twin context handed to another seat is PRIVATE-tagged and refused remotely.
 * - Never scrape third-party UIs, never spoof unpaid commercial access.
 * - Never log prompt/response bodies; the seat bus logs hashes and lengths only.
 */

import fs from "fs"
import path from "path"
import { safeLog } from "@/lib/privacy/antiTelemetry"
import { encryptJson } from "@/lib/privacy/localCrypto"
import { getEgressConfig } from "@/lib/privacy/egress"
import { runPanel, type PanelRun, type PanelSeatResult } from "@/lib/s3v3n-panel/panel"
import { isPanelSeat, type PanelSeatId } from "@/lib/s3v3n-panel/seats"

export type { PanelSeatId }

/** NO_SEAT_ANSWERED: nothing answered and nothing was invented (replaces the old mock privacy label). */
export type PrivacyMode = "PRIVATE_LOCAL" | "PRIVATE_VENICE" | "OWNED_CLOUD" | "NO_SEAT_ANSWERED"

export type S3v3nPanelResponse = {
  model: string
  response: string
  /** Measured lexical agreement with the other generative answers; null when not measurable. */
  confidence: number | null
  timestamp: string
  metadata: {
    source: "s3v3n-live"
    seat: PanelSeatId
    privacy: PrivacyMode
    kind: "generative" | "retrieval"
    detail?: string
    handoffFrom?: PanelSeatId
    [key: string]: unknown
  }
}

export type SeatAdapterView = {
  seat: PanelSeatId
  status: "live" | "unavailable" | "error"
  detail: string
  needs: string | null
}

export type S3v3nPanelResult = {
  ok: boolean
  source: "s3v3n-live"
  runId: string
  privacyMode: PrivacyMode
  responses: S3v3nPanelResponse[]
  leaderboard: Array<{ model: string; seat: PanelSeatId; confidence: number | null; rank: number }>
  aggregate: { model: string; response: string; confidence: number | null; seat: PanelSeatId; basis: string } | null
  adapters: SeatAdapterView[]
  seats: PanelSeatResult[]
  handoff: PanelRun["handoff"]
  messages: PanelRun["messages"]
}

function seatPrivacy(r: PanelSeatResult): PrivacyMode {
  if (r.locality === "local") return "PRIVATE_LOCAL"
  return r.seat === "venice" ? "PRIVATE_VENICE" : "OWNED_CLOUD"
}

export function toPanelResult(run: PanelRun): S3v3nPanelResult {
  const answered = run.seats.filter((r) => r.status === "answered" && r.text)
  const at = new Date().toISOString()
  const responses: S3v3nPanelResponse[] = answered.map((r) => ({
    model: r.model || r.seat,
    response: r.text as string,
    confidence: r.agreement,
    timestamp: at,
    metadata: {
      source: "s3v3n-live",
      seat: r.seat,
      privacy: seatPrivacy(r),
      kind: r.kind,
      detail: r.detail,
      latencyMs: r.latencyMs,
      ...(r.handoffFrom ? { handoffFrom: r.handoffFrom } : {}),
    },
  }))
  const leaderboard = [...responses]
    .sort((a, b) => (b.confidence ?? -1) - (a.confidence ?? -1))
    .map((r, i) => ({ model: r.model, seat: r.metadata.seat, confidence: r.confidence, rank: i + 1 }))
  const privacyMode: PrivacyMode = !responses.length
    ? "NO_SEAT_ANSWERED"
    : responses.some((r) => r.metadata.privacy === "OWNED_CLOUD")
      ? "OWNED_CLOUD"
      : responses.some((r) => r.metadata.privacy === "PRIVATE_VENICE")
        ? "PRIVATE_VENICE"
        : "PRIVATE_LOCAL"
  const agg = run.aggregate
  const aggSeat = agg ? run.seats.find((r) => r.seat === agg.seat && r.text === agg.text) : undefined
  return {
    ok: responses.length > 0,
    source: "s3v3n-live",
    runId: run.runId,
    privacyMode,
    responses,
    leaderboard,
    aggregate: agg ? { model: agg.model, response: agg.text, confidence: aggSeat?.agreement ?? null, seat: agg.seat, basis: agg.basis } : null,
    adapters: run.seats.map((r) => ({
      seat: r.seat,
      status: r.status === "answered" ? "live" : r.status,
      detail: r.detail,
      needs: r.needs,
    })),
    seats: run.seats,
    handoff: run.handoff,
    messages: run.messages,
  }
}

/**
 * Run S3v3n panel fan-out. Server-side only. Does not log prompt/response bodies.
 * includeOwnedCloud defaults to true (unchanged); remote seats still need their key and model env.
 */
export async function runS3v3nPanel(
  prompt: string,
  opts?: {
    preferSeat?: string
    includeOwnedCloud?: boolean
    seats?: string[]
    handoff?: { from: string; to: string }
  },
): Promise<S3v3nPanelResult> {
  const seats = opts?.seats?.filter(isPanelSeat)
  const handoff =
    opts?.handoff && isPanelSeat(opts.handoff.from) && isPanelSeat(opts.handoff.to)
      ? { from: opts.handoff.from, to: opts.handoff.to }
      : undefined
  const run = await runPanel(prompt, {
    seats: seats?.length ? seats : undefined,
    includeOwnedCloud: opts?.includeOwnedCloud !== false,
    preferSeat: opts?.preferSeat,
    handoff,
  })
  return toPanelResult(run)
}

/** Optional evidence persist — chmod 600 under reclaim vault path only. Never commit.
 * When S3V3N_PANEL_PERSIST=1, writes encrypted blob (AES-GCM) if privacy key available;
 * otherwise slim metadata only (no response bodies). Never logs bodies.
 */
export function persistPanelEvidence(
  result: S3v3nPanelResult,
  meta: { promptHash: string },
): string | null {
  if (process.env.S3V3N_PANEL_PERSIST !== "1") return null
  const dir = "/workspace/chatgpt-vault/raw/live_2026-gap/connector_ingest/s3v3n-panel"
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const egress = getEgressConfig()
    // Store adapter status + hashes — strip full response bodies for privacy default
    const slim = {
      at: new Date().toISOString(),
      promptHash: meta.promptHash,
      privacyMode: result.privacyMode,
      egressMode: egress.mode,
      adapters: result.adapters,
      leaderboard: result.leaderboard,
      models: result.responses.map((r) => ({
        model: r.model,
        seat: r.metadata.seat,
        confidence: r.confidence,
        kind: r.metadata.kind,
        chars: r.response.length,
      })),
    }
    const encrypted = encryptJson(slim)
    const file = path.join(
      dir,
      encrypted ? `panel-${Date.now()}.enc.json` : `panel-${Date.now()}.json`,
    )
    const payload = encrypted
      ? { encrypted: true, alg: encrypted.alg, v: encrypted.v, iv: encrypted.iv, tag: encrypted.tag, ct: encrypted.ct }
      : slim
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), { mode: 0o600 })
    try {
      fs.chmodSync(file, 0o600)
    } catch {
      /* ignore */
    }
    safeLog("info", "s3v3n-panel evidence persisted", {
      encrypted: Boolean(encrypted),
      chars: 0,
    })
    return file
  } catch {
    return null
  }
}
