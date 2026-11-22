# SignalFrame / WhisperMesh — engineering log (append-only)

Rules: append only · UTC timestamps · no backdating · each entry states what was measured.
Labels: **ARCHIVAL / RECONSTRUCTED** = recovered v0 / historical material ·
**IMPLEMENTED** = code written on this branch · **TESTED** = covered by a test that ran and passed.
Owner: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Engineering logs are provenance records, not a substitute for any legal filing.

---

## 2026-11-14T07:25Z — Phase "surgical SignalFrame fixes" (steps 0–7)

- **Repo:** singularity-defense/command-hub (local: /workspace/command-hub-publish)
- **Branch:** `feature/signalframe-whispermesh-rebuild` · **Baseline:** `2bb1fdb`
- **Toolchain:** node v22.23.4 · TypeScript 5.9.3 · vitest 3.2.7 · Next.js 15.5.29
- **Operator:** Grok Bot (executor) on behalf of Christian Wilford (s3v3n)

### Commits (in order)

| # | Commit | Change | Label |
|---|---|---|---|
| 0 | `0d62ff2` docs: record signalframe rebuild baseline (tsc, tests, build) | BASELINE.md: 5 tsc errors / 3 files; vitest 1 failed (registry-index signature) / 160 passed / 2 skipped; `next build` FAILED on lib/caller/demo.ts(50,28) | IMPLEMENTED (doc) |
| 1 | `13f724b` chore: restore baseline typecheck | Only the 3 known errors (build gate blocker): widen `TranscriptEntry.speaker` with `"simulated-callee"`; `unknown` cast in osint DNS parse; type sqlite test results | IMPLEMENTED · TESTED |
| 2 | `084f045` test: add signalframe test harness | `tests/signalframe/` under existing vitest config (node env); pins window-geometry behaviour | IMPLEMENTED · TESTED |
| 3 | `0f30605` fix: normalize signalframe timestamps | `lib/signalframe/timestamps.ts` (`parseTimestamp`, `formatTimestamp`, `toIsoTimestamp`, `nowIso`); `lib/signalframe/normalize.ts` boundary normalizer; `Message.timestamp` / `lastActivity` / `BridgePayload.timestamp` are ISO-8601 strings; message-bubble, frame-metadata, shadow-relay, enhanced-frame-window use helpers | IMPLEMENTED · TESTED |
| 4 | `47a7088` fix: unify signalframe message roles | `MessageRole = user\|assistant\|system\|tool`; load migration `ai→assistant` (`ai`+type `system` → `system`; unknown → `system`); app notices emitted as `system` | IMPLEMENTED · TESTED |
| 5 | `d5da513` fix: remove simulated signalframe runtime state | New/forked/mirrored/reloaded frames start `unknown/unknown`; states added `unknown, connecting`; transitions only from team-bus evidence (`stateFromRelay`); quality only from measured bus RTT; bootstrap no longer claims "WhisperMesh online" on failure; history keeps bus `createdAt` | IMPLEMENTED · TESTED |
| 6 | `483f958` fix: shadowrelay truth-only status | `lib/signalframe/relay-status.ts`: tiles ONLINE/OFFLINE/DEGRADED/NOT CONFIGURED/UNKNOWN with source; ObfsBridge/MeshRelay = NOT CONFIGURED · UI ONLY, neutral dot; removed MOCK CHROME; diagnostics no longer default to success when unloaded | IMPLEMENTED · TESTED |
| 7 | `9a75372` docs: signalframe reachability audit | REACHABILITY.md: no consumers of `lib/signalframe-bridge.ts` / `lib/signalframe-markdown.ts`; markdown output reaches no `dangerouslySetInnerHTML` → react-markdown fix not triggered | IMPLEMENTED (doc) |
| 8 | `3e597cc` chore: archive dormant signalframe bridge and markdown helpers | Moved both to `lib/_quarantine/signalframe-dormant/` + DORMANT.md | ARCHIVAL / RECONSTRUCTED (moved, not deleted) |
| 9 | `332e0aa` docs: document signalframe messages api security gaps | SECURITY_TODO.md (authn/authz, rate limit, body size, schema, origin, retention) — documented only | IMPLEMENTED (doc) |

### Hypotheses

- H1: The crash `message.timestamp.toLocaleTimeString is not a function` is caused by JSON
  round-trip turning `Date` into `string` while components still assume `Date`.
