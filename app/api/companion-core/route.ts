export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { activeTasks, cancelTask, companionCore, designatedWorkspaces, identityStatus, invokeTool, modelTransportId, reportUiContext, resumeTask, runTurn, type AgentEvent } from "@/lib/companion-core"
import { MEMORY_KINDS, memoryStore } from "@/lib/companion-core/store/memory"
import { approverId } from "@/lib/companion-core/policy/engine"
import { resolveCoreModels } from "@/lib/companion-core/model/ollama"

/**
 * ECHONEXUS COMPANION CORE API (hub token required, also under open-lab: the runtime can execute in dev workspaces).
 *   GET                         → runtime status: tools (with risk), models, designated workspaces, tasks, approver
 *   POST {action:"turn", objective, conversationId?, workspace?, model?, maxSteps?, stream?}  (stream → NDJSON events)
 *   POST {action:"resume", taskId, workspace?} · {action:"cancel", taskId} · {action:"task", taskId}
 *   POST {action:"conversations"} · {action:"messages", conversationId}
 *   POST {action:"tool", name, args, workspace?}   operator-invoked tool through the SAME policy path
 *   POST {action:"context", session, report}       hub tab reports the current UI context
 *   GET ?view=identity                          → identity fields + doc provenance (2 layers) + generated CAPABILITIES.md
 *   POST {action:"memory.list", kind?, includeForgotten?} · {action:"memory.forget", id} · {action:"memory.correct", id, text}
 *   POST {action:"memory.add", text, kind}      operator-written memory (writer=operator) — the memory inspector
 * Identity files are NOT writable through this API: the operator edits $COMPANION_STATE_DIR/identity/ directly;
 * the companion has no path to them (privileged in the policy engine → human approval).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
const SURFACE = { surface: "companion-core", requireInSecureMode: true }

export async function GET(req: Request) {
  const denied = requireHubAuth(req, SURFACE)
  if (denied) return denied
  if (new URL(req.url).searchParams.get("view") === "identity") return NextResponse.json({ ok: true, identity: identityStatus() })
  const core = companionCore()
  const models = await core.model.listModels()
  return NextResponse.json({
    ok: true,
    runtime: "echonexus-companion-core",
    model: { adapter: core.model.id, transport: modelTransportId(), defaults: resolveCoreModels(), installed: models },
    tools: core.registry.describe().map((t) => ({ name: t.name, risk: t.risk, description: t.description })),
    workspaces: designatedWorkspaces(),
    approver: approverId(),
    activeTasks: activeTasks(),
    recentTasks: core.store.listTasks(undefined, 20),
    recoveredOnBoot: core.store.recovered,
  })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, SURFACE)
  if (denied) return denied
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 })
  }
  const core = companionCore()
  const action = String(body.action ?? "")
  const workspace = typeof body.workspace === "string" && body.workspace.trim() ? body.workspace.trim() : null

  if (action === "turn" || action === "resume") {
    const base = {
      conversationId: typeof body.conversationId === "string" ? body.conversationId : undefined,
      workspace,
      model: typeof body.model === "string" ? body.model : undefined,
      maxSteps: Number(body.maxSteps) || undefined,
      mode: typeof body.mode === "string" || Array.isArray(body.mode) ? (body.mode as string | string[]) : undefined, // focus only; confers no permissions
      actor: "operator",
      signal: req.signal,
    }
    const start = (onEvent?: (e: AgentEvent) => void) =>
      action === "turn" ? runTurn(core, { ...base, objective: String(body.objective ?? "").slice(0, 20_000), onEvent }) : resumeTask(core, String(body.taskId ?? ""), { ...base, onEvent })
    if (action === "turn" && !String(body.objective ?? "").trim()) return NextResponse.json({ ok: false, error: "objective required" }, { status: 400 })
    if (!body.stream) {
      try {
        return NextResponse.json({ ok: true, ...(await start()) })
      } catch (e) {
        return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 400 })
      }
    }
    const enc = new TextEncoder()
    const stream = new ReadableStream({
      async start(controller) {
        const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"))
        try {
          const out = await start((e) => send(e))
          send({ type: "outcome", ...out })
        } catch (e) {
          send({ type: "error", error: (e as Error).message })
        }
        controller.close()
      },
    })
    return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } })
  }
  if (action === "cancel") return NextResponse.json({ ok: cancelTask(String(body.taskId ?? "")) })
  if (action === "task") {
    const t = core.store.task(String(body.taskId ?? ""))
    return t ? NextResponse.json({ ok: true, task: t }) : NextResponse.json({ ok: false, error: "not_found" }, { status: 404 })
  }
  if (action === "memory.list") {
    const kind = typeof body.kind === "string" ? body.kind : null
    const rows = memoryStore().list(200, Boolean(body.includeForgotten)).filter((m) => !kind || m.kind === kind)
    return NextResponse.json({ ok: true, kinds: MEMORY_KINDS, memories: rows })
  }
  if (action === "memory.forget") return NextResponse.json({ ok: memoryStore().forget(String(body.id ?? "")) })
  if (action === "memory.correct") {
    const m = memoryStore().correct(String(body.id ?? ""), String(body.text ?? ""))
    return m ? NextResponse.json({ ok: true, memory: m }) : NextResponse.json({ ok: false, error: "not_found" }, { status: 404 })
  }
  if (action === "memory.add") {
    if (!String(body.text ?? "").trim()) return NextResponse.json({ ok: false, error: "text required" }, { status: 400 })
    return NextResponse.json({ ok: true, memory: memoryStore().remember({ text: String(body.text), kind: typeof body.kind === "string" ? body.kind : "preference", source: "operator via memory inspector", writer: "operator" }) })
  }
  if (action === "conversations") return NextResponse.json({ ok: true, conversations: core.store.listConversations() })
  if (action === "messages") return NextResponse.json({ ok: true, messages: core.store.messages(String(body.conversationId ?? "")) })
  if (action === "context") {
    const r = body.report as { route?: string } | undefined
    if (!r || typeof r.route !== "string") return NextResponse.json({ ok: false, error: "report.route required" }, { status: 400 })
    return NextResponse.json({ ok: true, stored: reportUiContext(String(body.session ?? "default"), r as { route: string }) })
  }
  if (action === "tool") {
    const cid = core.store.createConversation(`operator tool: ${String(body.name)}`)
    const tid = core.store.createTask(cid, `operator invoked ${String(body.name)}`, "none")
    core.store.setStatus(tid, "running")
    const { result, risk, decision } = await invokeTool(core, { id: "op", name: String(body.name ?? ""), arguments: (body.args as Record<string, unknown>) ?? {} }, { conversationId: cid, taskId: tid, workspace, actor: "operator", signal: req.signal })
    core.store.setStatus(tid, result.ok ? "completed" : decision === "needs_approval" ? "awaiting_approval" : "failed", { error: result.ok ? undefined : result.error })
    return NextResponse.json({ ok: result.ok, taskId: tid, risk, decision, result })
  }
  return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 })
}
