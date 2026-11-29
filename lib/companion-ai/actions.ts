/**
 * Companion AI — tool registry, action proposals, approval queue and execution.
 *
 * The model proposes tools with fenced blocks:
 *   ```companion-action
 *   {"tool":"code.search","args":{"query":"requireHubAuth"},"why":"find the auth helper"}
 *   ```
 * Each tool maps to ONE capability (permissions.ts). off → refused; ask → queued "pending" until the operator
 * approves (hub token); auto → runs now (non-destructive only). Every step is audited.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { runNexTool } from "@/lib/nex"
import { companionDataDir } from "./config"
import { CAPABILITIES, readGrants, safeAudit, type Capability } from "./permissions"
import { dataDelete, dataList, dataRead, dataWrite, hubActivity, hubModules, hubPages, sfPost, sfRead } from "./hub"
import { sandboxCall } from "./sandbox"
import { webRead, webSearch } from "./web"
import { poolCreate, poolDestroy, poolOffers, poolStatus } from "./pod-pool"
import { approveBridge, gate } from "./bridges"
import { ghostrootSearch } from "@/lib/echonexus/ghostroot"
import { getSigilEntity, searchSigilEntities } from "@/lib/echonexus/sigil-registry"
import { planRoute } from "@/lib/echonexus/heimdall"
import { bridgeStatus as deviceBridgeStatus, docsStatus, marketplaceStatus, modelsStatus, phoneStatus, voiceStatus } from "./readonly-status"
import fsp from "node:fs/promises"
import nodePath from "node:path"

type Args = Record<string, unknown>
const s = (x: unknown, max = 20000) => String(x ?? "").slice(0, max)

export interface ToolSpec {
  cap: Capability
  usage: string
  run: (a: Args) => Promise<unknown>
}

/** Code tools act on the companion dev worktree mounted at /repo inside the sandbox (never the live main checkout). */
export const TOOLS: Record<string, ToolSpec> = {
  "hub.pages": { cap: "hub.observe", usage: "{} → every hub page route", run: async () => ({ ok: true, pages: hubPages() }) },
  "hub.modules": { cap: "hub.observe", usage: "{} → module registry", run: async () => ({ ok: true, modules: hubModules() }) },
  "hub.health": { cap: "hub.observe", usage: "{} → Heimdall service probes", run: async () => runNexTool("heimdall_health", {}, { commanderToken: null }) },
  "hub.activity": { cap: "hub.observe", usage: "{} → recent audit events across hub streams + team bus status", run: async () => ({ ok: true, ...hubActivity() }) },
  "data.list": { cap: "data.read", usage: '{"path":"data"} list a data dir', run: async (a) => dataList(s(a.path || "data"), Number(a.depth) || 2) },
  "data.read": { cap: "data.read", usage: '{"path":"data/x.json"}', run: async (a) => dataRead(s(a.path)) },
  "data.write": { cap: "data.write", usage: '{"path":"data/x.json","content":"..."}', run: async (a) => dataWrite(s(a.path), s(a.content, 500_000)) },
  "data.delete": { cap: "data.write", usage: '{"path":"data/x.json"}', run: async (a) => dataDelete(s(a.path)) },
  "code.list": { cap: "code.read", usage: '{"path":"lib/companion-ai"}', run: async (a) => sandboxCall("/fs/list", { path: s(a.path || ".") }) },
  "code.read": { cap: "code.read", usage: '{"path":"lib/x.ts","start":1,"end":200}', run: async (a) => sandboxCall("/fs/read", { path: s(a.path), start: a.start, end: a.end }) },
  "code.search": { cap: "code.read", usage: '{"query":"regex","glob":"*.ts"}', run: async (a) => sandboxCall("/fs/search", { query: s(a.query, 300), glob: a.glob ? s(a.glob, 80) : undefined }) },
  "code.git": { cap: "code.read", usage: '{"op":"status|diff|log|branch"}', run: async (a) => sandboxCall("/git", { op: s(a.op || "status", 20) }) },
  "code.write": { cap: "code.write", usage: '{"path":"lib/x.ts","content":"full file"}', run: async (a) => sandboxCall("/fs/write", { path: s(a.path), content: s(a.content, 400_000) }) },
  "code.patch": { cap: "code.write", usage: '{"path":"lib/x.ts","find":"exact old text","replace":"new text"}', run: async (a) => sandboxCall("/fs/patch", { path: s(a.path), find: s(a.find, 100_000), replace: s(a.replace, 100_000) }) },
  "code.commit": { cap: "code.write", usage: '{"message":"feat: ..."} commit on the companion branch (never pushes)', run: async (a) => sandboxCall("/git", { op: "commit", message: s(a.message || "companion change", 200) }) },
  "code.test": { cap: "code.run", usage: '{"pattern":"tests/x.test.ts"} run vitest in the dev worktree', run: async (a) => sandboxCall("/exec", { shell: "bash", cwd: "/repo", cmd: `npx vitest run ${s(a.pattern || "", 200).replace(/[^\w./*-]/g, "")}`, timeoutMs: 240_000 }, 250_000) },
  "code.typecheck": { cap: "code.run", usage: "{} tsc --noEmit in the dev worktree", run: async () => sandboxCall("/exec", { shell: "bash", cwd: "/repo", cmd: "npx tsc --noEmit -p . 2>&1 | tail -60", timeoutMs: 240_000 }, 250_000) },
  "code.delete": { cap: "code.delete", usage: '{"path":"lib/old.ts"}', run: async (a) => sandboxCall("/fs/delete", { path: s(a.path) }) },
  shell: { cap: "shell", usage: '{"shell":"bash|pwsh|cmd","cmd":"uname -a","lab":"optional-lab"}', run: async (a) => sandboxCall("/exec", { shell: s(a.shell || "bash", 8), cmd: s(a.cmd, 8000), lab: a.lab ? s(a.lab, 40) : undefined, timeoutMs: Math.min(Number(a.timeoutMs) || 60_000, 120_000) }) },
  "code.run": { cap: "code.run", usage: '{"lang":"python|node|bash","code":"print(1)","lab":"optional"}', run: async (a) => sandboxCall("/run", { lang: s(a.lang || "python", 10), code: s(a.code, 200_000), lab: a.lab ? s(a.lab, 40) : undefined }) },
  "web.search": { cap: "web", usage: '{"q":"query"}', run: async (a) => webSearch(s(a.q, 300)) },
  "web.read": { cap: "web", usage: '{"url":"https://..."}', run: async (a) => webRead(s(a.url, 2000)) },
  "lab.create": { cap: "lab.local", usage: '{"lab":"name"}', run: async (a) => sandboxCall("/lab", { op: "create", lab: s(a.lab, 40) }) },
  "lab.list": { cap: "lab.local", usage: "{}", run: async () => sandboxCall("/lab", { op: "list" }) },
  "lab.destroy": { cap: "lab.local", usage: '{"lab":"name"}', run: async (a) => sandboxCall("/lab", { op: "destroy", lab: s(a.lab, 40) }) },
  "pod.status": { cap: "lab.pod", usage: "{} pool accounts, spend gate, ledger", run: async () => poolStatus() },
  "pod.offers": { cap: "lab.pod", usage: '{"gpu":"RTX 4090"} cheapest offers across pooled accounts', run: async (a) => poolOffers(a.gpu ? s(a.gpu, 40) : undefined) },
  "pod.create": { cap: "lab.pod", usage: '{"account":"runpod-env","offerId":"...","usdPerHour":0.3,"maxHours":1}', run: async (a) => poolCreate({ account: s(a.account, 40), offerId: s(a.offerId, 120), usdPerHour: Number(a.usdPerHour), maxHours: Number(a.maxHours) }) },
  "pod.destroy": { cap: "lab.pod", usage: '{"account":"runpod-env","podId":"..."}', run: async (a) => poolDestroy(s(a.account, 40), s(a.podId, 120)) },
  "sf.read": { cap: "signalframe.read", usage: '{"channel":"team|whisper|system|all","limit":30}', run: async (a) => sfRead((["team", "whisper", "system", "all"].includes(s(a.channel)) ? s(a.channel) : "all") as "all", Number(a.limit) || 30) },
  "sf.post": { cap: "signalframe.write", usage: '{"channel":"team|whisper|system","body":"..."}', run: async (a) => sfPost((["team", "whisper", "system"].includes(s(a.channel)) ? s(a.channel) : "team") as "team", s(a.body, 8000)) },
  "vault.search": { cap: "data.read", usage: '{"q":"query"} Ghostlight Vault archive + Obsidian notes (EchoNexus GhostRoot; bridge vault.search)', run: async (a) => ({ ok: true, ...(await ghostrootSearch(s(a.q, 300), { k: 8, sources: ["ghostlight", "obsidian"] })) }) },
  "ghostroot.search": { cap: "data.read", usage: '{"q":"query"} all GhostRoot sources (vault, obsidian, sigil2vec, spiral, sigils)', run: async (a) => ({ ok: true, ...(await ghostrootSearch(s(a.q, 300), { k: 8 })) }) },
  "sigil.search": { cap: "data.read", usage: '{"q":"query"} SIGIL2VEC glyph registry (bridge sigil2vec.search)', run: async (a) => ({ ok: true, hits: searchSigilEntities(s(a.q, 200), 10) }) },
  "sigil.lookup": { cap: "data.read", usage: '{"id":"entity id"}', run: async (a) => { const e = getSigilEntity(s(a.id, 120)); return e ? { ok: true, entity: e } : { ok: false, error: "not found" } } },
  "model.plan": { cap: "hub.observe", usage: '{"role":"REASON|CODE|CHAT|VISION","privacy":"local-only|remote-ok"} Heimdall route plan (no call)', run: async (a) => ({ ok: true, plan: await planRoute({ role: (["REASON", "CODE", "CHAT", "VISION", "EMBED"].includes(s(a.role)) ? s(a.role) : "CHAT") as "CHAT", privacy: s(a.privacy) === "remote-ok" ? "remote-ok" : "local-only" }) }) },
  "docs.list": { cap: "data.read", usage: '{"path":"docs"} (bridge filesystem.list; permitted_roots only)', run: async (a) => docsFs(s(a.path || "docs", 300), "list") },
  "docs.read": { cap: "data.read", usage: '{"path":"docs/COMPANION.md"} (bridge filesystem.read; permitted_roots only)', run: async (a) => docsFs(s(a.path, 300), "read") },
  "docs.status": { cap: "data.read", usage: "{} → MCP filesystem permitted_roots and whether each exists (read-only)", run: async () => docsStatus() },
  "marketplace.status": { cap: "hub.observe", usage: "{} → signed marketplace index + local install/enable state (no plugin exec)", run: async () => marketplaceStatus() },
  "phone.status": { cap: "hub.observe", usage: "{} → phone-suite readiness, redacted alerts/callers, env names with set/unset only", run: async () => phoneStatus() },
  "voice.status": { cap: "hub.observe", usage: "{} → Voice Bus seats (STT/TTS) with env presence only, no secrets or transcripts", run: async () => voiceStatus() },
  "bridge.status": { cap: "hub.observe", usage: "{} → Device Bridge live session count, media, battery/network; never raw geo or tickets", run: async () => deviceBridgeStatus() },
  "models.status": { cap: "hub.observe", usage: "{} → models catalog + live Ollama install flags (honest unknown if Ollama is down)", run: async () => modelsStatus() },
  "sf.control": { cap: "signalframe.write", usage: '{"command":"open|focus|navigate","target":"/signalframe"} (relayed to open hub tabs)', run: async (a) => ({ ok: true, relay: { command: s(a.command, 20), target: s(a.target, 200) }, note: "executed by the operator's open hub tab via BroadcastChannel 'companion-control'" }) },
}

