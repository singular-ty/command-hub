# NEX

NEX is the operator-facing **agent identity layer**, not a model. The `/nex` form attaches `Authorization: Bearer <HUB_API_TOKEN>` from an in-memory field (same pattern as `/brain`; the token is not persisted). It takes a request, assembles measured context, picks a GhostRelay route class, may call registered tools, completes through the routed model, and records a transcript plus provenance.

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## Loop

1. Assemble context from the brain-hemisphere pool (when `pool.json` exists) and Ghostlight Vault search (when the vault is reachable). Missing sources are labeled unavailable — never invented.
2. Pick a route class (`lib/nex/route-class.ts`): operator override wins; images → `vision`; `private` tags or default local-only → `private`; otherwise documented FAST/DEEP/GPU HEAVY heuristics.
3. `ghostRelayRoute` with that class and privacy (default `local-only`). PRIVATE-tagged context never leaves local.
4. Registered tools (`vault_search`, `fabric_snapshot`, `heimdall_health`, `list_adapters`) run only after the HTTP surface's `requireHubAuth`. Destructive names require a verified Commander token (`authorize(action, { commanderToken })`, target `autonomy`). A client `approved: true` flag is not accepted. The governor and token verifier were used as-is, not edited.
5. Local completions go through `createOllamaModelClient` (real Ollama HTTP). No mock model client exists under `lib/nex`. Test doubles live only in `tests/`.
6. Each turn is appended to the NEX transcript and published as a WhisperMesh compute event.

## Surfaces

- `GET/POST /api/nex` — transcript and turns. POST uses `requireHubAuth` as-is (`requireInSecureMode: true`).
- `/nex` — measured transcript and route traces.

## Tests

- Deterministic: `tests/nex-route-class.test.ts`, `tests/nex-tools.test.ts`, `tests/nex-loop.test.ts` (injected test-double model client).
- Live: `tests/vision-live.test.ts` against this host's `moondream2` when installed.
