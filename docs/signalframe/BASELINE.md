# SignalFrame rebuild — baseline record

Recorded: 2026-11-14 (UTC) · repo: command-hub · branch: `feature/signalframe-whispermesh-rebuild`
Baseline commit: `2bb1fdb` (fix(modules): restore features removed in 5f530d4/7bf6db0 and document live backends)
Toolchain: node v22.23.4 · TypeScript 5.9.3 · vitest 3.2.7 · Next.js 15.5.29

Author/owner: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

This file records the state **before** any SignalFrame change on this branch.
Every later commit must show *no new* `tsc` errors relative to this list.

## 1. Typecheck — `npx tsc --noEmit -p .`

Exit 1 · **5 errors in 3 files**, all pre-existing and unrelated to SignalFrame:

```
lib/caller/demo.ts(50,28): error TS2322: Type '"simulated-callee"' is not assignable to type '"system" | "ai" | "callee"'.
lib/live/osint.ts(55,23): error TS2352: Conversion of type 'string[] | CaaRecord | MxRecord | NaptrRecord | SoaRecord | SrvRecord | TlsaRecord | AnyRecord' to type 'Record<string, unknown>' may be a mistake ...
tests/live-backends.test.ts(75,19): error TS2339: Property 'ok' does not exist on type '{ live: boolean; backend: {}; }'.
tests/live-backends.test.ts(77,14): error TS2339: Property 'ok' does not exist on type '{ live: boolean; backend: {}; }'.
tests/live-backends.test.ts(78,23): error TS2339: Property 'result' does not exist on type '{ live: boolean; backend: {}; }'.
```

Decision: they **block `next build`** (see §3), so they are fixed in one isolated commit,
`chore: restore baseline typecheck`, with zero unrelated changes.

## 2. Tests — `npx vitest run`

```
 Test Files  1 failed | 24 passed (25)
      Tests  1 failed | 160 passed | 2 skipped (163)
```

Pre-existing failure (unrelated to SignalFrame):

```
FAIL tests/registry-index.test.ts > registry-index loader > loads the bundled index and verifies its signature
AssertionError: expected false to be true   (r.signature.verified)
```

No SignalFrame-specific tests existed at baseline.

## 3. Build — `next build`

Run in a clean git worktree of `2bb1fdb` (separate `.next`, shared `node_modules`, no `.env.local`):

```
 ⚠ Compiled with warnings in 34.3s   (@loaders.gl "Critical dependency: the request of a dependency is an expression" — pre-existing, non-fatal)
   Skipping linting
   Checking validity of types ...
Failed to compile.
./lib/caller/demo.ts:50:28
Type error: Type '"simulated-callee"' is not assignable to type '"system" | "ai" | "callee"'.
Next.js build worker exited with code: 1
```

**Result: build FAILS at baseline** because `next.config.mjs` sets
`typescript.ignoreBuildErrors: false` and the pre-existing tsc errors are inside the build's
type-check scope. The known errors therefore **block the build gate**, so per plan they are fixed —
and only they — in the isolated commit `chore: restore baseline typecheck`.

## 4. Known structural facts at baseline (from Phase 0 recon, re-verified)

- Live route `/signalframe` → `components/signalframe/signal-frame-workspace.tsx` →
  `hooks/useSignalFrame.ts` + `enhanced-frame-window.tsx`, `control-panel.tsx`,
  `frame-tabs.tsx`, `team-collab-panel.tsx`, `frame-template-menu.tsx`.
- Persistence: `localStorage["signalframe_data"]` (JSON). Hydration revived
  `timestamp` / `lastActivity` with `new Date(...)`; types declared them as `Date`.
- `types/signalframe.ts` sender = `"user" | "ai"`; `message-bubble.tsx` expects
  `"user" | "assistant" | "system"` (two role dialects).
- New frames defaulted to `syncState: "synced"`, `connectionQuality: "excellent"`
  before any measurement (also in `lib/frame-templates.ts`).
- `components/signalframe/shadow-relay.tsx` contains MOCK CHROME tiles.
- `lib/signalframe-bridge.ts`, `lib/signalframe-markdown.ts`: no live import found
  in Phase 0 (formal audit in REACHABILITY.md).
