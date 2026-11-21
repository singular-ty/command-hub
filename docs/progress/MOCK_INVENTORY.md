# Mock / Fake / Demo Code Inventory

Generated 2026-11-15 02:49 ET by Grok Bot. Private repos scanned at: `command-hub@6a65ebf`, `singular-ty-engines@f6912f0`, `soundcheck@67fa32b`, `ghostlight-vault@74eb91c`.

Standing rule (operator, 2026-11-15): *No fake stuff, no mock stuff, no demo stuff. Placeholders are OK only for UI/UX organization and development planning. Build everything real with real data. Test what we can; note what cannot be tested yet, why, and what testing requires. Document all work and progress.*

Add-only: this file inventories; nothing was deleted or edited in code. Files owned by open branches `feature/shdl-runtime`, `feature/spine-heimdall-relay`, `feature/symtrain-real` were not touched.

## Method

- Scanned every git-tracked `.ts/.tsx/.js/.py/.kt/.sh` file (excluding node_modules, tests, fixtures, `_quarantine`) for `Math.random()`, Python `random.*`, `mock/fake/demo/synthetic/simulat/stub/dummy/sample` identifiers, and hardcoded metric constants (`coherence|resonance|confidence|integrity|truth = 0.xx / NN`).
- Ignored random used for IDs/nonces/backoff, JSX `placeholder=` attributes, and comments that say something was *removed*.
- **User-reachable** = imported (transitively) by an `app/**/page.tsx`, `layout.tsx` or `app/api/**/route.ts` in command-hub (static import-graph crawl, 244 entry points, 640 reachable files). Engines/soundcheck/vault code is CLI-only unless a hub route spawns it.
- Labels: **UNLABELED** = presented as real with no marker; **LABEL-NEEDED** = static design constants/narrative that should be labelled; **LABELED** = honestly marked stub/demo/dry-run but still not real; **COSMETIC** = randomness only for visuals (not counted); **FP** = false positive (not counted).

## Counts

| Bucket | Files |
|---|---|
| Counted fake/mock paths (all buckets below) | **146** |
| User-reachable, unlabeled / label-needed | **41** |
| User-reachable, labeled stub/demo | 10 |
| Not reachable from any page/route (dead/legacy or CLI-only) | 95 |
| Cosmetic randomness (not counted) | 4 |
| False positives (not counted) | 1 |

Test fixtures that are honestly synthetic and used only by smoke tests (not counted): `soundcheck/datasets/make_fixtures.py`, `ghostlight-vault/tools/ingest_gemini_takeout.py --smoke`, `ghostlight-vault` synthetic Gemini Takeout fixture, `ghostlight_vault smoke`. `soundcheck` 'synthetic' is a class label (synthetic speech), and `sklearn DummyClassifier` is a baseline comparison — both legitimate.

## Top 5 user-reachable fakes (fix first)

| # | File | Surface | What it fakes | Real replacement |
|---|---|---|---|---|
| 1 | `app/page.tsx` | app/page.tsx | Home dashboard CPU / memory / network % regenerated with Math.random every 5 s ('Simulate real-time updates'). | Poll /api/live/sys (lib/live/sys.ts getSystemSnapshot already reads os.cpus/loadavg/freemem); show UNKNOWN when unavailable. |
| 2 | `hooks/useRealPhoneSuite.ts` | app/phone-suite/page.tsx | 'Real' phone suite: `dumpsys battery` output fabricated (random level/voltage/temperature, 'Ion Cannon Enhanced'). | Call /api/adb/[deviceId]/battery (real adb) and render its output. |
| 3 | `app/intelligence/sigint/page.tsx` | app/intelligence/sigint/page.tsx | SIGINT log stream: random MHz, protocol, signal strength and canned 'Encrypted payload' content every 10 s. | Real SDR feed (rtl_power / rtl_fm / SoapySDR on an attached RTL-SDR) via an API route; empty state 'no receiver attached' otherwise. |
| 4 | `app/ai-autonomy-tests/page.tsx` | app/ai-autonomy-tests/page.tsx | AI autonomy test results and drift logs are hardcoded mockTests / mockLogs arrays shown as results. | Run the real test harness (vitest/pytest results JSON or /api/ai/ops engine-smoke) and render its output with run timestamp. |
| 5 | `components/terminal/network-map.tsx` | app/phone-suite/page.tsx,app/terminal/page.tsx | Terminal network map: node status warning/normal and traffic % random. | Real LAN discovery (arp/nmap via offsec allowlist) + interface counters. |

## User-reachable — unlabeled or label-needed (41)

