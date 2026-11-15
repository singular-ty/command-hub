/**
 * GlyphSnap "Train on my captures" — approved jobs only, never automatic.
 *
 * 1. requestTrain(): checks per-class minimums, fingerprints the dataset, writes a
 *    schema-shaped LessonPack, and records a job in status awaiting_approval.
 * 2. The Commander mints a single-use token (POST /api/commander/token) bound to
 *    action "glyphsnap train", target "glyphsnap-job:<id>", ref <datasetSha256>.
 * 3. startApprovedTrain(): verifies that token, re-checks the dataset fingerprint,
 *    then runs singular-ty-engines symtrain/python/train_real.py on CPU. The trainer
 *    validates the LessonPack against schema/lesson_pack.json and refuses a changed
 *    dataset or too few captures per class.
 * 4. On success the pack's checkpoint/metrics/lesson are recorded in the compute-fabric
 *    artifact registry (SHA-256 checked against the pack manifest).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs"
import path from "node:path"
import { recordArtifact } from "@/lib/compute-fabric/artifacts"
import { LOCAL_NODE_ID } from "@/lib/compute-fabric/nodes"
import { verifyCommanderToken } from "@/lib/security/commander-token"
import { resolveEngines, runPython, type EnginesInfo } from "./engines"
import { CREDIT, DEFAULT_MIN_PER_CLASS, datasetSha256, glyphSnapDir, listLabels, trainingReadiness } from "./store"
import type { TrainJob } from "./types"

export const TRAIN_ACTION = "glyphsnap train"
export const trainTarget = (jobId: string) => `glyphsnap-job:${jobId}`

const jobsFile = () => path.join(glyphSnapDir(), "jobs.json")

export function listTrainJobs(): TrainJob[] {
  try {
    const parsed = JSON.parse(readFileSync(jobsFile(), "utf8"))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function getTrainJob(id: string): TrainJob | undefined {
  return listTrainJobs().find((j) => j.id === id)
}

function saveJob(job: TrainJob) {
  mkdirSync(glyphSnapDir(), { recursive: true })
  const jobs = listTrainJobs().filter((j) => j.id !== job.id)
  writeFileSync(jobsFile(), JSON.stringify([...jobs, job], null, 2) + "\n")
}

export class TrainRequestError extends Error {
  constructor(message: string, public details: Record<string, unknown> = {}) {
    super(message)
  }
}

export function requestTrain(input: { labels?: unknown; minPerClass?: unknown; epochs?: unknown; seed?: unknown } = {}, now = Date.now()): TrainJob {
  if (listTrainJobs().some((j) => j.status === "running")) throw new TrainRequestError("a training job is already running")
  const known = listLabels().all
  const counts0 = trainingReadiness([]).counts
  const labels = Array.isArray(input.labels)
    ? [...new Set(input.labels.filter((l): l is string => typeof l === "string" && known.includes(l)))]
    : Object.keys(counts0)
  const minPerClass = typeof input.minPerClass === "number" && Number.isFinite(input.minPerClass) ? input.minPerClass : DEFAULT_MIN_PER_CLASS
  const ready = trainingReadiness(labels, minPerClass)
  if (!ready.ready) throw new TrainRequestError(ready.reasons.join("; "), { perClassCounts: ready.counts, minPerClass: ready.minimum, short: ready.short })
  const id = `gsjob_${randomUUID().replace(/-/g, "").slice(0, 16)}`
  const sha = datasetSha256()
  const spec: Record<string, unknown> = {
    data_source: "glyphsnap_captures",
    captures_dir: glyphSnapDir(),
    dataset_sha256: sha,
    labels,
    min_per_class: ready.minimum,
  }
  if (typeof input.epochs === "number" && input.epochs >= 1 && input.epochs <= 500) spec.epochs = Math.floor(input.epochs)
  if (typeof input.seed === "number" && Number.isInteger(input.seed)) spec.seed = input.seed
  const lesson = {
    id: `glyphsnap-${id}`,
    teacher: "dev-operator",
    students: ["axios", "heimdall", "twin", "s3v3n-panel"],
    modality: "sigil2vec",
    title: `GlyphSnap captures: ${labels.length} labels, ${labels.reduce((a, l) => a + (ready.counts[l] ?? 0), 0)} drawings`,
    summary: `Operator hand-drawn captures from /glyphsnap. Per-class counts: ${labels.map((l) => `${l}=${ready.counts[l] ?? 0}`).join(", ")}.`.slice(0, 1200),
    content: JSON.stringify({ symtrain: spec }),
    tags: ["symtrain", "glyphsnap-captures", "sigil2vec"],
    strainMode: "none",
    omniverse: { status: "unavailable", reason: "No Omniverse SDK/license on this host" },
    holdFlags: ["HOLD_VYRNA_UNSYNC"],
    createdAt: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"),
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
  }
  if (lesson.content.length > 4000) throw new TrainRequestError("too many / too long labels for one lesson pack (content > 4000 chars)")
  const lpDir = path.join(glyphSnapDir(), "lesson-packs")
  mkdirSync(lpDir, { recursive: true })
  const lessonPackPath = path.join(lpDir, `${id}.json`)
  writeFileSync(lessonPackPath, JSON.stringify(lesson, null, 2) + "\n")
  const job: TrainJob = {
    id,
    status: "awaiting_approval",
    createdAt: now,
    approvedAt: null,
    finishedAt: null,
    datasetSha256: sha,
    labels,
    perClassCounts: Object.fromEntries(labels.map((l) => [l, ready.counts[l] ?? 0])),
    minPerClass: ready.minimum,
    lessonPackPath,
    packDir: null,
    runId: null,
    result: null,
    error: null,
    logPath: null,
    fabricArtifactIds: [],
  }
  saveJob(job)
  return job
}

export function rejectTrain(jobId: string): TrainJob {
  const job = getTrainJob(jobId)
  if (!job) throw new TrainRequestError("job not found")
  if (job.status !== "awaiting_approval") throw new TrainRequestError(`job is ${job.status}`)
  const next = { ...job, status: "rejected" as const, finishedAt: Date.now() }
  saveJob(next)
  return next
}

function registerPack(packDir: string): string[] {
  const manifest = JSON.parse(readFileSync(path.join(packDir, "manifest.json"), "utf8"))
  const ids: string[] = []
  for (const name of ["checkpoint", "metrics", "lesson"]) {
    const meta = manifest.files?.[name]
    if (!meta) continue
    const bytes = readFileSync(path.join(packDir, meta.path))
    const rec = recordArtifact({
      content: new Uint8Array(bytes),
      mime: name === "checkpoint" ? "application/octet-stream" : "application/json",
      sourceNodeId: LOCAL_NODE_ID,
      model: manifest.model?.name ?? null,
      label: `symtrain:trained_pack:${manifest.runId}:${name}`,
      id: `symtrain-${manifest.runId}-${name}`,
    })
    if (rec.sha256 !== meta.sha256) throw new Error(`${name}: sha256 differs from pack manifest`)
    ids.push(rec.id)
  }
  return ids
}

export function startApprovedTrain(
  jobId: string,
  commanderToken: string | null | undefined,
  engines: EnginesInfo = resolveEngines(),
): { job: TrainJob; done: Promise<TrainJob> } {
  const job = getTrainJob(jobId)
  if (!job) throw new TrainRequestError("job not found")
  if (job.status !== "awaiting_approval") throw new TrainRequestError(`job is ${job.status}, not awaiting_approval`)
  const v = verifyCommanderToken(commanderToken, { action: TRAIN_ACTION, target: trainTarget(job.id), ref: job.datasetSha256 })
  if (!v.ok) throw new TrainRequestError(`approval rejected: ${v.error}`)
  if (datasetSha256() !== job.datasetSha256) throw new TrainRequestError("dataset changed since the job was requested; request a new job")
  if (listTrainJobs().some((j) => j.status === "running")) throw new TrainRequestError("a training job is already running")
  if (!engines.found || !engines.trainScript) throw new TrainRequestError("SYMTRAIN engines not found; set SYMTRAIN_ENGINES_DIR", { candidates: engines.candidates })
  const packsDir = path.join(glyphSnapDir(), "packs")
  mkdirSync(packsDir, { recursive: true })
  const logPath = path.join(glyphSnapDir(), "lesson-packs", `${job.id}.log`)
  const running: TrainJob = { ...job, status: "running", approvedAt: Date.now(), logPath }
  saveJob(running)
  const done = runPython(engines.python, [engines.trainScript, "--lesson", job.lessonPackPath, "--out", packsDir], {
    env: { SYMTRAIN_OUT_DIR: packsDir },
    onStderr: (s) => appendFileSync(logPath, s),
  }).then((r) => {
    let next: TrainJob
    if (r.code === 0 && r.json?.ok && typeof r.json.packDir === "string") {
      try {
        const ids = registerPack(r.json.packDir)
        next = { ...running, status: "complete", finishedAt: Date.now(), packDir: r.json.packDir, runId: path.basename(r.json.packDir), result: r.json, fabricArtifactIds: ids }
      } catch (err) {
        next = { ...running, status: "failed", finishedAt: Date.now(), result: r.json, error: `registration failed: ${err instanceof Error ? err.message : String(err)}` }
      }
    } else {
      next = {
        ...running,
        status: "failed",
        finishedAt: Date.now(),
        result: r.json,
        error: r.timedOut ? "timed out" : String(r.json?.detail || r.json?.error || r.stderr.slice(-400) || `exit ${r.code}`),
      }
    }
    saveJob(next)
    return next
  })
  return { job: running, done }
}

/** Newest completed GlyphSnap pack dir that still exists (identify re-verifies SHA-256 in Python). */
export function latestCapturePackDir(): string | null {
  const done = listTrainJobs().filter((j) => j.status === "complete" && j.packDir && existsSync(path.join(j.packDir, "manifest.json")))
  return done.length ? done[done.length - 1].packDir : null
}

export const TRAIN_JOB_CREDIT = CREDIT
