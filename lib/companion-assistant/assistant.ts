/**
 * Companion Assistant — one turn.
 *
 * explain → knowledge index (verbatim hub sources)
 * command → NEX tool gate (lib/nex/tools.ts). Destructive tools need a verified
 *           Commander token; a client boolean is never approval.
 * chat    → NEX turn (local-only by default). No canned reply when no model answers —
 *           the error is returned as-is.
 * learn   → consent store; predict → prediction engine over this user's own events.
 * After the turn, activity is recorded ONLY if the user opted into Learn Mode
 * (and voice consent for voice turns).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { runNexTool, runNexTurn, type NexToolResult, type NexTurn } from "@/lib/nex"
import {
  forgetUser,
  readActivity,
  readConsent,
  recordActivity,
  setConsent,
  storageSummary,
  type Channel,
  type Consent,
  type RecordResult,
} from "./consent"
import { explain, getKnowledgeIndex, type Explanation, type KnowledgeIndex } from "./knowledge"
import { analyzeDaily, analyzeRhythm, analyzeSequence } from "./predict"
import { helpText, routeMessage, type Intent } from "./router"

type Env = Record<string, string | undefined>

export interface AssistantHooks {
  env?: Env
  now?: () => number
  knowledge?: KnowledgeIndex
  runTool?: (name: string, args: Record<string, unknown>, gate: { commanderToken?: string | null }) => Promise<NexToolResult>
  nexTurn?: (req: { text: string; privacy: "local-only" | "remote-ok" }) => Promise<NexTurn>
}

export interface AssistantInput {
  userId: string
  text: string
  channel?: Channel
  commanderToken?: string | null
  privacy?: "local-only" | "remote-ok"
  tzOffsetMinutes?: number
}

export interface AssistantReply {
  ok: boolean
  intent: Intent
  reply: string
  sources?: Explanation["excerpts"]
  tool?: NexToolResult
  nex?: { id: string; model: string | null; nodeId: string | null; error: string | null }
  consent?: Consent
  prediction?: Prediction
  recorded: RecordResult | { recorded: false; reason: "not_recorded_for_intent" }
}

export interface Prediction {
  events: number
  rhythm: ReturnType<typeof analyzeRhythm>
  daily: ReturnType<typeof analyzeDaily>
  sequence: ReturnType<typeof analyzeSequence>
}

export function predictForUser(userId: string, tzOffsetMinutes: number, env?: Env, now: number = Date.now()): Prediction {
  const ev = readActivity(userId, env).sort((a, b) => a.at - b.at)
  const ts = ev.map((e) => e.at)
  return {
    events: ev.length,
    rhythm: analyzeRhythm(ts),
    daily: analyzeDaily(ts, tzOffsetMinutes, now),
    sequence: analyzeSequence(ev.map((e) => e.key)),
  }
}

function describePrediction(p: Prediction): string {
  const lines = [`Learn Mode events on this box: ${p.events}`]
  if (p.daily.status === "ok") {
    lines.push(`Peak activity hour (24 h harmonic): ${p.daily.peakHour.toFixed(2)} local · next likely hour: ${p.daily.nextLikelyHour}:00 · top hours: ${p.daily.topHours.join(", ")}`)
  } else lines.push(`Daily profile: needs ${p.daily.need.events} events (have ${p.daily.have.events}).`)
  if (p.rhythm.status === "ok") {
    lines.push(
      `Spectrum over ${p.rhythm.bins} h: daily-cycle power share ${(p.rhythm.dailyShare * 100).toFixed(1)}%` +
        (p.rhythm.weeklyShare != null ? `, weekly ${(p.rhythm.weeklyShare * 100).toFixed(1)}%` : "") +
        ` · top periods: ${p.rhythm.peaks.map((x) => `${x.periodHours} h`).join(", ")}`,
    )
  } else lines.push(`Spectrum: needs ${p.rhythm.need.events} events over ${p.rhythm.need.spanHours} h (have ${p.rhythm.have.events} over ${p.rhythm.have.spanHours} h).`)
  if (p.sequence.status === "ok") {
    const top = p.sequence.next.predictions.map((x) => `${x.key} (${(x.p * 100).toFixed(0)}%, n=${x.count})`).join(", ")
    lines.push(
      `Likely next request: ${top || "none"} · measured top-1 accuracy ${(p.sequence.evaluation.top1Accuracy * 100).toFixed(1)}% vs baseline ${(p.sequence.evaluation.baselineTop1Accuracy * 100).toFixed(1)}% over ${p.sequence.evaluation.evaluated} steps`,
    )
  } else lines.push(`Next-request model: needs ${p.sequence.need.keys} requests (have ${p.sequence.have.keys}).`)
  return lines.join("\n")
}

export async function handleAssistantMessage(input: AssistantInput, hooks: AssistantHooks = {}): Promise<AssistantReply> {
  const env = hooks.env
  const now = hooks.now ? hooks.now() : Date.now()
  const channel: Channel = input.channel ?? "chat"
  const routed = routeMessage(input.text, channel)
  const runTool = hooks.runTool ?? runNexTool
  const userId = input.userId

  let out: Omit<AssistantReply, "recorded">

  switch (routed.intent) {
    case "help":
      out = { ok: true, intent: "help", reply: helpText() }
      break
    case "learn": {
      const l = routed.learn!
      if (l.op === "forget") {
        const f = forgetUser(userId, env)
        out = { ok: true, intent: "learn", reply: f.deleted ? "Deleted your Learn Mode profile and consent from this box." : "Nothing stored for you on this box.", consent: readConsent(userId, env) }
        return { ...out, recorded: { recorded: false, reason: "not_recorded_for_intent" } }
      }
      let c: Consent
      if (l.op === "on") c = setConsent(userId, { learn: true }, env, now)
      else if (l.op === "off") c = setConsent(userId, { learn: false }, env, now)
      else if (l.op === "voice") c = setConsent(userId, { voice: l.value }, env, now)
      else if (l.op === "text") c = setConsent(userId, { storeText: l.value }, env, now)
      else c = readConsent(userId, env)
      const s = storageSummary(userId, env)
      const refused = (l.op === "voice" || l.op === "text") && l.value && !c.learn ? " (turn Learn Mode on first)" : ""
      out = {
        ok: true,
        intent: "learn",
        reply: `Learn Mode: ${c.learn ? "ON" : "OFF"} · voice capture: ${c.voice ? "ON" : "OFF"} · keep message text: ${c.storeText ? "ON" : "OFF"}${refused}\nStored on this box: ${s.events} event(s), ${s.bytes} bytes at ${s.path}`,
        consent: c,
      }
      return { ...out, recorded: { recorded: false, reason: "not_recorded_for_intent" } }
    }
    case "predict": {
      const p = predictForUser(userId, input.tzOffsetMinutes ?? 0, env, now)
      out = { ok: true, intent: "predict", reply: describePrediction(p), prediction: p }
      return { ...out, recorded: { recorded: false, reason: "not_recorded_for_intent" } }
    }
    case "explain": {
      const ex = explain(hooks.knowledge ?? getKnowledgeIndex(), routed.subject || routed.text)
      out = { ok: ex.found, intent: "explain", reply: ex.text, sources: ex.excerpts }
      break
    }
    case "command": {
      const cmd = routed.command!
      if (!cmd.tool) {
        out = { ok: false, intent: "command", reply: helpText() }
        break
      }
      const res = await runTool(cmd.tool, cmd.args, { commanderToken: input.commanderToken ?? null })
      const payload = res.payload !== undefined ? `\n${JSON.stringify(res.payload, null, 2)}` : ""
      out = { ok: res.ok, intent: "command", reply: `[NEX ${res.name}] ${res.status}: ${res.detail}${payload}`, tool: res }
      break
    }
    default: {
      const turnFn = hooks.nexTurn ?? ((r: { text: string; privacy: "local-only" | "remote-ok" }) => runNexTurn({ text: r.text, privacy: r.privacy }))
      const turn = await turnFn({ text: routed.text, privacy: input.privacy === "remote-ok" ? "remote-ok" : "local-only" })
      out = {
        ok: !turn.error && Boolean(turn.reply),
        intent: "chat",
        reply: turn.reply ?? `NEX could not answer: ${turn.error ?? "no reply"}`,
        nex: { id: turn.id, model: turn.model.name, nodeId: turn.model.nodeId, error: turn.error },
      }
    }
  }

  const recorded = recordActivity(userId, { at: now, channel, intent: routed.intent, key: routed.key, text: routed.text }, env)
  return { ...out, recorded }
}
