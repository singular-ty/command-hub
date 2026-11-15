# Compute fabric / SigPod

**Designed by:** Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC

Local-first hybrid AI fabric. This Command Hub host keeps identity, memory, orchestration, policy, and the operator surface local. RunPod (or any other user-supplied OpenAI-compatible / Ollama endpoint) is attachable, detachable extra GPU capacity — not the system of record. If every remote instance disappears overnight, NEX, memory, policy, and this UI stay yours.

**Routes:** `/sigpod` · `GET/POST /api/sigpod` · **Lib:** `lib/compute-fabric/*`

HOLD_VYRNA_UNSYNC · `lattice_sync: false`

Source design: recovered RunPod / local-AI fabric document (operator vault). This module implements the registry, route, provenance, and console layers. It does not replace the existing `/compute` multi-backend pool.

## Inventory of what already existed (recovered, not replaced)

| Piece | Location | Maturity | Notes |
|---|---|---|---|
| Multi-backend model router | `lib/compute/`, `/compute`, `/api/compute` | TESTED | Health-checked pool, policies, circuit breaker. Still the general inference pool. |
| DIMM Drive (local → optional remote RAM disk) | `lib/dimm-drive/`, `/dimm-drive`; engines `dimm-drive/` | BUILT / TESTED | Local tmpfs is real. Mesh peers in config stay disabled until an operator sets an endpoint. |
| brain-hemisphere model mode | `lib/brain-hemisphere/fallback.ts` | TESTED | `BRAIN_MODEL_MODE=local` (default) / `auto` / `cloud` / `off`. Local Ollama first. |
| RunPod synthetic mesh node | `lib/runpod/synthetic-mesh-node.ts` | DESIGNED (quarantined stub) | Explicitly a stub. It does not report connected/running without keys. Not used by SigPod. |
| Engines RunPod / dimm chain | `singular-ty-engines/termux_engine/backends/runpod_ollama.py`, `dimm-drive/chain.md` | DESIGNED / partial | Recovered before replacing. This hub layer does not delete them. |
| GhostRelay | mentioned in engines knowledge packs; no standalone hub runtime | DESIGNED | The new route policy is the start of a local-first gateway, not a full GhostRelay. |
| SigPod Electron + `~/SigPod/sigpod.json` | not present as a runnable app on this box | DESIGNED | `/sigpod` is the hub console for the same operator surface. |

## Mapping: recovered design → this code

| Design layer | Code | Maturity | Honesty notes |
|---|---|---|---|
| Node registry — advertise real capability | `lib/compute-fabric/nodes.ts`, `probe.ts` | TESTED | Local host is probed (CPU, RAM, `nvidia-smi` if present, live runtime HTTP probes). Heartbeat TTL (default 60s) moves a stale node to `offline`, never invented online. Retired historical rigs stay retired. |
| Operator-configured extra nodes | `COMPUTE_FABRIC_NODES`, `COMPUTE_FABRIC_NODES_FILE`, or `local-data/compute-fabric/nodes.json` via `/sigpod` “Add a node” | TESTED | A phone Termux Ollama, another workstation, or a RunPod URL can be added without a code change. Unreachable endpoints are `configured_not_reachable`, not online. |
| Retired historical devices | `RETIRED_NODES` in `nodes.ts`, shown separately on `/sigpod` | TESTED | EchoNexus_Prime_42 (RTX 4070), P16, Heimdallr_P14, Pixel 10/9, EchoComm Pi, T7, and related rigs are **no longer in service**. They are historical records from the recovery document and are not active nodes. |
| Model registry | `lib/compute-fabric/models.ts` | TESTED | Tags actually returned by a reachable runtime are `present`. The recovered adapter roster (Mistral, Mixtral, LLaVA, MiniCPM-V/o, Whisper.cpp, Stable Diffusion WebUI, Phi-2) is `not_installed` until observed. |
| Local / remote execution policy | `lib/compute-fabric/policy.ts` | TESTED | `local-only` never leaves the box. `remote-ok` still prefers a local present model. Remote is used only when allowed **and** an endpoint is configured. Never a silent escalate. |
| Route log | `lib/compute-fabric/route-log.ts` | TESTED | Every decision records the chosen target and why. No prompt bodies, no API keys. |
| RunPod adapter | `lib/compute-fabric/runpod.ts` | TESTED (client) | Real HTTP client against `RUNPOD_ENDPOINT` / `RUNPOD_ENDPOINT_URL` / `RUNPOD_BASE_URL` (OpenAI-compatible or Ollama). Status is `not_configured` when unset. **Single-account only.** |
| Artifact provenance | `lib/compute-fabric/artifacts.ts` | TESTED | Source node, model, timestamp, SHA-256 of the stored bytes. |
| Job schema | `lib/compute-fabric/jobs.ts` | TESTED | Default privacy is `local-only`. Remote requires explicit `remote-ok` and is logged. Inputs are artifact references (id + optional sha256). Provenance records source node, model, and route id. |
| SigPod panel | `app/sigpod/page.tsx`, `app/api/sigpod/route.ts` | BUILT / TESTED (API snapshot) | Measured state only. |

