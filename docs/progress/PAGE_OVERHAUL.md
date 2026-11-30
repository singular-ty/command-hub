# Command Hub page overhaul

Branch: `feat/page-overhaul` (off `feat/companion-harmonic-sigil` / 46abf43)  
Worktree: `~/wt-page-overhaul`  
Started: 2026-11-29  
Updated: 2026-11-29 18:17 PT (America/Los_Angeles)

## Goal

S3v3n's t1437u / t1451u overhaul: delete or rebuild listed pages, share the /offsec blackframe look, remove leftover blue neon, no mock/demo functionality. Live :3100 and candidate :3197/:3199 are not touched. Kairos deploys only after `deploy <hash>`.

## Setup-tokens merge

Merged `feat/setup-tokens` **3145793** into this branch (fast-forward from 46abf43) before Phase 1 work:

- `scripts/setup-tokens.sh` ? one-click create/copy/rotate of `HUB_API_TOKEN` and `HUB_APPROVER_TOKEN` (does not print values)
- `scripts/deploy-all.sh` ? one-command node check/update with auto-rollback + deploy log
- `docs/hub/tokens.md` ? served at `/docs/tokens`
- `tests/setup-tokens-script.test.ts`

Link this tokens doc from `/documentation` when Phase 2 folds `/setup-guide` into `/docs`.

## Phase status

| Phase | Status | Notes |
| --- | --- | --- |
| 1 Deletions + Vyrna/poetic cleanup + Sync Hold | **done, with stopped items** | See below |
| 2 Consolidations (setup-guide, system-config, visualizations, vault-streams, test-harness, redirects) | not started | |
| 3 Rebuilds (signal placeholder, evidence-explorer, terminals, ai-caller, threat-analysis, ai-hub lines) | not started | |
| 4 Unified Kepler/hunter map (GB-99) | not started | No `feat/hunter-topo-map` branch found |
| 5 Black Aurora invite landing + approver-gated admin | not started | Existing `app/black-aurora/admin` and access/drop/verify routes already present ? reuse in this phase |
| 6 /reclaim plug-and-play engine/vault paths | not started | |
| 7 /vault functions + ideas | not started | |
| 8 /graphene-bridge redundancy recommendation | not started | report only, do not delete |

## Phase 1 report

### Routes deleted (page files removed)

| Route | Nav removed | Redirect | Notes |
| --- | --- | --- | --- |
| `/intelligence/signal` | yes (sidebar, command palette, app-shell, intel index) | none yet (Phase 2) | Old page deleted; Phase 3 will add a labeled PLANNED placeholder |
| `/intelligence/secure` | yes | none yet | Legacy wrapper around SecureMessages; component kept (may still be used elsewhere) |
| `/intelligence/recruit` | yes | none yet | `/intelligence/recruitment` was **kept** (different page, not in the delete list) |
| `/database-setup` | yes | none yet | Only used `/api/database/health-check`, which is shared with `/database-health` and was left in place. No exclusive API or tests. |

### Items stopped (pinned files / pinned tests)

| Item | Why stopped | What we did instead |
| --- | --- | --- |
| Delete `/intelligence/sigint` (`app/intelligence/sigint/page.tsx`) | File is in `INTEGRITY_BASELINE.json` and in the pinned list of `scripts/integrity/anti-mock-tripwire.mjs`. Also listed in pinned `tests/no-fake-values.test.ts`. | Left the page **and** its nav entries (SIGINT Console) untouched. |
| Delete `/intelligence/messages` (`app/intelligence/messages/page.tsx`) | Pinned `tests/no-fake-values.test.ts` reads this file and forbids old fake patterns. Editing that test is not allowed. | **Page file kept.** Removed from sidebar, command palette, and app-shell so it is no longer promoted. |
| Delete `/file-browser` (`app/file-browser/page.tsx` + `loading.tsx`) | Same pinned `tests/no-fake-values.test.ts` guard on `app/file-browser/page.tsx`. | **Page files kept.** Removed from nav (palette, app-shell, sidebar). `/file-explorer` is unchanged. |
| Relabel Vyrna on `app/api/engines/heimdall/handshake/route.ts` | Pinned. Contains the comment "never claim Vyrna / lattice online" and `hold: "HOLD_VYRNA_UNSYNC"` in responses. | Left untouched. Flag values in JSON stay `HOLD_VYRNA_UNSYNC` (guard contract). |
| Nav entries in `lib/modules/registry.ts`, `public/registry/modules.json`, `app/page.tsx` | All three are pinned. | Left untouched. Those links 404 for deleted routes until Phase 2 redirects. |

`lib/dev-operator/actions.ts` and other pinned libs that mention `HOLD_VYRNA_UNSYNC` were not edited (guard logic stays).

### Sync Hold / poetic text

- Kept the `HOLD_VYRNA_UNSYNC` env/flag/guard name in code, types, request payloads, and comments.
- User-visible badges, subtitles, chips, and helper copy now say **Sync Hold** instead of `HOLD_VYRNA_UNSYNC` / "Vyrna".
- Poetic status such as "Venice pulse: BAYED overnight" was replaced with plain wording ("Venice characters: held", "Held ? waiting for the operator recall script"). `pulse_bayed` data fields were left as-is.
- `/evidence-explorer` already had no coherence / consciousness / resonance-mode wording (only the factual "Evidence mode: message text kept; no env dump endpoint."). Left as-is for Phase 3 rebuild.

### Candidate image

Not built this round (Phase 1 only, tight credits). No container on :3196.

## Tests (Phase 1)

See the "Test results" section at the bottom, filled after `typecheck`, `verify:integrity`, and `route-auth-sweep`.

## Graphene-bridge / vault ideas

Deferred to Phases 7?8.

## Test results

- `npm run typecheck` (`tsc --noEmit -p .`): **pass** (exit 0)
- `npm run verify:integrity`: **pass** ? 102 pinned files match, 0 banned-mock matches, 0 stale banners (2026-11-29 21:17:59 ET)
- `npx vitest run tests/route-auth-sweep.test.ts`: **pass** ? 1 file, 74 tests, 1.73s. (ADB ENOENT stderr on `app/api/adb/devices/route.ts` GET is expected in this environment; the handler still refused the unauthenticated caller.)

Full suite not run this round (Phase 1 only). No candidate image, no screenshots this round.

## Approved pin follow-up (user t1462u, 2026-11-29 18:20 PT)

User explicitly approved updating the integrity locks for the Phase 1 stopped items.

- Deleted `/intelligence/sigint` (page + SIGINT nav), `/intelligence/messages`, and `/file-browser` (page + loading).
- `tests/no-fake-values.test.ts`: removed only the three guards that read those deleted files; every other assertion is unchanged (including the simulated-routes forbidden pattern for `/intelligence/sigint`).
- `lib/modules/registry.ts`, `public/registry/modules.json`, and `app/page.tsx` were inspected: they contain none of the deleted Phase 1 routes, so those pins were left untouched.
- `app/api/engines/heimdall/handshake/route.ts`: kept `hold: "HOLD_VYRNA_UNSYNC"` (flag/API contract), added `hold_label: "Sync Hold"` on all three JSON responses, and removed the Vyrna wording from the comment. Auth/guard logic unchanged.
- Integrity baseline: removed the pin for `app/intelligence/sigint/page.tsx` and re-pinned only the files changed for this follow-up (`tests/no-fake-values.test.ts`, `tests/anti-mock-tripwire.test.ts`, `scripts/integrity/anti-mock-tripwire.mjs`, `app/api/engines/heimdall/handshake/route.ts`). `VERIFIED_REAL_ROUTES` / banned-pattern rules were not changed.
