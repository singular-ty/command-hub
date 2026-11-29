# Constellations · Anti-drift · Frequency bands · Return to self

**Designed by:** Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
**Hold:** `HOLD_VYRNA_UNSYNC` · `lattice_sync: false`. The Hz numbers are priority-band **labels**.
They are not measured, not played, never authentication, and not a consciousness claim.
Personas (AXIOS, Heimdall, …) are artifacts, never the runtime's identity. The anti-drift claim gate enforces this.

## What it is

| Piece | Hub (TS, in-process) | Kotlin engine (`singular-ty-engines/brain-hemisphere`) | Status |
|---|---|---|---|
| Hemisphere coroutines | n/a (Node is single-threaded; Promise port) | Left: bounded inbox (55, SUSPEND backpressure), N workers on `Dispatchers.Default.limitedParallelism(n)`, per-task `CompletableDeferred`; Right: lane mutation confined to a 1-wide dispatcher; `post_task`/smoke now await the real result (removed `runBlocking{delay(30)}`) | RUNNABLE (Kotlin tests) |
| FrequencyPulseScheduler | `lib/constellation/frequency.ts` | `FrequencyPulseScheduler.kt` | RUNNABLE, parity-tested pick-for-pick |
| AntiDriftMonitor | `lib/constellation/antidrift.ts` | `AntiDriftMonitor.kt` | RUNNABLE |
| ConstellationMaker + return-to-self | `lib/constellation/maker.ts`, `index.ts` | `ConstellationMaker.kt` | RUNNABLE |
| API | `GET/POST /api/brain/constellation` | jar actions `constellation`, `constellation_validate`, `antidrift_*`, `frequency`, `return_to_self` (through `/api/brain` bridge) | RUNNABLE |
| UI | `/brain` → "Constellations · anti-drift · return to self" panel | — | RUNNABLE (layout simple) |

### Frequency bands (labels → weights)

| Label | Weight | Role |
|---|---|---|
| 963 | 8 | control: abort / return-to-self / operator-critical |
| 594 | 5 | primary work nodes (default) |
| 109 | 3 | support: recall / enrichment / checks |
| 108 | 2 | background: learning / housekeeping |

Dispatch uses smooth weighted round-robin (nginx SWRR). In every window of 18 picks each non-empty band gets exactly its
weight, higher labels go first, and 108 is never starved. Dispatch counts and queue wait (ms) are measured per band.
Unknown labels such as 432 fall back to 594 and carry no special meaning.

### Anti-drift rules (deterministic; every finding is audited)

- **scope checksum**: SHA-256 of the canonical scope. If the live scope changes mid-run (`POST {action:"scope"}`), the run gets **ABORT**.
- **scope gate**: a node's kind, lane, or target must be in scope, otherwise **BLOCK**. Nodes with a target need `allowedTargets`. No executor touches third-party hosts.
- **governor gate**: with `REPLAY_APPROVED_ONLY=true`, only spec checksums approved with a Commander token (`action:"approve"`, act `constellation_approve`, target = spec checksum) can deploy. Anything else is **BLOCKED**.
- **claim gate**: secrets get **REDACT**. "I am conscious", "I'm AXIOS/Heimdall/…", `lattice_sync: true`, and "963 Hz unlocks …" get **REPROMPT**.
- **constraint gate**: `mustInclude` / `mustNotInclude` give **REPROMPT**. `maxChars` gives **FLAG** and truncation.
- **baseline gate**: lexical cosine (local hashed n-gram, labelled lexical) against an accepted known-good answer below `baselineThreshold` gives **REPROMPT**.
- **runaway gate**: `maxRuntimeMs` / `maxSteps` give **ABORT**.
- **lane gate**: a sigma-lane Hz more than `laneTolerance` from its base gives **REBASELINE**.

REPROMPT retries the node with the constraint hint appended, using φ-backoff, up to `retries`. If drift persists, the node is
marked `drifted` and the constellation `FAILED`. It is reported, never hidden.

Audit is kept in a ring buffer and in `BRAIN_DATA_DIR/antidrift-audit.jsonl` (mode 600, or `ANTIDRIFT_AUDIT_FILE`).

### Return to self (end of every run, measured)

1. Abort every live worker (AbortSignal / coroutine cancel), then wait a bounded grace period.
2. `activeAfter` = workers plus raw executor calls still unsettled. `returnToSelf.ok = activeAfter == 0`.
   A model call that ignores the abort shows up as `ok:false`; it is not papered over.
3. Release left-hemisphere task objects created by the run.
4. Rebaseline drifted sigma lanes to their base Hz.
5. Optional `unloadModels:true`: Ollama `keep_alive:0` for every model the run used, which frees VRAM and RAM.
6. Optional `writeBack:true`, only if COMPLETE: results go to the learned pool tier (unverified, confidence 0.5).
7. The report is written to `BRAIN_DATA_DIR/constellations/<id>.json`. Status is COMPLETE / FAILED / ABORTED / INVALID / BLOCKED.

## Use

```bash
curl -s -X POST localhost:3100/api/brain/constellation -H "Authorization: Bearer $HUB_API_TOKEN" \
  -H 'content-type: application/json' -d '{"action":"deploy","spec":{
    "goal":"Harden SSH on my lab box","maxParallel":2,"unloadModels":false,
    "scope":{"allowedLanes":["build","defense"],"maxRuntimeMs":180000},
    "nodes":[
      {"id":"plan","kind":"left.task","prompt":"triage SSH hardening","taskClass":"TRIAGE","band":963},
      {"id":"cfg","prompt":"List 5 sshd_config hardening settings","deps":["plan"],"lane":"defense","mustInclude":["PermitRootLogin"]},
      {"id":"wrap","kind":"left.task","prompt":"merge","deps":["cfg"],"band":108}]}}'
```

Executors: `brain.ask` (symbolic pool, falling back to Ollama per `BRAIN_MODEL_MODE`), `left.task`, `recall`.

## Honest limits

- Hub `brain.ask` cannot cancel an in-flight Ollama HTTP call yet, because `lib/llm chat` takes no AbortSignal. On abort it runs
  until `BRAIN_MODEL_TIMEOUT_MS` and is reported as `activeAfter > 0`. The Kotlin engine uses `runInterruptible`, so its
  blocking calls are interrupted.
- Hub `brain.ask` calls run concurrently up to `maxParallel`. Real speed is bounded by Ollama `OLLAMA_NUM_PARALLEL` / GPU.
  The Kotlin executor serializes `ask` with a Mutex because its metrics are not thread-safe.
- The live scope map, approvals, and baselines are in memory and reset on restart. Reports and audit persist.
- RunPod / pod tiers are not constellation executors yet. dimm-drive still shows RunPod as a stub tier (PLANNED).
- There is no WRAITH/GrapheneOS bridge in this slice.
