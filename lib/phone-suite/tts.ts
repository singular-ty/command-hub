/**
 * Text-to-speech: ElevenLabs, female voice. Reads ELEVENLABS_API_KEY / PHONE_TTS_VOICE_ID /
 * PHONE_TTS_MODEL from the server env (.env.local, chmod 600). No key → { ok:false, state:"planned" }
 * and the phone route falls back to Twilio's built-in <Say> voice (labelled as such) — never silence
 * pretending to be the AI voice. Voice settings come from voice-tuning.ts (tone-adaptive).
 * Default voice id EXAVITQu4vr4xnSDxMaL ("Sarah", ElevenLabs premade female) — UNVERIFIED on your
 * plan until the key is present; set PHONE_TTS_VOICE_ID to any voice you own.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { VoiceArm } from "./voice-tuning"
import { envOf, type SuiteHooks } from "./store"

export const DEFAULT_FEMALE_VOICE = "EXAVITQu4vr4xnSDxMaL"

export function ttsConfigured(h?: SuiteHooks): boolean {
  return !!envOf(h).ELEVENLABS_API_KEY?.trim()
}

export async function synthesize(text: string, arm: VoiceArm, h?: SuiteHooks): Promise<{ ok: true; mp3: Uint8Array; voiceId: string; model: string; ms: number } | { ok: false; state: "planned" | "error"; error: string }> {
  const env = envOf(h)
  const key = env.ELEVENLABS_API_KEY?.trim()
  if (!key) return { ok: false, state: "planned", error: "ELEVENLABS_API_KEY not set in .env.local" }
  const voiceId = env.PHONE_TTS_VOICE_ID?.trim() || DEFAULT_FEMALE_VOICE
  const model = env.PHONE_TTS_MODEL?.trim() || "eleven_flash_v2_5"
  const f = h?.fetchImpl ?? fetch
  const t0 = Date.now()
  try {
    const r = await f(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_22050_32`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({
        text: text.slice(0, 900),
        model_id: model,
        voice_settings: { stability: arm.stability, similarity_boost: arm.similarity_boost, style: arm.style, speed: arm.speed, use_speaker_boost: true },
      }),
      signal: AbortSignal.timeout(12_000),
    })
    if (!r.ok) return { ok: false, state: "error", error: `ElevenLabs HTTP ${r.status}: ${(await r.text().catch(() => "")).slice(0, 160)}` }
    return { ok: true, mp3: new Uint8Array(await r.arrayBuffer()), voiceId, model, ms: Date.now() - t0 }
  } catch (e) {
    return { ok: false, state: "error", error: (e as Error).message }
  }
}
