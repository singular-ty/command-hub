# Kepler Intelligence Engine

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

The engine turns datasets into an entity graph that the existing `components/maps/kepler-module.tsx` renders. Every entity carries per-mention provenance and an evidence class.

```
CSV / GeoJSON / JSON ─▶ validate ─▶ records + citations ─▶ rules extraction (+ optional local Ollama, INFERRED)
  ─▶ normalize / dedupe (canonical keys, aliases) ─▶ relationships ─▶ geocode (data coords or offline gazetteer)
  ─▶ server store + IndexedDB cache ─▶ Kepler datasets ─▶ AXIOS / Heimdall job (compute fabric)
```

## Maturity

| Stage | Code | Maturity | Evidence |
|---|---|---|---|
| Ingest + validation (duplicate/missing headers, empty, ragged rows, out-of-range coordinates) | `lib/kepler-engine/ingest.ts` | **TESTED** | `kepler-engine-ingest` (4) |
| Rules extraction: patents, organizations (lexicon, suffix, acronym), technology, programs, titled persons, locations | `extract-rules.ts`, `lexicon.ts` | **TESTED** | `kepler-engine-extract` (13) |
| Local-model extraction (Ollama, grounded: names must appear verbatim in the source text) | `extract-llm.ts` | **TESTED** (injected) / **LIVE-TESTED** when Ollama is reachable | qwen2.5:0.5b run on this box: 3 kept, 0 dropped |
| Normalize / dedupe (suffix stripping, alias map, strongest evidence wins) | `normalize.ts` | **TESTED** | |
| Relationships: `documented-relation` (columns), `mentions` (record subject), `co-mentioned` (CORRELATED, candidate) | `relationships.ts` | **TESTED** | |
| Heimdall correlation: alias groups, repeated locations, temporal overlap, ranked candidates | `relationships.ts heimdallCorrelate` | **TESTED** | |
| Geocoding: data coordinates, or the offline GeoNames gazetteer (12 852 places) | `geocode.ts`, `gazetteer/` | **TESTED** | qualified/unique match → DOCUMENTED; ambiguous → INFERRED; countries/states are never placed |
| Kepler datasets (nodes + edges; `confidence: null`, `threat_level: "unrated"`) | `kepler-format.ts` | **TESTED** | |
| Server store (`local-data/kepler-engine`) | `store.ts` | **TESTED** | |
| IndexedDB cache `CommandHubKeplerEngine` (graphs, entities, relationships, mapState; re-linking) | `idb-cache.ts` | **TESTED** (fake-indexeddb + Chromium) | e2e: cache note after load and `last cached graph … (685 entities)` after reload |
| AXIOS / Heimdall hand-off (artifact + `kepler.entity-analysis.*` job, local only) | `handoff.ts` | **TESTED** | output stored as INFERRED; with no model the job is marked failed with the reason |
| API `/api/kepler-engine` (fail-closed auth) | `app/api/kepler-engine/route.ts` | **TESTED** | `echopulse-kepler-routes` (3 Kepler cases) |
| Page `/intelligence/kepler/engine` | `app/intelligence/kepler/engine/page.tsx` | **TESTED** (browser) | e2e loads Tumbleweed: 685 entities, 633 relationships, corpus mention counts, no OBSERVED badge |

## Evidence classes

| Class | Meaning here | Edge style |
|---|---|---|
| OBSERVED | Computed from an ingested artifact (EchoPulse) | solid |
| DOCUMENTED | Stated in a source (a dataset column, a website page, a vault message) | solid, thin |
| CORRELATED | Computed co-occurrence. Always a **candidate**, never a fact | dashed |
| INFERRED | Model output or an ambiguous gazetteer pick | dotted, badge |
| HYPOTHESIS | Operator conjecture | hidden by default |

Confidence values stay `null` unless a method computes them. Extraction method and evidence class are recorded on every mention.

## Gazetteer

Built offline from GeoNames (CC BY 4.0) by `scripts/kepler/build_gazetteer.py`. Source hashes are in `lib/kepler-engine/gazetteer/SOURCE.md`. No online geocoder is called.

## Local model

`chooseTextModel` skips vision and embedding tags, and `KEPLER_OLLAMA_MODEL` overrides it. Calls go through `@/lib/llm` with provider `ollama` and `strictProvider`, so a request never falls through to a cloud provider. A name the model returns that does not appear verbatim in the source is dropped and counted.

## Not yet testable

| Item | Why | Requirements |
|---|---|---|
| Visible map paint in a browser | MapLibre basemap/points did not paint in headless Chromium: the hub CSP `worker-src 'self'` blocks MapLibre's blob worker (pre-existing; affects the legacy Kepler page too, CSP not changed here). The surface still reports the computed point count (89 PTS). | Operator decision to allow `blob:` workers in the CSP, then a screenshot assertion on painted points |
| Larger local models for extraction quality | Only 0.5B text model installed | Pull a larger instruct model, compare grounded keep/drop rates on the same records |
| Mapbox layer | Needs a `pk.` token in env; the OSM/tactical fallbacks are used without one | Operator-provided token |
