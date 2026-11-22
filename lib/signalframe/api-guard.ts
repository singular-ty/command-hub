/**
 * SignalFrame API guard — ONE shared authorization layer for every `/api/signalframe/*` route.
 *
 * Bus modes (decided per request from server config, never from the request):
 *   authenticated  HUB_API_TOKEN / OPERATOR_API_TOKEN / HEIMDALL_API_KEY configured.
 *                  Caller must present `Authorization: Bearer <token>` (non-browser clients)
 *                  or a signed, HttpOnly, SameSite=Strict operator session cookie minted by
 *                  POST /api/signalframe/session (browser UI — token never ships in a bundle).
 *   local-dev      Explicit opt-in only: SIGNALFRAME_LOCAL_DEV_BUS=1, no token configured, not SECURE_MODE.
 *                  Loopback Host only. Principal is `local-dev` and is NOT authenticated.
 *                  Status is labelled "LOCAL DEVELOPMENT BUS" everywhere.
 *   locked         Anything else (no token and no explicit local-dev opt-in, or SECURE_MODE without
 *                  a token). Every request is refused. Localhost is never silently trusted.
 *
 * Also enforced here: same-origin / CSRF for mutating calls, JSON content type, request size caps
 * before parse, strict schema helpers, per-principal rate limits, SSE concurrency caps, channel
 * policy, and server-assigned identity (client `from` is a display name, never identity).
 *
 * Privacy Fortress: this module never logs request bodies, tokens, or cookies.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto"
import { NextResponse } from "next/server"
import { extractHubToken, getConfiguredHubToken, isSecureMode } from "@/lib/security/api-auth"

// ── modes ───────────────────────────────────────────────────────────────────
export type BusMode = "authenticated" | "local-dev" | "locked"

export const BUS_LABELS: Record<BusMode, string> = {
  authenticated: "AUTHENTICATED OPERATOR BUS",
  "local-dev": "LOCAL DEVELOPMENT BUS",
  locked: "BUS LOCKED",
}

export function localDevBusRequested(): boolean {
  const v = (process.env.SIGNALFRAME_LOCAL_DEV_BUS || "").trim().toLowerCase()
  return v === "1" || v === "true"
}

export function busMode(): BusMode {
  if (getConfiguredHubToken()) return "authenticated"
  if (isSecureMode()) return "locked"
  if (localDevBusRequested()) return "local-dev"
  return "locked"
}

/** Public, secret-free status block. Safe to embed in any response. */
export function busStatus() {
  const mode = busMode()
  return {
    mode,
    label: BUS_LABELS[mode],
    authRequired: mode !== "local-dev",
    note:
      mode === "local-dev"
        ? "LOCAL DEVELOPMENT BUS · unauthenticated · loopback only · not for shared or exposed hosts"
        : mode === "authenticated"
          ? "Operator token or operator session required."
          : "Bus locked: set HUB_API_TOKEN (recommended) or SIGNALFRAME_LOCAL_DEV_BUS=1 for loopback-only dev.",
  }
}

// ── principals ──────────────────────────────────────────────────────────────
export type PrincipalKind = "token" | "session" | "local-dev"
export type Principal = {
  /** Server-assigned identity. Clients cannot choose this. */
  id: string
  kind: PrincipalKind
  authenticated: boolean
}

const OPERATOR_ID = "operator"

// ── channels ────────────────────────────────────────────────────────────────
export const SF_CHANNELS = ["team", "whisper", "system"] as const
export type SfChannel = (typeof SF_CHANNELS)[number]

/** Channel policy: who may write. All authorized principals may read every channel. */
const CHANNEL_WRITERS: Record<SfChannel, PrincipalKind[]> = {
  team: ["token", "session", "local-dev"],
  whisper: ["token", "session", "local-dev"],
  system: [], // server-emitted only
}

export function canWriteChannel(p: Principal, ch: SfChannel): boolean {
  return CHANNEL_WRITERS[ch].includes(p.kind)
}

export function parseReadChannel(v: string | null, fallback: SfChannel | "all"): SfChannel | "all" | null {
  if (v === null || v === "") return fallback
  if (v === "all" || (SF_CHANNELS as readonly string[]).includes(v)) return v as SfChannel | "all"
  return null
}

// ── structured errors ───────────────────────────────────────────────────────
export type GuardErrorCode =
  | "auth_required"
  | "unauthorized"
  | "bus_locked"
  | "forbidden_origin"
  | "forbidden_host"
  | "forbidden_channel"
  | "unsupported_channel"
  | "unsupported_media_type"
  | "payload_too_large"
  | "invalid_json"
  | "invalid_schema"
  | "rate_limited"
  | "too_many_streams"
  | "method_not_allowed"
  | "relay_not_configured"
  | "relay_requires_operator"
  | "session_unavailable"

