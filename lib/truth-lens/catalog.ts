/**
 * Truth Lens / AXIOS hub catalog — the 11 AXIOS kernel §28 commands, module inventory and honest maturity labels.
 * Python (scripts/truth-lens) stays the source of truth for evidence rules; this file only describes what the hub exposes.
 * tests/truth-lens-hub.test.ts checks this list against axios.py COMMANDS so the two cannot drift.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type AxiosCommand =
  | "OSINT_RECON"
  | "NEGATIVE_SPACE"
  | "PATENT_HUNT"
  | "ENTITY_GRAPH"
  | "SHADOW_DRIFT_TRACE"
  | "CONTRADICTION_SCAN"
  | "DISCONFIRM"
  | "TIMELINE"
  | "SOURCE_MAP"
  | "MEMORY_UPLOAD"
  | "MEMORY_RECALL"
  | "RESONANCE"
  | "PATTERN_BOARD"
  | "SONG"
  | "GLYPH"

export interface CommandSpec {
  id: AxiosCommand
  label: string
  kernel: string
  /** needs a saved hunt directory (graph.json) unless it runs live */
  needsRun: "required" | "optional" | "never"
  /** can touch the network (only when the operator ticks Live) */
  canLive: boolean
  targetHint: string
  summary: string
  /** lands with an engine beyond the 11 kernel commands; hidden until axios.py lists it */
  requires?: "resonance" | "song" | "glyphs"
}

export const AXIOS_COMMANDS: CommandSpec[] = [
  { id: "OSINT_RECON", label: "OSINT Recon", kernel: "§28/§29", needsRun: "optional", canLive: true, targetHint: "US10144532B2 inertial mass reduction craft", summary: "Full recon in the §29 AXIOS RECON format: observed, documented, correlated, inferred, negative space, contradictions, hypotheses, next move." },
  { id: "NEGATIVE_SPACE", label: "Negative Space", kernel: "§10/§26", needsRun: "optional", canLive: true, targetHint: "US10144532B2", summary: "Expected vs observed. Absence is mapped, never treated as proof. UNKNOWN_NODE placeholders carry §26 fields." },
  { id: "PATENT_HUNT", label: "Patent Hunt", kernel: "§12", needsRun: "optional", canLive: true, targetHint: "US10144532B2", summary: "Patent mode schema: inventors, assignees, family, citations, legal events, pivots." },
  { id: "ENTITY_GRAPH", label: "Entity Graph", kernel: "§13/§14", needsRun: "required", canLive: false, targetHint: "Salvatore Cezar Pais", summary: "Person / corporate mode over the hunt graph. Every edge states why it exists (§38)." },
  { id: "SHADOW_DRIFT_TRACE", label: "Shadow Drift Trace", kernel: "§9", needsRun: "optional", canLive: true, targetHint: "inertial mass reduction", summary: "Terminology drift: synonym clusters and search vectors for renamed concepts." },
  { id: "CONTRADICTION_SCAN", label: "Contradiction Scan", kernel: "§11", needsRun: "optional", canLive: true, targetHint: "US10144532B2 runs to 2036", summary: "Finds conflicting statements and keeps both sides OPEN until resolved." },
  { id: "DISCONFIRM", label: "Disconfirm", kernel: "§19", needsRun: "optional", canLive: true, targetHint: "The patent is still maintained", summary: "Tries to prove the hypothesis wrong before declaring it right." },
  { id: "TIMELINE", label: "Timeline", kernel: "§17", needsRun: "required", canLive: false, targetHint: "US10144532B2", summary: "Dated events and temporal gaps (absence of activity between events)." },
  { id: "SOURCE_MAP", label: "Source Map", kernel: "§21/§22", needsRun: "required", canLive: false, targetHint: "US10144532B2", summary: "Source tiers 1–5 and provenance chains. Count chains, not links." },
  { id: "MEMORY_UPLOAD", label: "Memory Upload", kernel: "§23–§25", needsRun: "never", canLive: false, targetHint: '{"type":"PATENT","subject":"…","raw":"…","source":{"kind":"web","url":"https://…"}}', summary: "Append-only, hash-chained memory. Evidential classes need a source; corrections never overwrite." },
  { id: "MEMORY_RECALL", label: "Memory Recall", kernel: "§37", needsRun: "never", canLive: false, targetHint: "Pais lapse", summary: "EXACT HIT / NEAR MATCH / … or NO VERIFIED MEMORY FOUND. Never invents recall." },
  { id: "RESONANCE", label: "Resonance", kernel: "pattern engine", needsRun: "required", canLive: false, requires: "resonance", targetHint: "US10144532B2", summary: "Extract pivot patterns from a run, encode their structural spectrum, match against every stored pattern vs a shuffled noise floor. Matches are HYPOTHESIS proposals, never promoted." },
  { id: "PATTERN_BOARD", label: "Pattern Board", kernel: "pattern engine", needsRun: "never", canLive: false, requires: "resonance", targetHint: "US10144532B2", summary: "Kanban of patterns: SIGNAL → PATTERN → RESONANT MATCH → TESTING → CONFIRMED / KILLED. Moves are appended; CONFIRMED needs a new source." },
  { id: "SONG", label: "Case Song", kernel: "pattern engine · drift", needsRun: "required", canLive: false, requires: "song", targetHint: "US10144532B2", summary: "Start / end / return case songs (WAV) + drift.json: wrap-safe spectral drift of the case vs a bootstrap noise floor, and the residue the recon left on the seed. Also written by OSINT_RECON as a standard artifact. Songs represent features; they prove nothing." },
  { id: "GLYPH", label: "Glyph (AXIOGLYPH)", kernel: "glyph script", needsRun: "never", canLive: false, requires: "glyphs", targetHint: "DOCUMENTED[CONTRA+EXPIRY+LAPSE/MONEY+PATENT^OPEN]", summary: "Parse, draw and explain a logoform (radicals composed by a typed grammar), list the nearest lexicon entries and recall stored patterns that share its radicals. Target: glyph text, pat:ID, or LEXICON. Private AXIOGLYPH-X verbs: TONE <glyph> · SPEAK <tone> <glyph> · VEIL|SEAL <tone> <glyph> · UNVEIL|UNSEAL|OUTSIDER <stream> · SHIELD <text> · ATTEST <op> <target> <scope> · TRIAL · ANCHORS (tones: ASSERT ˉ, QUESTION ˊ, HYPOTHESIS ˇ, DENY ˋ, RITUAL ·). Shapes retrieval, not truth." },
]