- H2: Displayed `synced` / `excellent` on new frames is invented state (hard-coded defaults in
  `useSignalFrame.createFrame` and `lib/frame-templates.ts`), not measured.
- H3: ShadowRelay chrome labels mapped to `warning` imply a measured condition that does not exist.

### Tests (verbatim summaries)

- `npx vitest run tests/signalframe` → `Test Files 5 passed (5) · Tests 43 passed (43)`
- `npx vitest run` (full) → `Test Files 1 failed | 29 passed (30) · Tests 1 failed | 203 passed | 2 skipped (206)`
  — the single failure is the pre-existing `tests/registry-index.test.ts` signature check (also failing at baseline).
- `npx tsc --noEmit -p .` → baseline 5 errors → after 0 errors.
- `next build` (clean worktree at the branch head, before this log entry) → `build_exit=0`, compiled with
  pre-existing @loaders.gl "Critical dependency" warnings; `/signalframe` built (25 kB, First Load 167 kB).
- Runtime smoke: dev server on :3000 serving this working tree → `GET /signalframe` 200, `GET /command-hub` 200.

### Results

- H1 supported: test reproduces the `TypeError` on a JSON round-tripped timestamp and shows the
  normalized path renders without throwing; malformed / null / epoch inputs are display-safe.
- H2 supported and removed: tests assert templates and reloaded frames start `unknown`, and the hook
  source no longer contains optimistic defaults.
- H3 removed: tests assert UI-only labels resolve to NOT CONFIGURED with a neutral tone and that a
  failed privacy endpoint yields UNKNOWN, never ONLINE.

### Limitations (stated, not hidden)

- No browser/DOM tests yet: component rendering, drag/resize/mobile are not covered (later phase).
- Hook-level behaviour (`useSignalFrame`) is tested through extracted pure functions plus static
  source assertions, not by mounting the hook.
- RTT→quality thresholds (150/500/1500 ms) are engineering placeholders, not validated SLAs.
- `components/signalframe/shadow-relay.tsx`, `message-bubble.tsx`, `frame-metadata.tsx` are not
  mounted by any route today; they were fixed so they are truthful if re-mounted.
- WhisperMesh remains LOCAL MULTI-TAB (BroadcastChannel + SSE), `lattice_sync: false`. Nothing in this
  phase establishes a multi-host mesh.
- `/api/signalframe/*` has no authn/authz (SECURITY_TODO.md) — local dev bus only.
- Incident during this phase: an initial `npm run build` in the main checkout (02:06 ET / 07:06Z) was
  aborted mid-run and removed `.next` artefacts used by the running dev server on :3000, which then
  returned 500 (`ENOENT .next/routes-manifest.json`). The dev server was restarted (`npm run dev`,
  log `/tmp/hub-dev-3000.log`) and returns 200 again. All later builds ran in separate git worktrees.

### Next step

RAW / FILTERED data model (`rawContent` + `displayContent` + processing provenance) with tests, then
IndexedDB migration (schema-versioned, idempotent, legacy backup retained), then mobile/UI regressions,
then WhisperMesh transport abstraction, optional RelayDaemon, GlyphSnap / sigil2vec-image.

---

## 2026-11-14T07:36Z — Phase B (RAW/FILTERED) and Phase C (IndexedDB persistence)

- **Repo / branch:** singularity-defense/command-hub · `feature/signalframe-whispermesh-rebuild`
- **Parent:** `0482478` · **Operator:** Grok Bot (executor) on behalf of Christian Wilford (s3v3n)

### Commits

| Commit | Change | Label |
|---|---|---|
| `21d01c5` feat: implement raw and filtered response pipeline | `Message` = `rawContent` (never mutated) + `displayContent` + `processing {mode, processors, processorVersions, processedAt, errors, fallback, extracted?, citations?, audit?, piiMasked?}`. `lib/signalframe/pipeline.ts`: RAW = source-preserving (display === raw, no processors); FILTERED = markdown-normalize → metadata-extract → citation-attach → [pii-mask, opt-in] → audit (sha-256 of raw/display via `lib/signalframe/sha256.ts`). Processor failure → display falls back to raw, error recorded. Every frames update in `useSignalFrame` passes through `reconcileFrameDisplay`, so the existing `mode:` toggle (and new `pii:` toggle, off by default) re-derive display from raw. Legacy `content` → `rawContent` on load. | IMPLEMENTED · TESTED |
| `594245a` feat: migrate signalframe persistence to indexeddb | `lib/signalframe/persistence/{db,store,migrate,boot}.ts` on `idb` 8.0.3 (already a dependency). Stores: frames, messages (key `[frameId,id]`), layout, branches, meta, quarantine. Schema v1 / migration v1. Legacy `signalframe_data` import: validate → one transaction → read-back verify → migration record `{schemaVersion, migrationVersion, migratedAt, imported, quarantined, verified, legacyBackupRetainedUntilSchemaVersion: 2}`. Legacy key never written/removed. Corrupt records quarantined verbatim. IndexedDB unavailable or migration failure → in-memory session, legacy shown read-only, visible notice. `Frame.forkSourceId` added so fork relationships persist. Hook no longer writes localStorage for frames. devDependency `fake-indexeddb` ^6.2.8 for tests. | IMPLEMENTED · TESTED |

