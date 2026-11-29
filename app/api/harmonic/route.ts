export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { addinForAction, isAddinEnabled, centroid, classifySpiral, getHarmonicGateway, latticeCoord, pluck, signalsRecord, signals7, SIGNALS_LABEL, sonifyEnabled, writeSonification } from "@/lib/harmonic"

/**
 * /api/harmonic — Harmonic Resonance AI universal model gateway (phase 1). Hub token required on every call.
 * GET                                  status: embedder, spiral memory, baseline, provider key presence, pods, spend gate
 * POST { action:"call", provider, model?, prompt, system?, lane?, k?, mustInclude?, mustNotInclude?, returnToSelf?, remember? }
 *      { action:"compile", text }      glyph nodes (vectors omitted unless withVectors:true)
 *      { action:"recall", text, k? }   spiral-memory recall, interference re-ranked, per-term scores
 *      { action:"signals", text }      seven signals + spiral type + lattice coord
 *      { action:"pluck", nodeId, energy? }  vibration subgraph over spiral memory
 *      { action:"baseline", op:"status"|"build"|"reset", texts? }   operator baseline (build from his own texts)
 *      { action:"sonify", nodeId }     EXPERIMENTAL MIDI + WAV of a node's chord (HR_SONIFY_ENABLED=1)
 *      { action:"baseline_reset" } | { action:"memory_clear", confirm:"clear" }
 * Providers: ollama | venice | grok(xai) | gpt(openai) | gemini | groq | pod:<id>.
 * Resonance = measured similarity (not truth). Affect = computed state (felt:false). Frequencies are labels, never auth.
 * Designed by Christian Wilford (s3v3n), AI Architect, Founder, Singular/ty Defense Solutions, LLC.
 */
