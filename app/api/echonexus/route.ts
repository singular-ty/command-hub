export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * /api/echonexus — EchoNexus Prime 42 merged into Command Hub (t1350u/t1351u).
 * GET  → 12-layer status (static gap map + live probes), live model roster vs MODEL_REGISTRY.yaml, nodes,
 *        add-ins, bridge policy + audit verification + pending approvals, recent chains, sigil entities.
 * POST { action } — enx.plan | enx.call | enx.chain | enx.search | enx.policy.check | enx.policy.approve |
 *        enx.policy.reject | enx.sigil.register | enx.sigil.get | enx.envelope.verify | enx.addin
 * Hub token required on every call (fail closed). Non-operator subjects (companion, phone, nex, agents) go through
 * the default-deny bridge policy; operator calls are audited too. Prompt bodies are never logged.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { addinForEchoAction, ECHO_ADDINS, echoAddinState, isEchoAddinEnabled, setEchoAddin } from "@/lib/echonexus/addins"
import { appendAudit, argsHash, checkBridge, listApprovals, loadBridgePolicy, readAudit, resolveApproval, verifyAudit } from "@/lib/echonexus/bridge-policy"
import { listChains, runChain } from "@/lib/echonexus/chain"
import { ghostrootSearch, type SourceId } from "@/lib/echonexus/ghostroot"
import { heimdallCall, planRoute, type HeimdallRequest } from "@/lib/echonexus/heimdall"
import { applyLive, LAYERS, MOBILE } from "@/lib/echonexus/layers"
import { liveRoster, loadModelRegistry, loadNodeRegistry, WORKER_ROLES, type WorkerRole } from "@/lib/echonexus/registry"
import { getSigilEntity, listSigilEntities, upsertSigilEntity, verifySigilEntity } from "@/lib/echonexus/sigil-registry"
import { verifyChain, verifyEnvelope } from "@/lib/echonexus/whispermesh-envelope"

const H = { hold: "HOLD_VYRNA_UNSYNC" as const, lattice_sync: false as const }
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : undefined)
const tags = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === "string").map((t) => t.slice(0, 40)).slice(0, 12) : undefined)

function heimdallReq(b: Record<string, unknown>): HeimdallRequest {
  const role = str(b.role, 12)?.toUpperCase()
  return {
    role: WORKER_ROLES.includes(role as WorkerRole) ? (role as WorkerRole) : undefined,
    capability: str(b.capability, 40) as HeimdallRequest["capability"],
    privacy: b.privacy === "remote-ok" ? "remote-ok" : "local-only",
    contextTags: tags(b.contextTags),
    provider: str(b.provider, 80),
    model: str(b.model, 160),
    allowCloud: b.allowCloud === false ? false : undefined,
  }
}

