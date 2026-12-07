# Test matrix

Append-only. Add rows; do not delete or rewrite other branches' results.

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-15 02:46 | Heimdall health | Probes + heartbeat TTL; unapproved restart stays pending; approved restart is recorded `approved_not_executed` | 5/5 `tests/heimdall-health.test.ts` passed | TESTED probes; restart execution DESIGNED | Commander-approved live service restart on a safe host |
| 2026-11-15 02:46 | GhostRelay adapters | Local Ollama probed; remotes including Anthropic + OpenRouter are `not_configured` without env; keys never returned | 4/4 `tests/ghostrelay.test.ts` passed | TESTED | Live paid providers once keys are in the vault |
| 2026-11-15 02:46 | GhostRelay route classes | PRIVATE stays local / never remote; FAST small local or Groq if remote-ok+key; DEEP rejects 0.5B, uses Mixtral or RunPod; VISION uses present LLaVA only; GPU HEAVY does not invent a GPU | 9/9 `tests/ghostrelay-classes.test.ts` passed | TESTED policy | Live LLaVA / MiniCPM-V install; live RunPod endpoint; host with nvidia-smi |
| 2026-11-15 02:46 | GhostRelay HTTP | not_configured skips fetch; PRIVATE/local-only skip fetch; injected Anthropic/Groq/OpenRouter POST hits real public URLs and does not return keys; no simulated completion when unset | 5/5 `tests/ghostrelay-http.test.ts` passed | Gate TESTED; live paid HTTP untested here (no keys) | Vault-configured key + measured `complete` against the provider |
| 2026-11-15 02:46 | WhisperMesh compute events | Route/artifact events on system bus; artifacts by sha256; no prompt bodies | 3/3 `tests/compute-events.test.ts` passed | TESTED | Load under a live hub with multiple producers |
| 2026-11-15 02:46 | SignalFrame compute/job Frame | View-model shows route, model, node, transport, provenance; empty snapshot does not invent a job; template is operations / not "MESH ACTIVE" | 4/4 `tests/compute-job-frame.test.ts` passed; browser e2e 1/1 `tests/e2e/signalframe-compute.spec.ts` (2026-11-15 03:10) | TESTED view-model + browser | — |
| 2026-11-15 02:46 | SigPodModule retarget | Connection label from probed nodes; node view does not invent a GPU | 2/2 `tests/sigpod-module-view.test.ts` passed | TESTED helpers; module now fetches `/api/sigpod` | Browser pass of the legacy CommandHub module |
| 2026-11-15 02:46 | Compute fabric (already on main) | Nodes, models, policy, jobs, artifacts, snapshot | 38/38 `tests/compute-fabric-*.test.ts` passed | TESTED | — |
| 2026-11-15 02:46 | Typecheck | `tsc --noEmit` | 5 pre-existing errors (`lib/caller/demo.ts`, `lib/live/osint.ts`, `tests/live-backends.test.ts` ×3); no new errors from this branch | Known pre-existing | Those three files are outside this slice |
| 2026-11-15 02:46 | CI `build-and-scan` | GitHub Actions on PR #3 | FAIL at typecheck — same 5 pre-existing errors as merged PR #2 | CI not green for pre-existing tsc | Fix the five inherited tsc errors on a dedicated branch |

---

## Cross-repo run — 2026-11-15 02:46–02:49 America/New_York (Grok Bot, private main heads)

Heads: command-hub `6a65ebf`, singular-ty-engines `f6912f0`, soundcheck `67fa32b`, ghostlight-vault `74eb91c`.