### Hypotheses

- H4: RAW/FILTERED can be functional without ever losing the original text if display is a pure
  function of `rawContent` + mode.
- H5: Legacy localStorage state can be moved to IndexedDB idempotently, preserving ids, without risk
  to the legacy copy, and with corrupt records reported instead of lost.

### Tests (verbatim summaries)

- `npx vitest run tests/signalframe` → `Test Files 7 passed (7) · Tests 84 passed (84)`
  (pipeline 23, persistence 18 new; 43 pre-existing SignalFrame tests still pass)
- `npx vitest run` (full) → `Test Files 1 failed | 31 passed (32) · Tests 1 failed | 244 passed | 2 skipped (247)`
  — the failure is the pre-existing `tests/registry-index.test.ts` signature check.
- `npx tsc --noEmit -p .` → 0 errors (unchanged from previous phase).
- `next build` in a temp worktree at `594245a` → `build_exit=0`; `/signalframe` 32.4 kB (First Load 174 kB).
  Pre-existing non-fatal output: @loaders.gl "Critical dependency" warnings; "Failed to initialize ADB:
  spawn adb ENOENT" during page-data collection (no adb on this box; also present in the previous build).
- Browser check (headless Chrome, fresh isolated profile, against the dev server on :3000 serving this
  working tree; dev server not restarted):
  - seeded legacy `signalframe_data` (1 good frame + 1 corrupt record) → UI `store indexeddb`, notice
    "Migrated 1 frame(s) … 1 corrupt legacy record(s) QUARANTINED … legacy localStorage backup retained";
    IDB v1 holds `frame-legacy-check`; migration record verified; quarantine 1; legacy key still present;
    frame present after reload; 0 page errors.
  - toggle `mode:filtered` → `mode:raw`: stored `rawContent` byte-identical before/after toggle and after
    reload (`"line one   \r\n\r\n\r\n\r\nline two"`); display switched from normalized to raw; processors `[]`.

### Results

- H4 supported: tests show RAW display is byte-identical to raw, FILTERED creates a separate display,
  frozen inputs are not mutated, repeated toggles never change raw, and processor failure falls back to raw
  with the error recorded. Browser check confirms the live toggle path.
- H5 supported for the tested cases: idempotent re-run (no writes, same records), concurrent double-run
  converges, ids preserved, 6 corruption shapes quarantined verbatim, injected write failure and injected
  read-back mismatch both leave legacy untouched, nothing imported, migration retried next load.

### Limitations

- Snapshot save is debounced 250 ms; a change made in the last 250 ms before the tab closes may not be stored.
- Each save rewrites the whole snapshot in one transaction (fine at current sizes; not tuned for very large histories).
- Quarantined records are stored but there is no UI to review or restore them yet.
- Named tile-layout presets and snap/grid prefs remain in localStorage (classified as trivial UI prefs).
  Per-frame geometry, active frame and frame order are in IndexedDB.
- Legacy `signalframe_data` is frozen as a backup (no longer updated). Its removal is a later, explicit step
  no earlier than schema v2.
- FILTERED display is still rendered as plain pre-wrapped text (no markdown → HTML rendering added); citation
  detection covers markdown links and numbered reference lines only.
- PII masking is pattern-based (email, US-style phone, SSN, Luhn-valid card) — a display aid, not a DLP control.
- The dev-server browser check ran on :3000, which another agent may also be using; it used a fresh browser
  profile, so it touched no existing browser storage.

### Next step

