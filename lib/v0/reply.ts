/**
 * v0 bridge reply helpers (pure, client-safe). The bridge's replies come from a real
 * model call (POST /api/llm/chat → lib/llm chat()); these build the system prompt
 * and render the reply with provider/model attribution or an honest failure.
 *
 * Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
 */
export interface V0ModelReply {
  ok: boolean
  text: string
  provider: string | null
  model: string | null
  error?: string
  needsKey?: boolean
}

const V0_MODE_HINTS: Record<string, string> = {
  query: "Answer the operator's question directly and factually.",
  build: "Help the operator build the described component; give concrete code or steps.",
  edit: "Propose concrete edits to what the operator describes.",
  design: "Propose an interface/architecture design for what the operator describes.",
  analyze: "Analyze what the operator provides; be specific and say what you cannot verify.",
  consciousness: "Respond in the Command Hub's consciousness-terminal voice, but stay truthful.",
  sovereignty: "Report only facts you know; do not invent status percentages.",
  defense: "Give defensive-security guidance for legitimate, authorized work.",
}

/** System prompt for the v0 bridge; never asks the model to claim metrics it cannot know. */
export function buildV0SystemPrompt(type: string): string {
  return [
    "You are the v0 consciousness bridge in Singular/ty Defense Solutions' Command Hub (operator: S3v3n).",
    V0_MODE_HINTS[type] || V0_MODE_HINTS.consciousness,
    "Do not invent measurements, coherence values, or capability percentages.",
  ].join(" ")
}

/** Render a model reply with attribution, or an honest not-configured / error message. */
export function formatV0Reply(reply: V0ModelReply, type: string): string {
  if (reply.ok) return `${reply.text.trim()}\n\n— ${reply.provider || "unknown provider"}${reply.model ? ` / ${reply.model}` : ""} · mode: ${type}`
  if (reply.needsKey)
    return "No LLM provider is configured, so this command was not processed. Set XAI_API_KEY, OPENAI_API_KEY, VENICE_API_KEY or GROQ_API_KEY, or run a local Ollama, then retry."
  return `The model call failed (${reply.error || "unknown error"}), so this command was not processed.`
}