async function probes() {
  const [{ probeOllama }, vault, packs, engines] = await Promise.all([
    import("@/lib/llm"),
    import("@/lib/vault/client").then((m) => m.vaultHealth()).catch(() => null),
    import("@/lib/compute-fabric/trained-packs").then((m) => m.listTrainedPacks()).catch(() => []),
    import("@/lib/glyphsnap/engines").then((m) => m.resolveEngines()).catch(() => null),
  ])
  const ollama = await probeOllama(4000).catch(() => ({ up: false, models: [] as string[] }))
  return {
    ollama,
    vaultUp: Boolean((vault as any)?.ok),
    trainedPacksVerified: (packs as any[]).filter((p) => p.verified).length,
    trainedPacks: (packs as any[]).map((p) => ({ runId: p.runId, verified: p.verified, testAccuracy: p.testAccuracy, chance: p.chanceAccuracy, glyphs: p.glyphs?.length ?? 0, model: p.model })),
    enginesFound: Boolean((engines as any)?.found),
  }
}

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "echonexus:GET", requireInSecureMode: true })
  if (denied) return denied
  const p = await probes()
  let roster: ReturnType<typeof liveRoster> | null = null
  let registryError: string | null = null
  let nodes: ReturnType<typeof loadNodeRegistry> | null = null
  let historical: Array<{ name: string; role: string }> = []
  try {
    const reg = loadModelRegistry()
    roster = liveRoster(reg, p.ollama)
    historical = reg.historical_roster
    nodes = loadNodeRegistry()
  } catch (e: any) {
    registryError = String(e?.message ?? e).slice(0, 200)
  }
  let policy: ReturnType<typeof loadBridgePolicy> | null = null
  let policyError: string | null = null
  try {
    policy = loadBridgePolicy()
  } catch (e: any) {
    policyError = String(e?.message ?? e).slice(0, 200)
  }
  return NextResponse.json({
    ok: true,
    ...H,
    layers: applyLive(LAYERS, { ollamaUp: p.ollama.up, vaultUp: p.vaultUp, trainedPacksVerified: p.trainedPacksVerified, enginesFound: p.enginesFound }),
    mobile: MOBILE,
    probes: { ollamaUp: p.ollama.up, vaultUp: p.vaultUp, trainedPacksVerified: p.trainedPacksVerified, enginesFound: p.enginesFound, trainedPacks: p.trainedPacks },
    roster,
    historicalRoster: historical,
    nodes,
    registryError,
    addins: ECHO_ADDINS.map((a) => ({ ...a, state: echoAddinState()[a.id] })),
    policy,
    policyError,
    audit: { verify: verifyAudit(), recent: readAudit(25) },
    approvals: listApprovals(),
    chains: listChains(10),
    sigils: listSigilEntities().map((e) => ({ ...e, integrityOk: verifySigilEntity(e) })),
  })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "echonexus:POST", requireInSecureMode: true })
  if (denied) return denied
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
  const action = String(b.action ?? "")
  const subject = (str(b.subject, 80) || "operator").trim()
  const owner = addinForEchoAction(action)
  if (owner && !isEchoAddinEnabled(owner.id)) return NextResponse.json({ ok: false, ...H, error: "addin_disabled", addin: owner.id }, { status: 403 })

  /** Non-operator subjects must pass the bridge policy; operator calls are audited. */
  const gate = (bridge: string, act: string, args: unknown, extra: { path?: string } = {}) => {
    if (subject === "operator") {
      appendAudit({ kind: "decision", bridge, action: act, subject, verdict: "permitted", reason: "operator_hub_token", argsHash: argsHash(args) })
      return null
    }
    const d = checkBridge(bridge, act, { subject, args, approvalId: str(b.approvalId, 40), ...extra })
    return d.verdict === "permitted" ? null : NextResponse.json({ ok: false, ...H, bridge: d }, { status: d.verdict === "approval_required" ? 202 : 403 })
  }

  try {
    switch (action) {
      case "enx.plan": {
        const g = gate("model", "plan", { role: b.role, capability: b.capability })
        if (g) return g
        return NextResponse.json({ ok: true, ...H, plan: await planRoute(heimdallReq(b)) })
      }
      case "enx.call": {
        const prompt = str(b.prompt, 20000) ?? ""
        if (!prompt.trim()) return NextResponse.json({ ok: false, ...H, error: "prompt_required" }, { status: 400 })
        const hr = heimdallReq(b)
        const g = gate("model", hr.privacy === "remote-ok" ? "call_remote" : "call_local", { prompt: argsHash(prompt), privacy: hr.privacy })
        if (g) return g
        const r = await heimdallCall({ ...hr, prompt, system: str(b.system, 4000), remember: b.remember !== false, maxTokens: Math.min(Number(b.maxTokens) || 800, 4000), timeoutMs: Math.min(Number(b.timeoutMs) || 180000, 600000) })
        return NextResponse.json({ ...H, ...r }, { status: r.ok ? 200 : 502 })
      }
      case "enx.chain": {
        const objective = str(b.objective, 8000) ?? ""
        if (!objective.trim()) return NextResponse.json({ ok: false, ...H, error: "objective_required" }, { status: 400 })
        const privacy = b.privacy === "remote-ok" ? "remote-ok" : "local-only"
        const g = gate("model", privacy === "remote-ok" ? "call_remote" : "call_local", { chain: argsHash(objective), privacy })
        if (g) return g
        const r = await runChain({ objective, privacy, contextTags: tags(b.contextTags), maxTokens: Math.min(Number(b.maxTokens) || 700, 2000), seatTimeoutMs: Number(b.seatTimeoutMs) || undefined, contextChars: Number(b.contextChars) || undefined })
        return NextResponse.json({ ...H, ...r }, { status: r.ok ? 200 : 502 })
      }
      case "enx.search": {
        const q = str(b.q, 500) ?? ""
        if (!q.trim()) return NextResponse.json({ ok: false, ...H, error: "q_required" }, { status: 400 })
        const g = gate("vault", "search", { q: argsHash(q) })
        if (g) return g
        const sources = Array.isArray(b.sources) ? (b.sources.filter((s) => typeof s === "string") as SourceId[]) : undefined
        return NextResponse.json({ ok: true, ...H, ...(await ghostrootSearch(q, { k: Number(b.k) || 6, sources })) })
      }
      case "enx.policy.check": {
        const bridge = str(b.bridge, 40) ?? ""
        const act = str(b.bridgeAction, 40) ?? ""
        if (!bridge || !act) return NextResponse.json({ ok: false, ...H, error: "bridge_and_bridgeAction_required" }, { status: 400 })
        const d = checkBridge(bridge, act, { subject, args: b.args, path: str(b.path, 400), approvalId: str(b.approvalId, 40) })
        return NextResponse.json({ ok: true, ...H, decision: d })
      }
      case "enx.policy.approve":
      case "enx.policy.reject": {
        // only the operator (hub token, no delegated subject) may resolve approvals
        if (subject !== "operator") return NextResponse.json({ ok: false, ...H, error: "operator_only" }, { status: 403 })
        const id = str(b.id, 40) ?? ""
        const r = resolveApproval(id, action === "enx.policy.approve" ? "approve" : "reject")
        return NextResponse.json({ ...H, ...r }, { status: r.ok ? 200 : 400 })
      }
      case "enx.sigil.register": {
        const ent = (b.entity ?? {}) as Record<string, unknown>
        const g = gate("sigil2vec", "register", ent)
        if (g) return g
        let embeddingRef = ent.embedding_ref
        if (b.embed === true && typeof ent.definition === "string" && ent.definition.trim()) {
          const { addSigils, sigilStatus } = await import("@/lib/sigil2vec/store")
          await addSigils([{ text: `${ent.glyph ?? ""} ${ent.id ?? ""}: ${ent.definition}`.slice(0, 4000), tags: ["sigil-entity", String(ent.id ?? "")] }])
          embeddingRef = `sigil2vec://${sigilStatus().provider}/${String(ent.id ?? "").toUpperCase()}`
        }
        const saved = upsertSigilEntity({ ...ent, embedding_ref: embeddingRef })
        return NextResponse.json({ ok: true, ...H, sigil: saved })
      }
      case "enx.sigil.get": {
        const g = gate("sigil2vec", "lookup", { id: b.id })
        if (g) return g
        const e = getSigilEntity(String(b.id ?? "").toUpperCase())
        return e ? NextResponse.json({ ok: true, ...H, sigil: e, integrityOk: verifySigilEntity(e) }) : NextResponse.json({ ok: false, ...H, error: "not_found" }, { status: 404 })
      }
      case "enx.envelope.verify": {
        if (Array.isArray(b.envelopes)) return NextResponse.json({ ok: true, ...H, chain: verifyChain(b.envelopes as any) })
        return NextResponse.json({ ok: true, ...H, envelope: verifyEnvelope(b.envelope) })
      }
      case "enx.addin": {
        if (subject !== "operator") return NextResponse.json({ ok: false, ...H, error: "operator_only" }, { status: 403 })
        const r = setEchoAddin(String(b.id ?? ""), b.enabled !== false)
        return NextResponse.json({ ...H, ...r, state: echoAddinState() }, { status: r.ok ? 200 : r.error === "required_by_enabled_addins" ? 409 : 400 })
      }
      default:
        return NextResponse.json({ ok: false, ...H, error: "unknown_action" }, { status: 400 })
    }
  } catch (e: any) {
    return NextResponse.json({ ok: false, ...H, error: String(e?.message ?? e).slice(0, 300) }, { status: 400 })
  }
}
