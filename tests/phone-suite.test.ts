/**
 * Phone · Voice suite (G18, 2026-11-29): prosody math on synthesized audio, voice-tuning bandit,
 * caller memory consent, TwiML/SMS guards, Twilio signature reuse, telecom-defense detectors,
 * a full call turn with injected seams (recording / STT / brain / TTS), checkout routing, add-in
 * manifests. No network: every external edge is an injected function or an unconfigured env.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import {
  ACCOUNT_PLAN, analyzeProsody, decodeWav, emptyBaseline, encodeWav, endCall, ENV_VARS, frameF0, inspectEvent, listAlerts,
  loadCaller, onCallStart, onTurn, operatorGate, parseRememberReply, pickArm, planCheckout, prepareOutbound, rateArm,
  readWebhook, replyTwiml, rewardFromProsody, notePick, saveCaller, scoreAndUpdate, sendText, sensitiveFindings, tuningReport,
  ARMS, TELEPHONY, ESIM_VERDICT, THREAT_MODEL, putClip, getClip, clipPath, verifyClipSig,
} from "@/lib/phone-suite"
import { validatePluginManifest } from "@/lib/modules/plugin-sdk"
import { isModuleManifest } from "@/lib/modules/types"

const ROOT = path.resolve(__dirname, "..")
let env: Record<string, string | undefined>
function freshEnv(extra: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phone-suite-"))
  env = { PHONE_SUITE_DATA_DIR: dir, PHONE_CONSENT_FILE: path.join(dir, "consent.json"), PHONE_INBOX_FILE: path.join(dir, "inbox.json"), ...extra }
  process.env.CALLER_DATA_DIR = path.join(dir, "caller")
  return { env }
}

function tone(f0: number, sec: number, rate = 8000, amp = 0.3) {
  const n = Math.round(sec * rate)
  const s = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / rate
    s[i] = amp * (Math.sin(2 * Math.PI * f0 * t) + 0.5 * Math.sin(4 * Math.PI * f0 * t) + 0.25 * Math.sin(6 * Math.PI * f0 * t)) / 1.75
  }
  return { sampleRate: rate, samples: s }
}
/** syllable-like bursts: on/off envelope so onset rate is measurable */
function speechy(f0: number, sec: number, amp: number, burstsPerSec: number) {
  const p = tone(f0, sec, 8000, amp)
  const period = 8000 / burstsPerSec
  for (let i = 0; i < p.samples.length; i++) if (i % period > period * 0.6) p.samples[i] = 0
  return p
}

describe("prosody (computed signals)", () => {
  it("detects F0 of a harmonic tone within 3%", () => {
    for (const f of [110, 180, 240]) {
      const p = tone(f, 0.04 * 1, 8000)
      const est = frameF0(p.samples, 8000)
      expect(est).not.toBeNull()
      expect(Math.abs((est as number) - f) / f).toBeLessThan(0.03)
    }
  })
  it("WAV PCM16 round-trips and µ-law WAV decodes", () => {
    const p = tone(200, 0.5)
    const back = decodeWav(encodeWav(p))
    expect(back.sampleRate).toBe(8000)
    expect(back.samples.length).toBe(p.samples.length)
    const f = analyzeProsody(back)
    expect(Math.abs((f.f0Hz as number) - 200)).toBeLessThan(6)
    // µ-law: 8-bit format 7
    const n = 800
    const buf = new Uint8Array(44 + n)
    const dv = new DataView(buf.buffer)
    const w = (o: number, s: string) => [...s].forEach((c, i) => (buf[o + i] = c.charCodeAt(0)))
    w(0, "RIFF"); dv.setUint32(4, 36 + n, true); w(8, "WAVE"); w(12, "fmt "); dv.setUint32(16, 16, true)
    dv.setUint16(20, 7, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true)
    dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w(36, "data"); dv.setUint32(40, n, true)
    buf.fill(0xff, 44)
    const mu = decodeWav(buf)
    expect(mu.samples.length).toBe(n)
    expect(Math.max(...Array.from(mu.samples).map(Math.abs))).toBeLessThan(0.001)
  })
  it("silence is labelled silent; first utterances build a baseline; a louder higher faster turn reads activated+", () => {
    let b = emptyBaseline()
    const silent = scoreAndUpdate(analyzeProsody({ sampleRate: 8000, samples: new Float32Array(8000) }), b)
    expect(silent.state.label).toBe("silent")
    for (const f of [150, 155, 148, 152]) {
      const r = scoreAndUpdate(analyzeProsody(speechy(f, 2, 0.12, 3)), b)
      b = r.baseline
    }
    expect(b.n).toBe(4)
    const calm = scoreAndUpdate(analyzeProsody(speechy(151, 2, 0.12, 3)), b)
    expect(["neutral", "calm"]).toContain(calm.state.label)
    const hot = scoreAndUpdate(analyzeProsody(speechy(230, 2, 0.6, 6)), calm.baseline)
    expect(["activated", "agitated"]).toContain(hot.state.label)
    expect(hot.state.toneShift).toBe(true)
    expect(hot.state.note).toMatch(/not felt emotion/)
  })
})

