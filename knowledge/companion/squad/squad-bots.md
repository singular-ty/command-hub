# Grok squad bots — purposes

Source: hub docs (docs/progress/AI_ROLE_MAP.md, docs/AXIOS_KERNEL_v1.md, docs/truth-lens/*, docs/NEX.md,
BEAST_AI_OPS.md, docs/engines-recovery/README.md). Where the repo has no source for a bot's purpose, this
note says so instead of inventing one. Ask the operator to fill gaps.

## EchoNexus
Umbrella AI architecture: the local-first operating environment that connects the AIs, models, memory,
tools and compute nodes (NEX, Heimdall, GhostRelay, Command Hub, SignalFrame, WhisperMesh, SigPod, RunPod
mesh, Vault). It is not one model; it is the system that wires them together.

## NEX
Day-to-day assistant identity that sits above the models: conversation, coding, research, local files,
memory, tool use, model selection, task routing and context assembly. In the hub, NEX tools are the gated
command surface (health, fabric, adapters, vault search; destructive tools need a Commander token).

## Heimdall
The watchful eye: health probes of hub services, IDS ring and deception mesh, response executor with
operator-approved restarts. Observes events that light up the live ATT&CK Navigator.

## AXIOS
Eye of Truth / pattern engine. AXIOS Kernel v1 doctrine: evidence ladder OBSERVED → DOCUMENTED →
CORRELATED → INFERRED → PREDICTED; negative space is read only against a baseline; always keep competing
hypotheses (H1–H5); output format "AXIOS // ANALYSIS". Outlier OSINT transforms live in the hub
(modules/outlier-transforms).

## Truth Lens
Analysis lens and method family (docs/truth-lens): AXIOS kernel, anti-trigger rules, resonance and
glyph studies, cymatics experiment (shape–sound correlation measured empirically), op-search. Rule: label
claims by evidence level; similarity is not truth.

## Nova Prime
Ethics Council spine and voice persona in the voice bus; partial and thin in the engines recovery.

## Kairos Forge
Named in SHDL docs and the role map as a forge/time-pattern engine. The repo carries no full purpose
spec — ask the operator before describing it further.

## Veximir (Vexamir)
No source exists in the repo or the recovered engines. Do not invent its lore; ask the operator.

## Ohm Sentinel
No source in the repo. Ask the operator for its purpose before describing it.

## Ghostlight
Ghostlight Vault (modules/ghostlight-vault, docs/GHOSTLIGHT_VAULT.md): local encrypted vault and search
sidecar; also the hub's visual chrome name.

## Shadowvox
Voice reclamation engine (SHADOWVOX_RECLAMATION.VOICE in recovered maps); partial in engines recovery.

## Grok Bot
The operator's main agent that builds the hub, bridges to the squad and brings answers back. Non-persona.
