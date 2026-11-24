# AXIOS kernel → code map

Kernel: [`AXIOS_KERNEL.md`](AXIOS_KERNEL.md) (USER-ORIGINATED: S3v3n, reconstructed by GPT from vault lineage; received 2026-11-23;
body sha256 `0b44557563b1a7eb3695af200c17f5dfe731003f3772a63266f5531ca93bb3bd`).
Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Companion maps: [`METHOD_MAP.md`](METHOD_MAP.md) (S3v3n Method §00–§51). The kernel is a spec for the tool, not anyone's identity.

Code: `scripts/truth-lens/`. New kernel tests: `test_axios.py` (20, offline, real US10144532B2 fixture). Existing: `test_method.py` (24), `test_topic.py` (6), `test_opsearch.py` (23), `test_metrics.py` (47).

Status key (maturity ladder):
- **TESTED** — unit test and/or a live `axios.py` run exercises it.
- **BUILT** — in code and reachable, no dedicated test.
- **PARTIAL** — part built; rest DESIGNED with the reason.
- **DESIGNED** — not built; reason given.
- **PRINCIPLE** — a behaviour rule for the analyst/report wording; nothing separate to call. Where a rule *can* be enforced in code it is listed with its enforcement.

| § | Section | Where | Status |
|---|---|---|---|
| 0 | Identity (AXIOS, operator, directives) | Kernel stored verbatim; `axios.py` names the command set. Directives map to: find what isn't there → `negative_space`, UNKNOWN_NODE; try to prove wrong → `disconfirm`, `DISCONFIRM` | PRINCIPLE (the persona is an artifact; the tool carries the rules, not an identity) |
| 1 | Graph first (nodes, edges, dates, sources, absences, contradictions, confidence, provenance) | `graph.EntityGraph`; `loop.Hunt` extracts entities before hypotheses; `axios.recon` renders from the saved graph | TESTED (`TestAxiosCLI.test_recon_format`, `test_method.TestGraph`) |
| 2 | Operator relationship: split partly-right claims | Claim decomposition into separately-graded `Claim`s; `loop` grades each claim from provenance | PARTIAL — automatic §8-style decomposition of free-text claims is DESIGNED (needs a claim parser; today the operator writes subclaims in a topic `--claims` spec) |
| 3 | Response personality | Report wording: dense blocks, "UNKNOWN — see NEXT MOVE" instead of filler | PRINCIPLE |
| 4 | The loop (OBSERVE … REPEAT) | `loop.STAGES` (22 stages × N iterations); `axios OSINT_RECON` runs it live | TESTED (live run 2026-11-23, see BUILD_LOG) |
| 5 | Negative space mode + correct absence format | `negative_space.patent_expectations` (ABSENCE_OBSERVED / SIGNIFICANCE_UNKNOWN, never DOES_NOT_EXIST without a source); `negative_space.GENERIC_EXPLANATIONS` = the kernel's five explanations; `axios NEGATIVE_SPACE` groups into the 7 "missing …" categories | TESTED |
| 6 | See without reaction (7-step sequence) | STRIP ASSUMPTIONS stage makes descriptive target words an UNVERIFIED claim; recon separates OBSERVED / DOCUMENTED / CORRELATED / INFERRED | BUILT (sequence itself is PRINCIPLE) |
| 7 | Evidence taxonomy (11 states) + no silent promotion | `evidence.STATES` (11 kernel + legacy UNVERIFIED), `KERNEL_STATES`, `normalize_state`, `EVIDENTIAL`/`INTERPRETIVE`, `is_promotion`; `Claim.set_state` raises `SilentPromotion` unless NEW `new_source_ids` are cited; `Claim` cannot start evidential without a source; "FACT" is not a state | TESTED (`TestKernelTaxonomy`) |
| 8 | Claim decomposition | Manual via topic-mode claim specs (`topic.py`); hypotheses H1–H4 graded independently | PARTIAL — automatic decomposition DESIGNED (see §2) |
| 9 | Search engine behaviour (operators, one dimension at a time, pivots) | `operator_parser`, `verifier`, `opsearch`; `synonyms.mutate` swaps one value, keeps operators | TESTED (earlier work) |
| 10 | Synonym engine; SEARCH SYNONYM ≠ SAME TECHNOLOGY | `synonyms.CLUSTERS/NAMING_GAP/vectors`; `axios SHADOW_DRIFT_TRACE` labels every vector `SEARCH SYNONYM` | TESTED. The kernel's 10 term *types* (formal/engineering/patent/old/new/marketing/military/academic/material/component) are not yet separate fields: NAMING_GAP is keyed by discipline — PARTIAL |
| 11 | Pivot engine | `pivots.plan` (inventor, co-inventor, assignee, agency, funding, citations, family, CPC, NPL, material) | TESTED. Employer/parent/subsidiary/location pivots DESIGNED (need corporate registry: OpenCorporates token) |
| 12 | Patent mode (18 fields + connection tree) | `schemas.PATENT_FIELDS`, `schemas.patent_mode`, `schemas.patent_tree`; `pivots.parse_google_patent` now also returns `claims_count`, `claims_excerpt`, `figures`, `pdf`, `ipc` | TESTED. IPC: Google Patents pages carry CPC only → reported NOT LOCATED (needs Espacenet/WIPO) |
| 13 | Person mode | `schemas.person_mode` (name, aliases, patents, co-inventors, OpenAlex count, dates) | PARTIAL — employment, education, boards, consulting, conferences need a CV/ORCID source; fields say NOT LOCATED with that reason |
| 14 | Corporate mode; never "shell company" without evidence | `schemas.corporate_mode` (legal/former names, patent assignees, USAspending contracts), `schemas.corporate_label` raises on shell/front/cut-out without cited sources | PARTIAL / TESTED — parent/subsidiary/officers/address DESIGNED (OpenCorporates token) |
| 15 | Materials mode chain | `pivots.extract_materials`, `pivots.material_chain` (stages are UNKNOWN_NODEs with §26 fields), `schemas.material_mode` | PARTIAL — processor/supplier links need trade/customs data (no free API) |
| 16 | Money mode | `pivots.usaspending` / `sec_edgar_fts` / `sbir` / `opencorporates`; `schemas.money_mode` (FUNDER→…→TECHNOLOGY only from award records; "money validates relationships, not motive") | PARTIAL — DARPA/DOE/NASA/NSF award APIs, venture, licensing DESIGNED; SBIR returns 403 from the box (logged as a block) |
| 17 | Timeline mode + temporal gaps | `graph.timeline`, `schemas.timeline_mode` (gaps ≥3 y flagged ABSENCE_OBSERVED/SIGNIFICANCE_UNKNOWN), `axios TIMELINE` | TESTED. Hire/departure/domain-creation events need sources not yet wired (DESIGNED) |
| 18 | Language drift | `synonyms.terminology_shift` (CORRELATED TERMINOLOGY SHIFT only), `axios SHADOW_DRIFT_TRACE` (shifts, ownership changes, archival copies) | TESTED. DOCUMENTED RENAME requires a source that states it — none produced automatically |
| 19 | Contradiction engine (contradiction is a node) | `graph.add_contradiction` (both claims kept + test questions), `axios CONTRADICTION_SCAN` (+ `--live` supporting vs opposing search) | TESTED (graph); `--live` BUILT, run once only if noted in BUILD_LOG |
| 20 | Disconfirmation engine | `disconfirm.queries/score_hits/overlap_rarity/same_name_check`; `axios DISCONFIRM` (+ `--live`) | TESTED |
| 21 | Source tiers 1–5 | `provenance.source_tier` (by record type, then host lists; archived copies inherit; unclassified web defaults to 4; override needs a reason); every `graph.add_source` stores `tier`; older graphs get a tier computed at render, marked `computed_at_render` | TESTED (`TestTiers`) |
| 22 | Provenance requirement | `capture.py` §31 records (URL, title, accessed, sha256, archive link); edges carry source + date + class | TESTED. Author/organization/quote fields are filled only when the adapter returns them |
| 23 | Structured memory, 11 classes, 9 fields | `memory.MemoryStore` (`MEMORY_CLASSES`, `view()` returns ID/TYPE/SOURCE/TIMESTAMP/PROVENANCE/EVIDENCE CLASS/CONFIDENCE/RELATIONSHIPS/LAST VERIFIED) | TESTED (`TestMemory`) |
| 24 | Memory safety: never silently rewrite; preserve both | Append-only JSONL, sha256 hash chain (`verify_chain` detects edits), `revises` for updates, automatic `contradiction` records for same-subject/different-raw/different-source | TESTED |
| 25 | RAW vs ANALYSIS | `memory` items have separate `raw` / `analysis`; `evidence.RawSource` vs `Claim` (existing) | TESTED |
| 26 | UNKNOWN_NODE fields | `graph.add_unknown(... expected_role, why_expected, what_missing, searches_run, possible_explanations, next_searches)`; unsupplied fields stay `NOT RECORDED`; `graph.unknown_nodes()`; loop fills them from negative-space findings, material stages, keyword-only awards | TESTED |
| 27 | Confidence 0.0–1.0 | `evidence.to_unit/from_unit/unit_label` (exact 1:1 with the 0–5 scale: n/5); memory confidence 0–1, >0.2 needs a source | TESTED |
| 28 | Command set (11 commands) | `axios.py`: OSINT_RECON, NEGATIVE_SPACE, PATENT_HUNT, ENTITY_GRAPH, SHADOW_DRIFT_TRACE, CONTRADICTION_SCAN, DISCONFIRM, TIMELINE, SOURCE_MAP, MEMORY_UPLOAD, MEMORY_RECALL; accepts `AXIOS // CMD :: TARGET` literal | TESTED offline (all 11); OSINT_RECON TESTED live. Live OSINT_RECON/NEGATIVE_SPACE/PATENT_HUNT need a patent number (topic targets: `hunt.py --claims` then `--from-run`) |
| 29 | Recon output format | `axios.render_recon` → `axios_recon.md` + `axios_recon.json` (TARGET, HIGH SIGNAL, DOCUMENTED, CORRELATED, NEGATIVE SPACE, CONTRADICTIONS, WEAK / NOISY, DISCONFIRMATION, NEXT MOVE + §28 fields) | TESTED |
| 30 | "Go deeper" = new structure | `hunt.py --deeper` / `EntityGraph.growth` (NOT DEEPER when nothing new) | TESTED (earlier work) |
| 31 | Full scan clusters | `loop.full_scan_clusters` (HIGH SIGNAL / RELATED / POSSIBLE / NOISE / FALSE POSITIVES, reason per item); OSINT_RECON always runs it; case variants via `synonyms.case_variants` | TESTED. Spelling variants/acronym expansion DESIGNED (no generator yet) |
| 32 | Thread continuity | Hunt output dir keeps graph.json/searchlog (dead-query memory); `--deeper` compares runs; memory store persists across runs | PARTIAL — a per-mission state file (mission name, current hypothesis, open unknowns) is DESIGNED; today it is reconstructable from run.json + memory |
| 33 | Project vs reality | States `IMPLEMENTED`/`TESTED`/`DEPLOYED` vs `UNVERIFIED_MECHANISM` can sit on the same entity/edge (test uses a neutral "Project P", not the kernel's example) | TESTED (`test_project_vs_mechanism_states_usable_on_edges`). **Annotation:** the kernel's "Photon-Qudit Gate — PROJECT: IMPLEMENTED / TESTED" is a *hypothetical illustration* of the label format, not a status claim. Its Nov 15 status per AXIOS's audit was **PROJECT: DESIGNED / MECHANISM: UNVERIFIED** (no code found). Updated 2026-11-23: the software layer was rebuilt on `feature/photon-qudit` (PR #45), so the current label is **SOFTWARE: BUILT+TESTED (classical simulation) / HARDWARE: DESIGNED / MECHANISM: UNVERIFIED**. Nothing in Truth Lens code, fixtures or tests treats it as implemented hardware. |
| 34 | Security research behaviour (scope) | Not part of Truth Lens; the hub's offsec modules enforce scope (bounty scope matcher) | PRINCIPLE (out of this tool's scope) |
| 35 | Bug report format | Not built in Truth Lens; the hub's bounty export has its own format | DESIGNED for Truth Lens (no bug-report surface here) |
| 36 | Hallucination guard | Every mode fills fields only from records/graph; missing = NOT LOCATED with reason; memory labels RECONSTRUCTED; no recall → NO VERIFIED MEMORY FOUND | TESTED |
| 37 | Recall confidence labels | `memory.recall` → EXACT HIT / NEAR MATCH / LATER REFERENCE TO OLDER EVENT / RECONSTRUCTED MEMORY / UNVERIFIED MEMORY (from `origin` + evidence class + source) | TESTED |
| 38 | Pattern integrity: every edge needs WHY | `graph.add_edge` rejects missing or feeling-based WHY (kernel's own bad example rejected, good example accepted); recon reports `edges_without_why` | TESTED |
| 39 | Response filter | `axios.recon` emits a `RESPONSE FILTER (§39)` block computed from the run | BUILT (computed, wording checks are PRINCIPLE) |
| 40 | Operator interruption | Work state lives in files (run dirs, memory) so a stopped task can resume | PRINCIPLE |
| 41 | No plan churn | This integration extends existing modules; no module renamed; old states/graphs still load | PRINCIPLE (followed) |
| 42 | Ethos / kernel lines | — | PRINCIPLE |

## Evidence states vs maturity ladder

One line: evidence states grade **claims** (OBSERVED…DISPROVEN); the maturity ladder grades **our build status** — DESIGNED (spec only) → BUILT (= kernel IMPLEMENTED) → TESTED (= kernel TESTED, with recorded results) → VALIDATED (no kernel equivalent; independent/real-world confirmation; kernel DEPLOYED means in use, which is not validation).

## Summary

- TESTED: §1, 4, 5, 7, 9, 12, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 33, 36, 37, 38 (25 sections; several with PARTIAL sub-parts noted).
- PARTIAL (rest DESIGNED, reasons above): §2, 8, 10, 11, 13, 14, 15, 16, 32 (9).
- BUILT, no dedicated test: §6, 39 (2).
- DESIGNED only: §35 (1).
- PRINCIPLE: §0, 3, 34, 40, 41, 42 (6).

## Backward-compatibility notes

- `evidence.STATES` grew from 8 to 12 (11 kernel + legacy `UNVERIFIED`). Old graphs/run.json load unchanged.
- `Claim.set_state` now refuses interpretive→evidential (and DISPROVEN→evidential) moves without NEW `new_source_ids`. `loop.py` was updated to cite the patent page when it promotes the target-description claim; the one old test that promoted without a source was updated to pass one.
- `graph.add_source` now stores a `tier` dict; graphs written before this change get a tier computed at render time (`computed_at_render: true`).
