/**
 * Hands-free browser speech → hub route map (CLIENT-ONLY).
 * Phase 4 · HOLD_VYRNA_UNSYNC · lattice_sync: false
 */

export type HandsFreeCommand = {
  id: string
  phrases: string[]
  href: string
  label: string
}

/** Canonical cheat-sheet + matcher phrases (lowercase). */
export const HANDSFREE_COMMANDS: HandsFreeCommand[] = [
  {
    id: "reclaim",
    phrases: ["open reclaim", "go to reclaim", "open heimdall", "open heimdallr"],
    href: "/ops/heimdall?tab=reclaim",
    label: "Reclaim / Heimdallr",
  },
  {
    id: "venice",
    phrases: ["open venice", "go to venice"],
    href: "/ai/venice",
    label: "Venice",
  },
  {
    id: "music",
    phrases: ["open music", "go to music", "open music hub"],
    href: "/ai/sound?tab=music",
    label: "Music Hub",
  },
  {
    id: "triadic",
    phrases: ["open triadic", "go to triadic", "open local ai"],
    href: "/ai/triadic",
    label: "Triadic Local AI",
  },
  {
    id: "signalframe",
    phrases: ["open signalframe", "go to signalframe", "open signal frame", "open whisper"],
    href: "/signal/frame",
    label: "SignalFrame",
  },
  {
    id: "voice",
    phrases: ["open voice", "go to voice", "open voice bus"],
    href: "/ai/voice?tab=bus",
    label: "Voice Bus",
  },
  {
    id: "privacy",
    phrases: ["open privacy", "go to privacy", "open privacy fortress"],
    href: "/vault/privacy",
    label: "Privacy Fortress",
  },
  {
    id: "mesh",
    phrases: ["open mesh", "go to mesh"],
    href: "/ops/mesh",
    label: "Mesh",
  },
  {
    id: "soundcheck",
    phrases: ["open soundcheck", "go to soundcheck", "open sound check"],
    href: "/ai/sound?tab=soundcheck",
    label: "SoundCheck",
  },
  {
    id: "twin",
    phrases: ["open twin", "go to twin", "open operator twin"],
    href: "/ai/assistant",
    label: "Operator Assistant",
  },
  {
    id: "command-hub",
    phrases: ["open command hub", "go to command hub", "open hub"],
    href: "/overview?tab=command",
    label: "Command Hub",
  },
  {
    id: "db-search",
    phrases: ["open db search", "go to db search", "open database search", "open json search", "open sql console"],
    href: "/intel/db-search",
    label: "DB Search Suite",
  },
  {
    id: "connector-mesh",
    phrases: ["open connectors", "open connector mesh", "show connectors", "connector status"],
    href: "/intel/graph?view=connectors",
    label: "Connector Mesh",
  },
  {
    id: "person-recon",
    phrases: ["open person recon", "open place recon", "open geo recon", "open username recon"],
    href: "/offsec/person-recon",
    label: "Person & Place Recon",
  },
  {
    id: "intel-timeline",
    phrases: ["open timeline", "open intel timeline", "show timeline"],
    href: "/intel/graph?view=timeline",
    label: "Intel Timeline",
  },
  {
    id: "intel-identities",
    phrases: ["open identities", "show identity candidates", "breach to identity"],
    href: "/intel/graph?view=identities",
    label: "Identity candidates",
  },
  {
    id: "intel-graph",
    phrases: ["open intel graph", "go to intel graph", "open graph", "open kanban", "open data web"],
    href: "/intel/graph",
    label: "Intel Graph",
  },
  {
    id: "handsfree",
    phrases: ["open handsfree", "open hands free", "go to handsfree"],
    href: "/ai/voice?tab=handsfree",
    label: "Hands-free (self)",
  },
]

/** Normalize spoken text for matching. */
export function normalizeSpeech(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Match a final transcript chunk to a nav command.
 * Prefers longest phrase match; returns null if none.
 */
export function matchHandsFreeCommand(raw: string): HandsFreeCommand | null {
  const text = normalizeSpeech(raw)
  if (!text) return null
  let best: HandsFreeCommand | null = null
  let bestLen = 0
  for (const cmd of HANDSFREE_COMMANDS) {
    for (const phrase of cmd.phrases) {
      if (text.includes(phrase) && phrase.length > bestLen) {
        best = cmd
        bestLen = phrase.length
      }
    }
  }
  return best
}

export const COMMAND_CHEATSHEET = HANDSFREE_COMMANDS.map((c) => ({
  say: c.phrases[0],
  href: c.href,
  label: c.label,
}))