| System | Tests | Result | Last run (ET) | Untested parts | Why | What testing requires |
| --- | --- | --- | --- | --- | --- | --- |
| Command Hub (whole suite) | `npx vitest run` — 40 files | 250 passed, 1 failed, 2 skipped (253) | 2026-11-15 02:49 | Failure: `tests/registry-index.test.ts` › bundled index signature verify. Skips: radare2 / Ghidra in `re-workbench` | `public/registry/modules.json` no longer matches `modules.json.sig` against `registry.pub`; radare2 and Ghidra aren't installed on this box | Re-sign `modules.json` with the operator's ed25519 private key (don't commit the key); install radare2 + Ghidra headless |
| Brain Hemisphere (TS) | `tests/brain-hemisphere*.test.ts` | 20/20 passed | 2026-11-15 02:49 | Long-run learning on real workloads | Unit tests use seeded tasks | Run the runtime against real hub jobs for a day and compare lane latencies |
| Brain Hemisphere (Kotlin) | `./gradlew test` (`ty.brain.LearningTest`) | 8/8 passed | 2026-11-15 02:48 | On-device (Android/Termux) run | No device attached | Pixel or other Android with the built jar/APK |
| Compute fabric | `tests/compute-fabric-*.test.ts`, `compute-jobs`, `compute-router` | 52/52 passed | 2026-11-15 02:49 | Remote GPU node, RunPod | No GPU on this host; no `RUNPOD_ENDPOINT` | GPU host with `nvidia-smi`; operator RunPod endpoint key in vault |
| Heimdall / GhostRelay / WhisperMesh / SignalFrame Frame | spine tests (see rows above) | passed in full suite | 2026-11-15 02:49 | Live paid providers, restart execution | No keys here; restart deliberately not executed | See 02:46 rows above |
| Ghostlight Vault | `tests/run_all.sh` (packaged smoke + e2e: Gemini importer, REST auth, MCP round trip) | All passed | 2026-11-15 02:47 | Full real-export ingest at scale; tunnel uptime | Test uses fixtures, not the full archive | Ingest the full ChatGPT + Gemini exports into a throwaway vault and time FTS queries |
| SoundCheck | `pytest` | 39/39 passed | 2026-11-15 02:47 | Accuracy on real human / synthetic / replay speech; probe decoder (Phase II) | Only synthetic numpy fixtures exist; decoder is a WIP stub | Labelled real recordings under `datasets/{human,synthetic,replay}`, then `soundcheck.py train` + held-out eval |
| Engines (AXIOS, Heimdall lens, EchoNexus, OB-1, Shadowvox, Nova Prime, termux_engine) | `SMOKE.md` command set (11 commands) | 11/11 exit 0 | 2026-11-15 02:48 | Live model replies | `--demo` runs print labelled template replies, not model output | Wire runners to a live model (local Ollama or a keyed provider) and assert real replies |
| Σ3D-SYMTRAIN | none automated | — | — | Training | `trainer.py` uses `fake_metrics` (dry-run) | Real training loop (`feature/symtrain-real`) with measured loss |
| Harmonic Encryption Core | manual roundtrip only | passed (manual) | earlier on 2026-11-15 | Automated test | No test file yet | Add pytest for `scripts/quantum-harmonic-shadow-encoder.py` encode→decode roundtrip |
| SHDL runtime | — | — | — | Everything | `feature/shdl-runtime` in progress | Merge branch, then add tests |
| Project registry | `python3 docs/progress/registry/validate_registry.py` | VALID | 2026-11-15 02:49 | — | — | `pip install jsonschema` |

## SHDL runtime + blue-team fixes — 2026-11-15 02:50 America/New_York (`feature/shdl-runtime`, supersedes the "SHDL runtime — in progress" row above)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-15 02:50 | Blue-team F1-F7, F9, F10 (hub) | Each fix has a test that failed first: governor randomness/deny-by-default, approved:true ignored, replay-before-heal gate, sigma-lane auth, setLane drift, handshake auth/pin/env, auth fails closed, install gate | 33/33 across `tests/{commander-token,autonomy-governor,selfhealing-governor,selfhealing-heal-gate,sigma-lane-auth,sigma-lane-drift-hold,heimdall-handshake-route,api-auth-fail-closed,registry-install-gate}.test.ts` passed | TESTED | Operator sets `COMMANDER_TOKEN_SECRET`, `HEIMDALL_HANDSHAKE_SHA256`; re-sign registry |
| 2026-11-15 02:50 | F8 safe_link (engines repo) | Stale, future, replayed, unknown-field, missing-nonce envelopes rejected; tamper still rejected | 7/7 `tests/test_safe_link_freshness.py` (failed 7/7 before); `smoke_safe_link.py` OK | TESTED in-process | Persistent nonce store for cross-process replay |
| 2026-11-15 02:50 | SHDL C³-L | Lanes, assignment, two-phase calibration, drift detection, recenter, scopes | 10/10 `tests/shdl-c3l.test.ts` passed | TESTED | — |
| 2026-11-15 02:50 | SHDL ΣC²-L | R1-R8, precedence, approval hash binding, single use, TTL, coveredBy | 13/13 `tests/shdl-sigma-c2.test.ts` passed | TESTED | Per-person approver identity (DESIGNED) |
| 2026-11-15 02:50 | SHDL HAM-6 | A/D math, thresholds, not-measured axes, calibrate/reset | 7/7 `tests/shdl-ham6.test.ts` passed | TESTED | — |
| 2026-11-15 02:50 | SHDL FDCE | detect→isolate→reload→recheck→release, hold, Commander release | 5/5 `tests/shdl-fdce.test.ts` passed | TESTED | Corrective context into model prompt (not built) |
| 2026-11-15 02:50 | SHDL engine integration | 8 offline (scripted ModelClient test double) + 2 live against this box's Ollama (`qwen2.5:0.5b`, `nomic-embed-text`) | 10/10 `tests/shdl-integration.test.ts` passed (live tests skip when Ollama is down) | TESTED | Cloud model mode with a vault key |
| 2026-11-15 02:50 | SHDL optical ingest | Schema, hash (compact + Python form), delta consistency, fixture refusal, lambda_tier drift | 7/7 `tests/shdl-optical.test.ts` passed — FIXTURE data only | BUILT; hardware DESIGNED | Phase 9 breadboard sending real messages |
| 2026-11-15 02:50 | `/api/shdl/*` | auth required, ask 200/202, approvals, optical 422 | 5/5 `tests/shdl-api.test.ts` passed; live dev server: 401 without token, 3 asks answered by Ollama, HAM-6 5/6 axes measured, `/shdl` 200; browser e2e 1/1 `tests/e2e/shdl.spec.ts` (2026-11-15 03:10) | TESTED routes + browser | — |
| 2026-11-15 02:50 | Full suite (branch) | `vitest run` | 340 passed, 1 failed (pre-existing `registry-index` signature), 2 skipped — 56 files, after merging main with PR #2 + #3 | Known pre-existing failure | Registry re-sign with operator key |
| 2026-11-15 02:50 | Typecheck (branch) | `tsc --noEmit` | Same 5 pre-existing errors; 0 new | Known pre-existing | Dedicated fix branch |
| 2026-11-15 02:55 | VISION install | Official moondream2 GGUF + mmproj SHA-256 match; local Q4_K_M SHA recorded; `ollama create` reports vision | Verified on this host | TESTED install | Re-run `sha256sum -c` after any recopy of the blobs |
| 2026-11-15 02:55 | GhostRelay VISION live | Probe marks moondream2 present/available/vision; VISION class routes local to moondream2; live descriptions of the red-square/blue-bar fixture were non-empty measured sentences (one named white and red; a later re-run named white, blue, and red) | `tests/vision-live.test.ts` (2/2, latest 49208ms) | TESTED on this box | Broader fixtures if accuracy must be scored; wording varies between runs |
| 2026-11-15 02:55 | NEX route class | Operator override; images→vision; private tags; default local-only→private | 4/4 `tests/nex-route-class.test.ts` | TESTED | — |
| 2026-11-15 02:55 | NEX tool gate | Destructive tools denied without a verified Commander token bound to the action; read-only tools pass via authorize("read"); client booleans are not approval | 4/4 `tests/nex-tools.test.ts` | TESTED gate | Live Commander-token destructive tool still has no registered handler that mutates the system |
| 2026-11-15 02:55 | NEX loop (test double) | Pool context assembled; vault unavailable is labeled; provenance recorded; VISION route to moondream2 in a probe hook; destructive tool denied mid-turn | 3/3 `tests/nex-loop.test.ts` | TESTED (injected client in tests/ only) | Live text turns against qwen2.5:0.5b on a running hub |
| 2026-11-15 02:55 | NEX /nex page | Built; shows transcript + route traces from `/api/nex` | browser e2e 1/1 `tests/e2e/nex.spec.ts` — live local-model reply and route trace rendered (2026-11-15 03:10) | TESTED | — |

## Browser e2e (Playwright Chromium) — 2026-11-15 03:10 America/New_York (`test/e2e-pages`)

Run: `npm run test:e2e` against a live hub on this box (`next dev` at 127.0.0.1:3100, `HUB_API_TOKEN` set for the run, local Ollama at 127.0.0.1:11434). Screenshots written to `test-results/screenshots/` (gitignored, not committed). `/glyphsnap` has not landed on main and was skipped. In-flight branch files were not edited.

| Date (America/New_York) | Surface | What was asserted | Result | Maturity | Still untestable / next |
| --- | --- | --- | --- | --- | --- |
| 2026-11-15 03:10 | Unauthenticated API | `POST /api/nex`, `GET /api/brain/runtime`, `GET /api/shdl`, `POST /api/sigpod` `add_node` without a token return 401 | 4/4 `tests/e2e/auth.spec.ts` | TESTED | `POST /api/sigpod` refresh/status remains an unauthenticated read on main (documented) |
| 2026-11-15 03:10 | `/brain` | After the in-memory token field is filled, pool size and model mode match `GET /api/brain/runtime`; page is not left on `unauthorized` | 1/1 `tests/e2e/brain.spec.ts` | TESTED | Browser ask-and-answer through TOKEN_FALLBACK on a populated operator pool |
| 2026-11-15 03:10 | `/shdl` | After the token field is filled, HAM-6 status / measured-axes count, embedder, model mode, and lane ids match `GET /api/shdl` | 1/1 `tests/e2e/shdl.spec.ts` | TESTED | Browser Commander approval / release flow |
| 2026-11-15 03:10 | `/sigpod` | Node id `hub-local`, reachability, CPU model / logical CPUs, present model names, and RunPod status match `GET /api/sigpod` | 1/1 `tests/e2e/sigpod.spec.ts` | TESTED | Legacy CommandHub SigPodModule browser pass (separate surface) |
| 2026-11-15 03:10 | `/signalframe/compute` | Measured Frame heading; RunPod status from the snapshot; no invented "MESH ACTIVE"; empty job stays empty | 1/1 `tests/e2e/signalframe-compute.spec.ts` | TESTED | Frame with a live submitted job / route (none in the isolated e2e data dir) |
| 2026-11-15 03:10 | `/nex` | Authenticated turn through the live local model; page shows the unique operator marker, the model reply, route class, model name, route id, and provenance | 1/1 `tests/e2e/nex.spec.ts` | TESTED | The `/nex` form still does not attach a hub token (e2e seeds the turn via the API) |
| 2026-11-15 03:10 | `/glyphsnap` | Page not present on private main (404); spec skips rather than inventing assertions | 1 skipped `tests/e2e/glyphsnap.spec.ts` | DESIGNED (page not on main) | Add real-data assertions when `/glyphsnap` lands |
| 2026-11-15 03:10 | E2E suite | `npm run test:e2e` (headless Chromium) | 9 passed, 1 skipped, 0 failed — 10 tests, 13.4s Playwright (29s including hub start + Ollama pre-warm) | TESTED on this box | GitHub Actions CI has no local Ollama; e2e is not in the required CI job |
| 2026-11-15 03:10 | Typecheck (branch) | `tsc --noEmit` | Same 5 pre-existing errors; 0 new | Known pre-existing | Dedicated fix branch |

## Real-data sweep — 2026-11-15 03:50 America/New_York (`fix/real-data-sweep`, rebased on main `f314198`)

Unit tests run with `vitest` on this box. "Guard" = `tests/no-fake-values.test.ts`, which fails if a removed fake source (random walk, canned array, fixed metric) comes back in that file.

| Date (America/New_York) | Surface | What was asserted | Result | Maturity | Still untestable / next |
| --- | --- | --- | --- | --- | --- |
| 2026-11-15 03:50 | Typecheck | `tsc --noEmit` (clean, tsbuildinfo deleted) | 0 errors (was 5); `tests/typecheck-regressions.test.ts` 2/2 | TESTED | — |
| 2026-11-15 03:50 | Home dashboard | sys snapshot → cards, health → module rows, audit → activity, overall status; `cpu.instantPct` delta | `home-live` 6/6, `sys-cpu-instant` 1/1 | TESTED (unit) | Browser pass of `/` against a live hub |
| 2026-11-15 03:50 | Phone suite (adb) | device list / battery / packages parsing, API error surfacing | `real-adb-client` 6/6 | TESTED (unit) | No Android device attached to this box; needs a USB/adb-over-TCP device |
| 2026-11-15 03:50 | SIGINT spectrum | freq parsing/clamp, rtl_power CSV parse, peaks, downsample, "no receiver" state | `rtlsdr` 5/5 | TESTED (unit); live DESIGNED | No RTL-SDR dongle or `rtl_power` on this host; needs both |
| 2026-11-15 03:50 | AI autonomy tests | suite discovery, vitest JSON parse, real spawn of the suites | `autonomy-runs` 5/5 | TESTED | — |
| 2026-11-15 03:50 | Network map / 3D graph | /proc/net/dev rates, ip -j / arp parsing, deterministic layout | `topology` 4/4 | TESTED (unit) | Browser render check |
| 2026-11-15 03:50 | Messages | byte entropy / profile, HTML escaping | `message-metrics` 3/3 | TESTED | — |
| 2026-11-15 03:50 | BeastWagon | gpsd TPV parsing, nullable readings | `beastwagon-view` 3/3 | TESTED (unit) | No gpsd / vehicle telemetry on this box |
| 2026-11-15 03:50 | Harmonic monitor | FFT bin → dB at Hz | `harmonic-monitor` 2/2 | TESTED (unit) | Mic capture needs a browser with a microphone |
| 2026-11-15 03:50 | IRONMIRROR logs | IDS detections → log rows | `ironmirror-logs` 1/1 | TESTED | — |
| 2026-11-15 03:50 | Legacy module loader | import parsing, doc comment, real scan finds `LiamERD` mounted by `app/intelligence/erd` | `legacy-scan` 4/4 | TESTED | — |
| 2026-11-15 03:50 | LiamERD board | sanitize (dangling links, bad photo URLs), grid placement, disk round-trip, empty start | `erd-board` 3/3 | TESTED | Browser drag/save pass |
| 2026-11-15 03:50 | Anti-suppression | no detection without observed text; deterministic match | `anti-suppression-safety` 2/2 | TESTED | — |
| 2026-11-15 03:50 | v0 bridge | model reply attribution; honest no-provider / failure text | `v0-reply` 3/3 | TESTED (unit) | Live reply needs an LLM key or a reachable Ollama in the browser session |
| 2026-11-15 03:50 | Forecast / threat-intel / CCTV import | every fixed confidence carries a basis label; values unchanged | `forecast-confidence-basis` 1/1, `threat-intel-weights` 2/2, `recon-import-priors` 1/1 | TESTED | Calibration needs outcome history (backtests) — not available |
| 2026-11-15 03:50 | Curated quotes | deterministic pick | `canned-text` 1/1 | TESTED | — |
| 2026-11-15 03:50 | Sigma lane coherence | coherence = 1 − Δt, basis label | `sigma-lane-coherence` 1/1 | TESTED | — |
| 2026-11-15 03:50 | Kepler page | stored rows → entities, empty vault → no entities | `kepler-dataset-entities` 2/2 | TESTED (unit) | IndexedDB path needs a browser pass |
| 2026-11-15 03:50 | Sidebar | `/glyphsnap` link present, page exists | `sidebar-glyphsnap` 1/1 | TESTED | — |
| 2026-11-15 03:50 | Guard | removed fake sources stay removed (34 file checks) | `no-fake-values` 34/34 | TESTED | — |
| 2026-11-15 03:50 | UI-only fixes (3D system health, PhoneSuite SIP/IMEI, resonance EQ, singularity hub, command executor, conscious terminal, useResonance, app header, terminal badge, markdown starter, Heimdal temporal, Sacred Hall, Leak monitor, Explorer) | guard only | Guard 34/34; `tsc` 0 | BUILT, guard TESTED | No DOM/browser test in this sweep; needs Playwright passes per page |
| 2026-11-15 03:50 | Registry | `validate_registry.py` after compute fabric → TESTED, GhostRelay → TESTED | VALID; compute-fabric-* 44/44, compute-router 9/9, compute-jobs 5/5, ghostrelay 4/4 + 9/9 + 5/5 | TESTED | — |
| 2026-11-15 03:50 | Full suite (branch) | `vitest run` | 465 passed, 2 failed, 3 skipped (86 files). Both failures are live local-model tests (`shdl-integration` live, `vision-live`) timing out at 180 s while the box was under load (load avg ~25); they skip in CI (no Ollama) | Pass except load-bound live tests | Re-run live tests on an idle box |
| 2026-11-15 03:50 | Production build | `npm run build` | exit 0 | TESTED | — |
| 2026-11-15 03:50 | Module registry signature | `tests/registry-index.test.ts` | 4/4 (fixed upstream by PR #7) | TESTED | This branch did not re-sign anything; any future re-sign needs the operator's ed25519 key |

### Labeled stubs left labeled — what each needs to become real

| Stub | Where | Needs |
| --- | --- | --- |
| engine-smoke `demo` mode | `app/api/ai/ops/route.ts` | Use the handshake / live-model mode through `lib/llm` with the persona YAML |
| `?demo=1` AXIOS run | `app/api/engines/axios/status/route.ts` | Live model call via `lib/llm` with the persona YAML; keep the flag labeled |
| SoundCheck status STUB | `app/api/soundcheck/status/route.ts` | Call the soundcheck CLI / model bundle once a trained model exists |
| TTS 503 STUB | `app/api/voice/tts/route.ts` | `LMNT_API_KEY` in the operator vault (already real when set) |
| SIGIL2VEC `STUB_HASH` | `lib/dimm-drive/index.ts` | Trained SIGIL2VEC pack (OpenCV / CLIP encoder) reporting its encoder name |
| RunPod synthetic mesh node (quarantined) | `lib/runpod/synthetic-mesh-node.ts` | RunPod API with `RUNPOD_API_KEY`; compute-fabric registry as source of truth |
| BuildShipHarness mock multi-model panel | `lib/selfHealing/BuildShipHarness.ts` (test-harness, WorkflowPanel, autonomy tester) | `lib/llm` `chat()` per configured provider; show MOCK_ZERO_EGRESS visibly if kept offline |
| SYMTRAIN dry-run metrics | `lib/train/index.ts` | Real training run writing measured loss (trainer available) |
| Engines `--demo` personas | `run_nova_prime.py / run_ob1.py / run_shadowvox.py` | Live model call with persona |
| `trainer.py fake_metrics()` | `singular-ty-engines/symtrain/python/trainer.py` | Real training loop writing measured loss |
| (CLI) sigil2vec adapter | `dimm-drive/sigil2vec/adapter.py` | OpenCV / trained encoder installed |
| (CLI) heimdall_lens | `engines/heimdall/heimdall_lens.py` | Defined measurable inputs; claim status HYPOTHESIS until then |
| (CLI) Omniverse adapter | `symtrain/omniverse/adapter.py` | Omniverse Kit / Isaac connection |
| (CLI) termux dry backend | `termux_engine/backends/dry.py` | Live backend; keep dry labeled |
| (CLI) soundcheck probe | `probe/decoder.py, probe/generator.py` | Decoder implementation + real capture rig |

## EchoPulse + Kepler Engine + Tumbleweed — 2026-11-15 03:45 America/New_York (`feature/echopulse-kepler`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-15 03:45 | EchoPulse DSP | FFT/Welch/peaks/bands/outliers on labeled TEST SIGNALs | 12/12 `tests/echopulse-dsp.test.ts` | TESTED | — |
| 2026-11-15 03:45 | EchoPulse ingest | Public Wireshark captures, Commons WAV, CAMRAS SigMF, USGS CSV, loghub Apache; hashes re-verified | 15/15 `tests/echopulse-ingest.test.ts` | TESTED on public samples | — |
| 2026-11-15 03:45 | EchoPulse pipeline | DTMF 9 → `dtmf:9` by rule; 2600 Hz TEST SIGNAL not labeled; SigMF frequency from metadata; data-column locations only; bus summaries | 9/9 `tests/echopulse-pipeline.test.ts` | TESTED | Live SDR (hardware) |
| 2026-11-15 03:45 | EchoPulse vs scipy | DTMF peaks within 0.5 Hz; SLIM top-3 within 1 bin | 2/2 `tests/echopulse-parity.test.ts` | TESTED | — |
| 2026-11-15 03:45 | Kepler ingest / extract / graph | Validation errors; rules; grounded LLM (injected); entity/edge tables; gazetteer; IndexedDB (fake-indexeddb); store; hand-off | 4 + 15 + 7 = 26/26 | TESTED | — |
| 2026-11-15 03:45 | Kepler live Ollama | qwen2.5:0.5b grounded extraction (3 kept, 0 dropped) + AXIOS job end-to-end | 2/2 `tests/kepler-engine-live-ollama.test.ts` | TESTED on this box | Larger local model for quality |
| 2026-11-15 03:45 | Routes | 401 without token; WAV upload → artifact + event; build/save/hand-off; Tumbleweed load (685 entities, DOCUMENTED stated edges, CORRELATED candidates) | 6/6 `tests/echopulse-kepler-routes.test.ts` | TESTED | — |
| 2026-11-15 03:45 | Browser e2e | Headless Chromium: `/echopulse` WAV upload shows `dtmf:9` + SHA-256; Kepler engine loads Tumbleweed (685 entities, 633 relationships), caches in IndexedDB, cache survives reload | 2/2 `tests/e2e/echopulse-kepler.spec.ts` | TESTED | Map paint blocked by existing CSP (see BUILD_LOG) |
| 2026-11-15 03:45 | Full suite (branch) | `vitest run` | 446 passed, 1 failed, 3 skipped (73 files). The failure was `shdl-integration` live Ollama timing out at 120 s under full-suite load; re-run alone: 10/10 passed | No new failures | — |
| 2026-11-15 03:45 | Typecheck (branch) | `tsc --noEmit` | Same 5 pre-existing errors; 0 new | Known pre-existing | Dedicated fix branch |


## E2E follow-ups after GlyphSnap — 2026-11-15 03:54 America/New_York (`fix/e2e-followups`, rebased onto `0f7b530`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-15 03:54 | `/glyphsnap` | Isolated temp dataset: empty start; Save writes SHA-256 metadata; Identify fallback-model label and “not trained on his drawings”; Train refuses below minimum with per-label counts | 1/1 `tests/e2e/glyphsnap.spec.ts` | TESTED | Train path above the minimum on an isolated pack (not the operator dataset) |
| 2026-11-15 03:54 | `/nex` form | In-memory hub token; form POST of a unique marker; page shows live local-model reply, route, and provenance; transcript API matches | 1/1 `tests/e2e/nex.spec.ts` | TESTED | Vault-backed context; named DEEP/GPU-heavy routes |
| 2026-11-15 03:54 | SigPod auth | `POST /api/sigpod` `refresh` without a token is 401; `GET /api/sigpod` stays 200 | 1/1 in `tests/e2e/auth.spec.ts` (suite 5/5) | TESTED | — |
| 2026-11-15 03:54 | Fabric policy | Text route prefers a text-primary model over moondream when both are present; vision still wins if named or alone | 11/11 `tests/compute-fabric-policy.test.ts` | TESTED | — |
| 2026-11-15 03:54 | E2E suite | `npm run test:e2e` after rebase onto PR #11 (includes EchoPulse / Kepler browser specs) | **13 passed, 0 failed, 0 skipped**, 31.2s Playwright | TESTED on this box | GitHub Actions CI has no local Ollama; e2e is not in the required CI job |
| 2026-11-15 03:54 | Typecheck (branch) | `tsc --noEmit` | Same 5 pre-existing errors; 0 new | Known pre-existing | Dedicated fix branch |
| 2026-11-15 03:54 | Public `s3v3nlabs/command-hub` | Equivalent unauthenticated probe-triggering routes? Report only; not pushed | Public main `3541ba4` has no `/api/sigpod`. Unauth probes remain: GET `/api/ai/ops/status`, GET `/api/s3v3n-panel`, GET `/api/compute` (default + `health`), POST `/api/compute` `health`, GET `/api/handsfree/status`; plus unauth POST `/api/s3v3n-panel` and POST `/api/triadic/ollama-chat` (more than probes) | Report only | Operator decision whether to require a hub token on those public routes |
| 2026-11-15 03:56 | Companion knowledge | Indexes real module manifests / signed registry / MODULE_STATUS / maturity registry / docs; excerpts verbatim from source; refuses unknown; parsers | 7/7 `tests/companion-assistant-knowledge.test.ts` | TESTED | — |
| 2026-11-15 03:56 | Companion consent gating | Default OFF writes nothing; only literal `true` opts in; voice needs its own consent; learn off stops capture; per-user dirs; forget deletes; corrupt file fails closed | 7/7 `tests/companion-assistant-consent.test.ts` | TESTED | — |
| 2026-11-15 03:56 | Companion prediction math | DFT vs hand values, cosine amplitude/phase, Parseval; 24 h rhythm detected, 7 h spike train → low daily share; ET local hour; peak hour + amplitude exact; Markov MLE probabilities, backoff, online accuracy beats baseline; insufficient-data gates | 14/14 `tests/companion-assistant-predict.test.ts` | TESTED (math) | 2–3 weeks of opted-in real usage to judge usefulness |
| 2026-11-15 03:56 | Companion routing | 15 intent cases; verb→NEX tool map; unknown verbs pass to the gate; console vs chat behavior; subject + sequence keys; learn sub-commands | 21/21 `tests/companion-assistant-router.test.ts` | TESTED | — |
| 2026-11-15 03:56 | Companion → NEX command gating | Destructive denied without token; destructive-looking unknown verbs denied; wrong-action and forged tokens denied; bound token passes gate (NEX then reports no handler); replay denied; unregistered verb denied; read tool gets the user's token; chat errors surfaced verbatim; recording only with consent; forget | 12/12 `tests/companion-assistant-nex-gate.test.ts` | TESTED | Real handlers for purge/restart with audit logging |
| 2026-11-15 03:56 | Companion API | 401 without/wrong token; 403 with no hub token even in open lab; defaults OFF; opt-in records; forget; users separate; destructive denied; input validation | 7/7 `tests/companion-assistant-route.test.ts` | TESTED | Per-person auth |
| 2026-11-15 03:52 | Companion live (dev server) | explain with sources; `/health` 5 services probed; `/purge` denied; chat answered by local Ollama via NEX; 12-event Learn Mode run → predict → forget; headless Chromium render, 0 page errors | Passed (manual live check) | BUILT + live-checked | Browser voice with a real mic (Chrome) |
| 2026-11-15 03:56 | Full suite (companion branch) | `vitest run` | 514 passed, 1 failed, 3 skipped (518 tests, 79 files). The failure was `shdl-integration` live Ollama returning `model_error` while my dev server shared the box; re-run alone 10/10 passed | Known load-sensitive live test | Dedicated Ollama host or longer timeout for the live SHDL test |
| 2026-11-15 04:00 | Typecheck (companion branch) | `tsc --noEmit` | Same 5 pre-existing errors (`lib/caller/demo.ts`, `lib/live/osint.ts`, `tests/live-backends.test.ts` ×3); 0 new | Known pre-existing | Dedicated fix branch |



## Panel real seats — 2026-11-21 08:45 America/New_York (`feature/panel-real-seats`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 08:45 | Panel harness | No seat answers → empty responses + unavailable, no mock | `tests/panel-harness-no-mock.test.ts` pass | TESTED | — |
| 2026-11-21 08:45 | Panel seats | Ollama seat answers from real local model | `tests/panel-seats.test.ts` pass (serial) | TESTED (live, this box) | Venice/xAI seats need operator keys |
| 2026-11-21 08:45 | Seat bus | Handoff events on WhisperMesh whisper channel | `tests/panel-seat-bus.test.ts` pass | TESTED | — |
| 2026-11-21 08:45 | Venice packs | Ghostlight/Twin bindings + ranked search | `tests/venice-bindings.test.ts`, `tests/venice-character-search.test.ts` pass | TESTED | Venice hosted catalog not built |

## Final no-fake sweep — 2026-11-21 09:10 America/New_York (`fix/no-fake-final`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 09:10 | No-fake guard | Per-file guards + broad reachable scan (Math.random, markers on code lines, Simulate/Mock comments, synthetic-mesh unreachable) | `tests/no-fake-values.test.ts` 70/70 | TESTED | Static crawl misses computed dynamic imports |
| 2026-11-21 09:10 | `/api/live/db` GET sql | No token → 401 | `tests/live-db-get-auth.test.ts` 2/2 | TESTED | — |
| 2026-11-21 09:10 | `/api/system/env-presence` | Booleans only, allowlist | `tests/env-presence.test.ts` 2/2 | TESTED | — |
| 2026-11-21 09:10 | RunPod webhook | Records real receipts; summary empty state | `tests/runpod-webhook-log.test.ts` 3/3 | TESTED | Real RunPod endpoint posting to the hub |
| 2026-11-21 09:10 | Threat intel | No keys → score null, UNKNOWN, needs-keys recommendation | Code path; no unit test | DESIGNED | Run with real VirusTotal/AbuseIPDB keys |
| 2026-11-21 09:10 | UI pages (PhoneSuite, OSINT, terminal, network, threat-analysis…) | Render real data or NOT BUILT/not connected | Guarded by no-fake test + build; covered pages in E2E smoke | TESTED (static) | Manual visual pass by operator |

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 10:40 | `/api/live/*` content reads | vault note, fs preview, shell session, messages, report: 401 without/with wrong token; fails closed with no token configured; correct token passes; facts/listings stay open | `tests/live-content-read-auth.test.ts` 15/15 | TESTED | Decide on auth for outbound lookups (osint/recon/leaks/recruit) |

| 2026-11-21 11:00 | `legacy/quarantine/` | No live imports (probe-verified), tsc exclude, inventory rows for all 97, no fake randoms in live code | `tests/quarantine-guard.test.ts` 5/5 | TESTED | Revive files one by one as real sources are wired |
## iKy OSINT integration — 2026-11-21 10:50 America/New_York (`feature/iky-osint-integration`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 10:50 | `lib/offsec/iky/client` | Loopback/LAN guard, not-running state, key names only, `dev_mode:false`, allowlist, traceback strip | `tests/iky-client.test.ts` 12/12 | TESTED | — |
| 2026-11-21 10:50 | `lib/offsec/iky/normalize` | Recorded real iKy github output (operator's own `s3v3nlabs`) → nodes, calendar, repos, profile, timeline; empty input → empty | `tests/iky-client.test.ts` (in 12/12) | TESTED | More recorded modules (holehe, hudsonrock) |
| 2026-11-21 10:50 | `/api/offsec/iky` | No token → 403 (even open lab); wrong/missing → 401 on all ops; down backend → running:false, 503 on result; ladder stage 1/2/3 + audit | `tests/iky-route.test.ts` 6/6 | TESTED | — |
| 2026-11-21 10:50 | `/offsec/iky` in headless Chromium, hub on :3150 | Legal ack, token, scope+attestation, real github run against the live iKy backend → graph/profile/timeline | `tests/e2e/iky.spec.ts` 1/1 | TESTED (live iKy on this box) | Operator run on an authorized engagement → VALIDATED |
| 2026-11-21 10:50 | Marketplace registry | `iky-osint` entry, re-signed | `node scripts/verify-registry.mjs` VERIFIED | TESTED | — |
| 2026-11-21 10:50 | iKy modules (upstream f223ad5) | Probe of 27 modules with dummy selectors | 20 succeed (data or real not-found / missing-key message), 7 fail upstream | Measured | Keys for keyed modules |

## Operation Tumbleweed Data-Dumps ingest — 2026-11-21 11:14 America/New_York (`feature/tumbleweed-dumps-ingest`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 11:08 | Dump ingest unit tests | BOM/CRLF normalize; credential redact without values; literary `secret:` left intact; Axiom/Shadow Veil annotated not rewritten; patent + date parse; paragraph dedupe; sha256 mismatch fails; CLI writes gitignored records | 9/9 `scripts/tumbleweed/test_ingest_dumps.py` (also `tests/tumbleweed-dumps-ingest.test.ts`) | TESTED | — |
| 2026-11-21 11:08 | Prior export re-run | `export_sources.py` against the same OneDrive site/docs + ChatGPT vault | sha256 `ec3cb5287ccd1c378812cf68c981916d6ac9efbf5b8b4ff406cb0c9578372a0c`; 34 pages, 28 docs / 694 chunks, 59 conversations / 2 650 messages, 31 secret lines dropped, 5 560 records, 121 sources | TESTED | — |
| 2026-11-21 11:08 | Data-Dumps ingest | Copies of the 6 files + zip, locked sha256, merge-dedupe against the prior export | 322 unique records kept; 737 unique paragraphs; 7 382 duplicate paragraphs skipped; 0 secrets redacted; 1 loose literary hit not redacted; 33 Axiom annotations; 0 Shadow Veil; combined 5 882 records | TESTED | — |
| 2026-11-21 11:14 | Originals integrity | sha256 before (11:05 EST) vs after (11:14 EST) on the vault zip and six files | 7/7 identical; originals never written | TESTED | — |
| 2026-11-21 11:14 | Corpus rebuild | `build-corpus.ts` pin 2026-11-21 11:00 EST | 708 entities, 127 sources, 14 773 citations, 133 stated / 19 626 co-mention, 95 geocoded | TESTED (deterministic rebuild) | Route/e2e load of the new counts on a running hub |
| 2026-11-21 11:10–11:14 | Patent registry (new dump cites) | Google Patents lookup of 50 newly cited numbers (9 entered the graph) | Graph additions: 7 found, 2 not-found (US76543210, US98765432). All 50: 39 found, 11 not-found. Graph overall 89/99 found | TESTED (live registry) | Per-citation title-vs-claim review |
| 2026-11-21 11:18 | Full unit suite (branch) | `vitest run` | 723 passed, 1 failed, 4 skipped (117 files). The failure is `shdl-integration` live Ollama under full-suite load (`model_error`); re-run alone: 10/10 passed | No new failures from this ingest | — |
## Launch config — 2026-11-21 11:45 America/New_York (`feature/launch-config`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 11:45 | `scripts/hub-start.sh` | secrets generated 0600/0700; never printed; stable; refuses 644 / short / placeholder / short commander secret / conflicting env / unwritable path / no build / bad flag; open-lab loopback rule; llama3.2 pick, chat-model fallback, unreachable → unset, explicit wins; `.env.local` without eval | `tests/hub-start-script.test.ts` 15/15 | TESTED (real script, real child /api/tags server) | — |
| 2026-11-21 11:45 | `.env.example` | every `process.env.X` / `env.X` read in app/lib/server/components/hooks/modules is documented; launcher vars present; no secret-looking values | `tests/env-example-coverage.test.ts` 3/3 | TESTED | — |
| 2026-11-21 11:45 | Live launch | `hub-start.sh --secure --port 3161` → 200 `/`, 401/200 on `/api/live/messages` without/with token | manual, this box | TESTED live | Install the systemd unit on the operator host |
| 2026-11-21 11:45 | Full suite | `vitest run` | 739 passed, 2 failed, 4 skipped: `panel-seats` and `shdl-integration` live-Ollama 120 s timeouts under load (known) | — | Run those two alone (see next row) |
| 2026-11-21 11:45 | Typecheck / build | `tsc --noEmit`, `next build` | 0 errors / pass | — | — |
| 2026-11-21 11:58 | Live-model tests alone | `panel-seats` + `shdl-integration` run by themselves | 17/17 passed | TESTED (real local Ollama) | — |

## Sigil channel encoding layer — 2026-11-21 11:58 America/New_York (`feature/sigil-encoding-layer`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 11:58 | Crypto core | round trip, tamper, wrong recipient, replay, new-session key isolation | `tests/sigil-channel-crypto.test.ts` 6/6 (first time it ever ran) | TESTED | Double ratchet for recipient-side FS |
| 2026-11-21 11:58 | Glyph / tone / cymatic / affect / packet | quantisation cosine ≥ 0.999; codecs round-trip; 12-TET exact; 13 classifier cases; roughness ordering; plate formula + nearest mode; nodal segments on zero set (<0.05); transpose symmetry of degenerate pair; deterministic energy hash; affect labels felt:false; forged-layer detection; packet inside sealed channel | `tests/sigil-channel-encoding.test.ts` 19/19 | TESTED | Recall/similarity accuracy with a semantic embedder |
| 2026-11-21 11:58 | music21 | unavailable without/with bad SYMTRAIN_PYTHON; real music21 10.5.2 agrees with the TS classifier on 10 chords | `tests/sigil-channel-music21.test.ts` 3/3 with SYMTRAIN_PYTHON (agreement test skips without it) | TESTED (real music21) | — |
| 2026-11-21 11:58 | `/api/sigil-channel` | 403 no token (even open lab), 401 wrong/missing, identity → seal → open → decode, replay 422, wrong recipient, 400/404/409 | `tests/sigil-channel-route.test.ts` 4/4 | TESTED | — |
| 2026-11-21 11:58 | `/sigil-channel` in headless Chromium (prod build, :3162, isolated data dir) | create 2 identities, encrypt+sign, pattern has >50 nodal lines, music21 status shown, decrypt+verify, layers consistent, replay rejected, tamper rejected | `tests/e2e/sigil-channel.spec.ts` 1/1 | TESTED | Two machines / two agents → VALIDATED |
| 2026-11-21 11:58 | Full suite (stacked on launch-config) | `vitest run` with SYMTRAIN_PYTHON | 771 passed, 2 failed (`panel-seats`, `shdl-integration` live-Ollama timeouts under load), 4 skipped; those two alone 17/17 | — | — |
| 2026-11-21 11:58 | Typecheck / build | `tsc --noEmit`, `next build` | 0 errors / pass | — | — |
| 2026-11-21 12:06 | `/api/sigil2vec` POST | no token / open lab → 403; wrong → 401; correct token add+clear | `tests/sigil2vec-route-auth.test.ts` 3/3 | TESTED | — |

## DB Search Suite — 2026-11-21 12:30 America/New_York (`feature/db-search-suite`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 12:30 | `lib/db-search/jsonpath` | path/filter/slice/descent/text/limit | `tests/db-search-jsonpath.test.ts` | TESTED | — |
| 2026-11-21 12:30 | SQL guard + sqlite runner | allow/block verbs; real SELECT on node:sqlite fixture; no_db_configured | `tests/db-search-sql.test.ts` | TESTED | Live Postgres with operator URL |
| 2026-11-21 12:30 | `/api/db-search/*` | auth fail-closed; upload+query+delete; sql no_db_configured + real sqlite; mutating blocked | `tests/db-search-route.test.ts` | TESTED | — |
| 2026-11-21 12:30 | `/intelligence/db-search` e2e | token gate, JSON upload+JSONPath, honest SQL state | `tests/e2e/db-search.spec.ts` | TESTED (when e2e hub up) | Operator Postgres URL |
| 2026-11-21 12:30 | Marketplace registry | `db-search` entry, re-signed | `node scripts/verify-registry.mjs` VERIFIED | TESTED | — |


## Singular/ty Intel Graph + Maltego TRX — 2026-11-21 13:00 America/New_York (`feature/intel-graph`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 13:00 | merge/cross-link/layout | cross-source merge, edge hygiene, email→domain, word-boundary mentions, lanes, deterministic layout | `tests/intel-graph-merge.test.ts` | TESTED | — |
| 2026-11-21 13:00 | importers | real Tumbleweed corpus (>600 nodes, >300 edges), mention filter, missing corpus, DB-search JSON (primitive + object), SQL on real sqlite with link column, no_db_configured, OSINT seed | `tests/intel-graph-importers.test.ts` | TESTED | Live Postgres; iKy import against a running iKy |
| 2026-11-21 13:00 | transforms | local parse; DNS A/MX/NS/SPF/PTR (injected resolver); crt.sh parser + HTTP error; Tumbleweed relations on a real entity | `tests/intel-graph-transforms.test.ts` | TESTED | Live DNS/crt.sh checked once on this box (see PR) |
| 2026-11-21 13:00 | DoH resolver | A/MX/NS/TXT/PTR parse, CNAME filter, NXDOMAIN/ENODATA codes, ip6.arpa, fake-IP refusal | `tests/intel-graph-doh.test.ts` | TESTED | — |
| 2026-11-21 13:00 | Maltego TRX XML | parse fields/settings/limits, XXE reject, typed + escaped response, exception | `tests/intel-graph-maltego.test.ts` | TESTED | Run inside a licensed Maltego Desktop |
| 2026-11-21 13:00 | `/api/intel-graph*` routes | fail-closed auth, lifecycle (import → crosslink → lane → transform → clear), TRX 401 / hub.token / header / 404 | `tests/intel-graph-route.test.ts` | TESTED | — |
| 2026-11-21 13:00 | `/intelligence/graph` e2e | import, 3D canvas, kanban move, transform, TRX round trip | `tests/e2e/intel-graph.spec.ts` | TESTED (live test hub) | Operator visual pass |
| 2026-11-21 13:00 | Marketplace registry | `intel-graph` entry re-signed | `verify-registry.mjs` VERIFIED | TESTED | — |


## Connector Mesh — 2026-11-21 13:40 America/New_York (`feature/connector-mesh`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 13:40 | needs-key | 6 keyed transforms return needs_key with no upstream call; metadata/catalog/probes honest; keys never in catalog JSON | `tests/intel-graph-connectors.test.ts` | TESTED | — |
| 2026-11-21 13:40 | Shodan | InternetDB parse; host (key in query, services/org/geo/CVEs+cvss, input props); DNS related chains; 401/402/429 mapping; non-public IP refusal; /api-info probe | `tests/intel-graph-connectors.test.ts` | TESTED (InternetDB live) | Live Shodan API with an operator key |
| 2026-11-21 13:40 | Leak DBs | HIBP account (header, 404, breached-site link); XposedOrNot (+cap); DeHashed v2 body/header, grouping, **secrets never imported**; Leak-Lookup form body, public vs private tier, redaction, error strings; IntelX search→poll→terminate, instance URL; free catalog | `tests/intel-graph-connectors.test.ts` | TESTED (free ones live) | Live HIBP/DeHashed/Leak-Lookup/IntelX with operator keys |
| 2026-11-21 13:40 | Exploit-DB | offline CVE + all-terms title search, CPE → terms, local_file + EDB url + CVE back-link; web fallback JSON parse; not_installed when fallback off; **live archive on host** (skip in CI) | `tests/intel-graph-exploitdb-fanout.test.ts` | TESTED (offline archive live on box) | — |
| 2026-11-21 13:40 | Fan-out | IP → InternetDB CVE → offline exploit at hop 2, keyed rows needs_key, cross-links + input props; includeKeyed=false / depth 1 / transform filter / 404 | `tests/intel-graph-exploitdb-fanout.test.ts` | TESTED | — |
| 2026-11-21 13:40 | Routes | connectors API auth + no key leak + probe; needs_key 503 on standalone + graph transform; TRX exception; fanout action via selector | `tests/intel-graph-mesh-route.test.ts` | TESTED | — |
| 2026-11-21 13:40 | e2e | connector cards match API state; CVE + IP fan-out rows ok / needs_key; exploit + hostname nodes in graph | `tests/e2e/connector-mesh.spec.ts` | TESTED (live test hub) | Operator pass with paid keys |
| 2026-11-21 13:40 | Marketplace | `connector-mesh` entry re-signed; signed index loads + verifies | `verify-registry.mjs`, registry tests | TESTED | — |


## Person & Place Recon — 2026-11-21 13:55 America/New_York (`feature/person-recon`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 13:55 | Gate | stage1 423; ack/basis 412; no scope 412; subject not in scope 403; inactive scope / bad attestation blocked; exact typed match (no prefix looseness); haversine geofence; allow + deny audited with basis/ack | `tests/person-recon-gate.test.ts` (7) | TESTED | — |
| 2026-11-21 13:55 | Parsers | EXIF JPEG (LE) + XMP + comment, TIFF (BE), PNG eXIf/tEXt from spec-built fixtures; unknown/corrupt input; correlation labels proven/self-declared/same-handle; per-site found/not-found/unknown; socialscan JSON; Commons/Flickr/WiGLE parse; **Flickr/WiGLE needs_key with no request**; WiGLE Basic auth + 401; engines not_installed; graph batches | `tests/person-recon-parsers.test.ts` (11) | TESTED (+ real-photo EXIF live) | Flickr/WiGLE live with operator keys |
| 2026-11-21 13:55 | Route | fail-closed auth; status never echoes keys, iKy honest state; every gate denial before any outbound fetch + audited; gated EXIF multipart → graph, media not stored | `tests/person-recon-route.test.ts` (5) | TESTED | — |
| 2026-11-21 13:55 | e2e | UI gate, audited denial, live username correlation, EXIF upload, geofenced place recon with needs_key rows, history tab | `tests/e2e/person-recon.spec.ts` | TESTED (live test hub) | Operator pass on a real engagement |
| 2026-11-21 13:55 | Marketplace | `person-recon` entry validated + re-signed | `verify-registry.mjs` VERIFIED | TESTED | — |


## AXIOS Outlier Transforms — 2026-11-21 14:15 America/New_York (`feature/outlier-transforms`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-21 14:15 | Favicon | MurmurHash3 vectors = Python mmh3; base64 line wrapping; icon link parsing; live-shaped fetch + hash; private / fake-proxy / redirect-to-loopback refused before fetch | `tests/intel-graph-outlier.test.ts` | TESTED (+ live github.com hash = Python) | — |
| 2026-11-21 14:15 | CT | crt.sh parse (precert+leaf merge, newest first, SAN links); Cert Spotter fallback message; both-fail typed error; Cert Spotter key header | `tests/intel-graph-outlier.test.ts` | TESTED (fallback fired live) | — |
| 2026-11-21 14:15 | Passive DNS | mnemonic seen=0 fallback + per-counterpart aggregation; IP view; ST/VT/CIRCL parsers + auth headers; private IP refusal | `tests/intel-graph-outlier.test.ts` | TESTED (mnemonic live) | Live ST/VT/CIRCL with operator keys |
| 2026-11-21 14:15 | needs-key | 5 keyed transforms return needs_key with no call; catalog states; keys never echoed; ST probe | `tests/intel-graph-outlier.test.ts` | TESTED | — |
| 2026-11-21 14:15 | Favicon pivots / RDAP | Shodan + FOFA parse, FOFA error mapping + qbase64; RDAP domain/ip incl. redacted contacts | `tests/intel-graph-outlier.test.ts` (19 total) | TESTED (RDAP live) | Live Shodan search / FOFA with keys |
| 2026-11-21 14:15 | Identity | per-anchor attribution (shared breach doesn't merge people), corroborated vs single-breach, minBreaches, legacy fallback + ambiguous count, idempotent commit | `tests/intel-graph-identity-timeline.test.ts` | TESTED | Operator pass with DeHashed/Leak-Lookup data |
| 2026-11-21 14:15 | Timeline | cross-source ordering, kind/focus/date filters, date formats, junk dates skipped; route actions + auth | `tests/intel-graph-identity-timeline.test.ts` (7 total) | TESTED (375 live events) | — |
| 2026-11-21 14:15 | e2e | connector cards, live RDAP + pDNS, Timeline + Identities tabs | `tests/e2e/outlier-transforms.spec.ts` | TESTED (live test hub) | — |
| 2026-11-21 14:15 | Marketplace | `outlier-transforms` validated + re-signed | `verify-registry.mjs` VERIFIED | TESTED | — |

---

## Privacy egress fail-closed (osec3) — 2026-11-22 12:57 America/New_York (`feature/osec3-privacy-egress-failclosed`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-22 12:57 | VPN probe parser | Proton v2/v3 connected, "Disconnected" never connected, "No active connection", header-without-server/garbage → unknown, exit IP never returned, wg iface filter | `tests/privacy-vpn-probe.test.ts` | TESTED | Live Proton CLI output on an operator host |
| 2026-11-22 12:57 | VPN probe sources | no bins → not_installed; iface alone ≠ connected; proton connected/disconnected; v3 binary fallthrough; CLI error / unparseable → unknown; wg up / none / EPERM | `tests/privacy-vpn-probe.test.ts` (15 total) | TESTED (live box probe = not_installed) | Real connected tunnel |
| 2026-11-22 12:57 | Egress readiness | direct ready; proxy-chain/tor without http(s) proxy blocked; vpn ready only on connected probe or proxy; legacy flagged IP LEAK RISK | `tests/privacy-egress-failclosed.test.ts` | TESTED | — |
| 2026-11-22 12:57 | privacyFetch fail-closed | no tunnel → EgressBlockedError + zero direct calls; proxy down / undici missing → refused, no direct retry; proxy route uses ProxyAgent; legacy opt-out; loopback bypass | `tests/privacy-egress-failclosed.test.ts` (13 total) | TESTED | Live proxied fetch through operator proxy |

---

## Honest WIP lab (osec4) — 2026-11-22 13:07 America/New_York (`feature/osec4-wip-lab-honest`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-22 13:07 | Lab coverage | all 10 osec4 items present, unique ids | `tests/offsec-lab-modules.test.ts` | TESTED | — |
| 2026-11-22 13:07 | Hard limits | spoofer / cell-intercept / sip / driver-hooks / leaked-toolkits are `wip`, no bins, legalLimit present; IMEI cites § 1029, interception § 2511; leaked toolkits reference-only; catalogue imports nothing and cannot exec | `tests/offsec-lab-modules.test.ts` | TESTED (shells are DESIGNED/WIP by intent) | — |
| 2026-11-22 13:07 | Real-module links | ≥8 routes, each resolves to an existing `app/<route>/page.tsx`; external links https | `tests/offsec-lab-modules.test.ts` | TESTED | — |
| 2026-11-22 13:07 | Probe fix | labBins ⊆ /api/offsec/tools probe list; mutation check: reverting the fix makes the test fail | `tests/offsec-lab-modules.test.ts` (14 total) | TESTED | Positive detection on a host with docker/qemu installed |

---

## Bug bounty + OS/browser hooks (osec5) — 2026-11-22 13:20 America/New_York (`feature/osec5-bounty-hooks`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-22 13:20 | Bounty scope matcher | URL/port/path normalisation; exact hosts (no implicit subdomains / look-alikes); `*.` subdomains not apex; `!` exclusions win; IPv4 exact + CIDR incl. /0 and invalid /33; empty scope / junk never match | `tests/bounty-scope.test.ts` (8) | TESTED | — |
| 2026-11-22 13:20 | Bounty ↔ engagements DB | legacy lane works (scope-unverified); in-scope verified; out-of-scope/excluded refused with list; unknown + closed engagement refused; weaponized filter kept | `tests/bounty-engagement-export.test.ts` | TESTED (+ live 3178: accept / 400 refuse) | — |
| 2026-11-22 13:20 | Bounty export | md/json from real data; related findings only for matching assets; unlinked says "not linked" / "NO"; steps marked not recorded; pipe/newline escaping; safe filename | `tests/bounty-engagement-export.test.ts` (9 total) | TESTED (+ live: 401 without token, real md with token) | Operator submission via a real program channel |
| 2026-11-22 13:20 | OS/browser hooks | none installed → never available; detection flips to available with evidence; BTF alone ≠ eBPF; hub hooks always wip; BeEF reference-only with no command; WIP has no command; CDP loopback; fixed bin list; missing cache safe; route gated, no client input | `tests/offsec-hooks.test.ts` (8) | TESTED (+ live: chrome + playwright available, rest not_installed) | Host with bpftrace/auditd/Frida installed |
| 2026-11-22 13:20 | Lab links | os-hook / browser-hook route to /offsec/hooks (page exists) | `tests/offsec-lab-modules.test.ts` | TESTED | — |

| 2026-11-22 18:46 | Truth Lens metrics/session | Jaccard, residual-aware RBO (p=0.9), fail-closed egress, profiles, compartments, motive, gems, ledger/graph, operators, LLM-none skip | 41/41 `scripts/truth-lens/test_metrics.py` passed | TESTED | — |
| 2026-11-22 18:46 | Truth Lens live fan-out | Eight dossier queries, profile=research, egress=direct; Tor compare fail-closed | Wikipedia/OpenAlex returned real lists (empty wiki on Newgrange + Ahnenerbe); DDG blocked; Marginalia quota error; keyed engines skipped | TESTED against available engines; commercial indexes + Tor untested (no keys / no proxy) | Operator API keys; configured egress; second `--baseline` run |
| 2026-11-22 18:46 | Truth Lens Wikipedia adapter | MediaWiki `list=search` (OpenSearch title-prefix was empty on multi-word queries) | Live n=10 on six queries; honest empty lists on two | TESTED | — |
| 2026-11-22 18:46 | Truth Lens Marginalia adapter | Official `API-Key` header; 429 retries must not drop headers | After fix, errors are QPM/Daily Limit, not Missing API-Key | Header path TESTED; hits untested under cap | Fresh quota or operator key |
| 2026-11-22 18:46 | Truth Lens DDG HTML | robots-allowed `/` on html.duckduckgo.com; challenge = blocked | HTTP 202 bot/anomaly page on every query; not solved | TESTED (blocked path) | A later unchallenged session, if it happens, without UA rotation |
| 2026-11-22 18:46 | Truth Lens archetypes | Five rule-based lenses on the live lists; no LLM backend | skeptic vs engineer J=0.9412 RBO=0.989387; mystic vs those J=0.4545 RBO≈0.687 | TESTED rule-based; LLM readings unused (0.5B too weak) | Larger model, clearly labeled |
| 2026-11-22 18:46 | Truth Lens anchors | Deterministic FFT vectors, epicycle PNG, WAV, nomic embeddings, sigils, stitched song, drift vs BEFORE | Same text → same vector (unit check); live drift table in BUILD_LOG; BEFORE.* not rewritten | TESTED | — |

| 2026-11-22 19:25 | Truth Lens Google CSE adapter | Skip without GOOGLE_CSE_KEY + GOOGLE_CSE_CX; no HTML scrape | Unit test skip path | BUILT; live API untested (no keys) | Operator CSE with “Search the entire web” if a Google API snapshot is required |
| 2026-11-22 19:25 | Truth Lens SearXNG per-upstream | Exclusive `engines=` (no categories=); unresponsive → blocked; mojeek skipped (Altcha) | Unit tests + live eight-query run on localhost:8888 | TESTED | Different egress (Tor/VPN) would likely change block rates |
| 2026-11-22 19:25 | Truth Lens manual ingest | JSON A/B/C + CSV; example* ignored; domain-only hosts; merge + host-level metrics | Unit tests + live merge of manual/google.json (137 rows) | TESTED | A future capture with full URLs would allow article-level Jaccard |
| 2026-11-22 19:25 | Truth Lens R2 live commercial | Dossier × SearXNG google/bing/brave/ddg/qwant + wiki + OpenAlex + manual Google | google/qwant often denied; Brave 429 then ok; Bing+DDG ok; google_cse skipped | TESTED available paths; CSE and Mojeek official APIs still untested | Keys; a second baseline run |
| 2026-11-22 21:50 | Truth Lens operator_parser | All listed operators, OR groups, AND/or/bare-site warnings, allin*, AROUND, cache/related | 6 unit tests on Tumbleweed FACTS queries | TESTED | — |
| 2026-11-22 21:50 | Truth Lens verifier | pass/fail/unknown per operator; snippet-absence = unknown; snapshot proves before: | 10 unit tests incl. real Google manual + SearXNG→Bing captures | TESTED | Article-level URLs in future manual captures would make filetype:/inurl: decidable |
| 2026-11-22 21:50 | Truth Lens canary detector | Paired twin queries, classes, JSONL, change points, sibling-identical lists, block origin | 5 unit tests + live 76 events (SearXNG google/bing/brave/ddg/qwant) + 28 historical | TESTED (one egress) | Parallel second egress; repeated runs; CSE/Brave keys |
| 2026-11-22 21:50 | Truth Lens opsearch engine | Fan-out, RRF, local hard filter, archive-first text fetch, robots-checked live fetch, cache: | 2 RRF unit tests + live 5 Tumbleweed queries + 2 cache lookups | TESTED available paths (SearXNG, Wikipedia, OpenAlex, Wayback) | google_cse/brave need keys; commoncrawl needs an egress that reaches index.commoncrawl.org |
| 2026-11-23 03:05 | S3v3n evidence/graph/provenance | §17 states, absence vs DOES_NOT_EXIST, no back-dating, §41 edge rules, cards, branches, copy-chain collapse | test_method (TestEvidence/TestGraph/TestProvenance) | TESTED | — |
| 2026-11-23 03:05 | S3v3n pivots/negative_space/disconfirm | Real Google Patents pages (3 fixtures), §24 expectations, §19 queries, §29 rarity/same-name, naming variants, §13 drift | test_method + live hunt | TESTED | PatentsView/OpenCorporates/SAM keys |
| 2026-11-23 03:05 | S3v3n hunt loop | 22 stages × 2 iterations, --deeper/--full-scan/--absence, §35/§36 report | Offline loop test + live run on US10144532B2 (4 runs; final NOT DEEPER vs previous) | TESTED | Wider query budget; NPL execution |
| 2026-11-23 03:05 | Money adapters | USAspending POST, SEC EFTS (contact UA), SBIR, OpenCorporates | Live: USAspending 200 (0 awards), SEC 200 (0), SBIR 403 blocked | USAspending/SEC TESTED live; SBIR/OpenCorporates untested | SBIR access; OpenCorporates token |
| 2026-11-23 07:20 | AXIOS kernel §7/§27 | 11 states + legacy, kernel spellings, FACT rejected, no silent promotion (5 pairs incl. DISPROVEN→DOCUMENTED, re-cited source ≠ new), evidential claim needs source, 0–5↔0.0–1.0 | `test_axios.TestKernelTaxonomy` (4) | TESTED | — |
| 2026-11-23 07:20 | AXIOS §21 tiers / §26 UNKNOWN_NODE / §38 edges | Tier by kind/host/archive, default T4, override needs reason; UNKNOWN_NODE fields + merge + NOT RECORDED; kernel bad/good edge examples | `TestTiers` (2), `TestUnknownNodeAndEdges` (2) | TESTED | Tier host lists are hints; review unclassified hosts |
| 2026-11-23 07:20 | AXIOS memory §23–§25/§37 | Append-only bytes, hash chain tamper detect, contradiction preserved (both kept), revises, claims ≠ facts, confidence gate, 5 recall labels + NO VERIFIED MEMORY FOUND | `TestMemory` (6) | TESTED offline | Live operator uploads |
| 2026-11-23 07:20 | AXIOS §12–§17 schemas | Patent mode 18 fields on real fixture (IPC NOT LOCATED, 4 claims, 2 figures); shell-company label gate; drift placeholder "Individual" not an anchor; UTF-8 decode | `TestSchemas` (2), `TestDriftPlaceholder`, `TestDecode` | TESTED | IPC/Espacenet; corporate registry token |
| 2026-11-23 07:20 | `axios.py` 11 commands | Kernel literal parse; §29 recon blocks + §28 fields from offline hunt; all other commands from-run; memory CLI | `TestAxiosCLI` (4) + live OSINT_RECON on US10144532B2 (2 runs) | TESTED (OSINT_RECON live; others offline/from-run) | `--live` CONTRADICTION_SCAN / DISCONFIRM / DRIFT; SearXNG site: queries returned nothing on this egress |
| 2026-11-23 07:32 | Truth Lens resonance engine | Determinism, FFT round-trip, ID strip; sister lapse US10144532B2↔US10135366B2 above noise floor, unrelated below; WHY+shared features; board CONFIRMED refuses without new source (SilentPromotion); propose stays HYPOTHESIS | `test_resonance` 8 offline + 1 real-recon | TESTED | Larger multi-case field |
| 2026-11-23 07:32 | Truth Lens ENGAGEMENT_ONLY spoof gate | Research path never spoofs; stage1 locked by default; full ladder unlocks UA/client-hints/UUID only with env+scope+attestation | `test_resonance.TestEngagementGate` (3) | TESTED gate | Live engagement host with a real scope file |
| 2026-11-23 07:32 | AXIOS // RESONANCE + PATTERN_BOARD | Live field: 101 patterns from US10144532B2 recon + Journey-2; sister score 0.9959 vs floor 0.3928; constellation + case song + board.html | deliverables/truth-lens/resonance/ | TESTED | Push when operator says go |
| 2026-11-23 07:45 | Hub: Truth Lens + AXIOS module | `/truth-lens`, `/axios`, 9 `/api/truth-lens/*` routes; catalog ↔ `axios.py` COMMANDS parity (11 core + RESONANCE/PATTERN_BOARD); argv/target/run-dir containment; MEMORY_UPLOAD inline-JSON only; hunt needs live:true; kernel sha256 + §0–§42 index | `tests/truth-lens-hub.test.ts` (18; spawns Python offline over `fixtures/runs/US10144532B2`) + `next start` smoke on :3197 (401 without token; all routes 200; pages render, no page errors) | TESTED offline | Live hunt / `--live` from the hub UI not run (network) |
| 2026-11-23 07:45 | Hub bridge (`hub_bridge.py`) | taxonomy, grade (silent promotion blocked, demotion free, FACT rejected), §21 tier, recall (NO VERIFIED MEMORY FOUND), ENGAGEMENT_ONLY gate check (off by default, never returns headers) | `test_hub_bridge` (7) | TESTED | — |
| 2026-11-23 07:45 | Hub pattern board | RESONANCE over the fixture → board.json; PATTERN_BOARD move appends; CONFIRMED without a new source refused | truth-lens-hub resonance case + smoke (28 patterns, floor 0.3673) | TESTED offline | — |
| 2026-11-23 08:10 | AXIOS // SONG :: case | start/end/return/arc WAV format + frame math; deterministic bytes; drift above bootstrap floor and below unrelated level; identical states → 0; wrap-safe vs ±π phase cut; explicit stamps across runs; OSINT_RECON song artifact; --no-song | `test_song` (14) + truth-lens-hub (4 new) | TESTED offline | True time-of-start stamp needs `--phase start` before a live recon |
| 2026-11-23 09:30 | AXIOGLYPH glyph script (`glyphs.py`) | 69 unique radicals; vector↔radical round trip; feature→stroke purity; grammar typing/exclusivity/arity; canonical forms (ordered heads, symmetric relations); nested composition; text/pack/IDS round trip over all 616 lexicon entries (pinned sha); deterministic SVG/PNG/WAV; sister lapse → identical logoform, KIN compound; glyph floor separates; resonance glyph channel + `recall_by_glyph`; `AXIOS // GLYPH` (text, pat:ID, LEXICON, miss → NO VERIFIED MEMORY FOUND); fast path ≥200k/s | `test_glyphs` (19) + truth-lens-hub GLYPH case | TESTED | learned weights; more pattern→glyph rules; logoforms in the hub board panel |
| 2026-11-23 10:25 | AXIOGLYPH-X private layer (`glyph_private.py`, ext radicals) | core untouched (69 core, indexes ≤68, pinned lexicon excludes ext); ext radicals typed + anchored with URLs; 5 tone readings with frame unchanged; public syllabary unique + bouba/kiki onset; speak/listen round-trip public + private; veil/unveil round-trip all tones + compounds; deterministic per nonce; wrong key / tamper / tone-swap rejected; polyvalence (>20 visible forms of one glyph over 40 nonces); outsider trial (exact <0.05, recall <0.25, tone <0.35); AEAD seal; PriestGate ladder; injection → DATA_ONLY; ATTEST binding/expiry/replay/forgery; strict engagement stage 3; CUE/recite; Chao contours + WAV + tone SVG; corrections cite sources; AXIOS private verbs; outside-LLM harness skips honestly | `test_glyph_private` 24/24 + truth-lens-hub "GLYPH private" vitest case | TESTED (synthetic outsider); outside-LLM trial DESIGNED (not run: no generative model, ollama pull refused) | run `outsider_llm_trial.py` against 2+ outside models; third-party crypto review; human study of the syllabary |
| 2026-11-23 10:25 | WRAITH low-signature gears (`wraith.py`) | ss parse + exposure classes; banner audit / scrub / quiet headers; loopback-only self-scan finds a loud local banner and skips 3140/8790/8791; non-loopback refused without ladder; breathe duty 0.25 ± 0.08 + yields under load; EmissionGate QUIET until a valid AXA1 observe token (forged / wrong op refused), SILENT keeps audit; AmongThem path audit | `test_wraith` 6/6; full truth-lens Python suite 204/204 | TESTED helpers; decoy services, SPA, hub middleware wiring DESIGNED | external-vantage scan of a host we own; deploy SPA on an owned host |
| 2026-11-23 11:01 | Maya ext radicals (SECTION, CARTOUCHE, SUBST, PHON) | typed + anchored (URLs), unique ids (duplicate guard), core 69 + pinned lexicon unchanged, CUE takes SECTION | `test_glyph_private` ext test (12 ext) + `test_glyphs` | TESTED | human legibility study |
| 2026-11-23 11:01 | Section glyphs / codebook coding (`glyph_sections.py`) | exact body round trip (public + attested codebooks), determinism, one record per body, exact key-gated expansion, lay refused, other-family refused, nested book, codebook mismatch + trailing-byte refusal, novel content ≥ full pack cost, ratio sanity vs entropy | `test_glyph_sections` (8, bundled fixture) + real corpus: 101 glyphs, codebook 39.4×, +model 10.0×, pointer 18 B, chapter exact | TESTED | entropy coder; PHON syllabic body DESIGNED |
| 2026-11-23 11:01 | PULSE FSK data-over-audio (`glyph_audio.py`) | glyph pack round trip, random/empty payloads, 0 dB AWGN, CRC catches corruption, expansion not compression, real libopus 24k exact | `test_glyph_audio` (6; opus test skips without ffmpeg) + sweep 6/12 fail, 16/24/32 exact | TESTED | over-the-air speaker→mic; FEC |
| 2026-11-23 12:14 | Strict glyph attestation default (engagement) | phrase alone refused (stage3_glyph); forged token refused; valid priest token allowed; wrong-target / expired token refused; env 1/true/yes/"" strict, 0/false/no/off legacy (reason says so); research path unchanged; hub route reports strict + refuses phrase | `test_glyph_private` (+2), `test_resonance.TestEngagementGate.test_full_ladder` (extended), hub vitest strict case | TESTED | operator issuing real tokens per engagement |
| 2026-11-23 12:45 | Offsec ladder, Python mirror (`scripts/offsec-lab/ladder.py`) | stage1 locked by default; no scope / inactive / out-of-window / target-not-in-scope refused; attestation required; allowed path; audit chain verifies and detects tamper; audit hash equals Node `JSON.stringify` hash | `test_honeypot_dpi.LadderTests` (6) | TESTED | shared audit view in hub UI |
| 2026-11-23 12:45 | Honeypot bait + bind guard (`honeypot.py`) | loopback-only on host; 3140/8790/8791 refused everywhere; 2375/2376/11434 refused on host; docker lure never 2xx on create; /version + nginx replies; telnet creds logged as sha256; tarpit timing; refused bind raises; lab visitor refuses non-netns / non-loopback | `BindGuardTests` (4) + `HoneypotLoopbackTests` (5) | TESTED | live lab network via veth (DESIGNED) |
| 2026-11-23 12:45 | No-hack-back invariant | AST scan: no connect / create_connection / sendto / DNS / HTTP-client imports in honeypot, dpi, evidence, pcapio, ladder | `NoOutboundInvariant` (1) | TESTED | n/a |
| 2026-11-23 12:45 | Capture + DPI (`pcapio.py`, `dpi.py`) | pcap round trip and bad-magic refusal; IPv6 TCP + UDP DNS parse; retransmit dedupe; real isolated-netns capture fixture fires DPI-001/002/003/003a/004/005/006/007/008, SNI + URL IOCs, defanging | `PcapDpiTests` (4) | TESTED | Suricata/Zeek cross-check; pcapng |
| 2026-11-23 12:45 | Evidence bundle (`evidence.py`) | verify OK; detects edited original, edited manifest, planted file, custody-log edit, wrong HMAC key | `EvidenceTests` (3) | TESTED | RFC 3161 TSA, Ed25519 seal (DESIGNED) |
| 2026-11-23 12:45 | Lab end-to-end (`lab.py selftest`) | fresh `unshare -rn` netns: ladder, capture, bait, playbook, DPI, sealed bundle, verify, audit chain; `analyze` refused at stage1 with exit 3 and the refusal audited | `FullLabSelftest` (1, skips without userns) + `CliGateTests` (1); local: 147 frames, 12 findings | TESTED | CI runner userns (job relaxes AppArmor) |
| 2026-11-23 12:45 | Lab card `honeypot-dpi` | kind local; BUILT + TESTED / OFF by default text; legal limit names § 1030 + no hack-back; DESIGNED list present; code + doc files exist; route resolves | `tests/offsec-lab-modules.test.ts` (+1) | TESTED | hub spawn route (DESIGNED) |
| 2026-11-23 12:41 | Cymatics experiment (`glyph_cymatics.py`) | plate eigenfrequencies vs Kirchhoff analytic (≤1%), resonance peak, single-mode nodal figure, M1 rules + symmetry snap, mask determinism, permutation test detects planted / rejects noise, stratified null removes a planted confound, Spearman + roughness, IoU/Hu, M2 ≥ best single tone, cymatic view files + label | `test_glyph_cymatics` (11) + full run: M1 radicals z −2.36 (no signal), lexicon z +7.07 → −1.61/+0.24 under confound strata, M2 ceiling r 0.47, bouba/kiki roughness failed replication | TESTED (machinery); hypothesis DISPROVEN (M1) / UNVERIFIED (bouba/kiki); cymatic view BUILT | other plates/mappings; human matching study |
| 2026-11-23 12:41 | Outsider-LLM harness honesty | all-failed backend → `no_completions` / DESIGNED (not TESTED) | manual run (ollama, qwen2.5:1.5b absent; blob download refused) | DESIGNED | a reachable chat model |
| 2026-11-23 19:42 | Cerberus ChainedLog (CJL1) | append/verify; language-neutral hash; single-byte + deleted-entry tamper | `ChainedLogTests` (2) | TESTED | — |
| 2026-11-23 19:42 | Cerberus ContainmentGate | valid AXA1 allowed + audited; missing → dry_run; forged/expired/wrong-binding/replay/typed-phrase refused; signer must be AXIOS/HEIMDALL; hack_back + external refused + ledgered; ladder stage1; fail-closed without verifier | `GateTests` (7) | TESTED | — |
| 2026-11-23 19:42 | Cerberus vault + detector | rotate/rollback; stream rules + CERB-LEAK fingerprint-only (raw token absent); portscan; kernel mode refused on host stack; host export skips rolled-back; referral refuses PII-shaped values | `VaultDetectorTests` (5) | TESTED | — |
| 2026-11-23 19:42 | Cerberus NoOutboundInvariant | AST bans connect/create_connection/getaddrinfo/HTTP clients in `sentinel.py` + `referral.py` (also extended in `test_honeypot_dpi`) | `NoOutboundInvariantCerberus` (1) + extended `NoOutboundInvariant` | TESTED | — |
| 2026-11-23 19:42 | Cerberus full loop (`sentinel.py selftest`) | fresh `unshare -rn`: dry-run unarmed → arm → portscan mirror → session RST kill → block+rollback → cred leak rotate (401/200) + rollback → refusals → sealed evidence + referral + tamper selfcheck; both `--enforce auto` (kernel-nft) and `userspace` | `FullLoopTests` (5) + `CiCompletenessTests` (1); local: 327 frames, 4 alerts, 8 actions, 13/13 checks | TESTED | CI runner userns + nftables (job installs) |
| 2026-11-23 19:42 | Cerberus hub store + API | empty state; chain verify + single-byte tamper; summarize/export referral; ingest dedupe; feed validation; 401 without token; hack_back → 403; push_feed + verify_run | `tests/cerberus-sentinel.test.ts` (9) | TESTED | live hub with a real run under SECURE_MODE |
| 2026-11-23 19:42 | Lab card `cerberus-sentinel` | kind local; BUILT+TESTED / DESIGNED text; legal limit names § 1030 + no hack-back; route `/offsec/cerberus` | `lib/offsec/wip-modules.ts` entry + page | BUILT | browser pass of the panel with a real run |


---

## Photon-Qudit Gate software (SHDL Phase 10) — 2026-11-23 07:20 America/New_York (`feature/photon-qudit`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-23 07:20 | Qudit gates | Unitarity of X, Z, F, CSUM, CZ, phase gate; X^d = Z^d = I with no smaller power; ZX = ωXZ; FXF† = Z; F² parity, F⁴ = I; F maps Z eigenbasis → X eigenbasis; CSUM = (I⊗F†)CZ(I⊗F); CSUM^d = CZ^d = I — for d = 2, 3, 4, 5, 7 | `tests/shdl-photon-qudit.test.ts` | TESTED (classical simulation) | — |
| 2026-11-23 07:20 | numpy cross-check | TS matrices equal `scripts/photon-qudit/numpy_reference.py` (numpy 2.5.5) to 1e-12; numpy confirms every identity | `tests/shdl-photon-qudit.test.ts` | TESTED | — |
| 2026-11-23 07:20 | Register + measurement | apply1/apply2 (non-adjacent) match kron; norm kept over a 40-gate random circuit; F\|0⟩ uniform by χ² (d = 3, 4, 5, 40 000 shots); Born rule within 4σ; (F⊗I)·CSUM gives perfectly correlated outcomes and collapse; CZ phase-kickback in the F basis; CSPRNG default | `tests/shdl-photon-qudit.test.ts` | TESTED (seeded) | — |
| 2026-11-23 07:20 | λ rails / phase / Spectral Check | source rails 405/520/630/850 nm, 0.2 nm tol; overlap refused; nearest rail and signed Δλ; phase wrap-around and I/Q; spec §16 520→521 nm = drift | `tests/shdl-photon-qudit.test.ts` | TESTED (software) | Phase 9 rig readings |
| 2026-11-23 07:20 | Spectral Check → C³-L | simulated reading builds a valid hashed message, always `fixture: true`; default C³-L rejects it; test C³-L labels it `fixture` (not `measured`) and flags `lambda_tier` drifting | `tests/shdl-photon-qudit.test.ts` | TESTED with simulated data only | Real non-fixture message from a spectrometer |
| 2026-11-23 07:20 | Q = (λ, φ, τ, a) codec | 4×4 = 16 default; τ/a multiply d; every symbol round-trips verified; out-of-band refused; 36 Hz / 108 Hz → 3 PWM cycles; bytes ↔ base-d for d = 2, 3, 4, 16, 64; real sigil packet round-trips through a SIMULATED channel and a corrupted symbol is refused; SIMULATED SER rises with noise and with 8 phase levels | `tests/shdl-photon-qudit.test.ts` (53 total) | TESTED (simulation) | Measured SER vs d on the rig |
| 2026-11-23 07:20 | Mutation check | Flip Z's phase sign → 9 tests fail; break CSUM's shift → 8 tests fail | manual | TESTED | — |
| 2026-11-23 07:20 | Whole suite | `npx vitest run` | 1218 passed, 1 failed, 10 skipped (1229); failure `tests/panel-seats.test.ts` live Ollama seat — also fails on `origin/main` 45d7e86 on this box (environment) | Pre-existing | Box Ollama model for the panel seat |
| 2026-11-23 07:20 | Typecheck | `tsc --noEmit -p .` | clean | — | — |
| 2026-11-23 07:35 | /api/shdl/photon-qudit | auth fail-closed; describe labels + invariant; text round-trip; drifted symbol reported by decode, refused by verify (422); 8-phase alphabet; 400 on bad input; spectral accepted/drift always fixture:true; sigil vector → symbols → glyph; SIMULATED channel seeded + SER rises with noise; F·CSUM entangled state + correlated shots; X^d = I, F·F† = I, seeded measurement collapse; oversize/bad ops refused | `tests/shdl-photon-qudit-route.test.ts` (11) | TESTED (simulation) | Real spectrometer feed |
| 2026-11-23 07:35 | Whole suite (after wiring) | `npx vitest run` | 1229 passed, 1 failed, 10 skipped (1240); failure is the same environment-only `tests/panel-seats.test.ts` live Ollama seat | Pre-existing | — |

## Phone suite completion + anti-mock tripwire — 2026-11-24 01:30 America/New_York (`feature/phone-suite-and-tripwire`)

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-24 01:30 | /api/adb/{install,push,pull,files,forward,logcat} | 403 without configured token / 401 wrong token; bad serial / path / forward spec → 400 + IDS + audit; adb missing → 503; device absent → 404; install multipart zip-header check; push stages + cleans up; pull streams and refuses dirs; ls -la parse; forward add/list/remove; logcat filter + clear; args passed as arrays | `tests/adb-phone-routes.test.ts` (12) | TESTED (mocked adb) | Physical device run |
| 2026-11-24 01:30 | Phone helpers | parseLsLa (toybox + legacy), path join/parent, byte format, log level + filter, token store, failure messages | `tests/phone-suite-helpers.test.ts` (10) | TESTED | — |
| 2026-11-24 01:30 | Obsidian vault page | real listing, tags/wiki-links from note text, filter, unconfigured state | `tests/obsidian-vault-page.test.ts` (4) | TESTED | Configured vault on host |
| 2026-11-24 01:30 | PatternBoard tone | parseTone bounds (20–20000 Hz, 0–1 amp), summary, bars; null on missing/invalid | `tests/pattern-board-tone.test.ts` (6) | TESTED | — |
| 2026-11-24 01:30 | Truth Lens engine | `tone_partials` matches WAV mapping; cards carry partials | `scripts/truth-lens/test_resonance.py` (13) | TESTED | — |
| 2026-11-24 01:30 | No-fake-values / quarantine guards | new guards for vault, reports, phone page + panels, pattern-tone, simulated-routes; phone suite complete and honest; banners match reality | `tests/no-fake-values.test.ts`, `tests/quarantine-guard.test.ts` | TESTED | — |
| 2026-11-24 01:30 | Anti-mock tripwire | repo passes A+B; tamper → expected vs actual hash; deleted / unpinned file; banned mock, fabricated random, stale banner, glyph flip (code + .env); comments / IDs / tests / quarantine ignored; hash chain + git attribution + diff; edited log breaks chain at line 1; CLI exit 1, no revert, re-pin refused while mock present; npm/CI/gitignore wiring | `tests/anti-mock-tripwire.test.ts` (9) | TESTED | — |
| 2026-11-24 01:30 | Whole suite | `npx vitest run` | 1320 passed, 1 failed, 10 skipped (1331); 171 files passed, 1 failed, 1 skipped (173). Failure: `tests/panel-seats.test.ts` live Ollama seat — environment-only, same as prior runs on this box | Pre-existing | Box Ollama model for the panel seat |
| 2026-11-24 01:30 | Typecheck / audit | `tsc --noEmit -p .` clean; `npm audit` 71 → 22 | — | — | Major upgrades for maplibre-gl / vitest |
| 2026-11-27 19:50 | Kanban Investigator — scope gate | Org needs public-source note; public figure needs role; person Stage-1 locked (423) then basis + consent + note (+ ref); every attempt audited, hash chain intact | 3/3 gate cases in `tests/investigator.test.ts` passed | TESTED | Operator review of attestation wording; independent audit (VALIDATED) |
| 2026-11-27 19:50 | Kanban Investigator — case ops + guard | Idempotent upsert, source merge, unsafe URL dropped, person-card role/source required, private attrs + phone-like values refused, connect/neighborhood/timeline/questions, cascade delete, MD export in ET, Intel Graph bridge | 4/4 ops cases passed | TESTED | Larger cases (1k+ cards) performance pass |
| 2026-11-27 19:50 | Kanban Investigator — `/api/investigator` | 401/403 fail-closed; full lifecycle; 422 on private attr; 400 bad column; md/json export; push-intel-graph; delete needs confirm | 2/2 route cases passed (9/9 file total) | TESTED | Browser e2e spec under `tests/e2e/` |
| 2026-11-27 19:50 | Kanban Investigator — UI | Overview / Board / Entity / Graph zoom, neighborhood highlight, case file, gate denial on person case — live dev server + Playwright with real Cloudflare public-record case (50 entities / 57 links) | Screens captured, 0 page errors | BUILT (manually exercised) | Automated Playwright spec in CI |
| 2026-11-27 19:50 | Whole hub suite on `feature/investigator-board` | `npx vitest run`, `tsc --noEmit`, `next build`, anti-mock tripwire | vitest 1327 passed, 13 skipped, 0 failed (174 files; `.env.example` gained INVESTIGATOR_* vars); tsc 0 errors; build OK; tripwire OK (55 pinned) | TESTED | — |
| 2026-11-28 01:41 | HealGate capability gate (F3 residual / N3) | Read-only allowlisted `monitor` status-read, no token, approved; `monitor` + side-effecting payload (restart / type:patch / command / filesToWrite) rejected without token; unknown action rejected without token; token path still works for heal, side-effecting monitor, unknown action; replay-before-heal preserved for read-only monitor | `tests/selfhealing-heal-gate.test.ts` (11; 6 new) all passed | TESTED | Independent review (VALIDATED); whether Governor / AutonomyGovernor name lists should share the same registry |
| 2026-11-28 01:41 | Whole hub suite on `fix/healgate-capability-gate` | `npx vitest run`, `tsc --noEmit -p .` | vitest 1333 passed, 13 skipped, 0 failed (173 files passed, 1 skipped); tsc 0 errors. Local commit only, not pushed | TESTED | — |

---

## Security fix batch — 2026-11-28 02:35 America/New_York (branch `fix/security-batch-2026-11-27`)

Full suite: `npx vitest run` — 186 files passed, 1 skipped; 1516 tests passed, 13 skipped. `tsc --noEmit` clean. `gitleaks detect` on `c25c7e0..HEAD` and `gitleaks dir .` — no leaks. `npm run verify:integrity` OK (102 pinned files).

| Date (America/New_York) | Surface | Case | Result | Real vs designed | Further validation needs |
| --- | --- | --- | --- | --- | --- |
| 2026-11-28 02:35 | F3 heal gate | Shape allowlist; exact Heimdall payloads (`payload.command`, `Command`); read-only name cannot carry a mutating token; handler-id binding | 15/15 `tests/selfhealing-heal-gate.test.ts` | TESTED | Real heal executor does not exist yet |
| 2026-11-28 02:35 | dev-operator (N2/F9/F12) | Auth, traversal ids, symlink, SECURE_MODE unsigned refusal, signed install path, learn source | 12/12 `tests/dev-operator-security.test.ts` | TESTED | — |
| 2026-11-28 02:35 | Route-auth sweep | Static inventory: no unguarded handler; each swept handler refuses no/wrong token | 74/74 `tests/route-auth-sweep.test.ts`; 3/3 `tests/hub-auth-fetch.test.ts` | TESTED | Browser pass of every panel with the token set |
| 2026-11-28 02:35 | Evidence postgres (N4) | Allow-listed queries, identifier verification, LIKE escaping, caller SQL refused | 7/7 `tests/evidence-postgres-queries.test.ts`; PGlite real-PG run (`/workspace/reviews/probes-2026-11-27/pglite-evidence-postgres.json`): injection blocked, READ ONLY blocked DELETE | TESTED (PGlite) | A live Postgres server over TLS |
| 2026-11-28 02:35 | Live shell | Allow-list, metacharacters, jail, Commander token outside allow-list, session id, audit chain | 10/10 `tests/live-shell-allowlist.test.ts` | TESTED | Windows host translations |
| 2026-11-28 02:35 | Loopback bind / Upstash | package.json + compose bind 127.0.0.1; scan script needs env | 4/4 `tests/bind-loopback.test.ts` | TESTED | Container run on a host |
| 2026-11-28 02:35 | CSRF gate | Cross-site, foreign Origin, form content-type refused; loopback aliases; multipart/Twilio exceptions | 7/7 `tests/csrf-gate.test.ts` | TESTED | Tauri webview origin on a real build |
| 2026-11-28 02:35 | Token split (N6) | Distinct principals, mint ≠ approve, self-approval refusal, persisted nonces | 8/8 `tests/scoped-tokens.test.ts`; 5/5 `tests/shdl-api.test.ts` | TESTED | — |
| 2026-11-28 02:35 | Sensor ingest (item 4) | Hub token + HMAC/ECDSA signature, body tamper, nonce replay (persisted), stale ts, seq, schema, identity binding, 32 KiB cap, rate limit + drops; legacy ingest auth + spoof refusal | 9/9 `tests/sensor-ingest.test.ts` | TESTED | A real Windows sensor client signing events |
| 2026-11-28 02:35 | Tier A gate | Thresholds 85/90, corroboration/known-bad/tamper, deterministic only, sensor confidence ignored, policy can only tighten | in 27/27 `tests/sensor-response.test.ts` | TESTED | Tuning on real Sysmon/Defender telemetry |
| 2026-11-28 02:35 | Tier A suspend (Linux) | Real SIGSTOP/SIGCONT on a spawned child; pid-reuse refusal; 4 h / 24 h lease auto-resume; veto list | in `tests/sensor-response.test.ts` | TESTED on the Linux box | — |
| 2026-11-28 02:35 | Tier A quarantine (Linux) | Real 0400 copy + exec bits cleared on the original (stays); restore; no auto-restore; symlink / hash mismatch / protected path refused | in `tests/sensor-response.test.ts` | TESTED on the Linux box | — |
| 2026-11-28 02:35 | Tier A isolation (Linux nft) | Ruleset content; apply/lift argv; 15-min witness-loss lift; 30-min unconfirmed lift; hold; onTimeout=hold | in `tests/sensor-response.test.ts` — commands captured by an injected runner | **UNTESTED: nft apply/lift never run** (would cut the shared box off the network) | A disposable Linux VM/netns with root: apply, confirm only loopback/DHCP/witness pass, lift |
| 2026-11-28 02:35 | Windows contain executor | NtSuspendProcess/NtResumeProcess via PowerShell, icacls deny-execute, NetFirewall isolation, Stop-Process | none | **UNTESTED** (no Windows host) | A Windows 11 VM: suspend/resume a test process, icacls deny + restore, firewall isolate with witness exception + lift, verify pid/start-time guard |
| 2026-11-28 02:35 | FP budget | 3 suspend, 5 quarantine, 6 total per 15 min, 12/day; Commander reset; tampered ledger fails closed | in `tests/sensor-response.test.ts` | TESTED | — |
| 2026-11-28 02:35 | Q15 allowlist + engagement | Commander-bound changes; binary hash pin + invalidation; directory symlink escape; tampered file → LKG; engagement 8 h / 24 h cap, children/drops alert-only, isolation suppressed, rollback/tamper, window | in `tests/sensor-response.test.ts` | TESTED | Real msfvenom/nc engagement on the Windows host |
| 2026-11-28 02:35 | Tier B | Kill (real SIGKILL) and delete need bound Commander token, also for allowlisted; wipe/config_change 501 | in `tests/sensor-response.test.ts` | TESTED (kill/delete Linux) | Remote Tier B via contain executor (not built) |
| 2026-11-28 02:35 | Response routes | End-to-end signed ingest → automatic quarantine; status auth; reverse needs approver; SHDL approval from stored alert; signed order pull | 5/5 `tests/sensor-response-routes.test.ts` | TESTED | Contain executor pulling orders on a sensor host (not built) |
| 2026-11-28 02:35 | F13 CSP / F15 eyes-only | connect-src tightened, extra list validated; no log-key fallback, distinct reader token | 5/5 `tests/csp-eyes-only.test.ts` | TESTED | Browser pass of map panels |
| 2026-11-28 02:35 | F6 handshake | Interpreter pin; swap-after-check runs the verified bytes; strict marker | 7/7 `tests/heimdall-handshake-route.test.ts` | TESTED | Real engines venv with `HEIMDALL_PYTHON_SHA256` set |
| 2026-11-28 02:35 | F11 / F14 | Wildcard excludes restricted; plaintext refusal; tag cap | 3/3 `tests/f11-f14-lanes-memory.test.ts` | TESTED | — |
| 2026-11-28 02:35 | Integrity tripwire | 102 pinned files incl. security core | 9/9 `tests/anti-mock-tripwire.test.ts`; `npm run verify:integrity` OK | TESTED | — |
| 2026-11-29 07:15 PT | Constellation / anti-drift / frequency (hub) | SWRR parity with Kotlin; weights 8/5/3/2; deps order + upstream context; reprompt-then-accept; persistent drift → FAILED; secret redaction; persona/consciousness/lattice/frequency-auth rejected; scope target BLOCK + skip downstream; runaway ABORT with measured teardown; executor outliving grace → activeAfter=1 ok=false; live scope change → ABORT; invalid graphs; REPLAY_APPROVED_ONLY block/approve; model unavailable → failed with null output | 17/17 `tests/constellation.test.ts`; full suite 1532 passed, with one timing-flaky `sensor-response` case that passed on rerun; `tsc --noEmit` 0 errors | TESTED | Real Ollama run on G18 after GB-77; Commander-token approve via live route |
| 2026-11-29 07:15 PT | `/api/brain/constellation` route | GET bands/audit; POST deploy (left.task + brain.ask with BRAIN_MODEL_MODE=off): plan/wrap done, ask failed honestly, returnToSelf ok, report file written; no token → 401; `/brain` → 200 | live `next dev` smoke on box :3197 | TESTED | Browser pass of panel |
| 2026-11-29 07:15 PT | Kotlin brain-hemisphere | 13 new ConstellationTest cases including the interrupt of a blocking model call on teardown (<2.5 s) | 21/21 gradle test | TESTED | Android/WRAITH bridge not in scope |
| 2026-11-29 07:16 PT | Constellation · LIVE Ollama on G18 (WSL worktree, Windows Ollama :11434, `huihui_ai/qwen3-abliterated:14b`) | 4-node graph plan→(port ∥ root)→wrap; mustInclude "22" / "PermitRootLogin" | 1/1 `tests/constellation-live-ollama.test.ts` (opt-in `CONSTELLATION_LIVE_OLLAMA=1`): COMPLETE, both model nodes first attempt, no drift, 16.6 s wall (parallel), returnToSelf ok activeAfter 0 | TESTED live | Larger graphs; unloadModels on a dedicated Ollama |
| 2026-11-29 10:45 | Harmonic core (`lib/harmonic`) | DFT bin peak; signature determinism; self-resonance 1; embedder mismatch throws; segmentation/kinds/logoforms; stable node ids; spiral position; resonant recall ranks first; persistence mode 600; cap + dedupe; baseline EMA; affect felt:false; tunnel rule (public :11434 refused); spend gate free_only/capped | 13/13 `tests/harmonic-core.test.ts` | TESTED | Recall accuracy on a labelled set with nomic-embed-text |
| 2026-11-29 10:45 | Harmonic gateway + `/api/harmonic` | Loopback Ollama-protocol server: context injection, memory write + recall next call, return-to-self before→after (off-tune → re-anchored), claim-gate reprompt + secret redaction, `<think>` strip, pod free ok / paid refused / unknown, cloud guests needsKey with empty text, status names-only, route 403/401/200 | 9/9 `tests/harmonic-gateway.test.ts` (incl. remember:false leaves memory + baseline untouched) | TESTED | Live cloud calls once keys exist; live G18 Ollama (opt-in `HARMONIC_LIVE_OLLAMA=1`) |

## Compute · Pay · Phone (2026-11-29 07:52 America/Los_Angeles)

| Test | Result |
| --- | --- |
| tests/compute-pay-phone.test.ts (19 offline + 2 live) | 21/21 pass on G18 (LIVE_NET=1) |
| tsc --noEmit | 0 errors |
| full vitest | all pass except tests/truth-lens-hub.test.ts strict-attestation case (pre-existing, unrelated to this branch) |
| 2026-11-29 11:10 | Harmonic lattice (`lib/harmonic` 7×7) | seven-signal fixtures; spiral classes + unclassified; lattice resonance symmetric/bounded; grid + DFT spectrum; interference add/cancel + seeded re-rank lifts affect-matched candidate; pluck decay/hops/unknown; mahalanobis+embedding drift rises off-baseline; Echo phases; SMF/WAV validity + id guard; ladder walk + SPEND_GATE_MODE | 12/12 `tests/harmonic-lattice.test.ts` (incl. pod-provider rung bridge) | TESTED | Validate signals on his real archives; recall benefit on a labelled set |
| 2026-11-29 11:10 | `/api/harmonic` lattice actions + `GET /api/harmonic/lattice` | signals, baseline build, lattice 401/200 grid 7×7, pluck from a stored node, sonify 409 when disabled; echo phases + interference + signalsDrift on calls | 9/9 `tests/harmonic-gateway.test.ts` | TESTED | Browser pass of the Lattice tab on G18 |
| 2026-11-29 11:20 | Harmonic gateway · LIVE on G18 :3100 (image from main 10d41b6 + GB-76 overlay) | `/api/harmonic` status (embedder `ollama:nomic-embed-text`, keys names-only, local-ollama pod reachable, free_only); real call `huihui_ai/qwen3-abliterated:14b` "SSH port" → "SSH uses TCP port 22 by default.", prompt resonance vector term 0.7956, anti-drift NONE, Echo Prime 1604 ms / Pulse 15758 ms / Pause 35 ms / Echo 3 ms; signals + lattice 7×7 endpoints 200 with token, 401 without; Gemini → needsKey | live smoke from inside the container (own token, never printed) | TESTED live | Cloud guests once keys exist; browser pass of the Lattice tab |
| 2026-11-29 09:45 | Harmonic add-ins (modular + installers) | `tests/harmonic-addins.test.ts` (7): manifests valid + acyclic; pack import-closure check clean; defaults (sonify off unless HR_SONIFY_ENABLED=1); disable blocked by dependents / cascade / bundle reinstall order / state file 600; routes 409 when owner disabled; installer verify→install into fresh hub, identical skip, conflict refusal + --force backup, tampered pack/index refused, unsigned refused, missing host files refused | vitest | TESTED (unit) | Operator signs `harmonic-index.json`; publish packs to a second hub |
| 2026-11-29 09:50 | Harmonic add-ins · LIVE on G18 :3100 (image from main 1b05fa4 + local merge of fix/gb76-home-shell e10f1d9) | `/api/harmonic/addins` lists 7 (6 on, sonify off); disable lattice without cascade → 409 blockedBy gateway; cascade → lattice+gateway off; `signals` → 409 while off; one-click bundle install → both back on; `signals` 200; `/marketplace` 200; gateway call to `huihui_ai/qwen3-abliterated:14b` still OK (vector term 0.7956, anti-drift NONE) | live smoke inside the container (own token, never printed) | TESTED live | Browser pass of Marketplace "Harmonic add-ins" + /brain Add-ins tab; operator-signed pack index |
| 2026-11-29 10:28 PT | EchoNexus Prime 42 merge (`lib/echonexus`, `/api/echonexus`) | yaml-lite subset + loud failures + shipped configs parse; registries (presence only from live probe; role picks; AUDIO EXTERNAL, IMAGE PLANNED); bridge policy default deny, unknown verdict → deny, permitted_roots, single-use approvals bound to subject+args, hash-chained audit tamper detection, unreadable policy → deny all; WhisperMesh seal/verify/tamper/parent-link; Heimdall local-first pick, PRIVATE never leaves machine, local→pod→ladder→cloud fallback, no cloud without key, ok:false when all down; 4-seat chain archived + verified, stops on failed seat; sigil registry sha256 + version bump; GhostRoot markdown search; live probes only lower claims; add-in deps | 20/20 `tests/echonexus.test.ts` (+15/15 `tests/overflow-ladder.test.ts` after merging GB-80) | TESTED | Live G18 rows below |
| 2026-11-29 10:43 PT | EchoNexus live on G18 :3100 (in-container, authenticated) | page 200, API 401 unauthenticated; CHAT via Heimdall → local qwen3-abliterated:14b real reply 37.5 s; private lock 0 remote; policy push → approval_required, create_account → denied; audit chain ok 8 rows; sigil register + embed ok; overflow rungs local up / runpod unconfigured | `verify.sh` | PARTIAL → fixed | REASON/CODE lane refused by GhostRelay name heuristics (chain stopped at planner); fixed via `relayCapability`; re-verify row below |
| 2026-11-29 11:21 PT | EchoNexus live re-verify on G18 :3100 (main f009e49 + phone-live + companion-ai local build merges) | REASON/CODE plan → local qwen3-30b; CHAT call 12 s real reply; 4-seat chain planner→reasoner→verifier→synthesizer all ok on qwen3-30b in 127 s, 5 hops verified + archived; trained pack verified 0.9691 vs chance 0.1111; policy approval_required / denied as configured; audit chain ok 34 rows; /companion /phone-voice /echonexus 200; APIs 401 without token | `verify.sh` | RUNNABLE | Ghostlight vault empty (no export); RunPod rungs unconfigured; no cloud keys |
| 2026-11-29 10:28 PT | Σ3D-SYMTRAIN CUDA (engines `feat/symtrain-cuda` 8905e35) | RTX 5080 torch 2.11+cu128; family-disjoint split 29/7/9 fonts; held-out 0.9691 vs chance 0.1111; gate ≥ 0.95 | 32/32 engines symtrain pytest; gate passed | TESTED (live GPU) | pack needs container `storagePath` (fixed) |
| 2026-11-29 10:28 PT | Full suite on merge branch | tsc --noEmit 0 errors; vitest 194 files / 1628 pass / 17 skipped after documenting `ECHONEXUS_*` in `.env.example` | box worktree | TESTED | — |
| 2026-11-29 10:10 | Phone · Voice suite (`lib/phone-suite`, `/api/phone-suite/**`) | prosody F0 90–300 Hz within 0.1 Hz (octave fix), RMS/onset/labels, baseline z + toneShift; µ-law + PCM16 WAV; UCB1 arm pick/reward; per-caller memory and remember-consent wipe; Twilio signature over form + JSON envelope (valid / tampered / no base); signed audio clip capability (tamper / expiry / path / key mode 600); consent + TCPA + confirm-token outbound; operator gate (StirVerstat A / PIN); burst / geo-drift / OTP alerts; sensitive-SMS findings; session greet → turn → `<Play>` with injected seams; plan / eSIM / checkout; 5 add-in manifests valid with installers present | `tests/phone-suite.test.ts` + route-auth-sweep + csrf-gate: 99/99 | TESTED (unit) | Live call once Twilio and ElevenLabs keys exist |
| 2026-11-29 11:15 PT | Companion AI chat page (`/companion`) + device-bridge move | encrypted threads create/append/list/rename/regenerate-truncate/delete + no plaintext at rest; Ollama NDJSON stream reader across split chunks + error line; pick validation (uninstalled model, keyless cloud, unknown provider); honest health when Ollama is down; markdown blocks incl. open streaming fence; `<think>`/action-fence hiding; NDJSON partial tail; companion-bridge tests on new paths | `tests/companion-ai-chat.test.ts` 9/9 + companion-ai-* suite | TESTED (unit) + live smoke on G18 | Models registry + MCP bridges (fast follow) |
| 2026-11-29 11:40 PT | Companion live E2E on G18 :3100 (image 6799c62) | authenticated streaming chat (hub token inside the container, never printed): 14b ok 60–61 tok/s; 30b-a3b ok 83–90 tok/s; thread persisted (2 msgs) then deleted; unauthenticated from host with a foreign Host header → 401; unauthenticated operator grant → 401; loopback-host chat → 200 by design; /companion 200, /device-bridge-mobile 200, /companion/bridge → 307 /device-bridge-mobile/bridge; models 41 rows / 29 pull cmds; bridges 6 RUNNABLE / 2 PARTIAL | tests/companion-ai-models-bridges.test.ts 11/11; full suite 1696 pass, 1 pre-existing truth-lens-hub failure (untouched by this change) | TESTED live | Hermes reachable; knowledge corpus build in the live volume |
| 2026-12-05 09:55 PT | /ai-hub engine chat persistence (`lib/ai-chat/*`, `/api/ai-chat/conversations/**`, `/api/engines/[engine]/chat` conversationId, `EngineChat.tsx`) | store create/append/list order/title; survives closed handle (restart); context order, cap, error rows excluded; archive keeps messages; hostile text stored as data; zod rejects bad engine/empty patch/oversize seed; routes 401 without token; model gets prior turns after simulated refresh; failed call stored as error and not replayed; cross-engine / bad id rejected; stateless path unchanged; PATCH rename/archive | `tests/ai-chat-persistence.test.ts` 12/12; `tsc --noEmit` 0 errors; full suite 1744 pass, 3 fail (2 live-Ollama tests `panel-seats`, `shdl-integration` return model_error on this box; `env-example-coverage` fixed by documenting the new env vars, now 3/3) | TESTED (unit + route); browser flow NOT yet exercised live | Live check after `deploy <hash>`: send to AXIOS, F5, thread must reload and the model must recall |
| 2026-12-06 21:45 PT | AURORA BLACK on test :3200 (feat/aurora-black) | tsc 0, build OK, vitest all pass, parity 0 missing, route smoke 0 failures |
