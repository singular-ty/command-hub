/**
 * Companion Assistant — intent router (deterministic, no model call).
 *
 * intent:
 *   learn    "/learn on|off|status", "/learn voice on|off", "/learn text on|off", "/forget"
 *   predict  "/predict"
 *   help     "/help", "help"
 *   command  "/<verb> …", "run <verb> …", "nex <verb> …", or any console line that is not a question
 *            → mapped onto a NEX tool. Unknown verbs pass through as their own tool name so the
 *              NEX gate decides (unregistered → denied; destructive-looking → needs Commander token).
 *   explain  "what is / what does / explain / describe / tell me about / how does …"
 *   chat     everything else → NEX turn
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { Channel } from "./consent"

export type Intent = "learn" | "predict" | "help" | "command" | "explain" | "chat"

export interface CommandSpec {
  verbs: string[]
  tool: string
  usage: string
  takesQuery?: boolean
}

/** Console verbs → NEX tool names (lib/nex/tools.ts). */
export const COMMANDS: CommandSpec[] = [
  { verbs: ["health", "heimdall", "status"], tool: "heimdall_health", usage: "/health — probe hub services (Heimdall)" },
  { verbs: ["fabric", "nodes", "snapshot", "compute"], tool: "fabric_snapshot", usage: "/fabric — compute nodes + available models" },
  { verbs: ["adapters", "providers", "relay"], tool: "list_adapters", usage: "/adapters — GhostRelay provider adapters" },
  { verbs: ["vault", "search"], tool: "vault_search", usage: "/vault <query> — search Ghostlight Vault", takesQuery: true },
  { verbs: ["purge"], tool: "purge_context", usage: "/purge — destructive, needs Commander token" },
  { verbs: ["restart"], tool: "heimdall_approve_restart", usage: "/restart <service> — destructive, needs Commander token", takesQuery: true },
]

export type LearnSub =
  | { op: "on" | "off" | "status" | "forget" }
  | { op: "voice" | "text"; value: boolean }

export interface Routed {
  intent: Intent
  text: string
  channel: Channel
  command?: { verb: string; tool: string; args: Record<string, unknown>; known: boolean }
  learn?: LearnSub
  subject?: string
  /** normalized key for the sequence model */
  key: string
}

const EXPLAIN_RE = /^(what\s+is|what's|whats|what\s+are|what\s+does|explain|describe|tell\s+me\s+about|how\s+does|how\s+do\s+i\s+use)\b\s*/i
const QUESTION_RE = /\?\s*$|^(who|what|why|how|when|where|which|can|could|should|is|are|do|does)\b/i

function sanitizeVerb(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9_:-]/g, "").slice(0, 64)
}

export function routeMessage(raw: string, channel: Channel = "chat"): Routed {
  const text = String(raw ?? "").trim()
  const lower = text.toLowerCase()

  // learn mode controls
  const learn = lower.match(/^\/?learn(?:\s+mode)?\s*(on|off|status|voice\s+(?:on|off)|text\s+(?:on|off))?\s*$/)
  if (learn) {
    const arg = (learn[1] || "status").replace(/\s+/g, " ")
    let sub: LearnSub
    if (arg.startsWith("voice")) sub = { op: "voice", value: arg.endsWith("on") }
    else if (arg.startsWith("text")) sub = { op: "text", value: arg.endsWith("on") }
    else sub = { op: arg as "on" | "off" | "status" }
    return { intent: "learn", text, channel, learn: sub, key: `learn:${arg.replace(" ", "_")}` }
  }
  if (/^\/?forget(\s+me)?\s*$/.test(lower)) return { intent: "learn", text, channel, learn: { op: "forget" }, key: "learn:forget" }
  if (/^\/?predict\s*$/.test(lower)) return { intent: "predict", text, channel, key: "predict" }
  if (/^\/?help\s*$/.test(lower)) return { intent: "help", text, channel, key: "help" }

  // explicit commands
  let cmdLine: string | null = null
  if (text.startsWith("/")) cmdLine = text.slice(1)
  else {
    const m = text.match(/^(?:run|nex)\s+(.+)$/i)
    if (m) cmdLine = m[1]
    else if (channel === "console" && !QUESTION_RE.test(text) && !EXPLAIN_RE.test(text)) cmdLine = text
  }
  if (cmdLine !== null) {
    const [verbRaw, ...rest] = cmdLine.trim().split(/\s+/)
    const verb = sanitizeVerb(verbRaw || "")
    const spec = COMMANDS.find((c) => c.verbs.includes(verb))
    const tool = spec ? spec.tool : verb
    const query = rest.join(" ").trim()
    const args: Record<string, unknown> = {}
    if (query) args.query = query
    return {
      intent: "command",
      text,
      channel,
      command: { verb, tool, args, known: Boolean(spec) },
      key: `command:${tool || "empty"}`,
    }
  }

  const ex = text.match(EXPLAIN_RE)
  if (ex) {
    const subject = text
      .slice(ex[0].length)
      .replace(/\b(the|module|page|do|does|work|mean)\b/gi, " ")
      .replace(/[?!.]+$/g, "")
      .replace(/\s+/g, " ")
      .trim()
    return { intent: "explain", text, channel, subject: subject || text, key: `explain:${subject.toLowerCase().split(" ")[0] || "?"}` }
  }

  return { intent: "chat", text, channel, key: "chat" }
}

export function helpText(): string {
  return [
    "Commands run through NEX tools (destructive ones need a Commander token):",
    ...COMMANDS.map((c) => `  ${c.usage}`),
    "Ask about a module: “what is SignalFrame?”, “explain compute fabric”.",
    "Learn Mode (off by default): /learn on · /learn off · /learn voice on|off · /learn text on|off · /learn status · /forget",
    "/predict — your measured rhythm and likely next request (needs Learn Mode data).",
  ].join("\n")
}
