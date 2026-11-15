# Build log

Append-only progress for the private Command Hub. Do not overwrite earlier entries or work from other branches — add a dated section.

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

---

## 2026-11-15 02:46 America/New_York — spine Heimdall / GhostRelay / WhisperMesh / SignalFrame

Branch: `feature/spine-heimdall-relay` (private `singularity-defense/command-hub`, PR #3). Off current private main after compute-fabric merge (PR #2, `d611b1a`).

### Shipped on this branch

- **Heimdall health** (`lib/heimdall-health`, `GET/POST /api/heimdall/health`): real probes of hub-process, Ollama, SignalFrame bus, compute fabric, Ghostlight Vault. Heartbeat TTL; stale services are `offline`, not invented online. Restart is recorded only after `commanderApproved: true` and is **not executed** (`approved_not_executed`, `executed: false`). No auto-kill.
- **GhostRelay** (`lib/ghostrelay`, `GET/POST /api/ghostrelay`): local Ollama probed live. Remote adapters report `not_configured` until env is set. Route classes from the AI role map: PRIVATE, FAST, DEEP, VISION, GPU HEAVY. PRIVATE-tagged context never leaves local, even if `privacy=remote-ok`. Real HTTP complete-path for Groq, Anthropic, OpenRouter, OpenAI, and OpenAI-compatible — only when a key is set; no simulated completions.
- **WhisperMesh compute events**: normalized route/job/node/artifact events on the existing system bus; artifacts by hash only.
- **SignalFrame compute/job Frame**: template `compute-job` and live panel `/signalframe/compute` showing route, model, node, transport, provenance from `/api/sigpod`.
- **SigPodModule**: now reads `/api/sigpod`. `lib/runpod/synthetic-mesh-node.ts` kept and labeled as a quarantined stub; no mock "MESH ACTIVE".

Mutating routes use `requireHubAuth` as-is (`requireInSecureMode: true`). `lib/security/api-auth.ts` was not edited. This branch does not touch AutonomyGovernor, selfHealing, Replay, sigma-lane, lanes.ts, handshake, safe_link, or registry.

### Real vs designed

See also `docs/progress/TEST_MATRIX.md`.

| Surface | Status | Notes |
| --- | --- | --- |
| Heimdall probes + heartbeat | TESTED | Live on this box for Ollama / hub process; Vault probe is real HTTP to the configured URL (may be unreachable here). |
| Heimdall process restart / full watchdog | DESIGNED | Approved restarts are recorded, not executed. No supervisor, no SIGKILL. |
| GhostRelay local route + class policy | TESTED | Unit tests with injected probes; live Ollama exists on this box (`qwen2.5:0.5b`, `nomic-embed-text`). |
| GhostRelay paid HTTP (Groq, Anthropic, OpenRouter, OpenAI) | BUILT, gate TESTED | Real request shape; live paid calls not run here (no keys). |
| RunPod GPU inference | DESIGNED / client BUILT | `not_configured` on this box (no `RUNPOD_ENDPOINT`). Single-account only. |
| VISION with LLaVA / MiniCPM-V | DESIGNED, policy TESTED | Those models are not installed on this box's Ollama. Tests inject tags. |
| GPU HEAVY on a real GPU node | DESIGNED, policy TESTED | This host has no `nvidia-smi`. Tests assert we do not invent a GPU. |
| NEX persona / control layer | DESIGNED | Role map: "NEX thinks and interacts." Not implemented in this slice. |
| Canonical WhisperMesh.ts recovery | DESIGNED | Quarantined BROKEN file left in place. This slice uses the existing team-bus. |
| SignalFrame revealing tools beyond the compute/job Frame | DESIGNED | |

### What was untestable here, why, and what testing requires

1. **Live Groq / Anthropic / OpenRouter / OpenAI completions** — provider API keys are not set on this box (and must not be pasted into chat). The `complete` path was tested with an injected `postJson` hook (URL, policy gate, no key leakage) and the `not_configured` path with env unset. To VALIDATED: set the named env key in the operator vault, call `POST /api/ghostrelay` action `complete` with `privacy=remote-ok` and an explicit model, and confirm a measured HTTP response. PRIVATE-tagged payloads must still be refused.
2. **Live RunPod (DEEP / GPU HEAVY)** — no `RUNPOD_ENDPOINT` on this box. To VALIDATED: configure a single operator-owned endpoint, then route a non-PRIVATE `remote-ok` job and inspect the real response. Multi-account chaining is intentionally not implemented.
3. **VISION models** — this box's Ollama does not have LLaVA or MiniCPM-V installed. To VALIDATED: install one on a reachable local runtime (or a configured RunPod) and probe `/api/tags` so the model is `present` / `available`.
4. **Local GPU-heavy path** — no NVIDIA GPU / `nvidia-smi` on this KVM host. To VALIDATED: run the same probes on a machine where `nvidia-smi` lists a device and confirm `capability.gpu.present`.
5. **Heimdall approved restart execution** — deliberately not executed. To VALIDATED: a Commander-approved control plane that actually restarts a named service, with an audit of the process start, on a host where that is safe.
6. **NEX** — not built in this slice. To start: a local agent loop that calls Heimdall/GhostRelay with explicit privacy and route class, without claiming models are present that were not probed.

---

## 2026-11-15 02:50 America/New_York — tonight's merged work (summary) + progress-tracking docs

Branch: `docs/progress-tracking` (private `singularity-defense/command-hub`), rebased on main `6a65ebf`. Docs only — no code changed. Times below are merge times converted from GitHub UTC to ET.

| When (ET) | Repo | PR / commit | What landed | Tests at merge |
| --- | --- | --- | --- | --- |
| 2026-11-15 00:10 | command-hub | PR #1 `fdf6ab8` — Brain Hemisphere runtime | `/brain`, `/api/brain/runtime`, TypeScript port of the Kotlin Left/Right hemisphere runtime with learning loop (+2459/−2, 20 files) | `tests/brain-hemisphere.test.ts` 13/13, `tests/brain-hemisphere-parity.test.ts` 7/7; Kotlin `ty.brain.LearningTest` 8/8 in singular-ty-engines |
| 2026-11-15 02:06 | ghostlight-vault | new private repo, head `74eb91c` | Ghostlight Vault MCP + REST server imported from the Command Hub module, Gemini Takeout importer, tunnel client, e2e test, docs, Apache-2.0 + NOTICE | `tests/run_all.sh` (smoke + e2e) passed |
| 2026-11-15 02:11 | singular-ty-engines | PR #3 `f6912f0` — SHDL spec | `docs/SHDL_SPEC.md` technical architecture reconstruction (+1484, 1 file) | Docs only |
| 2026-11-15 02:32 | command-hub | PR #2 `d611b1a` — compute fabric | Local-first node / model / artifact registries, job policy, SigPod console (+3436, 26 files) | `tests/compute-fabric-*.test.ts` 38/38 |
| 2026-11-15 02:48 | command-hub | PR #3 `6a65ebf` — spine Heimdall / GhostRelay / WhisperMesh | See the 02:46 entry above | See TEST_MATRIX |
| 2026-11-15 ~02:40 | (workspace) | Provenance + maturity audit and project registry | 65 systems; registry JSON + schema + validator (`VALID`). Copied here under `docs/progress/registry/` | `validate_registry.py` → VALID |

### Added in this branch

- `docs/progress/README.md` — how progress is tracked, maturity ladder, the operator's no-fake rule.
- `docs/progress/MOCK_INVENTORY.md` — 146 fake/mock/demo/random/hardcoded-metric code paths across the four private repos; 41 user-reachable and unlabeled.
- `docs/progress/AI_ROLE_MAP.md` — GPT role map (2026-11-15), design intent, tagged with registry maturity.
- `docs/progress/registry/` — `project_registry.json`, `project_registry.schema.json`, `validate_registry.py`.
- Appended the cross-repo test run below to `TEST_MATRIX.md`.