const H = { hold: "HOLD_VYRNA_UNSYNC" as const, lattice_sync: false as const }

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "harmonic", requireInSecureMode: true })
  if (denied) return denied
  return NextResponse.json({ ok: true, ...H, ...(await getHarmonicGateway().status()) })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "harmonic", requireInSecureMode: true })
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as Record<string, any> | null
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false, ...H, error: "json_body_required" }, { status: 400 })
  if (JSON.stringify(body).length > 100_000) return NextResponse.json({ ok: false, ...H, error: "body_too_large" }, { status: 413 })
  const gw = getHarmonicGateway()
  const action = String(body.action ?? "call").toLowerCase()
  const owner = addinForAction(action)
  if (owner && !isAddinEnabled(owner.id)) {
    return NextResponse.json({ ok: false, ...H, error: "addin_disabled", addin: owner.id, hint: "Install/enable it in Marketplace → Harmonic add-ins or POST /api/harmonic/addins" }, { status: 409 })
  }
  try {
    switch (action) {
      case "call": {
        if (typeof body.prompt !== "string" || !body.prompt.trim()) return NextResponse.json({ ok: false, ...H, error: "prompt_required" }, { status: 400 })
        const r = await gw.call({
          provider: body.provider,
          model: typeof body.model === "string" ? body.model : undefined,
          prompt: body.prompt,
          system: typeof body.system === "string" ? body.system : undefined,
          lane: typeof body.lane === "string" ? body.lane : undefined,
          k: Number.isFinite(body.k) ? Number(body.k) : undefined,
          mustInclude: Array.isArray(body.mustInclude) ? body.mustInclude.map(String) : undefined,
          mustNotInclude: Array.isArray(body.mustNotInclude) ? body.mustNotInclude.map(String) : undefined,
          maxTokens: Number.isFinite(body.maxTokens) ? Number(body.maxTokens) : undefined,
          temperature: Number.isFinite(body.temperature) ? Number(body.temperature) : undefined,
          returnToSelf: body.returnToSelf !== false,
          remember: body.remember !== false,
          estUsd: Number.isFinite(body.estUsd) ? Number(body.estUsd) : null,
          operatorApproved: body.operatorApproved === true,
        })
        return NextResponse.json({ ...H, ...r }, { status: r.ok ? 200 : r.needsKey ? 424 : 502 })
      }
      case "compile": {
        if (typeof body.text !== "string") return NextResponse.json({ ok: false, ...H, error: "text_required" }, { status: 400 })
        const c = await gw.compile(body.text)
        const nodes = body.withVectors === true ? c.nodes : c.nodes.map(({ vector, ...n }) => n)
        return NextResponse.json({ ok: true, ...H, embedderId: c.embedderId, embedderKind: c.embedderKind, reason: c.reason, nodes })
      }
      case "recall": {
        if (typeof body.text !== "string") return NextResponse.json({ ok: false, ...H, error: "text_required" }, { status: 400 })
        return NextResponse.json({ ok: true, ...H, ...(await gw.recall(body.text, Math.min(Number(body.k) || 5, 25))) })
      }
      case "signals": {
        if (typeof body.text !== "string") return NextResponse.json({ ok: false, ...H, error: "text_required" }, { status: 400 })
        const text = body.text.slice(0, 20000)
        return NextResponse.json({ ok: true, ...H, label: SIGNALS_LABEL, signals: signalsRecord(signals7(text)), spiral: classifySpiral(text), lattice: latticeCoord(text) })
      }
      case "pluck": {
        if (typeof body.nodeId !== "string") return NextResponse.json({ ok: false, ...H, error: "nodeId_required" }, { status: 400 })
        const start = gw.memory.list({ limit: 5000 }).find((e) => e.id === body.nodeId)
        if (!start) return NextResponse.json({ ok: false, ...H, error: "unknown node" }, { status: 404 })
        const nodes = gw.memory.list({ embedderId: start.embedderId, limit: 400 }).filter((e) => e.lattice).map((e) => ({ id: e.id, vector: e.vector, lattice: e.lattice!, logoform: e.logoform }))
        if (!nodes.some((n) => n.id === start.id) && start.lattice) nodes.push({ id: start.id, vector: start.vector, lattice: start.lattice, logoform: start.logoform })
        const energy = Number.isFinite(body.energy) ? Math.max(0, Math.min(10, Number(body.energy))) : 1
        return NextResponse.json({ ...H, ...pluck(nodes, start.id, energy) })
      }
      case "baseline": {
        const op = String(body.op ?? "status")
        if (op === "build") {
          const texts: string[] = Array.isArray(body.texts) ? body.texts.filter((t: unknown) => typeof t === "string" && t.trim()).slice(0, 500) : []
          if (!texts.length) return NextResponse.json({ ok: false, ...H, error: "texts_required" }, { status: 400 })
          for (const t of texts) {
            const c = await gw.compile(t.slice(0, 8000))
            if (c.nodes.length) gw.baseline.update(c.embedderId, centroid(c.nodes))
            gw.baseline.updateSignals(t.slice(0, 8000), false)
          }
          gw.baseline.persist()
        } else if (op === "reset") gw.baseline.reset()
        return NextResponse.json({ ok: true, ...H, baseline: gw.baseline.summary(), signals: gw.baseline.signalsSummary() })
      }
      case "sonify": {
        if (!sonifyEnabled()) return NextResponse.json({ ok: false, ...H, error: "HR_SONIFY_ENABLED is not 1" }, { status: 409 })
        const e = gw.memory.list({ limit: 5000 }).find((x) => x.id === body.nodeId)
        if (!e) return NextResponse.json({ ok: false, ...H, error: "unknown node" }, { status: 404 })
        return NextResponse.json({ ok: true, ...H, chord: e.signature.chord, files: writeSonification(e.id, [e.signature.chord.midi]) })
      }
      case "baseline_reset":
        gw.baseline.reset()
        return NextResponse.json({ ok: true, ...H, baseline: gw.baseline.summary() })
      case "memory_clear":
        if (body.confirm !== "clear") return NextResponse.json({ ok: false, ...H, error: "confirm:'clear' required" }, { status: 400 })
        gw.memory.clear()
        return NextResponse.json({ ok: true, ...H, total: gw.memory.size() })
      default:
        return NextResponse.json({ ok: false, ...H, error: `unknown action '${action}'` }, { status: 400 })
    }
  } catch (e: any) {
    return NextResponse.json({ ok: false, ...H, error: String(e?.message || e).slice(0, 300) }, { status: 500 })
  }
}
