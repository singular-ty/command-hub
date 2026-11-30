export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 600

import { NextResponse } from "next/server"
import { isHubAuthorized, requireHubAuth } from "@/lib/security/api-auth"
import { loopbackTrusted } from "@/lib/companion-ai/auth"
import { resolveCompanionConfig } from "@/lib/companion-ai/config"
import { companionTurn, symtrainGate } from "@/lib/companion-ai/engine"
import { getCompanionMemory, MemoryIntegrityError } from "@/lib/companion-ai/memory"
import { CAPABILITIES, isCapability, readGrants, revokeAll, setGrant, type GrantMode } from "@/lib/companion-ai/permissions"
import { decide, readActions } from "@/lib/companion-ai/actions"
import { knowledgeStatus } from "@/lib/companion-ai/knowledge"
import { addinsSummary, setAddin, type AddinAction } from "@/lib/companion-ai/addins"
import { sandboxHealth } from "@/lib/companion-ai/sandbox"
import { ollamaTags, pickModel } from "@/lib/companion-ai/router"
import { latestRun, operatorQuestions, runCurriculum, LESSONS } from "@/lib/companion-ai/curriculum"
import { addAccount, listAccounts, removeAccount } from "@/lib/companion-ai/pod-pool"
import { appendMessage, createThread, deleteThread, getThread, historyFor, listThreads, renameThread, truncateToLastUser } from "@/lib/companion-ai/threads"
import { cloudProviders, ollamaHealth, validatePick } from "@/lib/companion-ai/providers"
import { catalogView, hermesUrl, probeHermes, probeInstalled } from "@/lib/companion-ai/model-catalog"
import { bridgeStatus } from "@/lib/companion-ai/bridges"
import { TOOLS } from "@/lib/companion-ai/actions"
import { ladderStatus } from "@/lib/overflow-ladder/ladder"

/**
 * Companion AI (AI twin) API.
 * GET                         status: pre-filled config, models, grants, pending actions, growth, knowledge, add-ins
 * GET ?models=1               model registry: catalog (Nova picks + GPT roster) merged with EchoNexus MODEL_REGISTRY,
 *                              installed vs not pulled (EchoNexus /api/models if present, else Ollama /api/tags), pull cmds
 * GET ?bridges=1              every EchoNexus MCP bridge with the companion tools that reach it (RUNNABLE/PARTIAL/PLANNED)
 * GET ?health=1               real health check: Ollama /api/tags round trip + installed models, GB-80 ladder rungs
 * POST {action:"message", text, devMode?, voice?, channel?}           chat (hub token OR loopback-trust)
 *      + {stream:true, threadId?, model?, provider?, memory?, regenerate?}  → NDJSON stream of TurnEvents, then
 *        {type:"done", result} (the final, gateway-checked reply) — Stop = abort the request
 * POST {action:"threads"} | {action:"thread_get"|"thread_delete", id} | {action:"thread_new", title?}
 *      | {action:"thread_rename", id, title}                           chat-level (the operator's own history)
 * POST {action:"grant", cap, mode:"off"|"ask"|"auto", ttlMs?}         operator (hub token)
 * POST {action:"revoke_all"} | {action:"decide", id, approve}         operator
 * POST {action:"addin", id, op:"install"|"uninstall"|"enable"|"disable"}  operator
 * POST {action:"curriculum_run", ids?, retry?}                         operator
 * POST {action:"pod_account_add", provider, key, label?} | {action:"pod_account_remove", id}  operator (keys never returned)
 * POST {action:"forget"}                                               operator — wipes encrypted memory
 */
