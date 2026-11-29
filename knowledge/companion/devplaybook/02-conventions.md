# Hub dev playbook — conventions and rules

## Build rules (non-negotiable)
- No fake, mock or demo output in product paths. If something is not configured, return `ok:false` with
  `needsKey`/`error` and show that state in the UI. Never invent numbers; show a metric only when code measured it.
- Honest maturity labels in docs and UI: RUNNABLE (works end-to-end here), PARTIAL (some parts work; say which),
  PLANNED (designed, not built). Module status words in older docs: DESIGNED → BUILT → TESTED → VALIDATED.
- Resonance/frequency language is metaphor and labels, never authentication. Similarity is not truth.
- Security: every API route authenticated; destructive actions need an operator approval or Commander token;
  outbound fetches use `assertSafeOutboundUrl`; shell uses argv (`execFile`), never string-built shell commands
  from user input; paths are containment-checked; secrets never logged or returned.
- Add-only for existing pages unless the operator asks for a rebuild.

## Git rules
- Remote: private `https://github.com/singular-ty/command-hub.git` only. Never the public s3v3nlabs remote.
- Work on a branch, rebase on latest `origin/main`, run `npx vitest run` + `npx tsc --noEmit -p .`, then merge.
- The companion commits only on its own branch in the companion dev worktree and never pushes; the operator reviews
  and pushes.
- Never commit `.env*`, `local-data/`, keys, tokens or personal data.

## Testing
- `npx vitest run tests/<file>.test.ts` for one file; `npx vitest run` for all.
- Unit-test pure logic (parsers, gates, scrubbers); route tests call the exported GET/POST with a `Request`.
- Record new tests in `docs/progress/TEST_MATRIX.md` (date, test, result, evidence).
