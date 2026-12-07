# Skill pack: EchoNexus Signal Lock (AURORA id `aurora-signal-lock`)

| Field | Value |
|---|---|
| Canonical id | **aurora-signal-lock** (AURORA naming) |
| Alias | **echonexus-signal-lock** (original pack name; still resolves) |
| Display | **EchoNexus Signal Lock** (AI Hub → `/ai/skills`, also the Dev Operator panel) |
| Provenance | **USER/Grok-ORIGINATED** (written by Grok for the operator; installed exactly as written) |
| Status | **IMPLEMENTED** (loaded verbatim from `hub-skills/echonexus-signal-lock/SKILL.md`; the pack folder and SKILL.md wording are unchanged) |
| Token savings | **NOT SHOWN** in the first measurement (2026-12-06, 2 local models, n=1 per case); still unverified as a saving. See below |
| Installer | `scripts/skills/install_echonexus_skill.sh` and `hub-skills/_installers/install_echonexus_skill.sh` (identical, sha256 `d8f88a6db7c7bad48790bff394fb8b1c62d6413bbc175b6fbf873c379d09d8b8`) |
| Installed with | `bash scripts/skills/install_echonexus_skill.sh --path "$PWD/hub-skills"` |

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

### Results, 2026-12-06 ~21:30 PT (local Ollama on the G18, temperature 0, seed 7, num_predict 768, n=1 per case)

| Model | Case | OFF prompt / output | ON prompt / output |
|---|---|---|---|
| dolphin-mistral:7b | compress_long_prompt | 75 / 20 | 1231 / 212 |
| dolphin-mistral:7b | signal_mode_answer | 60 / 12 | 1216 / 16 |
| dolphin-mistral:7b | force_compression_on_code | 50 / 211 | 1206 / 51 |
| hermes3:8b | compress_long_prompt | 70 / 20 | 1011 / 38 |
| hermes3:8b | signal_mode_answer | 53 / 75 | 994 / 23 |
| hermes3:8b | force_compression_on_code | 46 / 58 | 987 / 35 |

Totals: dolphin-mistral OFF 428 → ON 3932 tokens (output +14.8%); hermes3 OFF 322 → ON 3088 (output −37.3%).
Reading: the injected SKILL.md body costs about 940–1160 prompt tokens per call. Output tokens went down in 4 of 6 cases
and up in 2. With these short eval prompts, total tokens rose about 9×. Any net saving would need long outputs where
output compression outweighs the fixed prompt cost; that is not measured yet. Raw files:
`echonexus-signal-lock-measurements.json` (dolphin-mistral) and `echonexus-signal-lock-measurements.hermes3-8b.json`.
