# Progress Tracking

This folder is the single place where Singular/ty Defense Solutions tracks what is designed, built, tested and validated across the private repos (`command-hub`, `singular-ty-engines`, `soundcheck`, `ghostlight-vault`).

## The rule

Operator standing rule (2026-11-15):

> **No fake stuff, no mock stuff, no demo stuff.** Placeholders are OK only for UI/UX organization and development planning. We build everything real — real data, real function. Test what we can; note what can't be tested yet, why, and what testing requires. Document all work and progress.

What that means in practice:

- A UI value that is not measured shows **UNKNOWN / not configured**, never a random or hardcoded number.
- Stubs and dry-runs that still exist must be **labelled** in the UI and API response (`dryRun: true`, `status: "STUB"`), and are listed in [`MOCK_INVENTORY.md`](./MOCK_INVENTORY.md) until replaced.
- Add-only: nothing is deleted to make a number look better. Replacements land as new code; retired code is moved to quarantine in a dedicated, reviewed PR.
- Every claim of TESTED cites a test file and a run date/time (ET). Every claim of VALIDATED cites real-world data or a real user run.

## Maturity ladder

| Stage | Meaning | Evidence required |
|---|---|---|
| **DESIGNED** | Spec, architecture, or vault thread exists. | Doc path or vault thread + date. |
| **BUILT** | Code exists and runs. | Repo + path + commit. |
| **TESTED** | Automated tests exist and pass. | Test file + result + last run (ET). |
| **VALIDATED** | Works on real data / real hardware / real users. | Run log or operator confirmation on real inputs. |
| IN PROGRESS | Active branch, not merged. | Branch name. |
| RETIRED | Hardware or code no longer in service. | Operator statement + date. |

Each system also carries three tags (see `registry/project_registry.schema.json`): **project status**, **provenance** (who named/designed it), and **claim status** (OBSERVED / DOCUMENTED / IMPLEMENTED / TESTED / INFERRED / HYPOTHESIS / UNVERIFIED MECHANISM). Physical-frequency, biological and quantum mechanisms are HYPOTHESIS until measured.

## Files

| File | What it is |
|---|---|
| [`BUILD_LOG.md`](./BUILD_LOG.md) | Dated log of merged work. Append a new entry for every merge. |
| [`TEST_MATRIX.md`](./TEST_MATRIX.md) | System → tests → result → last run (ET) → untested parts → why → what testing requires. |
| [`MOCK_INVENTORY.md`](./MOCK_INVENTORY.md) | Every fake/mock/demo/random/hardcoded-metric code path, whether a user can reach it, and the real replacement. |
| [`AI_ROLE_MAP.md`](./AI_ROLE_MAP.md) | Design-intent roles for each AI system, tagged with current maturity. |
| [`registry/project_registry.json`](./registry/project_registry.json) | Machine-readable registry (one entry per system). |
| [`LOCAL_AI_STATUS.md`](./LOCAL_AI_STATUS.md) | Truth Lens honesty audit of the local AI push (runnable claims vs code + live `:3100`). |
| `registry/project_registry.schema.json` | JSON Schema for the registry. |
| `registry/validate_registry.py` | Validator: schema + duplicate ids + banned wording + secret scan + "TESTED needs test evidence". |

## How to update

1. Merge work → add a `BUILD_LOG.md` entry (date ET, PR, commit, what changed, tests).
2. Run tests → update the row in `TEST_MATRIX.md` with result and run time (ET).
3. Change a system's stage → edit `registry/project_registry.json`, then run `python3 docs/progress/registry/validate_registry.py` (needs `pip install jsonschema`). It must print `VALID`.
4. Replace a fake path → move its row in `MOCK_INVENTORY.md` to a "Replaced" section with the PR number.