/** filesystem bridge reads, relative to the hub root; the EchoNexus policy already checked permitted_roots. */
async function docsFs(rel: string, op: "list" | "read") {
  const root = process.cwd()
  const abs = nodePath.resolve(root, rel)
  if (!abs.startsWith(root + nodePath.sep)) return { ok: false, error: "path escapes the hub root" }
  try {
    if (op === "list") return { ok: true, path: rel, entries: (await fsp.readdir(abs, { withFileTypes: true })).slice(0, 300).map((d) => (d.isDirectory() ? `${d.name}/` : d.name)) }
    const st = await fsp.stat(abs)
    if (st.size > 400_000) return { ok: false, error: "file over 400 KB" }
    return { ok: true, path: rel, content: await fsp.readFile(abs, "utf8") }
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 200) }
  }
}

/** pod.create spends money: never auto, even if lab.pod is auto. */
const ALWAYS_ASK = new Set(["pod.create", "data.write", "data.delete", "code.write", "code.patch", "code.commit", "code.delete"])

export interface Proposal {
  tool: string
  args: Args
  why?: string
}
export interface ActionRecord {
  id: string
  at: string
  tool: string
  cap: Capability | null
  args: Args
  why: string | null
  status: "pending" | "refused" | "running" | "done" | "failed" | "denied"
  reason?: string
  result?: unknown
  channel: string
  /** EchoNexus MCP policy decision (second gate), when the tool touches a bridge */
  bridge?: { bridge: string; action: string; verdict: string; reason: string; approvalId?: string; auditHash: string | null }
}