describe("voice tuning bandit", () => {
  beforeEach(() => freshEnv())
  it("explores untried presets, rewards de-escalation, validates ratings", () => {
    const h = { env }
    const first = pickArm("agitated", h)
    expect(ARMS.map((a) => a.id)).toContain(first.id)
    notePick("+15550001111", "agitated", first, 2.0, Date.now(), h)
    const r = rewardFromProsody("+15550001111", 0.5, h)
    expect(r).toBeCloseTo(1.5, 5)
    expect(rateArm("neutral", "warm", 5, h).ok).toBe(true)
    expect(rateArm("neutral", "warm", 9, h).ok).toBe(false)
    const rep = tuningReport(h)
    expect(rep.samples).toBe(2)
    expect(rep.table.find((t) => t.label === "agitated")?.arms[0].meanReward).toBeCloseTo(1.5, 3)
  })
})

describe("caller memory", () => {
  beforeEach(() => freshEnv({ PHONE_OPERATOR_NUMBERS: "+15550009999" }))
  it("strangers keep words only with consent; the operator always persists", () => {
    const h = { env }
    const s = loadCaller("+15550001234", h)
    s.turns.push({ who: "caller", text: "hello", at: new Date().toISOString(), channel: "voice" })
    saveCaller(s, h)
    endCall("+15550001234", h)
    expect(loadCaller("+15550001234", h).turns).toHaveLength(0)
    expect(loadCaller("+15550001234", h).calls).toBe(1)
    const op = loadCaller("+15550009999", h)
    expect(op.isOperator).toBe(true)
    op.turns.push({ who: "caller", text: "status?", at: new Date().toISOString(), channel: "voice" })
    saveCaller(op, h)
    endCall("+15550009999", h)
    expect(loadCaller("+15550009999", h).turns).toHaveLength(1)
    expect(parseRememberReply("yeah sure")).toBe("yes")
    expect(parseRememberReply("no thanks")).toBe("no")
    expect(parseRememberReply("what's the weather")).toBeNull()
  })
})

