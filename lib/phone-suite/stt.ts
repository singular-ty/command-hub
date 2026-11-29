/**
 * Speech-to-text. Primary: the local faster-whisper sidecar (scripts/phone-suite/stt_server.py)
 * on the operator's GPU, reached at PHONE_STT_URL (default http://172.18.0.1:9310 — the docker
 * bridge gateway so the hub container can reach the host; the sidecar never binds 0.0.0.0).
 * The sidecar requires a bearer secret (PHONE_STT_TOKEN). Optional fallback: ElevenLabs Scribe
 * when PHONE_STT_FALLBACK=elevenlabs and ELEVENLABS_API_KEY is set (audio leaves the box — opt-in).
 * Nothing is faked: when neither path works the turn returns { ok:false } and the call says so.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { envOf, type SuiteHooks } from "./store"

export interface SttResult {
  ok: boolean
  text: string
  engine: "faster-whisper" | "elevenlabs-scribe" | "none"
  language?: string
  ms?: number
  error?: string
}

export function sttUrl(h?: SuiteHooks): string {
  return (envOf(h).PHONE_STT_URL?.trim() || "http://172.18.0.1:9310").replace(/\/+$/, "")
}

export async function sttStatus(h?: SuiteHooks): Promise<{ state: "ready" | "unreachable" | "error"; detail: Record<string, unknown> }> {
  const f = h?.fetchImpl ?? fetch
  try {
    const r = await f(`${sttUrl(h)}/health`, { headers: authHeader(h), signal: AbortSignal.timeout(3000) })
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
    return { state: r.ok ? "ready" : "error", detail: { http: r.status, ...j } }
  } catch (e) {
    return { state: "unreachable", detail: { url: sttUrl(h), error: (e as Error).message, fix: "bash scripts/addins/install.sh voice-pipeline && bash scripts/addins/stt-sidecar.sh" } }
  }
}

function authHeader(h?: SuiteHooks): Record<string, string> {
  const t = envOf(h).PHONE_STT_TOKEN?.trim()
  return t ? { Authorization: `Bearer ${t}` } : {}
}

export async function transcribe(wav: Uint8Array, h?: SuiteHooks): Promise<SttResult> {
  const f = h?.fetchImpl ?? fetch
  const t0 = Date.now()
  try {
    const r = await f(`${sttUrl(h)}/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "audio/wav", ...authHeader(h) },
      body: wav as unknown as BodyInit,
      signal: AbortSignal.timeout(20_000),
    })
    const j = (await r.json().catch(() => ({}))) as { text?: string; language?: string; error?: string }
    if (r.ok && typeof j.text === "string") return { ok: true, text: j.text.trim(), engine: "faster-whisper", language: j.language, ms: Date.now() - t0 }
    if (!fallbackOn(h)) return { ok: false, text: "", engine: "none", error: j.error || `sidecar HTTP ${r.status}` }
  } catch (e) {
    if (!fallbackOn(h)) return { ok: false, text: "", engine: "none", error: `sidecar unreachable: ${(e as Error).message}` }
  }
  return scribe(wav, h, t0)
}

function fallbackOn(h?: SuiteHooks) {
  const env = envOf(h)
  return env.PHONE_STT_FALLBACK === "elevenlabs" && !!env.ELEVENLABS_API_KEY?.trim()
}

async function scribe(wav: Uint8Array, h: SuiteHooks | undefined, t0: number): Promise<SttResult> {
  const f = h?.fetchImpl ?? fetch
  const fd = new FormData()
  fd.append("model_id", "scribe_v1")
  fd.append("file", new Blob([wav as unknown as BlobPart], { type: "audio/wav" }), "turn.wav")
  try {
    const r = await f("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": envOf(h).ELEVENLABS_API_KEY!.trim() }, body: fd, signal: AbortSignal.timeout(20_000) })
    const j = (await r.json().catch(() => ({}))) as { text?: string; language_code?: string; detail?: unknown }
    if (r.ok && typeof j.text === "string") return { ok: true, text: j.text.trim(), engine: "elevenlabs-scribe", language: j.language_code, ms: Date.now() - t0 }
    return { ok: false, text: "", engine: "none", error: `scribe HTTP ${r.status}` }
  } catch (e) {
    return { ok: false, text: "", engine: "none", error: `scribe: ${(e as Error).message}` }
  }
}