Mobile / responsive workspace regressions (scroll, resize, stacked mobile mode, z-index, touch drag, overflow)
with browser tests, then WhisperMesh transport abstraction, optional RelayDaemon, GlyphSnap / sigil2vec-image.

---

## 2026-11-14T08:40Z — Security commits A (markdown) and B (message bus)

- **A** `ae172cc` security: quarantine unsafe signalframe markdown renderer — reachability re-verified
  (UNREACHABLE; helper already in `lib/_quarantine/` since `3e597cc`); regression lock + 12 hostile
  fixtures × RAW/FILTERED through the live MessageBubble (`tests/signalframe/markdown-safety.test.ts`, 31 tests).
  IMPLEMENTED · TESTED.
- **B** security: gate signalframe message bus — `lib/signalframe/api-guard.ts` shared layer on all
  `/api/signalframe/*` routes; new `/api/signalframe/session`; modes AUTHENTICATED OPERATOR BUS /
  LOCAL DEVELOPMENT BUS (explicit `SIGNALFRAME_LOCAL_DEV_BUS=1`) / BUS LOCKED (default); route inventory and
  open items in SECURITY_TODO.md (`tests/signalframe/api-guard.test.ts`, 29 tests). IMPLEMENTED · TESTED.
- Tests: SignalFrame 84 → 144 passed. Full vitest 1 failed | 304 passed | 2 skipped (only failure:
  pre-existing `tests/registry-index.test.ts` signature). `tsc --noEmit` 0 errors. `next build` exit 0
  in temp worktree. Runtime smoke (`next start` on 127.0.0.1:3217, temp stores): locked → 503; local-dev →
  labelled, spoofed `from` stored as `local-dev`, cross-origin 403, rebinding Host 403, SSE hello labelled;
  token mode → anon 401, bearer 200, session login sets HttpOnly SameSite=Strict cookie, cookie GET/POST 200.
- **Behaviour change:** with no `HUB_API_TOKEN` and no `SIGNALFRAME_LOCAL_DEV_BUS=1` the bus now returns 503
  BUS LOCKED (previously open). Local workspace frames are unaffected (IndexedDB); bus relay reports failure truthfully.

---

## 2026-11-22T18:05Z — C: mobile / responsive stacked workspace

- Pure geometry: `MOBILE_BREAKPOINT` (768), `deviceTypeFromWidth`, `stackMobile`, `tile("stack")` in
  `lib/signalframe/window-geometry.ts`. Unit tests: `tests/signalframe/mobile-layout.test.ts`.
- Workspace: `data-layout-mode=stacked|free`, `data-device-type`; on mobile auto-applies vertical
  full-width stack, overflow-y scroll, skips free-slot placement; tile presets coerce to stack.
- Frames: `layoutMode` prop — stacked disables drag/resize/maximize and resize handles; max-width 100%.
- Browser: `tests/e2e/signalframe-mobile.spec.ts` (390×844 + desktop free-mode check) via existing
  Playwright harness. Maturity: **BUILT · TESTED** (unit); e2e when `npm run test:e2e` is run with
  local Ollama. Not VALIDATED.

---

## 2026-11-22T18:15Z — D: WhisperMesh transport abstraction

- Behavioral refactor only. Public bridge API unchanged (`startWhisperBridge`,
  `publishWhisperBridgeEvent`, `subscribeWhisperBridge`, status shape).
- New `lib/signalframe/transports/`: `WhisperTransport` contract, `TransportRegistry`,
  first impls `BroadcastChannelTransport` + `SseTransport`. Bridge is a facade.
- Tests: `tests/signalframe/transport-registry.test.ts` — status labels, publish fan-out
  (BC only), inbound fan-in, facade peer-BC delivery equivalent to pre-refactor.
  Maturity: **BUILT · TESTED**. Not VALIDATED.


---

## 2026-11-22T18:30Z — E: RelayDaemon (third transport behind TransportRegistry)

