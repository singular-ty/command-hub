/**
 * Zod schemas for the /ai-hub engine chat persistence API.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { z } from "zod"

export const ENGINE_ID = z.string().regex(/^[a-z0-9_]{1,32}$/, "bad engine id")
export const CONVERSATION_ID = z.string().uuid()
export const ROLE = z.enum(["user", "assistant"])

export const SEED_MESSAGE = z.object({
  role: ROLE,
  content: z.string().min(1).max(8000),
  meta: z.string().max(200).optional(),
})

export const CREATE_CONVERSATION_BODY = z.object({
  engine: ENGINE_ID,
  title: z.string().trim().min(1).max(120).optional(),
  /** Optional seed so a localStorage-only transcript can be migrated into the server store. */
  messages: z.array(SEED_MESSAGE).max(100).optional(),
})

export const PATCH_CONVERSATION_BODY = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => v.title !== undefined || v.archived !== undefined, { message: "title or archived required" })

export const LIST_QUERY = z.object({
  engine: ENGINE_ID.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  includeArchived: z
    .enum(["0", "1", "true", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
})

export type CreateConversationBody = z.infer<typeof CREATE_CONVERSATION_BODY>