## What is not implemented here

| Item | Status | Reason |
|---|---|---|
| Multi-account RunPod chaining / credential pooling | DESIGNED, not implemented | Likely against RunPod Terms of Service. Use one operator-owned account and user-supplied endpoint URL(s). |
| Remote `runpod-agent` heartbeats, start/stop/deploy from the browser | DESIGNED | No agent is running on a pod from this layer. Do not invent pod lifecycle. |
| Full GhostRelay provider mesh (Groq, Anthropic, OpenRouter, …) | DESIGNED | Out of scope for this slice. Existing `lib/llm` and `/compute` still handle configured providers. |
| Assuming llama.cpp on port 8080 or vLLM on port 8000 | not done on purpose | Those ports are commonly used by unrelated services. Set `LLAMACPP_BASE_URL` / `VLLM_BASE_URL`. |
| Treating retired hardware as current | not done on purpose | The old rigs are gone. |

## Active nodes vs retired

Active:

- `hub-local` — the machine running this Command Hub process (probed live).
- Any endpoint in `COMPUTE_FABRIC_NODES` (JSON array), `COMPUTE_FABRIC_NODES_FILE`, or the fabric `nodes.json` written by “Add a node”.
- `runpod-primary` — only when `RUNPOD_ENDPOINT` / `RUNPOD_ENDPOINT_URL` / `RUNPOD_BASE_URL` is set, then probed.

Retired (historical only):

- EchoNexus_Prime_42 (ASUS Z790 + NVIDIA RTX 4070, EndeavourOS)
- ThinkPad P16 Gen 2
- ThinkPad P14s Gen 5 AMD (HEIMDALLR)
- Pixel 10 Pro / Pro Max, Pixel 9 Pro
- EchoComm Pi
- EchoRoot / GhostRoot T7 (Samsung T7 Shield 2 TB)

## Config (empty defaults in `.env.example`)

```bash
COMPUTE_FABRIC_DATA_DIR=""       # default: ./local-data/compute-fabric (gitignored)
COMPUTE_FABRIC_NODES=""          # JSON array of {id, baseUrl, runtime, role, label}
COMPUTE_FABRIC_NODES_FILE=""     # path to the same JSON; otherwise $COMPUTE_FABRIC_DATA_DIR/nodes.json
COMPUTE_FABRIC_HEARTBEAT_TTL_MS="" # default 60000; stale heartbeats become offline
LM_STUDIO_BASE_URL=""            # default probe: http://127.0.0.1:1234
LLAMACPP_BASE_URL=""             # no implicit default port
VLLM_BASE_URL=""                 # no implicit default port
RUNPOD_ENDPOINT=""               # or RUNPOD_ENDPOINT_URL / RUNPOD_BASE_URL
RUNPOD_API_KEY=""                # never committed; status reports presence only
RUNPOD_API_STYLE=""              # openai (default) | ollama
RUNPOD_CHAT_PATH=""              # optional path override
```

Example `COMPUTE_FABRIC_NODES`:

