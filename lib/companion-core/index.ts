/**
 * ECHONEXUS COMPANION CORE — runtime assembly. One process-wide runtime: store + tool registry + model adapter.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { resolveModelAdapter } from "./model/transport"
import type { ModelAdapter } from "./model/adapter"
import { CoreStore } from "./store/sqlite"
import { ToolRegistry } from "./tools/registry"
import { HUB_READONLY_TOOLS } from "./tools/hub-readonly"
import { WORKSPACE_TOOLS } from "./tools/workspace"
import { TERMINAL_TOOLS } from "./tools/terminal"
import { DATABASE_TOOLS } from "./tools/database"
import { contextTools } from "./commandhub/context"
import { KNOWLEDGE_TOOLS, knowledgeIndex } from "./knowledge/tools"
import { activeTasks, type CoreDeps } from "./agent/loop"
import { catalogLine, discover } from "./agent/context"
import { obj, str, int } from "./tools/registry"
import { MEMORY_TOOLS } from "./tools/memory"
import { memoryStore } from "./store/memory"
import { capabilitiesMarkdown, identityProvenance, loadIdentity } from "./identity/loader"

export * from "./types"
export { runTurn, resumeTask, cancelTask, invokeTool, activeTasks } from "./agent/loop"
export { registerModelTransport, modelTransportId } from "./model/transport"
export { registerApprover, designatedWorkspaces, isDesignated } from "./policy/engine"
export { registerModuleContract, listContracts } from "./commandhub/contract"
export { reportUiContext } from "./commandhub/context"

export function buildRegistry(): ToolRegistry {
  const reg = new ToolRegistry()
  reg.register({
    name: "tools.discover",
    risk: "read",
    description: "Find more tools by a short query (e.g. 'run tests', 'git commit', 'database schema'); matching tools become callable on the next step",
    parameters: obj({ query: str("what you need to do", 200), k: int("max tools", 1, 10) }, ["query"]),
    run: async (a) => {
      const hits = discover(reg.list(), String(a.query), Number(a.k ?? 6))
      return { ok: true, data: { tools: hits.map((t) => ({ name: t.name, summary: catalogLine(t) })), note: hits.length ? "these tools are loaded for your next step" : "no matching tools" } }
    },
  })
  return reg
    .registerAll(HUB_READONLY_TOOLS)
    .registerAll(contextTools(() => activeTasks()))
    .registerAll(DATABASE_TOOLS)
    .registerAll(KNOWLEDGE_TOOLS)
    .registerAll(MEMORY_TOOLS)
    .registerAll(WORKSPACE_TOOLS)
    .registerAll(TERMINAL_TOOLS)
}

let runtime: CoreDeps | null = null

export function companionCore(opts: { model?: ModelAdapter; store?: CoreStore } = {}): CoreDeps {
  if (!runtime || opts.model || opts.store) {
    runtime = {
      store: opts.store ?? new CoreStore(),
      registry: buildRegistry(),
      model: opts.model ?? resolveModelAdapter(),
      retrieve: (q) => knowledgeIndex().search(q, 4),
      recall: (q) => memoryStore().recall(q, 2),
    }
  }
  return runtime
}

/** Operator view: identity fields + document provenance, and CAPABILITIES.md generated from the live registry. */
export function identityStatus() {
  const reg = companionCore().registry
  return { ...identityProvenance(loadIdentity()), capabilities: capabilitiesMarkdown(reg.list().map((t) => ({ name: t.name, risk: t.risk, description: t.description }))) }
}
