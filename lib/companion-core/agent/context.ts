/**
 * Companion Core — dynamic tool selection + context budgeting. Lesson from the G18 Hermes failure (~11.5k tokens of
 * prompt + tool definitions overflowing Ollama's context): never inject every tool schema into every request.
 *
 *  - catalog: one short line per tool (name, risk, ≤90-char purpose) — cheap to show, schemas NOT included
 *  - selection: keyword/BM25-style scoring of tool name+description against the objective and recent turns, plus
 *    tools the model pulled in via the tools.discover meta-tool; only selected tools get full schemas
 *  - history: newest messages kept verbatim inside the budget; older ones folded into an extractive summary;
 *    duplicate tool results (same tool + same args) are deduplicated (latest kept)
 *  - budget: numCtx − reserved output tokens; every request writes a receipt (estimated tokens per section) and the
 *    loop adds the backend's MEASURED prompt_eval_count next to it
 * Token estimate is a chars/3.6 heuristic (labelled as an estimate); the measured count is the ground truth.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { ChatMessage, ToolDef } from "../types"
import type { ModelToolSpec } from "../model/adapter"

export const estimateTokens = (s: string) => Math.ceil(s.length / 3.6)

export interface BudgetConfig {
  numCtx: number
  reserveOutput: number
  maxTools: number
  /** fraction of the input budget tool schemas may use */
  toolShare: number
}

export function budgetFromEnv(env: Record<string, string | undefined> = process.env): BudgetConfig {
  const numCtx = Math.min(Math.max(Number(env.COMPANION_CORE_NUM_CTX) || 8192, 2048), 131072)
  return {
    numCtx,
    reserveOutput: Math.min(Math.max(Number(env.COMPANION_CORE_RESERVE_OUTPUT) || 1536, 256), Math.floor(numCtx / 2)),
    maxTools: Math.min(Math.max(Number(env.COMPANION_CORE_MAX_TOOLS) || 8, 2), 40),
    toolShare: 0.3,
  }
}

const STOP = new Set("the a an and or of to in on for with is are be it this that me my i you your please can could would should what which how why show tell use using from into at by as do does".split(" "))
export function terms(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).filter((t) => !STOP.has(t))
}

/** Synonyms that map operator language onto tool vocabulary. */
const SYN: Record<string, string[]> = {
  file: ["workspace", "read", "list"], code: ["workspace", "search", "read", "patch"], edit: ["patch", "write"], fix: ["patch", "tests", "search", "read"],
  change: ["patch", "write", "diff"], test: ["tests", "dev"], tests: ["dev"], build: ["dev", "script", "typecheck"], type: ["typecheck"],
  commit: ["git"], branch: ["git"], diff: ["git"], history: ["git", "log"], run: ["terminal", "command"], command: ["terminal"], shell: ["terminal"],
  powershell: ["windows"], windows: ["windows", "powershell"], wsl: ["wsl", "linux"], linux: ["wsl", "terminal"], database: ["database", "schema", "query"],
  db: ["database"], table: ["database", "schema"], sql: ["database", "query"], page: ["commandhub", "route", "context"], looking: ["commandhub", "context"],
  module: ["commandhub", "modules"], modules: ["commandhub"], broken: ["errors", "service", "tests", "search"], error: ["errors", "search"], service: ["service", "status"],
  docs: ["knowledge", "docs"], document: ["knowledge", "docs"], architecture: ["knowledge"], remember: ["knowledge"], model: ["models"], models: ["models"],
  phone: ["phone", "bridge"], voice: ["voice"], marketplace: ["marketplace"], gap: ["search", "commandhub", "knowledge", "errors"], missing: ["search", "commandhub", "errors"],
  implement: ["patch", "write", "tests", "search"], inspect: ["commandhub", "search", "read", "list"], feature: ["commandhub", "search", "patch", "tests"],
}

