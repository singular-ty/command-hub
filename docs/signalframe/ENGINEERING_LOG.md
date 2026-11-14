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
