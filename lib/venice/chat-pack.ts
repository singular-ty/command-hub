/**
 * Assemble Venice chat messages with an optional local character-pack digest
 * as the first system message. Disk packs only — not live on Venice.ai cloud.
 * Pulse is bayed: this never auto-runs VENICE_PULSE_SCRIPT or claims ekV8PiO memory.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { HOLD, isSafeSlug, readPackDigest, resolveCharacterPackId } from "@/lib/venice/characters"
import {
  PACK_DIGEST_MAX,
  DEFAULT_CHAT_MAX_TOKENS,
  CHAT_MAX_TOKENS_CAP,
  CONTINUITY_MAX,
} from "@/lib/venice/chat-pack-constants"

export {
  PACK_DIGEST_MAX,
  DEFAULT_CHAT_MAX_TOKENS,
  CHAT_MAX_TOKENS_CAP,
  CONTINUITY_MAX,
} from "@/lib/venice/chat-pack-constants"

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string }

export type AssembleOk = {
  ok: true
  messages: ChatMessage[]
  pack: string | null
  packFile: string | null
  digestTruncated: boolean
  digestChars: number
  continuityAttached: boolean
  hold: typeof HOLD
  lattice_sync: false
}

export type AssembleErr = {
  ok: false
  error: string
  status: number
  hold: typeof HOLD
  lattice_sync: false
}

export function resolveChatMaxTokens(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.min(Math.floor(raw), CHAT_MAX_TOKENS_CAP)
  }
  return DEFAULT_CHAT_MAX_TOKENS
}

function packSystemPrefix(id: string, file: string, truncated: boolean): string {
  const trunc = truncated ? `\nDigest truncated to first ${PACK_DIGEST_MAX} characters.` : ""
  return [
    `[LOCAL PACK · ${id}]`,
    `Adopt the persona in the digest below for this conversation.`,
    `This system prompt is loaded from Command Hub disk pack data/venice-characters/${id}/${file}.`,
    `It is a LOCAL PACK, not a live Venice.ai marketplace / ekV8PiO character, and has no persistent cloud memory.`,
    `Do not invent live ekV8PiO memory. Pulse is bayed — not auto.`,
    `${HOLD} · lattice_sync: false.${trunc}`,
    "",
    "---",
    "",
  ].join("\n")
}

/**
 * Prepend a local pack digest (and optional Operator continuity) as system
 * messages. No pack id → no fabricated pack system prompt. Client-supplied
 * messages (including any system turns) are appended after the pack head.
 */
export function assembleVeniceChatMessages(opts: {
  messages: ChatMessage[]
  pack?: string | null
  continuity?: string | null
}): AssembleOk | AssembleErr {
  const packRaw = typeof opts.pack === "string" ? opts.pack.trim() : ""
  let packId: string | null = null
  if (packRaw && packRaw.toLowerCase() !== "none") {
    packId = resolveCharacterPackId(packRaw)
    if (!packId) {
      if (!isSafeSlug(packRaw)) {
        return { ok: false, error: "invalid pack id", status: 400, hold: HOLD, lattice_sync: false }
      }
      return { ok: false, error: "pack not found", status: 404, hold: HOLD, lattice_sync: false }
    }
  }

  const head: ChatMessage[] = []
  let packFile: string | null = null
  let digestTruncated = false
  let digestChars = 0

  if (packId) {
    if (!isSafeSlug(packId)) {
      return { ok: false, error: "invalid pack id", status: 400, hold: HOLD, lattice_sync: false }
    }
    const digest = readPackDigest(packId)
    if (!digest.ok) {
      return { ok: false, error: digest.error, status: 404, hold: HOLD, lattice_sync: false }
    }
    digestTruncated = digest.content.length > PACK_DIGEST_MAX
    const body = digestTruncated ? digest.content.slice(0, PACK_DIGEST_MAX) : digest.content
    digestChars = body.length
    packFile = digest.file
    head.push({
      role: "system",
      content: packSystemPrefix(packId, digest.file, digestTruncated) + body,
    })
  }

  const continuity = typeof opts.continuity === "string" ? opts.continuity.trim() : ""
  let continuityAttached = false
  if (continuity) {
    continuityAttached = true
    head.push({
      role: "system",
      content: `[Operator continuity — local only, not a Venice.ai pulse]\n${continuity.slice(0, CONTINUITY_MAX)}`,
    })
  }

  return {
    ok: true,
    messages: [...head, ...opts.messages],
    pack: packId,
    packFile,
    digestTruncated,
    digestChars,
    continuityAttached,
    hold: HOLD,
    lattice_sync: false,
  }
}