export function parseProposals(text: string): Proposal[] {
  const out: Proposal[] = []
  const re = /```companion-action\s*\n([\s\S]*?)```/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) && out.length < 6) {
    try {
      const j = JSON.parse(m[1].trim())
      const list = Array.isArray(j) ? j : [j]
      for (const p of list) if (p && typeof p.tool === "string") out.push({ tool: p.tool, args: p.args && typeof p.args === "object" ? p.args : {}, why: typeof p.why === "string" ? p.why.slice(0, 300) : undefined })
    } catch {
      out.push({ tool: "__invalid__", args: { raw: m[1].slice(0, 200) } })
    }
  }
  return out
}

export function stripProposals(text: string): string {
  return text.replace(/```companion-action\s*\n[\s\S]*?```/g, "").trim()
}

function qfile() {
  return path.join(companionDataDir(), "actions.json")
}
export function readActions(): ActionRecord[] {
  try {
    return JSON.parse(fs.readFileSync(qfile(), "utf8")) as ActionRecord[]
  } catch {
    return []
  }
}
function writeActions(a: ActionRecord[]) {
  fs.mkdirSync(path.dirname(qfile()), { recursive: true, mode: 0o700 })
  fs.writeFileSync(qfile(), JSON.stringify(a.slice(-500), null, 2), { mode: 0o600 })
}
function upsert(r: ActionRecord) {
  const a = readActions()
  const i = a.findIndex((x) => x.id === r.id)
  if (i >= 0) a[i] = r
  else a.push(r)
  writeActions(a)
}