- `server/relay-daemon/index.mjs` (`npm run relay:daemon`): standalone loopback WebSocket relay
  (Next routes can't host WS). Core in `lib/signalframe/relay/core.mjs` (shared ESM).
- Auth: single-use 60 s HMAC tickets keyed from HUB_API_TOKEN, minted by
  `POST /api/signalframe/relay` behind api-guard (operator bus only; local-dev bus cannot mint).
  Daemon refuses to start without a token. Nonce replay set; 5 s auth timeout; Origin allowlist;
  16 KiB app cap + ws maxPayload; 30-burst 1/s per socket; 64 clients; system channel refused;
  server-stamped `relayPrincipal`; metadata-only logs.
- Client: `lib/signalframe/transports/relay-daemon.ts` registered only when
  `NEXT_PUBLIC_SIGNALFRAME_RELAY=1`. BC + SSE unchanged; `transport` label unchanged; relay reported
  as `relayConnected`.
- `GET /api/signalframe/relay` = measured status (configured / reachable / counts via daemon /health).
- Tests: `tests/signalframe/relay-daemon.test.ts` (8, live daemon on ephemeral port);
  `tests/e2e/signalframe-relay.spec.ts` (hub route → ticket → real daemon process → relay) passed.
- Scope: one loopback relay process. NOT a cross-host mesh, no persistence, lattice_sync: false.
  Not yet started by the hub launcher; no UI chip yet. Maturity: **BUILT · TESTED**. Not VALIDATED.


---

## 2026-11-22T18:45Z — F: GlyphSnap / image SIGIL2VEC inside Frames

- Existing pieces reused, not rewritten: `lib/glyphsnap/*` capture validation + server-side raster,
  symtrain `identify.py` (SHA-verified trained pack → class probs + SIGIL2VEC-image embedding +
  nearest local captures).
- New guarded route `POST /api/signalframe/glyph` (api-guard, mutating, `glyph.post` rate bucket,
  128 KiB cap, unknown keys rejected). Works with the HttpOnly operator session — the old
  `/api/glyphsnap/*` routes need a header token the browser Frame doesn't hold.
- Drawing is NOT stored (no capture written); response carries stroke/point counts + PNG sha256.
  `sanitizeIdentify` strips absolute paths (pack dir, captures dir) from the public result.
- UI: `⟐ glyph` button per Frame → `GlyphPad` (pointer-events canvas). Result posts into the
  Frame as `SIGIL2VEC-image`, with the pack's own test-split accuracy labelled as such (not a
  confidence on this drawing). Engines absent → "not identified · engines_not_found", no label.
- Tests: `tests/signalframe/glyph-frame.test.ts` (5; real engines when present, honest failure
  otherwise); `tests/e2e/signalframe-glyph.spec.ts` (2; mouse-drawn Σ → real identify → Frame text)
  passed locally with symtrain-glyph-mlp-v1. CI has no engines → the engines_not_found branch.
- Gaps: neighbours empty without local captures; no glyph→sigil-channel broadcast yet.
  Maturity: **BUILT · TESTED**. Not VALIDATED. lattice_sync: false.


---

## 2026-11-22T19:00Z — G: browser console inspection API

- `lib/signalframe/console-api.ts`, installed by `SignalFrameConsolePipe` onto the existing
  `window.signalframe` (add-only: consciousness-bridge / bridge keys kept).
- Read: `status()` (core + spine summary), `frames.list()`, `inspect(id)` (message metadata —
  lengths, model, token counts — never bodies), `mesh.status()` (measured: session bus mode, bridge,
  `/api/signalframe/relay`), `transports()` (registry ids/kinds/connected), `events.recent(n)`
  (200-entry ring buffer of bridge event metadata), `help()`.
- Every return passes `redactForConsole`: secret-named keys (token, cookie, authorization, api key,
  private key, ticket, csrf, signature…) and secret-shaped values (Bearer, JWT, PEM, relay ticket,
  gh/sk-style keys) → `[redacted]`; functions dropped; cycles cut.
- Mutators were previously open on every browser. Now `whisper`, `vision`, `addInjection`,
  `ghostlog.write`, `bridge.publish|start|stop`, `CommandHubDev.whisper` return
  `developer_mode_required` and `_heimdall` reads `null` until `signalframe.dev.enable()`; that is
  refused unless `NODE_ENV=development` or `NEXT_PUBLIC_SIGNALFRAME_DEV_CONSOLE=1`. Per-tab
  (sessionStorage). Re-bound bridge objects are re-gated. Server routes stay guarded either way —
  this is defence-in-depth, not an auth boundary.
- Tests: `tests/signalframe/console-api.test.ts` (10), `tests/e2e/signalframe-console-api.spec.ts`
  (1; real page, session, frame, gate, no hub token / cookie value in any output).
- Gaps: CommandHubDev.status()/help() remain open (read-only); events buffer starts at install
  (no history). Maturity: **BUILT · TESTED**. Not VALIDATED. lattice_sync: false.
