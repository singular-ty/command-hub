/**
 * Companion AI — resolved configuration. Pre-fills sensibly with no keys; reads .env.local values (via process env)
 * when present. Reports only whether a key is present, never its value.
 * Hub-native design (Singular/ty Command Hub); implemented with Grok Bot.
 */
import path from "node:path"

type Env = Record<string, string | undefined>

export const DEFAULT_COMPANION_MODEL = "huihui_ai/qwen3-abliterated:14b"

export interface CompanionConfig {
  name: string
  model: string
  provider: "ollama"
  ollamaUrl: string
  memory: { enabled: true; encrypted: boolean; keySource: "env" | "file" }
  persona: "holistic-twin"
  noThink: boolean
  /** Ollama num_ctx for companion turns (COMPANION_NUM_CTX, default 8192) */
  numCtx: number
  /** `think` value sent to thinking-capable models only (COMPANION_THINK=1 → true; default false) */
  think: boolean
  temperature: number
  maxTokens: number
  timeoutMs: number
  dataDir: string
  sandbox: { url: string; tokenPresent: boolean }
  web: { searxngUrl: string | null }
  devRepo: string
  channel: { tokenPresent: boolean; pinPresent: boolean }
  keys: Record<string, boolean>
}

export function companionDataDir(env: Env = process.env): string {
  // Persistent-volume layout: $COMPANION_STATE_DIR/companion holds spiral.enc / sessions.enc / learned.enc (identity
  // and learned memory survive image rebuilds). COMPANION_DATA_DIR still wins when set explicitly.
  const st = env.COMPANION_STATE_DIR?.trim()
  return env.COMPANION_DATA_DIR?.trim() || (st ? path.join(st, "companion") : path.join(process.cwd(), "local-data", "companion"))
}

export function resolveCompanionConfig(env: Env = process.env): CompanionConfig {
  const model =
    env.COMPANION_MODEL?.trim() ||
    env.HARMONIC_LOCAL_MODEL?.trim() ||
    env.BRAIN_OLLAMA_MODEL?.trim() ||
    env.OLLAMA_MODEL?.trim() ||
    DEFAULT_COMPANION_MODEL
  const has = (k: string) => Boolean(env[k]?.trim())
  return {
    name: env.COMPANION_NAME?.trim() || "Companion",
    model,
    provider: "ollama",
    ollamaUrl: env.OLLAMA_BASE_URL?.trim() || "http://host.docker.internal:11434",
    memory: { enabled: true, encrypted: true, keySource: has("COMPANION_MEMORY_KEY") ? "env" : "file" },
    persona: "holistic-twin",
    noThink: env.COMPANION_NO_THINK !== "0",
    numCtx: Math.min(Math.max(Number(env.COMPANION_NUM_CTX) || 8192, 2048), 131072),
    think: env.COMPANION_THINK === "1",
    temperature: Number(env.COMPANION_TEMPERATURE) > 0 ? Number(env.COMPANION_TEMPERATURE) : 0.7,
    maxTokens: Number(env.COMPANION_MAX_TOKENS) > 0 ? Number(env.COMPANION_MAX_TOKENS) : 900,
    timeoutMs: Number(env.COMPANION_TIMEOUT_MS) > 0 ? Number(env.COMPANION_TIMEOUT_MS) : 180_000,
    dataDir: companionDataDir(env),
    sandbox: { url: env.COMPANION_SANDBOX_URL?.trim() || "http://companion-sandbox:7811", tokenPresent: has("COMPANION_SANDBOX_TOKEN") },
    web: { searxngUrl: env.SEARXNG_URL?.trim() || null },
    devRepo: "/repo (companion dev worktree, mounted into the sandbox)",
    channel: { tokenPresent: has("COMPANION_CHANNEL_TOKEN"), pinPresent: has("COMPANION_PHONE_PIN") },
    keys: {
      HUB_API_TOKEN: has("HUB_API_TOKEN"),
      COMPANION_SANDBOX_TOKEN: has("COMPANION_SANDBOX_TOKEN"),
      COMPANION_CHANNEL_TOKEN: has("COMPANION_CHANNEL_TOKEN"),
      COMPANION_PHONE_PIN: has("COMPANION_PHONE_PIN"),
      COMPANION_MEMORY_KEY: has("COMPANION_MEMORY_KEY"),
      SEARXNG_URL: has("SEARXNG_URL"),
      RUNPOD_API_KEY: has("RUNPOD_API_KEY"),
      ELEVENLABS_API_KEY: has("ELEVENLABS_API_KEY"),
    },
  }
}