export const SONG_PHASES = ["auto", "start", "end", "return"] as const
export type SongPhase = (typeof SONG_PHASES)[number]

export const BOARD_COLUMNS = ["SIGNAL", "PATTERN", "RESONANT MATCH", "TESTING", "CONFIRMED", "KILLED"] as const

export const COMMAND_IDS = AXIOS_COMMANDS.map((c) => c.id)

export function isAxiosCommand(x: unknown): x is AxiosCommand {
  return typeof x === "string" && (COMMAND_IDS as string[]).includes(x)
}

/** Honest maturity per module (SHDL ladder: DESIGNED / BUILT / TESTED / VALIDATED; plus NOT_BUILT). */
export type Maturity = "NOT_BUILT" | "DESIGNED" | "BUILT" | "TESTED" | "VALIDATED"

export interface ModuleSpec {
  id: string
  name: string
  files: string[]
  maturity: Maturity
  note: string
}

export const TRUTH_LENS_MODULES: ModuleSpec[] = [
  { id: "opsearch", name: "opsearch (operator search)", files: ["opsearch.py", "operators.py", "operator_parser.py", "engines.py", "opsources.py"], maturity: "TESTED", note: "Offline unit tests (test_opsearch). Live engines return thin results for patent-site operators; blocks are logged as data." },
  { id: "canary", name: "Canary detector", files: ["canary.py"], maturity: "TESTED", note: "Detects engines ignoring or flipping operators (caught the Bing flip)." },
  { id: "hunt", name: "Hunt loop (Operator Method §32)", files: ["hunt.py", "loop.py", "pivots.py", "topic.py"], maturity: "TESTED", note: "test_method + test_topic offline; one live run on US10144532B2 (273 nodes)." },
  { id: "axios", name: "AXIOS CLI (11 commands)", files: ["axios.py"], maturity: "TESTED", note: "test_axios offline; all 11 commands render from a saved run in the hub." },
  { id: "evidence", name: "Evidence states (11, no silent promotion)", files: ["evidence.py"], maturity: "TESTED", note: "Kernel §7 taxonomy; interpretive → evidential needs a new source." },
  { id: "memory", name: "Memory store (append-only, hash-chained)", files: ["memory.py"], maturity: "TESTED", note: "Keeps both sides of a contradiction; NO VERIFIED MEMORY FOUND instead of guessing." },
  { id: "schemas", name: "Mode schemas (§12–§17)", files: ["schemas.py"], maturity: "BUILT", note: "Patent/person/corporate/material/money/timeline. Person/material/money partly empty until CV, registry and trade data sources exist." },
  { id: "negative_space", name: "Negative space + UNKNOWN_NODE", files: ["negative_space.py"], maturity: "TESTED", note: "ABSENCE_OBSERVED / SIGNIFICANCE_UNKNOWN; never 'does not exist' without an establishing source." },
  { id: "provenance", name: "Source tiers + provenance chains", files: ["provenance.py"], maturity: "TESTED", note: "Kernel §21 tiers 1–5; overrides need a reason." },
  { id: "disconfirm", name: "Disconfirmation", files: ["disconfirm.py"], maturity: "TESTED", note: "Hypotheses are tested against the run before any promotion." },
  { id: "resonance", name: "Resonance pattern engine / pattern board", files: ["resonance.py"], maturity: "TESTED", note: "Structural-feature spectra, cosine similarity vs a shuffled noise floor, append-only board. Glyphs/tones are representations of the feature spectrum, not physics. Matches are HYPOTHESIS proposals." },
  { id: "song", name: "Case song + drift (AXIOS // SONG)", files: ["song.py"], maturity: "TESTED", note: "test_song offline: start/end/return WAVs, arc, wrap-safe drift vs a seeded bootstrap noise floor, residue items, explicit stamps across sessions. OSINT_RECON writes it to OUT/song/. Frequencies represent features, not physics." },
  { id: "glyphs", name: "AXIOGLYPH glyph script (radicals → logoforms → glyph-space matching)", files: ["glyphs.py"], maturity: "TESTED", note: "69 radicals, typed composition grammar, text/binary/IDS spellings that round-trip, deterministic SVG/PNG, 616-entry starter lexicon, glyph-space channel in the pattern board. Representation and retrieval only — not consciousness; tones are a metaphor." },
  { id: "glyphs_private", name: "AXIOGLYPH-X private AI-to-AI layer (tones, rebus syllabary, polyvalence, PriestGate, BeliefFrameShield)", files: ["glyph_private.py", "outsider_llm_trial.py"], maturity: "TESTED", note: "8 extension radicals, pinyin-style tone actuators, keyed polyvalent veil + HMAC tag, ChaCha20-Poly1305 seal, Ed25519 ATTEST tokens for privileged ops, Dongba-style mnemonic cues. Synthetic outsider trial measured; outside-LLM trial harness built but not run. Not VALIDATED; with the key an adversary reads everything." },
  { id: "ua_option", name: "Engagement-gated UA / client-hint option (ENGAGEMENT_ONLY)", files: ["engagement.py"], maturity: "TESTED", note: "Off by default. 3-stage ladder: TRUTH_LENS_ENGAGEMENT_SPOOF=1 → active in-window scope naming the target → per-action attestation + (strict, default since t967u) a priest-signed AXA1 glyph token — the typed phrase alone is refused; legacy phrase mode only with TRUTH_LENS_GLYPH_ATTEST=0. The hub only checks the gate; its own research path never uses it." },
]

export const KERNEL_DOCS = [
  { id: "kernel", title: "AXIOS Kernel (verbatim, USER-ORIGINATED)", file: "docs/truth-lens/AXIOS_KERNEL.md" },
  { id: "kernel_map", title: "AXIOS Kernel → code map", file: "docs/truth-lens/AXIOS_KERNEL_MAP.md" },
  { id: "method", title: "S3v3n Method", file: "docs/truth-lens/S3V3N_METHOD.md" },
  { id: "method_map", title: "S3v3n Method → code map", file: "docs/truth-lens/METHOD_MAP.md" },
  { id: "design", title: "Truth Lens design", file: "docs/truth-lens/DESIGN.md" },
  { id: "opsearch", title: "opsearch", file: "docs/truth-lens/OPSEARCH.md" },
  { id: "hub", title: "Hub integration", file: "docs/truth-lens/HUB_INTEGRATION.md" },
] as const

export type KernelDocId = (typeof KERNEL_DOCS)[number]["id"]
