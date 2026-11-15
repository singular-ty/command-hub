# Browser end-to-end tests (private hub)

Headless Playwright (Chromium) against a **locally running** private Command Hub on current main, with live local Ollama and a real `HUB_API_TOKEN`. These tests assert values rendered in the page against live `/api` responses. They do not use a mock hub and they do not invent node, model, or transcript data.

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## How to run

```bash
# Ollama must already be up (this box: /workspace/tools/ollama, 127.0.0.1:11434).
# Optional: export HUB_API_TOKEN yourself. If unset, the script generates a
# one-shot token for the run and does not print its value.
npm run test:e2e
```

The script:

1. Checks that Ollama answers at `OLLAMA_HOST` (default `127.0.0.1:11434`).
2. Starts `next dev` for **this checkout** on `E2E_PORT` (default **3100**), so it does not collide with an unrelated hub that may already be on port 3000.
3. Sets `HUB_API_TOKEN` and isolates fabric / NEX / brain / bus / GlyphSnap data under `E2E_DATA_DIR` (default `/tmp/hub-e2e-scratch/e2e-data`). GlyphSnap uses that isolated dir only — never the operator dataset.
4. Runs Playwright, writes screenshots and the hub log under `E2E_SCRATCH_DIR` (default `/tmp/hub-e2e-scratch`), then stops the hub. These paths stay outside the Next tree so `next dev` does not rebuild on every log line.

Useful env:

| Variable | Role |
| --- | --- |
| `HUB_API_TOKEN` | Required during the run. Generated if unset. Pass the same value if you start the hub yourself. |
| `E2E_PORT` / `E2E_BASE_URL` | Hub listen port / origin. Default `3100` / `http://127.0.0.1:3100`. |
| `E2E_REUSE_SERVER=1` | Use an already-running hub at `E2E_BASE_URL` that was started with the same token and this branch. |
| `OLLAMA_HOST` | Default `127.0.0.1:11434`. |
| `E2E_SCRATCH_DIR` | Root for logs, screenshots, and Playwright output (default `/tmp/hub-e2e-scratch`). |
| `E2E_DATA_DIR` | Isolated data root (default `$E2E_SCRATCH_DIR/e2e-data`). |

`npm test` (Vitest) does not run these specs. They are also not part of GitHub Actions CI: CI has no local Ollama and this box's live probe is the intended environment.

## What is asserted

| Page | Assertion |
| --- | --- |
| `/sigpod` | Active node id, reachability, CPU model / logical CPUs, present model names, and RunPod status match `GET /api/sigpod`. |
| `/signalframe/compute` | Measured Frame heading; RunPod status from the snapshot; no invented "MESH ACTIVE"; empty job stays empty. |
| `/nex` | The page form, after the in-memory token field is filled, submits a unique marker through `POST /api/nex`; the transcript shows the operator text, a live local-model reply, route class, model name, and route / provenance ids. |
| `/brain` | After pasting the token into the in-memory field, pool size, embedder id, and model mode match `GET /api/brain/runtime`. |
| `/shdl` | After pasting the token, HAM-6 status / measured-axes count, embedder id, model mode, and lane ids match `GET /api/shdl`. Unmeasured axes stay "not measured". |
| Auth | Unauthenticated `POST /api/nex`, `GET /api/brain/runtime`, `GET /api/shdl`, `POST /api/sigpod` `add_node`, and `POST /api/sigpod` `refresh` return **401** when the token is configured. `GET /api/sigpod` stays open. |
| `/glyphsnap` | Isolated `GLYPHSNAP_DATA_DIR` (never the operator dataset). Empty start; save writes strokes/PNGs whose SHA-256 matches `meta.json`; Identify uses the SIGIL2VEC fallback pack and the page says it is not trained on his drawings; Train refuses below the per-class minimum with counts. |
| `/echopulse` and `/intelligence/kepler/engine` | Coverage landed with PR #11. This follow-up re-ran those two specs after rebase; both still pass. |

`GET /api/sigpod` and `GET /api/nex` remain unauthenticated status reads. `POST /api/sigpod` `refresh` and `status` trigger live node/runtime probes and require the token (401 without it), as do mutating actions (`add_node`, `route`, `submit_job`, `record_artifact`). The `/nex` page form attaches `HUB_API_TOKEN` from an in-memory field, the same way `/brain` does.

## Artifacts

Screenshots, the hub log, and Playwright output live under `E2E_SCRATCH_DIR` (default `/tmp/hub-e2e-scratch`, not in the repo tree). Do not commit them.

## First-time Playwright install

`npm install` pulls `@playwright/test`. Once per machine:

```bash
npx playwright install chromium
```
