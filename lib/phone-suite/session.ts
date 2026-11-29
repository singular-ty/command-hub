/**
 * Call/SMS session logic behind the Twilio webhook routes (kept here so it is testable without HTTP).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { handleInbound } from "@/lib/phone-privacy"
import { clipPath, putClip } from "./audio-store"
import { brainTurn, type BrainCall } from "./brain"
import { deleteRecording, disclosure, fetchRecording, publicBase, replyTwiml, sensitiveFindings, smsTwiml } from "./line"
import { endCall, loadCaller, parseRememberReply, saveCaller, type CallerRecord } from "./memory"
import { analyzeProsody, decodeWav, scoreAndUpdate, type ProsodyState } from "./prosody"
import { readJson, writeJson, type SuiteHooks } from "./store"
import { transcribe, type SttResult } from "./stt"
import { inspectEvent, operatorGate } from "./telecom-defense"
import { synthesize } from "./tts"
import { notePick, pickArm, rewardFromProsody } from "./voice-tuning"

export interface SessionHooks extends SuiteHooks {
  call?: BrainCall
  stt?: (wav: Uint8Array) => Promise<SttResult>
  getRecording?: (url: string) => Promise<Uint8Array>
  tts?: typeof synthesize
}

interface LiveCall { from: string; operator: boolean; pinTries: number; askedRemember: boolean; turns: number }
const LIVE = "live-calls.json"
const live = (h?: SuiteHooks) => readJson<Record<string, LiveCall>>(LIVE, {}, h)
const setLive = (sid: string, v: LiveCall | null, h?: SuiteHooks) => {
  const m = live(h)
  if (v) m[sid] = v
  else delete m[sid]
  writeJson(LIVE, m, h)
}

const turnUrl = (h?: SuiteHooks) => `${publicBase(h)}/api/phone-suite/twilio/turn`

async function speak(text: string, label: ProsodyState["label"], callerKey: string, arousal: number | null, h?: SessionHooks): Promise<{ playUrl?: string; say?: string; voice: string }> {
  const arm = pickArm(label, h)
  const r = await (h?.tts ?? synthesize)(text, arm, h)
  if (r.ok) {
    notePick(callerKey, label, arm, arousal, Date.now(), h)
    return { playUrl: `${publicBase(h)}${clipPath(putClip(r.mp3, h), h)}`, voice: `elevenlabs:${arm.id}` }
  }
  return { say: text, voice: "twilio-polly-fallback (ElevenLabs not configured)" }
}

/** First webhook of a call (inbound ring or an outbound call being answered). */
export async function onCallStart(params: Record<string, string>, h?: SessionHooks): Promise<string> {
  const sid = params.CallSid || ""
  const from = params.Direction?.startsWith("outbound") ? params.To || "" : params.From || ""
  const op = operatorGate({ ...params, From: from }, h)
  inspectEvent("voice", { ...params, From: from }, h, { operator: op })
  setLive(sid, { from, operator: op.verified, pinTries: 0, askedRemember: false, turns: 0 }, h)
  const rec = loadCaller(from, h)
  const intro = disclosure(h)
  if (op.needPin) return replyTwiml({ say: `${intro} Please enter your PIN, then press pound.`, turnUrl: turnUrl(h), gatherPin: true })
  const greet = op.verified ? `${intro} Hey, it's good to hear from you. What's on your mind?` : rec.remember === "unasked" ? `${intro} May I remember this conversation for next time? You can say yes or no.` : `${intro} How can I help?`
  if (!op.verified && rec.remember === "unasked") setLive(sid, { from, operator: false, pinTries: 0, askedRemember: true, turns: 0 }, h)
  const s = await speak(greet, "neutral", from, null, h)
  return replyTwiml({ ...s, turnUrl: turnUrl(h) })
}

