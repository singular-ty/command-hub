---
title: G18, Ollama, and Hermes
slug: g18-ollama-hermes
section: Local AI
sectionOrder: 20
order: 10
status: RUNNABLE
summary: Operator-laptop observations for Ollama and Hermes, including measured token rates from 11:10–11:14 PT.
---

## What it does

Documents the local model runtime on the operator laptop (ASUS ROG Strix G18, Windows hostname **FORTUNE**). Ollama and Hermes run **natively on Windows**, not inside the hub container. A Command Hub rebuild or sync must not move, upgrade, or stop them.

Source: NEX lane note, 2026-11-29, 11:14 PT (America/Los_Angeles). Throughput numbers below are **OBSERVED / MEASURED** on the G18 between **11:10 and 11:14 PT**. Nothing in this table is estimated.

## Hardware (OBSERVED on G18)

- CPU: Intel Core Ultra 9 275HX, 24 logical cores
- RAM: 31.4 GB
- GPU: NVIDIA GeForce RTX 5080 Laptop, 16303 MiB VRAM, driver 572.90, CUDA 12.8
- Disk: C: about 1483 GB free of about 1878 GB
- Models live at the default `~\.ollama\models` (about 110 GB used). `OLLAMA_MODELS` was unset.

## Ollama (OBSERVED on G18)

- Native Windows app under `%LOCALAPPDATA%\Programs\Ollama\`; `ollama.exe serve` was running
- Version **0.40.19**
- Endpoint `http://127.0.0.1:11434` (tags API responded). Hermes uses the OpenAI-compatible `/v1` path on the same host
- Env names present: `OLLAMA_HOST` (User + Process). Unset: `OLLAMA_MODELS`, `OLLAMA_BASE_URL`, `OLLAMA_CONTEXT_LENGTH`, `OLLAMA_FLASH_ATTENTION`, `OLLAMA_KV_CACHE_TYPE`, `OLLAMA_KEEP_ALIVE`, `OLLAMA_ORIGINS`

Research notes recommend setting `OLLAMA_CONTEXT_LENGTH` (>= 32768), `OLLAMA_FLASH_ATTENTION`, and `OLLAMA_KV_CACHE_TYPE` on the Ollama service. Those names were **unset** on the G18 when measured.

## Measured benches (11:10–11:14 PT)

Protocol: `POST /api/generate` with `stream=false`, `think=false`, `num_predict=256`, `temperature=0`, `num_ctx=4096`. One warmup + three timed runs. `tok/s = eval_count/eval_duration`. First-token latency = `(load_duration + prompt_eval_duration) / 1e6` ms after warmup. VRAM from `nvidia-smi` + `ollama ps` after warmup. Models unloaded with `ollama stop` between runs. Think probe: a tiny `POST /api/chat` with `think=true`.

| Model tag | Disk | VRAM / offload (ctx 4096) | tok/s mean | prompt tok/s mean | TTFT mean (ms) | think |
|---|---|---|---:|---:|---:|---|
| `huihui_ai/qwen3-abliterated:14b` | 9.0 GB | 9983 MiB, 100% GPU (loaded 9.4 GB) | 61.40 | 2253.97* | 6773.1* | yes (HTTP 200) |
| `huihui_ai/mistral-small-abliterated:24b` | 14 GB | 14895 MiB, 5%/95% CPU/GPU (loaded 15 GB) | 31.82 | 5952.67 | 40.9 | **400** — no thinking |
| `huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M` | 18 GB | 14917 MiB, 24%/76% CPU/GPU (loaded 19 GB) | 90.09 | 3059.58 | 23.0 | yes (HTTP 200) |
| `mistral-small3.2:24b` | 15 GB | 14715 MiB, 13%/87% CPU/GPU (loaded 15 GB) | 20.96 | 10359.87 | 59.8 | **400** — no thinking |
| `qwen3.8:27b` | 17 GB | 14983 MiB, 24%/76% CPU/GPU (loaded 17 GB) | — (think-only; not a 256-token bench) | — | — | yes (HTTP 200) |
| `mistral-small:24b` | 14 GB | not benched this pass | — | — | — | — |
| `nomic-embed-text:latest` | 274 MB | not benched (embed) | — | — | — | n/a |

