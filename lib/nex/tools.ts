/**
 * Registered NEX tools.
 *
 * Every call is gated: the HTTP surface uses requireHubAuth. Read-only tools
 * consult AutonomyGovernor.authorize("read"). Destructive tools require a
 * verified Commander token bound to that action and target "autonomy" —
 * a client-side approved:true flag is not accepted. This file does not edit
 * the governor or the token verifier; it uses them as-is.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { authorize } from "@/lib/AutonomyGovernor"
import { vaultSearch } from "@/lib/vault/client"
import { fabricSnapshot } from "@/lib/compute-fabric"
import { listAdapters } from "@/lib/ghostrelay"
import { probeAllServices } from "@/lib/heimdall-health"
import type { NexToolResult } from "./types"

export const NEX_TOOLS = ["vault_search", "fabric_snapshot", "heimdall_health", "list_adapters"] as const
export type NexToolName = (typeof NEX_TOOLS)[number]

/** No destructive tool is registered yet. Kept so the gate is testable. */
export const DESTRUCTIVE_TOOLS = new Set<string>(["purge_context", "heimdall_approve_restart"])

export function isRegisteredTool(name: string): name is NexToolName {
  return (NEX_TOOLS as readonly string[]).includes(name)
}

export function isDestructiveTool(name: string): boolean {
  return DESTRUCTIVE_TOOLS.has(name) || /delete|remove|reset|overwrite|purge|kill|restart/i.test(name)
}

export interface ToolGate {
  commanderToken?: string | null
}

export function gateTool(name: string, gate: ToolGate): { allowed: boolean; result?: NexToolResult } {
  const destructive = isDestructiveTool(name)
  const gov = destructive
    ? authorize(name, { commanderToken: gate.commanderToken })
    : authorize("read", { commanderToken: gate.commanderToken })
  const approved = gov.authorized
  if (!approved) {
    return {
      allowed: false,
      result: {
        name,
        ok: false,
        status: "denied",
        destructive,
        commanderApproved: false,
        governorConsulted: true,
        detail: destructive
          ? `denied: destructive tool ${name} requires a verified Commander token bound to this action (target "autonomy"). Governor said: ${gov.reason}`
          : `denied: ${gov.reason}`,
      },
    }
  }
  if (!isRegisteredTool(name) && !DESTRUCTIVE_TOOLS.has(name)) {
    return {
      allowed: false,
      result: {
        name,
        ok: false,
        status: "denied",
        destructive,
        commanderApproved: true,
        governorConsulted: true,
        detail: `denied: ${name} is not a registered NEX tool`,
      },
    }
  }
  return { allowed: true }
}

export async function runNexTool(name: string, args: Record<string, unknown>, gate: ToolGate): Promise<NexToolResult> {
  const gated = gateTool(name, gate)
  if (!gated.allowed && gated.result) return gated.result

  try {
    if (name === "vault_search") {
      const query = typeof args.query === "string" ? args.query : ""
      if (!query) {
        return {
          name,
          ok: false,
          status: "error",
          destructive: false,
          commanderApproved: false,
          governorConsulted: true,
          detail: "vault_search requires a query",
        }
      }
      const result = await vaultSearch({ query, limit: typeof args.limit === "number" ? args.limit : 5 })
      if (!result.ok) {
        return {
          name,
          ok: false,
          status: "unavailable",
          destructive: false,
          commanderApproved: false,
          governorConsulted: true,
          detail: `vault unavailable: ${result.reason}`,
        }
      }
      return {
        name,
        ok: true,
        status: "ok",
        destructive: false,
        commanderApproved: false,
        governorConsulted: true,
        detail: `${result.count ?? result.hits.length} hit(s)`,
        payload: { count: result.count, hits: result.hits },
      }
    }

    if (name === "fabric_snapshot") {
      const snap = await fabricSnapshot()
      return {
        name,
        ok: true,
        status: "ok",
        destructive: false,
        commanderApproved: false,
        governorConsulted: true,
        detail: `${snap.nodes.length} node(s), ${snap.models.filter((m) => m.available).length} available model(s)`,
        payload: {
          nodes: snap.nodes.map((n) => ({ id: n.id, reachability: n.reachability })),
          models: snap.models.filter((m) => m.available).map((m) => ({ name: m.name, capabilities: m.capabilities, nodeId: m.nodeId })),
          runpod: snap.runpod.status,
        },
      }
    }

    if (name === "heimdall_health") {
      const probed = await probeAllServices()
      return {
        name,
        ok: true,
        status: "ok",
        destructive: false,
        commanderApproved: false,
        governorConsulted: true,
        detail: `${probed.length} service(s) probed`,
        payload: probed.map((s) => ({ id: s.id, status: s.status, detail: s.detail })),
      }
    }

    if (name === "list_adapters") {
      const adapters = await listAdapters()
      return {
        name,
        ok: true,
        status: "ok",
        destructive: false,
        commanderApproved: false,
        governorConsulted: true,
        detail: `${adapters.length} adapter(s)`,
        payload: adapters.map((a) => ({ id: a.id, status: a.status, models: a.models })),
      }
    }

    return {
      name,
      ok: false,
      status: "denied",
      destructive: isDestructiveTool(name),
      commanderApproved: Boolean(gate.commanderToken),
      governorConsulted: true,
      detail: `no handler for ${name}`,
    }
  } catch (err) {
    return {
      name,
      ok: false,
      status: "error",
      destructive: isDestructiveTool(name),
      commanderApproved: Boolean(gate.commanderToken),
      governorConsulted: true,
      detail: err instanceof Error ? err.message : String(err),
    }
  }
}
