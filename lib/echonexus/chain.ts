/**
 * EchoNexus inter-AI daisy chain (t1350u §11): operator objective → plan → reason → verify → synthesize → archive.
 *
 * Each seat is a real model call through Heimdall (local-first; remote only when the operator sets remote-ok and the
 * context is not PRIVATE). Every hop is a sealed WhisperMesh envelope whose parent_digest links to the previous hop.
 * The verifier seat is instructed to critique, not agree; its output is kept verbatim. The archive step writes the
 * envelope chain to <echonexus data>/chains/<trace>.json (GhostRoot) and posts a short system note to the SignalFrame
 * team bus. Operator review of consequential actions stays with the operator: this chain never executes tools.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { heimdallCall, type HeimdallDeps, type HeimdallRequest } from "./heimdall"
import { echonexusDataDir } from "./store"
import { sealEnvelope, verifyChain, type Classification, type WhisperMeshEnvelope } from "./whispermesh-envelope"
import type { WorkerRole } from "./registry"

export interface ChainSeat { id: string; role: WorkerRole; task: string; system: string }
export const DEFAULT_SEATS: ChainSeat[] = [
  { id: "planner", role: "REASON", task: "decompose", system: "You are the EchoNexus planner seat. Break the operator objective into 3-6 concrete, checkable steps. Name assumptions. No preamble." },
  { id: "reasoner", role: "REASON", task: "analyze", system: "You are the local reasoning seat. Work the plan step by step and produce the best answer you can. Mark anything you are unsure of as UNVERIFIED." },
  { id: "verifier", role: "CODE", task: "verify", system: "You are the independent verification seat. Do NOT agree by default. List concrete errors, unsupported claims, missing steps, and risks in the previous answer. If it is correct, say exactly what you checked." },
  { id: "synthesizer", role: "REASON", task: "synthesize", system: "You are the synthesis seat. Reconcile the answer with the verifier's critique. Keep disagreements visible, state remaining uncertainty, and give the final artifact." },
]

export interface ChainResult {
  ok: boolean
  traceId: string
  envelopes: WhisperMeshEnvelope[]
  seats: Array<{ seat: string; ok: boolean; provider: string | null; model: string | null; ms: number; error?: string }>
  final: string
  verified: { ok: boolean; brokenAt: number | null; reason: string }
  archivedTo: string | null
}

export async function runChain(
  input: { objective: string; privacy?: "local-only" | "remote-ok"; contextTags?: string[]; seats?: ChainSeat[]; maxTokens?: number; seatTimeoutMs?: number; contextChars?: number; archive?: boolean; postToBus?: boolean },
  deps?: HeimdallDeps,
): Promise<ChainResult> {
  const traceId = `trace_${crypto.randomBytes(6).toString("hex")}`
  const locked = (input.contextTags ?? []).some((t) => t.toLowerCase() === "private")
  const classification: Classification = locked ? "private" : input.privacy === "remote-ok" ? "remote-ok" : "local-only"
  const seats = (input.seats?.length ? input.seats : DEFAULT_SEATS).slice(0, 8)
  const envelopes: WhisperMeshEnvelope[] = []
  const report: ChainResult["seats"] = []
  const push = (e: Parameters<typeof sealEnvelope>[0]) => {
    const env = sealEnvelope({ ...e, hop: envelopes.length, parent_digest: envelopes.length ? envelopes[envelopes.length - 1].integrity.digest : null })
    envelopes.push(env)
    return env
  }
  push({ trace_id: traceId, source: "operator", destination: seats[0]?.id ?? "planner", classification, task: "objective", payload: { kind: "text", body: input.objective.slice(0, 8000) } })

  const transcript: Array<{ seat: string; text: string }> = []
  let ok = true
  for (let i = 0; i < seats.length; i++) {
    const s = seats[i]
    // Local Ollama runs a 4096-token context by default: prior seats share a fixed character budget
    // (head of each seat kept, cut marked). Full seat text stays in the sealed envelopes.
    const budget = Math.min(Math.max(input.contextChars ?? 9000, 1000), 60000)
    const share = transcript.length ? Math.floor(budget / transcript.length) : budget
    const context = transcript
      .map((t) => `### ${t.seat}\n${t.text.length > share ? `${t.text.slice(0, share)}\n…[cut ${t.text.length - share} chars for context budget]` : t.text}`)
      .join("\n\n")
    const prompt = `OPERATOR OBJECTIVE:\n${input.objective}\n\n${context ? `PRIOR SEATS:\n${context}\n\n` : ""}YOUR TASK (${s.task}):`
    const req: HeimdallRequest & { prompt: string; system: string; maxTokens?: number; remember?: boolean; timeoutMs?: number } = {
      role: s.role,
      privacy: input.privacy === "remote-ok" && !locked ? "remote-ok" : "local-only",
      contextTags: input.contextTags,
      prompt: prompt.slice(0, 20000),
      system: s.system,
      maxTokens: input.maxTokens ?? 700,
      // seats carry earlier seats' output, so a 30B local seat can exceed the 120 s single-call default
      timeoutMs: Math.min(Math.max(input.seatTimeoutMs ?? 300_000, 10_000), 900_000),
      remember: false,
    }
    const t0 = Date.now()
    const r = await heimdallCall(req, deps)
    report.push({ seat: s.id, ok: r.ok, provider: r.via?.provider ?? null, model: r.via?.model ?? null, ms: Date.now() - t0, ...(r.ok ? {} : { error: [r.error, ...r.attempts.map((a) => `${a.provider}: ${a.error ?? "failed"}`)].filter(Boolean).join("; ").slice(0, 400) }) })
    push({
      trace_id: traceId,
      source: s.id,
      destination: seats[i + 1]?.id ?? "archive",
      classification,
      task: s.task,
      payload: { kind: "text", body: r.ok ? r.text.slice(0, 12000) : `SEAT FAILED: ${r.error ?? "unknown"}` },
      meta: { provider: r.via?.provider ?? null, model: r.via?.model ?? null, lane: r.via?.lane ?? null, ok: r.ok },
    })
    if (!r.ok) {
      ok = false
      break
    }
    transcript.push({ seat: s.id, text: r.text })
  }
  const final = ok ? transcript[transcript.length - 1]?.text ?? "" : ""
  const verified = verifyChain(envelopes)
  let archivedTo: string | null = null
  if (input.archive !== false) {
    const dir = path.join(echonexusDataDir(), "chains")
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    archivedTo = path.join(dir, `${traceId}.json`)
    fs.writeFileSync(archivedTo, JSON.stringify({ traceId, classification, createdAt: new Date().toISOString(), seats: report, verified, envelopes }, null, 2), { mode: 0o600 })
  }
  if (input.postToBus !== false && classification !== "private") {
    try {
      const { postTeamMessage } = await import("@/lib/signalframe/team-bus")
      postTeamMessage({ channel: "system", from: "echonexus-chain", body: `chain ${traceId}: ${report.map((s) => `${s.seat}=${s.ok ? "ok" : "fail"}`).join(" ")} · ${verified.reason}` })
    } catch {
      /* bus optional */
    }
  }
  return { ok, traceId, envelopes, seats: report, final, verified, archivedTo: archivedTo ? path.relative(process.cwd(), archivedTo) : null }
}

export function listChains(limit = 20): Array<{ traceId: string; createdAt: string; seats: unknown; verified: unknown }> {
  const dir = path.join(echonexusDataDir(), "chains")
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => {
        try {
          const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))
          return { traceId: j.traceId, createdAt: j.createdAt, seats: j.seats, verified: j.verified }
        } catch {
          return null
        }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, limit)
  } catch {
    return []
  }
}
