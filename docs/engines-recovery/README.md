# Engines recovery / hub wiring

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

The local persona-engine tree (`/workspace/singular-ty-engines`) lives in the private archive
`singularity-defense/singular-ty-engines`. Hub routes resolve that checkout via **`ENGINES_ROOT`**
(default `/workspace/singular-ty-engines`). `HEIMDALL_ENGINES_ROOT` remains a backward-compatible alias.

Shared helper: `lib/engines/root.ts` (`resolveEnginesRoot`, `resolveEnginesPython`).

## Hub gaps

| Gap | Where | Status |
|---|---|---|
| Engine status routes hard-coded `/workspace/…` | `app/api/engines/axios/status`, `heimdall/handshake`, `lib/ai/ops-router`, `lib/s3v3n-panel/seats` | **FIXED** — read `ENGINES_ROOT` |
| Engines `.venv` for smoke runners | `<engines>/.venv/bin/python` via `resolveEnginesPython` | **DOCUMENTED** — see [VENV.md](./VENV.md). Missing venv is reported honestly; health is never faked |
| Persona roles generic vs recovered identities | `lib/engines/personas.ts` | Still open (additive prefixes in operator packs) |
| Symtrain metrics dry-run placeholders | `/symtrain`, `lib/train/*` | Still open — keep labeled as dry-run in UI |
| Brain hemisphere runtime | `/api/brain` | Stays `hook_only` until the Kotlin jar is built |

Truth state: AXIOS and Heimdall **partial** (local smokes when checkout + deps present), EchoNexus **runnable** (vendored library smoke), OB-1 / Shadowvox / Nova Prime **partial**, Vexamir **no-hit**. `HOLD_VYRNA_UNSYNC` · `lattice_sync: false`.