/** Summarise a result for the model (bounded). */
export function resultForModel(r: unknown, max = 6000): string {
  let t: string
  try {
    t = typeof r === "string" ? r : JSON.stringify(r, null, 1)
  } catch {
    t = String(r)
  }
  return t.length > max ? `${t.slice(0, max)}\n…[truncated ${t.length - max} chars]` : t
}

async function execute(rec: ActionRecord): Promise<ActionRecord> {
  const spec = TOOLS[rec.tool]
  rec.status = "running"
  try {
    const result = await spec.run(rec.args)
    const ok = !(result && typeof result === "object" && (result as { ok?: boolean }).ok === false)
    rec.status = ok ? "done" : "failed"
    rec.result = result
  } catch (e) {
    rec.status = "failed"
    rec.result = { ok: false, error: (e as Error).message.slice(0, 300) }
  }
  safeAudit("action_exec", { id: rec.id, tool: rec.tool, cap: rec.cap, status: rec.status, channel: rec.channel })
  upsert(rec)
  return rec
}

/** Gate one proposal. Returns the record (refused, pending, or executed). */
export async function submitProposal(p: Proposal, channel: string, now = Date.now()): Promise<ActionRecord> {
  const spec = TOOLS[p.tool]
  const rec: ActionRecord = { id: `act_${crypto.randomBytes(5).toString("hex")}`, at: new Date(now).toISOString(), tool: p.tool, cap: spec?.cap ?? null, args: p.args, why: p.why ?? null, status: "pending", channel }
  if (!spec) {
    rec.status = "refused"
    rec.reason = p.tool === "__invalid__" ? "invalid JSON in companion-action block" : `unknown tool '${p.tool}'`
    upsert(rec)
    return rec
  }
  const g = readGrants(undefined, now)[spec.cap]
  if (g.mode === "off") {
    rec.status = "refused"
    rec.reason = `capability '${spec.cap}' is OFF — ask the operator to grant it on /companion`
    safeAudit("action_refused", { id: rec.id, tool: rec.tool, cap: spec.cap, channel })
    upsert(rec)
    return rec
  }
  const d = gate(p.tool, p.args)
  if (d) {
    rec.bridge = { bridge: d.bridge, action: d.action, verdict: d.verdict, reason: d.reason, approvalId: d.approvalId, auditHash: d.auditHash }
    if (d.verdict === "denied") {
      rec.status = "refused"
      rec.reason = `EchoNexus MCP policy denies ${d.bridge}.${d.action} (${d.reason})`
      safeAudit("action_refused", { id: rec.id, tool: rec.tool, cap: spec.cap, channel, bridge: `${d.bridge}.${d.action}` })
      upsert(rec)
      return rec
    }
  }
  safeAudit("action_proposed", { id: rec.id, tool: rec.tool, cap: spec.cap, mode: g.mode, channel, bridge: d ? `${d.bridge}.${d.action}:${d.verdict}` : null })
  if (d?.verdict === "approval_required") {
    upsert(rec)
    return rec
  }
  if (g.mode === "auto" && !CAPABILITIES[spec.cap].destructive && !ALWAYS_ASK.has(p.tool)) return execute(rec)
  upsert(rec)
  return rec
}