export function sfError(
  status: number,
  code: GuardErrorCode,
  detail: string,
  surface: string,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(
    { ok: false, error: code, detail, surface, bus: busStatus(), lattice_sync: false },
    { status, headers: { "Cache-Control": "no-store", ...(extraHeaders || {}) } },
  )
}

// ── token + session crypto ──────────────────────────────────────────────────
function digest(s: string): Buffer {
  return createHash("sha256").update(s, "utf8").digest()
}

export function tokenMatches(presented: string | null, configured: string | null): boolean {
  if (!presented || !configured) return false
  return timingSafeEqual(digest(presented), digest(configured))
}

export const SESSION_COOKIE = "sf_operator_session"
export const SESSION_TTL_S = 12 * 60 * 60

function sessionKey(token: string): Buffer {
  return createHmac("sha256", token).update("signalframe-session-key-v1").digest()
}

function b64url(b: Buffer): string {
  return b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

/** Mint a stateless signed session value. Rotating the hub token invalidates every session. */
export function mintSessionValue(nowMs = Date.now()): string | null {
  const token = getConfiguredHubToken()
  if (!token) return null
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_S
  const nonce = b64url(randomBytes(12))
  const payload = `v1.${exp}.${nonce}`
  const sig = b64url(createHmac("sha256", sessionKey(token)).update(payload).digest())
  return `${payload}.${sig}`
}

export function verifySessionValue(value: string | null | undefined, nowMs = Date.now()): boolean {
  const token = getConfiguredHubToken()
  if (!token || !value) return false
  const parts = value.split(".")
  if (parts.length !== 4 || parts[0] !== "v1") return false
  const exp = Number(parts[1])
  if (!Number.isFinite(exp) || exp * 1000 <= nowMs) return false
  const expected = b64url(createHmac("sha256", sessionKey(token)).update(`${parts[0]}.${parts[1]}.${parts[2]}`).digest())
  return timingSafeEqual(digest(expected), digest(parts[3]))
}

export function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie")
  if (!raw) return null
  for (const part of raw.split(";")) {
    const i = part.indexOf("=")
    if (i < 0) continue
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return null
}

export function sessionCookieHeader(value: string | null, req: Request): string {
  // Secure whenever the request arrived over TLS (directly or via a TLS-terminating proxy). Plain-http
  // hosts (e.g. `next start` on a LAN IP) would silently drop a Secure cookie and break sign-in.
  const secure =
    new URL(req.url).protocol === "https:" || (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim() === "https"
  const base = `${SESSION_COOKIE}=${value ?? ""}; Path=/api/signalframe; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`
  return value ? `${base}; Max-Age=${SESSION_TTL_S}` : `${base}; Max-Age=0`
}

// ── origin / host checks ────────────────────────────────────────────────────
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"])

function hostOf(req: Request): string {
  return (req.headers.get("host") || new URL(req.url).host).toLowerCase()
}

export function isLoopbackHost(req: Request): boolean {
  const h = hostOf(req)
  const name = h.startsWith("[") ? h.slice(0, h.indexOf("]") + 1) : h.split(":")[0]
  return LOOPBACK_HOSTS.has(name)
}

/** Same-origin check. Browsers always send Origin on POST/DELETE fetch; Sec-Fetch-Site when available. */
export function originCheck(req: Request): "ok" | "cross" {
  const sfs = req.headers.get("sec-fetch-site")
  if (sfs && sfs !== "same-origin" && sfs !== "none") return "cross"
  const origin = req.headers.get("origin")
  if (origin) {
    if (origin === "null") return "cross"
    try {
      if (new URL(origin).host.toLowerCase() !== hostOf(req)) return "cross"
    } catch {
      return "cross"
    }
  }
  return "ok"
}

// ── rate limiting (in-memory token buckets, per principal + client hint) ───
type Bucket = { tokens: number; at: number }
const buckets = new Map<string, Bucket>()
const streams = new Map<string, number>()

export const RATE_LIMITS = {
  "messages.post": { capacity: 30, perSec: 0.5 }, // 30 burst, 30/min sustained
  "messages.get": { capacity: 120, perSec: 2 },
  "presence.post": { capacity: 60, perSec: 1 },
  "presence.get": { capacity: 120, perSec: 2 },
  "session.post": { capacity: 10, perSec: 10 / 60 },
  "stream.get": { capacity: 20, perSec: 0.2 },
  "compute-events.get": { capacity: 120, perSec: 2 },
  "relay.get": { capacity: 60, perSec: 1 },
  "relay.ticket": { capacity: 10, perSec: 10 / 60 },
  "glyph.post": { capacity: 10, perSec: 0.2 },
} as const
export type RateBucket = keyof typeof RATE_LIMITS
export const MAX_STREAMS_PER_PRINCIPAL = 4

function clientHint(req: Request): string {
  const xf = req.headers.get("x-forwarded-for")
  return (xf ? xf.split(",")[0] : req.headers.get("x-real-ip") || "direct").trim().slice(0, 64)
}

export function takeToken(key: string, bucket: RateBucket, nowMs = Date.now()): { ok: true } | { ok: false; retryAfterS: number } {
  const { capacity, perSec } = RATE_LIMITS[bucket]
  const k = `${bucket}|${key}`
  const b = buckets.get(k) ?? { tokens: capacity, at: nowMs }
  const refilled = Math.min(capacity, b.tokens + ((nowMs - b.at) / 1000) * perSec)
  if (refilled < 1) {
    buckets.set(k, { tokens: refilled, at: nowMs })
    return { ok: false, retryAfterS: Math.max(1, Math.ceil((1 - refilled) / perSec)) }
  }
  buckets.set(k, { tokens: refilled - 1, at: nowMs })
  return { ok: true }
}

export function acquireStream(key: string): boolean {
  const n = streams.get(key) ?? 0
  if (n >= MAX_STREAMS_PER_PRINCIPAL) return false
  streams.set(key, n + 1)
  return true
}
export function releaseStream(key: string): void {
  const n = (streams.get(key) ?? 1) - 1
  if (n <= 0) streams.delete(key)
  else streams.set(key, n)
}

/** Test hook — clears in-memory limiter state. */
export function __resetSignalFrameGuardState(): void {
  buckets.clear()
  streams.clear()
}

// ── the guard ───────────────────────────────────────────────────────────────
export type GuardPolicy = {
  surface: string
  /** State-changing call: enforce same-origin + JSON content type. */
  mutating: boolean
  rate?: RateBucket
}

export type GuardOk = { ok: true; principal: Principal; rateKey: string }
export type GuardFail = { ok: false; response: NextResponse }

export function guardSignalFrame(req: Request, policy: GuardPolicy): GuardOk | GuardFail {
  const mode = busMode()
  const fail = (r: NextResponse): GuardFail => ({ ok: false, response: r })

  if (mode === "locked") {
    return fail(sfError(503, "bus_locked", busStatus().note, policy.surface))
  }

  // Cross-site requests are refused for every method (CSRF + cross-site reads/streams).
  if (originCheck(req) === "cross") {
    return fail(sfError(403, "forbidden_origin", "Cross-origin requests are not accepted by the SignalFrame bus.", policy.surface))
  }

  let principal: Principal
  if (mode === "authenticated") {
    const configured = getConfiguredHubToken()
    const presented = extractHubToken(req)
    if (presented) {
      if (!tokenMatches(presented, configured)) {
        return fail(sfError(401, "unauthorized", "Operator token rejected.", policy.surface))
      }
      principal = { id: OPERATOR_ID, kind: "token", authenticated: true }
    } else if (verifySessionValue(readCookie(req, SESSION_COOKIE))) {
      // Cookie auth is a browser path: mutating calls must prove same-origin explicitly.
      if (policy.mutating && !req.headers.get("origin") && req.headers.get("sec-fetch-site") !== "same-origin") {
        return fail(sfError(403, "forbidden_origin", "Session-authenticated writes must be same-origin.", policy.surface))
      }
      principal = { id: OPERATOR_ID, kind: "session", authenticated: true }
    } else {
      return fail(
        sfError(401, "auth_required", "Operator token (Authorization: Bearer) or operator session required.", policy.surface, {
          "WWW-Authenticate": 'Bearer realm="signalframe"',
        }),
      )
    }
  } else {
    // local-dev: explicit opt-in, loopback Host only (defeats DNS rebinding from a web page).
    if (!isLoopbackHost(req)) {
      return fail(sfError(403, "forbidden_host", "LOCAL DEVELOPMENT BUS only answers on a loopback host.", policy.surface))
    }
    principal = { id: "local-dev", kind: "local-dev", authenticated: false }
  }

  if (policy.mutating) {
    const ct = (req.headers.get("content-type") || "").toLowerCase()
    if (req.method !== "DELETE" && !ct.startsWith("application/json")) {
      return fail(sfError(415, "unsupported_media_type", "Content-Type must be application/json.", policy.surface))
    }
  }

  const rateKey = `${principal.id}|${clientHint(req)}`
  if (policy.rate) {
    const r = takeToken(rateKey, policy.rate)
    if (!r.ok) {
      return fail(sfError(429, "rate_limited", "Too many requests.", policy.surface, { "Retry-After": String(r.retryAfterS) }))
    }
  }
  return { ok: true, principal, rateKey }
}

// ── body reading with a hard cap before/while parsing ─────────────────────────
export const MAX_BODY_BYTES = {
  messages: 16 * 1024,
  presence: 8 * 1024,
  session: 2 * 1024,
  glyph: 128 * 1024,
} as const

export async function readJsonBody(
  req: Request,
  maxBytes: number,
  surface: string,
): Promise<{ ok: true; value: unknown } | GuardFail> {
  const declared = req.headers.get("content-length")
  if (declared !== null) {
    const n = Number(declared)
    if (!Number.isFinite(n) || n < 0) return { ok: false, response: sfError(400, "invalid_json", "Bad Content-Length.", surface) }
    if (n > maxBytes) return { ok: false, response: sfError(413, "payload_too_large", `Body exceeds ${maxBytes} bytes.`, surface) }
  }
  if (!req.body) return { ok: false, response: sfError(400, "invalid_json", "Request body required.", surface) }
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      try {
        await reader.cancel()
      } catch {
        /* ignore */
      }
      return { ok: false, response: sfError(413, "payload_too_large", `Body exceeds ${maxBytes} bytes.`, surface) }
    }
    chunks.push(value)
  }
  const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)))
  try {
    return { ok: true, value: JSON.parse(buf.toString("utf8")) }
  } catch {
    return { ok: false, response: sfError(400, "invalid_json", "Body is not valid JSON.", surface) }
  }
}

