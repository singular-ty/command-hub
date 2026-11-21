/**
 * S3v3n Panel of Experts — fan-out over real seats, with seat-to-seat handoff.
 *
 * The panel hands the prompt to each seat as a `task` on the seat bus; each
 * seat takes its task from the mailbox, runs, and replies `result` or
 * `unavailable`. An optional handoff passes one seat's output to another seat
 * (e.g. twin-rag retrieval → ollama synthesis). Retrieval context is tagged
 * PRIVATE, so a remote seat refuses it before any network call.
 *
 * Scores: `agreement` is the mean lexical cosine (local-hashed-ngram-v1) of a
 * generative answer to the other generative answers. It is null when fewer than
 * two generative seats answered. It measures overlap, not correctness.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { cosine, localEmbed } from "@/lib/brain-hemisphere/embedder"
import { publishSeatMessage, takeHandoff, type SeatMessage } from "./seat-bus"
import {
  PANEL_SEATS,
  REMOTE_SEATS,
  RETRIEVAL_SEATS,
  runSeat,
  type PanelSeatId,
  type SeatOutcome,
  type SeatRunContext,
} from "./seats"

export interface PanelSeatResult extends SeatOutcome {
  agreement: number | null
  taskId: string
  handoffFrom?: PanelSeatId
}

export interface PanelRun {
  runId: string
  prompt_chars: number
  seats: PanelSeatResult[]
  answered: number
  aggregate: { seat: PanelSeatId; model: string; text: string; basis: string } | null
  handoff: { from: PanelSeatId; to: PanelSeatId; taskId: string; status: string; detail: string } | null
  messages: SeatMessage[]
}

export interface PanelOptions {
  seats?: PanelSeatId[]
  includeOwnedCloud?: boolean
  preferSeat?: string
  handoff?: { from: PanelSeatId; to: PanelSeatId }
  ctx?: Omit<SeatRunContext, "includeOwnedCloud">
  env?: Record<string, string | undefined>
}

const PRIORITY: PanelSeatId[] = ["ollama", "axios", "groq", "xai", "openai", "venice", "twin-rag", "ghostlight-vault"]

async function dispatch(
  seat: PanelSeatId,
  from: string,
  prompt: string,
  ctx: SeatRunContext,
  messages: SeatMessage[],
  env: Record<string, string | undefined> | undefined,
  taskIdIn?: string,
): Promise<{ outcome: SeatOutcome; taskId: string }> {
  const task = publishSeatMessage({ taskId: taskIdIn, from, to: seat, kind: "task", body: prompt }, env)
  messages.push(task)
  const body = takeHandoff(task.taskId, seat)
  const outcome: SeatOutcome =
    body === null
      ? { seat, status: "error", kind: RETRIEVAL_SEATS.includes(seat) ? "retrieval" : "generative", locality: REMOTE_SEATS.includes(seat) ? "remote" : "local", model: null, text: null, needs: null, detail: "task body missing from mailbox", latencyMs: 0 }
      : await runSeat(seat, body, ctx)
  messages.push(
    publishSeatMessage(
      {
        taskId: task.taskId,
        from: seat,
        to: from,
        kind: outcome.status === "answered" ? "result" : "unavailable",
        body: outcome.text ?? "",
        summary: outcome.status === "answered" ? `${seat} answered (${outcome.model})` : `${seat} ${outcome.status}${outcome.needs ? ` — needs ${outcome.needs}` : `: ${outcome.detail}`}`,
      },
      env,
    ),
  )
  return { outcome, taskId: task.taskId }
}

function agreementScores(results: PanelSeatResult[]): void {
  const gen = results.filter((r) => r.status === "answered" && r.kind === "generative" && r.text)
  if (gen.length < 2) return
  const vecs = gen.map((r) => localEmbed(r.text!))
  gen.forEach((r, i) => {
    let sum = 0
    for (let j = 0; j < gen.length; j++) if (j !== i) sum += cosine(vecs[i], vecs[j])
    r.agreement = Number((sum / (gen.length - 1)).toFixed(3))
  })
}

export async function runPanel(prompt: string, opts: PanelOptions = {}): Promise<PanelRun> {
  const q = (prompt || "").trim()
  const runId = randomUUID()
  const messages: SeatMessage[] = []
  const seats = (opts.seats?.length ? opts.seats : PANEL_SEATS).filter((s) => PANEL_SEATS.includes(s))
  const ctx: SeatRunContext = { ...(opts.ctx || {}), includeOwnedCloud: opts.includeOwnedCloud === true }
  if (!q) return { runId, prompt_chars: 0, seats: [], answered: 0, aggregate: null, handoff: null, messages }

  const handoff = opts.handoff && opts.handoff.from !== opts.handoff.to ? opts.handoff : undefined
  const fanOut = handoff ? seats.filter((s) => s !== handoff.to) : seats
  const firstWave = await Promise.all(fanOut.map((s) => dispatch(s, "panel", q, ctx, messages, opts.env)))
  const results: PanelSeatResult[] = firstWave.map(({ outcome, taskId }) => ({ ...outcome, agreement: null, taskId }))

  let handoffInfo: PanelRun["handoff"] = null
  if (handoff) {
    const src = results.find((r) => r.seat === handoff.from)
    if (!src || src.status !== "answered" || !src.text) {
      handoffInfo = { from: handoff.from, to: handoff.to, taskId: "", status: "skipped", detail: `${handoff.from} did not answer (${src?.status ?? "not run"})` }
    } else {
      const privateCtx = RETRIEVAL_SEATS.includes(handoff.from)
      const handed = `${q}\n\n--- context handed over by seat ${handoff.from} ---\n${src.text}`
      const { outcome, taskId } = await dispatch(
        handoff.to,
        handoff.from,
        handed,
        { ...ctx, contextTags: privateCtx ? [...(ctx.contextTags || []), "private"] : ctx.contextTags },
        messages,
        opts.env,
      )
      results.push({ ...outcome, agreement: null, taskId, handoffFrom: handoff.from })
      handoffInfo = { from: handoff.from, to: handoff.to, taskId, status: outcome.status, detail: outcome.needs ? `needs ${outcome.needs}` : outcome.detail }
    }
  }

  agreementScores(results)
  const answered = results.filter((r) => r.status === "answered")
  let aggregate: PanelRun["aggregate"] = null
  const preferred = opts.preferSeat ? answered.find((r) => r.seat === opts.preferSeat) : undefined
  const handedResult = answered.find((r) => r.handoffFrom)
  const pick =
    preferred ??
    handedResult ??
    [...answered].sort((a, b) => {
      const ag = (b.agreement ?? -1) - (a.agreement ?? -1)
      return ag !== 0 ? ag : PRIORITY.indexOf(a.seat) - PRIORITY.indexOf(b.seat)
    })[0]
  if (pick?.text) {
    aggregate = {
      seat: pick.seat,
      model: pick.model || pick.seat,
      text: pick.text,
      basis: preferred
        ? "preferSeat"
        : handedResult === pick
          ? `handoff result (${pick.handoffFrom} → ${pick.seat})`
          : pick.agreement != null
            ? "highest lexical agreement with other answers"
            : "first answering seat by local-first priority",
    }
  }
  return { runId, prompt_chars: q.length, seats: results, answered: answered.length, aggregate, handoff: handoffInfo, messages }
}