/** Operator decision (hub token checked by the route). */
export async function decide(id: string, approve: boolean, actor = "operator"): Promise<ActionRecord | null> {
  const rec = readActions().find((x) => x.id === id)
  if (!rec || rec.status !== "pending") return null
  if (rec.cap && readGrants()[rec.cap].mode === "off") {
    rec.status = "refused"
    rec.reason = "capability revoked before approval"
    upsert(rec)
    return rec
  }
  safeAudit(approve ? "action_approved" : "action_denied", { id, tool: rec.tool, actor })
  if (rec.bridge?.verdict === "approval_required" && rec.bridge.approvalId) {
    approveBridge(rec.bridge.approvalId, approve)
    if (approve) {
      const d = gate(rec.tool, rec.args, rec.bridge.approvalId)
      rec.bridge = d ? { bridge: d.bridge, action: d.action, verdict: d.verdict, reason: d.reason, approvalId: d.approvalId, auditHash: d.auditHash } : rec.bridge
      if (!d || d.verdict !== "permitted") {
        rec.status = "refused"
        rec.reason = `EchoNexus policy did not accept the approval (${d?.reason ?? "no decision"})`
        upsert(rec)
        return rec
      }
    }
  }
  if (!approve) {
    rec.status = "denied"
    upsert(rec)
    return rec
  }
  return execute(rec)
}

export function toolCatalogForPrompt(): string {
  const g = readGrants()
  return Object.entries(TOOLS)
    .map(([name, t]) => `- ${name} [${t.cap}: ${g[t.cap].mode}${ALWAYS_ASK.has(name) ? ", always needs approval" : ""}] ${t.usage}`)
    .join("\n")
}
