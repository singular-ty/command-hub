/**
 * Fabric job history. Status is recorded, not invented: a job is complete
 * only after work finishes, and failed when the route cannot run.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { jobLogPath, writeJsonFile } from "./store"
import type { ArtifactReference, FabricJob, FabricJobStatus, JobProvenance, ModelCapability, PrivacyPolicy, RouteDecision } from "./types"

export interface JobSubmitInput {
  type?: string
  capability?: ModelCapability
  privacy?: PrivacyPolicy
  modelPreference?: string
  inputs?: ArtifactReference[]
  id?: string
  createdAt?: number
}

export const EMPTY_PROVENANCE: JobProvenance = {
  sourceNodeId: null,
  model: null,
  routeRequestId: null,
  decidedAt: null,
}

function jobsPath(env?: Record<string, string | undefined>): string {
  return jobLogPath(env).replace(/\.jsonl$/, ".json")
}

export function listFabricJobs(limit = 100, env?: Record<string, string | undefined>): FabricJob[] {
  const file = jobsPath(env)
  if (!existsSync(file)) return []
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown
    if (!Array.isArray(parsed)) return []
    const all = parsed.filter((j): j is FabricJob => Boolean(j && typeof j === "object" && typeof (j as FabricJob).id === "string"))
    if (limit <= 0) return all
    return all.slice(-limit)
  } catch {
    return []
  }
}

export function getFabricJob(id: string, env?: Record<string, string | undefined>): FabricJob | undefined {
  return listFabricJobs(0, env).find((j) => j.id === id)
}

function writeJobs(jobs: FabricJob[], env?: Record<string, string | undefined>): void {
  writeJsonFile(jobsPath(env), jobs)
}

export function submitFabricJob(input: JobSubmitInput, env?: Record<string, string | undefined>): FabricJob {
  const job: FabricJob = {
    id: input.id?.trim() || randomUUID(),
    type: input.type || "chat",
    capability: input.capability ?? "text",
    privacy: input.privacy ?? "local-only",
    modelPreference: input.modelPreference,
    inputs: input.inputs ? [...input.inputs] : [],
    status: "queued",
    createdAt: input.createdAt ?? Date.now(),
    startedAt: null,
    finishedAt: null,
    route: null,
    provenance: { ...EMPTY_PROVENANCE },
    error: null,
    artifactId: null,
    resultPreview: null,
  }
  writeJobs([...listFabricJobs(0, env).filter((j) => j.id !== job.id), job], env)
  return job
}

export function updateFabricJob(
  id: string,
  patch: Partial<Omit<FabricJob, "id" | "createdAt">>,
  env?: Record<string, string | undefined>,
): FabricJob | undefined {
  const jobs = listFabricJobs(0, env)
  const idx = jobs.findIndex((j) => j.id === id)
  if (idx < 0) return undefined
  const next: FabricJob = { ...jobs[idx], ...patch, id, createdAt: jobs[idx].createdAt }
  jobs[idx] = next
  writeJobs(jobs, env)
  return next
}

export function attachRouteToJob(
  id: string,
  route: RouteDecision,
  status: FabricJobStatus,
  env?: Record<string, string | undefined>,
): FabricJob | undefined {
  const now = route.at || Date.now()
  const finished = status === "complete" || status === "failed" || status === "cancelled"
  return updateFabricJob(
    id,
    {
      route,
      status,
      startedAt: status === "queued" ? null : now,
      finishedAt: finished ? now : null,
      error: status === "failed" ? route.reason : null,
      provenance: {
        sourceNodeId: route.chosenTarget?.nodeId ?? null,
        model: route.chosenTarget?.model ?? null,
        routeRequestId: route.requestId,
        decidedAt: route.at,
      },
    },
    env,
  )
}
