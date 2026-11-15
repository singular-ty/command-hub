export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { latestVerifiedTrainedPack } from "@/lib/compute-fabric/trained-packs"
import { probePythonDeps, resolveEngines } from "@/lib/glyphsnap/engines"
import { identifyDrawing } from "@/lib/glyphsnap/identify"
import {
  CaptureValidationError,
  DEFAULT_MIN_PER_CLASS,
  addLabel,
  datasetSha256,
  deleteCapture,
  listCaptures,
  listLabels,
  saveCapture,
  trainingReadiness,
} from "@/lib/glyphsnap/store"
import { TRAIN_ACTION, TrainRequestError, latestCapturePackDir, listTrainJobs, rejectTrain, requestTrain, startApprovedTrain, trainTarget } from "@/lib/glyphsnap/train-jobs"

/**
 * GlyphSnap API — operator hand-drawn capture dataset for Σ3D-SYMTRAIN / SIGIL2VEC.
 * GET  status (labels, per-class counts, captures with real stored thumbnails, jobs, engines)
 * POST save_capture | delete_capture | add_label | identify          (hub auth)
 * POST request_train | reject_train | run_train (needs Commander token) (hub auth, privileged)
 * Never logs stroke data or tokens.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

function bad(err: unknown, status = 400) {
  const details = err instanceof TrainRequestError ? err.details : undefined
  return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err), ...(details ? { details } : {}) }, { status })
}

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "glyphsnap:read" })
  if (denied) return denied
  const { searchParams } = new URL(req.url)
  const minPerClass = Number(searchParams.get("minPerClass") || DEFAULT_MIN_PER_CLASS)
  const captures = listCaptures({ thumbs: searchParams.get("thumbs") !== "0" })
  const labels = listLabels()
  const readiness = trainingReadiness(Object.keys(trainingReadiness([]).counts), minPerClass)
  const engines = resolveEngines()
  const deps = searchParams.get("probe") === "1" ? await probePythonDeps(engines) : null
  return NextResponse.json({
    ok: true,
    labels,
    captures,
    datasetSha256: datasetSha256(captures),
    readiness,
    jobs: listTrainJobs().slice(-20),
    approval: { action: TRAIN_ACTION, targetFormat: trainTarget("<jobId>"), ref: "datasetSha256 of the job" },
    engines: { found: engines.found, dir: engines.dir, python: engines.python, deps },
    latestCapturePack: latestCapturePackDir(),
    latestVerifiedFabricPack: latestVerifiedTrainedPack(),
    hold: "HOLD_VYRNA_UNSYNC",
    lattice_sync: false,
  })
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === "string" ? body.action : ""
  const privileged = action === "request_train" || action === "run_train" || action === "reject_train"
  const denied = requireHubAuth(req, { surface: `glyphsnap:${action || "unknown"}`, requireInSecureMode: privileged })
  if (denied) return denied
  try {
    if (action === "save_capture") {
      const meta = saveCapture(body.capture)
      return NextResponse.json({ ok: true, capture: { id: meta.id, label: meta.label, files: meta.files, strokeCount: meta.strokeCount, pointCount: meta.pointCount } })
    }
    if (action === "delete_capture") return NextResponse.json({ ok: true, deleted: deleteCapture(body.id) })
    if (action === "add_label") return NextResponse.json({ ok: true, labels: addLabel(body.label) })
    if (action === "identify") return NextResponse.json(await identifyDrawing(body.capture))
    if (action === "request_train") {
      const job = requestTrain({ labels: body.labels, minPerClass: body.minPerClass, epochs: body.epochs, seed: body.seed })
      return NextResponse.json({ ok: true, job, approval: { action: TRAIN_ACTION, target: trainTarget(job.id), ref: job.datasetSha256 } })
    }
    if (action === "reject_train") return NextResponse.json({ ok: true, job: rejectTrain(String(body.jobId || "")) })
    if (action === "run_train") {
      const { job } = startApprovedTrain(String(body.jobId || ""), typeof body.commanderToken === "string" ? body.commanderToken : null)
      return NextResponse.json({ ok: true, job })
    }
    return bad(`unknown action ${action}`)
  } catch (err) {
    if (err instanceof CaptureValidationError || err instanceof TrainRequestError) return bad(err)
    return bad(err, 500)
  }
}
