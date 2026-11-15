/**
 * Convert an entity graph (and EchoPulse events) into the hub's existing Kepler
 * dataset shape `{ info, data: { fields, rows } }` consumed by components/maps/kepler-module.tsx.
 * Only entities with a geo reference are placed. Evidence class, geo method and
 * mention count travel with every row; confidence is left blank unless computed.
 * Edge styles follow the brief: OBSERVED solid, DOCUMENTED solid+badge, CORRELATED thin,
 * INFERRED dashed, HYPOTHESIS dotted (and off by default).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { EchoPulseEvent } from "../echopulse/types"
import type { EntityGraph, EvidenceClass } from "./types"

export interface KeplerDataset {
  info: { id: string; label: string; color?: [number, number, number]; evidenceLayer?: EvidenceClass | "mixed"; defaultVisible?: boolean }
  data: { fields: Array<{ name: string; type: "string" | "real" | "integer" | "timestamp" }>; rows: Array<Array<string | number | null>> }
}

export const EDGE_STYLE: Record<EvidenceClass, { stroke: "solid" | "thin" | "dashed" | "dotted"; badge: boolean; opacity: number; defaultVisible: boolean }> = {
  OBSERVED: { stroke: "solid", badge: false, opacity: 1, defaultVisible: true },
  DOCUMENTED: { stroke: "solid", badge: true, opacity: 0.9, defaultVisible: true },
  CORRELATED: { stroke: "thin", badge: false, opacity: 0.6, defaultVisible: true },
  INFERRED: { stroke: "dashed", badge: false, opacity: 0.5, defaultVisible: true },
  HYPOTHESIS: { stroke: "dotted", badge: false, opacity: 0.35, defaultVisible: false },
}

export function graphToKeplerDatasets(graph: EntityGraph, label = "Entity map"): KeplerDataset[] {
  const placed = graph.entities.filter((e) => e.geo)
  const nodes: KeplerDataset = {
    info: { id: `${graph.graphId}-nodes`, label: `${label} — entities`, color: [0, 229, 255], evidenceLayer: "mixed", defaultVisible: true },
    data: {
      fields: [
        { name: "name", type: "string" },
        { name: "type", type: "string" },
        { name: "latitude", type: "real" },
        { name: "longitude", type: "real" },
        { name: "confidence", type: "real" },
        { name: "threat_level", type: "string" },
        { name: "evidence", type: "string" },
        { name: "geo_method", type: "string" },
        { name: "mentions", type: "integer" },
        { name: "entity_id", type: "string" },
      ],
      rows: placed.map((e) => [e.name, e.type, e.geo!.lat, e.geo!.lon, null, "unrated", e.evidenceClass, e.geo!.method, e.mentions.length, e.id]),
    },
  }
  const byId = new Map(graph.entities.map((e) => [e.id, e]))
  const edgeRows = graph.relationships
    .map((r) => [r, byId.get(r.from), byId.get(r.to)] as const)
    .filter(([, a, b]) => a?.geo && b?.geo)
    .map(([r, a, b]) => [a!.name, b!.name, a!.geo!.lat, a!.geo!.lon, b!.geo!.lat, b!.geo!.lon, r.type, r.evidenceClass, EDGE_STYLE[r.evidenceClass].stroke, r.weight, r.candidate ? "candidate" : "stated"])
  const edges: KeplerDataset = {
    info: { id: `${graph.graphId}-edges`, label: `${label} — relationships`, color: [120, 160, 255], evidenceLayer: "mixed", defaultVisible: true },
    data: {
      fields: [
        { name: "from_name", type: "string" },
        { name: "to_name", type: "string" },
        { name: "from_lat", type: "real" },
        { name: "from_lng", type: "real" },
        { name: "to_lat", type: "real" },
        { name: "to_lng", type: "real" },
        { name: "relationship", type: "string" },
        { name: "evidence", type: "string" },
        { name: "stroke", type: "string" },
        { name: "weight", type: "integer" },
        { name: "status", type: "string" },
      ],
      rows: edgeRows,
    },
  }
  return [nodes, edges]
}

/** EchoPulse as a first-class Kepler source: only events / observation points with real coordinates. */
export function echoPulseToKeplerDataset(events: EchoPulseEvent[], label = "EchoPulse observations"): KeplerDataset {
  const rows: KeplerDataset["data"]["rows"] = []
  for (const e of events) {
    if (e.location) rows.push([`${e.type.split(".").slice(1).join(".")} ${e.eventId.slice(3, 11)}`, e.signal.domain, e.location.lat, e.location.lon, null, e.type.endsWith("anomaly.observed") ? "anomaly" : "observation", e.evidence, e.location.origin, e.timestamp, e.provenance.sha256])
    const pts = (e.features as any)?.observationPoints as Array<{ row: number; lat: number; lon: number; timestamp: string | null; origin: string }> | undefined
    if (pts) for (const p of pts) rows.push([`row ${p.row}`, e.signal.domain, p.lat, p.lon, null, "observation", e.evidence, p.origin, p.timestamp, e.provenance.sha256])
  }
  return {
    info: { id: "echopulse-observations", label, color: [255, 180, 0], evidenceLayer: "OBSERVED", defaultVisible: true },
    data: {
      fields: [
        { name: "name", type: "string" },
        { name: "type", type: "string" },
        { name: "latitude", type: "real" },
        { name: "longitude", type: "real" },
        { name: "confidence", type: "real" },
        { name: "threat_level", type: "string" },
        { name: "evidence", type: "string" },
        { name: "geo_method", type: "string" },
        { name: "timestamp", type: "timestamp" },
        { name: "sha256", type: "string" },
      ],
      rows,
    },
  }
}
