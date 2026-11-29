/**
 * Companion Core — wraps the six Phase-1 read-only status tools from CommandHub PR #7
 * (lib/companion-ai/readonly-status.ts) with JSON schemas. Same loaders, same redaction; nothing re-implemented.
 * models.status: once EchoNexus's compute-fabric router lands, read compute-fabric's list (single source of truth).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { bridgeStatus, docsStatus, marketplaceStatus, modelsStatus, phoneStatus, voiceStatus } from "@/lib/companion-ai/readonly-status"
import type { ToolDef, ToolResult } from "../types"
import { obj } from "./registry"

async function wrap(fn: () => unknown): Promise<ToolResult> {
  try {
    const data = (await fn()) as { ok?: boolean; error?: string } | null
    const ok = data && typeof data === "object" && "ok" in data ? Boolean(data.ok) : true
    return { ok, data, ...(ok ? {} : { error: data?.error ?? "tool reported not ok" }) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export const HUB_READONLY_TOOLS: ToolDef[] = [
  { name: "docs.status", risk: "read", description: "MCP filesystem permitted_roots and whether each exists", parameters: obj(), run: () => wrap(docsStatus) },
  { name: "marketplace.status", risk: "read", description: "Signed marketplace index + local install/enable state (no plugin exec)", parameters: obj(), run: () => wrap(marketplaceStatus) },
  { name: "phone.status", risk: "read", description: "Phone-suite readiness; phone numbers masked, env names with set/unset only", parameters: obj(), run: () => wrap(phoneStatus) },
  { name: "voice.status", risk: "read", description: "Voice Bus seats (STT/TTS) with env presence only", parameters: obj(), run: () => wrap(voiceStatus) },
  { name: "bridge.status", risk: "read", description: "Device Bridge live sessions, media, battery/network; never raw geo or tickets", parameters: obj(), run: () => wrap(bridgeStatus) },
  { name: "models.status", risk: "read", description: "Models catalog + live Ollama install flags (honest unknown if Ollama is down)", parameters: obj(), run: () => wrap(modelsStatus) },
]