/** Chat-level guard: hub token, or loopback-trust (see lib/companion-ai/auth.ts); otherwise requireHubAuth's refusal. */
function chatGuard(req: Request, surface: string): { ok: true; via: "token" | "loopback" } | { ok: false; res: NextResponse } {
  const via: "token" | "loopback" | null = isHubAuthorized(req) ? "token" : loopbackTrusted(req) ? "loopback" : null
  if (!via) {
    const denied = requireHubAuth(req, { surface, requireInSecureMode: true })
    if (denied) return { ok: false, res: denied }
  }
  // authorised callers only: fail closed if the encrypted memory cannot be read (423, reason, no secrets)
  const locked = memoryLocked()
  if (locked) return { ok: false, res: locked }
  return { ok: true, via: via ?? "token" }
}

function json(d: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ...d, hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false }, { status, headers: { "Cache-Control": "no-store" } })
}

/** Fail-closed memory check: an unreadable encrypted store → 423 with the reason (no secret values). */
function memoryLocked(): NextResponse | null {
  try {
    getCompanionMemory()
    return null
  } catch (e) {
    if (e instanceof MemoryIntegrityError) return json({ ok: false, error: "memory_integrity", code: e.code, store: e.store, detail: `Companion memory is locked: ${e.code} on ${e.store}. Nothing was overwritten; an unreadable copy was quarantined. Check COMPANION_MEMORY_KEY / memory.key, then restart.` }, 423)
    throw e
  }
}

