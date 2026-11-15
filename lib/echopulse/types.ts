/**
 * EchoPulse — signal-intelligence / network-analysis event types.
 *
 * Evidence classes are kept distinct:
 *   OBSERVED    — computed directly from an ingested artifact (measurement / derived feature)
 *   DOCUMENTED  — stated in a source document, not measured here
 *   CORRELATED  — two or more observations linked by a computed relation
 *   INFERRED    — produced by a model or heuristic over observations
 *   HYPOTHESIS  — an operator or historical claim awaiting evidence
 * Computed results are OBSERVED, never relabeled as HYPOTHESIS. Unknown stays null.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type EvidenceClass = "OBSERVED" | "DOCUMENTED" | "CORRELATED" | "INFERRED" | "HYPOTHESIS"
export const EVIDENCE_CLASSES: EvidenceClass[] = ["OBSERVED", "DOCUMENTED", "CORRELATED", "INFERRED", "HYPOTHESIS"]

export type SignalDomain = "network" | "rf" | "audio" | "telemetry" | "log"

export type ArtifactKind = "pcap" | "pcapng" | "wav" | "sigmf" | "iq-raw" | "csv" | "json" | "log"

export interface ArtifactProvenance {
  artifactId: string
  filename: string
  kind: ArtifactKind
  sha256: string
  bytes: number
  ingestedAt: string
  /** where the file came from, when known (URL, path, operator upload) */
  source: string | null
  parserVersion: string
}

/** A normalized observation produced by ingest; one artifact yields one or more. */
export interface NormalizedRecord {
  timestamp: string | null
  sourceId: string | null
  domain: SignalDomain
  channel: string | null
  frequencyHz: number | null
  protocol: string | null
  location: { lat: number; lon: number; origin: "data-column" | "sigmf-meta" } | null
  provenance: ArtifactProvenance
}

export interface Anomaly {
  index: number
  metric: string
  value: number
  score: number
  method: "robust-mad" | "z-score"
  threshold: number
  timestamp?: string | null
}

export interface EchoPulseEvent {
  type: "echopulse.signal.observed" | "echopulse.anomaly.observed"
  eventId: string
  timestamp: string
  source: { nodeId: string; sourceId: string | null }
  signal: {
    domain: SignalDomain
    frequencyHz: number | null
    protocol: string | null
    channel: string | null
  }
  location: { lat: number; lon: number; origin: string } | null
  features: Record<string, unknown>
  classification: {
    /** "unknown" unless a rule/model produced a label; confidence only when computed */
    label: string
    confidence: number | null
    method: string | null
  }
  evidence: EvidenceClass
  provenance: { artifactId: string; sha256: string; filename: string; source: string | null; parserVersion: string }
  hold: "HOLD_VYRNA_UNSYNC"
  lattice_sync: false
}

export const PARSER_VERSION = "echopulse-0.1.0"
