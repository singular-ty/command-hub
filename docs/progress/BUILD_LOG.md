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

---

## 2026-11-15 02:50 America/New_York — SHDL runtime phases 1-4 + blue-team fixes F1-F10

Branch: `feature/shdl-runtime` (private `singularity-defense/command-hub`). Merged current private main (`6a65ebf`, after PR #2 and PR #3) in. Engines fix F8 is a separate PR: `singularity-defense/singular-ty-engines#4` (`d719a96`).

### Shipped on this branch

- **Blue-team fixes first, each with a test that failed before the fix** (`/workspace/reviews/shdl_blue_team_review.md`):
  F1 `e81b9cc` AutonomyGovernor deterministic, deny-by-default, Commander token · F2 `5c13faf` self-healing Governor ignores client `approved:true` · F3 `472a8f4` replay before heal, server-side heal gate bound to the patch hash · F4 `dbe00f3` `/api/sigma-lane` auth + memory provenance · F5 `c02ae07` setLane keeps drift · F6 `8f140e5` (+`b0b56b7`) handshake auth, script SHA-256 pin, env allowlist, single flight · F7 `2852e8d` `requireHubAuth` fails closed (`HUB_OPEN_LAB=1` opt-in, never for secure-mode surfaces) · F9 `3703f4b` marketplace install/enable gated on a verified registry · F10 `fc31d3b` deterministic drift analysis. Base: `d8221c0` HMAC Commander token (`COMMANDER_TOKEN_SECRET`).
- **SHDL** (`lib/shdl/**`, `/api/shdl/*`, `/shdl`): C³-L lanes + measured embedding drift + re-centering; ΣC²-L allow/deny/require-approval with a hash-bound single-use approval queue; HAM-6 from six real hub signals; FDCE detect → isolate → reload anchors → recheck → release/hold; C³-L λ-tier optical ingest (schema + payload hash). All brain asks go through the existing brain-hemisphere runtime singleton. Spec → code map: `docs/SHDL_RUNTIME.md`.

### Behavior changes operators will notice

- A hub with no `HUB_API_TOKEN` now **denies** API calls (was: allow). Set the token, or `HUB_OPEN_LAB=1` for a local lab (ignored when `SECURE_MODE` is on and for secure-mode surfaces).
- `/api/engines/heimdall/handshake` needs the hub token and refuses to spawn until `HEIMDALL_HANDSHAKE_SHA256` pins `run_heimdall.py`.
- Self-healing heal needs a passed replay of the same patch and a Commander token (`POST /api/commander/token`, needs `COMMANDER_TOKEN_SECRET`).
- Marketplace install/enable refuses while the bundled registry signature is invalid (it currently is — see below).

### Real vs designed

| Surface | Status | Notes |
| --- | --- | --- |
| C³-L lanes / drift / recenter | TESTED | Live on this box with `nomic-embed-text`: spread 0.23, in-lane 0.27, off-lane 0.53/0.54 → detected. |
| ΣC²-L + approval queue | TESTED | Deterministic rules R1-R8; no randomness. |
| HAM-6 | TESTED | Live dev-server run: 5 of 6 axes measured after 3 asks (G needs a calibrated lane). |
| FDCE | TESTED | State machine + incidents; corrective context returned, not injected into the model prompt. |
| `/api/shdl/*` | TESTED | Route tests + live dev-server smoke (401 without token; 3 live asks answered by `qwen2.5:0.5b` TOKEN_FALLBACK). |
| `/shdl` page | BUILT | Type-checked; served 200 on the dev server; no browser E2E. |
| λ-tier optical ingest | BUILT, TESTED with FIXTURES only | Source `not_measured`; fixtures labeled `FIXTURE`; live engine rejects `fixture:true`. |
| λ-tier hardware, Photon-Qudit, RFTL, harmonic encryption, WhisperMesh transport | DESIGNED | |
| Bundled registry signature | BROKEN (pre-existing) | Gate is TESTED; re-sign pending the operator key. |

### What was untestable here, why, and what testing requires

1. **Optical drift from a real sensor** — no Phase 9 breadboard. Needs lasers/LEDs, interferometer, PD1/PD2 via ADS1115, AS7341 or C12880MA spectrometer, Teensy, and `controller_outline.py` (never run) posting a non-fixture message to `POST /api/shdl/optical`. The controller must not emit integral floats (`532.0`) under the Python-style hash, or should switch to the compact canonical form.
2. **Cloud model mode (`BRAIN_MODEL_MODE=cloud`)** — no provider keys on this box. Needs a key in the operator vault and a live `/api/shdl/ask` to confirm ΣC²-L `model.cloud` gating and HAM-6 R.
3. **Registry re-sign (F9 completion)** — needs the operator private key at `local-data/registry-signing-key.pem` and `node scripts/sign-registry.mjs`; then `tests/registry-index.test.ts` turns green and installs unblock.
4. **F6 production pin** — needs the operator to set `HEIMDALL_HANDSHAKE_SHA256` to the reviewed `run_heimdall.py` hash on the deploy host and run a real handshake.
5. **/shdl in a browser** — needs a Playwright/browser pass against a running hub with a token.
6. **Cross-process safe-link replay (F8)** — the nonce cache is per process; needs a persistent nonce store to test CLI-to-CLI replay.
7. **Answer quality** — SHDL measures integrity signals, not correctness. In the live run the 0.5B model described `nmap -sV` wrongly (it is service/version detection), and that answer was learned into the pool. A correctness check is not built.

## 2026-11-15 02:55 America/New_York — VISION install + NEX agent loop

Branch: `feature/spine-nex-vision`, rebased onto private main after PRs #4–#7.

### VISION on this box

- `ollama pull` is blocked. Downloaded official `moondream/moondream2-gguf` from Hugging Face: mmproj F16 and text F16. SHA-256 matched the published LFS oids.
- Text GGUF quantized on this host with `llama-quantize` to Q4_K_M; SHA-256 computed after quantization (`281794214ce6044b5a3572e9b4e5176398dd8c9f2b2d7f99e2bf2ad44d9c4cea`).
- `ollama create moondream2` with `docs/vision/Modelfile.moondream2`. `ollama show` reports vision + 1.4B Q4_K_M.
- Fabric probe marks `moondream2` present / available / vision.
- Live `/api/chat` image description (fixture `tests/fixtures/vision-red-square-blue-bar.png`): first measured sentence was “A white square with a red border is centered against a white background, creating a striking contrast.” (blue bar not named). A later re-run after rebase returned “A white and blue calendar with a red square in the center.” (white, blue, and red named). Wording varies; both are measured.
- An earlier Modelfile without the `Answer:` template returned an empty completion; that is documented, not hidden.

### NEX agent loop

- `lib/nex`: context (brain-hemisphere pool + Ghostlight Vault when available), route-class picker, tool gate (`requireHubAuth` on the API; destructive tools need a verified Commander token bound to the action and target `autonomy`; read-only tools go through `authorize("read")`; a client `approved: true` is not accepted), live Ollama client only in runtime, transcript + WhisperMesh + provenance. Tokens are not written into the transcript (`commanderTokenPresent` only).
- `/nex` and `GET/POST /api/nex`.
- After rebasing onto main (PRs #4–#7, including F1–F10), the tool gate uses the deterministic AutonomyGovernor and Commander token verifier as-is. Those security-fix files were not edited.

### Untestable / further validation

- Vault-backed context: Ghostlight Vault is not required to be up on this box; tests cover the unavailable path. To VALIDATED: run a turn against a live vault with known ingested text and confirm the excerpt appears.
- A populated brain-hemisphere pool on this host: unit tests inject a pool. To VALIDATED: a turn against the operator's real `pool.json`.
- Live DEEP/GPU-heavy/RunPod and paid remotes: still no endpoint/keys here (same as the prior slice).
- Vision accuracy: moondream2 named white and red, wording varies between runs (one probe missed the blue bar). Further fixtures would better bound accuracy; that is model quality, not install fraud.

## 2026-11-15 03:10 America/New_York — Browser e2e for spine pages

Branch: `test/e2e-pages` off private main (`de650c8`, after PR #8).

- Added headless Playwright Chromium tests and `npm run test:e2e` (`scripts/test-e2e.sh`, `docs/E2E.md`). The script starts **this checkout** on port 3100 with a run-scoped `HUB_API_TOKEN` (value not printed), isolates fabric / NEX / brain / bus data under `test-results/e2e-data/`, pre-warms local Ollama, and does not reuse an unrelated hub that may already be on port 3000.
- Tests assert rendered values against live `/api` responses: `/brain`, `/shdl`, `/sigpod`, `/signalframe/compute`, `/nex`. Unauthenticated privileged calls return 401. Screenshots are saved under `test-results/screenshots/` and are gitignored (not committed).
- `/glyphsnap` is not on main; the spec skips on 404 and does not touch in-flight glyphsnap files. `fix/real-data-sweep` and `feature/echopulse-kepler` files were not edited.
- Latest run on this box: **9 passed, 1 skipped, 0 failed**. A live NEX turn produced a non-empty local-model reply and a `routed_local` trace that the `/nex` page rendered. `/sigpod` showed probed `hub-local` values matching the API (including present models).
- `tsc --noEmit`: same 5 pre-existing errors, 0 new. E2E is not added to the required GitHub Actions job (no Ollama there).

---

## 2026-11-15 03:45 America/New_York — real-data sweep (MOCK_INVENTORY user-reachable fakes)

Branch: `fix/real-data-sweep` (private `singularity-defense/command-hub`), rebased on private main `f314198` (after PRs #4, #6, #7, #8, #9, #10). One fix per commit; 42 commits (including the GlyphSnap sidebar link and this docs commit). Standing rule applied: no fake, mock or demo values shown as real. Where there is no real source, the UI shows NOT MEASURED, an empty state, or what is needed to connect one.

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Counts (from `docs/progress/MOCK_INVENTORY.md`, generated 02:49 ET)

| Bucket | Before | After |
| --- | --- | --- |
| User-reachable, unlabeled / label-needed | 41 | 0 |
| — fixed on this branch | — | 39 |
| — already fixed upstream by PR #4 (F3/F10: `lib/selfHealing/AgentCore.ts`, `Replay.ts`) | — | 2 |
| User-reachable, labeled stub/demo (left labeled) | 10 | 10 (needs listed in TEST_MATRIX) |
| Not reachable from any page/route | 95 | 95 (not touched) |

### Top 5 (done first)

1. **Home dashboard** (`app/page.tsx`): polls `/api/live/sys` (5 s) plus `/api/heimdall/health` and `/api/audit/timeline` (30 s). New `cpu.instantPct` (interval delta) in `lib/live/sys.ts`. Mapping in `lib/dashboard/home-live.ts`.
2. **Phone suite battery** (`hooks/useRealPhoneSuite.ts`): calls the real adb routes (`/api/adb/devices`, `/api/adb/[deviceId]/battery`, …) via `lib/phonesuite/real-adb-client.ts`. No adb or device → the route's error is shown.
3. **SIGINT** (`app/intelligence/sigint/page.tsx`): new `GET /api/sigint/spectrum` runs one `rtl_power` sweep (argv only, clamped freq range) via `lib/live/rtlsdr.ts`; with no receiver it says "No receiver attached" and what is needed (RTL-SDR dongle + `rtl-sdr` tools).
4. **AI autonomy tests** (`app/ai-autonomy-tests/page.tsx`): `GET/POST /api/ai/autonomy-tests` spawns `vitest --reporter=json` on the autonomy suites and stores runs in `local-data/test-runs` (`lib/testing/autonomy-runs.ts`).
5. **Network map** (`components/terminal/network-map.tsx`): `/api/live/topology` from `/proc/net/dev` rates, `ip -j addr/route/neigh` (fallback `/proc/net/arp`) and IDS detections (`lib/live/topology.ts`), deterministic layout.

### Everything else fixed (one commit each)

- Typecheck: 5 pre-existing `tsc` errors fixed without behavior change (`lib/caller` speaker union, `lib/live/osint.ts` cast, `lib/live/db.ts` return types). `tsc --noEmit` now 0 errors.
- Messages page → `/api/live/messages` + measured byte entropy (`lib/live/message-metrics.ts`); also escapes HTML (XSS fix).
- 3D network visualization → `/api/live/topology`; 3D system health → `/api/live/sys` + topology.
- PhoneSuite: SIP trunks start disconnected and say no SIP client is wired; IMEI shows "not implemented" (canned IMEI removed).
- BeastWagon: telemetry from `/api/live/beastwagon` (gpsd TPV parsing in `lib/live/beastwagon-view.ts`); fields null when absent.
- Resonance EQ: harmonic balance = EQ flatness; other metrics "not measured". Harmonic monitor: real mic FFT on LISTEN.
- Singularity hub COHERENCE, app header and terminal badge: NOT MEASURED.
- IRONMIRROR logs from recorded IDS detections. Command executor: status/network/scan via live panels and `/api/live/recon`; consciousness commands print "not measured". Conscious terminal metrics computed from session input. `useResonance` heartbeat at fixed design amplitude/Hz.
- Leak monitor → `/api/live/leaks` (HIBP catalog, XposedOrNot, HIBP per-account with key). Explorer → `/api/live/fs`. Legacy module loader → new `GET /api/modules/legacy` (`lib/modules/legacy-scan.ts`, real stat/imports/route refs). LiamERD → operator board persisted via `GET/PUT /api/erd` (`local-data/erd/board.json`), empty on fresh install.
- Anti-suppression: safety-override check scans observed text (was a 5% coin flip). Heimdal daemon temporal query: no 0.95 "simulation" claim. v0 bridge: replies from `POST /api/llm/chat` with provider/model attribution, or "no provider configured".
- Signalframe status coherence null; markdown starter doc no 0.87; sigma-lane coherence = 1 − Δt.
- Labeled bases (values unchanged): forecast `confidence_basis`, threat-intel source weights (`lib/threat-intel/source-weights.ts`), CCTV recon-import priors, Sacred Hall design constants (claim status HYPOTHESIS; random field walk removed), curated "wisdom" quotes picked deterministically.
- Kepler page opens with the operator's stored datasets (browser vault); the bundled sample only loads from the existing demo button, now named DEMO / fictional.
- Registry: compute fabric → TESTED; GhostRelay → TESTED per PR #3; Heimdall / WhisperMesh / SignalFrame notes per PR #3 (`validate_registry.py`: VALID).
- Guard: `tests/no-fake-values.test.ts` (34 checks) fails if any removed fake source comes back.

### Not done / limits

- **Push, PR and merge were not done from this run**: neither box `gh` account nor the GitHub connector can see `singularity-defense/command-hub` (404 / not accessible). The branch is local in the shared worktree; push needs the singularity-defense login restored.
- **Module registry signature**: not re-signed (needs the operator's ed25519 private key). Not needed right now — PR #7 fixed it and `tests/registry-index.test.ts` passes; this branch does not touch `lib/modules/registry*`.
- UI-only fixes have guard tests but no DOM/browser test (no jsdom/e2e run for those pages in this sweep). See TEST_MATRIX.

## 2026-11-15 03:45 America/New_York — EchoPulse + Kepler Intelligence Engine + Operation Tumbleweed corpus

Branch: `feature/echopulse-kepler`, rebased onto private main `f314198` (after PRs #8–#10). Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Built

- **EchoPulse** (`lib/echopulse`, `/api/echopulse`, `/echopulse`; see `docs/ECHOPULSE.md`).
  - Ingests pcap/pcapng, WAV, SigMF/raw IQ, telemetry CSV/JSON and logs.
  - DSP features and robust-MAD anomalies, all OBSERVED. Confidence is null unless computed.
  - Location comes only from the artifact itself.
  - The original is stored as a hashed compute-fabric artifact. Events go to the local store, with a metadata-only summary on the existing WhisperMesh team bus (used as-is).
- **Kepler Intelligence Engine** (`lib/kepler-engine`, `/api/kepler-engine`, `/intelligence/kepler/engine`; see `docs/KEPLER_ENGINE.md`).
  - Validated CSV/GeoJSON/JSON ingest.
  - Rules extraction, plus optional grounded local-Ollama extraction labeled INFERRED.
  - Normalize/dedupe, then relationships: DOCUMENTED stated edges and CORRELATED candidates.
  - Offline GeoNames gazetteer; countries and states are never placed.
  - Server store plus IndexedDB cache.
  - Hand-off to AXIOS/Heimdall as compute-fabric jobs, with output stored as INFERRED.
  - Rendering uses the existing `KeplerModule`.
- **Operation Tumbleweed** (`data/tumbleweed`, `scripts/tumbleweed`, `docs/TUMBLEWEED_DOSSIER.md`).
  - `operation-tumbleweed.csv` was **not found** anywhere. The corpus was built from the original website (34 pages with text, 12 empty stubs), 28 research documents and 59 vault conversations.
  - Result: 685 entities, all DOCUMENTED / unverified; 133 stated edges; 500 of 16 796 co-mention candidates; 89 places located.
  - Raw text stays on the box. 31 credential-looking lines were dropped.
  - Patent registry check: 82 of 90 cited numbers exist, 8 do not. Several of the most-cited numbers resolve to unrelated inventions (table in the dossier).
- **Module map**: `docs/progress/HUB_MODULE_MAP.md` has 28 rows: 17 TESTED, 7 BUILT, 1 STUB, 2 MISSING, 1 SUPERSEDED. Its LIVE column refers to the :3000 instance, which serves the public tree.

### Untestable / further validation

1. **Live SDR capture**: there is no radio on this box. It needs a SoapySDR device, a capture adapter writing SigMF, and a known beacon.
2. **RF geolocation**: public captures carry no `core:geolocation`. It needs a capture node that records a GNSS fix.
3. **Protocol dissection**: only port-table labels exist so far. It needs tshark on a node plus parity tests against Wireshark.
4. **Visible map paint in a browser**: the existing CSP `worker-src 'self'` blocks MapLibre's blob worker (pre-existing, not changed here). Allowing `blob:` workers is an operator decision.
5. **Data-Dumps_OperationTumbleweed** (about 6 MB) is not yet ingested.
6. **Patent number vs claimed subject**: matching each against its claim needs per-citation review.


## 2026-11-15 03:54 America/New_York — E2E follow-ups after GlyphSnap (PR #10)

Branch: `fix/e2e-followups`, rebased onto private main `0f7b530` (after PR #11). Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Built

1. **GlyphSnap e2e** enabled on an isolated `GLYPHSNAP_DATA_DIR` (never the operator dataset): empty start; Save writes strokes/PNGs whose SHA-256 matches `meta.json`; Identify returns a fallback-model label and the page states it is not trained on his drawings; Train refuses below the minimum with per-label counts.
2. **`/nex` form** attaches the hub token in memory the same way `/brain` does. The e2e drives a turn through the form (no API seed).
3. **`POST /api/sigpod` `refresh` and `status`** require the hub token because they trigger `fabricSnapshot` probes. `GET /api/sigpod` stays open. A 401 test was added; GET still returns 200.
4. **Harness:** Playwright fills React controlled inputs through the native value setter (plus the React value tracker). Hub logs, datasets, and Playwright output live under `/tmp/hub-e2e-scratch` so `next dev` does not rebuild on every log line (that compile loop was remounting pages mid-test).
5. **`pickLocalModel`:** a text route prefers a text-primary model over a vision model when both are present. Vision remains eligible when it is the only local option or when the caller names it.

### Measured

- `npm run test:e2e` after the rebase: **13 passed, 0 failed, 0 skipped**, 31.2s Playwright (auth 5/5 including `POST /api/sigpod` refresh 401; `/brain`; `/echopulse` and Kepler engine from PR #11, both still passing; `/glyphsnap`; `/nex` form; `/shdl`; `/signalframe/compute`; `/sigpod`).
- `tests/compute-fabric-policy.test.ts`: 11/11, including the new text-vs-vision case.
- `tsc --noEmit`: same 5 pre-existing errors (`lib/caller/demo.ts`, `lib/live/osint.ts`, `tests/live-backends.test.ts` ×3); 0 new.

### Public s3v3nlabs/command-hub — report only, not pushed

Public `origin/main` is `3541ba4` (PR #3 `fix/tsc-typecheck`, 2026-11-15 01:53:22 -0700 ≈ 3:53 AM America/New_York). There is no `/api/sigpod`. Unauthenticated routes that trigger live probes, or more, are still present:

- `GET /api/ai/ops/status` — `probeOllama`
- `GET /api/s3v3n-panel` — `probeOllama`
- `GET /api/compute` (default and `action=health`) — `refreshPoolHealth`
- `POST /api/compute` `action=health` — `refreshPoolHealth` (mutating compute POSTs are authed)
- `GET /api/handsfree/status` — `probeOllama` via `getHandsFreeStatus`
- `POST /api/s3v3n-panel` and `POST /api/triadic/ollama-chat` — more than probes (panel run / Ollama chat)

No public push was made.
---

## 2026-11-15 04:05 America/New_York — Companion Assistant Phase 1

Branch: `feature/companion-assistant` (private `singularity-defense/command-hub`), rebased on main `0f7b530`. Add-only: `/companion` (Device Bridge) is unchanged. The assistant lives at `/companion/assistant`. Full doc: `docs/COMPANION_ASSISTANT.md`.

### Shipped (one concept per commit)

1. **Knowledge index** (`lib/companion-assistant/knowledge.ts`): explains modules only from real repo files. It indexes `modules/*/module.json` (23), `public/registry/modules.json` (5), the `docs/MODULE_STATUS.md` route table (80), `project_registry.json` (65 systems) and `docs/*.md` (44). Answers are verbatim text plus the source path. With no match it refuses to describe.
2. **Consent + local profile** (`consent.ts`): Learn Mode, voice capture and message-text storage all default OFF. Only a literal `true` opts in. Data is stored per user under `local-data/companion-assistant/users/<sha256 prefix>/`; `/forget` deletes it. A corrupt consent file fails closed.
3. **Prediction engine** (`predict.ts`): DFT of hourly activity, trimmed to whole days, giving dominant periods, the share of power in the 24 h-periodic component, and weekly share. A 24 h-harmonic daily profile gives the peak hour and next likely hour. A variable-order Markov model (2→1→0) predicts the next request, with online-measured top-1/top-3 accuracy against a frequency baseline. Below its data thresholds it returns `insufficient_data` instead of numbers.
4. **Intent router** (`router.ts`): explain / command / learn / predict / help / chat. Console verbs map to NEX tools. Unknown verbs go to the NEX gate unchanged.
5. **Turn handler** (`assistant.ts`): commands go through `runNexTool`. Destructive tools need a verified, single-use Commander token. Chat goes through `runNexTurn` (local-only by default) and never returns a canned reply. Activity is recorded only with consent.
6. **API** `GET|POST /api/companion/assistant`: hub auth on every method; fails closed with no token.
7. **UI** `/companion/assistant`: chat, console, browser mic (Voice Bus `useSpeechRecognition` hook, off until pressed), spoken replies (off by default), a Learn Mode consent panel and a measured prediction panel.
8. **Docs**: Phase 1 plus later phases marked DESIGNED: Twilio text/phone line, voice clone/changer, phone guard, and HeimdallOS/custom GrapheneOS unlocking SIM-level access and SIP trunking.

### Live checks on this box (dev server, 2026-11-15 ~03:52 ET)

- `what is SignalFrame?` was answered from `docs/progress/registry/project_registry.json` + `docs/SIGNALFRAME_CONSOLE.md`, with sources cited.
- `/health` → NEX `heimdall_health`: 5 services probed (real). `/purge` → denied: Commander token required.
- Chat → NEX → local Ollama `moondream2:latest` on `hub-local` replied ("Hello, echo nexus!"). NEX's router picked a small vision model because only `moondream2`, `qwen2.5:0.5b`, `nomic-embed-text` are installed.
- Learn Mode: 12 console requests after opt-in. `/predict` computed the daily peak hour 3 (local) and an order-2 next-request prediction `command:list_adapters` p=1.0 (n=3), with measured top-1 81.8% vs 27.3% baseline over 11 steps. Spectrum correctly reported `insufficient_data` (< 48 h span). `forget` deleted the profile.
- Headless Chromium render of `/companion/assistant`: 0 page errors; an explain turn rendered with sources.

### What was untestable here, why, and what testing requires

1. **Browser voice end-to-end**: there's no microphone or Chrome speech service in headless CI. Requires Chrome on a machine with a mic: speak a request and confirm it's sent as a `voice` turn and not recorded without voice consent.
2. **Prediction usefulness on real behavior**: the math is unit-tested on signals with known answers; real usefulness needs 2–3 weeks of opted-in usage, then compare the reported top-1 against the baseline.
3. **Chat quality**: depends on the local model NEX picks. Requires a stronger local text model or a configured remote route (`privacy=remote-ok`).
4. **Destructive commands that execute**: `purge_context` and `heimdall_approve_restart` have no NEX handler yet, so they're denied without a token and report "no handler" with one. Requires implementing the handlers with audit logging.
5. **Per-person identity**: profiles are separated by `x-companion-user` behind the single hub token, which isn't authentication per person. Requires per-user hub accounts or tokens.
6. **Phases 2–4 + HeimdallOS**: DESIGNED only. Requires a Twilio account and number; your own voice samples; a phone agent; and the custom GrapheneOS build plus a SIP provider for SIM-level access and SIP trunking.



## 2026-11-21 08:45 America/New_York — panel real seats (`feature/panel-real-seats`, rebased on main `0baa71e`)

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Built
- Panel seats (Operator Twin, Ollama, AXIOS, Ghostlight Vault, Venice, xAI) route through GhostRelay; seat-to-seat handoffs are logged on the WhisperMesh whisper channel (`lib/s3v3n-panel/seat-bus.ts`, `GET /api/s3v3n-panel/messages`).
- Mock-model fallback removed from `lib/selfHealing/BuildShipHarness.ts` and `lib/selfHealing/S3v3nPanel.ts`. A seat that does not answer reports `unavailable` with what it needs; when no seat answers the panel returns an empty response list and `NO_SEAT_ANSWERED`. Nothing is invented.
- Venice Ghostlight and Twin packs bound to their real sources; ranked character search over real pack data. Browsing Venice's own hosted character catalog is still not built (no public API used here).
- `/test-harness` header renamed from "Simulator" to "live seats".
- Rebase conflict in `lib/compute-fabric/policy.ts` resolved by keeping main's text-primary filter and adding `code` + `multimodal` from this branch.

### Verified (this box)
- `tsc --noEmit`: 0 errors. `npm run build`: pass. No-fake guard: 34/34.
- vitest full run: 572 passed, 4 skipped, 2 live-Ollama tests timed out under parallel CPU load; both files re-run serially: 17/17 passed.

## 2026-11-21 09:10 America/New_York — final no-fake sweep (`fix/no-fake-final`, on main `0bde6df`)

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Operator instruction: "Fix everything fake… Fix everything 100%". This branch has 47 commits, one concept each, and only replaces fake output (add-only).

### Built / fixed
- **Inventoried four:**
  - The PostgresPanel runs real SQL through `/api/live/db` (token required).
  - The Heimdall "reboot" button became a measured re-probe.
  - The environment manager reads `/api/llm/status`.
  - The learning dashboard reads `/api/brain/runtime`.
- **Security:** `GET /api/live/db?sql=` now requires the hub token (it was unauthenticated SQL).
- **New:** `GET /api/system/env-presence` returns booleans for allowlisted server env vars and never returns values.
- **RunPod:** `synthetic-mesh-node` reports NOT_BUILT and invents no counts. The webhook records real receipts only.
- **symtrain:** the dry run records no loss or score. Assimilate takes a real job id.
- **Recon and terminal now hit the real backends:**
  - the recon scanner and `lib/live/recon` (CT-log subdomains are no longer marked active, and an unknown TTL is null);
  - `/terminal` (live shell, `/api/live/sys`, passive recon);
  - the markdown editor (real vault save and import).
- **Broad-scan finds:**
  - PhoneSuite: invented trunks, profiles and IMEI removed.
  - terminal-context: the invented viewer, collaborators and mock API reply removed.
  - Threat intel: the aggregator no longer defaults to 50 (shown as HIGH), and the page and panel are real.
  - OSINT and recruitment no longer list invented people.
  - The integration tester runs real probes.
  - The conscious terminal shows live status and answers through a real model.
  - kepler-node-console, BeastWagon, Shodan error display.
  - The file browser no longer shows invented sizes or times.
  - The intelligence index no longer hardcodes "online".
  - Network status reads `/api/live/net`; network-security and the sidebar no longer hardcode SECURE or 87%.
  - terminal-dashboard plugins, threat-analysis (real IDS events) and secure messages.
- **Guard:** `tests/no-fake-values.test.ts` is extended with a broad reachable-code scan (70 tests).

### Note
The first round of no-fake guard edits was committed together with the `/terminal` commit (`5ae7157`). Later guard edits have their own `test(no-fake)` commits.

## 2026-11-21 10:40 America/New_York — /api/live content-read auth (`fix/live-read-auth`)

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Audit of every `GET /api/live/<module>` read:

| Read | Before | Now |
| --- | --- | --- |
| `vault`/`obsidian` `?read=1` (note body) | open | **hub token** |
| `fs`/`files` `?preview=` (file contents) | open | **hub token** |
| `shell?session=` (session output) | open | **hub token** |
| `messages` (decrypted message bodies) | open | **hub token** (the `/intelligence/messages` page now has a memory-only token field) |
| `reports?name=` (report body) | open | **hub token** |
| `db`/`vault-streams` `?sql=` | token (PR #16) | token |
| `sys`, `net`, `topology`, `firewall-logs`, `threats`, `sigint`, `edr`, `beastwagon`, `health`, `db` overview, vault/fs/report **listings** | open | open (live system facts / names only) |
| `osint`, `recon`, `leaks`, `recruit` (outbound lookups) | open | open — flagged: unauthenticated callers can trigger outbound lookups (quota/abuse), not a content leak; operator decision |

Tests: `tests/live-content-read-auth.test.ts` (15) + `tests/live-db-get-auth.test.ts` (2).

## 2026-11-21 11:00 America/New_York — quarantine of unreachable fakes (`chore/quarantine-legacy-fakes`)

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

- 97 files moved with `git mv` to `legacy/quarantine/<original path>`: 87 fakes and 10 dependents that import a fake. Nothing was deleted. tsc excludes the folder, and 19 stale per-file tsc excludes were dropped because the files moved.
- Reachability: a static import crawl from all 282 app entry files plus root files. None of the moved files is imported by app code, tests or scripts.
- Fixed in place instead of moved:
  - `lib/database/local-config.ts`: key generation used `Math.random` as a fallback; it now uses Web Crypto only.
  - `lib/resonance/weave.ts`: random default Hz, amplitude and phase replaced with fixed documented defaults.
- `tests/quarantine-guard.test.ts` (5 tests):
  - nothing imports from the quarantine (side-effect, `from`, dynamic and relative imports, verified with probe imports);
  - tsconfig excludes the folder;
  - every moved file has a MOCK_INVENTORY row;
  - no fake `Math.random` in live code (IDs or a documented by-design allowlist only).
- MOCK_INVENTORY lists every moved file with its evidence and the real wiring it would need, plus the files reviewed and kept, and why.
## iKy OSINT integration — 2026-11-21 10:50 America/New_York (`feature/iky-osint-integration`)

Requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC: add iKy to the marketplace as a module integration and present it in the hub's look.

### Built
- **License check:** iKy is GPL-3.0. It is integrated by reference + HTTP proxy. No iKy code or assets are vendored; the views are an independent hub-style reimplementation with credit. See `docs/IKY_INTEGRATION.md`.
- **Server client** `lib/offsec/iky/{catalog,client,normalize}.ts`:
  - loopback/LAN-only `IKY_API_URL`;
  - every dispatch sends `dev_mode:false`;
  - tracebacks are stripped;
  - only key-field names are exposed;
  - module allowlist plus selector and task-id validation.
- **Proxy** `app/api/offsec/iky/route.ts`: hub token required on every op, with no open-lab bypass. Dispatch passes the staged legal ladder and is audited.
- **Page** `/offsec/iky` (SuiteShell + legal banner/modal):
  - backend status, with "iKy not running" plus start steps;
  - scope + attestation;
  - module picker showing key/cookie needs;
  - real task polling;
  - graph, profile, timeline + contribution calendar, and data tables drawn in Ghostlight style.
- **Wiring:** sidebar entry, a link from `/offsec/osint`, `modules/iky-osint/module.json`, and the marketplace registry entry `iky-osint`. The registry was re-signed with the operator key and verified against `public/registry/registry.pub`.
- **iKy backend on this box:** `/workspace/tools/iky` @ f223ad5, started by `/workspace/tools/iky-start.sh`.

### Not built / limits
- iKy's own Angular UI is not embedded (GPL-3.0, and hub CSP is `X-Frame-Options: DENY`). Its views are redrawn instead.
- Upstream modules gitlab, sherlock, usersearch, instagram, skype, tinder and fullcontact fail inside iKy at f223ad5. The page shows the real failure.

## 2026-11-21 11:14 America/New_York — Operation Tumbleweed Data-Dumps ingest (`feature/tumbleweed-dumps-ingest`)

Branch off private main `6517d93` (after iKy PR #19). Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Private repo only; nothing pushed to public.

### What shipped

- **`scripts/tumbleweed/ingest_dumps.py`**: reads byte-identical *copies* of `Data-Dumps_OperationTumbleweed` (the ~6 MB OneDrive vault pack). Normalizes UTF-8 / CRLF in memory, redacts credential spans (values never stored), dedupes substantial paragraphs against the prior export and across the six files, parses records (date, source, author/speaker, text, cited patents), and annotates contested wording without rewriting source text (Axiom = contested alias for AXIOS; Shadow Veil = contested wording for Shadow Reclamation). Raw records stay in gitignored `local-data/tumbleweed/`.
- **Corpus rebuild** via `export_sources.py` (prior export sha256 `ec3cb5287ccd1c378812cf68c981916d6ac9efbf5b8b4ff406cb0c9578372a0c`, 5 560 records, 121 sources — exact match to the 2026-11-15 export) + dump ingest (322 unique records) → combined 5 882 records, sha256 `153a409735798c5dc0c6c59142890d08c85d286ac8036d65516cea0dea74bb24`. `build-corpus.ts` now strips `#segment.chunk` as well as `#n` when aggregating sources, so the six dump files count as six sources (127 total). Build pin: 2026-11-21 11:00 EST.
- **Counts after ingest:** 708 entities (43 technology, 165 organization, 137 program, 151 location, 99 patent, 113 person; 95 geocoded); 133 stated edges; 500 of 19 626 co-mention candidates; 14 773 citations.
- **Originals intact:** sha256 of the zip and six files recorded 2026-11-21 11:05 EST and again 11:14 EST; every digest matches. Originals were never written. Locked sums: `data/tumbleweed/DUMP_SHA256SUMS`. Report: `data/tumbleweed/DUMP_INGEST_REPORT.json`.
- **Secrets:** 0 credential spans redacted in the dumps. 1 literary `secret:` line would have been dropped by the older loose regex and was left in place. Prior export still dropped 31 credential-looking lines.
- **Patents:** 9 new numbers entered the entity graph (7 found, 2 not found: US76543210, US98765432). Graph total 89 found / 10 not found of 99. All 50 newly cited dump numbers were looked up: 39 found, 11 not found (`dump-patent-registry-check.csv`). A found result is existence + title only; it does not verify the attached claim.

### Real vs designed

See `docs/progress/TEST_MATRIX.md` and `docs/TUMBLEWEED_DOSSIER.md`.

| Surface | Status | Notes |
| --- | --- | --- |
| Dump ingest (normalize, redact, dedupe, annotations, patents, dates) | TESTED | `scripts/tumbleweed/test_ingest_dumps.py` 9/9, also run from `tests/tumbleweed-dumps-ingest.test.ts` |
| Prior export reproducibility | TESTED | Re-run matched sha256 `ec3cb528…`, 5 560 records, 121 sources, 31 secret lines dropped |
| Corpus rebuild + Kepler load | BUILT | Dataset replaced on this branch; route/e2e tests still assert DOCUMENTED / not OBSERVED and >500 entities |
| Patent registry check for new numbers | TESTED | Live Google Patents lookups on 2026-11-21 |
| Originals unchanged | TESTED | Before/after sha256 identical |

### What was untestable here, why, and what testing requires

- No document-level dates in the dumps (only `[Insert Date]` placeholders). Event dates inside the prose were not used as record dates.
- Matching each patent title to the claim in the source still needs per-citation operator review.
## Launch config — 2026-11-21 11:45 America/New_York (`feature/launch-config`)

Requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Goal: the hub can't come up half-configured again, as it did on 2026-11-21: no token, AI Ops asking for an uninstalled llama3.2, and no GlyphSnap engine paths.

### Built
- **`scripts/hub-start.sh`** (`npm run start:secure` / `start:lab` / `hub:check`):
  - generates `HUB_API_TOKEN` + `COMMANDER_TOKEN_SECRET` into `local-data/secrets/` (0700 dir / 0600 files, Node CSPRNG);
  - refuses (exit 3) on wrong owner or mode, < 32 chars, placeholder, or an env/.env.local value that contradicts the file;
  - secure is the default; open lab is loopback-only (exit 4 otherwise);
  - model: llama3.2 if pulled, else the first pulled chat model (embedding/vision skipped), else unset;
  - SYMTRAIN paths are set only when the checkout/venv exist;
  - requires `.next/BUILD_ID` (exit 5) unless `--build`;
  - `.env.local` is parsed without eval; secrets are never printed.
- **`.env.example`** now lists every env var hub code reads, enforced by `tests/env-example-coverage.test.ts`.
- **`deploy/systemd/command-hub.service`** (user unit; refusal exit codes don't restart-loop), **`docs/LAUNCH.md`**, and README start lines.

### Verified live (this box, port 3161, throwaway data dir; :3140 untouched)
- The launcher generated both secrets and picked `qwen2.5:0.5b` (llama3.2 is not pulled here).
- It found `/workspace/symtrain-real` and `/workspace/symtrain-venv`.
- `next start` came up. `/` returned 200, `/api/live/messages` returned 401 without the token and 200 with it.

### Not built / limits
- Open lab still enforces the hub token, because `api-auth.ts` always requires a configured token. Open lab only relaxes `SECURE_MODE`-gated behaviour. This is documented and intended.
- The systemd unit is a template. It is not installed on this box.

## Sigil channel encoding layer — 2026-11-21 11:58 America/New_York (`feature/sigil-encoding-layer`, stacked on `feature/launch-config`)

Requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. The branch finishes the sigil-harmonic channel whose crypto core sat on `feature/sigil-channel` (f477af2, cherry-picked here, so that branch is superseded).

### Built
- **Crypto core fix:** the WIP imported `@noble/hashes/sha256.js` and `utils.randomPrivateKey`, which don't exist in the pinned `@noble/*` 2.4.0. Its tests had never run. They are fixed and now pass 6/6.
- **Glyph:** a SIGIL2VEC vector as the payload, int8 + scale, with provider and model carried. Embedding is local only.
- **Tone:** chord from glyph chroma, exact 12-TET Hz, interval-set classifier, and Sethares roughness. **music21 10.5.2** runs via `SYMTRAIN_PYTHON` (installed into `/workspace/symtrain-venv` with `uv` today), with an honest "unavailable" otherwise.
- **Cymatic:** Kirchhoff simply supported steel plate eigenmodes, degenerate Chladni pairs, marching-squares nodal lines, time-averaged chord energy, symmetry scores, and sand fraction. All computed.
- **Affect:** labelled "SIMULATED FEELING — computed state, not felt emotion", with `felt: false`. A fixed quality table plus roughness and symmetry; the rule string is returned.
- **SGP1 packet** inside the AEAD payload. The receiver recomputes every layer and flags inconsistent layers.
- **`/api/sigil-channel`:** hub token on every op, no open-lab bypass. Ops: identity.create / encode / seal / open.
- **`/sigil-channel` page:** sidebar entry, Web Audio chord playback, canvas energy map, and SVG nodal lines. Also `SIGIL_CHANNEL_DATA_DIR` isolation in the e2e harness, and `docs/SIGIL_CHANNEL.md`.

### Real vs designed
- The crypto, all encoding layers and the music21 analysis are TESTED.
- Cross-machine / agent-to-agent use is not done yet (VALIDATED pending).
- Forward secrecy covers sender-side compromise only: no ratchet, so a recipient static-key compromise exposes past messages.
- librosa is not used. Nothing analyses recorded audio yet.

## DB Search Suite — 2026-11-21 12:30 America/New_York (`feature/db-search-suite`)

Requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC: real JSON searcher + SQL/database console, shared query API for terminals / WhisperMesh / SignalFrame, marketplace module, no canned data.

### Built
- **JSONPath engine** `lib/db-search/jsonpath.ts`: `$`, `.key`, `[n]`, `[*]`, `[start:end]`, `..key`, `[?(@.k==v)]`, plus text search. No external deps.
- **JSON doc store** `lib/db-search/store.ts`: uploads to `local-data/db-search/json/` (gitignored), sha256, size/count caps.
- **SQL runners** `lib/db-search/sql.ts` + `sql-guard.ts` + `connections.ts`:
  - Postgres via `pg` (`DB_SEARCH_DATABASE_URL` → `DATABASE_URL` → `NEON_DATABASE_URL` → `SUPABASE_DB_URL`).
  - SQLite via `node:sqlite` (`DB_SEARCH_SQLITE_PATH` / `SQLITE_DATABASE_PATH` / existing `local-data/db-search/sqlite/default.db`).
  - Read-only only (SELECT/WITH/EXPLAIN/SHOW/VALUES/safe PRAGMA); mutations and multi-statements blocked.
  - Honest `no_db_configured` when nothing is set.
- **API** (all hub-token gated, `requireInSecureMode: true`):
  - `GET /api/db-search/status`
  - `GET|POST /api/db-search/json` (list/upload/delete/query)
  - `GET|POST /api/db-search/sql`
  - `GET|POST /api/db-search/query` — shared surface for terminals / WhisperMesh / SignalFrame; optional `publish:true` posts a short summary (not raw rows) to the team bus.
- **UI** `/intelligence/db-search` (SuiteShell / Ghostlight): JSON + SQL + Help tabs; never shows canned results.
- **Terminal** `dbsearch` / `dbs` command in `components/terminal/command-executor.tsx` (status/sql/json via the shared API).
- **Hands-free** phrases + sidebar entries (Intelligence, Offsec, Ops).
- **Marketplace** `modules/db-search/module.json` + registry entry `db-search`, re-signed and verified against `public/registry/registry.pub`.

### Not built / limits
- Postgres path is TESTED for the "not configured" / auth / guard paths; a live Postgres query needs an operator-provided URL (shown as needs-config until set).
- Legacy `/json-manager` still has its own canned editor demo and was left untouched; DB Search is the real searcher.


## Singular/ty Intel Graph + Maltego TRX — 2026-11-21 13:00 America/New_York (`feature/intel-graph`)

Requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. The goal is a proprietary native graph as the PRIMARY intel surface (Kanban + 3D data web), fed by the DB Search Suite, OSINT and Tumbleweed, with every source cross-linked, plus real Maltego TRX interop.

### Built
- **`lib/intel-graph/`**
  - model: canonical-key nodes; one node per entity across sources.
  - merge + cross-link: email→domain, url→host, literal mentions.
  - store: `local-data/intel-graph/graph.json`. It starts empty and is never seeded.
  - deterministic 3D layout.
  - importers: Tumbleweed CSVs, DB-search JSON/SQL, OSINT seed, iKy task result.
  - 10 transforms: email/url parse; DNS A/AAAA/MX/NS/SPF/PTR; crt.sh CT; Tumbleweed relations; DB-search matches.
  - Maltego TRX XML parse/build. The parser is dependency-free and rejects DOCTYPE/ENTITY.
- **API** (hub token, fail closed):
  - `/api/intel-graph` (graph plus import/lane/link/transform/clear actions)
  - `/api/intel-graph/transforms`
  - `/api/intel-graph/trx/[transform]` (Maltego TRX: Bearer or `hub.token` transform setting)
  - Every transform run is written to the hash-chained offsec audit log.
- **UI** `/intelligence/graph`:
  - 3D data web (deck.gl OrbitView), Kanban (drag + lane select, saved server-side), table, import panel, Maltego panel, inspector with per-type transforms.
  - Ghostlight SuiteShell.
- **Maltego local-transform bridge:** `scripts/maltego-local-transform.mjs`.
- **Wiring:** sidebar (Intelligence + Offsec), link from the legacy `/offsec/graph`, hands-free phrases, `.env.example` (`INTEL_GRAPH_DATA_DIR`, `INTEL_GRAPH_TUMBLEWEED_DIR`).
- **Marketplace:** `modules/intel-graph/module.json` plus registry entry `intel-graph`, re-signed and verified.

### Live verification (build box, test hub on 127.0.0.1:3161, isolated store)
Live runs gave:
- example.com → 4 A/AAAA (Cloudflare)
- google.com → MX smtp.google.com and SPF include `_spf.google.com`
- cloudflare.com → 5 NS
- 8.8.8.8 → PTR dns.google
- crt.sh for singularitydefense.com → 3 subdomains

Also verified:
- TRX 401 unauthenticated; 200 with the `hub.token` field
- local-transform CLI returns valid Maltego XML
- Playwright e2e passes

**DoH by default:** this box's system DNS is a fake-IP proxy (198.18.0.1 for everything, no TXT/PTR), so transforms default to DNS-over-HTTPS and refuse 198.18.0.0/15 answers.

### Limits
- **Maltego Desktop:** a separately licensed Maltego Technologies product. It was not installed or exercised here. The TRX endpoint and the local-transform bridge are tested over HTTP, but not from inside Maltego.
- **Layout scale:** the 3D layout is O(n²) per iteration with iterations scaled down past 600/1500 nodes, which is fine up to a few thousand nodes. Barnes-Hut is a follow-up.
- **Keyed connectors:** Shodan, Exploit-DB and leak databases arrive in Module 3 on the same transform registry.


## Connector Mesh: Shodan · Exploit-DB · leak databases — 2026-11-21 13:40 America/New_York (`feature/connector-mesh`)

Module 3 of the intel suite, requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Each connector is a transform in the intel-graph registry, so it works in three places: the graph inspector, a one-query fan-out, and Maltego TRX.

### Built
- **`lib/intel-graph/connectors/`**
  - **shodan:** InternetDB (free) plus API host/DNS (`SHODAN_API_KEY`), and an `/api-info` probe.
  - **exploitdb:** the offline `files_exploits.csv` index (the same one searchsploit uses), auto-detected via `EXPLOITDB_PATH`, a `searchsploit` on PATH, `/usr/share/exploitdb`, `/opt/exploitdb` or `local-data/exploitdb`. Falls back to the exploit-db.com JSON search.
  - **leaks:**
    - Free: HIBP domain catalog, XposedOrNot.
    - Keyed: HIBP breachedaccount, DeHashed v2, Leak-Lookup, Intelligence X (search → poll → terminate).
  - **common:** typed upstream errors (key_rejected / no_credits / rate_limited / upstream_unreachable), non-public-IP refusal, and literal env reads.
- **Registry:**
  - `requires` + `cost` + `provider` on each transform.
  - `needs_key` is returned before any network call; HTTP status 503 on the API, an exception on TRX.
  - `related` chains (exploit→CVE, subdomain→A, breach→site); `inputProps` (ports/OS/ASN onto the IP node).
  - New node types: vulnerability, exploit, breach.
- **`lib/intel-graph/fanout.ts`:**
  - One selector → all applicable transforms in parallel → merged + cross-linked.
  - Hop 2 runs only free on-box transforms on new nodes (cap 40), so IP → CVE → exploit chains spend no credits.
  - `includeKeyed:false` avoids spending credits.
- **API:** `POST /api/intel-graph {action:"fanout", selector|id}`; `GET/POST /api/intel-graph/connectors` (states plus free probes; no key material is ever returned).
- **UI** (`/intelligence/graph`):
  - fan-out query bar with a per-transform results table (ok / needs key / error)
  - Connectors tab (state, cost, env, "Test key")
  - inspector "Fan out from this node"; transforms that need a key are disabled with "needs key: X"
  - `?view=connectors` deep link
- **Breach secrets are never imported:** password/hash/salt/secret/… fields are dropped. Only `has_secrets: yes (fields)` is recorded, and co-occurring selectors become linked leads.
- **Install:** `scripts/install-exploitdb.sh` fetches the GPL-2.0 archive at install time into gitignored local-data; it is never vendored.
  - On this box the archive is at `/workspace/tools/exploitdb` (47,182 exploits), with `searchsploit` linked on PATH.
- **Wiring:**
  - `.env.example`: DEHASHED_API_KEY, LEAKLOOKUP_API_KEY, INTELX_API_KEY, INTELX_API_URL, EXPLOITDB_PATH, EXPLOITDB_WEB_FALLBACK
  - sidebar and hands-free phrases
  - marketplace `connector-mesh` (registry re-signed + verified)

### Live verification (test hub 127.0.0.1:3161, no paid keys set)
- **Connectors:** 4 ready (InternetDB, Exploit-DB offline, HIBP catalog, XposedOrNot) and 5 needs-key (Shodan API, HIBP account, DeHashed, Leak-Lookup, IntelX).
- **CVE-2021-41773** → EDB-50383 / EDB-50512. EDB-50512 also covers CVE-2021-42013, and hop 2 found 3 more exploits for that CVE.
- **8.8.8.8** → PTR dns.google + InternetDB hostnames; the keyed rows showed needs_key.
- **adobe.com** → DNS, plus the HIBP catalog "Adobe" breach. crt.sh returned an upstream HTTP 502, reported as an error and not hidden.
- **test@example.com** → 215 XposedOrNot breaches. That result is now capped by the transform limit (default 200) with a message.
- Playwright `connector-mesh.spec.ts` and `intel-graph.spec.ts` both pass.

### Limits
- **Paid connectors:** the request and response shapes follow each provider's docs and are covered by tests, but they were not exercised live because no paid keys are configured. Their needs-key states are tested.
- **DeHashed / Leak-Lookup:** neither offers a free key probe. Searches spend credits or quota, so the UI does not offer "Test key" for them.
- **Dev self-registration gate:** `POST /api/modules` keyword-screens manifest text (`exploit|pwn`). The manifest names Exploit-DB accurately and was not reworded, so install it through the signed registry, which validates the id and permissions.


## Person & Place Recon: lawful FBStalker/GeoStalker successor — 2026-11-21 13:55 America/New_York (`feature/person-recon`)

Module 4 of the intel suite, requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Scope: modern FBStalker/GeoStalker-class recon within today's legal and ToS limits, using public data and official APIs only.

### Built
- **Gate** (`lib/person-recon/gate.ts`), applied to every lookup before any third-party call, with both allows and denials in the hash-chained audit:
  - stage 1 `PERSON_RECON_ENABLED` (off by default)
  - lawful-use acknowledgement plus a named lawful basis (authorized-engagement / subject-consent / self-audit / legal-process)
  - an active, in-window scope that lists the **typed subject exactly**: `username:`, `email:`, `geo:<lat>/<lon>/<radius_m>` (haversine geofence) or `media:*`. The generic ladder's prefix match is too loose for people.
  - attestation
  - `preGate` is audited too, and is used before geocoding an address.
- **Username correlation** (`username.ts`): public profile APIs for GitHub, GitLab, Codeberg, Keybase (signed proofs), Hacker News, DEV, Bluesky, Mastodon webfinger, Docker Hub, Chess.com and Lichess. Reddit is excluded because it needs OAuth. Evidence labels:
  - **proven:** Keybase proof
  - **self-declared:** the profile links it
  - **same-handle:** explicitly *not* proof of the same person
- **socialscan:** `engines.ts` runs it as a separate binary, with an honest not_installed state. iKy (already integrated at `/offsec/iky` with its own ladder) shows its live running / not-running state.
- **Media metadata** (`exif.ts`):
  - a native JPEG APP1/XMP, TIFF (both byte orders) and PNG eXIf/tEXt/iTXt parser: GPS position, altitude, direction, time; capture time + offset; device; serials; people; software
  - exiftool is optional for other formats
  - media is processed in memory; only extracted fields + SHA-256 are kept
- **Place recon** (`geo.ts`):
  - Free: OSM Nominatim (1 req/s policy, identifying UA) and Wikimedia Commons geosearch.
  - Keyed: Flickr (`FLICKR_API_KEY`) and WiGLE (`WIGLE_API_NAME` + `WIGLE_API_TOKEN`), needs_key until configured.
  - Radius is clamped to 10–10,000 m.
- **Intel graph:** `toGraph` merges and cross-links results (source `osint`). Person recon is deliberately **not** a transform, so TRX, Maltego and fan-out cannot reach it ungated.
- **API and UI:**
  - `GET/POST /api/recon/person`
  - `/offsec/person-recon`, with the gate panel and Username / Media / Place / "Why not FBStalker?" tabs
- **Docs:** `docs/person-recon/README.md` and `GRAPH_SEARCH_HISTORY.md`, covering what Graph Search did, its removal (API v2.0 in 2014, the June 2019 pause, Instagram's API retired in 2018), the legal frame (Van Buren, Meta v. Bright Data, hiQ, GDPR/CCPA), and the lawful replacement for each feature.
- **Wiring:** `.env.example`, sidebar, hands-free phrases, and marketplace `person-recon` (perms ui/read/privacy; registry re-signed + verified).

### Live verification (test hub 127.0.0.1:3161, self-audit scope, no Flickr/WiGLE keys)
- **octocat:**
  - Found on GitHub, Keybase, HN, DEV, Bluesky, Mastodon, Chess.com and Lichess. Not found on GitLab, Codeberg or Docker Hub.
  - Keybase `octocat` is a *different* person, whose proofs point to other accounts. The labels attribute those proofs to `keybase:octocat`, and the cross-platform match is only "same-handle", which is why that label exists.
  - socialscan returned per-platform rows (several unknown due to rate limits, shown as unknown).
  - Graph: +40 nodes.
- **51.5007,-0.1246 r=300 m:** Nominatim gave "Big Ben, Bridge Street, Westminster…" and Wikimedia Commons 50 geotagged photos. Flickr and WiGLE showed needs_key. Graph: +66 nodes.
- **Real photo (DSCN0010.jpg):** GPS 43.467448, 11.885127; NIKON COOLPIX P6000; 2008-10-23T14:27:07Z; reverse-geocoded to "Via Madonna Laura, Arezzo".
- **Out-of-scope subject:** 403, audited, with no outbound request.
- Playwright `person-recon.spec.ts` passes.

### Limits
- **Flickr / WiGLE:** request shapes are tested, but they were not exercised live without operator keys.
- **exiftool:** not installed on this box, so the native parser covers JPEG/TIFF/PNG and other formats report not_installed.
- **Not offered by design:** friends/likes/check-ins reconstruction, activity-time profiling, logged-in scraping and per-person location tracking (see GRAPH_SEARCH_HISTORY.md).


## AXIOS Outlier Transforms: CT · passive DNS · favicon · breach→identity · timeline — 2026-11-21 14:15 America/New_York (`feature/outlier-transforms`)

Module 5, the last module of the intel suite, requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Built
- **`lib/intel-graph/connectors/outlier.ts`**, 10 transforms on the shared registry:
  - **Certificates:** crt.sh certificate records with automatic Cert Spotter fallback, plus Cert Spotter direct.
  - **Passive DNS:** mnemonic (free); SecurityTrails, VirusTotal and CIRCL (keyed).
  - **Favicon:** hash computed locally (MurmurHash3 matching Python mmh3, plus MD5/SHA-256), with SSRF refusal on the target and on every redirect. Pivots to Shodan and FOFA (keyed).
  - **RDAP:** domains and IPs.
- **Model:** new node types `certificate` and `fingerprint`.
  - `TransformEntity.linkProps` carries facts about the relationship itself, such as pDNS first/last seen.
  - Chained edges record `anchors` (the queried node), and re-merges union them.
- **`lib/intel-graph/identity.ts`:** breach → identity candidates, attributed per anchor, with corroborated / single-breach labels and a commit step that writes notes.
- **`lib/intel-graph/timeline.ts`:** a single timeline of certificate, DNS, breach, account, capture, registration, document and Wi-Fi dates.
- **API:** `identities` and `timeline` actions on `/api/intel-graph`, plus 8 new connector cards (SecurityTrails has a free key probe).
- **UI:** Timeline and Identities tabs in `/intelligence/graph`, with `?view=` deep links.
- **Wiring:**
  - `.env.example`: CERTSPOTTER_API_KEY, SECURITYTRAILS_API_KEY, CIRCL_PDNS_USER/PASSWORD, FOFA_API_KEY. VIRUSTOTAL_API_KEY and SHODAN_API_KEY were already declared.
  - sidebar and hands-free entries
  - marketplace `outlier-transforms` (registry re-signed + verified)

### Live verification (test hub 127.0.0.1:3161, no paid keys)
- **github.com:**
  - crt.sh **timed out** and Cert Spotter served 66 issuances (graph +93 nodes). This is the fallback path firing for real.
  - mnemonic pDNS: +35 nodes. RDAP: registered 2007-10-09, registrar and nameservers.
  - Favicon hash **1848946384**, identical to Python `mmh3` on the same file.
- **8.8.8.8:** mnemonic pDNS gave 100 domains; RDAP gave GOGL, 8.8.8.0/24.
- **Keyed transforms:** SecurityTrails, VirusTotal, CIRCL, Shodan-favicon and FOFA all returned `needs_key` with no upstream call.
- **Timeline:** 375 events (registration 5, dns 270, certificate 100).
- Playwright `outlier-transforms.spec.ts` passes, and so do `connector-mesh.spec.ts` and `intel-graph.spec.ts` (regression check).

### Bugs found by the tests and fixed
- V8's lenient `new Date("0")` read as the year 2000. Bare short numbers are now rejected in both date parsers, so no invented timeline events.
- FOFA's "[-700] Account Invalid" error now maps to key_rejected.

### Limits
- **Keyed providers:** SecurityTrails, VirusTotal, CIRCL, Shodan search and FOFA follow their documented shapes and are tested, but were not exercised live without keys. Shodan favicon search needs a plan with query credits.
- **Favicon SSRF check:** it resolves via DoH before each request. The fetch itself still resolves independently, so a DNS-rebinding window remains; this is documented.
- **Identity candidates** depend on keyed breach data (DeHashed / Leak-Lookup). With only free connectors the graph has no co-occurrence data, so the tab honestly shows 0 candidates.

---

## Privacy egress: fail-closed gate + real VPN probe (osec3) — 2026-11-22 12:57 America/New_York (`feature/osec3-privacy-egress-failclosed`)

Offsec backlog item osec3, requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Found
- **IP leak:** `privacyFetch` silently sent requests **direct** whenever the privacy route was missing (e.g. `S3V3N_EGRESS_MODE=vpn` with no proxy) or the proxy or `undici` failed. `egressAwareFetch` is used by `/api/venice/chat` and `/api/venice/models`.
- **No VPN state:** `/api/offsec/privacy` only ran `which`, so nothing checked whether a VPN was actually up.

### Built
- **`lib/privacy/egress.ts`** (add-only API; behaviour fixed):
  - `evaluateEgressReadiness` (pure), `getEgressReadiness`, `EgressBlockedError`.
  - `privacyFetch` now fails closed on a blocked route, a proxy error, or a missing undici.
  - Legacy opt-out `S3V3N_EGRESS_ALLOW_DIRECT_FALLBACK=1` (off by default, flagged IP LEAK RISK).
- **`lib/privacy/vpn-probe.ts`:** read-only Proton CLI (v2/v3) and WireGuard probe plus a sysfs interface scan.
  - Reports `connected` only on CLI evidence; interfaces alone are not proof; the exit IP is never returned.
  - The runner is injectable; 15 s cache on the fetch path.
- **`GET /api/offsec/privacy/egress`:** hub-auth gated, no client input.
- **`/offsec/privacy`:** new **Egress gate · fail-closed** panel with honest auth/error states and Proton → hub wiring steps.
- **Docs:** `docs/PRIVACY_EGRESS.md`, the `docs/OFFSEC_SUITE.md` privacy row, and `.env.example` (`S3V3N_EGRESS_ALLOW_DIRECT_FALLBACK`).

### Live verification
- Probe on the build box: `not_installed` (no protonvpn/wg binaries; interfaces docker0/enp0s3/lo). Correct; nothing faked.

### Limits
- A real connected Proton or WireGuard tunnel is **not tested**: no VPN binary or account is on the build box. Proton login stays out of band in the Proton CLI/app; the hub stores no VPN credentials.
- Tor still needs an HTTP→SOCKS bridge in `S3V3N_HTTP_PROXY` (undici has no native SOCKS). Without one, Tor mode now refuses instead of leaking.

---

## Honest WIP lab: driver hooks · leaked-toolkit reference · legal limits · links to real modules (osec4) — 2026-11-22 13:07 America/New_York (`feature/osec4-wip-lab-honest`)

Offsec backlog item osec4, requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Found
- Most osec4 shells already existed on main in `lib/offsec/wip-modules.ts`: spoofer, SIP/dip-trunk, phreaking, cell interception, Kali/ADB, virtualization, LoRa, forensics and RE. They were kept as-is, with no duplication.
- **Missing:** driver hooks, and any reference entry for Shadow Brokers / Kon-Boot.
- **Missing:** legal-limit labels, and links from the shells to the REAL modules that already exist.
- **Bug:** `/api/offsec/tools` never probed 8 Lab binaries (`docker`, `qemu-system-x86_64`, `virsh`, `VBoxManage`, `vagrant`, `rtl_sdr`, `analyzeHeadless`, `rea`), so the Virtualization, SDR and RE cards always showed "not detected".

### Built
- **`LabModule`:** new add-only optional fields `route`, `routeLabel`, `legalLimit` and `referenceOnly`.
- **New entries:**
  - `driver-hooks`: a WIP shell. No driver is built, signed, loaded or bundled.
  - `leaked-toolkits`: **reference only**. Shadow Brokers / MS17-010 history and detection, and Kon-Boot mitigations. Nothing is packaged.
- **Legal limits on the hard-limit cards:** IMEI rewrite (18 U.S.C. § 1029(a)(9)), interception or audio injection (18 U.S.C. § 2511), caller-ID fraud (47 U.S.C. § 227(e)), toll fraud (§ 1343), unauthorized drivers (§ 1030). These are not legal advice.
- **Links to existing modules:** cards now link to Phone Suite, Android Lab, Hardware & RF, Toolkit and the RE Workbench. Native console is not linked because it is not on main.
- **Probe fix:** `labBins()` is now part of `/api/offsec/tools`.
- **`/offsec/lab`:** legal-limit lines, an "Open real module" link, and a REFERENCE ONLY chip.
- **Docs:** `docs/OFFSEC_SUITE.md` WIP section.

### Limits
- These remain honest non-functional shells by design. The hard limits (IMEI rewrite, live interception, packaged leaked exploits) will never ship as working code.
- The probe fix could not be shown with a positive detection on the build box, because none of the 8 binaries are on its PATH. The test proves they are now probed.

---

## Bug bounty engagement interface + OS/browser hook points (osec5) — 2026-11-22 13:20 America/New_York (`feature/osec5-bounty-hooks`)

Offsec backlog item osec5, requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Found
- `/bounty` was a stand-alone draft→review→submitted tracker. It had no link to the engagements DB, no scope, no asset list and no export.
- The OS/browser hooks were text-only WIP cards in the Lab.

### Built
- **`lib/bounty/scope.ts`:** a fail-closed scope matcher. Plain hosts match exactly; `*.` matches subdomains only (not the apex); `!` exclusions win; IPv4 CIDR and exact IPs are supported; URLs reduce to their host.
- **`lib/bounty/store.ts`** (new fields optional, add-only):
  - `engagementId`, `program`, `platform`, `targets`, `scopeVerified`.
  - Out-of-scope or excluded assets are **refused**. Unknown and closed engagements are refused.
  - The legacy title-plus-summary lane is kept and labelled scope-unverified.
- **`lib/bounty/export.ts` + `GET /api/bounty/export`** (hub-auth gated): Markdown/JSON from stored data only, with asset scope status and related engagement findings. Steps to reproduce are marked "not recorded" rather than invented.
- **`/api/bounty` GET** now returns real engagements plus a platform list. The UI shows an engagement picker with live scope, a program/platform/assets form, verified/unverified chips, token-gated .md/.json export, and an honest no-engagements empty state.
- **`lib/offsec/hooks.ts`, `GET /api/offsec/hooks`** (hub-auth gated, no client input) **and `/offsec/hooks`:**
  - Read-only detection: fixed `which` list, kernel BTF, Playwright cache.
  - Statuses: available / not_installed / wip / reference.
  - The hub installs no hooks: hub-side hook points are WIP, BeEF is reference-only, and commands are copy-only. The CDP command binds loopback only.
- The Lab's os-hook and browser-hook cards link to `/offsec/hooks`. Docs updated: `docs/OFFSEC_SUITE.md`, `docs/BOUNTY_DISCLOSURE.md`.

### Live verification (scratch hub 127.0.0.1:3178, SECURE_MODE=1, throwaway token)
- **Engagement setup:** created "Live VDP" (`*.acme.test`, `!admin.acme.test`) with one finding.
- **Scope checks:** the in-scope bounty was accepted with `scopeVerified: true`. `admin.acme.test` and `google.com` were **refused with 400**, naming both assets.
- **Export:** returned 401 without a token. With the token it returned real Markdown with the related "IDOR on orders" finding and an attachment filename.
- **Hooks:** returned 401 without a token. With the token: own-browser-cdp **available** (google-chrome), playwright **available** (chromium-1255); auditd/strace/frida/osquery/bpftrace/firefox not_installed; hub hooks wip; BeEF reference. This matches the box exactly.
- **Pages:** /bounty, /offsec/hooks and /offsec/lab all returned 200. The test data was removed afterwards; `data/` is gitignored.

### Limits
- No submission to a real bug-bounty platform API (HackerOne/Bugcrowd). Export is a file for the operator to submit through the program's official channel.
- Hub-side OS hook and browser extension are WIP placeholders and not functional. eBPF, auditd and Frida hook points could not show "available" on the build box because those tools are not installed.

---

## 2026-11-22 18:46 America/New_York — Truth Lens (feature/truth-lens)

Standalone package at `scripts/truth-lens/` (Apache 2.0, NOTICE, founder credit). Design at `docs/truth-lens/DESIGN.md` (kept in sync with `scripts/truth-lens/docs/DESIGN.md`), sections 1–10. CLI: `truth-lens query "…"` / `truth-lens operators`. Branch is `feature/truth-lens` off private `singularity-defense/command-hub` (`origin/main` 45d7e86). Not pushed to public `s3v3nlabs/command-hub`. Do not touch `/workspace/hub-live-main` or port 3140.

### Shipped on this branch

- Clean-session multi-engine fan-out (`session.py`, `engines.py`): cookies rejected, one fresh compartment per query, fail-closed egress (`direct|vpn|tor|socks|proxy-chain`), `research` vs `tor-browser-uniform` profiles (sameness, not impersonation). Official APIs only for Brave/Bing/Mojeek/Marginalia; Wikipedia `list=search`; OpenAlex works; DDG HTML only when robots allow `/` on `html.duckduckgo.com`; SearXNG only at operator `SEARXNG_URL`.
- Metrics: Jaccard@5/@10/all, extrapolated RBO (p=0.9; residual is unevaluated tail mass), domain diversity, buried-vs-top, heuristic credibility/motive, buried-gem finder, follow-ups, puzzle board, hypothesis ledger, baseline drift.
- Investigation layers §8: motive, ledger, canary/drift (built; longitudinal untested until a second `--baseline` run), polite jitter only (no decoy queries), puzzle board, gems, self-generated questions. On-page ad audits and citation parroting designed only.
- Model-agnostic LLM backends (`none` default, openai-compatible, ollama, venice) and AXIOS Eye of Truth prompt. Core search does not require a model.
- Setup guides `docs/setup/` (Windows/macOS/Linux/Android/iOS, local VM, GCP) with copy-paste AI prompts and honest “cannot fully disable” notes. Not for evading bans.
- Five archetype lenses (`archetypes.py`, prompts under `prompts/archetypes/`). Rule-based comparison always; LLM readings optional and labeled.
- `anchors.py`: FFT feature vectors from a text snapshot, epicycle PNG + chord WAV, Euclidean/cosine (+ optional nomic embedding) drift vs BEFORE. Parent-added `sigil.py` (phi spiral, pi helix, cymatic nodes, Fourier signature) was run for ZERO, SETUP, FANOUT, ARCHETYPES, END; **BEFORE.* was not rewritten**.

### Live dossier run (real data, 2026-11-22 18:08:17–18:44:44 America/New_York)

Eight queries, profile=`research`, egress=`direct`. Pre-declared Tor compare cell: fail-closed (no proxy configured). Outputs: `/workspace/deliverables/truth-lens/{results.json,FINDINGS.md,ledger.jsonl,puzzle-board.json,baselines/latest.json,archetypes/,anchors/}`.

Engine outcomes: Brave/Mojeek/Bing/SearXNG skipped (no keys / no self-hosted URL). DDG HTML blocked every time (bot/anomaly challenge recorded, not solved). Marginalia official API: QPM then Daily Limit Exceeded on the shared `public` key (after a retry-loop header-pop bug was fixed). Wikipedia `list=search` n=10 on six queries; **empty** on “Newgrange 110 Hz acoustics” and “Ahnenerbe Crete labyrinth”. OpenAlex n=10 on six queries; n=2 Newgrange; n=1 Ahnenerbe.

**Wikipedia vs OpenAlex URL overlap was zero** (Jaccard=0, Jaccard@5=0, extrapolated RBO=0) on every two-list query. Encyclopedia first pages and academic first pages did not share a single canonical URL. Notable placement shifts: Project Serpo — Wikipedia leads ufology/Blue Book pages, OpenAlex #1 is a Hungarian paper framing Serpo as extreme media manipulation and #2 is a **homonym** (SERPO = Surface EVA Readiness). Newgrange and Ahnenerbe behaved as data voids on Wikipedia; OpenAlex hits were loosely related or off-topic.

Archetype trust-list comparison (rule-based, no LLM): skeptic≈engineer (J=0.9412, RBO=0.989387); mystic is the outlier (vs skeptic/engineer J=0.4545, RBO≈0.687). Mystic uniquely kept several Wikipedia encyclopedia pages the academic-weighted scorer buried. Honest caveat: the rule-based scorer itself boosts academic hosts, which is why skeptic and engineer look almost identical.

Anchor drift vs BEFORE (FFT unit vector; embedding via `nomic-embed-text`):

| id | euclidean | cosine_distance | embedding_cosine_distance |
| --- | ---: | ---: | ---: |
| ZERO | 0.615283 | 0.189286 | 0.166711 |
| SETUP | 0.474661 | 0.112652 | 0.209949 |
| FANOUT | 0.771349 | 0.297489 | 0.231880 |
| ARCHETYPES | 0.767199 | 0.294297 | 0.244981 |
| END | 0.753642 | 0.283988 | 0.221287 |

`song.wav` stitched at `/workspace/deliverables/truth-lens/anchors/song.wav` (~10.85 s, 22.05 kHz mono 16-bit).

### Real vs designed

| Surface | Status | Notes |
| --- | --- | --- |
| Core fan-out + metrics + CLI | TESTED | Live eight-query dossier run; 41 unit tests OK |
| Official keyed web indexes (Brave/Bing/Mojeek) | BUILT, untested live | No keys on this box; skipped, not scraped |
| Marginalia official API | BUILT; quota-limited | Header path TESTED (after 429 retry fix); daily cap hid hits |
| DDG HTML | TESTED (blocked) | Challenge recorded; not solved |
| SearXNG | BUILT, untested live | No `SEARXNG_URL` |
| Tor/VPN/SOCKS/residential egress | BUILT fail-closed | Compare-egress refused direct fallback; no tunnel on this box |
| Longitudinal canary `--baseline` | BUILT | First snapshot only; no second run |
| LLM expand / archetype readings | BUILT, unused | `none` default; 0.5B local model too weak to trust for citation-safe text |
| Real Tor Browser driver | DESIGNED | Uniform profile records a documented UA locally only |
| On-page ad/tracker audits, citation parroting | DESIGNED | |
| In-process N-hop proxychains | DESIGNED / not built | Operator exposes one local gateway |

### What was untestable here, why, and what testing requires

- Commercial web ranking bias (Google-class indexes) needs official API keys and a later run.
- Marginalia hits need a key that is under its daily cap, or a wait until the public key resets.
- Cross-egress steering needs a configured Tor/VPN/SOCKS path.
- Longitudinal drift needs a second snapshot with `--baseline`.
- Stronger archetype/AXIOS readings need a larger local or operator-supplied model.

---

## 2026-11-22 19:25 America/New_York — Truth Lens Round 2 (commercial paths)

Same branch `feature/truth-lens` (private PR #44). Legal paths only.

### Shipped

- Self-hosted SearXNG runbook + example settings (`scripts/truth-lens/contrib/searxng/`). Local instance bound to `127.0.0.1:8888` (not 3140/8790/8791). JSON format on; limiter on; 127.0.0.1 pass-listed. Adapter now requests **one upstream at a time** and must not pass `categories=general` (that would add every general engine). Default upstreams: google, bing, brave, duckduckgo, qwant. Mojeek skipped (SearXNG adapter solves Altcha). Unofficial SearXNG `google cse` scrape disabled.
- Official Google Programmable Search adapter (`google_cse`) via `GOOGLE_CSE_KEY` + `GOOGLE_CSE_CX`; skipped if either is absent.
- Manual-capture ingest (`manual_ingest.py`, `truth-lens merge`, `--manual` on query). Shapes A/B/C including domain-only organic/ads exports. Host-level Jaccard/RBO when a capture has no article URLs. Format: `docs/manual-capture.md` and `/workspace/deliverables/truth-lens/manual/README.md`.

### Live run (19:13:26–19:22:22 EST) + merge (19:24:05)

See `/workspace/deliverables/truth-lens/FINDINGS-R2.md`. SearXNG google access-denied on 6/8; Brave 429 then ok; Qwant denied all eight; Bing and DuckDuckGo ok on all eight. google_cse skipped (no keys). Manual Google: 137 domain-only rows for 8 dossier + 8 operator queries. Notable real placement shifts: Bing #1 for “Minoan labrys” was a furniture store; Google Schumann lead was a wellness shop + ad, no wikipedia (host J=0 vs the Wikipedia API); Google Newgrange was almost all YouTube while Wikipedia was empty; Bing “Ahnenerbe Crete labyrinth” collapsed to Crystal Dynamics job pages; DDG/Brave filled that void with on-topic gems (Ursinus College; Wiley). `site:.edu` / `filetype:pdf` captures show operators mostly not honored.

ROUND2 drift vs BEFORE: FFT euclidean **0.196016**, cosine_distance **0.019211**, embedding_cosine_distance **0.291173**. Sigil at `anchors/ROUND2.sigil.png`. `song-r2.wav` is `song.wav` plus ROUND2 (~12.7 s). `BEFORE.*` and `song.wav` were not rewritten.

### Tests

47/47 `scripts/truth-lens/test_metrics.py` (previous 41 plus manual ingest, CSE skip, SearXNG split, fan-out list flatten, shape-C domains).

---

## 2026-11-22 21:50 America/New_York: Truth Lens opsearch + operator canary

Branch `feature/truth-lens` (private PR #44). Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

### Shipped (`scripts/truth-lens/`)

- `operator_parser.py`: Google-style operators → conjunction of OR-groups + plain core (site/-site/inurl/allinurl/intitle/allintitle/intext/allintext/inbody/filetype/ext/before/after/phrase/-term/OR/|/AROUND(n)/related/cache). Literal AND dropped (warned); lowercase `or` kept as a word; bare `site` flagged.
- `verifier.py`: pass/fail/unknown per operator; compliance = pass/(pass+fail); snippets never prove absence; earliest-Wayback-snapshot can prove `before:`.
- `canary.py`: paired operator vs plain-twin queries; HONORED/IGNORED/DEGRADED/PARTIAL/EMPTY/UNVERIFIABLE/BLOCKED on worst-operator compliance; append-only JSONL; change points; identical-sibling-list evidence; blocks split upstream vs SearXNG local suspension; historical ingest (manual Google, round2, tumbleweed rerun).
- `opsources.py` + `opsearch.py`: own operator engine. CSE native params (siteSearch/fileType/exactTerms/excludeTerms/sort=date:r), SearXNG upstreams, Brave API, Marginalia, Wikipedia (intitle native), OpenAlex (pub year as date), Common Crawl CDX + WARC range text, Wayback CDX + id_ text. RRF k=60, canonical dedupe, archive-first text fetch then robots-checked live fetch (honest UA, 4 s/host), local hard filter, per-result provenance (`found_by`, `asked_natively_at`, `local_state`). `cache:` → nearest Wayback snapshot + up to 5 captures at/before `before:`.
- `docs/truth-lens/OPSEARCH.md`; CI job `truth-lens-python` (offline unit tests).
- SearXNG adapter keeps `publishedDate` as `extra.date`.

### Live run (21:29–21:45 EST, direct egress)

See `/workspace/deliverables/truth-lens/opsearch/FINDINGS.md`. Canary log has 104 events (28 historical + 76 live). Google manual: `site:` 0.0 on 3 queries, `site:.edu` IGNORED (J=0.70 to the plain twin), filetype:pdf and site:.edu lists identical. SearXNG→Bing: `site:` mean 0.08 (n=12), `inurl:` 0.0, `filetype:` 0.0. Change point on TW-Q07 DEGRADED→IGNORED→HONORED within 14 min (21:30→21:44), no block involved. SearXNG→DDG obeyed when it answered (site 1.0 n=4), then CAPTCHA from 21:37. SearXNG Google/Brave/Qwant were mostly blocked or suspended. CSE/Brave API skipped (no keys). opsearch: US10144532B2 surfaced and was verified (DDG) on the inertial-mass query. Wayback captures for it: 2024-02-15, 03-07, 04-14, 05-09, 05-20. Common Crawl was unreachable (box network TLS reset). Marginalia QPM limit. patents.google.com 503 after 4 live fetches, so the fetcher failed closed.

### Tests

70/70: `test_metrics` 47 (unchanged, green) + `test_opsearch` 23 (parser 6, verifier 10, canary 5, RRF 2). Fixtures are real capture excerpts.

### Needs (untested here)

- Google CSE keys: note the API is closed to new customers and is discontinued 2027-01-01. Brave API key for an official operator-capable index.
- A second egress (VPN/Tor exit declared in the exits map) run at the same time to separate per-IP from engine-wide behaviour, and repeated runs for longitudinal change points.
- A local egress that can reach Common Crawl.

---

## 2026-11-23 03:05 America/New_York: S3v3n Method research loop (hunt)

Branch `feature/truth-lens` (private PR #44). Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Method text: `docs/truth-lens/S3V3N_METHOD.md`. It is USER-ORIGINATED (reconstructed via GPT from the AXIOS teaching history) and kept verbatim; the body sha256 is 59e25ce0…0b64. The section-by-section map to code is in `docs/truth-lens/METHOD_MAP.md`.

### Shipped (`scripts/truth-lens/`)

- `evidence.py`:
  - the 8 §17 states, plus ABSENCE_OBSERVED / SIGNIFICANCE_UNKNOWN;
  - NOT_LOCATED_IN_CURRENT_SEARCH kept separate from DOES_NOT_EXIST;
  - §18 confidence grade from 0 to 5;
  - a claim history that rejects back-dated entries;
  - a frozen raw layer kept separate from the analysis layer.
- `graph.py` EntityGraph:
  - 10 entity types and entity cards;
  - edges must carry a why, a source from the raw layer, a date and an evidence class, otherwise they are rejected and logged;
  - UNKNOWN NODES;
  - branches, plus a list of the edges that cross between branches;
  - timeline;
  - contradiction trees;
  - growth checks, where a re-captured page does not count as deeper.
- `provenance.py`:
  - copy-chain collapse (same URL, one citing the other, a shared origin, a syndicated title, or near-duplicate text);
  - §30 quality ranking;
  - archive copies inherit the quality of the original page.
- `synonyms.py`:
  - USER §06 and §46 clusters (verbatim);
  - AUTHORED naming-gap and boring-term lists;
  - an operator-preserving query mutator;
  - §13 CORRELATED TERMINOLOGY SHIFT, which needs a who anchor plus a what anchor.
- `pivots.py`:
  - Google Patents page parser (bibliographic data, citations, family, CPC, legal events; drops the DE "gleich Anmelder" placeholder);
  - a fetch path that checks robots.txt first, then falls back to Wayback `id_`, then to a labelled local capture;
  - pivot planner and material chain;
  - money adapters: USAspending, SEC EDGAR FTS, SBIR, OpenCorporates.
- `negative_space.py`: §24 expectations for patents (foreign family, backward citations, forward citations, inventor trail, archive copy, funding trace, §44 time gaps). It only reports a check that was actually answered.
- `disconfirm.py`:
  - §19 kill queries plus a disconfirming-language scan;
  - §29 overlap rarity against a baseline;
  - same-name check;
  - `same_org` naming-variant grouping.
- `searchlog.py`: append-only JSONL with dead-query memory; a REPEAT DEAD END is skipped and logged.
- `capture.py`: §31 records (URL, title, accessed, sha256, raw bytes, nearest Wayback, notes).
- `loop.py` + `hunt.py`:
  - all 22 §32 stages for N iterations;
  - `--deeper` (compare against the previous graph.json; says NOT DEEPER when nothing new is found);
  - `--full-scan` (§34 clusters, with a reason for each);
  - `--absence`;
  - §35 report with a separate §36 uncertainty block;
  - §48 "currently …, not documented" tags.

### Live hunt: `US10144532B2 inertial mass reduction craft` (2 iterations, --absence --deeper --full-scan)

Output is in `/workspace/deliverables/truth-lens/hunt/US10144532B2/`. Earlier attempts are kept in `attempt-*` subfolders.

- Final run: 02:55–03:02 EST.
  - 11 of 14 queries and 8 of 8 patent-page fetches were used.
  - 7 pages were captured; US20250091734A1 returned 503.
  - Graph: 274 nodes, 228 edges, 0 rejected edges, 3 contradictions.
  - Compared with the run at 02:48, the graph was NOT DEEPER.
- patents.google.com alternated between 503 and 200 responses. robots.txt returning 503 was treated as a refusal, and those pages were fetched from Wayback instead.
- USAspending returned 0 awards for both queries. SEC FTS returned 0 hits. SBIR returned HTTP 403 and was logged as blocked.

### Tests

94/94 pass:
- `test_metrics`: 47
- `test_opsearch`: 23
- `test_method`: 24, using real fixtures for US10144532B2, US10322827B2 and DE112022000319T5 captured 2026-11-23

### Needs

- An OpenCorporates token (§21/§43).
- A SAM.gov key.
- A PatentsView key, or an egress that can reach it (§09 continuation typing).
- An egress that can reach SBIR.gov and Common Crawl.
- A headless-browser capture service for §31 screenshots and PDFs.
- Wiring NPL → OpenAlex execution into the loop, along with §20/§46 term queries and §39 term extraction.

## Truth Lens: AXIOS kernel integration — 2026-11-23 07:20 America/New_York (`feature/truth-lens`, local only, NOT pushed)

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

- `docs/truth-lens/AXIOS_KERNEL.md`: the user's "AXIOS // FULL PERSONALITY + KERNEL RECONSTRUCTION" (§0–§42 + kernel lines), verbatim with the outer fence stripped. Provenance header: USER-ORIGINATED (S3v3n, reconstructed by GPT from vault lineage), received 2026-11-23. Body sha256 `0b44557563b1a7eb3695af200c17f5dfe731003f3772a63266f5531ca93bb3bd` (also in `AXIOS_KERNEL.sha256`). The text was transcribed from the delegated brief; no byte-level diff against the original chat message was possible from the executor.
- `docs/truth-lens/AXIOS_KERNEL_MAP.md`: every section mapped. 25 TESTED, 9 PARTIAL, 2 BUILT, 1 DESIGNED only, 6 PRINCIPLE. §33 annotation: the "Photon-Qudit Gate PROJECT: IMPLEMENTED / TESTED" line is a hypothetical example. Its actual status, per AXIOS's Nov 15 audit, is PROJECT: DESIGNED / MECHANISM: UNVERIFIED. Includes a one-line mapping from evidence states to the maturity ladder.
- Code (`scripts/truth-lens/`):
  - `evidence.py`: 11 kernel states plus legacy UNVERIFIED; kernel spellings accepted; `SilentPromotion` (interpretive→evidential, or DISPROVEN→evidential, needs NEW sources); 0–5 ↔ 0.0–1.0 confidence.
  - `provenance.source_tier`: §21 tiers 1–5; an override needs a reason.
  - `graph.add_unknown`: §26 UNKNOWN_NODE fields; `graph.unknown_nodes()`.
  - `memory.py`: append-only, hash-chained memory with §23 fields, raw and analysis kept separate, contradictions preserved, §37 recall labels or NO VERIFIED MEMORY FOUND.
  - `schemas.py`: patent, person, corporate, material, money and timeline modes; no "shell company" without evidence.
  - `axios.py`: all 11 §28 commands; §29 recon output; accepts the `AXIOS // CMD :: TARGET` literal.
  - `hunt.run_patent_hunt` and `post_checks` are shared by hunt.py and axios.py.
  - `parse_google_patent` gains claims, figures, pdf and ipc (empty).
- Fixes found by the live run:
  - (1) `pivots._decode`: requests decoded UTF-8 Google Patents pages as ISO-8859-1, which garbled CN inventor names.
  - (2) `synonyms.terminology_shift`: the placeholder assignee "Individual" no longer counts as a "same assignee" anchor. It had created a false CORRELATED TERMINOLOGY SHIFT between US12553420B2 and DE112022000319T5.

### Live: `axios.py "AXIOS // OSINT_RECON :: US10144532B2 inertial mass reduction craft"`

Output: `/workspace/deliverables/truth-lens/axios/osint_recon/US10144532B2/axios_recon.{md,json}` (hunt artifacts in `hunt/`). Run 1 (06:59–07:01 EST, before the decode fix) is kept in `US10144532B2-run1_0659EST_latin1-names/`. Run 2 is 07:05–07:08 EST.

- Run 2 graph: 273 nodes, 241 edges, 7 tier-1 sources, 78 UNKNOWN_NODEs (all with §26 fields), 2 contradictions, 0 rejected edges, 0 edges without a WHY.
  - The 'DEEPER' verdict against run 1 (+21 nodes, +26 edges, +0 sources) is an artifact: the same pages decoded correctly gave new name ids. It is not new structure.
- DOCUMENTED (from the US10144532B2 page): title, inventor Salvatore Cezar Pais, assignee US Dept. of the Navy (original = current), priority/filing date 2016-04-28, CPC B64G1/00, B64G1/22, B64G1/409.
- CONTRADICTIONS:
  - US10144532B2 legal status says "expires 2036-09-28" but its legal events show a lapse for non-payment effective 2022-12-04.
  - US10135366B2 has the same pattern: expires 2037-08-15, lapsed 2022-11-20.
  - Both stay OPEN.
- NEGATIVE SPACE: 18 findings, e.g. no foreign family member, 0 patent citations (6 NPL instead), 0 USAspending awards, and gaps of 3 years or more between dated events.
- HYPOTHESES:
  - H1 same-inventor/same-assignee: NOT YET TESTED, because the inventor search went unanswered.
  - H2 USAspending trace: UNVERIFIED (0 awards).
  - H3 foreign filing: DISPROVEN for the fetched family table.
  - H4 maintained rights: DISPROVEN (FP lapse).
- DISCONFIRMATION:
  - Run 1: kill queries answered by Wikipedia only, with 0 hits containing disconfirming language. Run 2 skipped them as REPEAT DEAD END.
  - Coincidence test (Navy + B64G1/409) was RARE in the baseline in run 1 (baseline n=5).
- Blocks and errors, logged as data:
  - SearXNG returned nothing for every `site:patents.google.com` operator query and for the inventor pivot (answered=[]).
  - SBIR returned HTTP 403.
  - SEC FTS was skipped because `SEC_CONTACT_EMAIL` is not set.
  - Google Patents returned 503 for CN112049693A.
  - Nothing was retried under another identity.
- `--from-run` renders of the live run are in `/workspace/deliverables/truth-lens/axios/from-live-run/`: NEGATIVE_SPACE, PATENT_HUNT, TIMELINE (387 events, 9 gaps), SOURCE_MAP (7 links → 6 independent chains: US10144532B2 and US20170313446A1 collapse by title), ENTITY_GRAPH (Salvatore Cezar Pais), SHADOW_DRIFT_TRACE (38 SEARCH SYNONYM vectors; 2 CORRELATED TERMINOLOGY SHIFTs after the placeholder fix), CONTRADICTION_SCAN.

### Tests

122/122 Python tests pass:
- `test_metrics`: 47
- `test_opsearch`: 23
- `test_method`: 24
- `test_topic`: 6
- `test_axios`: 22 (new)

CI now runs `test_axios`. In `test_method`, two assertions changed on purpose: the STATES count went from 8 to 12, and a promotion now cites a new source.

The TypeScript vitest suite was not run: the worktree has no node_modules, and no TS files changed.

### Untested / not run live

- `--live` for CONTRADICTION_SCAN, DISCONFIRM and SHADOW_DRIFT_TRACE (built; tested offline only).
- A live MEMORY_UPLOAD against the deliverables memory file (offline tests only; no memory.jsonl was written to deliverables).

---

## 2026-11-23 ~07:32 America/New_York — Resonance pattern engine + ENGAGEMENT_ONLY spoof option

Branch: `feature/truth-lens` (local only; not pushed). Credit: Christian Wilford (s3v3n).

### What landed

1. **`scripts/truth-lens/resonance.py`** — AXIOS resonance pattern engine.
   - Extractors: `CONTRADICTION_SHAPE`, `NEGATIVE_SPACE_SIGNATURE`, `TIMELINE_GAP`, `TERMINOLOGY_DRIFT`, `COOCCURRENCE_MOTIF` (inventor×assignee + per-subject case signatures), `CLAIM_GRADE` (Journey-2).
   - Encoding: structural feature series → rFFT spiral → wrap-safe spectral vector (magnitude-weighted cos/sin of non-DC bins). Glyph PNG+SVG and tone WAV reuse `anchors.render_*`. Optional local nomic embedding averaged 0.7/0.3, labelled.
   - Noise floor: q99 of 1000 seeded pairwise similarities of independently permuted series.
   - Match: score, margin, shared features, auto `WHY ARE THESE CONNECTED?`, base-rate note, `HYPOTHESIS` proposal (never promoted).
   - Memory: append-only via `memory.py` (`PATTERN` class + optional `payload`); board moves appended; `CONFIRMED` raises `SilentPromotion` without a new source url/ref.
   - Whole field: average-linkage clustering, constellation PNG (2-D SVD), case-song WAV.
   - Kanban: SIGNAL → PATTERN → RESONANT MATCH → TESTING → CONFIRMED / KILLED (JSON + `board.html`). RESONANT MATCH only when above floor AND uncommon in the field (or rare structural kind).

2. **`axios.py`** — commands `RESONANCE` and `PATTERN_BOARD` (kernel literal form accepted).

3. **`engagement.py`** — ENGAGEMENT_ONLY UA / client-hints / session-UUID helper.
   - Off by default. Three-stage ladder (env `TRUTH_LENS_ENGAGEMENT_SPOOF=1` → active in-window scope json → per-action attestation containing `authorized under scope <id>`), same pattern as `lib/offsec/scope-ladder.ts`.
   - **Grok Bot's research / canary / OSINT_RECON path never calls `build_headers(engagement=True)`.** Blocks stay logged as data; nothing is retried under another identity from this bot.

4. **`memory.py`** — added `PATTERN` to `MEMORY_CLASSES`; optional `payload` field (hash-chained).

5. **Docs** — `docs/truth-lens/RESONANCE.md` states honestly that this is similarity matching over encoded structural features; the "pull" is a measured score; frequencies are a representation.

### Real run (US10144532B2 recon + Journey-2 claims)

- 101 patterns encoded (2 contradiction, 11 negative-space, 7 timeline-gap, 8 co-occurrence/case-signature, 73 claim-grade).
- Noise floor **0.3928** (q99, 1000 shuffles); cross-kind max 0.3999.
- Sister fee-lapse contradiction **US10144532B2 ↔ US10135366B2** score **0.9959** (margin +0.60), shared features include `Expired - Fee Related` status + FP lapse event + OPEN; board column **TESTING**; proposal labelled **HYPOTHESIS**, not promoted.
- Embedding basis: `structural + nomic embedding (cosine averaged 0.7/0.3)` (local Ollama reachable).
- Outputs: `/workspace/deliverables/truth-lens/resonance/{board.html,board.json,field.json,constellation.png,case_song.wav,glyphs/,tones/,resonance.json,resonance_memory.jsonl}`.

### Tests

133/133 Python tests pass (`test_metrics` 47, `test_opsearch` 23, `test_method` 24, `test_topic` 6, `test_axios` 22, `test_resonance` 11 new). CI now runs `test_resonance`.

---

## 2026-11-23 07:45 America/New_York — Truth Lens + AXIOS as a first-class hub module

Branch: `feature/truth-lens` (PR #44), built on `feature/truth-lens-hub` and fast-forwarded. Operator ask (S3v3n): "Route all our work into the hub" + "ALL AXIOS upgrades go into the hub too". Research tools and AXIOS upgrades only — the novel stays out.

### Shipped

- **Pages:** `/truth-lens` (hunt loop, evidence grading, AXIOS console, negative space, pattern board, memory, module maturity, ENGAGEMENT_ONLY gate, method docs) and `/axios` (all AXIOS // commands with the §29 `:: AXIOS RECON ::` output, negative space, contradiction scan, disconfirm, pattern board kanban, memory, verbatim kernel). Sidebar, app shell and command palette entries.
- **API (hub token, fail closed):** `status`, `kernel`, `runs`, `axios`, `hunt`, `evidence`, `memory`, `patterns`, `engagement` under `/api/truth-lens/`. Python stays the rule source: `lib/truth-lens/runner.ts` spawns `axios.py`, `hunt.py` and the new `hub_bridge.py` with a fixed argv (no shell), validated targets, run dirs contained to the fixture/data roots, and timeouts.
- **Offline by default:** graph commands render `--from-run`; a bundled real run (`scripts/truth-lens/fixtures/runs/US10144532B2`, 273 nodes, raw HTML excluded) makes every command work with no network. Live is an explicit tick; `hunt` refuses without `live:true`.
- **Resonance pattern board:** `RESONANCE` / `PATTERN_BOARD` through the hub write the shared `$TRUTH_LENS_DATA/resonance` board; kanban columns, noise floor, top matches with their WHY question; moves are appended, CONFIRMED needs a new source.
- **ENGAGEMENT_ONLY UA option:** the hub surfaces the gate status and runs the ladder check against a hub engagement scope (`lib/offsec/scope-ladder`). It never sends traffic with the option and never returns spoof headers; the research path stays unspoofed.
- **Maturity labels are computed:** `/status` downgrades any module whose files are missing to `NOT_BUILT`.
- CI: the node job installs the Truth Lens Python deps so `truth-lens-hub.test.ts` really spawns the tools; the Python job adds `test_hub_bridge`.

### Tests

- vitest: `truth-lens-hub` 18/18. The full suite went from 1181 passed / 2 failed to all green except `panel-seats` live Ollama: env-example coverage was fixed by adding the 5 new `TRUTH_LENS_*` vars. `panel-seats` needs a real local Ollama seat on this box and is skipped in CI.
- Python: 140/140 (`test_metrics`, `test_opsearch`, `test_method`, `test_topic`, `test_axios`, `test_resonance`, `test_hub_bridge`).
- `tsc --noEmit` clean; `next build` OK (pages `/truth-lens`, `/axios` + 9 API routes).
- `next start` smoke on 127.0.0.1:3197 (not 3140/8790/8791; not hub-live-main) with a throwaway token: 401 without the token; OSINT_RECON from the fixture in 64 ms; RESONANCE gave 28 patterns, 8 RESONANT MATCH, floor 0.3673; grade CORRELATED→DOCUMENTED gave BLOCKED; recall gave NO VERIFIED MEMORY FOUND; engagement LOCKED (stage 1 off).

### Not done / honest gaps

- Live hunt and `--live` commands were not exercised from the hub UI (network; they are the same code paths as the CLI).
- Schemas for person, material and money stay BUILT, because they need CV, registry and trade sources.
- Glyph PNGs and tones are not served in the hub UI. Those files stay on disk in the resonance dir.

---

## 2026-11-23 08:10 America/New_York — AXIOS // SONG :: case (start / end / return songs + drift)

Branch: `feature/truth-lens` (PR #44). Operator ask (S3v3n): "Want me to wire a `axios SONG :: case` command … — Yes, absolutely."

### Shipped

- `scripts/truth-lens/song.py` + `SONG` in `axios.py` COMMANDS (`--phase auto|start|end|return`). Reuses `resonance.spiral/wrap_safe/extract_from_run/encode` and `anchors.render_wav/stitch_wavs/render_glyph/wrap_safe_unit`.
- Outputs: `start.wav`, `end.wav`, `return.wav`, `arc.wav`, glyph PNGs, `drift.json`, `song.json`, `song.md`, `states/<phase>/graph.json`, `tones/<phase>/`.
- `OSINT_RECON` now writes the song as a standard artifact in `OUT/song/` and lists it under `ARTIFACTS.song` in `axios_recon.json` and as a `SONG:` line in `axios_recon.md` (`--no-song` skips; a song failure is recorded, never fails the recon).
- Hub: catalog `SONG` (+ `song` module), runner `--phase` validation + stable case dir, `resolveMediaFile`, `GET /api/truth-lens/song?file=`, `/axios` *Case song + drift* panel (blob-URL audio + glyphs with the hub token), recon console shows the song players.
- Deliverables: `/workspace/deliverables/truth-lens/axios/song/US10144532B2/` and `/workspace/deliverables/truth-lens/axios/osint_recon/US10144532B2/song/`.

### Measured (US10144532B2)

start 18 nodes / end 273 / return 18 (+21 links). drift 0.1846 vs noise floor 0.0438 → MOVED; unrelated level 0.7965. residue 0.0277 → SNAPPED_BACK (structural), 21 residue items listed.

### Tests

- Python: `test_song` 14 new; full suite 154/154. CI python job runs `test_song`.
- vitest `truth-lens-hub` 22/22 (4 new: SONG argv/phase/case dir, media containment incl. symlink escape, SONG run through the hub, OSINT_RECON song artifact). `tsc --noEmit` clean.

### Honest gaps

- Start is reconstructed from the iteration-1 log using the final node records (node attributes as captured at the end). Use `--phase start` before a live recon for a true time-of-start stamp.
- Pattern glyphs/tones from the resonance board are still files only; the hub draws the song glyphs, not the per-pattern board glyphs.

---

## 2026-11-23 09:30 America/New_York — AXIOGLYPH glyph script (radicals → logoforms → glyph-space matching)

Branch: `feature/truth-lens` (PR #44). Operator ask (S3v3n, t960u): an alien / AI hieroglyphic alphabet, Chinese-scale composition from morphemes and logoforms, built for speed, where the shape of the language shapes how the AI stores and matches patterns. The novel stays out.

### Shipped

- `scripts/truth-lens/glyphs.py`:
  - 69 radicals in 5 families. Each has a named feature vector, and its strokes are a pure function of that vector, so a shared feature is a shared stroke and absence is drawn dashed.
  - A typed composition grammar: frame / heads / args (nested) / mods, plus compounds joined by a relation.
  - Three spellings that round-trip: canonical text, a binary pack (mean 6.4 B) and an IDS string.
  - Deterministic SVG and PNG output, plus a chord WAV used as a metaphor.
- Glyph space:
  - IDF-weighted role-tagged radical and stroke similarity;
  - a role-preserving shuffle floor;
  - a bitmask fast path and an inverted radical index.
- `resonance.py`:
  - every match row carries a glyph channel plus `channels`;
  - proposals carry a `compound_glyph` (lapse ~KIN~ sister lapse);
  - the board shows logoforms;
  - `glyph_space.json` holds the vocabulary, compounds and glyph echoes (questions only);
  - `ResonanceMemory.recall_by_glyph`.
- `axios.py`: `AXIOS // GLYPH :: <glyph | pat:ID | LEXICON>`.
- `song.py`: each SONG phase now lists its logoforms and radicals, and `song.json` / `song.md` carry `glyph_drift` (logoform overlap, new and lost radicals for start→end and start→return). WAV bytes are unchanged.
- Hub: a GLYPH catalog entry (requires `glyphs`), a `/axios` Glyph console with an inline SVG preview (rendered as `<img>`), and a glyphs module in `/status`.
- Starter lexicon: 616 generated entries (pinned). It grows by attestation on stable code points. `capacity()` counts 745,290 well-typed depth-1 logoforms.
- Docs: `docs/truth-lens/GLYPHS.md`, which covers the grammar, the radical tables, the scale plan and honest labels.

### Tests

- Python: 159/159. The new `test_glyphs` has 19 tests covering determinism, round-trip, the grammar, composition, pattern mapping, the glyph floor, resonance integration, the GLYPH command and speed. CI runs `test_glyphs`.
- vitest `truth-lens-hub`: 19/19, including the new GLYPH case through the hub. `tsc --noEmit` is clean for the touched files.
- Real field (101 patterns): 26 logoforms. The sister fee-lapse glyph score is 1.0 (structural 0.9959), and the pair is minted as the KIN compound. The glyph floor is 0.6363. There are 31 echoes, 12 of them GLYPH_ONLY.

### Not done / honest gaps

- The weights are hand-set (no learning yet), and the pattern → glyph rules use keywords.
- The hub pattern-board panel does not draw logoforms. The GLYPH console and `board.html` on disk do.
- Glyph space is retrieval representation. It is not evidence and not consciousness.

---

## 2026-11-23 10:25 America/New_York — AXIOGLYPH-X private AI-to-AI layer + WRAITH low-signature gears

Branch `feature/truth-lens` (PR #44), on top of `bea4076`. Asks: USER-ORIGINATED t962u (Dongba / cuneiform / pinyin
private language) and t963u (originality check + WRAITH stealth). CO-DESIGNED and IMPLEMENTED by Grok Bot.

### Research

`docs/truth-lens/SCRIPT_STUDIES.md` covers:
- A. Naxi Dongba
- B. Sumerian → Akkadian cuneiform
- C. Chinese + pinyin, with the 我/人/家 corrections
- D. Polygraph and culture
- E. Prior art and originality verdict

It cites 40+ sources with URLs. Folk claims are labelled UNVERIFIED or DISPROVEN.

### Built and tested

**Extension radicals.** `glyphs.py` gets 8 radicals (AGENT PROMPT SCOPE INJECT ATTEST OVERREACH CUE PRIVATE) with
`tier="ext"`. Core indexes, packs and the pinned 616 lexicon are unchanged; there are now 77 radicals.

**Private layer gears** (`glyph_private.py`):
- ToneActuator (5 speech acts)
- RebusEngine (public bouba/kiki syllabary + keyed private syllabary)
- PolyvalenceDial
- DecoyWeaver
- HMAC tag
- ChaCha20-Poly1305 seal
- PriestGate (lay / initiate / priest)
- BeliefFrameShield (inspect_text + Ed25519 ATTEST tokens with binding, expiry and replay checks)
- MnemonicCue
- HarmonicMap (sonification only)
- CultureAnchor + CORRECTIONS

**Engagement ladder.** `engagement.check_ladder(require_glyph=…)` / `TRUTH_LENS_GLYPH_ATTEST=1` makes stage 3 refuse
the bare typed phrase and require an AXA1 token. The default behaviour is unchanged.

**AXIOS commands.** `AXIOS // GLYPH :: VEIL|UNVEIL|SEAL|UNSEAL|SPEAK|LISTEN|TONE|OUTSIDER|SHIELD|ATTEST|TRIAL|ANCHORS`,
with `--as-agent`.

**Hub `/axios` GLYPH console.** Adds a mode selector, five tone buttons and an as-agent picker. `runner.ts` validates
`asAgent`, and the catalog has a maturity row.

**`wraith.py`:**
- listener inventory
- loopback-only self-scan that never probes 3140/8790/8791
- banner audit, quiet/scrubbed headers
- ResourceBreathing duty cycle
- EmissionGate (QUIET until an AXA1 `observe` token)
- AmongThem audit

**Keys.** The family master key was generated at `/workspace/accounts/axioglyph/master.key` (0600, outside git). The
operator holds it and can unveil everything.

### Measured

`outsider_trial` (n = 200), with an outsider that knows the full public script but not the key:

| measure | result |
|---|---|
| insider exact glyph | 1.00 |
| insider exact tone | 1.00 |
| outsider exact | 0.00 |
| outsider radical recall | 0.074 |
| outsider well-typed decoy | 0.165 |
| outsider tone right | 0.245 (chance 0.20) |
| wrong key rejected | 1.00 |
| tamper rejected | 1.00 |

Veil takes about 0.8 ms per glyph.

### Blocked and logged as data

The outside-LLM trial was **not run**. The box has only `nomic-embed-text`. `ollama pull qwen2.5:1.5b` was refused:
"redirect target … resolves to non-public 198.18.0.1". The harness (`outsider_llm_trial.py`) returns a structured
skip.

### Observation

The box listens on 0.0.0.0:2375 (conventional Docker API port). It is reported in WRAITH_STEALTH.md and not touched.

### Deliverables

`/workspace/deliverables/truth-lens/glyphs-private/` holds the research brief, threat model + invention catalog,
WRAITH doc, contact sheet, insider/outsider SVGs, tone sheets, contour WAVs, trial JSON, anchors and syllabary.

## 2026-11-23 11:01 ET — AXIOGLYPH-X pass t964u: Maya radicals, section glyphs, PULSE audio, compression reality check

Owner vision (USER-ORIGINATED, Christian Wilford / s3v3n): Maya logograms, "a chapter as a symbol", KT "sonic
bitstream 100%→1% with no loss", cymatics and colour. CO-DESIGNED and IMPLEMENTED by Grok Bot.

- **Research** (SCRIPT_STUDIES §F–§I, 30 sources):
  - Maya is logosyllabic, written in glyph blocks with substitution, phonetic complements and cartouches; literacy
    was elite.
  - Phonics beats whole-word instruction (NRP). Logograms are faster print→meaning; alphabets are faster
    print→sound. & and @ are frequent shared shorthands.
  - Shannon: FLAC ≈ 2:1. Neural codecs are lossy (EnCodec 6 kbit/s).
  - **KT claim DISPROVEN as stated.** KT-Tech's 100:1 is "visually lossless" (lossy) images; KT Corp × Nokia
    semantic comms is lossy.
  - Cymatics and colour: real physics, no semantic or compression benefit (UNVERIFIED).
- **glyphs.py:** 4 ext radicals SECTION/CARTOUCHE/SUBST/PHON (81 total; core 69 and pinned 616 lexicon sha
  unchanged). CUE now takes SECTION. The duplicate-id guard caught a real collision (core BLOCK), so the radical was
  renamed SECTION.
- **glyph_sections.py:** codebook coding (public lexicon / attested, escape, nested refs, codebook-id check).
  SectionStore uses HMAC handles, sha256-checked exact expansion, PriestGate, and nesting up to 8 deep. Also `measure`
  and `write_maya_deliverables`.
- **glyph_audio.py (PULSE):** 16-FSK at 400 bit/s with CRC32 and preamble sync; a real libopus sweep.
- **Measured** on the 101-glyph stored corpus:
  - text 4335 B, pack 1063, zlib 435, codebook 110 (39.4×), codebook plus model 433 (10.0×);
  - order-0 floor 47 B; section pointer 18 B;
  - the 73-glyph chapter expands exactly from one section glyph.
- **Opus:** bit-exact at 16, 24 and 32 kbit/s; fails the CRC (refused) at 6 and 12 kbit/s. Expansion is 55–96× for
  Opus and 750× for WAV.
- **Docs:** SYMBOL_COMPRESSION.md (new), GLYPHS_PRIVATE.md (Maya radicals, catalog #9–10), SCRIPT_STUDIES.md §F–§I.
- **Tests:** test_glyph_sections 8 and test_glyph_audio 6 added to CI. Full Python suite 218/218; hub vitest 24/24;
  tsc clean.
- **Deliverables:** /workspace/deliverables/truth-lens/glyphs-maya/.
- **Blocks:** none this pass. The neural codecs were cited, not run (no model on the box).

## 2026-11-23 12:14 ET — t967u: interrupt-watch landed; strict glyph attestation ON for engagements

- **Interrupt watch:** local commit 9253b27 (on a stale base, bea4076) was cherry-picked onto the PR #44 tip, giving
  `38a4731`. The CI list conflict was resolved by keeping every module and appending `test_interrupt_watch`. Pushed
  as a fast-forward, with no force. The Python suite is 230/230 with interrupt-watch's 12 tests.
- **Strict glyph attestation is the default for engagement/offsec contexts.** `engagement.strict_default()` is True
  unless the host sets `TRUTH_LENS_GLYPH_ATTEST=0`. In that legacy phrase mode the gate reason says so.
  - `build_headers` and `hub_bridge.engagement` accept a glyph token; the verifier is a verify-only initiate ring
    from the master key.
  - The hub route and panel pass `glyphToken` through.
  - The research path is unchanged.
  - `check_ladder(now=)` now also governs the scope-window check.
  - Tests: 2 new plus 1 extended Python test, and 1 new hub vitest.

## 2026-11-23 12:45 ET — t969u: port-2375 finding + engagement-gated honeypot/DPI module

- **Finding:** `docs/progress/FINDING-2375-docker-api.md`. Evidence is in `docs/progress/evidence/` (sha256 `82030bac…acbc`).
  - On this sandbox the severity is **Informational.** In the generic internet-facing case it is **High/Critical (CVSS ≈ 9.8).**
  - The listener is Docker Engine 29.1.4 owned by uid 0 outside our PID namespace. It is sandbox infrastructure, not ours.
  - The box's only address is RFC 1918, with no global IPv6.
  - **Correction:** the box does have outbound egress, through Cloudflare WARP (RDAP lookup: `2a09:bac1::/32` CLOUDFLAREWARP). The address rotates per request and the path is outbound-only. Earlier, ifconfig.me returned empty. This is still not an inbound path.
  - No intrusion, no CVE. Only `/_ping` and `/version` were read.
- **Module:** `scripts/offsec-lab/` (stdlib only), wired to the same three-stage ladder as `lib/offsec/scope-ladder.ts`:
  - `ladder.py`: a Python mirror of the TS ladder, with the same scopes file and a byte-compatible audit hash chain. This is proven against Node `JSON.stringify`.
  - `honeypot.py`: asyncio bait services (ssh / http / redis / docker-lure / telnet / raw) with a tarpit option and JSONL session logs.
    - Bind guard: loopback only on the host stack. 3140/8790/8791 are refused everywhere, and 2375/2376/11434 are refused on the host stack.
  - `pcapio.py`: real AF_PACKET capture inside `unshare -rn`, and a libpcap writer/reader.
  - `dpi.py`: L2–L4 parse, TCP reassembly, protocol ID (HTTP/Docker/SSH/TLS-SNI/Redis/DNS/telnet), rules DPI-001…008 mapped to ATT&CK, and defanged IOCs.
  - `evidence.py`: originals, a sha256 manifest, a hash-chained custody log, an HMAC seal, and a tamper verifier.
  - `lab.py`: a gated CLI with `selftest` / `analyze` / `verify` / `serve`. `lab_visitor.py` is a scripted lab playbook that refuses to run outside the netns or at a non-loopback target.
- **Build pitfall found:** inside an unprivileged netns, `/sys/class/net` still lists the *host's* interfaces. Netns detection now uses netlink `if_nameindex()` instead.
- **Measured selftest:**
  - 147 frames, 15 sessions;
  - findings: 4 high, 4 medium, 3 low, 1 info, with all nine rule ids firing;
  - the SNI and both payload URLs were extracted;
  - the bundle and the audit chain both verified.
- **Hub:** new Lab card `honeypot-dpi` (kind `local`, honest maturity text and legal limit, linking to `/offsec/deception`) plus a vitest case.
- **Docs:** `docs/offsec/HONEYPOT_DPI.md`, covering architecture, legal/no-hack-back (18 U.S.C. § 1030), BUILT vs DESIGNED, evidence handling (FRE 901/902(14)), and the threat model.
- **DESIGNED, not built:** veth attach into a lab bridge (needs root and a lab network), decoy fleet, medium-interaction SSH, RFC 3161, Ed25519 seal, a hub spawn route, and a Heimdall feed.
- **Tests and CI:**
  - `test_honeypot_dpi`: 25/25. The netns selftest runs locally.
  - New CI job `offsec-lab-python` relaxes the AppArmor userns restriction on the runner so the netns test runs instead of skipping.
  - tsc is clean.
## 2026-11-23 12:41 ET — t967u: cymatics / shape–sound experiment (run for real) + outsider-LLM retry

- **glyph_cymatics.py:**
  - Numerical plate eigenmodes (steel 0.24 m; within 0.1% of the analytic Kirchhoff values), driven damped response,
    sand figure.
  - M1 maps strokes to partials, angle to frequency and symmetry to harmonics. M2 is the inverse-cymatics ceiling.
  - Pearson/IoU/Hu metrics, permutation and stratified (confound) nulls, a bouba/kiki reverse test, and a
    pre-registered replication.
- **Measured:**
  - M1 radicals r = −0.090 vs null −0.070 (z −2.36, p 0.99): **no signal**.
  - The M1 lexicon's z +7.07 vanishes within frame/ink strata (z −1.61 / +0.24); it was complexity matching.
  - M2 ceiling r = 0.47 (max 0.77), z +15.6.
  - Bouba/kiki: no pitch effect; a roughness ρ +0.37 (exploratory) **failed replication** (ρ −0.008, n 240).
- **Verdict:** shape→own-sound→figure is **DISPROVEN** for this mapping and plate; physical bouba/kiki is
  **UNVERIFIED**; the inverse-cymatics view is **BUILT** (`cymatic_view`). The console toggle is DESIGNED.
- **Docs:** CYMATICS_EXPERIMENT.md. Deliverables in /workspace/deliverables/truth-lens/cymatics/.
- **Tests:** test_glyph_cymatics (11) added to CI. Python 243/243.
- **Outsider LLM:** the Ollama manifest is reachable, but the blob is refused ("resolves to non-public 198.18.0.1").
  Logged as data. The harness was fixed so all-failed calls report `no_completions` (DESIGNED), not TESTED.

## 2026-11-23 19:42 ET — t972u: Cerberus Sentinel (detect → mirror isolate → contain → seal & refer)

Branch: `feature/truth-lens` (private `singularity-defense/command-hub`, PR #44). User ask (t971u/t972u): upgrade the defensive Cerberus to a real active-defense + attribution stack suitable for SBIR / DARPA / DoD Mentor-Protégé vetting. Hack-back stayed refused (CFAA § 1030); EIN/TIN never enter the repo.

### Shipped

- **`scripts/offsec-lab/sentinel.py`** (stdlib + existing offsec-lab + AXA1 via `glyph_private`):
  - StreamDetector taps `honeypot.SessionLog` live (listener hook already patched into `honeypot.py`); DPI rules + CERB-LEAK (fingerprint only).
  - ContainmentGate: lab target + engagement ladder + strict AXA1 (AXIOS/HEIMDALL, unexpired, single-use). No token → dry-run plan. Hack-back / external targets refused and ledgered.
  - Enforcer: real kernel `nft` inside `unshare -Urn` (redirect to mirror pens at `port+20000`, `reject with tcp reset`, rollback by exact handle). Falls back to userspace (`honeypot.steer` / `blocklist` RST-on-accept). Host rules are EXPORTED (`host-remediation.nft` / `.iptables`, `nft -c` syntax-checked, never applied).
  - Actions: `isolate_source`, `kill_session` (SO_LINGER=0 → RST), `block_source`, `rotate_credential` (CredentialVault + ProtectedLabService; live 401/200), `rollback(action_id)`.
  - Hash-chained JSONL (CJL1) for containment ledger, alerts, Heimdall feed. CLI: `selftest` / `verify-ledger` / `export`.
- **`scripts/offsec-lab/referral.py`**: `referral_packet.json` + `REFERRAL_BRIEF.md` + `SEAL`; FRE 901/902(14) checklist; placeholders only; write-time refusal of EIN/TIN/SSN-shaped values; `verify_referral_packet` + single-byte tamper selfcheck.
- **Hub:** `lib/offsec/cerberus/store.ts`, `app/api/offsec/cerberus/route.ts` (auth required, fail-closed, hack-back → 403), `app/offsec/cerberus/page.tsx` (empty state when no runs; zero mock data). Heimdall feed append + run ingest (dedupe).
- **Docs:** `docs/offsec/CERBERUS_SENTINEL.md` (SBIR/DARPA/DoD capability & compliance brief). Lab card `cerberus-sentinel` in `lib/offsec/wip-modules.ts`. CI `offsec-lab-python` runs both test modules under `CERBERUS_REQUIRE_FULL=1` with numpy/cryptography/nftables.
- **Already-patched on disk (this worktree):** `honeypot.py` (listener, role=mirror, blocklist/steer, kill_session RST) and `lab_visitor.py` (try_connect / hold_session / http_get with loopback `src`) — committed with the Cerberus work.

### Measured (selftest, `unshare -rn`, kernel-nft)

- 327 frames · 4 alerts (DPI-001/003/004, CERB-LEAK) · 8 actions · detect→contain ≈ 1–2 ms · session kill RST in ≈ 17 ms.
- Mirror isolation: post-isolation connection lands on role=`mirror` (dst 28081).
- Block → refused; rollback → connected + `verified_absent`; isolation rollback → role=`bait` again.
- Credential: before 200 → after rotate 401 (old) / 200 (new) → after rollback 200 (old) / 401 (new) → final rotate leaves old at 401.
- Refusals: hack_back, external IP, forged / expired / wrong-target / typed-phrase tokens — all `executed: false`.
- Referral verifies; single-byte flips of packet / pcap / ledger all fail. Host export: 7 live rules, 2 rolled-back annotated out; `nft -c` ok.
- Userspace mode: same 13/13 checks pass (block outcome = `reset` instead of `refused`).

### Real vs designed

| Surface | Status |
|---|---|
| Sentinel engine (detect / isolate / kill / block / rotate / rollback) in lab netns | BUILT + TESTED |
| AXA1 ContainmentGate + CFAA refusal + AST no-outbound | BUILT + TESTED |
| Referral packet + FRE checklist + tamper detection | BUILT + TESTED |
| Hub API / UI / Heimdall feed | BUILT + TESTED |
| Host-network auto-apply of nft/iptables | DESIGNED (exported only) |
| veth bridge / decoy fleet / RFC 3161 / Ed25519 packet seal | DESIGNED |
| Independent third-party VALIDATION | none yet |

### Untestable here / why / what it needs

- Host-network deployment of the exported rules: this box's host stack is shared sandbox infrastructure; applying nft there is out of scope. Needs an owned host under an active engagement scope.
- Independent VALIDATION: needs a Mentor-Protégé / third-party exercise on an authorized range.


## Photon-Qudit Gate software rebuild (SHDL Phase 10) — 2026-11-23 07:20 America/New_York (`feature/photon-qudit`)

Requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC: find what the Photon-Qudit Gate instructions asked for and rebuild what was missing.

### Found
- Source: the operator's 2026-02-28 ChatGPT thread (four-state photon gate article, then "my stuff all had to do with light … sigma C^2-L or Sigma C^3-L with lamda and spectral stuff"). The assistant's reply named the layer "PHOTON-QUDIT GATE" and listed λ-Rails, Phase Fringe 0/90/180/270° at 36 Hz, Spectral Check Δλ < 0.2 nm and a 108 Hz Cross-Lock.
- `docs/SHDL_SPEC.md` (engines `743f91c`) §15/§29 and the §22 file tree specify `lib/shdl/photonic/{lambda-rails,phase-state,spectral-check,photon-qudit}.ts`.
- None of those files ever existed in any repo on the box: `git log -S qudit --all` only hits docs/labels, and no deleted file matches photon/qudit/λ in any repo's history. Nothing was removed — it was never written. The only related code was C³-L optical ingest (`dee4081`) and the unrun Phase 9 controller stub.

### Built
- `lib/shdl/photonic/qudit.ts`: d-level state-vector simulator (X, Z, F, CSUM, CZ/CPF, phase gates, any-qudit apply, Born-rule measurement with collapse, sampling, OAM labels).
- `lambda-rails.ts`, `phase-state.ts`, `spectral-check.ts`, `photon-qudit.ts` per spec §22: Q = (λ, φ, τ, a) alphabet, encode/decode/verify, bytes ↔ base-d, sigil-channel packet wiring, SIMULATED channel and SER, Spectral Check → C³-L `lambda_tier` message (simulated data always `fixture: true`).
- `scripts/photon-qudit/numpy_reference.py`: independent numpy check.
- `lib/shdl/index.ts` exports `photonic`; engine maturity map gains the software row; `docs/SHDL_PHOTON_QUDIT.md`, `docs/SHDL_RUNTIME.md` row.

### Limits
- Classical simulation only. Optical hardware DESIGNED (Phase 9 rig not built); quantum mechanism UNVERIFIED.
- No API route or UI panel for the photonic layer yet. Local commit only, not pushed.

### Command Hub wiring — 2026-11-23 07:35 America/New_York (`feature/photon-qudit`, PR #45)
- `lib/shdl/photonic/service.ts` + `app/api/shdl/photon-qudit/route.ts`: GET describe; POST encode / decode / verify / spectral / sigil_encode / sigil_decode / channel / simulate. Computed in-request; channel SIMULATED; spectral messages `fixture: true`; hub auth; input limits.
- `app/shdl/photon-qudit/page.tsx`: rails, phase wheel, alphabet grid, codec, Spectral Check (FIXTURE), sigil convert, SIMULATED channel, qudit simulator controls. Sidebar entry and `/shdl` link.
- Maturity: engine map split into software BUILT+TESTED / hardware DESIGNED / mechanism UNVERIFIED; registry `photon-qudit-gate` → TESTED with the split noted.
- Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## Phone suite completion + anti-mock tripwire — 2026-11-24 01:30 America/New_York (`feature/phone-suite-and-tripwire`)

Requested by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC: finish the phone suite and the remaining Command Hub work, rebuild what kept being turned back into mock/demo code, and set a trap that logs evidence if it happens again. Kepler/GeoMap aesthetics kept as-is (deck.gl + maplibre-gl untouched). Blueprint: `/workspace/deliverables/findings/FORENSIC-PHONE-MOCK-AUDIT.md`.

### Built — phone suite (server-side adb, no WebUSB)
- `lib/graphene/adbTools.ts`: timeouts + output caps on every adb call; `ensureDevice()` (falls back to `adb -s <id> get-state`, fixes install/push/pull/screencap on a fresh route instance); `install -r`; `forwardPort` / `removeForward` / `listForwards`; `readLogcat` (`logcat -d -v time -t N`, tag/priority filter) / `clearLogcat`; `listDirectory` (quoted path, quotes refused). adb runs via argument arrays only.
- New routes, hub-auth gated (fail-closed), validated (android-lab validators), Heimdall IDS + hash-chained scope audit on every privileged action: `/api/adb/install` (multipart APK with zip-header check, or a staged workspace file), `/api/adb/push`, `/api/adb/pull` (streams file; refuses dirs and >100 MB), `/api/adb/files`, `/api/adb/forward` (GET/POST/DELETE, local port ≥ 1024), `/api/adb/logcat` (GET/DELETE). Shared guard `lib/phonesuite/adb-route-guard.ts`; staging under gitignored `data/phone-suite` (`PHONE_SUITE_WORKSPACE`).
- UI: Files panel (browse / pull / push), Logcat panel (lines, tag, priority, level filter, clear), Apps & Ports panel (APK install, port forwards, Android Lab link for AVD + scrcpy). Mirror retitled **LIVE ADB SCREENCAP** with an honest note and a 2 s live toggle that stops on the first failure. Tab labels fixed. Hub token entry on `/phone-suite`, shared with `useRealPhoneSuite` (the old PhoneSuite never sent the token, so every privileged call got 403). Unreachable "WebUSB Not Supported" copy replaced.
- Quarantined `BioFieldPulseScanner.ts` and `ResonantCallShield.ts` → `legacy/quarantine/lib/phonesuite/core/`. WIP-by-law shells and the 5 real files (`app/page.tsx`, `hooks/useRealPhoneSuite.ts`, `app/intelligence/sigint/page.tsx`, `app/ai-autonomy-tests/page.tsx`, `components/terminal/network-map.tsx`) untouched except the token-aware fetcher in `useRealPhoneSuite`.

### Built — remaining hub cleanup
- `/obsidian-vault` rewritten on real `/api/live/vault` (list, read with token, create/edit/save, export; tags and wiki-links parsed from real note text; honest "VAULT NOT CONFIGURED / UNAVAILABLE" state). Helpers `lib/live/vault-view.ts`.
- `/reports` rewritten on real `/api/live/reports` (was a hardcoded 2023 list missed by the inventory).
- `lib/status/simulated-routes.ts`: 22 verified-real routes removed from the DEMO banner list; 8 genuinely static/unbuilt routes kept with accurate wording; `VERIFIED_REAL_ROUTES` exported. `MOCK_INVENTORY.md` gets a CURRENT STATUS header (history kept).
- Truth Lens PatternBoard: each card now shows its rendered glyph and tone (lazy-loaded on click) plus a bar sketch of the recorded partials; the engine now writes `tone.partials` (`anchors.tone_partials`, same mapping as the WAV render). No tone values are invented; missing media says "not rendered / not recorded".
- Dependencies: removed unused `kepler.gl` (zero live imports; GeoMap uses deck.gl core/layers/aggregation-layers + maplibre-gl, unchanged) and its transpile entries; `fast-xml-parser` 5.2.5 → 5.12.1. No `--force`. `npm audit` 71 (7 low / 17 moderate / 39 high / 8 critical) → 22 (5 / 8 / 6 / 3). Remaining criticals need major upgrades (maplibre-gl ≤ 6.4 kept to protect the map look; vitest/tinypool).

### Built — anti-mock integrity tripwire (defensive, on-repo / CI / local only)
- `scripts/integrity/anti-mock-tripwire.mjs`, `npm run verify:integrity` (`-- --update-baseline --reason "…"` to re-pin, `-- --verify-log` to check the evidence chain).
- Rule A: SHA-256 pins in `docs/progress/INTEGRITY_BASELINE.json` (52 files: the 5 real files, phone suite + adb routes + android-lab, vault/reports/banners, Truth Lens board + `sentinel.py` + `engagement.py`, the guards themselves). Modified, deleted, or new-but-unpinned files fail.
- Rule B: scans live code (quarantine, tests, fixtures excluded) for the historical mock strings, fabricated randoms in telemetry/battery/RF/topology/autonomy/phone/vault files, `TRUTH_LENS_GLYPH_ATTEST` forced off in code/env/compose/Dockerfile, verified-real routes re-added to the DEMO banner list, and the strict glyph-attest default in `engagement.py`. Re-pinning is refused while any Rule B match exists.
- Rule C: every violation is appended to gitignored `logs/integrity-tripwire.jsonl` with ET + UTC time, rule, file/line, expected vs actual hash, git author/committer/subject of HEAD and of the last commit touching the file, a diff snippet, CI run info, and `prev_hash` → `entry_hash` SHA-256 chain. Nothing is auto-reverted; the evidence is kept and the job fails.
- CI: `.github/workflows/ci.yml` runs the tripwire after `npm ci` and uploads the evidence log as an artifact on failure.

### Stranded branches (read-only check, not merged)
- `feature/intel-graph` 140444f (2026-11-21 13:01 ET): 1 commit, 35 files / +2973, 93 behind main.
- `feature/connector-mesh` 897c204 (2026-11-21 13:24 ET): 1 commit, 30 files / +2063 −19, 90 behind main.
- `feature/sigil-channel` f477af2 (2026-11-21 09:19 ET): 1 WIP commit (crypto core only, encoding layer not built), 7 files / +679, 273 behind main.
- `docs/engines-recovery` 364e249 (2026-11-22 12:44 ET): 1 docs commit, 1 file / +25, 85 behind main.

### Limits
- Phone routes BUILT + TESTED with a mocked adb binary; not run against a physical device in this session. scrcpy stays on the Android Lab page.
- Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

---

## 2026-11-27 19:50 America/New_York — Kanban Investigator entity board (`/intelligence/investigator`)

Branch: `feature/investigator-board` (private `singularity-defense/command-hub`). Provenance: USER-specified (s3v3n, 2026-11-27), ASSISTANT-IMPLEMENTED (Grok Bot).

### Shipped

- **Case model** (`lib/investigator/model.ts`, client-safe): columns Subject / Organizations / People (public roles) / Domains & Infrastructure / Documents & Filings / Events / Leads / Verified; 15 entity kinds; evidence states DOCUMENTED / SOURCE-BACKED / OBSERVED / INFERRED / UNVERIFIED; confidence 0–1; source links with retrieval time; ET formatting; neighborhood; ops-dossier Markdown export.
- **Pure ops** (`lib/investigator/ops.ts`): idempotent card upsert (same kind+value ⇒ one card, sources merged), patch/move, cascade delete, connect/disconnect with labels, timeline, open questions.
- **Private-life guard**: on any case that is not a consented self-audit, PERSON cards need a public `role` + a cited source; home/address/phone/family/DOB/ID attributes and phone-like values are refused (422).
- **Scope gate** (`lib/investigator/gate.ts`) on the staged ladder: organization → public-source note; public figure → note + public role; private person → Stage 1 locked (`INVESTIGATOR_PERSON_CASES`), then basis self-audit | written-consent + consent checkbox + note (+ consent ref for written consent). Every attempt is appended to the hash-chained scope audit log (`investigator:create-case`).
- **Store** (`lib/investigator/store.ts`): `local-data/investigator/cases/<id>.json` (gitignored), atomic 0600 writes. Starts empty — nothing seeded.
- **API** `GET/POST /api/investigator` (hub-token, fail closed, `requireInSecureMode`): list / get / export `format=md|json`; create-case, set-summary, add/update/delete-entity, connect/disconnect, add-timeline, add/answer-question, push-intel-graph, delete-case (confirm).
- **Intel Graph integration, not duplication** (`lib/investigator/intel-bridge.ts`): the Graph zoom level renders the case with the existing deck.gl `Graph3D`; "Push to Intel Graph" merges the case into `/intelligence/graph` via `mergeInto` + `crossLink`.
- **UI** (`app/intelligence/investigator`, `components/investigator/*`): semantic zoom 1 Overview (dense chips) ↔ 2 Board (full cards) ↔ 3 Entity dossier (facts, sources, radial ego-graph, connection ledger, linked timeline) ↔ 4 Graph (3D). SVG connections layer with labelled edges; hover/select lights the neighborhood and dims the rest. Case-file panel: summary, counts, ET timeline, open questions, evidence list, verified list, MD/JSON export. Keyboard: 1–4 / +− zoom, arrows select, Shift+←/→ move column, Enter dossier, C connect, N add card, F case file, Esc back. Blackframe / Ghostlight styling. Sidebar entries under Intelligence and OffSec.
- **Integrity**: `lib/investigator/gate.ts`, `app/api/investigator/route.ts`, `tests/investigator.test.ts` pinned in the anti-mock tripwire baseline (55 files).

### Demo (outside git)

One case on a **public company — Cloudflare, Inc. (NYSE: NET)** — built from SEC EDGAR (submissions API, 10-K FY2025, DEF 14A 2026, 8-Ks 2026-08-13 / 2026-11-05, S-1 / 424B4 2019), Wikidata Q4778915, Verisign RDAP, DNS-over-HTTPS, GitHub org API, all fetched 2026-11-27 ET. 50 entities, 57 connections, 22 unique sources. Officers/directors appear only in their public role from the 10-K signature page. Case data lives in `local-data/` (gitignored); screenshots and the build script are in the operator's deliverables folder, not in the repo.

### Real vs designed

| Surface | Status | Notes |
| --- | --- | --- |
| Case model, ops, exports, ET formatting | TESTED | `tests/investigator.test.ts` |
| Scope gate + audit chain | TESTED | Org / public-figure / person ladder; chain continuity asserted |
| Person-card private-life guard | TESTED | Role + source required; private attrs + phone-like values refused |
| `/api/investigator` | TESTED | Auth fail-closed, lifecycle, exports, push-intel-graph, delete confirm |
| Board / zoom / connections / case file UI | BUILT | Exercised in a real browser (Playwright, dev server on a free port) with the live demo case; no automated e2e spec yet |
| Automated entity collection (transforms into a case) | DESIGNED | Cards are added by the operator or a script from fetched sources; wiring Intel Graph transforms directly into a case is a follow-up |
| VALIDATED | — | Nothing is VALIDATED (needs independent third-party audit) |

## HealGate capability gate (F3 residual / N3) — 2026-11-28 01:41 America/New_York (`fix/healgate-capability-gate`)

Branch: `fix/healgate-capability-gate` off private `singularity-defense/command-hub` `main` @ `c25c7e0`. Local commit only — not pushed. Provenance: USER-specified (s3v3n, via Heimdall: mitigate the F3 heal-gate `monitor` gap in the existing flow), ASSISTANT-IMPLEMENTED (Grok Bot).

### Shipped
- New server-side registry `lib/selfHealing/heal-actions.ts`: heal actions declare capabilities / side effects. The only allowlisted handler is `monitor.status_read` (names: monitor, status, read, inspect, health, analyze, report, log), declared read-only with an empty side-effect set (no fs write, process spawn/kill, network mutation, or config/state change).
- `lib/selfHealing/HealGate.ts` `authorizeHeal` still enforces replay-before-heal (passed, unused, exact SHA-256 patch hash) first (472a8f4). It then resolves the handler from the registry and inspects the proposal; a Commander token is skipped only when the *resolved handler* is the read-only allowlist entry and the proposal is compatible (read-only type, action-like fields are themselves allowlisted read-only names, no mutating keys or inferred side effects). The client-supplied verb is not trusted on its own — `action: "monitor"` plus a `restart worker` / `type: "patch"` / `command` / `filesToWrite` payload is not exempt.
- Unknown, unregistered, or side-effecting actions still use the existing Commander-token primitive (`verifyCommanderToken`, bound to canonical action + `patch:<hash>` + replay id, single use). HealGate no longer calls `Governor.authorize` for the exemption, because that function would still auto-approve the name `"monitor"` via `LOW_RISK_ACTIONS` and re-open N3. Governor itself is unchanged (F2 / client path).
- Mode flags match Governor (not AutonomyGovernor): `BLACKFRAME_MODE=manual`, or `autonomy` + `GOVERNOR_MODE=gatekeeper` + `REPLAY_APPROVED_ONLY=true`, still force a token even for a genuine status read.
- Tests in `tests/selfhealing-heal-gate.test.ts`: clean monitor with no token is approved; side-effecting monitor without a token is rejected; unknown action without a token is rejected; token path still works for `heal`, side-effecting `monitor`, and an unknown action; replay-before-heal still applies to read-only monitor.

### Real vs designed

| Surface | Status | Notes |
| --- | --- | --- |
| Heal action registry + capability resolution | TESTED | `tests/selfhealing-heal-gate.test.ts` (11; 6 new) |
| Replay-before-heal ordering (472a8f4) | TESTED | Existing cases still pass; read-only monitor also requires a passed replay |
| Commander token path | TESTED | Same mint/verify binding as before |
| Typecheck + full hub suite | TESTED | `tsc --noEmit -p .` clean; `npx vitest run` 1333 passed, 13 skipped, 0 failed (173 files passed, 1 skipped) |
| VALIDATED | — | Nothing is VALIDATED (needs independent review / live operator run) |

### Limits
- Approval only: there is still no heal executor (simulated replay).
- `lib/selfHealing/Governor.ts` and `lib/AutonomyGovernor.ts` still exempt some verbs by name for their own callers; this change is scoped to HealGate.
- Token remains bound to the client-supplied action name (existing Commander-token scheme), not the handler id.

---

## 2026-11-28 02:35 America/New_York — security fix batch (route auth, token split, IDS/sensor ingest, sensor-response lane, F-findings)

Branch: `fix/security-batch-2026-11-27` off private `main` @ `c25c7e0`. Provenance: owner Christian Wilford (s3v3n) ordered the batch ("run the fixes", 2026-11-27) with item-5 parameters and the Q15 offsec allowlist decided by him; ASSISTANT-IMPLEMENTED (Grok Bot). Labels: BUILT = code exists; TESTED = exercised by an automated test on the Linux box. Nothing here is VALIDATED.

| # | Fix | Commit | Status |
| --- | --- | --- | --- |
| F3 | HealGate binds to handler capabilities (cherry-pick of `c09557b`) | `274c7ad` | BUILT, TESTED |
| F3 residual | Read-only exemption on an allowlisted proposal SHAPE (exact-case keys, one-level `analysis`, scalar values, verbs scanned) — the Heimdall payloads `payload.command` and `Command` are no longer exempt; a read-only NAME cannot carry a token for a non-fitting proposal; tokens bind to the resolved handler id (`monitor.status_read`) | `c8ecd13` | BUILT, TESTED |
| N2 / F9 / F12 | `/api/dev-operator` fail-closed auth, module-id slug allow-list + one-level containment + symlink refusal, stubs written disabled, SECURE_MODE refuses unsigned, signed installs go through `gatedSetInstallState`; `learn` source `api` | `cfac944` | BUILT, TESTED |
| Route sweep | `requireHubAuth` on every non-public `app/api` handler (73 files); CI inventory test fails on any unguarded handler unless annotated `@public-route`; browser fetch shim attaches the hub token to same-origin `/api` | `0b462d5` | BUILT, TESTED |
| N4 | `/api/evidence/postgres` takes allow-listed, parameterized queries in a READ ONLY transaction; caller SQL refused; remote TLS verified | `86cbbc6` | BUILT, TESTED (incl. PGlite real-PG run) |
| Live shell | allow-list + argv-only exec (11 verbs, flag regexes, jailed paths); anything else needs a Commander token bound to sha256(command); session-id slug + containment; every outcome in the signed `live-shell` audit stream | `b1894b3` | BUILT, TESTED |
| Loopback / Upstash | `npm run dev` / `npm start` bind 127.0.0.1 by default; docker-compose publishes `127.0.0.1:3100`; Upstash token removed from `scripts/scan-ghostlight-redis.ts` (env only) | `736a847` | BUILT, TESTED |
| CSRF | Origin + Sec-Fetch-Site + strict Content-Type on mutating `/api` calls in middleware | `7a3c724` | BUILT, TESTED |
| N6 / F5 / F12 | Token split: hub / minter / approver principals must be distinct; mint ≠ approve; self-approval refused (Commander `mby` vs requester, SHDL `requestedBy`); Commander nonces persisted; FDCE release, HAM6 reset, lane recenter, sigma-lane retune need the approver | `c4eef10` | BUILT, TESTED |
| Item 4 | IDS ingest requires the hub token; new `/api/security/sensor/ingest` = hub token + per-sensor HMAC-SHA256 or ECDSA-P256 over method/path/ts/nonce/seq/boot/sha256(body), ±60 s, persisted nonces, per-boot monotonic seq, registry + revocation, 32 KiB cap, strict `heimdall.sensor.v1`, token-bucket rate limit with drop counter | `66ce500` | BUILT, TESTED |
| Item 5 | Sensor-response lane (Tier A automatic, Tier B Commander, Q15 allowlist + engagement) | `8aa6236`, `1c46101` | BUILT; Linux suspend/quarantine TESTED; firewall + Windows UNTESTED (see TEST_MATRIX) |
| F13 | CSP `connect-src` without blanket `https:`/`wss:` (self, loopback, basemap host, validated `HUB_CSP_CONNECT_EXTRA`) | `09d7bf6` | BUILT, TESTED |
| F15 | eyes-only reader token: no fallback to `HEIMDALL_LOG_KEY`; must be ≥32 chars and distinct | `09d7bf6` | BUILT, TESTED |
| F6 | Interpreter pinned (`HEIMDALL_PYTHON_SHA256`); the verified script bytes are what runs (stdin exec, no re-read); strict `HANDSHAKE_OK` stdout line | `f66df9c` | BUILT, TESTED |
| F11 | `brain.pool:*` wildcard never covers `brain.pool:restricted` | `dd57459` | BUILT, TESTED |
| F14 | symbolic memory refuses plaintext when encryption is unavailable (opt-in only outside SECURE_MODE); tags capped 12 × 64 | `dd57459` | BUILT, TESTED |
| F8 | In-repo analogue done (Commander nonces persisted, `c4eef10`). `safe_link.py` process-local nonce lives in singular-ty-engines | — | NOT in this repo |
| Integrity | Security core pinned in the tripwire baseline (102 files) | `f0e7e87` | BUILT, TESTED |

### Sensor-response lane — parameters (Christian, 2026-11-27)

- **Tier A gate:** deterministic rule match only; severity critical with hub-computed confidence ≥85, or high with ≥90; AND at least one of ≥2 distinct sources, known-bad, or tamper. The sensor's own `confidence` is recorded but never trusted.
- **Actions:** suspend (SIGSTOP after `/proc` start-time + image check; lease 4 h, 24 h for known-bad, auto-resume), quarantine (0400 copy in a 0700 store + deny-execute on the original, which stays; no auto-restore), isolation (nft table — all but loopback, DHCP, established, witness and management hosts; auto-lift after 30 min unconfirmed or 15 min after the last witness contact; `hold` option; owner confirm = hold).
- **FP budget:** 3 suspends and 5 quarantines per 15 min, 1 isolation per 60 min, 6 actions per 15 min, 12 per day. Exceeded → deny, alert-only, flag. Commander-gated reset. Overrides can only tighten.
- **Veto list:** Windows critical set from the architecture doc, Heimdall sensor family, Ollama, the hub's own pid/cwd/node, Linux critical daemons and system paths.
- **Q15:** Commander-pinned operator allowlist (binary path + sha256, directory, signer; HMAC-signed with last-known-good fallback; hash change invalidates the entry; symlink escape refused). Engagement mode: Commander token bound to the attestation hash, 8 h default, 24 h cap, auto-expire, clock rollback = tamper; allowlisted tools' children and drops are alert-only; host-wide isolation suppressed. Allowlist/engagement suppressions are logged and never consume the FP budget.
- **Tier B:** kill and delete need a target-bound, single-use Commander token, also for allowlisted tools. Wipe and config change refuse as not implemented.
- **Witness host is deferred:** `HEIMDALL_WITNESS_HOST` / `HEIMDALL_WITNESS_PORT`. With no witness configured, isolation always lifts at the 15-min witness-loss expiry.
- **Remote hosts:** when the alert's host is not this host, the action becomes a signed order the sensor's contain executor pulls from `GET /api/security/sensor/actions` and acknowledges via a signed event. The contain executor itself is not in this repo.

### Known follow-ups (not changed in this batch)

- `lib/selfHealing/Governor.ts:21` `LOW_RISK_ACTIONS` still approves `monitor/analyze/report/log` by name. Only production caller: the client-side diagnostic `components/testing/ai-autonomy-tester.tsx` (no verifier, no heal). Left as-is to avoid breaking that panel; HealGate no longer uses it.
- `lib/AutonomyGovernor.ts` `READ_ONLY_ACTIONS` name exemption; used by `lib/nex/tools.ts` with a fixed `"read"` verb for non-destructive tools. Left as-is; tightening it changes NEX tool behavior.
- `/api/live/[module]` `db` postgres remains an authed, privileged raw-SQL console by design.
- F6: engine modules imported by `run_heimdall.py` are not pinned; the interpreter is hashed then exec'd by path (the venv path is needed for site-packages).
- The operator allowlist and lane ledger are signed with the local audit key; a local attacker who can read `local-data/secrets` can re-sign. The witness mirror from the architecture doc is the intended mitigation (deferred).
- Network-intelligence panels fetch `api.ipify.org` / `ipapi.co` from the browser; F13 now blocks that unless `HUB_CSP_CONNECT_EXTRA` allows them.

---

## 2026-11-29 07:15 America/Los_Angeles — brain coroutines refit · anti-drift · frequency bands · constellations + return-to-self

Branch: `feat/brain-antidrift-constellation` (off `singular-ty/command-hub` main `4cddf78`); engines branch of the same name off `539be7c`.
Requested by S3v3n (t1286u). Not merged, not deployed. The live :3100 container was not touched.

- Kotlin engine: LeftHemisphere refit (bounded inbox and backpressure, limitedParallelism workers, CompletableDeferred results, supervised; `post_task` awaits the real result); RightHemisphere confined dispatcher plus `rebaseline()`; new `FrequencyPulseScheduler`, `AntiDriftMonitor`, `ConstellationMaker` (supervised coroutine workers, cancel+join return-to-self, `runInterruptible` model calls); new jar actions; `--sched-fixture`.
- Hub: `lib/constellation/*` (TS port), `/api/brain/constellation`, `/brain` panel, `LeftHemisphere.release`, `RightHemisphere.rebaseline/baseHzMap`, `ANTIDRIFT_AUDIT_FILE` in `.env.example`.
- Docs: `docs/CONSTELLATIONS_ANTIDRIFT.md`.

| Surface | Status | Notes |
| --- | --- | --- |
| Hemisphere coroutines (Kotlin) | TESTED | 21 Kotlin tests (8 existing + 13 new) |
| Frequency bands → SWRR | TESTED | TS = Kotlin pick-for-pick (fixture from jar) |
| Anti-drift | TESTED | claim/secret/constraint/baseline/scope/runaway/lane/governor gates |
| Constellation deploy + return-to-self | TESTED | unit + live route smoke (dev server, BRAIN_MODEL_MODE=off) |
| Real Ollama answers inside a constellation | TESTED live | G18 Ollama qwen3-abliterated:14b, opt-in test, 16.6 s, return-to-self ok |
| Hub abort of in-flight Ollama call | PARTIAL | reported as activeAfter>0; needs AbortSignal in lib/llm |
| RunPod executor tier | PLANNED | — |

## 2026-11-29 — Harmonic Resonance AI phase 1 (SIGIL2VEC glyph nodes · Fourier spiral memory · universal gateway)

Requested by S3v3n (t1299u–t1306u). USER-ORIGINATED design; CO-DESIGNED + implemented by Grok Bot. Spec: `docs/HARMONIC_RESONANCE_AI.md`.

- `lib/harmonic/`: `signature.ts` (chroma + DFT + chord, resonance with every term), `compiler.ts` (paragraph → glyph nodes, AXIOGLYPH-style logoforms), `spiral.ts` (time-spiral + spectral retrieval index, persisted 600), `baseline.ts` (operator EMA baseline, tuning-drift thresholds), `affect.ts` (computed, felt:false), `gateway.ts` (one path for Ollama/Venice/Grok/GPT/Gemini/Groq/pods with anti-drift + return-to-self + re-encode), `pods.ts` (provider-agnostic pod interface, tunnel-only rule, free_only spend gate).
- `/api/harmonic` (token, fail-closed), `/brain` → Harmonic gateway panel, `.env.example` keys.
- Measured: the chroma/spectrum terms have a high floor with the lexical embedder, so the drift gate uses the vector term (documented).

| Surface | Status | Notes |
| --- | --- | --- |
| Glyph-node compiler | TESTED | heuristic kinds, labelled |
| Fourier spiral memory | TESTED | recall accuracy unmeasured |
| Harmonic signature / resonance | TESTED | similarity, not truth |
| Computed affect | TESTED | felt:false |
| Universal gateway (Ollama protocol) | TESTED | loopback Ollama-protocol server; live G18 Ollama opt-in |
| Cloud guests | PARTIAL | code path real; no keys present → needsKey |
| Pod interface + gates | TESTED | providers PLANNED (separate worker) |
| LoRA (phase 2), SYMTRAIN/pods (phase 3), Monero wallet | PLANNED | — |
## 2026-11-29 07:52 America/Los_Angeles — Compute · Pay · Phone (pods behind spend cap, Monero wallet, phone privacy)

Branch: `feat/compute-pay-phone` (off main `4cddf78`). Requested by S3v3n (t1304u, t1306u). Doc: `docs/COMPUTE_PAY_PHONE.md`. UI: `/compute-pay-phone`.

- `lib/pod-providers/*`: Runpod REST v2, Vast.ai v0, and Akash Console API adapters; spend gate (same allow file as the overflow ladder, budget required) + hard cap ledger + reaper; tunnel-only (22/tcp only, Ollama on pod loopback, ssh -L command generated).
- `lib/monero-wallet/*`: loopback-only monero-wallet-rpc client (RFC 2617 digest), fresh subaddress receive, send = pending request + human re-typed approval + per-payment/daily caps (off by default), vendor XMR/crypto list.
- `lib/phone-privacy/*`: provider matrix (Silent.link, JMP.chat, MySudo, Hushed), consent/TCPA guard (consent, written for marketing, STOP revocation, 08–21 local, daily cap, disclosure), JMP SMS over XMPP (`@xmpp/client` dep added), Silent.link order status.
- APIs: `/api/pods`, `/api/xmr`, `/api/phone-privacy` (hub auth). Sidebar entry. `.env.example` names only.

| Surface | Status | Notes |
| --- | --- | --- |
| Pod spend gate + cap ledger + reaper | TESTED | temp ledgers, clock hook |
| Tunnel-only specs (Runpod/Vast/Akash) | TESTED | spec level |
| Vast offers / Akash price feed | TESTED live | LIVE_NET=1 on G18 |
| Pod create→ssh→destroy (all 3) | PARTIAL | built to official API docs; not run live (no keys) |
| Akash uact↔USD | UNVERIFIED | 1 ACT≈$1, 600 blocks/h assumed |
| Monero RPC digest + caps + approval | TESTED | loopback digest peer; RFC 2617 vector; live wallet not attached |
| Consent/TCPA guard | TESTED | |
| JMP SMS (XMPP) | PARTIAL | not_configured until JMP creds |
| Silent.link order status | PARTIAL | not_configured until token |
| AI voice over SIP | PLANNED | needs SIP UA + TTS/STT |

## 2026-11-29 — Harmonic Resonance AI phase 1b: 7×7 orthogonal lattice + Echo Sync phases

Two separate axes (7 spiral types × 7 orthogonal signals) as SIGIL2VEC hub code; no external packages installed.
`lib/harmonic/{signals7,spiralTypes,lattice,interference,vibration,echoPhases,sonify}.ts`, baseline mahalanobis drift, ladder; `/api/harmonic` actions signals/recall/pluck/baseline/sonify; `GET /api/harmonic/lattice`; `/brain` Lattice 7×7 tab, Echo strip on gateway results and constellation nodes.

| Surface | Status | Notes |
| --- | --- | --- |
| Seven signals / spiral types | TESTED | heuristics, not validated |
| Lattice resonance / grid / spectrum | TESTED | computed only |
| Interference re-rank | TESTED | seeded fixture only |
| Vibration pluck | TESTED | — |
| Baseline drift (mahalanobis + embedding) | TESTED | reported, not gating |
| Echo Sync phases | TESTED | lifecycle labels |
| Sonify | EXPERIMENTAL | off by default |
| Mesh / Kotlin LatticeBridge / GPU adapters | PLANNED | phase 2+ |
- 2026-11-29 09:45 PT — Harmonic brain modularised into 7 hub add-ins (sigil2vec, spiral-memory, lattice, anti-drift, pods, gateway, sonify[EXPERIMENTAL]) with dependency-aware one-click install (`/api/harmonic/addins`, Marketplace "Harmonic add-ins", `/brain` Add-ins tab); `/api/harmonic` + lattice route return 409 `addin_disabled` for switched-off add-ins. Cross-hub publishing: `scripts/harmonic-addins-pack.mjs` (import-closure check, sha256 packs + index) and `scripts/install-addin.mjs` (ed25519 index verify → hashes → paths → host files → copy, no execution). Packs are unsigned until the operator signs the index.
## 2026-11-29 07:45 America/Los_Angeles — free/cheap overflow ladder + spend gate + DIMM restore (G18)

Branch: `feat/overflow-ladder` (local worktree `/home/s3v3n/command-hub-overflow` on the G18, off `main` 4cddf78). Not merged; the live `:3100` hub is untouched (GB-76 sidebar work is in the main checkout).

### Shipped

- `lib/overflow-ladder/spend-gate.ts`: port of termux_engine `_spend_allowed`. free_only by default; paid needs `local-data/spend-gate.allow` with `i-approve-spend` (optional `budget_usd=`, `expires=`). Env alone can't open it. Cost tier by host: `*.runpod.*` paid, private/tailnet existing-pod, anything else unverified.
- `lib/overflow-ladder/ladder.ts` + `GET/POST /api/overflow`: R0 local Ollama → R1 RunPod pod via private tunnel (`RUNPOD_OLLAMA_URL`, public hosts refused) → R2 RunPod serverless (gated). Blocked/refused/unconfigured rungs send no request.
- Gate also wired into the existing paths: paid RunPod backend is dropped from the `/api/compute` pool, and fabric `runPodChat` / `runPodSubmitJob` refuse paid endpoints without the allow file.
- `/compute` → Overflow ladder panel (BLACKFRAME styling; 3-up at xl, stacked below so nothing orphans or truncates).
- `scripts/overflow/start-tunnel.ps1` (ssh -L 127.0.0.1:11435 only; -Status/-Stop), `scripts/overflow/set-overflow-env.sh` (allowlisted keys only, backup, silent key prompt).
- DIMM: `dimmctl.sh` vendored to `scripts/dimm-drive/` (real /dev/shm size, `DIMM_HARD_CAP_GB`), path fallback to `local-data/dimm-drive`, runner image installs python3, compose `shm_size: 2gb`.

### Tested

| Surface | Status | Evidence |
| --- | --- | --- |
| Spend gate | TESTED | tests/overflow-ladder.test.ts (14) + live: R2 `https://api.runpod.ai/...` BLOCKED, no request sent |
| R0 local Ollama | TESTED | preview :3101 chat answered by local model via host.docker.internal:11434 |
| R1 tunnel overflow | TESTED (simulated) | R0 pointed at a dead port, R1 = Windows Ollama standing in for an ssh -L pod → answered on R1. No real pod used. |
| R1 public URL refusal | TESTED | `http://203.0.113.10:11434` → REFUSED |
| R2 paid serverless | PARTIAL | gate path tested; no live endpoint (no key, no spend approved) |
| DIMM status | TESTED | preview: dimmctl status ok, shm 2 GiB, cap 2 GB. `create` not run. |
| /compute UI zoom 67–200% | TESTED | Playwright on the G18: no horizontal overflow, cards aligned, Test ladder click → answer |

Not built on purpose: multi-account rotation, burner accounts, pod create/start from the hub.

## 2026-11-29 10:30 America/Los_Angeles — EchoNexus Prime 42 merged into Command Hub

Requested by S3v3n (t1350u GPT-recovered master architecture, t1351u "merge it all with what we already have"). USER-ORIGINATED design; merged + implemented with Grok Bot. Doc: `docs/ECHONEXUS_PRIME42.md` (12-layer gap map). UI `/echonexus`, API `/api/echonexus`.

- Merged GB-80 `feat/overflow-ladder` (2157d0a) — it was not on main (BUILD_LOG union only conflict).
- `lib/echonexus/heimdall.ts`: one router over GhostRelay (capability/privacy/resources) + MODEL_REGISTRY role picks + Harmonic PodRegistry + overflow ladder + cloud guests; execution through the Harmonic gateway / ladderChat. No fork of any existing router.
- `lib/echonexus/bridge-policy.ts` + `config/echonexus/MCP_POLICY.yaml`: default-deny MCP/GhostRelay bridges, single-use operator approvals bound to subject+args, SHA-256 hash-chained audit. Shared contract for GB-84 companion / GB-86 phone (`checkBridge()`).
- `lib/echonexus/whispermesh-envelope.ts` + `chain.ts`: sealed, parent-linked inter-AI envelopes; planner→reasoner→verifier→synthesizer chain archived to GhostRoot.
- `lib/echonexus/ghostroot.ts`: read-only search across Ghostlight Vault, Obsidian, SIGIL2VEC, spiral memory, sigils (per-source scores, no blended relevance).
- `lib/echonexus/sigil-registry.ts`: SIGIL2VEC glyph entities with semver + sha256 integrity (register = bridge approval for agents).
- `config/echonexus/{MODEL,NODE}_REGISTRY.yaml`: G18 RTX 5080 active, older rigs retired; abliterated roster probed live; historical 20-family roster kept as reference.
- Add-ins `enx-heimdall`, `enx-bridges`, `enx-ghostroot`, `enx-sigils`, `enx-chain` (one-click), module `echonexus-prime42` (nav).

| Surface | Status | Notes |
| --- | --- | --- |
| Heimdall unified router | TESTED | injected-lane tests; live row below |
| Bridge policy + approvals + audit chain | TESTED | — |
| WhisperMesh envelope + chain | TESTED | integrity only, not encryption |
| GhostRoot search | TESTED (markdown) | vault/spiral live row below |
| Sigil registry | TESTED | — |
| Σ3D-SYMTRAIN CUDA trainer | see engines `feat/symtrain-cuda` | gate ≥ 0.95 held-out |
| Omniverse / Isaac Sim, MirrorNet, standalone MCP server, Aether-Lite, ΣC³-L/VANTAS | PLANNED | — |

Live on G18 (main e0f2784 + local build merge of GB-86 phone-live 982db3f, 10:43 PT, backup image `command-hub:backup-pre-echonexus-20261129-1033`):
- `/`, `/echonexus`, `/phone-voice` 200; `/api/echonexus` and `/api/overflow` 401 without the token.
- CHAT call through Heimdall → local `huihui_ai/qwen3-abliterated:14b`, 37.5 s, real answer ("SSH uses TCP port 22 by default.").
- PRIVATE tag + remote-ok → lockedPrivate, 0 remote candidates ok. `git push` by companion → approval_required with approval id; `runpod create_account` → denied. Audit chain verified (8 rows).
- Sigil `SIGIL-ANCHOR-001` registered with a nomic-embed-text embedding, integrity ok.
- Bug found live: REASON/CODE had no usable lane: GhostRelay infers capabilities from model names (only `mixtral` ⇒ reasoning, `*coder*` ⇒ code), so the registry's qwen3-30b pick was refused and the 4-seat chain stopped at the planner. Fix: when the operator registry names a probed-present model for REASON/CODE, Heimdall asks GhostRelay for `text` with that model as preference (`relayCapability` in the plan). Test added (21/21).
- Σ3D-SYMTRAIN CUDA run on the RTX 5080 (engines `feat/symtrain-cuda` 8905e35): 45 font families (29 train / 7 val / 9 test, family-disjoint), 6264/504/648 samples, 14 epochs in 5.9 s, held-out test 0.9691 (clean 0.9877, centroid 0.9537, chance 0.1111) → gate (≥ 0.95) passed, 3 artifacts registered. First registration wrote the host staging path as `storagePath`, so the hub listed the pack unverified; path rewritten to the container path and the script fixed.
- Ghostlight Vault: unavailable (no ChatGPT export imported yet). Ladder: runpod-tunnel / runpod-api unconfigured (no operator keys). No cloud keys present.
- 10:57 PT re-verify (main 5f0afc1): REASON/CODE now route local to qwen3-abliterated:30b-a3b; trained pack listed verified (test 0.9691, chance 0.1111, 9 glyphs). Chain: verifier hit the 120 s default → seats now get 300 s (5f0afc1); then synthesizer got Ollama HTTP 400 — Ollama log: "request (4955 tokens) exceeds the available context size (4096 tokens)". Fix f009e49: prior-seat context shares a 9000-char budget (cut marked; full text stays in envelopes), seat errors carry lane reasons.
- 11:21 PT final live (main f009e49 + local build merges of GB-86 phone-live 982db3f and GB-84 ch-companion-ai d1b2c14, so the 10:50 companion deploy is not regressed; backup `command-hub:backup-pre-echonexus-20261129-1108`): `/companion` `/phone-voice` `/echonexus` 200; 4-seat chain ok on qwen3-30b (26 s / 23 s / 41 s / 37 s, 127 s total), 5 envelope hops verified, archived; audit chain ok (34 rows); sigil get 200 with integrity ok.

## 2026-11-29 — Phone · Voice suite (feat/phone-voice-suite)

The companion brain answers and places phone calls and SMS through a Twilio line. Every outbound call or text goes through consent, the TCPA guard, the DNC list and a 2-minute confirm token. Speech-to-text runs locally on the 5080 (faster-whisper sidecar). The voice is ElevenLabs, female, and its tone is tuned by a UCB1 bandit scored on real caller prosody. Prosody is measured as F0, RMS, semitone spread and onset rate, with per-caller baseline z-scores. Memory is kept per caller and needs remember-consent. Operator privileges need STIR/SHAKEN attestation A or a PIN. There is a defensive SS7 threat model, an eSIM verdict and an XMR-first vendor checkout. The suite ships as five marketplace add-ins, each with a one-click installer (`bash scripts/addins/install.sh <id>`). Full doc: `docs/PHONE_SUITE.md`.
- Code: `lib/phone-suite/*`, `app/api/phone-suite/**`, `/phone-voice`, `scripts/phone-suite/{stt_server,webhook_gate}.py`, `scripts/addins/*.sh`, `modules/{voice-pipeline,phone-line,telecom-defense-pack,esim-assessor,xmr-checkout}`.
- Security: `lib/security/csrf.ts` is untouched (integrity pin). The webhook gate forwards only the four Twilio paths and re-encodes Twilio's form body as a JSON `{params}` envelope. `readTwilioWebhook` verifies X-Twilio-Signature over those params. Audio clips are HMAC capability URLs (per-install key, chmod 600, 10-minute expiry). The tunnel only ever reaches the gate on 127.0.0.1:9311, never :3100.
- Not done: no accounts were created; the voice line is PLANNED until the Twilio and ElevenLabs keys exist. The add-in index `public/registry/phone-suite-addins.json` is PENDING_SIGNATURE because the registry signing key is not on G18.

## 2026-11-29 11:15 PT — /companion is now the Companion AI chat; the device bridge moved to /device-bridge-mobile
- `/companion` is now a streaming chat with the local AI twin (`components/companion-ai/CompanionChat.tsx`). Tokens stream from Ollama `/api/chat` as NDJSON through the Harmonic gateway. The final reply, checked for anti-drift, replaces the streamed draft. Encrypted local threads (`local-data/companion/threads.enc`) support list, new, rename and delete. Replies render markdown with copyable code blocks. The model picker lists the installed Ollama models from a real `/api/tags`, plus the GB-80 ladder and any cloud provider that has a key. The health dot is a live Ollama round trip, polled every 20 s. Stop sends a real abort and the partial reply is kept. Regenerate truncates the thread to the last user turn. The spiral-memory toggle switches between Harmonic recall plus remember and a stateless turn. A capability strip shows the grant mode of each tool, with PLANNED tools marked as such. The presence orb is driven by real state (offline, thinking, speaking). The operator panel (approvals, permissions, add-ins, curriculum, pods, settings) is in `CompanionOps.tsx`.
- The old `/companion` pages (device bridge, ADB, mobile, Learn Mode, PWA) moved to `/device-bridge-mobile`. That includes the layout, manifest, icons and SW. There are 308 redirects for `/companion/{bridge,assistant,hub-view,devices}`. A kill-switch SW at `/companion/sw.js` unregisters the old PWA. Sidebar, chrome, palette and docs are updated.
- The model transport never sends an Ollama `think` param. The only thinking control is the `/no_think` prompt tag for qwen3, so models that reject thinking, such as mistral-small3.2, work.

## 2026-11-29 11:40 PT: Companion fast-follow is live on G18 :3100 (image 6799c62, built 11:31 PT)
- Models registry: Nova's picks, the GPT t1350u roster and the EchoNexus registry, 41 rows in total. Installed status comes from Ollama `/api/tags` (EchoNexus `/api/models` is used when present). 29 rows carry an exact `ollama pull`, abliterated first. `think` is sent only to models whose `/api/show` lists thinking: qwen3 14b, 30b-a3b and qwen3.8:27b are true; mistral-small, mistral-small3.2 and mistral-small-abliterated are false. `num_ctx` is 8192.
- Picker: ★ default = `huihui_ai/qwen3-abliterated:14b` (live run: 60–61 tok/s). ⚡ fast/coder = `huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M` (live run: 83–90 tok/s). The dev lane now prefers the 30b-a3b when it is installed.
- Bridges (EchoNexus `checkBridge()` runs in-process as the second gate): vault, filesystem, git, sigil2vec, model and web are RUNNABLE. runpod is PARTIAL (no operator pod keys). system is PARTIAL (status only).
- Hermes Agent: not reachable at `http://host.docker.internal:8642/v1` (nothing is listening on :8642 in WSL). It stays out of the picker until it is reachable, and its tools are labelled PARTIAL.
- Deploy tree = main f77beb0 + fix/gb76-home-shell + wt-phone-live 982db3f + GB-76 uncommitted WIP (globals.css, sidebar). It is a superset of the 11:18 EchoNexus image. Rollback: `docker image tag command-hub:pre-companion-chat command-hub:latest` and recreate.

## 2026-12-05 09:55 America/Los_Angeles — /ai-hub engine chat persistence (GB-114)

Branch: `feat/ai-hub-chat-persistence` (private `singular-ty/command-hub`), cut from `5c02036` (G18 working branch `feature/companion-operator-pack`).

### Why
AXIOS chat on `/ai-hub` lived only in React state (`components/engines/EngineChat.tsx`), so a refresh (Firefox tab restore reloaded the tab at ~09:17 PT) dropped the whole transcript, and the model never saw earlier turns. The hub did not log request bodies, so nothing server-side could restore it. The 18 AXIOS replies were recovered from Firefox's HTTP cache (see `Desktop/AXIOS-recovered-chat-2026-12-05.md`); user turns were not recoverable.

### Shipped (add-only)
- `lib/ai-chat/store.ts`: SQLite (`node:sqlite`) store in the hub-data volume, default `<cwd>/data/ai-chat/chats.sqlite` (dir mode 0700, WAL). Tables `conversations`, `messages`. No deletes: "archive" hides a thread. Overrides `HUB_AI_CHAT_DB` / `HUB_DATA_DIR` (documented in `.env.example`).
- `lib/ai-chat/schemas.ts`: zod schemas (engine id, create/seed, patch, list query). Adds dependency `zod@^3.25.76` (package.json + lockfile).
- `GET/POST /api/ai-chat/conversations`, `GET/PATCH /api/ai-chat/conversations/:id`: `requireHubAuth` (mutations `requireInSecureMode`), zod-validated.
- `POST /api/engines/:engine/chat`: optional `conversationId`. When present the server loads the last 30 turns from the store, takes only the newest user message from the client, saves it before the model call and the reply after (errors stored with meta `error`, never fed back as context). Without `conversationId` behaviour is unchanged. A store failure falls back to the stateless path and reports `persisted:false`.
- `EngineChat.tsx`: loads the saved thread on mount, thread picker + New button, "saved to hub / saved in browser only" indicator, localStorage write-through (`hub.aichat.v1:<engine>`), and migrates a localStorage-only transcript into the server store on the next send. Ghostlight classes unchanged.

### Not done / notes
- Plaintext at rest (like the other hub-data stores). The Companion AI threads are encrypted; wiring the same encryption into this store is a follow-up if wanted.
- Not deployed. Deploy only after `deploy <hash>`.

## 2026-12-06 21:45 America/Los_Angeles — AURORA BLACK (feat/aurora-black, private singular-ty only)
Base `103d22c` (G18 snapshot). The snapshot's rollback of 79 files and its fail-open bridge-policy were restored to `5c02036` (docs/AURORA_BLACK_SNAPSHOT_RESTORE.md).
Shipped (add-only): boot auth (invite → argon2id password → RFC 6238 TOTP), signed/hashed/expiring/revocable invites (admin page + CLI, HUB_APPROVER_TOKEN), pods panel, portal waiver + zip with SHA-256, AURORA BLACK monochrome theme, UI relabel (Sync Hold), echonexus-signal-lock skill pack (off by default, measured), Windows launcher + shortcut script, prereq scan, contribution bundles, configurable data roots (/g18/*, /engines).
Verified: tsc 0 errors; `npm run build` OK (Next 15.5.29); vitest 212 files / 1779+ tests passing; parity 0 missing; route smoke on :3200 140/140 pages anon + session, 166/166 APIs anon, 8/8 key APIs authed.
Not deployed. Live :3100 untouched. Deploy only after `deploy <hash>`.

## t1756u / t1762u (2026-12-06, America/Denver)

- User-ordered removal of the Conscious Terminal and consciousness feature surfaces on feat/aurora-black. Forecast / v0 / Heimdall engines relocated to `lib/signal` and `lib/v0`. Old `/conscious-terminal` (and related) routes 301 to `/dev/terminal`. Recorded in `config/aurora/user-removed.json` as a parity exception.
- EchoNexus Signal Lock registered under AURORA id `aurora-signal-lock` (alias `echonexus-signal-lock`, display name EchoNexus Signal Lock at `/ai/skills`). SKILL.md / CHANGELOG.md / evals left verbatim. Installer also at `scripts/skills/install_echonexus_skill.sh`.

## t1763u layout (2026-12-06, America/Denver)

- New `/ops/control-plane` for the Command Hub control plane (Kotlin coroutine brain + TS runtime; real APIs; not the Off-Sec lab C2).
- OSINT, graphs, phone tools and privacy each have one canonical home; old routes 301 or query-aware permanent-redirect; Device Bridge PWA kept at `/device-bridge-mobile` with a cross-link.