export async function GET(req: Request) {
  const a = chatGuard(req, "companion:ai:GET")
  if (!a.ok) return a.res
  const sp = new URL(req.url).searchParams
  if (sp.get("models")) {
    const cfg = resolveCompanionConfig()
    const tok = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || undefined
    const [probe, hermes] = await Promise.all([probeInstalled({ token: tok }), probeHermes(hermesUrl(process.env, cfg.ollamaUrl))])
    const rows = await catalogView(cfg.ollamaUrl, probe)
    return json({ ok: true, probe: { source: probe.source, up: probe.up, installed: probe.models.length, error: probe.error }, numCtx: cfg.numCtx, think: cfg.think, rows, hermes })
  }
  if (sp.get("bridges")) return json(bridgeStatus(Object.keys(TOOLS)))
  if (sp.get("health")) {
    const cfgH = resolveCompanionConfig()
    const [ollama, ladder, hermes] = await Promise.all([ollamaHealth({ fresh: true }), ladderStatus({ timeoutMs: 2500 }).catch(() => null), probeHermes(hermesUrl(process.env, cfgH.ollamaUrl))])
    return json({ ok: true, ollama, hermes, ladder: ladder ? { firstUp: ladder.firstUp, rungs: ladder.rungs.map((r) => ({ id: r.id, label: r.label, state: r.state, tier: r.tier, models: r.models.length })) } : null, cloud: cloudProviders() })
  }
  const cfg = resolveCompanionConfig()
  const mem = getCompanionMemory()
  const [tags, chat, dev, sandbox] = await Promise.all([ollamaTags(), pickModel("chat"), pickModel("dev"), sandboxHealth()])
  return json({
    ok: true,
    auth: a.via,
    config: { ...cfg, ollamaUp: tags.length > 0, installedModels: tags },
    models: { chat, dev },
    grants: readGrants(),
    capabilities: CAPABILITIES,
    pending: readActions().filter((x) => x.status === "pending"),
    recentActions: readActions().slice(-20).reverse(),
    growth: mem.growth(),
    history: mem.recent(30).map((t) => ({ at: t.at, role: t.role, channel: t.channel, text: t.text })),
    knowledge: knowledgeStatus(),
    sandbox,
    symtrain: symtrainGate(),
    addins: addinsSummary(),
    curriculum: { lessons: LESSONS.length, latest: latestRun(), questions: operatorQuestions().slice(-10) },
    podAccounts: listAccounts(),
    threads: listThreads(),
    cloud: cloudProviders(),
  })
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === "string" ? body.action : "message"
  if (action.startsWith("thread")) {
    const a = chatGuard(req, `companion:ai:${action}`)
    if (!a.ok) return a.res
    const id = String(body.id ?? "")
    if (action === "threads") return json({ ok: true, threads: listThreads() })
    if (action === "thread_new") return json({ ok: true, thread: createThread(typeof body.title === "string" ? body.title : undefined) })
    if (action === "thread_get") {
      const t = getThread(id)
      return t ? json({ ok: true, thread: t }) : json({ ok: false, error: "thread not found" }, 404)
    }
    if (action === "thread_rename") {
      const t = renameThread(id, String(body.title ?? ""))
      return t ? json({ ok: true, thread: { id: t.id, title: t.title } }) : json({ ok: false, error: "thread not found or empty title" }, 400)
    }
    if (action === "thread_delete") return deleteThread(id) ? json({ ok: true, deleted: id }) : json({ ok: false, error: "thread not found" }, 404)
    return json({ ok: false, error: `unknown action ${action}` }, 400)
  }
  if (action === "message" && body.stream === true) {
    const a = chatGuard(req, "companion:ai:message")
    if (!a.ok) return a.res
    return streamMessage(req, body)
  }
  if (action === "message") {
    const a = chatGuard(req, "companion:ai:message")
    if (!a.ok) return a.res
    const text = typeof body.text === "string" ? body.text.trim() : ""
    if (!text) return json({ ok: false, error: "text required" }, 400)
    if (text.length > 8000) return json({ ok: false, error: "text too long (max 8000)" }, 413)
    const ch = body.channel === "voice" || body.channel === "dev" ? body.channel : "chat"
    const v = body.voice && typeof body.voice === "object" ? (body.voice as { rms?: number; pitchHz?: number }) : null
    const r = await companionTurn({ text, channel: ch, devMode: body.devMode === true, voice: v ? { rms: Number(v.rms) || undefined, pitchHz: Number(v.pitchHz) || undefined } : null })
    return json({ ...r })
  }
  // operator actions: hub token only (fails closed), never loopback-trust
  const denied = requireHubAuth(req, { surface: `companion:ai:${action}`, requireInSecureMode: true })
  if (denied) return denied
  if (action === "grant") {
    if (!isCapability(body.cap)) return json({ ok: false, error: "unknown capability" }, 400)
    const r = setGrant(body.cap, String(body.mode) as GrantMode, { ttlMs: Number(body.ttlMs) || undefined, actor: "operator" })
    return json(r, r.ok ? 200 : 400)
  }
  if (action === "revoke_all") return json({ ok: true, grants: revokeAll() })
  if (action === "decide") {
    const r = await decide(String(body.id ?? ""), body.approve === true)
    if (!r) return json({ ok: false, error: "no pending action with that id" }, 404)
    // let the companion read the result and continue (follow-up turn)
    let followUp: unknown = null
    if (r.status === "done" || r.status === "failed") {
      followUp = await companionTurn({ text: `[operator ${body.approve === true ? "approved" : "denied"} ${r.tool} (${r.id}); result status ${r.status}] Read the result and continue: ${JSON.stringify(r.result ?? null).slice(0, 4000)}`, channel: "action", maxSteps: 3 })
    }
    return json({ ok: true, action: r, followUp })
  }
  if (action === "addin") {
    const op = String(body.op) as AddinAction
    if (!["install", "uninstall", "enable", "disable"].includes(op)) return json({ ok: false, error: "op must be install|uninstall|enable|disable" }, 400)
    return json(await setAddin(String(body.id ?? ""), op))
  }
  if (action === "curriculum_run") {
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : undefined
    return json({ ok: true, run: await runCurriculum({ ids, retry: body.retry !== false }) })
  }
  if (action === "pod_account_add") return json(addAccount(String(body.provider) as "runpod", String(body.key ?? ""), typeof body.label === "string" ? body.label : undefined))
  if (action === "pod_account_remove") return json(removeAccount(String(body.id ?? "")))
  if (action === "forget") {
    getCompanionMemory().forget()
    return json({ ok: true, forgotten: true })
  }
  return json({ ok: false, error: `unknown action ${action}` }, 400)
}