describe("line guards", () => {
  beforeEach(() => freshEnv())
  it("TwiML escapes text and records the next turn", () => {
    const x = replyTwiml({ say: `a <b> & "c"`, turnUrl: "https://x.example/api/phone-suite/twilio/turn" })
    expect(x).toContain("a &lt;b&gt; &amp; &quot;c&quot;")
    expect(x).toContain('<Record maxLength="20"')
    expect(replyTwiml({ say: "bye", hangup: true, turnUrl: "u" })).toContain("<Hangup/>")
  })
  it("sensitive-content guard catches codes, cards, keys and coin addresses; plain text passes", () => {
    expect(sensitiveFindings("Your verification code is 482913")).toContain("one-time code")
    expect(sensitiveFindings("card 4111 1111 1111 1111")).toContain("card-like number")
    expect(sensitiveFindings("here is the api key")).toContain("credential word")
    expect(sensitiveFindings("4" + "A".repeat(94))).toContain("Monero address")
    expect(sensitiveFindings("Running 10 minutes late, see you soon")).toEqual([])
  })
  it("Twilio signature: valid passes, tampered fails (lib/caller HMAC-SHA1)", async () => {
    process.env.TWILIO_AUTH_TOKEN = "test_auth_token_value"
    const base = "https://hub.example"
    const params = { CallSid: "CA123", From: "+15550001234" }
    const data = Object.keys(params).sort().reduce((a, k) => a + k + (params as Record<string, string>)[k], `${base}/api/phone-suite/twilio/voice`)
    const sig = crypto.createHmac("sha1", "test_auth_token_value").update(data).digest("base64")
    const mk = (s: string) => new Request("http://127.0.0.1:3100/api/phone-suite/twilio/voice", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": s }, body: new URLSearchParams(params).toString() })
    expect((await readWebhook(mk(sig), { env: { PUBLIC_BASE_URL: base } })).ok).toBe(true)
    expect((await readWebhook(mk(sig.replace(/.$/, "A") === sig ? sig + "x" : sig.replace(/.$/, "A")), { env: { PUBLIC_BASE_URL: base } })).ok).toBe(false)
    expect((await readWebhook(mk(sig), { env: {} })).ok).toBe(false)
    // JSON envelope from webhook_gate.py (pinned CSRF gate refuses form bodies on /api/*)
    const j = new Request("http://127.0.0.1:3100/api/phone-suite/twilio/voice", { method: "POST", headers: { "content-type": "application/json", "x-twilio-signature": sig }, body: JSON.stringify({ params }) })
    const r = await readWebhook(j, { env: { PUBLIC_BASE_URL: base } })
    expect(r.ok).toBe(true)
    expect(r.params.From).toBe("+15550001234")
    delete process.env.TWILIO_AUTH_TOKEN
  })
  it("outbound needs consent; SMS stays not_configured without Twilio", async () => {
    const p = prepareOutbound("+15550001234", "test", "voice", { env })
    expect(p.ok).toBe(false)
    expect(JSON.stringify(p)).toMatch(/no consent/)
    const s = await sendText("+15550001234", "hi", "x", { env })
    expect(s.status).toBe("not_configured")
  })
})

describe("telecom defense", () => {
  beforeEach(() => freshEnv({ PHONE_OPERATOR_NUMBERS: "+15550009999", PHONE_OPERATOR_PIN: "4321" }))
  it("operator caller ID without A-attestation is not trusted; PIN or attestation A verifies", () => {
    const h = { env }
    const spoof = operatorGate({ From: "+15550009999", StirVerstat: "TN-Validation-Passed-C" }, h)
    expect(spoof.verified).toBe(false)
    expect(spoof.needPin).toBe(true)
    expect(operatorGate({ From: "+15550009999", StirVerstat: "TN-Validation-Passed-A" }, h).verified).toBe(true)
    expect(operatorGate({ From: "+15550009999" }, h, "4321").via).toBe("pin")
    expect(operatorGate({ From: "+15550009999" }, h, "0000").verified).toBe(false)
    const alerts = inspectEvent("voice", { From: "+15550009999" }, h, { operator: spoof })
    expect(alerts.map((a) => a.kind)).toContain("spoof-suspect")
  })
  it("unrequested OTP, region drift and bursts raise alerts", () => {
    const h = { env, now: () => 1_800_000_000_000 }
    expect(inspectEvent("sms", { From: "+15550001234", Body: "Your login code is 551203", FromCountry: "US", FromState: "CA" }, h).map((a) => a.kind)).toContain("otp-unrequested")
    expect(inspectEvent("sms", { From: "+15550001234", Body: "hi", FromCountry: "US", FromState: "NY" }, h).map((a) => a.kind)).toContain("geo-drift")
    let burst = false
    for (let i = 0; i < 9; i++) burst = burst || inspectEvent("voice", { From: "+15550007777" }, h).some((a) => a.kind === "burst")
    expect(burst).toBe(true)
    expect(listAlerts(h).length).toBeGreaterThanOrEqual(3)
    expect(THREAT_MODEL.length).toBeGreaterThanOrEqual(6)
  })
})

describe("call session (injected seams, real pipeline code)", () => {
  beforeEach(() => freshEnv({ PHONE_OPERATOR_NUMBERS: "+15550009999", PUBLIC_BASE_URL: "https://hub.example" }))
  it("operator call: greet → recorded turn → prosody + STT + brain + TTS → <Play> reply; memory persists", async () => {
    const seen: string[] = []
    const h = {
      env,
      getRecording: async () => encodeWav(speechy(160, 1.5, 0.2, 3)),
      stt: async () => ({ ok: true, text: "what's the hub status", engine: "faster-whisper" as const, ms: 5 }),
      call: async (i: { system?: string; remember?: boolean }) => {
        seen.push(String(i.system))
        expect(i.remember).toBe(true)
        return { ok: true, text: "All services are up. [END_CALL]", model: "test-model", affectOut: null }
      },
      tts: async () => ({ ok: true as const, mp3: new Uint8Array([0xff, 0xfb, 0x90]), voiceId: "v", model: "m", ms: 1 }),
    }
    const greet = await onCallStart({ CallSid: "CA1", From: "+15550009999", Direction: "inbound", StirVerstat: "TN-Validation-Passed-A" }, h)
    expect(greet).toMatch(/<Play>https:\/\/hub\.example\/api\/phone-suite\/audio\/[a-f0-9]{32}\?exp=\d+&amp;sig=[a-f0-9]{64}<\/Play>/)
    const t = await onTurn({ CallSid: "CA1", RecordingUrl: "https://api.twilio.com/x", RecordingSid: "RE" + "0".repeat(32) }, h)
    expect(t.twiml).toContain("<Play>")
    expect(t.twiml).toContain("<Hangup/>")
    expect(seen[0]).toMatch(/verified operator/)
    const rec = loadCaller("+15550009999", { env })
    expect(rec.turns.map((x) => x.who)).toEqual(["caller", "ai"])
    expect(rec.baseline.n).toBe(1)
  })
  it("STT down → honest spoken failure, no invented reply", async () => {
    const h = {
      env,
      getRecording: async () => encodeWav(speechy(160, 1, 0.2, 3)),
      stt: async () => ({ ok: false, text: "", engine: "none" as const, error: "sidecar unreachable" }),
      call: async () => { throw new Error("brain must not be called") },
      tts: async () => ({ ok: false as const, state: "planned" as const, error: "no key" }),
    }
    await onCallStart({ CallSid: "CA2", From: "+15550001234", Direction: "inbound" }, h)
    const t = await onTurn({ CallSid: "CA2", RecordingUrl: "https://api.twilio.com/y" }, h)
    expect(t.twiml).toMatch(/speech recognition is offline/)
    expect(t.twiml).toContain("<Hangup/>")
  })
})

describe("checkout + plan + add-ins", () => {
  it("routes XMR direct / swap / card per vendor rule", () => {
    expect((planCheckout("Silent.link (eSIM)", 9) as { route: string }).route).toBe("xmr-direct")
    const t = planCheckout("Telnyx", 100) as { route: string; swapTarget: string }
    expect(t.route).toBe("swap-then-pay")
    expect(t.swapTarget).toBe("BTC")
    expect((planCheckout("Twilio", 20) as { route: string }).route).toBe("card-on-approval")
    expect("error" in planCheckout("Nope", 1)).toBe(true)
  })
  it("plan documents Silent.link has no call/SMS API and JMP forbids automation", () => {
    const sl = TELEPHONY.find((t) => t.id === "silentlink")!
    expect(sl.voiceApi || sl.smsApi).toBe(false)
    expect(TELEPHONY.find((t) => t.id === "jmp")!.aiAutomationAllowed).toBe("no")
    expect(ESIM_VERDICT.summary).toMatch(/Not feasible to virtualize/)
  })
  it("every env var named by the suite is documented in .env.example", () => {
    const ex = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8")
    const names = new Set([...Object.values(ENV_VARS).flat(), ...ACCOUNT_PLAN.flatMap((a) => a.envVars)])
    for (const n of names) expect(ex, n).toMatch(new RegExp(`^#?\\s?${n}=`, "m"))
  })
  it("add-in manifests validate (plugin SDK + base schema, no banned words)", () => {
    for (const id of ["voice-pipeline", "phone-line", "telecom-defense-pack", "esim-assessor", "xmr-checkout"]) {
      const m = JSON.parse(fs.readFileSync(path.join(ROOT, "modules", id, "module.json"), "utf8"))
      expect(isModuleManifest(m), id).toBe(true)
      const v = validatePluginManifest(m)
      expect(v.ok, `${id}: ${JSON.stringify(v)}`).toBe(true)
      expect(fs.existsSync(path.join(ROOT, "scripts", "addins", `${id}.sh`))).toBe(true)
    }
  })
})

describe("audio clip capability", () => {
  it("signed, expiring clip URLs; tampered or expired sigs refused", () => {
    const h = freshEnv()
    const id = putClip(new Uint8Array([1, 2, 3]), h)
    expect(getClip(id, h)?.length).toBe(3)
    const u = new URL("https://x" + clipPath(id, h))
    const exp = u.searchParams.get("exp"), sig = u.searchParams.get("sig")!
    expect(verifyClipSig(id, exp, sig, h)).toBe(true)
    expect(verifyClipSig(id, exp, sig.replace(/^./, sig[0] === "a" ? "b" : "a"), h)).toBe(false)
    expect(verifyClipSig(id, String(Number(exp) + 1), sig, h)).toBe(false)
    expect(verifyClipSig(id, exp, sig, { ...h, now: () => Number(exp) + 1 })).toBe(false)
    expect(verifyClipSig("../etc", exp, sig, h)).toBe(false)
    expect((fs.statSync(path.join(h.env.PHONE_SUITE_DATA_DIR!, "audio.key")).mode & 0o777).toString(8)).toBe("600")
  })
})