/** One recorded caller turn → reply TwiML. */
export async function onTurn(params: Record<string, string>, h?: SessionHooks): Promise<{ twiml: string; log: Record<string, unknown> }> {
  const sid = params.CallSid || ""
  const lc = live(h)[sid]
  if (!lc) return { twiml: replyTwiml({ say: "This call session has expired. Goodbye.", hangup: true, turnUrl: turnUrl(h) }), log: { error: "no live call" } }
  // PIN step
  if (params.Digits !== undefined && !lc.operator) {
    const op = operatorGate({ ...params, From: lc.from }, h, params.Digits)
    if (op.verified) {
      setLive(sid, { ...lc, operator: true }, h)
      const s = await speak("Thanks, you're verified. What's on your mind?", "neutral", lc.from, null, h)
      return { twiml: replyTwiml({ ...s, turnUrl: turnUrl(h) }), log: { pin: "ok" } }
    }
    inspectEvent("voice", { ...params, From: lc.from }, h, { pinFailed: true })
    setLive(sid, { ...lc, pinTries: lc.pinTries + 1 }, h)
    if (lc.pinTries + 1 >= 2) return { twiml: replyTwiml({ say: "That PIN didn't match. I'll treat this as a regular call. How can I help?", turnUrl: turnUrl(h) }), log: { pin: "failed-final" } }
    return { twiml: replyTwiml({ say: "That PIN didn't match. Try once more, then press pound.", turnUrl: turnUrl(h), gatherPin: true }), log: { pin: "failed" } }
  }
  if (!params.RecordingUrl) return { twiml: replyTwiml({ say: "I didn't hear anything. Goodbye.", hangup: true, turnUrl: turnUrl(h) }), log: { error: "no recording" } }

  const rec: CallerRecord = loadCaller(lc.from, h)
  let prosody: ProsodyState | null = null
  let stt: SttResult = { ok: false, text: "", engine: "none", error: "not run" }
  try {
    const wav = await (h?.getRecording ?? ((u) => fetchRecording(u, h)))(params.RecordingUrl)
    const feats = analyzeProsody(decodeWav(wav))
    const scored = scoreAndUpdate(feats, rec.baseline)
    rec.baseline = scored.baseline
    prosody = scored.state
    rewardFromProsody(lc.from, prosody.arousal, h)
    stt = await (h?.stt ?? ((w) => transcribe(w, h)))(wav)
  } catch (e) {
    stt = { ok: false, text: "", engine: "none", error: (e as Error).message }
  } finally {
    if (params.RecordingSid && !h?.getRecording) void deleteRecording(params.RecordingSid, h)
  }
  if (!stt.ok) {
    saveCaller(rec, h)
    return { twiml: replyTwiml({ say: "Sorry, my speech recognition is offline right now. Please text or try again later. Goodbye.", hangup: true, turnUrl: turnUrl(h) }), log: { stt } }
  }
  const at = new Date().toISOString()
  if (stt.text) rec.turns.push({ who: "caller", text: stt.text, at, channel: "voice", prosody: prosody ?? undefined })

  if (lc.askedRemember && rec.remember === "unasked") {
    const ans = parseRememberReply(stt.text)
    if (ans) {
      rec.remember = ans
      setLive(sid, { ...lc, askedRemember: false }, h)
      saveCaller(rec, h)
      const s = await speak(ans === "yes" ? "Got it, I'll remember. How can I help?" : "No problem, I won't keep this conversation. How can I help?", prosody?.label ?? "neutral", lc.from, prosody?.arousal ?? null, h)
      return { twiml: replyTwiml({ ...s, turnUrl: turnUrl(h) }), log: { remember: ans, prosody, stt: { engine: stt.engine, ms: stt.ms } } }
    }
  }
  const b = await brainTurn(rec, stt.text || "(silence)", prosody, "voice", lc.operator, h)
  if (!b.ok) {
    saveCaller(rec, h)
    return { twiml: replyTwiml({ say: "My brain model didn't answer in time. Please try again in a minute. Goodbye.", hangup: true, turnUrl: turnUrl(h) }), log: { brain: b.error } }
  }
  rec.turns.push({ who: "ai", text: b.text, at: new Date().toISOString(), channel: "voice" })
  saveCaller(rec, h)
  setLive(sid, { ...lc, turns: lc.turns + 1 }, h)
  const s = await speak(b.text, prosody?.label ?? "neutral", lc.from, prosody?.arousal ?? null, h)
  return { twiml: replyTwiml({ ...s, hangup: b.endCall, turnUrl: turnUrl(h) }), log: { prosody, stt: { engine: stt.engine, ms: stt.ms }, model: b.model, voice: s.voice } }
}

export function onCallStatus(params: Record<string, string>, h?: SuiteHooks): void {
  const sid = params.CallSid || ""
  const lc = live(h)[sid]
  if (lc && ["completed", "busy", "failed", "no-answer", "canceled"].includes(params.CallStatus || "")) {
    endCall(lc.from, h)
    setLive(sid, null, h)
  }
}

/** Inbound SMS → STOP handling, defense checks, brain reply (in-thread, never sensitive). */
export async function onSms(params: Record<string, string>, h?: SessionHooks): Promise<string> {
  const from = params.From || ""
  const body = (params.Body || "").slice(0, 1600)
  inspectEvent("sms", params, h)
  if (handleInbound(from, body, h)) return smsTwiml("You're unsubscribed and won't get more automated texts. Reply START to opt back in.")
  const rec = loadCaller(from, h)
  const operator = rec.isOperator && (h?.env ?? process.env).PHONE_SMS_TRUST_OPERATOR === "1"
  rec.turns.push({ who: "caller", text: body, at: new Date().toISOString(), channel: "sms" })
  const b = await brainTurn(rec, body, null, "sms", operator, h)
  if (!b.ok) {
    saveCaller(rec, h)
    return smsTwiml(null)
  }
  let reply = b.text.slice(0, 480)
  if (sensitiveFindings(reply).length) reply = "I can't send that over SMS. Ask me on the hub or in a call instead."
  rec.turns.push({ who: "ai", text: reply, at: new Date().toISOString(), channel: "sms" })
  if (rec.remember !== "yes") rec.turns = rec.turns.slice(-6)
  saveCaller(rec, h)
  return smsTwiml(`${reply} (AI assistant · reply STOP to opt out)`)
}
