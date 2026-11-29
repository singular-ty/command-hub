// @ts-nocheck — plain ESM (also run by node scripts); covered by vitest
/**
 * MITRE ATT&CK (enterprise) STIX 2.1 bundle → knowledge chunks.
 * Source: https://github.com/mitre/cti (enterprise-attack/enterprise-attack.json, Apache-2.0 / ATT&CK terms of use).
 * Revoked and deprecated objects are skipped. Group/software → technique "uses" relationships are resolved.
 */
export const MITRE_URL = "https://raw.githubusercontent.com/mitre/cti/master/enterprise-attack/enterprise-attack.json"

const extId = (o) => (o.external_references || []).find((r) => r.source_name === "mitre-attack")?.external_id ?? null
const clean = (s) => String(s ?? "").replace(/\(Citation:[^)]*\)/g, "").replace(/\s+\n/g, "\n").trim()

/** @param {any} bundle */
export function mitreToChunks(bundle) {
  const objs = Array.isArray(bundle?.objects) ? bundle.objects : []
  const live = objs.filter((o) => !o.revoked && !o.x_mitre_deprecated)
  const byId = new Map(live.map((o) => [o.id, o]))
  /** @type {Map<string, string[]>} */
  const uses = new Map()
  /** @type {Map<string, string[]>} */
  const mitigates = new Map()
  for (const r of live) {
    if (r.type !== "relationship") continue
    const src = byId.get(r.source_ref)
    const tgt = byId.get(r.target_ref)
    if (!src || !tgt) continue
    if (r.relationship_type === "uses" && tgt.type === "attack-pattern") {
      const k = r.source_ref
      uses.set(k, [...(uses.get(k) ?? []), `${extId(tgt) ?? "?"} ${tgt.name}`])
    }
    if (r.relationship_type === "mitigates" && tgt.type === "attack-pattern") {
      mitigates.set(r.target_ref, [...(mitigates.get(r.target_ref) ?? []), `${extId(src) ?? "?"} ${src.name}`])
    }
  }
  const chunks = []
  const counts = { techniques: 0, groups: 0, software: 0, mitigations: 0, campaigns: 0, tactics: 0 }
  for (const o of live) {
    const id = extId(o)
    if (!id) continue
    if (o.type === "attack-pattern") {
      counts.techniques++
      const tactics = (o.kill_chain_phases || []).map((p) => p.phase_name).join(", ")
      const mit = (mitigates.get(o.id) ?? []).slice(0, 12).join("; ")
      const det = clean(o.x_mitre_detection).slice(0, 1200)
      chunks.push({
        id: `mitre:${id}`,
        pack: "mitre-attack",
        source: `mitre/cti enterprise-attack ${id}`,
        title: `${id} ${o.name} (ATT&CK technique)`,
        text: [`Tactics: ${tactics || "n/a"}. Platforms: ${(o.x_mitre_platforms || []).join(", ")}.`, clean(o.description).slice(0, 2400), det ? `Detection: ${det}` : "", mit ? `Mitigations: ${mit}` : ""].filter(Boolean).join("\n"),
      })
    } else if (o.type === "intrusion-set") {
      counts.groups++
      const u = (uses.get(o.id) ?? []).slice(0, 40).join("; ")
      chunks.push({
        id: `mitre:${id}`,
        pack: "mitre-attack",
        source: `mitre/cti enterprise-attack ${id}`,
        title: `${id} ${o.name} (threat actor group)`,
        text: [`Aliases: ${(o.aliases || []).join(", ")}.`, clean(o.description).slice(0, 2400), u ? `Known techniques: ${u}` : ""].filter(Boolean).join("\n"),
      })
    } else if (o.type === "malware" || o.type === "tool") {
      counts.software++
      const u = (uses.get(o.id) ?? []).slice(0, 25).join("; ")
      chunks.push({
        id: `mitre:${id}`,
        pack: "mitre-attack",
        source: `mitre/cti enterprise-attack ${id}`,
        title: `${id} ${o.name} (${o.type})`,
        text: [clean(o.description).slice(0, 1800), u ? `Techniques: ${u}` : ""].filter(Boolean).join("\n"),
      })
    } else if (o.type === "course-of-action") {
      counts.mitigations++
      chunks.push({ id: `mitre:${id}`, pack: "mitre-attack", source: `mitre/cti enterprise-attack ${id}`, title: `${id} ${o.name} (mitigation)`, text: clean(o.description).slice(0, 1800) })
    } else if (o.type === "campaign") {
      counts.campaigns++
      chunks.push({ id: `mitre:${id}`, pack: "mitre-attack", source: `mitre/cti enterprise-attack ${id}`, title: `${id} ${o.name} (campaign)`, text: clean(o.description).slice(0, 1800) })
    } else if (o.type === "x-mitre-tactic") {
      counts.tactics++
      chunks.push({ id: `mitre:${id}`, pack: "mitre-attack", source: `mitre/cti enterprise-attack ${id}`, title: `${id} ${o.name} (tactic)`, text: clean(o.description) })
    }
  }
  return { chunks, counts, spec: bundle?.spec_version ?? null }
}
