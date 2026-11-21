# legacy/quarantine

Files here were **not reachable** from any hub page, layout or API route, and they contained
fake values: random "metrics", canned data, `// Simulate …` code paths, and mock arrays. They
were moved here on 2026-11-21 (paths preserved under this folder) instead of being deleted,
following the add-only rule.

- Excluded from `tsc` (`tsconfig.json` → `exclude`) and never imported, so they are not in the build.
- `tests/quarantine-guard.test.ts` fails if anything outside this folder imports from it,
  or if fake randoms reappear in live code.
- Every file is listed in `docs/progress/MOCK_INVENTORY.md` with what real wiring it would need.
  To revive one: wire it to the real source listed there, remove its fakes, move it back,
  and add it to `tests/no-fake-values.test.ts`.
- Files marked "moved as dependent" are not fakes themselves: they import a quarantined fake.
  They may be real features that were never wired up. Revive them once their dependency is real.
