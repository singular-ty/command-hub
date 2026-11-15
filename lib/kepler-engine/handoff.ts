/**
 * Hand an entity graph to AXIOS / Heimdall analysis as a compute-fabric job.
 * The graph is stored as an artifact (by hash); the job is local-only.
 * runEntityAnalysisJob executes it on local Ollama when available — output is
 * INFERRED and stored as its own artifact; if no model is reachable the job is
 * marked failed with the reason. Nothing is fabricated.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { getFabricJob, submitFabricJob, updateFabricJob } from "@/lib/compute-fabric/jobs"
import { recordArtifact, readArtifactBytes } from "@/lib/compute-fabric/artifacts"
import type { FabricJob } from "@/lib/compute-fabric/types"
import { heimdallCorrelate } from "./relationships"
import { chooseTextModel, type ChatFn, type TagsFn } from "./extract-llm"
import type { EntityGraph } from "./types"

export type AnalysisTarget = "AXIOS" | "Heimdall"

export function handOffForAnalysis(graph: EntityGraph, target: AnalysisTarget, nodeId = "local"): { job: FabricJob; artifactId: string; sha256: string } {
  const art = recordArtifact({ content: JSON.stringify(graph), mime: "application/json", sourceNodeId: nodeId, label: `kepler-graph:${graph.graphId}` })
  const job = submitFabricJob({ type: `kepler.entity-analysis.${target.toLowerCase()}`, capability: "text", privacy: "local-only", inputs: [{ artifactId: art.id, sha256: art.sha256 }] })
  return { job, artifactId: art.id, sha256: art.sha256 }
}

export function analysisPrompt(graph: EntityGraph, target: AnalysisTarget): string {
  const corr = heimdallCorrelate(graph.entities, graph.relationships, { topCandidates: 15 })
  const top = graph.entities.slice(0, 25).map((e) => `- ${e.name} [${e.type}] evidence=${e.evidenceClass} mentions=${e.mentions.length}`)
  const cands = corr.candidates.map((c) => `- ${c.from} <-> ${c.to} (co-mentioned in ${c.weight} records, CORRELATED candidate)`)
  const role = target === "AXIOS" ? "AXIOS (evidence auditor)" : "Heimdall (pattern / entity memory)"
  return [
    `You are ${role}. Review this entity graph summary. Keep evidence classes as given;`,
    "a co-mention is a candidate, not a proven relationship. List the 5 relationship candidates most worth verifying and say what evidence would confirm or refute each. Be brief.",
    "ENTITIES:",
    ...top,
    "CANDIDATES:",
    ...cands,
  ].join("\n")
}

export async function runEntityAnalysisJob(jobId: string, opts: { chat?: ChatFn; tags?: TagsFn } = {}): Promise<FabricJob> {
  const job = getFabricJob(jobId)
  if (!job) throw new Error(`job ${jobId} not found`)
  const input = job.inputs[0]
  const bytes = input ? readArtifactBytes(input.artifactId) : null
  if (!bytes) return updateFabricJob(jobId, { status: "failed", finishedAt: Date.now(), error: "input_artifact_missing" })!
  const graph = JSON.parse(bytes.toString("utf8")) as EntityGraph
  const target: AnalysisTarget = job.type.endsWith("heimdall") ? "Heimdall" : "AXIOS"
  updateFabricJob(jobId, { status: "running", startedAt: Date.now() })
  const tags = opts.tags ? await opts.tags() : await (await import("@/lib/brain-hemisphere/embedder")).ollamaTags(1500)
  const model = tags ? chooseTextModel(tags) : null
  if (!model) return updateFabricJob(jobId, { status: "failed", finishedAt: Date.now(), error: tags ? "no_text_model_pulled" : "model_unavailable:ollama_unreachable" })!
  const chat: ChatFn =
    opts.chat ??
    (async (o) => {
      const { chat: c } = await import("@/lib/llm")
      const r = await c({ provider: "ollama", strictProvider: true, model: o.model, system: o.system, messages: [{ role: "user", content: o.prompt }], temperature: 0.2, timeoutMs: o.timeoutMs })
      return { ok: r.ok, text: r.text || "", error: r.error }
    })
  const r = await chat({ model, system: "Answer factually. Do not invent sources.", prompt: analysisPrompt(graph, target), timeoutMs: 120_000 })
  if (!r.ok || !r.text) return updateFabricJob(jobId, { status: "failed", finishedAt: Date.now(), error: r.error || "empty_response", provenance: { sourceNodeId: "local", model, routeRequestId: null, decidedAt: Date.now() } })!
  const out = recordArtifact({
    content: JSON.stringify({ graphId: graph.graphId, target, model, evidenceClass: "INFERRED", text: r.text }),
    mime: "application/json",
    sourceNodeId: "local",
    model: `ollama:${model}`,
    label: `kepler-analysis:${graph.graphId}:${target}`,
  })
  return updateFabricJob(jobId, {
    status: "complete",
    finishedAt: Date.now(),
    artifactId: out.id,
    resultPreview: `[INFERRED by ollama:${model}] ${r.text.slice(0, 200)}`,
    provenance: { sourceNodeId: "local", model: `ollama:${model}`, routeRequestId: null, decidedAt: Date.now() },
  })!
}
