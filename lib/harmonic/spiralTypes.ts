/**
 * The seven spiral types (EchoThreads 0.3.3 IteraX test plan idea, ported into our code — package not installed):
 * Paradoxical, Ontological, Poetic, Topological, Cognitive, Narrative, Memory.
 * Classifier: rule-based keyword evidence (always), giving a 7-way distribution + confidence. An optional local-LLM
 * label can be stored next to it (labelSource "llm"); phase 1 ships the rules only. "unclassified" when no evidence.
 * USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import { tokens } from "./signals7"

export const SPIRAL_TYPES = ["Paradoxical", "Ontological", "Poetic", "Topological", "Cognitive", "Narrative", "Memory"] as const
export type SpiralType = (typeof SPIRAL_TYPES)[number]

const KW: Record<SpiralType, string[]> = {
  Paradoxical: ["but", "yet", "paradox", "contradiction", "contradict", "both", "neither", "impossible", "although", "however", "despite", "opposite", "irony", "conflict", "tension"],
  Ontological: ["exist", "existence", "being", "identity", "self", "nature", "real", "reality", "essence", "truth", "who", "soul", "consciousness", "meaning", "purpose"],
  Poetic: ["like", "dream", "heart", "light", "dark", "sing", "song", "music", "harmonic", "resonance", "frequency", "beauty", "wave", "echo", "spirit", "glyph", "sigil"],
  Topological: ["map", "network", "graph", "connect", "connected", "layer", "layers", "mesh", "node", "nodes", "structure", "space", "lattice", "topology", "grid", "web", "chain", "route"],
  Cognitive: ["think", "know", "learn", "reason", "logic", "understand", "mind", "decide", "analyze", "model", "train", "brain", "idea", "plan", "solve", "why", "how"],
  Narrative: ["then", "after", "story", "when", "first", "finally", "happened", "journey", "began", "next", "later", "once", "chapter", "told"],
  Memory: ["remember", "recall", "past", "archive", "archives", "before", "history", "forgot", "forget", "memory", "memories", "used", "ago", "old", "previous", "vault"],
}

export type SpiralClass = { spiral: SpiralType | "unclassified"; dist: number[]; confidence: number; evidence: Partial<Record<SpiralType, string[]>>; labelSource: "rules" | "llm" }

export function classifySpiral(text: string): SpiralClass {
  const t = tokens(text)
  const counts = SPIRAL_TYPES.map(() => 0)
  const evidence: Partial<Record<SpiralType, string[]>> = {}
  SPIRAL_TYPES.forEach((s, i) => {
    const kws = new Set(KW[s])
    for (const w of t)
      if (kws.has(w)) {
        counts[i]++
        ;(evidence[s] ??= []).includes(w) || evidence[s]!.push(w)
      }
  })
  const tot = counts.reduce((a, b) => a + b, 0)
  if (!tot) return { spiral: "unclassified", dist: SPIRAL_TYPES.map(() => 0), confidence: 0, evidence, labelSource: "rules" }
  const dist = counts.map((c) => Math.round((c / tot) * 10000) / 10000)
  let best = 0
  for (let i = 1; i < 7; i++) if (counts[i] > counts[best]) best = i
  return { spiral: SPIRAL_TYPES[best], dist, confidence: dist[best], evidence, labelSource: "rules" }
}
