export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 600

import { NextResponse } from "next/server"
import { isHubAuthorized, requireHubAuth } from "@/lib/security/api-auth"
import { loopbackTrusted } from "@/lib/companion-ai/auth"
import { resolveCompanionConfig } from "@/lib/companion-ai/config"
import { companionTurn, symtrainGate } from "@/lib/companion-ai/engine"
import { getCompanionMemory } from "@/lib/companion-ai/memory"
import { CAPABILITIES, isCapability, readGrants, revokeAll, setGrant, type GrantMode } from "@/lib/companion-ai/permissions"
import { decide, readActions } from "@/lib/companion-ai/actions"
import { knowledgeStatus } from "@/lib/companion-ai/knowledge"
import { addinsSummary, setAddin, type AddinAction } from "@/lib/companion-ai/addins"
import { sandboxHealth } from "@/lib/companion-ai/sandbox"
import { ollamaTags, pickModel } from "@/lib/companion-ai/router"
import { latestRun, operatorQuestions, runCurriculum, LESSONS } from "@/lib/companion-ai/curriculum"
import { addAccount, listAccounts, removeAccount } from "@/lib/companion-ai/pod-pool"

/**
 * Companion AI (AI twin) API.
 * GET                         status: pre-filled config, models, grants, pending actions, growth, knowledge, add-ins
 * POST {action:"message", text, devMode?, voice?, channel?}           chat (hub token OR loopback-trust)
 * POST {action:"grant", cap, mode:"off"|"ask"|"auto", ttlMs?}         operator (hub token)
 * POST {action:"revoke_all"} | {action:"decide", id, approve}         operator
 * POST {action:"addin", id, op:"install"|"uninstall"|"enable"|"disable"}  operator
 * POST {action:"curriculum_run", ids?, retry?}                         operator
 * POST {action:"pod_account_add", provider, key, label?} | {action:"pod_account_remove", id}  operator (keys never returned)
 * POST {action:"forget"}                                               operator — wipes encrypted memory
 */
/** Chat-level guard: hub token, or loopback-trust (see lib/companion-ai/auth.ts); otherwise requireHubAuth's refusal. */
function chatGuard(req: Request, surface: string): { ok: true; via: "token" | "loopback" } | { ok: false; res: NextResponse } {
  if (isHubAuthorized(req)) return { ok: true, via: "token" }
  if (loopbackTrusted(req)) return { ok: true, via: "loopback" }
  const denied = requireHubAuth(req, { surface, requireInSecureMode: true })
  return denied ? { ok: false, res: denied } : { ok: true, via: "token" }
}

function json(d: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ...d, hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false }, { status, headers: { "Cache-Control": "no-store" } })
}

export async function GET(req: Request) {
  const a = chatGuard(req, "companion:ai:GET")
  if (!a.ok) return a.res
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
  })
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === "string" ? body.action : "message"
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
