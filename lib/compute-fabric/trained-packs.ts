/**
 * Σ3D-SYMTRAIN trained packs in the compute-fabric artifact registry.
 *
 * The engines trainer (singular-ty-engines symtrain/python/train_real.py,
 * register.py) writes artifacts labelled `symtrain:trained_pack:<runId>:<file>`.
 * A pack is listed as verified only when every stored artifact's bytes still
 * hash to the recorded SHA-256 and its metrics JSON says dryRun:false.
 * Nothing here invents a metric: headline numbers are read from the stored
 * metrics artifact.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { listArtifacts, readArtifactBytes, sha256Bytes } from "./artifacts"
import type { ArtifactRecord } from "./types"

export const SYMTRAIN_LABEL_PREFIX = "symtrain:trained_pack:"

export interface TrainedPackSummary {
  runId: string
  model: string | null
  verified: boolean
  problems: string[]
  files: Record<string, { artifactId: string; sha256: string; size: number }>
  dryRun: boolean | null
  datasetSource: string | null
  glyphs: string[]
  testAccuracy: number | null
  valAccuracy: number | null
  chanceAccuracy: number | null
  bestEpoch: number | null
  paramsSha256: string | null
}

function parseLabel(label?: string): { runId: string; file: string } | null {
  if (!label || !label.startsWith(SYMTRAIN_LABEL_PREFIX)) return null
  const rest = label.slice(SYMTRAIN_LABEL_PREFIX.length)
  const idx = rest.lastIndexOf(":")
  if (idx <= 0) return null
  return { runId: rest.slice(0, idx), file: rest.slice(idx + 1) }
}

export function summarizeTrainedPack(runId: string, records: ArtifactRecord[], env?: Record<string, string | undefined>): TrainedPackSummary {
  const problems: string[] = []
  const files: TrainedPackSummary["files"] = {}
  let metrics: Record<string, any> | null = null
  for (const rec of records) {
    const parsed = parseLabel(rec.label)
    if (!parsed) continue
    files[parsed.file] = { artifactId: rec.id, sha256: rec.sha256, size: rec.size }
    const bytes = readArtifactBytes(rec.id, env)
    if (!bytes) {
      problems.push(`${parsed.file}: bytes missing`)
      continue
    }
    if (sha256Bytes(bytes) !== rec.sha256) {
      problems.push(`${parsed.file}: sha256 mismatch`)
      continue
    }
    if (parsed.file === "metrics") {
      try {
        metrics = JSON.parse(bytes.toString("utf8"))
      } catch {
        problems.push("metrics: not JSON")
      }
    }
  }
  if (!files.metrics) problems.push("metrics artifact missing")
  if (metrics && metrics.dryRun !== false) problems.push("metrics.dryRun is not false")
  const final = metrics?.final ?? {}
  return {
    runId,
    model: records[0]?.model ?? null,
    verified: problems.length === 0 && Boolean(metrics),
    problems,
    files,
    dryRun: typeof metrics?.dryRun === "boolean" ? metrics.dryRun : null,
    datasetSource: metrics?.dataset?.source ?? null,
    glyphs: Array.isArray(metrics?.dataset?.glyphs) ? metrics!.dataset.glyphs : [],
    testAccuracy: typeof final?.test?.accuracy === "number" ? final.test.accuracy : null,
    valAccuracy: typeof final?.val?.accuracy === "number" ? final.val.accuracy : null,
    chanceAccuracy: typeof final?.chance_accuracy === "number" ? final.chance_accuracy : null,
    bestEpoch: typeof metrics?.bestEpoch === "number" ? metrics.bestEpoch : null,
    paramsSha256: typeof metrics?.paramsSha256 === "string" ? metrics.paramsSha256 : null,
  }
}

export function listTrainedPacks(env?: Record<string, string | undefined>): TrainedPackSummary[] {
  const groups = new Map<string, ArtifactRecord[]>()
  for (const rec of listArtifacts(0, env)) {
    const parsed = parseLabel(rec.label)
    if (!parsed) continue
    const list = groups.get(parsed.runId) ?? []
    // newest record for the same file wins
    const without = list.filter((r) => parseLabel(r.label)?.file !== parsed.file)
    groups.set(parsed.runId, [...without, rec])
  }
  return [...groups.entries()].map(([runId, recs]) => summarizeTrainedPack(runId, recs, env))
}

/** Newest verified pack, or null. SIGIL2VEC should only claim "trained" when this is non-null. */
export function latestVerifiedTrainedPack(env?: Record<string, string | undefined>): TrainedPackSummary | null {
  const verified = listTrainedPacks(env).filter((p) => p.verified)
  return verified.length ? verified[verified.length - 1] : null
}
