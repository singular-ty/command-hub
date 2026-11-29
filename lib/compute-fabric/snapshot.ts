/**
 * Measured fabric snapshot for SigPod and /api/sigpod.
 * Retired historical machines are listed separately and are not active nodes.
 * A configured RunPod endpoint appears as an attachable GPU node only when set.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { listArtifacts } from "./artifacts"
import { HOLD, type FabricNode, type FabricSnapshot } from "./types"
import { listFabricJobs } from "./jobs"
import { modelListFromNodes } from "./models"
import { buildConfiguredNode, listNodes, LOCAL_NODE_ID, nodeConfigPath, retiredNodes } from "./nodes"
import { type ProbeHooks } from "./probe"
import { listRoutes } from "./route-log"
import { runPodStatus } from "./runpod"

export async function fabricSnapshot(hooks?: ProbeHooks): Promise<FabricSnapshot> {
  const env = hooks?.env ?? process.env
  const now = hooks?.now ? hooks.now() : Date.now()
  let nodes = await listNodes(hooks)
  const runpod = runPodStatus(hooks)
  const runpodUrl = runpod.baseUrl
  if (
    runpod.configured &&
    runpodUrl &&
    !nodes.some((n) => n.id === "runpod-primary" || nodeHasUrl(n, runpodUrl))
  ) {
    const rp = await buildConfiguredNode(
      {
        id: "runpod-primary",
        label: "RunPod endpoint (user-supplied)",
        role: "attachable_gpu",
        runtime: (env.RUNPOD_API_STYLE || "").trim().toLowerCase() === "ollama" ? "ollama" : "vllm",
        baseUrl: runpodUrl,
        notes: "Attachable GPU from RUNPOD_ENDPOINT / RUNPOD_ENDPOINT_URL. Single-account only.",
      },
      hooks,
    )
    nodes = [...nodes, rp]
  }
  return {
    ok: true,
    service: "compute-fabric",
    generatedAt: now,
    localNodeId: LOCAL_NODE_ID,
    nodes,
    retiredNodes: retiredNodes(),
    models: modelListFromNodes(nodes, env),
    runpod,
    routes: listRoutes(100, env),
    jobs: listFabricJobs(100, env),
    artifacts: listArtifacts(100, env),
    nodeConfigPath: nodeConfigPath(env),
    hold: HOLD,
    lattice_sync: false,
  }
}

function nodeHasUrl(node: FabricNode, url: string): boolean {
  return Boolean(node.capability?.runtimes.some((r) => r.baseUrl === url))
}
