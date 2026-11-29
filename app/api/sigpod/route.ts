export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import {
  HOLD,
  addNodeConfig,
  attachRouteToJob,
  fabricSnapshot,
  listArtifacts,
  listFabricJobs,
  listRoutes,
  recordArtifact,
  routeAndLog,
  runPodStatus,
  submitFabricJob,
} from "@/lib/compute-fabric"
import { modelsFromNodes } from "@/lib/compute-fabric/models"
import { publishArtifactEvent, publishJobEvent, publishRouteEvent } from "@/lib/signalframe/compute-events"
import { listNodes } from "@/lib/compute-fabric/nodes"
import { listTrainedPacks } from "@/lib/compute-fabric/trained-packs"

/**
 * SigPod / compute-fabric API.
 * GET  — measured snapshot (nodes, models, routes, jobs, artifacts, RunPod status)
 * POST — refresh | add_node | route | submit_job | record_artifact
 * Never logs prompt bodies or secrets.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "sigpod:GET" })
  if (authDenied) return authDenied
  const { searchParams } = new URL(req.url)
  const action = searchParams.get("action") || "status"
  if (action === "routes") {
    return NextResponse.json({ ok: true, routes: listRoutes(100), hold: HOLD, lattice_sync: false })
  }
  if (action === "jobs") {
    return NextResponse.json({ ok: true, jobs: listFabricJobs(100), hold: HOLD, lattice_sync: false })
  }
  if (action === "trained_packs") {
    // Σ3D-SYMTRAIN packs registered by the engines trainer; verified = SHA-256 + dryRun:false
    return NextResponse.json({ ok: true, trainedPacks: listTrainedPacks(), hold: HOLD, lattice_sync: false })
  }
  if (action === "artifacts") {
    return NextResponse.json({ ok: true, artifacts: listArtifacts(100), hold: HOLD, lattice_sync: false })
  }
  const snap = await fabricSnapshot()
  return NextResponse.json(snap)
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === "string" ? body.action : "status"

  const MUTATING = new Set(["add_node", "route", "submit_job", "record_artifact"])
  // POST refresh/status triggers live node/runtime probes (same fabricSnapshot as a write). GET reads stay open.
  const PROBE = new Set(["refresh", "status"])
  if (MUTATING.has(action) || PROBE.has(action)) {
    const denied = requireHubAuth(req, { surface: `sigpod:${action}`, requireInSecureMode: true })
    if (denied) return denied
  }

  if (action === "status" || action === "refresh") {
    return NextResponse.json(await fabricSnapshot())
  }

  if (action === "add_node") {
    try {
      const cfg = addNodeConfig({
        id: body.id,
        label: body.label,
        role: body.role,
        runtime: body.runtime,
        baseUrl: body.baseUrl,
        machine: body.machine,
        notes: body.notes,
      })
      const snap = await fabricSnapshot()
      return NextResponse.json({ ...snap, added: cfg })
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : String(err), hold: HOLD, lattice_sync: false },
        { status: 400 },
      )
    }
  }

  if (action === "route" || action === "submit_job") {
    const privacy = body.privacy === "remote-ok" ? "remote-ok" : "local-only"
    const capability = typeof body.capability === "string" ? body.capability : "text"
    const modelPreference = typeof body.modelPreference === "string" ? body.modelPreference : undefined
    const nodes = await listNodes()
    const models = modelsFromNodes(nodes)
    const decision = await routeAndLog(
      {
        privacy,
        capability: capability as "text",
        modelPreference,
        requestId: typeof body.requestId === "string" ? body.requestId : undefined,
      },
      models,
      runPodStatus(),
    )
    let job = undefined
    if (action === "submit_job") {
      const inputs = Array.isArray(body.inputs)
        ? (body.inputs as { artifactId?: string; sha256?: string }[])
            .filter((i) => i && typeof i.artifactId === "string")
            .map((i) => ({ artifactId: i.artifactId as string, sha256: typeof i.sha256 === "string" ? i.sha256 : undefined }))
        : []
      job = submitFabricJob({
        privacy,
        capability: capability as "text",
        modelPreference,
        type: typeof body.type === "string" ? body.type : "chat",
        inputs,
      })
      const status =
        decision.outcome === "routed_local" || decision.outcome === "routed_remote"
          ? "dispatching"
          : "failed"
      job = attachRouteToJob(job.id, decision, status) ?? job
    }
    publishRouteEvent(decision)
    if (job) publishJobEvent(job)
    return NextResponse.json({
      ok: decision.outcome === "routed_local" || decision.outcome === "routed_remote",
      route: decision,
      job: job ?? null,
      hold: HOLD,
      lattice_sync: false,
    })
  }

  if (action === "record_artifact") {
    if (typeof body.content !== "string" || !body.content) {
      return NextResponse.json({ ok: false, error: "content required", hold: HOLD, lattice_sync: false }, { status: 400 })
    }
    const rec = recordArtifact({
      content: body.content,
      mime: typeof body.mime === "string" ? body.mime : "text/plain",
      sourceNodeId: typeof body.sourceNodeId === "string" ? body.sourceNodeId : "hub-local",
      model: typeof body.model === "string" ? body.model : null,
      label: typeof body.label === "string" ? body.label : undefined,
    })
    publishArtifactEvent(rec)
    return NextResponse.json({ ok: true, artifact: rec, hold: HOLD, lattice_sync: false })
  }

  return NextResponse.json({ ok: false, error: `unknown action ${action}`, hold: HOLD, lattice_sync: false }, { status: 400 })
}
