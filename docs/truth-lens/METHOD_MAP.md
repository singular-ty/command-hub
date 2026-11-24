# S3v3n Method → code map

Method: [`S3V3N_METHOD.md`](S3V3N_METHOD.md) (USER-ORIGINATED). Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

All code is in `scripts/truth-lens/`. Tests are in `test_method.py` (offline, real fixture
`fixtures/google_patents_US10144532B2_2026-11-23.html.gz`) plus the earlier `test_opsearch.py` / `test_metrics.py`.

Status key:
- **TESTED**: there is a unit test and/or a live run of `hunt.py`.
- **IMPLEMENTED**: the code is in the loop, but the behaviour has no dedicated unit test.
- **PARTIAL**: part of the section is in code; the rest is PLANNED.
- **PLANNED**: not built yet; the reason is given.
- **PRINCIPLE**: a behavioural rule the code follows; there is nothing separate to call.

| § | Section | Where | Status |
|---|---|---|---|
| 00 | Do not bullshit me | `evidence.STATES`; every report line cites a source; nothing is fabricated; untested branches say NOT YET TESTED | TESTED (`TestEvidence`, `TestLoopOffline` checks that H1 stays HYPOTHESIS when the search goes unanswered) |
| 01 | See without reaction | `loop.Hunt.run` STRIP ASSUMPTIONS: the descriptive words in the target become an UNVERIFIED claim until a primary source states them | IMPLEMENTED |
| 02 | Principle of absence / UNKNOWN NODE | `graph.EntityGraph.add_unknown`; `pivots.material_chain` leaves the unknown stages as UNKNOWN NODES; negative-space findings attach UNKNOWN NODES | TESTED |
| 03 | Negative space | `negative_space.patent_expectations` | TESTED |
| 04 | Search for structure | `graph.EntityGraph` (graph first); `loop` extracts entities before it writes any hypothesis | TESTED |
| 05 | Google operators | `operator_parser`, `verifier`, `opsearch` (earlier work); `synonyms.mutate` keeps the operators and swaps the values | TESTED |
| 06 | Synonym attack | `synonyms.CLUSTERS` (USER lists, verbatim), `vectors`, `tree` | TESTED |
| 07 | Pivot like a bastard | `pivots.plan` (inventor / co-inventor / assignee / agency / funding / citations / family / CPC / NPL / material) | TESTED |
| 08 | Follow people | Inventor pivot (patents.google.com search, then fetch); OpenAlex name count | PARTIAL. Education, employment, conferences and co-authors are not parsed yet: they need a CV/ORCID source |
| 09 | Patent graph | `pivots.parse_google_patent`: family, citations, cited-by, family-to-family, CPC, legal events, assignment | TESTED. Continuation/divisional typing is PLANNED (needs USPTO Patent Center or PatentsView, which is unreachable from the box) |
| 10 | Follow materials | `pivots.extract_materials`, `material_chain` (stages after PATENT are UNKNOWN NODES) | PARTIAL. Mine → processor → supplier links need trade or customs data that has no free API |
| 11 | Follow money | `pivots.usaspending` (live OK), `sec_edgar_fts` (live OK; needs `SEC_CONTACT_EMAIL`), `sbir` (HTTP 403 from the box, logged as blocked), `opencorporates` (needs `OPENCORPORATES_API_TOKEN`) | PARTIAL. Grants.gov and SAM.gov are PLANNED (SAM needs an API key) |
| 12 | Follow time | `EntityGraph.timeline` | TESTED |
| 13 | Language drift | `synonyms.terminology_shift`: CORRELATED TERMINOLOGY SHIFT when ≥2 anchors (inventor, assignee variant, CPC, material) are shared and the title changes; never CONFIRMED SAME PROGRAM | TESTED |
| 14 | Cross-reference / one source chain | `provenance.chains`, `independent_counts` | TESTED |
| 15 | Contradiction trees | `EntityGraph.add_contradiction` with the §15 questions; `loop` raises a contradiction automatically when the stated expiry differs from the recorded lapse | TESTED |
| 16 | Source vs interpretation | `evidence.RawSource` (frozen, sha256) vs `evidence.Claim`; `Ledger` keeps both layers apart | TESTED |
| 17 | Evidence states | `evidence.STATES` + ABSENCE_OBSERVED / SIGNIFICANCE_UNKNOWN | TESTED |
| 18 | Confidence from the bottom up | `evidence.grade` (0–5, from independent chains) | TESTED |
| 19 | Disconfirmation mode | `disconfirm.queries` (the §19 list), `score_hits`; run on every iteration | TESTED + live |
| 20 | Not only the weird word | `synonyms.BORING_TERMS` (AUTHORED) in `tree()` | PARTIAL. Boring-term queries are not yet sent automatically by the loop (query budget) |
| 21 | Old names / shells / subsidiaries | Original vs current assignee, assignment events, `disconfirm.same_org` naming variants | PARTIAL. Corporate registry lookups need an OpenCorporates token |
| 22 | Inventor pivot | `loop` iteration 2: `"<inventor>" site:patents.google.com`, then up to 3 fetches | TESTED (offline path) + live |
| 23 | Citation pivot | Forward citations, family and family-to-family fetched within the budget | TESTED + live. NPL → paper lookup is only queued as a NEXT PIVOT (PLANNED to execute through OpenAlex) |
| 24 | "What isn't there?" mode | `hunt.py --absence`; NEGATIVE SPACE FINDINGS are kept separate in `negative_space.json` | TESTED |
| 25 | Can't find ≠ doesn't exist | `evidence.absence_finding`: NOT_LOCATED_IN_CURRENT_SEARCH unless an establishing source exists | TESTED |
| 26 | Search log | `searchlog.SearchLog` (append-only JSONL, dead-query memory, REPEAT DEAD END) | TESTED |
| 27 | Entity cards | `EntityGraph.card` (10 entity types), saved in `graph.json` under `cards` | TESTED |
| 28 | Graph first, story second | The report is generated from the graph, and hypotheses come after extraction | IMPLEMENTED |
| 29 | Do not overfit | `disconfirm.overlap_rarity` (baseline share), `same_name_check` (affiliation variants grouped) | TESTED |
| 30 | Source quality | `provenance.quality` (PRIMARY / STRONG_SECONDARY / WEAKER) | TESTED |
| 31 | Archive before it disappears | `capture.capture` (URL, title, accessed, sha256, raw bytes, nearest Wayback, notes) | TESTED. Screenshot/PDF capture is PLANNED (needs a headless browser; the box browser is not driven from Shell) |
| 32 | The S3v3n loop | `loop.Hunt.run` (all 22 stages, logged per iteration) | TESTED (offline) + live |
| 33 | "Go deeper" | Growth per iteration; `--deeper` compares against the previous `graph.json`; prints NOT DEEPER if nothing grew. UNKNOWN NODES don't count as growth | TESTED |
| 34 | "Full scan" | `Hunt.full_scan_clusters` (HIGH SIGNAL / RELATED / POSSIBLE / NOISE / FALSE POSITIVES, with a reason for each) | PARTIAL. Clustering is TESTED live; sending the case-variant and foreign-language queries is PLANNED (`synonyms.case_variants` exists) |
| 35 | Output format | `Hunt.report` | TESTED |
| 36 | Don't flatten uncertainty | A separate §36 block in the report | TESTED |
| 37 | Truth doesn't need protection | Disconfirmation runs on every iteration | PRINCIPLE / IMPLEMENTED |
| 38 | Look where others don't | CPC classification pivots and NPL pivots are queued | PARTIAL |
| 39 | Recursive search | Iterations + mutated operator variants | PARTIAL. Pulling new terms out of results for the next round is PLANNED |
| 40 | Data clusterfuck | Branches (`EntityGraph.branches`), with only real edges crossing between them (`cross_branch_edges`) | TESTED |
| 41 | The map | `add_edge` rejects any edge missing a why, a source in the raw layer, a date or a valid evidence class; vague "feels related" whys are rejected too | TESTED |
| 42 | Naming gap | `synonyms.NAMING_GAP` (AUTHORED), `disconfirm.same_org` / `org_groups` (catches the real "Nary" typo variant) | TESTED |
| 43 | Ownership gap | Original vs current assignee, plus AS assignment events | IMPLEMENTED. Registry or parent lookup is PLANNED (needs an OpenCorporates token) |
| 44 | Temporal gap | `negative_space` gap check (≥3 years between recorded events) | TESTED |
| 45 | Citation gap | `negative_space` checks for cites / cited-by | TESTED |
| 46 | Corporate language | `synonyms.CLUSTERS["corporate_language"]` (USER §46) | PARTIAL. Not yet queried automatically |
| 47 | Old internet | Wayback `cache_lookup` per page, Wayback `id_` fallback for patent pages, local capture as a last resort (labelled) | IMPLEMENTED + live. Common Crawl is unreachable from the box (TLS reset) |
| 48 | Keep me honest | The report tags every non-documented hypothesis with "S3v3n: that connection is currently …, not documented." | IMPLEMENTED |
| 49 | Not to be me | Behavioural | PRINCIPLE |
| 50 | Core truth protocol | The loop's questions map onto the stages above | PRINCIPLE |
| 51 | Final instruction | Behavioural | PRINCIPLE |

Usage:

    SEARXNG_URL=http://127.0.0.1:8888 SEC_CONTACT_EMAIL=<contact> \
      python3 hunt.py "US10144532B2 inertial mass reduction craft" --iterations 2 --absence [--deeper] [--full-scan] [--out DIR]

Outputs: `report.md` (§35 + §36), `graph.json` (nodes, edges, sources, contradictions, rejected edges, timeline,
cards), `negative_space.json`, `searchlog.jsonl` (append-only), `captures.json` + `raw/`, `run.json` (stages, claims,
hypotheses, disconfirmation, money, pending pivots, budgets).

Legal / white-hat: robots.txt is checked before every live fetch. robots.txt returning 5xx counts as a refusal.
The tool uses an honest UA, per-host gaps and Retry-After. A block is logged as data and then falls back to the archive
(never retried under another identity). There is no captcha solving and no fingerprint spoofing.