export function scoreTool(t: ToolDef, qTerms: string[]): number {
  const hay = `${t.name.replace(/[._]/g, " ")} ${t.description}`.toLowerCase()
  const name = t.name.toLowerCase()
  let s = 0
  for (const q of qTerms) {
    const expanded = [q, ...(SYN[q] ?? [])]
    for (const e of expanded) {
      if (name.includes(e)) s += e === q ? 3 : 2
      else if (hay.includes(e)) s += e === q ? 1 : 0.5
    }
  }
  return s
}

export function catalogLine(t: ToolDef): string {
  const d = t.description.split(/[.(—]/)[0].trim()
  return `${t.name} [${t.risk}] ${d.length > 90 ? d.slice(0, 87) + "…" : d}`
}

export function toolSpecTokens(specs: ModelToolSpec[]): number {
  return estimateTokens(JSON.stringify(specs))
}

/**
 * Pick the tools whose full schemas go into this request: always the meta-tool, then pinned (discovered / recently
 * used) tools, then the best keyword matches — bounded by maxTools and the tool share of the input budget.
 */
export function selectTools(all: ToolDef[], query: string, pinned: Set<string>, cfg: BudgetConfig, toSpec: (d: ToolDef[]) => ModelToolSpec[]): { selected: ToolDef[]; scores: Record<string, number> } {
  const q = terms(query)
  const scores: Record<string, number> = {}
  for (const t of all) scores[t.name] = scoreTool(t, q)
  const meta = all.filter((t) => t.name === "tools.discover")
  const pins = all.filter((t) => pinned.has(t.name) && t.name !== "tools.discover")
  const rest = all
    .filter((t) => t.name !== "tools.discover" && !pinned.has(t.name) && scores[t.name] > 0)
    .sort((a, b) => scores[b.name] - scores[a.name] || a.name.localeCompare(b.name))
  const cap = Math.floor((cfg.numCtx - cfg.reserveOutput) * cfg.toolShare)
  const selected: ToolDef[] = [...meta]
  for (const t of [...pins, ...rest]) {
    if (selected.length >= cfg.maxTools) break
    if (toolSpecTokens(toSpec([...selected, t])) > cap) continue
    selected.push(t)
  }
  return { selected, scores }
}

/** Search the catalog for tools.discover. */
export function discover(all: ToolDef[], query: string, k = 6) {
  const q = terms(query)
  return all
    .filter((t) => t.name !== "tools.discover")
    .map((t) => ({ t, s: scoreTool(t, q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => x.t)
}

function dedupToolResults(msgs: ChatMessage[]): ChatMessage[] {
  // key tool results by the call (name + args) that produced them; keep only the latest copy
  const callArgs = new Map<string, string>()
  for (const m of msgs) for (const c of m.toolCalls ?? []) callArgs.set(c.id, `${c.name}:${JSON.stringify(c.arguments)}`)
  const lastIdx = new Map<string, number>()
  msgs.forEach((m, i) => {
    if (m.role === "tool") lastIdx.set(callArgs.get(m.toolCallId ?? "") ?? `${m.toolName}:${m.content}`, i)
  })
  return msgs.map((m, i) => {
    if (m.role !== "tool") return m
    const key = callArgs.get(m.toolCallId ?? "") ?? `${m.toolName}:${m.content}`
    return lastIdx.get(key) === i ? m : { ...m, content: `{"dedup":"same ${m.toolName} call repeated later; see newest result"}` }
  })
}

/** Extractive summary of older turns: who asked what, which tools ran and whether they succeeded. */
export function summarize(msgs: ChatMessage[]): string {
  const lines: string[] = []
  for (const m of msgs) {
    if (m.role === "user") lines.push(`- operator: ${m.content.replace(/\s+/g, " ").slice(0, 160)}`)
    else if (m.role === "assistant" && m.toolCalls?.length) lines.push(`- companion called ${m.toolCalls.map((c) => c.name).join(", ")}`)
    else if (m.role === "assistant" && m.content) lines.push(`- companion: ${m.content.replace(/\s+/g, " ").slice(0, 160)}`)
    else if (m.role === "tool") lines.push(`  · ${m.toolName}: ${/"ok":true/.test(m.content) ? "ok" : /"ok":false/.test(m.content) ? "failed" : "result"}`)
  }
  return lines.slice(-60).join("\n")
}

export interface Receipt {
  numCtx: number
  reserveOutput: number
  inputBudget: number
  estimated: { system: number; knowledge: number; summary: number; history: number; tools: number; total: number }
  toolsOffered: string[]
  catalogSize: number
  historyKept: number
  historyFolded: number
  /** filled after the call from the backend */
  measuredPromptTokens?: number | null
  measuredOutputTokens?: number | null
  /** estimated tokens per system component: identity, runtime rules, knowledge, recalled memories, catalog hint */
  systemParts?: Record<string, number>
  /** Ollama-reported timings: cold model load is separated from prompt evaluation and generation */
  timings?: { loadMs: number | null; promptEvalMs: number | null; evalMs: number | null; totalMs: number | null; wallMs: number } | null
}

/**
 * Assemble the request inside the budget. Never drops the current objective or the newest tool exchange; folds the
 * oldest history into a summary first, then truncates long tool payloads in the oldest kept messages.
 */
export function assemble(opts: { system: ChatMessage[]; history: ChatMessage[]; specs: ModelToolSpec[]; cfg: BudgetConfig; catalogSize: number }): { messages: ChatMessage[]; receipt: Receipt } {
  const { cfg } = opts
  const inputBudget = cfg.numCtx - cfg.reserveOutput
  const sysT = opts.system.reduce((n, m) => n + estimateTokens(m.content), 0)
  const toolT = toolSpecTokens(opts.specs)
  const history = dedupToolResults(opts.history)
  const room = Math.max(256, inputBudget - sysT - toolT)
  // walk newest → oldest, keep while it fits (keep tool results attached to their assistant call)
  const kept: ChatMessage[] = []
  let used = 0
  let i = history.length - 1
  for (; i >= 0; i--) {
    let m = history[i]
    let t = estimateTokens(m.content) + (m.toolCalls ? estimateTokens(JSON.stringify(m.toolCalls)) : 0) + 4
    if (used + t > room * 0.75) {
      if (kept.length < 2 && m.role === "tool") {
        // newest tool result too large: truncate rather than drop
        const allow = Math.max(200, Math.floor((room * 0.75 - used) * 3.6))
        m = { ...m, content: m.content.slice(0, allow) + "…[truncated to fit context]" }
        t = estimateTokens(m.content)
      } else break
    }
    kept.unshift(m)
    used += t
  }
  // don't start the kept window on an orphan tool message
  while (kept.length && kept[0].role === "tool") kept.shift()
  const folded = history.slice(0, history.length - kept.length)
  // the summary gets whatever room the kept window left (never more than 20% of the room)
  const sumRoomChars = Math.floor(Math.max(0, Math.min(room - used, room * 0.2)) * 3.6)
  let summaryText = folded.length ? summarize(folded) : ""
  if (summaryText.length > sumRoomChars) summaryText = sumRoomChars > 200 ? "…" + summaryText.slice(-(sumRoomChars - 1)) : ""
  const summary: ChatMessage[] = summaryText ? [{ role: "system", content: `Earlier in this conversation (summarised):\n${summaryText}` }] : folded.length ? [{ role: "system", content: `Earlier in this conversation: ${folded.length} older messages omitted for context budget.` }] : []
  const sumT = summary.length ? estimateTokens(summary[0].content) : 0
  const knowledge = opts.system.filter((m) => m.content.startsWith("Relevant approved knowledge")).reduce((n, m) => n + estimateTokens(m.content), 0)
  return {
    messages: [...opts.system, ...summary, ...kept],
    receipt: {
      numCtx: cfg.numCtx,
      reserveOutput: cfg.reserveOutput,
      inputBudget,
      estimated: { system: sysT - knowledge, knowledge, summary: sumT, history: used, tools: toolT, total: sysT + sumT + used + toolT },
      toolsOffered: opts.specs.map((s) => s.name),
      catalogSize: opts.catalogSize,
      historyKept: kept.length,
      historyFolded: folded.length,
    },
  }
}