```json
[
  {
    "id": "phone-termux",
    "label": "Phone Termux Ollama",
    "role": "field",
    "runtime": "ollama",
    "baseUrl": "http://10.0.0.20:11434"
  }
]
```

## API

```
GET  /api/sigpod                 → measured snapshot
GET  /api/sigpod?action=routes|jobs|artifacts
POST /api/sigpod {"action":"refresh"}
POST /api/sigpod {"action":"add_node","id":"phone-termux","baseUrl":"http://…","runtime":"ollama","role":"field"}
POST /api/sigpod {"action":"route"|"submit_job","privacy":"local-only"|"remote-ok","capability":"text","modelPreference":"…"}
POST /api/sigpod {"action":"record_artifact","content":"…","sourceNodeId":"hub-local","model":"…","mime":"text/plain"}
```

Mutating actions and `POST` `refresh`/`status` (which trigger live node/runtime probes) honor `requireHubAuth` when `SECURE_MODE=1` or a hub token is configured. `GET /api/sigpod` remains an unauthenticated status read. The API never returns API key values.

## Related

- `docs/COMPUTE.md` — existing multi-backend pool
- `docs/DIMM_DRIVE.md` — RAM-disk tier
- `docs/GPU_MESH.md` — planning stub for paid GPU peers (keys presence only)
- `docs/BRAIN_HEMISPHERE_RUNTIME.md` — symbolic pool + local model fallback


## Spine surfaces (Heimdall, GhostRelay, WhisperMesh, SignalFrame)

Added on `feature/spine-heimdall-relay`. Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

- **Heimdall health** — `GET /api/heimdall/health` probes hub-process, Ollama, the SignalFrame bus, the compute fabric, and Ghostlight Vault. Heartbeats expire; a stale service is `offline`, not invented online. Restart is recorded only after a Commander-approved action (`commanderApproved: true`) and is **not executed** as a process signal (`approved_not_executed`). No auto-kill.
- **GhostRelay** — `GET|POST /api/ghostrelay`. Local Ollama is probed. Remote adapters (RunPod, OpenAI, xAI, Groq, Venice, OpenAI-compatible) stay `not_configured` until their env is set. Routes use the existing local-first policy.
- **WhisperMesh compute events** — `lib/signalframe/compute-events.ts` and `GET /api/signalframe/compute-events`. Normalized route/job/node/artifact events on the existing system bus. Artifacts travel by id and sha256. No prompt bodies or keys.
- **SignalFrame compute/job Frame** — template `compute-job` and live panel `/signalframe/compute`. Shows route, model, node, transport, and provenance from `/api/sigpod`.
- **Legacy SigPodModule** — now reads `/api/sigpod`. `lib/runpod/synthetic-mesh-node.ts` is kept as a quarantined stub and is not used for connection or inference status.

Mutating routes use `requireHubAuth` as-is (`requireInSecureMode: true`). That file was not edited.


## GhostRelay route classes (role map)

Aligned with the EchoNexus AI role map. Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

| Class | Behavior |
| --- | --- |
| `private` (or a `contextTags` value of `private`) | Local only. Overrides `privacy=remote-ok`. PRIVATE-tagged context never leaves local. |
| `fast` | A present small local model (≤8B, not Mixtral). Groq only if `privacy=remote-ok` and `GROQ_API_KEY` is set; otherwise `not_configured` / `policy_denied`. |
| `deep` | A present larger local model (Mixtral / 14B+). Else RunPod if `remote-ok` and a configured endpoint. A 0.5B local model is not treated as deep. |
| `vision` | A present local vision model (LLaVA / MiniCPM-V only when installed). Else RunPod if allowed and configured. |
| `gpu-heavy` | RunPod if `remote-ok` and configured. A local path is used only when a GPU was actually probed. This host has no invented GPU. |

Remote HTTP adapters (`POST /api/ghostrelay` action `complete`): Groq, Anthropic, OpenRouter, OpenAI, OpenAI-compatible. They make a real HTTP POST only when the env key is set, privacy is `remote-ok`, and the context is not PRIVATE. Missing keys return `not_configured`. No simulated completions.

When `routeClass` is omitted, the existing local-first privacy policy applies unchanged.
