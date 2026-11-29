/**
 * Companion ↔ EchoNexus MCP/GhostRelay bridges.
 *
 * Every companion tool that touches a bridge listed in config/echonexus/MCP_POLICY.yaml is checked by the EchoNexus
 * policy engine (lib/echonexus/bridge-policy.ts → checkBridge) IN ADDITION to the companion's own grant. That second gate
 * is default-deny, writes to the hash-chained EchoNexus audit log, and approval_required means an operator approval
 * bound to subject "companion" + the exact args. Extends GB-88's contract; it duplicates nothing.
 *
 * Not mapped on purpose: shell / code.run / lab.*. They run in the companion sandbox container (no host access, no
 * network egress except the hub). The policy's `system.arbitrary_execution: denied` covers HOST execution, and
 * the sandbox isn't host execution.
 */
import { checkBridge, loadBridgePolicy, resolveApproval, type BridgeDecision } from "@/lib/echonexus/bridge-policy"

export const SUBJECT = "companion"

/** tool → [bridge, action] in MCP_POLICY.yaml */
export const TOOL_BRIDGE: Record<string, [string, string]> = {
  "web.search": ["web", "search"],
  "web.read": ["web", "fetch"],
  "code.list": ["git", "read"],
  "code.read": ["git", "read"],
  "code.search": ["git", "read"],
  "code.git": ["git", "status"],
  "code.write": ["git", "commit"],
  "code.patch": ["git", "commit"],
  "code.commit": ["git", "commit"],
  "code.delete": ["git", "commit"],
  "pod.status": ["runpod", "inspect"],
  "pod.offers": ["runpod", "inspect"],
  "pod.create": ["runpod", "deploy"],
  "pod.destroy": ["runpod", "terminate"],
  "hub.health": ["system", "status"],
  "vault.search": ["vault", "search"],
  "ghostroot.search": ["vault", "search"],
  "sigil.search": ["sigil2vec", "search"],
  "sigil.lookup": ["sigil2vec", "lookup"],
  "model.plan": ["model", "plan"],
  "docs.read": ["filesystem", "read"],
  "docs.list": ["filesystem", "list"],
}

/** What a bridge still needs before the companion can use it (for PLANNED rows). */
const MISSING: Record<string, string> = {
  vault: "Ghostlight Vault needs GHOSTLIGHT_VAULT_TOKEN in .env.local for archive hits; Obsidian/sigil sources work without it",
  runpod: "operator pod keys (RUNPOD_API_KEY / VAST_API_KEY) + spend gate; free tier does not exist on RunPod",
}

export function bridgePathFor(tool: string, args: Record<string, unknown>): string | undefined {
  if (tool === "docs.read" || tool === "docs.list") return String(args.path ?? "docs")
  return undefined
}

export function gate(tool: string, args: Record<string, unknown>, approvalId?: string): BridgeDecision | null {
  const m = TOOL_BRIDGE[tool]
  if (!m) return null
  return checkBridge(m[0], m[1], { subject: SUBJECT, args, path: bridgePathFor(tool, args), approvalId })
}

export function approveBridge(id: string, approve: boolean) {
  return resolveApproval(id, approve ? "approve" : "reject")
}

export interface BridgeRow {
  bridge: string
  description: string
  actions: Record<string, string>
  tools: string[]
  status: "RUNNABLE" | "PARTIAL" | "PLANNED"
  missing: string | null
}

/** Live status for the UI: every bridge in the policy, which companion tools reach it, honest status. */
export function bridgeStatus(wiredTools: string[], env: Record<string, string | undefined> = process.env): { ok: boolean; rows: BridgeRow[]; error?: string } {
  let policy
  try {
    policy = loadBridgePolicy()
  } catch (e) {
    return { ok: false, rows: [], error: `MCP_POLICY unreadable — every bridge denied (${String((e as Error).message).slice(0, 120)})` }
  }
  const rows: BridgeRow[] = Object.entries(policy.bridges).map(([bridge, b]) => {
    const tools = Object.entries(TOOL_BRIDGE).filter(([t, [br]]) => br === bridge && wiredTools.includes(t)).map(([t]) => t)
    const allDenied = Object.values(b.actions).every((v) => v === "denied")
    let status: BridgeRow["status"] = tools.length ? "RUNNABLE" : "PLANNED"
    let missing: string | null = tools.length ? null : allDenied ? "every action is denied by policy" : "no companion tool mapped yet"
    if (bridge === "vault" && tools.length && !env.GHOSTLIGHT_VAULT_TOKEN && !env.GHOSTLIGHT_MCP_TOKEN) { status = "PARTIAL"; missing = MISSING.vault }
    if (bridge === "runpod" && tools.length && !Object.keys(env).some((k) => /^(RUNPOD|VAST|PRIME|TENSORDOCK|LAMBDA)_.*KEY/.test(k) && env[k])) { status = "PARTIAL"; missing = MISSING.runpod }
    if (bridge === "system") { status = tools.length ? "PARTIAL" : "PLANNED"; missing = "status only — host arbitrary_execution is denied by policy (sandbox shell is separate)" }
    return { bridge, description: String(b.description ?? ""), actions: b.actions as Record<string, string>, tools, status, missing }
  })
  return { ok: true, rows }
}