/** Streaming chat turn: NDJSON lines of TurnEvents, then {type:"done", result, threadId, messageId}. */
async function streamMessage(req: Request, body: Record<string, unknown>) {
  const regenerate = body.regenerate === true
  let threadId = typeof body.threadId === "string" && body.threadId ? body.threadId : null
  if (threadId && !getThread(threadId)) return json({ ok: false, error: "thread not found" }, 404)
  let text = typeof body.text === "string" ? body.text.trim() : ""
  if (regenerate) {
    if (!threadId) return json({ ok: false, error: "regenerate needs threadId" }, 400)
    const last = truncateToLastUser(threadId)
    if (!last) return json({ ok: false, error: "nothing to regenerate" }, 400)
    text = last.text
  }
  if (!text) return json({ ok: false, error: "text required" }, 400)
  if (text.length > 8000) return json({ ok: false, error: "text too long (max 8000)" }, 413)
  const provider = typeof body.provider === "string" && body.provider ? body.provider : "ollama"
  const model = typeof body.model === "string" && body.model ? body.model : undefined
  const health = await ollamaHealth()
  let bad: string | null = null
  if (provider === "hermes") {
    const hp = await probeHermes(hermesUrl(process.env, resolveCompanionConfig().ollamaUrl))
    bad = hp.reachable ? null : `Hermes Agent not reachable at ${hp.url} (${hp.error})`
  } else bad = validatePick(provider, model, health.models.map((m) => m.name))
  if (bad) return json({ ok: false, error: bad }, 400)
  if (!threadId) threadId = createThread().id
  if (!regenerate) appendMessage(threadId, { role: "user", text })
  // prior turns only — the current user text is the prompt itself
  const history = historyFor(threadId).slice(0, -1)
  const v = body.voice && typeof body.voice === "object" ? (body.voice as { rms?: number; pitchHz?: number }) : null
  const tid = threadId
  const enc = new TextEncoder()
  const ac = new AbortController()
  req.signal?.addEventListener("abort", () => ac.abort())
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false
      let partial = ""
      const send = (o: unknown) => {
        if (closed) return
        try {
          controller.enqueue(enc.encode(JSON.stringify(o) + "\n"))
        } catch {
          closed = true
        }
      }
      send({ type: "thread", threadId: tid, regenerate })
      try {
        const r = await companionTurn({
          text,
          channel: body.channel === "voice" ? "voice" : "chat",
          devMode: body.devMode === true,
          voice: v ? { rms: Number(v.rms) || undefined, pitchHz: Number(v.pitchHz) || undefined } : null,
          memory: body.memory !== false,
          provider,
          model,
          history,
          signal: ac.signal,
          onEvent: (e) => {
            if (e.type === "attempt") partial = ""
            if (e.type === "token") partial += e.text
            send(e)
          },
        })
        const stopped = ac.signal.aborted
        const reply = r.ok ? r.reply : partial
        const meta = { model: r.model, lane: r.lane, provider, memory: r.memory.used, knowledge: r.knowledge.map((k) => k.source), recall: r.recall.length, tone: r.tone.label, glyphs: r.glyphsOut.map((g) => g.logoform).slice(0, 8), latencyMs: r.latencyMs, tokPerSec: r.stream?.tokPerSec ?? null, actions: r.actions.map((x) => ({ id: x.id, tool: x.tool, status: x.status, reason: x.reason })), stopped, error: r.error }
        const msg = reply || !r.ok ? appendMessage(tid, { role: "assistant", text: reply || `Model error: ${r.error ?? "unknown"}`, ok: r.ok || (stopped && Boolean(reply)), meta }) : null
        send({ type: "done", threadId: tid, messageId: msg?.id ?? null, result: { ...r, reply: reply || r.reply }, stopped })
      } catch (e) {
        send({ type: "error", error: String((e as Error)?.message ?? e).slice(0, 300) })
      } finally {
        closed = true
        try {
          controller.close()
        } catch {
          /* client went away */
        }
      }
    },
    cancel() {
      ac.abort()
    },
  })
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } })
}
