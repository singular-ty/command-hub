# Free/cheap AI overflow ladder

Status (2026-11-29, G18): **R0 RUNNABLE** · **R1 RUNNABLE code, needs your pod + tunnel** ·
**R2 PARTIAL (gated; no live endpoint tested)** · **spend gate RUNNABLE** · **DIMM status RUNNABLE after rebuild**

The "bypasses" here are the system design, not ToS games:

| Bypass | What it means in code |
| --- | --- |
| Local-first | Every turn tries your own GPU (Windows Ollama, 5080) first. Cloud is overflow only. |
| Tunnel-only | A pod's Ollama is reached only over `ssh -L` or Tailscale. `RUNPOD_OLLAMA_URL` must be loopback / `host.docker.internal` / LAN / tailnet; public URLs are refused before any request leaves. |
| spend_gate free_only | Paid rungs (`*.runpod.ai/.io/.net`, or anything you mark `paid`) are blocked unless `local-data/spend-gate.allow` contains `i-approve-spend`. Env alone can't open it. |
| $0/community path | Inference to an already-running pod you control is the free path (same rule as termux_engine). Mark it `RUNPOD_TUNNEL_TIER=community` if you want the UI to say so. |

**Not built, on purpose:** burner accounts, multi-account free-tier rotation, key cycling. One operator, one set of endpoints.

## Rungs

| Rung | Env | Tier | Notes |
| --- | --- | --- | --- |
| R0 local-ollama | `OLLAMA_BASE_URL` (G18: `http://host.docker.internal:11434`) | free | your models |
| R1 runpod-tunnel | `RUNPOD_OLLAMA_URL` (e.g. `http://host.docker.internal:11435`) | existing-pod / `RUNPOD_TUNNEL_TIER` | private URL required |
| R2 runpod-api | `RUNPOD_ENDPOINT_URL` (+ `RUNPOD_API_KEY`) | paid on runpod hosts / `RUNPOD_ENDPOINT_TIER` | spend-gated |

The same gate also covers the existing hub paths: the paid RunPod backend is left out of the
`/api/compute` pool, and the fabric `runPodChat` / `runPodSubmitJob` (SigPod, SymTrain) refuse
paid endpoints without the allow file.

## UI / API

- `/compute` → **Overflow ladder** panel: spend-gate state, per-rung UP/DOWN/BLOCKED/REFUSED/UNCONFIGURED,
  latency, models, and a **Test ladder** box (optionally start at R1/R2 to test overflow).
- `GET /api/overflow` → status. `POST /api/overflow {"action":"chat","prompt":"...","startAt":"runpod-tunnel"}`.
  Both need the hub token (the UI attaches it from Settings → Hub API token).

## Stand up R1 (tunnel to a pod)

1. RunPod console: start a pod (community/spot is cheapest). Add your SSH public key in RunPod settings.
   **This bills while it runs.** The hub never creates or starts pods.
2. In the pod terminal: install Ollama, `OLLAMA_HOST=127.0.0.1:11434 ollama serve &`, `ollama pull qwen2.5:7b`.
3. On the G18 (PowerShell, from `\\wsl$\Ubuntu-24.04\home\s3v3n\command-hub\scripts\overflow`):
   `.\start-tunnel.ps1 -PodHost <pod ip> -PodPort <ssh port> -KeyPath $HOME\.ssh\id_ed25519`
   (binds `127.0.0.1:11435` only; `-Status`, `-Stop`).
4. WSL: `scripts/overflow/set-overflow-env.sh RUNPOD_OLLAMA_URL=http://host.docker.internal:11435`
   (edits only overflow keys; backs up `.env.local`; never prints keys). Then `docker compose up -d`.
5. `/compute` → R1 reads UP → Test ladder with "start at R1".
6. Done: `.\start-tunnel.ps1 -Stop` **and stop the pod in the console**.

Tailscale variant: install Tailscale on the pod, bind Ollama to its tailnet IP only, and set
`RUNPOD_OLLAMA_URL=http://100.x.y.z:11434` (or `http://<pod>.<tailnet>.ts.net:11434`).

## Approve paid (only when you decide)

Inside the hub's persisted volume (`/app/local-data`):

```
docker exec command-hub sh -c 'printf "i-approve-spend\nbudget_usd=5\nexpires=2026-12-06\n" > /app/local-data/spend-gate.allow'
```

Remove it to go back to free_only: `docker exec command-hub rm /app/local-data/spend-gate.allow`.
`budget_usd` is displayed and recorded; the hub does not meter RunPod billing, so set a spend limit
in the RunPod console too.

## DIMM Drive

`dimmctl.sh` is now vendored at `scripts/dimm-drive/dimmctl.sh`; state goes to
`local-data/dimm-drive` when `/workspace` is absent. The runtime image installs `python3` (dimmctl
needs it) and compose sets `shm_size: "2gb"` so the RAM cache can be real. dimmctl caps itself to
the actual `/dev/shm` size (it used to report a fixed 7.9 Gi). Needs an image rebuild to take effect.