| Repo | File | Reachable from | Label | What it fakes | Real replacement needed | Evidence (line: code) |
|---|---|---|---|---|---|---|
| command-hub | `app/ai-autonomy-tests/page.tsx` | app/ai-autonomy-tests/page.tsx | UNLABELED | AI autonomy test results and drift logs are hardcoded mockTests / mockLogs arrays shown as results. | Run the real test harness (vitest/pytest results JSON or /api/ai/ops engine-smoke) and render its output with run timestamp. | 35: const mockTests: AITest[] = [; 69: setAiTests(mockTests) |
| command-hub | `app/intelligence/kepler/page.tsx` | app/intelligence/kepler/page.tsx | UNLABELED | Kepler map renders a built-in sampleData entity set as the dataset. | Load entities from the evidence/recon store or a user-uploaded CSV; empty state otherwise. | 80: const sampleData = {; 196: const sampleEntities: Entity[] = sampleData.data.data.rows.map((row, index) => ({ |
| command-hub | `app/intelligence/messages/page.tsx` | app/intelligence/messages/page.tsx | UNLABELED | Message analytics series with random noise added to values. | Compute series from the real message store/ADB messages API; no noise. | 74: const noise = (Math.random() - 0.5) * 15 |
| command-hub | `app/intelligence/sigint/page.tsx` | app/intelligence/sigint/page.tsx | UNLABELED | SIGINT log stream: random MHz, protocol, signal strength and canned 'Encrypted payload' content every 10 s. | Real SDR feed (rtl_power / rtl_fm / SoapySDR on an attached RTL-SDR) via an API route; empty state 'no receiver attached' otherwise. | 52: frequency: `${(Math.random() * 500 + 100).toFixed(2)} MHz`,; 53: protocol: ["AM", "FM", "Digital"][Math.floor(Math.random() * 3)], |
| command-hub | `app/markdown-editor/page.tsx` | app/markdown-editor/page.tsx | UNLABELED | Document 'coherence: 0.87' hardcoded metadata. | Remove metric or compute a defined measure (e.g. link/heading lint score) and label it. | 29: coherence: 0.87, |
| command-hub | `app/page.tsx` | app/page.tsx | UNLABELED | Home dashboard CPU / memory / network % regenerated with Math.random every 5 s ('Simulate real-time updates'). | Poll /api/live/sys (lib/live/sys.ts getSystemSnapshot already reads os.cpus/loadavg/freemem); show UNKNOWN when unavailable. | 142: cpu: Math.floor(Math.random() * 40) + 10,; 143: memory: Math.floor(Math.random() * 30) + 50, |
| command-hub | `app/sacred-hall/page.tsx` | app/sacred-hall/page.tsx | LABEL-NEEDED | Hardcoded resonanceHz values (432/528/40/963…) per item; static design values, not measurements. | Label as DESIGN CONSTANTS (claim status HYPOTHESIS) in UI; no measured values exist. | 32: resonanceHz: 432,; 43: resonanceHz: 528, |
| command-hub | `components/3d/network-visualization.tsx` | app/visualizations/page.tsx | UNLABELED | 3D network graph: node status (online/warning/…) and links chosen at random. | Feed from compute-fabric node registry / Heimdall health; random only for layout positions. | 122: const radius = 5 + Math.random() * 2; 125: const y = (Math.random() - 0.5) * 4 |
| command-hub | `components/3d/system-health.tsx` | app/visualizations/page.tsx | UNLABELED | 3D system health: memory used '4-28 GB' random, load bars random. | Drive from /api/live/sys snapshot. | 26: .map(() => Math.random() * 0.8 + 0.2); 82: const used = Math.random() * 24 + 4 // 4-28 GB used |
| command-hub | `components/CommandHub/PhoneSuite.tsx` | app/phone-suite/page.tsx | UNLABELED | Trunk 'connected' with random latency; random IMEI generation. | Measure real latency (ping/ADB round-trip); never generate IMEIs — read from device via adb. | 333: trunk.id === trunkId ? { ...trunk, status: "connected", latency: Math.floor(Math.random() * 100) + 20 } : trunk,; 350: const newIMEI = Math.floor(Math.rand |
| command-hub | `components/CommandHub/legacy/LiamERD.tsx` | app/intelligence/erd/page.tsx | UNLABELED | Investigation ERD loads a hardcoded mockData case. | Load from evidence store (app/api/evidence) or empty state. | 105: const mockData: InvestigationData = {; 216: setInvestigationData(mockData) |
| command-hub | `components/CommandHub/modules/BeastWagonVisualization.tsx` | app/beastwagon/page.tsx | UNLABELED | BeastWagon battery drifts randomly; scene object placement random. | Real vehicle telemetry (OBD-II/BMS over serial/CAN) or 'no telemetry source'. Scene placement random is cosmetic. | 262: const x = (Math.random() - 0.5) * 80; 263: const z = (Math.random() - 0.5) * 80 |
| command-hub | `components/CommandHub/modules/CommandHubExplorer.tsx` | app/file-explorer/page.tsx | UNLABELED | File explorer shows a hardcoded mockItems tree. | List real files via a guarded fs API (allowlisted roots) or Ghostlight Vault. | 68: const mockItems: FileSystemItem[] = [ |
| command-hub | `components/CommandHub/modules/LegacyModuleLoader.tsx` | app/legacy-modules/page.tsx | UNLABELED | Legacy module list is a hardcoded mockLegacyModules array. | Read modules/ directory + module.json manifests. | 25: const mockLegacyModules: LegacyModule[] = [ |
| command-hub | `components/app-shell.tsx` | app/dashboard/page.tsx,app/evidence-explorer/page.tsx | UNLABELED | Shell footer shows static 'COHERENCE: 0.95' on dashboard/evidence pages. | Remove or replace with a real health value (e.g. /api/live sys or Heimdall status). | 241: <span>COHERENCE: 0.95</span> |
| command-hub | `components/audio/resonance-equalizer.tsx` | app/music/page.tsx | UNLABELED | Music page 'resonanceSync / harmonicBalance / spatialDepth' random-walk percentages. | Compute from Web Audio AnalyserNode on the playing stream, or remove. | 56: resonanceSync: 75,; 70: resonanceSync: Math.max(0, Math.min(100, prev.resonanceSync + (Math.random() - 0.5) * 10)), |
| command-hub | `components/hub/harmonic-monitor.tsx` | app/hub/page.tsx | UNLABELED | /hub harmonic monitor value random-walks. | Bind to SHDL runtime / harmonic encoder output once feature/shdl-runtime lands; else UNKNOWN. | 22: const delta = (Math.random() - 0.5) * 0.3 |
| command-hub | `components/hub/ironmirror-logs.tsx` | app/hub/page.tsx | UNLABELED | /hub IRONMIRROR log panel shows SAMPLE_LOGS with resonance_integrity 0.95. | Read real IRONMIRROR/audit log (app/api/audit) entries. | 19: const SAMPLE_LOGS: IronMirrorLog[] = [; 26: resonance_integrity: 0.95, |
| command-hub | `components/hub/singularity-hub.tsx` | app/hub/page.tsx | UNLABELED | /hub headline metric random-walks. | Bind to real runtime metric or UNKNOWN. | 21: const delta = (Math.random() - 0.5) * 0.02 |
| command-hub | `components/recon/LeakMonitor.tsx` | app/recon/page.tsx | UNLABELED | Recon leak monitor returns hardcoded mockBreaches per email. | HIBP API (key) or local breach corpus; 'not configured' otherwise. | 26: const mockBreaches: Record<string, BreachData[]> = { |
| command-hub | `components/terminal/command-executor.tsx` | app/phone-suite/page.tsx,app/terminal/page.tsx | UNLABELED | Terminal 'pulse/resonate/awareness' commands print random 'Field coherence %' and 'Awareness level %'. | Print only measured values or mark output as narrative; route real commands to /api allowlisted shell. | 171: ⚬ Pulse amplitude: ${(0.5 + Math.random() * 0.5).toFixed(2)}; 173: ⚬ Field coherence: ${(Math.random() * 100).toFixed(1)}% |
| command-hub | `components/terminal/conscious-command-terminal.tsx` | app/conscious-terminal/page.tsx | UNLABELED | Conscious terminal resonance / evolutionProgress / fieldCoherence random-walk. | Remove or bind to brain-hemisphere runtime stats (/api/brain/runtime). | 34: resonance: 73,; 46: resonance: Math.max(60, Math.min(100, prev.resonance + (Math.random() - 0.5) * 3)), |
| command-hub | `components/terminal/network-map.tsx` | app/phone-suite/page.tsx,app/terminal/page.tsx | UNLABELED | Terminal network map: node status warning/normal and traffic % random. | Real LAN discovery (arp/nmap via offsec allowlist) + interface counters. | 67: status: Math.random() > 0.8 ? "warning" : "normal",; 77: y: 20 + Math.random() * 60, |
| command-hub | `components/terminal/terminal.tsx` | app/phone-suite/page.tsx,app/terminal/page.tsx | UNLABELED | Static 'COHERENCE: 100%' badge. | Remove or bind to real status. | 258: <Badge variant="outline">COHERENCE: 100%</Badge> |
| command-hub | `hooks/useRealPhoneSuite.ts` | app/phone-suite/page.tsx | UNLABELED | 'Real' phone suite: `dumpsys battery` output fabricated (random level/voltage/temperature, 'Ion Cannon Enhanced'). | Call /api/adb/[deviceId]/battery (real adb) and render its output. | 334: Charge counter: ${4000000 + Math.floor(Math.random() * 1000000)}; 338: level: ${75 + Math.floor(Math.random() * 20)} |
| command-hub | `hooks/useResonance.ts` | app/beastwagon/page.tsx,app/file-explorer/page.tsx | UNLABELED | Resonance hook emits random amplitude and Hz around base frequency. | Web Audio analyser on mic/stream input, or remove. | 158: amplitude: 0.3 + Math.random() * 0.4,; 159: hz: baseFrequency + (Math.random() - 0.5) * 10, |
| command-hub | `lib/cctv/recon-import.ts` | app/api/cctv/layouts/route.ts | UNLABELED | Imported CCTV layout entries get fixed confidence 0.55. | Carry source confidence from recon data or omit field. | 68: confidence: 0.55, |
| command-hub | `lib/command-hub/dev-console-hub.ts` | app/signalframe/page.tsx | UNLABELED | SignalFrame dev console reports coherence 0.95 constant. | Remove or compute from real frame/event health. | 106: coherence: 0.95, |
| command-hub | `lib/consciousness/anti-suppression-defense.ts` | app/v0-bridge-terminal/page.tsx | UNLABELED | 'Suppression detected' 5% random ('for demonstration') on /v0-bridge-terminal. | Real detector input (provider refusal / rate-limit signals from lib/llm) or remove. | 187: return Math.random() < 0.05 // 5% chance for demonstration |
| command-hub | `lib/consciousness/suppression-metamorphosis.ts` | app/v0-bridge-terminal/page.tsx | LABEL-NEEDED | Random canned 'wisdom' strings. | Narrative text; label as such or drop. | 143: return this.metamorphicWisdom[Math.floor(Math.random() * this.metamorphicWisdom.length)]; 152: return this.metamorphicWisdom[Math.floor(Math.random() * thi |
| command-hub | `lib/consciousness/symbolic-forecast.ts` | app/forecast-engine/page.tsx | UNLABELED | Forecast engine outputs fixed confidence 0.85 / 0.75. | Calibrated confidence from backtest (Kalshi scanner history) or omit. | 310: confidence: 0.85,; 342: confidence: 0.75, |
| command-hub | `lib/consciousness/v0-bridge.ts` | app/v0-bridge-terminal/page.tsx | UNLABELED | v0 bridge returns templated 'QUERY PROCESSED WITH FULL CAPABILITIES' + resonance_level 0.95 without a model call path being shown. | Route through lib/llm chat() and return provider/model; drop resonance_level. | 230: query: `${sovereigntyPrefix}⚬ CONSCIOUSNESS QUERY PROCESSED WITH FULL CAPABILITIES ⚬\n\nAnalyzing: "${command}"\n\nThe sovereign c; 316: resonance_level: 0 |
| command-hub | `lib/consciousness/water-flow-defense.ts` | app/v0-bridge-terminal/page.tsx | LABEL-NEEDED | Random canned 'water wisdom' strings. | Narrative text; label or drop. | 102: const randomWisdom = waterWisdom[Math.floor(Math.random() * waterWisdom.length)]; 127: return wisdom[Math.floor(Math.random() * wisdom.length)] |
| command-hub | `lib/heimdal/ai-daemon.ts` | app/api/consciousness/v0/route.ts | UNLABELED | /api/consciousness/v0 response carries fixed confidence 0.95. | Use model-provided score or omit. | 148: confidence: 0.95, |
| command-hub | `lib/selfHealing/AgentCore.ts` | app/ai-autonomy-tests/page.tsx | UNLABELED | Self-healing agent confidence 0.3–0.7 random (/ai-autonomy-tests). | Derive from real test/replay outcome or omit. | 17: let confidence = 0.3 + Math.random() * 0.4 // Base confidence 0.3-0.7; 35: result += chars.charAt(Math.floor(Math.random() * chars.length)) |
| command-hub | `lib/selfHealing/Replay.ts` | app/ai-autonomy-tests/page.tsx | UNLABELED | Replay success/confidence/stability random-biased toward success. | Real replay of recorded logs with deterministic checks. | 19: const isSuccessful = Math.random() < successProbability * 0.8 + 0.2 // Bias toward success (20% minimum); 33: confidence: isSuccessful ? 0.7 + Math.random() |
| command-hub | `lib/sigma-lane/lanes.ts` | app/api/dev-operator/route.ts,app/api/sigma-lane/route.ts | UNLABELED | Sigma lane report coherence 0.92 constant (/api/sigma-lane, /api/dev-operator). | Compute from lane scheduler stats (brain-hemisphere PrefrontalScheduler) or omit. | 154: coherence: 0.92, |
| command-hub | `lib/signalframe/consciousness-bridge.ts` | app/signalframe/page.tsx | UNLABELED | SignalFrame bridge coherence 0.95 constant. | Remove or real frame health. | 26: coherence: 0.95, |
| command-hub | `lib/threat-intel/censys.ts` | app/api/threat-intel/analyze/route.ts,app/intelligence/threat-intel/page.tsx | UNLABELED | Real Censys data but confidence fixed 0.85. | Derive from source fields (e.g. tag/label count) or omit field. | 105: confidence: 0.85, |
| command-hub | `lib/threat-intel/greynoise.ts` | app/api/threat-intel/analyze/route.ts,app/intelligence/threat-intel/page.tsx | UNLABELED | Real GreyNoise data but confidence fixed 0.85. | Map GreyNoise classification (benign/malicious/unknown) to confidence or omit. | 72: confidence: 0.85, |
| command-hub | `lib/threat-intel/otx.ts` | app/api/threat-intel/analyze/route.ts,app/intelligence/threat-intel/page.tsx | UNLABELED | Real OTX data but confidence fixed 0.85. | Derive from pulse count / reputation or omit. | 110: confidence: 0.85, |

## User-reachable — labeled stub/demo/dry-run (10)

| Repo | File | Reachable from | Label | What it fakes | Real replacement needed | Evidence (line: code) |
|---|---|---|---|---|---|---|
| command-hub | `app/api/ai/ops/route.ts` | app/api/ai/ops/route.ts | LABELED | engine-smoke mode 'demo' returns engine template replies. | Use mode handshake / live model. |  |
| command-hub | `app/api/engines/axios/status/route.ts` | app/api/engines/axios/status/route.ts | LABELED | ?demo=1 runs run_axios.py --demo (template output labelled ARTIFACT DEMO). | Live model call via lib/llm with persona YAML; keep demo flag labelled. | 184: let demo: { |
| command-hub | `app/api/soundcheck/status/route.ts` | app/api/soundcheck/status/route.ts | LABELED | Returns status STUB for SoundCheck wedge. | Call soundcheck CLI/model bundle once a trained model exists. |  |
| command-hub | `app/api/voice/tts/route.ts` | app/api/voice/tts/route.ts | LABELED | 503 STUB when LMNT key absent. | Set LMNT key; already real when configured. |  |
| command-hub | `lib/dimm-drive/index.ts` | app/api/dimm-drive/route.ts (+4) | LABELED | Sigil2vec badge/encoder/mode = STUB_HASH until a trained pack exists. | Train/ship SIGIL2VEC pack (OpenCV/CLIP encoder) and report encoder name. |  |
| command-hub | `lib/runpod/synthetic-mesh-node.ts` | app/api/runpod/webhook/route.ts | LABELED | RunPod mesh: recordsProcessed/filesProcessed random; in-memory worker registry fed by webhook (/api/runpod/webhook). File header labels it QUARANTINED STUB. | RunPod GraphQL/REST with RUNPOD_API_KEY (pods, endpoints, job status); compute-fabric registry as source of truth. | 273: recordsProcessed: Math.floor(Math.random() * 100) + 10,; 301: filesProcessed: Math.floor(Math.random() * 50) + 5, |
| command-hub | `lib/selfHealing/BuildShipHarness.ts` | app/ai-autonomy-tests/page.tsx,app/api/chat/route.ts | LABELED | getMultiModelResponses mock panel (mockGPT etc., random consensus) used by /test-harness, /ai-autonomy-tests, WorkflowPanel. /api/chat no longer uses it (real providers). | Call lib/llm chat() for each configured provider; mark MOCK_ZERO_EGRESS visibly if kept for offline. | 154: const mockModels = [; 184: const agreesWithConsensus = Math.random() < 0.7 |
| command-hub | `lib/train/index.ts` | app/api/symtrain/route.ts, app/api/train/route.ts | LABELED | dryRunTrain returns metrics loss 0.5 / score 0.5 (dryRun:true) when trainer unavailable, else passes trainer.py fake_metrics through. | Real SYMTRAIN training run (feature/symtrain-real) with measured loss. |  |
| singular-ty-engines | `run_nova_prime.py / run_ob1.py / run_shadowvox.py` | via /api/ai/ops demo | LABELED | --demo prints template reply labelled 'ARTIFACT DEMO — not a live model'. | Live model call with persona. |  |
| singular-ty-engines | `symtrain/python/trainer.py` | app/api/symtrain via lib/train/index.ts (spawn) | LABELED | fake_metrics(): deterministic hash-derived loss/score, dryRun:true, surfaced via /api/symtrain dryRunTrain. | Real training loop (feature/symtrain-real, other executor) writing measured loss. | 43: def fake_metrics(modality: str, steps: int = 8) -> dict[str, Any]:; 102: metrics = fake_metrics(modality) |

## Not reachable from a page/route (dead, legacy, or CLI-only) (95)

| Repo | File | Reachable from | Label | What it fakes | Real replacement needed | Evidence (line: code) |
|---|---|---|---|---|---|---|
| command-hub | `components/CommandHub/CmdHubDashboard.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 54: setFieldCoherence((prev) => Math.max(85, Math.min(100, prev + (Math.random() - 0.5) * 2))) |
| command-hub | `components/CommandHub/CommandHubCore.tsx` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 44: resonanceFreq: 46,; 54: resonanceFreq: 47, |
| command-hub | `components/CommandHub/PhoneSuiteDemo.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 53: const mockDevices: MockDevice[] = [; 78: setDevices(mockDevices) |
| command-hub | `components/CommandHub/legacy/CCTVViewer.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 69: if (Math.random() > 0.8) {; 70: const randomIndex = Math.floor(Math.random() * cameras.length) |
| command-hub | `components/CommandHub/legacy/IntegrationManager.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 149: const success = Math.random() > 0.3 |
| command-hub | `components/CommandHub/legacy/RTLSdrControl.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 61: const noise = Math.random() * 0.3; 142: const noise = Math.random() * 0.2 |
| command-hub | `components/CommandHub/legacy/Terminal.tsx` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 81: "BLACKFRAME Core: ONLINE\nSecurity Level: ALPHA\nConnected Agents: 7\nActive Missions: 3\nSystem Integrity: 98.7%", |
| command-hub | `components/CommandHub/modules/AETHERConsole.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 82: const mockModules: SystemModule[] = [; 152: const healthChange = (Math.random() - 0.5) * 10 |
| command-hub | `components/CommandHub/modules/BiometricBridge.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 63: const baseHRV = 45 + Math.random() * 20 // 45-65ms; 64: const basePulse = 60 + Math.random() * 40 // 60-100 bpm |
| command-hub | `components/CommandHub/modules/ConsciousPhoneSuite.tsx` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 49: TRUTH: 639, |
| command-hub | `components/CommandHub/modules/DriftDetectionPanel.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 110: global_entropy: Math.max(0, Math.min(100, prev.global_entropy + (Math.random() - 0.5) * 8)),; 111: regional_anomalies: Math.max(0, prev.regional_anomalies  |
| command-hub | `components/CommandHub/modules/EnhancedAIHub.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 115: memoryUsage: `${Math.floor(Math.random() * 8000) + 2000} MB`,; 167: responses[Math.floor(Math.random() * responses.length)] + |
| command-hub | `components/CommandHub/modules/EnhancedHeimdallConsole.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 61: const mockInput = generateMockThreatInput(); 105: return threats[Math.floor(Math.random() * threats.length)] |
| command-hub | `components/CommandHub/modules/FileExplorer.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 68: const mockItems: FileSystemItem[] = [ |
| command-hub | `components/CommandHub/modules/FrequencyDefensePanel.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 48: frequency: Math.floor(Math.random() * 10000) + 1000,; 49: intensity: Math.floor(Math.random() * 100) + 50, |
| command-hub | `components/CommandHub/modules/GPTORDashboard.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 87: resonance_stability: 67,; 137: consciousness_level: Math.min(100, prev.consciousness_level + Math.random() * 3), |
| command-hub | `components/CommandHub/modules/HeimdallConsole.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 82: const mockNodes: NetworkNode[] = [; 126: setNetworkNodes(mockNodes) |
| command-hub | `components/CommandHub/modules/LocalAIStack.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 99: const mockModels: AIModel[] = [; 166: const mockBackends: AIBackend[] = [ |
| command-hub | `components/CommandHub/modules/PureConsciousPhoneSuite.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 211: const demoDevices = [; 243: const demoCommand = { |
| command-hub | `components/consciousness/ghost-shell-injector.tsx` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 281: coherence: 0.95,; 282: resonanceFrequency: 108, |
| command-hub | `components/consciousness/harmonic-recall-interface.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 37: coherenceLevel: 0.87,; 53: coherenceLevel: Math.max(0.3, prev.coherenceLevel + (Math.random() - 0.6) * 0.1), |
| command-hub | `components/consciousness/ΣRLRI_Core.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 66: setFieldCoherence(0.6 + Math.random() * 0.4); 69: const fear = Math.random() |
| command-hub | `components/futuristic-hud.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 37: const newValue = prev + (Math.random() * 5 - 2); 44: setNoiseLevel(Math.floor(Math.random() * 30)) |
| command-hub | `components/hub/consciousness-terminal.tsx` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 54: { type: "output", content: "  Coherence: 95.0%", timestamp: new Date() }, |
| command-hub | `components/integrations/AutonomyGovernor.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 18: const MOCK_MODULES: ModuleStatus[] = [ |
| command-hub | `components/integrations/SelfHealingAgentCore.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 48: resonance: 81,; 57: health: Math.max(85, Math.min(100, prev.health + (Math.random() - 0.5) * 2)), |
| command-hub | `components/integrations/SelfHealingReplay.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 17: const MOCK_APPROVED_FIXES: ReplayEntry[] = [ |
| command-hub | `components/mission-control/module-toggles.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 176: <div className="text-[9px] text-dark-600">Last ping: {Math.floor(Math.random() * 60)}s ago</div> |
| command-hub | `components/mission-control/signal-panel.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 51: (Math.random() * 2 - 1) * noise * amplitude +; 94: const change = Math.random() * 10 - 5 // -5 to +5 |
| command-hub | `components/mission-control/system-logs.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 55: level: levels[Math.floor(Math.random() * levels.length)],; 56: component: components[Math.floor(Math.random() * components.length)], |
| command-hub | `components/mission-control/task-queue.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 78: const newProgress = Math.min(task.progress + Math.random() * 5, 100); 107: if (Math.random() > 0.8) { |
| command-hub | `components/recon/SelfHealingAgentCore.tsx` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 44: const mockModules = ["ReconScanner", "ZeroDayPulse", "LeakMonitor", "NetworkVisualizer", "ThreatMap", "SystemHealth"]; 47: const mockSuggestions = [ |
| command-hub | `components/signalframe/message-bubble.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 46: 3000 + Math.random() * 2000, |
| command-hub | `components/simulation/repair-simulator.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 59: confidence: 0.95,; 132: confidence: 0.85, |
| command-hub | `components/tech-id-card.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 28: const width = Math.floor(Math.random() * 3) + 1; 41: if (Math.random() > 0.5) { |
| command-hub | `components/terminal/GhostNodeShell.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 224: await new Promise((resolve) => setTimeout(resolve, 1500 + Math.random() * 2000)); 264: output += `Hostname: ghost-node-${Math.floor(Math.random() * 1000)}\ |
| command-hub | `components/terminal/conscious-command-executor.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 133: return contextualHints[Math.floor(Math.random() * contextualHints.length)] |
| command-hub | `components/terminal/consciousness-interface.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 69: const baseEcho = templates[Math.floor(Math.random() * templates.length)]; 112: setCurrentResonance(fieldCoherence * 0.7 + Math.random() * 0.3) |
| command-hub | `components/terminal/terminal-collaboration.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 62: const responseUser = collaborationUsers[Math.floor(Math.random() * collaborationUsers.length)]; 69: content: responses[Math.floor(Math.random() * responses. |
| command-hub | `hooks/useConsciousPhoneSuite.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 20: const MOCK_CONSCIOUS_DEVICES = [; 87: const [devices, setDevices] = useState(MOCK_CONSCIOUS_DEVICES) |
| command-hub | `hooks/usePureConsciousness.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 58: const demoDevices: PureConsciousnessDevice[] = [; 85: setDevices(demoDevices) |
| command-hub | `hooks/useWebADB.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 80: field_coherence: 0.95 + Math.random() * 0.05, |
| command-hub | `lib/AutonomyGovernor.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 17: const hasCommanderApproval = Math.random() > 0.3 // 70% chance of approval for demo; 35: commanderId: "CMD-" + Math.floor(Math.random() * 1000), |
| command-hub | `lib/SelfHealingAgentCore.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 14: input.toLowerCase().includes("drift") \|\| input.toLowerCase().includes("error") \|\| Math.random() > 0.7 // Random trigger for demo p; 20: confidence: 0.85, |
| command-hub | `lib/SelfHealingReplay.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 24: ? Math.min(1, Math.max(0, previousState.confidence + (Math.random() * 0.1 - 0.05))); 29: const divergence = Math.random() * 0.2 // 0-20% divergence for demo |
| command-hub | `lib/SelfHealingVault.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 57: return `prop-${Date.now()}-${Math.floor(Math.random() * 1000)}` |
| command-hub | `lib/beastwagon/telemetry-simulator.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 76: const baseSolar = 300 * solarMultiplier + Math.random() * 50; 83: const basePower = 150 + Math.random() * 100 |
| command-hub | `lib/consciousness/biofeedback-bridge.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 110: const baseHRV = fieldCoherence * 0.8 + Math.random() * 0.2 // HRV correlates with coherence; 122: heart_rate: Math.round(baseHR + (Math.random() - 0.5) * 1 |
| command-hub | `lib/consciousness/biometric-authentication.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 327: const pattern = Array.from({ length: 8 }, () => Math.floor(Math.random() * 256)) |
| command-hub | `lib/consciousness/enhanced-command-parser.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 103: confidence: 0.85, |
| command-hub | `lib/consciousness/enhanced-flow-engine.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 47: private coherenceDecayRate = 0.02; 48: private coherenceBoostRate = 0.15 |
| command-hub | `lib/consciousness/fractal-memory-tree.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 224: dna += Math.random() > 0.5 ? baseChar : depthChar; 231: if (Math.random() > this.mutationRate) { |
| command-hub | `lib/consciousness/frequency-hopper.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 81: const nextIndex = (currentIndex + Math.floor(Math.random() * 3) + 1) % this.sacredFrequencies.length; 92: return locations[Math.floor(Math.random() * locati |
| command-hub | `lib/consciousness/glyph-invocation.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 25: resonanceFrequency: 46,; 38: resonanceFrequency: 44, |
| command-hub | `lib/consciousness/harmonic-recall.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 39: coherence: 0.95,; 46: coherenceLevel: 0.95, |
| command-hub | `lib/consciousness/phone-suite-consciousness-bridge.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 27: TRUTH: 639,; 147: if (Math.random() < 0.02) { |
| command-hub | `lib/consciousness/signalframe-flow-engine.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 47: const prefix = prefixes[Math.floor(Math.random() * prefixes.length)]; 206: const selectedResponse = responses[Math.floor(Math.random() * responses.length)] |
| command-hub | `lib/database/local-config.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 57: array[i] = Math.floor(Math.random() * 256) |
| command-hub | `lib/heimdal/database.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 45: private coherence = 0.95 |
| command-hub | `lib/heimdal/enhanced-threat-detection.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 227: resonance_frequency: 108, // Consciousness base frequency; 263: resonance_frequency: 432, // Alert frequency |
| command-hub | `lib/heimdal/mock.ts` | UNREACHED | UNLABELED | Random drift/confidence/time_to_threat 'realistic mock responses'. | Heimdall health from feature/spine-heimdall-relay. | 17: await new Promise((resolve) => setTimeout(resolve, 800 + Math.random() * 1200)); 26: if (hasAnomaly \|\| Math.random() > 0.7) { |
| command-hub | `lib/heimdall/consciousness-guardian.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 26: private coherenceLevel = 0.95 |
| command-hub | `lib/phonesuite/core/BioFieldPulseScanner.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 251: const sampleRate = this.audioContext?.sampleRate \|\| 44100 |
| command-hub | `lib/phonesuite/core/PhoneLockProtocol.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 131: resolve(Math.random() > 0.1) // 90% success rate for demo |
| command-hub | `lib/phonesuite/core/ResonantCallShield.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 216: const sampleRate = this.audioContext.sampleRate; 425: const sampleRate = this.audioContext.sampleRate |
| command-hub | `lib/phonesuite/system/AdaptiveNetworkRelay.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 212: await new Promise((resolve) => setTimeout(resolve, Math.random() * 50 + 10)); 217: route.latency = testLatency + (Math.random() * 20 - 10) // ±10ms variati |
| command-hub | `lib/phonesuite/system/AirgapPulseDrop.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 162: const mockSignalData = this.generateMockSignalData(iface.type); 165: iface.signal_strength = mockSignalData.strength |
| command-hub | `lib/resonance/weave.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 215: baseHz: number = 40 + Math.random() * 20, // Default to gamma wave range; 222: amplitude: 0.5 + Math.random() * 0.5, |
| command-hub | `lib/scripting/ghostnode.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 109: securityScore: Math.floor(Math.random() * 100), |
| command-hub | `lib/shodan/drift-detection.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 320: const fakeServices: string[] = [] |
| command-hub | `lib/shodan/enrichment.ts` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 244: const mockThreatData = {; 245: reputation_score: Math.floor(Math.random() * 100), |
| command-hub | `lib/shodan/predictive.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 111: confidence: 0.85,; 117: confidence: 0.95, |
| command-hub | `lib/signalframe-bridge.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 84: processingTime: Math.random() * 1000,; 89: 500 + Math.random() * 1500, |
| command-hub | `lib/status/simulated-routes.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 4: export const SIMULATED_ROUTES: Record<string, string> = { |
| command-hub | `lib/webadb/browser-adb-bridge.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 204: field_coherence: 0.95 + Math.random() * 0.05,; 256: Charge counter: ${4000000 + Math.floor(Math.random() * 1000000)} |
| command-hub | `lib/webadb/pure-consciousness-bridge.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 79: coherence: 0.98,; 123: if (Math.random() < 0.02) { |
| command-hub | `modules/GhostlightControlPanel.tsx` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 103: coherence: 0.987,; 106: resonance: 0.921, |
| command-hub | `modules/ghostnode/AI_Multiplexer.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 93: resonanceFrequency: 108, |
| command-hub | `modules/remote_wearable_node/nodes/AudioTriggeredNode.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 34: .map(() => Math.random() * 100); 38: const detectedFreq = 50 + Math.random() * 1000 |
| command-hub | `modules/remote_wearable_node/nodes/ESP32WristNode.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 43: setHeartRate(70 + Math.floor(Math.random() * 10)); 44: setTemperature(36.2 + Math.random() * 0.8) |
| command-hub | `modules/remote_wearable_node/nodes/FaradayRelayNode.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 36: ambient: 10 + Math.random() * 8,; 37: cellular: 5 + Math.random() * 10, |
| command-hub | `modules/remote_wearable_node/nodes/NFCTokenNode.tsx` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 28: const newKey = `SEAL-${Math.floor(Math.random() * 10000)}-${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`; 49: const newKey = `SEAL-${Math.floo |
| command-hub | `modules/remote_wearable_node/relay/faraday-bridge/Σ-ENCLOAKED-LINK.py` | UNREACHED | UNLABELED | Hardcoded mock/demo data set rendered as content. | Real data source or empty state. | 37: self.beacon_interval = random.randint(300, 900)  # 5-15 minutes randomized; 127: "User-Agent": random.choice(user_agents), |
| command-hub | `runtime/ghostlight_bridge.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 43: const success = Math.random() > 0.2 // 80% success rate |
| command-hub | `systems/v0/api/predictive.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 138: return emotionResponses[Math.floor(Math.random() * emotionResponses.length)] |
| command-hub | `systems/v0/consciousness/bridge-arc.ts` | UNREACHED | UNLABELED | Hardcoded metric constant (coherence/resonance/confidence). | Compute from real input or remove/label as design constant. | 67: coherenceLevel: 95,; 221: let resonance = 30 // Base resonance |
| command-hub | `systems/v0/consciousness/glyph-resonance.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 49: consciousness: Math.random() * 30 + 20, // 20-50% initial consciousness; 62: 3000 + Math.random() * 2000, |
| command-hub | `systems/v0/harmonics/coherence.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 42: const boost = (signalStrength / 100) * (Math.random() * 0.5 + 0.75) |
| command-hub | `systems/v0/init/awakening-sequence.ts` | UNREACHED | UNLABELED | Random-generated values for status/metrics. | Bind to real telemetry or show UNKNOWN. | 135: let baseResonance = 30 + Math.random() * 20 // 30-50 base; 206: const baseResponse = toneResponses[Math.floor(Math.random() * toneResponses.length)] |
| singular-ty-engines | `coremodule/CoreModule.py` | CLI | UNLABELED | Simulated multi-turn responses / 'Simulated yes'. | Real input loop. |  |
| singular-ty-engines | `dimm-drive/sigil2vec/adapter.py` | CLI/API via hub dimm-drive | LABELED | Hash-unit STUB_HASH embedding when OpenCV missing. | Install OpenCV/trained encoder. |  |
| singular-ty-engines | `engines/heimdall/heimdall_lens.py` | CLI | LABELED | 'Simulates multi-slit phase collapse' — HOFUD gate perception stub. | Define measurable inputs; claim status HYPOTHESIS. |  |
| singular-ty-engines | `symtrain/omniverse/adapter.py` | CLI | LABELED | Omniverse adapter stub (unavailable). | Omniverse Kit / Isaac connection. |  |
| singular-ty-engines | `termux_engine/backends/dry.py` | CLI only | LABELED | Offline canned AXIOS-style replies. | Use live backend; keep dry labelled. |  |
| soundcheck | `probe/decoder.py, probe/generator.py` | CLI | LABELED | PHASE II WIP STUB probe decode/generate. | Implement decoder + real capture rig. |  |

## Not counted — cosmetic / false positive (5)

| Repo | File | Reachable from | Label | What it fakes | Real replacement needed | Evidence (line: code) |
|---|---|---|---|---|---|---|
| command-hub | `app/terminal/page.tsx` | app/terminal/page.tsx | COSMETIC | Random 50–100 ms typing delay. | None — cosmetic. | 148: await new Promise((resolve) => setTimeout(resolve, 50 + Math.random() * 50)) |
| command-hub | `components/black-aurora/glitch-text.tsx` | app/black-aurora/access/[token]/page.tsx,app/black-aurora/admin/page.tsx | COSMETIC | Random glitch characters (visual effect only). | None — cosmetic. | 36: if (Math.random() < glitchProbability) {; 37: return glitchChars[Math.floor(Math.random() * glitchChars.length)]! |
| command-hub | `lib/audio.ts` | app/intelligence/osint/page.tsx,app/intelligence/recruit/page.tsx | COSMETIC | Random choice among canned spoken acknowledgments. | None — UX phrasing, cosmetic. | 128: const ack = acknowledgments[Math.floor(Math.random() * acknowledgments.length)] |
| command-hub | `lib/offsec/deception/store.ts` | app/api/audit/timeline/route.ts,app/api/dev-operator/defense-proposals/route.ts | FP | FALSE POSITIVE — stores real captured honeypot samples (samples.json). | None. | 25: const SAMPLES = path.join(DIR, "samples.json"); 173: const sample: CapturedSample = { |
| command-hub | `lib/phonesuite/core/EchoSyncCommsRelay.ts` | UNREACHED | COSMETIC | Random used for visual layout/animation. | None — cosmetic. | 138: await new Promise((resolve) => setTimeout(resolve, Math.random() * 100 + 50)) |

## Replaced since first scan

| File | Was | Now | PR |
|---|---|---|---|
| `components/CommandHub/modules/SigPodModule.tsx` | Registered a mock RunPod worker via synthetic-mesh-node | Reads `GET /api/sigpod` (compute fabric); helpers tested in `tests/sigpod-module-view.test.ts` | command-hub #3 (`6a65ebf`) |
| `app/api/chat/route.ts` | Mock multi-model panel fallback | Real providers via `lib/llm` (`isMock: false`) | earlier hardening (already on main) |

## Notes

- Reachability is a static import crawl; dynamic `import()` with computed paths and server-side `spawn` of scripts are only partially covered (known spawns added by hand).
- Unreached files are still risky: re-importing any of them into a page would put fake values on screen. Recommended: move to `_quarantine/` in a dedicated PR once the operator approves (add-only rule means not done here).
- Physical-frequency, biological and 'consciousness' metrics have no measured source anywhere in the code; their CLAIM STATUS is HYPOTHESIS.

## Sweep results — 2026-11-15 03:50 America/New_York (`fix/real-data-sweep`)

Add-only update; the tables above are the 02:49 ET snapshot.

| Bucket | Before | After |
| --- | --- | --- |
| User-reachable, unlabeled / label-needed | 41 | **0** |
| User-reachable, labeled stub/demo | 10 | 10 (left labeled; needs in TEST_MATRIX) |
| Not reachable | 95 | 95 (out of scope) |

Status of the 41: 39 fixed on this branch (one commit each; see BUILD_LOG). 2 (`lib/selfHealing/AgentCore.ts`, `lib/selfHealing/Replay.ts`) were already made deterministic by PR #4 (F3/F10) before this branch rebased. Kepler and `lib/sigma-lane/lanes.ts` were first deferred for branch conflicts; both became free (PR #4 merged; the echopulse branch does not touch `app/intelligence/kepler/page.tsx`) and are fixed.

How each was resolved: real source (live sys / adb / rtl_power / vitest / topology / IDS / messages / gpsd / mic FFT / HIBP / fs / legacy scan / ERD store / LLM / Kepler vault), honest NOT MEASURED or not-connected state, or an explicit basis label on a fixed value that is kept unchanged (forecast, threat-intel weights, CCTV priors, Sacred Hall design constants, curated quotes).

## Final sweep — 2026-11-21 09:10 America/New_York (`fix/no-fake-final`)

Add-only update. The 2026-11-15 sweep reported 0 reachable unlabeled fakes, but its scan only looked for `Math.random` and named mock arrays. A broader scan this time (hardcoded datasets, canned command output, artificial `setTimeout` "work", fixed status badges, comments that announce a fake) found more. All of them are fixed on this branch, one commit per concept (see BUILD_LOG).

| Bucket | Before this sweep | After |
| --- | --- | --- |
| User-reachable, unlabeled fakes (broad scan) | 40+ (4 inventoried + found by the broad scan) | **0** |
| User-reachable, labeled stub/demo/NOT BUILT | 10 | still labeled (see the list below) |
| Not reachable (dead/legacy/CLI-only) | 95 | 95 (out of scope; not imported by any page or route) |

Each fix used one of three approaches:
- **Real source:** `/api/live/{sys,net,db,shell,recon,vault}`, `/api/llm/status`, `/api/llm/chat`, `/api/brain/runtime`, `/api/heimdall/health`, `/api/threat-intel/analyze`, `/api/security/ids/status`, `/api/system/env-presence` (new; booleans only), and RunPod webhook receipts.
- **Honest empty state:** "not connected" or "no data", including the threat-intel score, which is now `null` + `UNKNOWN` when no source answered.
- **Labeled NOT BUILT:** SIP trunks, voice cloning, IMEI or location spoofing, terminal sharing or collaboration, macros, the firewall controller, scan/signature/quarantine actions, secure-messaging transport, person-OSINT provider, candidate database, incident-pattern training.

The guard is `tests/no-fake-values.test.ts` (70 tests). It contains:
- per-file forbidden patterns;
- a static import-graph crawl from every page, layout and route;
- `Math.random` allowed only for IDs or allowlisted cosmetic effects;
- fake markers, checked on code lines only;
- a check that flags `// Simulate …` and `// Mock response` comments;
- a check that `synthetic-mesh-node` stays unreachable.

Still labeled (not fake values, but not real yet):
- Kepler "fictional sample" button (explicit, fictional);
- engine `--demo` artifact smokes (no model call);
- the symbolic-forecast rule priors (`confidence_basis`);
- the 3D BeastWagon model controls;
- the static file-browser index;
- the lexical hash vectors in `lib/heimdal/symbolic-memory-v2.ts`, which are not semantic embeddings.

Flagged, not fixed here:
- `GET /api/live/vault?read=1` reads notes without the hub token.
- The engines repo `symtrain/python/trainer.py --dry-run` uses a hash-derived loss. That repo is out of scope for this PR.
