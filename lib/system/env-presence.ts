/**
 * Presence (boolean only, never values) of allowlisted server env vars.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const ENV_PRESENCE_ALLOWLIST = [
  "GROQ_API_KEY",
  "XAI_API_KEY",
  "OPENAI_API_KEY",
  "VENICE_API_KEY",
  "GOVERNOR_MODE",
  "BLACKFRAME_MODE",
  "REPLAY_APPROVED_ONLY",
  "BLACKFRAME_NODE_ID",
  "LOG_CHANNEL",
  "HUB_API_TOKEN",
  "SECURE_MODE",
  "POSTGRES_URL",
  "NEON_DATABASE_URL",
  "VIRUSTOTAL_API_KEY",
  "ABUSEIPDB_API_KEY",
  "GREYNOISE_API_KEY",
  "OTX_API_KEY",
  "CENSYS_API_ID",
  "SHODAN_API_KEY",
  "BLOB_READ_WRITE_TOKEN",
  "NEXT_PUBLIC_SUPABASE_URL",
] as const

export function envPresence(env: NodeJS.ProcessEnv = process.env): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const k of ENV_PRESENCE_ALLOWLIST) out[k] = typeof env[k] === "string" && env[k]!.length > 0
  return out
}

