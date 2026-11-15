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
| 2026-11-15 02:46 | SignalFrame compute/job Frame | View-model shows route, model, node, transport, provenance; empty snapshot does not invent a job; template is operations / not "MESH ACTIVE" | 4/4 `tests/compute-job-frame.test.ts` passed | TESTED view-model; UI is BUILT | Browser pass against `/signalframe/compute` on a running hub |
| 2026-11-15 02:46 | SigPodModule retarget | Connection label from probed nodes; node view does not invent a GPU | 2/2 `tests/sigpod-module-view.test.ts` passed | TESTED helpers; module now fetches `/api/sigpod` | Browser pass of the legacy CommandHub module |
| 2026-11-15 02:46 | Compute fabric (already on main) | Nodes, models, policy, jobs, artifacts, snapshot | 38/38 `tests/compute-fabric-*.test.ts` passed | TESTED | — |
| 2026-11-15 02:46 | Typecheck | `tsc --noEmit` | 5 pre-existing errors (`lib/caller/demo.ts`, `lib/live/osint.ts`, `tests/live-backends.test.ts` ×3); no new errors from this branch | Known pre-existing | Those three files are outside this slice |
| 2026-11-15 02:46 | CI `build-and-scan` | GitHub Actions on PR #3 | FAIL at typecheck — same 5 pre-existing errors as merged PR #2 | CI not green for pre-existing tsc | Fix the five inherited tsc errors on a dedicated branch |