Note: The 14b run 2 was a measured stall (TTFT 20266.6 ms, prompt 573.75 tok/s) while generation stayed about 61 tok/s. Clean runs: prompt tok/s mean **3094**, TTFT mean **26.4 ms**. Both figures are reported; nothing was estimated.

`qwen3.8:27b` **is a real official Ollama tag** (id `aaee06c39dcf` in `ollama list`). The bare tag `qwen3-abliterated:14b` is **not** installed; the live name is `huihui_ai/qwen3-abliterated:14b`.

## Hermes (OBSERVED on G18, read-only)

- Location: `%LOCALAPPDATA%\hermes\` (binary `bin\hermes.exe`; git checkout `hermes-agent`). Config: `%LOCALAPPDATA%\hermes\config.yaml`
- **Hermes Agent v0.23.5 (2026.9.24)**, Python 3.14.9. Gateway was running
- Endpoint: `http://127.0.0.1:11434/v1` (`model.provider: ollama-launch`)
- **Default model:** `qwen3.8:27b`. Roster also lists `mistral-small:24b`, `mistral-small3.2:24b`, `huihui_ai/qwen3-abliterated:14b`, `nomic-embed-text:latest`
- Thinking: `agent.reasoning_effort: medium`. Models that return HTTP 400 for thinking (`mistral-small3.2:24b`, `huihui_ai/mistral-small-abliterated:24b`) need Hermes **`/reasoning none`** for that session

Hermes STT is still configured as Whisper `base` in an older mission-node note. That is too weak for 8 kHz phone audio (INFERRED). A planned phone pipeline would use `large-v3-turbo` instead. See [Voice stack and MCP](/docs/voice-mcp).

## Environment (names only)

Hub: `OLLAMA_BASE_URL`, `OLLAMA_URL`, `OLLAMA_MODEL`, `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL`. Host/service (not always in `.env.example`): `OLLAMA_HOST`, `OLLAMA_CONTEXT_LENGTH`, `OLLAMA_FLASH_ATTENTION`, `OLLAMA_KV_CACHE_TYPE`, `OLLAMA_KEEP_ALIVE`, `OLLAMA_MODELS`, `OLLAMA_ORIGINS`.

## How to verify (PowerShell on the G18)

```powershell
ollama --version
ollama ps
ollama list
Invoke-RestMethod http://127.0.0.1:11434/api/tags
nvidia-smi
hermes --version
```

To pull a tag later, check free disk first, then `ollama pull <tag>`. Extra tags recommended in research notes (for example `huihui_ai/gemma-4-abliterated:12b`) were **not** pulled in this pass; fit and speed are UNKNOWN until benched.

## Troubleshooting

- **HTTP 400 on think/reasoning** — the model does not support thinking. Use `/reasoning none` in Hermes or pick a thinking-capable tag (`qwen3.8:27b` or the Qwen3-abliterated tags above).
- **Hub cannot see Ollama from Docker** — the daemon is on the Windows host at `127.0.0.1:11434`. A container may need `host.docker.internal` (see [Stack Health](/docs/stack-health)). This is a probe/path issue, not proof that Ollama is down.
- **Authenticated `/api/echonexus` live roster** was not fetched in the NEX pass (no tokens used).

## Status

Ollama 0.40.19, the installed roster, the benches in the table, and Hermes v0.23.5 on `qwen3.8:27b` are **RUNNABLE** and OBSERVED on the G18. The EchoNexus `/api/models` loader is still [PLANNED](/docs/models). `/health` and `/api/health` returned **404** on the running image; see [Stack Health](/docs/stack-health).