// ── strict schema helpers (hand-rolled; no new dependency) ───────────────────
export type SchemaResult<T> = { ok: true; value: T } | { ok: false; detail: string }

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

export function rejectUnknownKeys(o: Record<string, unknown>, allowed: readonly string[]): string | null {
  const extra = Object.keys(o).filter((k) => !allowed.includes(k))
  return extra.length ? `Unknown field(s): ${extra.slice(0, 5).map((k) => k.slice(0, 32)).join(", ")}` : null
}

/** Display names are cosmetic: trimmed, control chars stripped, capped. Never identity. */
export function sanitizeDisplayName(v: unknown, fallback: string): string {
  if (typeof v !== "string") return fallback
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 64)
  return s || fallback
}

export type PostMessageInput = { channel: SfChannel; body: string; displayName: string }

const POST_MESSAGE_KEYS = ["channel", "body", "displayName", "from"] as const
export const MAX_MESSAGE_CHARS = 8000

/**
 * Strict schema for POST /api/signalframe/messages.
 * `from` is accepted ONLY as a legacy alias for `displayName` — it never sets identity.
 */
export function parsePostMessage(v: unknown, principal: Principal): SchemaResult<PostMessageInput> | { ok: false; channel: true; detail: string } {
  if (!isPlainObject(v)) return { ok: false, detail: "Body must be a JSON object." }
  const unknown = rejectUnknownKeys(v, POST_MESSAGE_KEYS)
  if (unknown) return { ok: false, detail: unknown }
  if (typeof v.channel !== "string") return { ok: false, detail: "channel is required (team | whisper)." }
  if (!(SF_CHANNELS as readonly string[]).includes(v.channel)) {
    return { ok: false, channel: true, detail: "Unsupported channel." }
  }
  if (typeof v.body !== "string") return { ok: false, detail: "body must be a string." }
  const body = v.body.trim()
  if (!body) return { ok: false, detail: "body is required." }
  if (body.length > MAX_MESSAGE_CHARS) return { ok: false, detail: `body exceeds ${MAX_MESSAGE_CHARS} characters.` }
  if (v.displayName !== undefined && typeof v.displayName !== "string") return { ok: false, detail: "displayName must be a string." }
  if (v.from !== undefined && typeof v.from !== "string") return { ok: false, detail: "from must be a string." }
  return {
    ok: true,
    value: {
      channel: v.channel as SfChannel,
      body,
      displayName: sanitizeDisplayName(v.displayName ?? v.from, principal.id),
    },
  }
}

export function parseLimit(v: string | null, def: number, max: number): number | null {
  if (v === null || v === "") return def
  if (!/^\d{1,4}$/.test(v)) return null
  const n = Number(v)
  if (n < 1) return null
  return Math.min(n, max)
}
