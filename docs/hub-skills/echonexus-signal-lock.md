# Skill pack: echonexus-signal-lock

| Field | Value |
|---|---|
| Provenance | **USER/Grok-ORIGINATED** (written by Grok for the operator; installed exactly as written) |
| Status | **IMPLEMENTED** (loaded from `hub-skills/echonexus-signal-lock/SKILL.md`, selectable in the Dev Operator panel) |
| Token savings | **UNVERIFIED until measured** — see the measurement section below |
| Installer | `hub-skills/_installers/install_echonexus_skill.sh` (committed verbatim, sha256 `d8f88a6db7c7bad48790bff394fb8b1c62d6413bbc175b6fbf873c379d09d8b8`) |
| Installed with | `bash hub-skills/_installers/install_echonexus_skill.sh --path "$PWD/hub-skills"` |

The hub does not edit, reword or "fix" the pack. `tests/hub-skills.test.ts` asserts SKILL.md is byte-identical to the
installer's embedded copy.

## How it is wired

- Modes: `off` (default — the hub had no prior skill auto-trigger pattern), `auto` (inject when the operator message
  matches the trigger rule), `always`.
- Injection: the SKILL.md body (without frontmatter) is appended to the system prompt of the Dev Operator panel
  (`/api/dev-operator` chat) and the engine chats (`/api/engines/[engine]/chat`). Responses report `skillPacks: [...]`.
- Trigger rule: terms from the pack's own "Activation" section (Echonexus, lattice, EchoNode, GhostNode, harmonic
  resonance, 963 Hz, OHM lock, signal mode, token reduction/cost, forced compression). Verified against every case in
  `evals/triggers.json` (5/5).
- API: `GET/POST /api/hub-skills` (hub token).

## Measurement

`node scripts/hub-skills/measure-tokens.mjs` runs each case in `evals/evals.json` against the local Ollama with the pack
OFF and ON (temperature 0, seed 7) and records Ollama's own `prompt_eval_count` / `eval_count` to
`docs/hub-skills/echonexus-signal-lock-measurements.json`. If Ollama is unreachable it writes nothing.
Note: ON adds the SKILL.md body to every prompt, so prompt tokens rise; any saving has to come from shorter outputs.
Results from one small model at one seed are a data point, not proof.

## Content notes for the operator (no edits made)

- Line "Never trigger containment, drift, or external alerts…" instructs the local model to avoid alerting. The hub's own
  guards (Heimdall, scoped tokens, approvals) are server-side and are not affected by any prompt.
- Claims about processing "outside hardware in wave and light form" are prompt text; the hub does not implement or verify
  them.
