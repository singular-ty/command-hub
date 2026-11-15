export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { readFileSync, existsSync } from "node:fs"
import path from "node:path"
import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { buildEntityGraph, graphToKeplerDatasets, handOffForAnalysis, heimdallCorrelate, listGraphs, loadGraph, runEntityAnalysisJob, saveGraph } from "@/lib/kepler-engine"

/**
 * Kepler Intelligence Engine API.
 * GET  ?action=graphs | graph&id= | tumbleweed (build the graph from data/tumbleweed/tumbleweed-entities.csv)
 * POST multipart: files[] (CSV/GeoJSON/JSON), [operation], [llm=1]  → graph saved + Kepler datasets
 * POST json: { action:"handoff", graphId, target:"AXIOS"|"Heimdall" } | { action:"run_job", jobId }
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

const TUMBLEWEED_DIR = path.join(process.cwd(), "data", "tumbleweed")
const TUMBLEWEED = path.join(TUMBLEWEED_DIR, "tumbleweed-entities.csv")
const TUMBLEWEED_RELATIONS = path.join(TUMBLEWEED_DIR, "tumbleweed-relations.csv")

function respond(graph: Awaited<ReturnType<typeof buildEntityGraph>>["graph"], label: string) {
  return NextResponse.json({ ok: true, graph, kepler: graphToKeplerDatasets(graph, label), heimdall: heimdallCorrelate(graph.entities, graph.relationships, { topCandidates: 25, maxOverlapPairs: 50 }) })
}

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "kepler-engine:read" })
  if (denied) return denied
  const sp = new URL(req.url).searchParams
  const action = sp.get("action") || "graphs"
  if (action === "graph") {
    const g = loadGraph(sp.get("id") || "")
    return g ? respond(g, "Saved graph") : NextResponse.json({ ok: false, error: "graph not found" }, { status: 404 })
  }
  if (action === "tumbleweed") {
    if (!existsSync(TUMBLEWEED)) return NextResponse.json({ ok: false, error: "data/tumbleweed/tumbleweed-entities.csv not present" }, { status: 404 })
    const src = "data/tumbleweed (built from vault + site + docs; see docs/TUMBLEWEED_DOSSIER.md)"
    const inputs = [{ bytes: new Uint8Array(readFileSync(TUMBLEWEED)), filename: "tumbleweed-entities.csv", operation: "TUMBLEWEED", source: src }]
    if (existsSync(TUMBLEWEED_RELATIONS)) inputs.push({ bytes: new Uint8Array(readFileSync(TUMBLEWEED_RELATIONS)), filename: "tumbleweed-relations.csv", operation: "TUMBLEWEED", source: src })
    const { graph } = await buildEntityGraph(inputs)
    return respond(graph, "Operation Tumbleweed Entity Map")
  }
  return NextResponse.json({ ok: true, graphs: listGraphs() })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "kepler-engine:write", requireInSecureMode: true })
  if (denied) return denied
  const ct = req.headers.get("content-type") || ""
  if (ct.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    if (body.action === "handoff") {
      const g = loadGraph(String(body.graphId || ""))
      if (!g) return NextResponse.json({ ok: false, error: "graph not found" }, { status: 404 })
      const target = body.target === "Heimdall" ? "Heimdall" : "AXIOS"
      return NextResponse.json({ ok: true, ...handOffForAnalysis(g, target) })
    }
    if (body.action === "run_job") {
      try {
        return NextResponse.json({ ok: true, job: await runEntityAnalysisJob(String(body.jobId || "")) })
      } catch (err) {
        return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 404 })
      }
    }
    return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 })
  }
  const form = await req.formData().catch(() => null)
  const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File)
  if (!files.length) return NextResponse.json({ ok: false, error: "multipart field 'files' is required" }, { status: 400 })
  const operation = String(form?.get("operation") || "") || null
  const inputs = await Promise.all(files.map(async (f) => ({ bytes: new Uint8Array(await f.arrayBuffer()), filename: f.name, operation, source: "operator-upload" })))
  const { graph } = await buildEntityGraph(inputs, { llm: form?.get("llm") === "1" })
  if (graph.validation.ok) saveGraph(graph)
  return respond(graph, operation ? `${operation} entity map` : "Entity map")
}
