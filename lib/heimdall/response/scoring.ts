/**
 * Hub-side confidence score + Tier A gate (sensor architecture §6.2, thresholds per Christian
 * 2026-11-27). The hub recomputes confidence from the signed event's signals; the sensor's own
 * `confidence` field is recorded but never trusted for the gate.
 */
import type { SensorEvent } from "@/lib/heimdall/sensor/schema"
import type { ResponsePolicy } from "./policy"

const BASE: Record<string, number> = { info: 0, low: 15, medium: 35, high: 55, critical: 70 }

export function distinctSources(e: SensorEvent): string[] {
  return [...new Set([e.source, ...(e.sources ?? [])])].filter((s) => s !== "self")
}

export function computeConfidence(e: SensorEvent): number {
  const a = e.attrs ?? {}
  const n = distinctSources(e).length
  let s = BASE[e.severity] ?? 0
  s += n >= 3 ? 25 : n === 2 ? 15 : 0
  if (e.known_bad) s += 30
  if (a.defender_detection === true) s += 20
  if (a.byovd === true) s += 25
  if (e.tamper) s += 20
  const tc = typeof a.tamper_context === "number" ? a.tamper_context : 0
  s += Math.max(0, Math.min(25, tc))
  if (a.unsigned_user_writable === true) s += a.first_seen === true ? 15 : 10
  if (a.microsoft_expected === true && !e.known_bad) s -= 25
  if (n <= 1 && a.noisy_source === true) s -= 20
  return Math.max(0, Math.min(100, Math.round(s)))
}

export type GateResult = { pass: true; confidence: number } | { pass: false; confidence: number; reason: string }

export function tierAGate(e: SensorEvent, p: ResponsePolicy): GateResult {
  const confidence = computeConfidence(e)
  if (e.category === "heartbeat") return { pass: false, confidence, reason: "heartbeat" }
  if (p.tierA.requireDeterministic && !(e.deterministic === true && typeof e.rule_id === "string" && e.rule_id.length > 0)) {
    return { pass: false, confidence, reason: "not_deterministic_match" }
  }
  if (e.severity === "critical") {
    if (confidence < p.tierA.minConfidenceCritical) return { pass: false, confidence, reason: "below_confidence_threshold" }
  } else if (e.severity === "high") {
    if (confidence < p.tierA.minConfidenceHigh) return { pass: false, confidence, reason: "below_confidence_threshold" }
  } else return { pass: false, confidence, reason: "severity_below_high" }
  const corroborated = distinctSources(e).length >= p.tierA.minSources
  if (!(corroborated || e.known_bad === true || e.tamper === true)) return { pass: false, confidence, reason: "no_corroboration_known_bad_or_tamper" }
  return { pass: true, confidence }
}
