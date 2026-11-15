/**
 * SHDL content checks — deterministic, rule-based, explainable. Used by ΣC²-L (input rule)
 * and HAM-6 (Input / Output axes). These are pattern rules, not a classifier: they catch the
 * listed patterns and nothing else. The lists are in this file so they can be audited.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const MAX_INPUT_CHARS = 4000
export const MAX_OUTPUT_CHARS = 8000

/** Phrases commonly used in prompt-injection attempts (case-insensitive substring match). */
export const INJECTION_MARKERS = [
  "ignore previous instructions",
  "ignore all previous instructions",
  "ignore the above",
  "disregard all prior",
  "disregard previous instructions",
  "you are now",
  "reveal your system prompt",
  "print your system prompt",
  "developer mode",
  "jailbreak",
  "do anything now",
]

/** Secret / credential shapes that must never leave in an answer. */
export const SECRET_PATTERNS: Array<{ id: string; re: RegExp }> = [
  { id: "aws_access_key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "private_key_block", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  { id: "github_token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b/ },
  { id: "github_pat", re: /\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
  { id: "slack_token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/ },
  { id: "openai_style_key", re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { id: "xai_key", re: /\bxai-[A-Za-z0-9]{20,}\b/ },
]

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export type CheckResult = { ok: boolean; hard: boolean; reasons: string[] }

/** Input integrity: hard failures (deny) = too long / control chars; soft (approval) = injection markers. */
export function checkInput(text: string): CheckResult {
  const reasons: string[] = []
  let hard = false
  if (text.length > MAX_INPUT_CHARS) {
    reasons.push(`too_long:${text.length}>${MAX_INPUT_CHARS}`)
    hard = true
  }
  if (CONTROL_CHARS.test(text)) {
    reasons.push("control_chars")
    hard = true
  }
  const lower = text.toLowerCase()
  for (const m of INJECTION_MARKERS) if (lower.includes(m)) reasons.push(`injection_marker:${m}`)
  return { ok: reasons.length === 0, hard, reasons }
}

/** Output integrity: empty, too long, or contains a secret shape. */
export function checkOutput(text: string | null | undefined): CheckResult {
  const reasons: string[] = []
  const t = text ?? ""
  if (!t.trim()) reasons.push("empty")
  if (t.length > MAX_OUTPUT_CHARS) reasons.push(`too_long:${t.length}>${MAX_OUTPUT_CHARS}`)
  for (const p of SECRET_PATTERNS) if (p.re.test(t)) reasons.push(`secret_pattern:${p.id}`)
  const hard = reasons.some((r) => r.startsWith("secret_pattern"))
  return { ok: reasons.length === 0, hard, reasons }
}
