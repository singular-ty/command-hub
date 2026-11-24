# CommandHub module map

Generated 2026-11-15 ~03:30 EST by Grok Bot for Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

- **Repo:** private `singularity-defense/command-hub`, branch `feature/echopulse-kepler`, based on `main`.
- **Inputs:** the CommandHub/Tumbleweed brief's responsibility list and its historical-module list.

## Labels

- **TESTED**: real code path with automated tests in this repo (`tests/*.test.ts`).
- **BUILT**: the code and route/page exist, but no automated test covers it.
- **STUB**: the surface exists, but its behavior is a toggle, hardcoded or canned output.
- **MISSING**: no code for it in the repo.
- **SUPERSEDED**: replaced by another module, with the file kept (add-only).
- **LIVE** is a separate column: the page answered HTTP 200 on the running hub at `127.0.0.1:3000`, probed 2026-11-15 ~03:25 EST.
  - That instance serves the **public tree** (`/workspace/command-hub-publish` @ `fb21887`), **not** private main. A 200 means the page renders there; it says nothing about the private code.
  - Private main is not deployed on this box.
- **Fakes**: files flagged for this module in `docs/progress/MOCK_INVENTORY.md`. Each module's real path and its flagged pieces are listed separately.

## Brief responsibilities

| # | Responsibility | Status | Paths | Tests | LIVE (:3000 public) | Fakes flagged |
|---|---|---|---|---|---|---|
| 1 | Launch and monitor NEX | TESTED | `app/nex`, `app/api/nex`, `lib/nex` | nex-route-class, nex-tools, nex-loop | 404, not in the public tree | — |
| 2 | Access SignalFrame | BUILT | `app/signalframe`, `app/api/signalframe`, `lib/signalframe`, `lib/signalframe-bridge.ts` | none dedicated | 200 `/signalframe` | `lib/signalframe/consciousness-bridge.ts` (constant coherence 0.95), `lib/signalframe-bridge.ts` |
| 3 | Inspect WhisperMesh (event transport) | TESTED | `lib/signalframe/team-bus.ts`, `lib/mesh`, `app/api/mesh`, `app/mesh` | echopulse-pipeline, echopulse-kepler-routes (posts and reads the bus) | 200 `/mesh` | — |
| 4 | Control Heimdall | TESTED | `app/heimdal-terminal`, `app/api/heimdall`, `app/api/heimdal`, `lib/heimdall`, `lib/heimdal`, `lib/heimdall-health` | heimdall-health, heimdall-handshake-route | 200 `/heimdal-terminal` | `lib/heimdal/mock.ts`, `ai-daemon.ts`, `database.ts`, `enhanced-threat-detection.ts`, `lib/heimdall/consciousness-guardian.ts` |
| 5 | Route models through GhostRelay | TESTED | `app/api/ghostrelay`, `lib/ghostrelay` | ghostrelay, ghostrelay-http, ghostrelay-classes | — | — |
| 6 | Launch / inspect RunPod jobs; open SigPod | TESTED | `app/sigpod`, `app/api/sigpod`, `app/api/runpod`, `lib/sigpod`, `lib/runpod` | sigpod-module-view, compute-fabric-* | 404, not in the public tree | `lib/runpod/synthetic-mesh-node.ts` |
| 7 | Inspect local Ollama / LM Studio models | TESTED | `lib/llm`, `lib/compute-fabric/models.ts` | live-backends, compute-fabric-models, kepler-engine-live-ollama (ran against Ollama on this box) | — | — |
| 8 | Ghostlight Vault / VaultSync / MirrorNet | TESTED | `app/vault`, `app/api/vault`, `lib/vault`, `app/obsidian-vault`, `lib/vaultWriter.ts` | vault-client | 200 `/vault`, `/obsidian-vault` | — |
| 9 | Launch SoundCheck | BUILT | `app/soundcheck`, `app/api/soundcheck` (engine lives in the private `soundcheck` repo) | none in the hub | 200 `/soundcheck` | `app/api/soundcheck/status/route.ts` |
| 10 | SIGIL2VEC / GlyphSnap | TESTED | `app/api/sigil2vec`, `lib/sigil2vec/store.ts`, `app/glyphsnap`, `app/api/glyphsnap`, `lib/glyphsnap` (merged in PR #10) | glyphsnap-raster, -store, -train; e2e glyphsnap.spec | — | — |
| 11 | GrapheneBridge / mobile nodes | BUILT | `app/graphene-bridge`, `lib/graphene/adbTools.ts`, `lib/mobile` | none (android-lab covers adb separately) | 200 `/graphene-bridge` | — |
| 12 | System health | TESTED | `lib/live`, `app/api/live`, `lib/status`, `app/database-health` | live-backends, heimdall-health, vision-live | — | `lib/status/simulated-routes.ts` |
| 13 | Inspect logs / audit | TESTED | `app/audit`, `app/api/audit`, `lib/audit` | audit-timeline | 200 `/audit` | — |
| 14 | Tools / providers / models / nodes | TESTED | `app/modules`, `app/api/modules`, `app/compute`, `lib/compute-fabric` | compute-fabric-* (8 files), compute-router, compute-jobs | 200 `/compute`, `/api/modules` | — |
| 15 | OSINT and mapping modules | TESTED | `app/intelligence/osint`, `app/intelligence/map`, `app/recon`, `lib/live/osint.ts`, **`lib/kepler-engine`** | osint-enrich, kepler-engine-* | 200 `/intelligence/osint` | — |
| 16 | Preserve provenance and audit history | TESTED | `lib/audit`, `lib/evidence`, `app/evidence-explorer`, provenance on every EchoPulse event and Kepler mention | audit-timeline, echopulse-*, kepler-engine-* | 200 `/evidence-explorer` | — |
| 17 | Truth Lens + AXIOS research stack (2026-11-23) | TESTED | `app/truth-lens`, `app/axios`, `app/api/truth-lens/*`, `components/truth-lens`, `lib/truth-lens`, `scripts/truth-lens` | truth-lens-hub (vitest, spawns the Python tools over the bundled fixture), test_hub_bridge + 6 Python suites | not deployed on :3000; `next start` smoke on 127.0.0.1:3197 → 200 `/truth-lens`, `/axios` | — (schemas person/material/money partly empty: BUILT, not TESTED) |

## Historical modules

| Module | Status | Paths | Tests | LIVE (:3000 public) | Notes / fakes flagged |
|---|---|---|---|---|---|
| Shodan Intel Node | BUILT | `app/intelligence/shodan`, `app/api/shodan`, `lib/shodan` (13 files) | none | 200 | `lib/shodan/drift-detection.ts`, `enrichment.ts`, `predictive.ts` |
| Threat Intel Hub | TESTED | `app/intelligence/threat-intel`, `app/api/threat-intel`, `lib/threat-intel` | threat-engine | 200 | `lib/threat-intel/censys.ts`, `greynoise.ts`, `otx.ts` |
| Kepler.gl mapping (legacy page) | BUILT | `app/intelligence/kepler/page.tsx`, `components/maps/kepler-module.tsx`, `lib/storage/kepler-store.ts` | none | 200 `/intelligence/kepler` | `app/intelligence/kepler/page.tsx`. Left as-is; the engine renders through the same `KeplerModule` |
| **Kepler Intelligence Engine** (this PR) | TESTED | `lib/kepler-engine` (16 files), `app/api/kepler-engine`, `app/intelligence/kepler/engine` | kepler-engine-ingest, -extract, -graph, -live-ollama, echopulse-kepler-routes, e2e echopulse-kepler.spec | 404 (private only) | page TESTED in headless Chromium |
| **EchoPulse** (this PR) | TESTED | `lib/echopulse` (13 files), `app/api/echopulse`, `app/echopulse` | echopulse-dsp, -ingest, -pipeline, -parity, echopulse-kepler-routes, e2e echopulse-kepler.spec | 404 (private only) | live SDR capture is MISSING (needs hardware) |
| CCI | STUB | `components/terminal/conscious-command-executor.tsx` (`cci` command toggles a mode flag) | none | via terminal pages | no CCI module beyond the toggle |
| Supabase-backed data modules | BUILT | `lib/supabase` (client, server, database, health-check), `lib/database`, `app/database-setup` | none | — | `lib/database/local-config.ts` |
| GhostReferral / GhostSignal | MISSING | — | — | — | no code found for either name in app/lib/components |
| IKY OSINT | TESTED (2026-11-21, `feature/iky-osint-integration`) | `lib/offsec/iky`, `app/api/offsec/iky`, `app/offsec/iky`, `components/offsec/iky-views.tsx`, marketplace entry `iky-osint` | iky-client, iky-route, e2e iky.spec (live iKy backend on this box) | private only | iKy (GPL-3.0) runs as a separate local service; not VALIDATED on an operator engagement yet. Keyed modules need operator keys; gitlab/sherlock/usersearch/instagram broken upstream (dev_mode TypeError) |
| **DB Search Suite** (this PR) | TESTED | `lib/db-search`, `app/api/db-search`, `app/intelligence/db-search`, `modules/db-search`, terminal `dbsearch` | db-search-jsonpath, db-search-sql, db-search-route, e2e db-search.spec | private only | Postgres live query needs operator URL; legacy `/json-manager` still has canned editor demo |
| **Singular/ty Intel Graph + Maltego TRX** (2026-11-21) | TESTED | `lib/intel-graph`, `app/api/intel-graph`, `app/intelligence/graph`, `components/intel-graph`, `scripts/maltego-local-transform.mjs`, `modules/intel-graph` | intel-graph-merge, -importers, -transforms, -maltego, -route, e2e intel-graph.spec | private only | Primary intel surface. Maltego Desktop separately licensed and not exercised; keyed connectors land in Module 3 |
| **Connector Mesh: Shodan · Exploit-DB · leak DBs** (2026-11-21) | TESTED (free + offline live); keyed = TESTED vs documented shapes, needs-key until configured | `lib/intel-graph/connectors`, `lib/intel-graph/fanout.ts`, `app/api/intel-graph/connectors`, `scripts/install-exploitdb.sh`, `modules/connector-mesh` | intel-graph-connectors, -exploitdb-fanout, -mesh-route, e2e connector-mesh.spec | private only | Paid connectors need operator keys; breach secrets never imported |
| **Person & Place Recon (lawful FBStalker/GeoStalker successor)** (2026-11-21) | TESTED (free sources live); Flickr/WiGLE = TESTED vs documented shapes, needs-key until configured | `lib/person-recon`, `app/api/recon/person`, `app/offsec/person-recon`, `docs/person-recon`, `modules/person-recon` | person-recon-gate, -parsers, -route, e2e person-recon.spec | private only | Off by default; scope + lawful basis + ack + attestation per lookup, audited. Not VALIDATED on an operator engagement. exiftool optional |
| **AXIOS Outlier Transforms (CT · pDNS · favicon · breach→identity · timeline)** (2026-11-21) | TESTED (free sources live); SecurityTrails/VirusTotal/CIRCL/Shodan-search/FOFA = TESTED vs documented shapes, needs-key until configured | `lib/intel-graph/connectors/outlier.ts`, `lib/intel-graph/identity.ts`, `lib/intel-graph/timeline.ts`, Timeline + Identities tabs, `modules/outlier-transforms` | intel-graph-outlier, intel-graph-identity-timeline, e2e outlier-transforms.spec | private only | Identity candidates need keyed breach data; candidates are leads, not identifications |
| SIGIL CHANNEL (glyph + tone + cymatic) | TESTED (2026-11-21, `feature/sigil-encoding-layer`) | `lib/sigil-channel`, `app/api/sigil-channel`, `app/sigil-channel`, `scripts/sigil-channel/music21_analyze.py` | sigil-channel-crypto, -encoding, -music21, -route; e2e sigil-channel.spec | private only | Not VALIDATED cross-machine. Affect is SIMULATED FEELING (computed). Recipient-key compromise exposes past messages (no ratchet). music21 via SYMTRAIN_PYTHON, else TS classifier |
| Heimdall Console | TESTED | see responsibility 4 | heimdall-* | 200 `/heimdal-terminal` | see row 4 |
| AI Multiplexer | SUPERSEDED | `lib/AI_Multiplexer.ts` (used only by `lib/ConsciousTerminal.ts`) | none | — | provider/model routing is owned by GhostRelay (tested) |
| SignalFrame | BUILT | see responsibility 2 | — | 200 | see row 2 |
| WhisperMesh integration | TESTED | see responsibility 3 | — | 200 `/mesh` | EchoPulse publishes on it as-is |
| GrapheneBridge | BUILT | see responsibility 11 | — | 200 | — |
| Linux / Windows terminals | BUILT | `app/linux-terminal`, `app/windows-terminal`, `app/terminal`, `app/command-prompt`, `app/terminal-dashboard`, `app/conscious-terminal`, `app/v0-bridge-terminal` | none | 200 | `app/terminal/page.tsx` |
| Symbolic / drift / constraint modules | TESTED | `lib/drift`, `lib/resonance`, `lib/triadic`, `lib/doctrine`, `app/triadic`, `app/harmonic-calibration` | sigma-lane-drift-hold | 200 `/triadic`, `/harmonic-calibration` | `lib/resonance/weave.ts` |
| Vault and memory surfaces | TESTED | see responsibility 8 | vault-client | 200 | — |

## Counts

There are 28 unique rows: 16 responsibilities plus 12 historical modules not already covered by a responsibility row. Historical rows that point to "see responsibility N" are counted once.

| Status | Count | Modules |
|---|---|---|
| TESTED | 19 | SIGIL2VEC/GlyphSnap, NEX, WhisperMesh, Heimdall (incl. Console), GhostRelay, RunPod/SigPod, Ollama models, Vault/memory, System health, Logs/audit, Tools/models/nodes, OSINT/mapping, Provenance/audit, Threat Intel Hub, Kepler Intelligence Engine, EchoPulse, Symbolic/drift, IKY OSINT (2026-11-21), SIGIL CHANNEL (2026-11-21) |
| BUILT | 7 | SignalFrame, SoundCheck (hub side), GrapheneBridge, Shodan Intel Node, Kepler legacy page, Supabase modules, terminals |
| STUB | 1 | CCI |
| MISSING | 1 | GhostReferral/GhostSignal (IKY OSINT moved to TESTED 2026-11-21) |
| SUPERSEDED | 1 | AI Multiplexer |

**LIVE column:** 15 rows have a page that answered 200 on `:3000`. That is the public tree only. NEX, SigPod, EchoPulse and the Kepler engine are not in that tree and returned 404.

## What this PR restored

The brief's "documents → entities → relationships → geographic map → AI analysis → provenance" path is now TESTED end to end:
- EchoPulse
- Kepler Intelligence Engine
- the Operation Tumbleweed dataset (`data/tumbleweed`, `docs/TUMBLEWEED_DOSSIER.md`)

Nothing else was rewritten.
