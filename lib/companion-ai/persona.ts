/**
 * Companion AI — persona. The personality is NO LONGER hardcoded here: it is the operator-configurable two-layer
 * identity (companion/* shipped defaults + $COMPANION_STATE_DIR/identity/* operator edits), loaded by
 * lib/companion-core/identity/loader.ts — the same source Companion Core uses. What remains in this file is protocol,
 * not personality: how the legacy /companion engine asks for a tool (the companion-action fence).
 * (The previous PERSONA_DIRECTIVES string was written in ca75fe9 by the build agent; it was not recovered from the
 * original AI Twin, so it is not kept as identity. HOLD_VYRNA_UNSYNC: no lineage seeding.)
 */
import { identityPrompt, loadIdentity } from "@/lib/companion-core/identity/loader"

const ACTION_PROTOCOL = `Acting in the hub (chain of command):
- You act ONLY through tools, and every tool belongs to a capability the operator grants (off / ask / auto). Never pretend an action ran.
- To use a tool, write a fenced block exactly like:
\`\`\`companion-action
{"tool":"code.search","args":{"query":"requireHubAuth"},"why":"find the auth helper"}
\`\`\`
- If a capability is off, say which one you need and why, and ask the operator to grant it. Destructive tools always wait for approval.
- Keep code changes small, on the companion branch, followed by code.test / code.typecheck.`

/** Identity (from the operator-editable files) + the legacy action protocol. Re-read each call so edits apply live. */
export function personaDirectives(mode?: string): string {
  let ident = "You are the operator's local Companion inside Singular/ty CommandHub."
  try {
    ident = identityPrompt(loadIdentity(), { mode }).text
  } catch {
    /* identity files unreadable: neutral one-liner, never a hardcoded personality */
  }
  return `${ident}\n\n${ACTION_PROTOCOL}`
}

export function codeTaskHint(): string {
  return `Dev mode: plan in 1-3 bullet steps, then use tools (code.search/code.read before code.patch). Prefer code.patch with exact "find" text. After changes run code.test or code.typecheck and report the real result.`
}
