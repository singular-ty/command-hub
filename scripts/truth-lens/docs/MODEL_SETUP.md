# Model setup (recommendations, not guarantees)

Truth Lens is **model-agnostic**. The search core runs with no LLM at all (`TRUTH_LENS_LLM=none`, the default). When you want AXIOS Eye of Truth to propose operator-aware follow-ups, point the tool at a backend and a model.

These settings are **recommendations** from how research (low-invention, source-first) tasks usually behave. They are not benchmarks we ran for this package, not vendor SLAs, and not a claim that one model is “the truth model.” Always check the vendor’s current docs; names and context windows change.

## Backends

| Backend | Env (minimum) | Notes |
| --- | --- | --- |
| `none` | — | Default. Deterministic operator recipes only. |
| `openai` | `OPENAI_API_KEY`, optional `OPENAI_BASE_URL`, `OPENAI_MODEL` | Any **OpenAI-compatible** chat-completions API (OpenAI, Azure-compatible proxies, Groq, Together, vLLM, etc.). |
| `ollama` | optional `OLLAMA_URL` (default `http://127.0.0.1:11434`), `OLLAMA_MODEL` | Local. No key. Fails honestly if the daemon is down. |
| `venice` | `VENICE_API_KEY`, optional `VENICE_BASE_URL`, `VENICE_MODEL` | Venice’s OpenAI-style API. |

System prompt file (shipped): `prompts/axios_eye_of_truth.md`. Sent as a `system` message when the API has that role. See “system-prompt placement” below for models that treat system weakly.

```bash
# no model
truth-lens query "Schumann resonance frequency"

# local
TRUTH_LENS_LLM=ollama OLLAMA_MODEL=llama3.1 truth-lens query "…" --expand

# OpenAI-compatible
TRUTH_LENS_LLM=openai OPENAI_API_KEY=… OPENAI_MODEL=gpt-4o truth-lens query "…" --expand
```

## Shared starting point (research)

Unless a row says otherwise:

- **temperature:** `0.2` (enough variety for alternate queries, little invention)
- **top_p:** `0.9`
- **max tokens (completion):** `800–1600` for follow-up lists; raise only if you ask for a long brief
- **context:** prefer **32k+** so a findings excerpt and the system prompt both fit; 8k is tight
- **system-prompt placement:** use the `system` role when the API documents it. If a local template ignores `system`, put the Eye of Truth text in the first `user` turn (and say so in your wrapper). Do not hide the prompt in a tool-call jail.

## Recommended starting settings (~10 popular models)

| Model (family) | Typical backend | Temperature | top_p | Context (typical) | System-prompt placement | Recommendation notes |
| --- | --- | --- | --- | --- | --- | --- |
| GPT-4o / GPT-4.1 | `openai` | 0.2 | 0.9 | 128k class | `system` role | Strong instruction following. Still verify citations. |
| Claude Sonnet / Opus 4.x | OpenAI-compatible proxy or vendor API | 0.2 | 0.9 | 200k class | `system` role | Good at hedging; may be verbose — cap max tokens. |
| Gemini 2.5 Pro / Flash | OpenAI-compatible or vendor API | 0.2 | 0.9 | 100k+ class | `system` role | Confirm the current safety/grounding defaults; they change. |
| Grok (xAI) | OpenAI-compatible (`OPENAI_BASE_URL`) | 0.2–0.3 | 0.9 | 128k class | `system` role | Keep temperature low so it does not riff past the sources. |
| Llama 3.3 / 3.1 70B | `ollama` or OpenAI-compatible host | 0.2 | 0.9 | 8k–128k (build-dependent) | `system` if the template has a system slot; else first `user` | Check `ollama show` for the actual context. |
| Qwen 2.5 / 3 72B | `ollama` or vLLM | 0.2 | 0.9 | 32k–128k class | `system` | Solid multilingual follow-ups; still invents citations if asked loosely. |
| Mistral Large / Small | `openai` or `ollama` | 0.2 | 0.9 | 32k–128k class | `system` | Keep max tokens modest for bullet follow-ups. |
| DeepSeek V3 / R1 | OpenAI-compatible | 0.2 (V3) / 0.3 (R1) | 0.9 | 64k–128k class | `system` | R1 may spend tokens on chain-of-thought; budget max tokens or use a non-reasoning checkpoint for short query lists. |
| Gemma 3 27B / 12B | `ollama` | 0.2 | 0.9 | 8k–32k class | first `user` if system is ignored | Fine locally; watch context when pasting long findings. |
| Venice uncensored / Llama routes | `venice` | 0.2 | 0.9 | model-dependent | `system` | Pick a *research* route, not a creative one. Lower temperature; demand “no invented sources.” |

If you add a model we did not list, start from the shared starting point, read its card for context length and system-role support, and record what you actually used in the ledger (`--predict` / run notes).

## Honesty limits

- We have **not** published a leaderboard for Eye of Truth on these models in this package.
- Hosted models can change behavior without a name change.
- A local model with a short context will silently drop the tail of a long findings file if you paste one in.
- Turning on a backend never authorizes captcha solving or scraping a blocked engine.
