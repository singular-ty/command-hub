# Operation Tumbleweed — dossier

Research operation by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

This dossier explains what was built into the hub, where it came from, and how sure each part is. The dataset is `data/tumbleweed/`. It loads in the hub through `GET /api/kepler-engine?action=tumbleweed`, or the **Load Operation Tumbleweed** button on `/intelligence/kepler/engine`.

## Evidence policy

- Every entity and stated relationship is **DOCUMENTED**: it was stated in one of the operation's sources. Nothing here is **OBSERVED**; the hub has not measured any of these claims.
- Every row has `claim_status = unverified`. A DOCUMENTED claim means *a source says so*, not *it is true*.
- Co-mention edges are **CORRELATED candidates**. Two names appearing in the same message or page is a lead, not a link.
- Model output, if added later, is **INFERRED**. Operator conjecture is **HYPOTHESIS**.
- Physical and quantum claims in the sources stay **HYPOTHESIS** unless independently measured.
- Places get coordinates only from the offline GeoNames gazetteer, by a qualified match ("San Jose, California") or a unique match. Countries and states (Cayman Islands, Delaware, …) are never given a point. Their scope is recorded instead.
- No confidence scores are given.
- The material is treated as research-operation sources and claims with provenance. It is not labeled lore, myth, or fiction.
- Contested wording is annotated, not rewritten: **Axiom** is a contested alias for AXIOS; **Shadow Veil** is contested wording for Shadow Reclamation.

## `operation-tumbleweed.csv`

**Not found.** It was searched for across the box, the OneDrive vault, the ChatGPT vault and the v0 harvest. The vault only mentions it as an example filename for a Kepler import: conversation 68841028 "Thread export formats" (2025-07-26), and v0 chat 6TIAnDlDHh5. The corpus below was built from the operation's own sources instead.

## Lineage

| Date | Source | What it shows |
|---|---|---|
| 2024-10-13 | vault 670c0a85 "Operation Tumbleweed SITREP" | The operation's first SITREP |
| 2024-10-13 → 2024-10-23 | vault 670c4e0e, 670f2398, 670f4444, 670ff7a8, 670ffd19, 6711525a, 6717df8d | Research threads: contractors, financial analysis, the truth map, report merges |
| Oct 2024 | OneDrive `Desktop/WEB-DEV/Web-Dev-Current-Projects/Operation-Tumbleweed` | The operation website: `index.html`, 45 pages, css/js/images |
| 2024-11-11 | vault 6731ab12 "Antigravity Aerospace Applications Summary" | Propulsion and patents research |
| 2025-04-25 | vault 680b1eec "Command Hub Ops Framework" | Tumbleweed listed as an active op in the first Command Hub module structure, alongside EchoPulse |
| 2025-04-25 | vault 680b33ec "Consent Timeline Logs" | Archive reference **BLACK PINE // OPERATION TUMBLEWEED // LOCKFILE_711_ARCHIVE_PROOFCHAIN**: the "Tumbleweed Legacy Thread" kept as a sealed archive |
| 2025-07-25 / 26 | v0 6TIAnDlDHh5; vault 68841028 | Kepler import design; `operation-tumbleweed.csv` named as an export target |
| 2025-10-20 | vault 68f5b478 "Tumbleweed codebox merge" | Code and research merge (571 records) |
| 2026-09-23 04:49 | OneDrive `raw/Data-Dumps_OperationTumbleweed.zip` (sha256 `89bb5072116bb8eb1fd39c134e61c44091962ced030b3d58460d431c48f6ffce`) | Pack of the six Data-Dumps text files. The zip stores that timestamp; the timezone is not specified. |
| 2026-11-15 | first corpus PR | Corpus built into the Kepler Intelligence Engine from the website, research documents and vault conversations (5 560 records, 121 sources) |
| 2026-11-21 11:08 EST | this ingest | `Data-Dumps_OperationTumbleweed` scrubbed and ingested from copies; originals left byte-identical |

## Sources used

127 sources and 5 882 records went in. The full list, with hashes, is `data/tumbleweed/tumbleweed-sources.csv`. The prior box-local export (website + docs + vault) is unchanged: sha256 `ec3cb5287ccd1c378812cf68c981916d6ac9efbf5b8b4ff406cb0c9578372a0c`, 5 560 records, 121 sources. The combined gitignored export is sha256 `153a409735798c5dc0c6c59142890d08c85d286ac8036d65516cea0dea74bb24`.

| Kind | Count | Notes |
|---|---|---|
| Website pages | 34 with text | 12 pages are **0-byte stubs** and hold nothing: advanced-materials, antigravity-and-propulsion-systems, directed-energy-weapons-dews, extraterrestrial-technology-reverse-engineering, hypersonic-and-stealth-technologies, lockheed-martin-skunk-works, majestic-12-re-programs, nanotechnology-for-energy-storage, notable-scientists-engineers, project-thor, special-access-programs-and-black-budget-projects, zodiac-program |
| Research documents | 28 (694 chunks) | OneDrive `Desktop/tumble-weed` and `Tumbleweed-structured` |
| Vault conversations | 59 (2 650 messages) | The core threads above, plus every conversation that mentions "tumbleweed". The Jerry and Gemini profiles are excluded |
| Data dumps | 6 files (322 unique records) | OneDrive `raw/Data-Dumps_OperationTumbleweed` (also `extracted/` and `organized/ops_dumps/`). See below. |

- **Raw text is not committed.** The box-local export `tumbleweed-sources.json` stays on the box. The repo holds structured fields, citations, counts and sha256s only.
- **Credential-looking lines:** 31 lines were dropped from the prior website/docs/vault export. The dump ingest redacted 0 credential spans (no values recorded). 1 line matched the older loose `secret:` assignment regex and was left in place because the right-hand side is ordinary prose, not a credential.
- **Data-Dumps ingest (2026-11-21 11:08 EST):** copies of the six files plus the zip were hashed against the locked sums in `data/tumbleweed/DUMP_SHA256SUMS`. All six files are UTF-8 with CRLF (normalized in memory only). 7 382 substantial paragraphs were duplicates of the prior corpus or of an earlier dump file and were skipped; 737 unique paragraphs (322 records) were kept. No reliable document-level dates were present (only placeholders such as `[Insert Date]`); the zip pack timestamp is recorded as provenance of the files, not of the claims. 57 kept records carry `Author: Christian`. "Axiom" appears 33 times and is annotated as a contested alias for AXIOS; the source text was not rewritten. "Shadow Veil" does not appear in the dumps. Full counts: `data/tumbleweed/DUMP_INGEST_REPORT.json`.
- **Originals intact:** sha256 of the vault zip and six files was recorded before work (2026-11-21 11:05 EST) and again after (2026-11-21 11:14 EST). Every digest matches. The originals were never written.

## Dataset

Built by `scripts/tumbleweed/export_sources.py` → `scripts/tumbleweed/ingest_dumps.py` → `scripts/tumbleweed/build-corpus.ts`, with rules extraction only. The build timestamp is pinned to 2026-11-21 11:00 EST so rebuilds are reproducible.

| File | Rows | Content |
|---|---|---|
| `tumbleweed-entities.csv` | 708 | technology 43, organization 165, program 137, location 151, patent 99, person 113. 95 are placed by the gazetteer |
| `tumbleweed-relations.csv` | 633 | 133 stated (`mentions` / documented) and the top 500 of 19 626 co-mention candidates |
| `tumbleweed-citations.csv` | 14 773 | entity → source, with mention counts |
| `tumbleweed-sources.csv` | 127 | source list with hashes and dates |
| `patent-registry-check.csv` | 99 | registry lookup per cited patent number in the entity graph |
| `dump-patent-registry-check.csv` | 50 | registry lookup per newly cited dump patent number (including numbers that did not enter the graph) |
| `DUMP_SHA256SUMS` | 7 | sha256 of the vault zip and six dump files |
| `DUMP_INGEST_REPORT.json` | — | ingest counts, original hashes, secret counts (no values), annotations, patent tally |
| `BUILD_MANIFEST.json` | — | counts, input hash, Heimdall summary |

### Most-cited entities (mentions / sources)

- **Programs:** Operation Tumbleweed (617/224), Majestic-12 (510/203), Project Aurora (410/170), TR-3B (241/99), Zodiac Program (230/91), Project Serpo (124/61), Project Omega (97/35), Project Thor (88/39)
- **Organizations:** Lockheed Martin (866/324), Northrop Grumman (689/274), Department of Energy (657/182), Skunk Works (623/221), Defense Advanced Research Projects Agency (609/136), Raytheon Technologies (603/253), Battelle Memorial Institute (601/219), Boeing (567/230)
- **Technology:** quantum (1159/296), directed energy (968/331), niobium (838/240), hypersonic (728/264), stealth (712/258), alloy (690/209), neural interface (627/170), electromagnetic (612/168)
- **Locations** (by records): Cayman Islands 473, Delaware 303, Switzerland 268, Nevada 207, Panama 184, Singapore 151, Luxembourg 130, British Virgin Islands 126, New Mexico 108. This is the shell-company and jurisdiction thread.
- **Persons:** Eric W. Davis (163/83), Harold Puthoff (150/81), Robert Bigelow (119/65).
  - Some high-count names (Alan Smith, Maria Gonzalez, Viktor Petrov, David Lee, Emily Davis) appear only in research documents and vault conversations from 2024-10-16 to 2024-12-21, never on the website.
  - They may be example names produced in the chats. Treat them as unverified until a source outside the conversations names them.
- **Dump-only single mentions to review:** Weyland-Yutani Corporation (1/1), Threat Program (1/1), and several single-mention places (Antarctica, Omaha, Pittsburgh, Prague, Zimbabwe, …). These came out of the unique dump paragraphs. They stay DOCUMENTED / unverified.

### Patent registry check

Every cited US patent number in the entity graph was looked up on Google Patents. The first 90 were checked on 2026-11-15 between 03:07 and 03:17 EST. The 9 patents added from the dumps were checked on 2026-11-21 between 11:10 and 11:14 EST. A further 41 dump-cited numbers that the rules extractor did not add to the graph were also checked (see `dump-patent-registry-check.csv`).

- **In the entity graph: 89 numbers resolve to a registry entry and 10 do not exist.** The two new missing numbers are US76543210 and US98765432. The previous eight still do not exist: US12345678, US20305678, US60881744, US15678910, US20230567, US20230567890A1, US87654321, US8987654.
- **All newly cited dump numbers: 39 found, 11 not found** (the 11 include the two graph misses plus several 2023-style application numbers and US30284756910, US20210456790).
- A "found" result proves only that the number exists. It does not prove the patent is about what the source says.
- Several of the most-cited numbers have sequential or repeated digit patterns, and their registry titles are unrelated industrial inventions:

| Cited as | Mentions / sources | Registry title |
|---|---|---|
| US5981795 | 268 / 145 | Method for the N-denitration of N-nitro-dinitroaniline in a homogeneous phase |
| US10829835 | 210 / 127 | Method for the treatment of an object contaminated with metallic particles |
| US6986874 | 203 / 132 | Method and apparatus for the production of nitrogen trifluoride |
| US7689261 | 187 / 124 | Cardiac display methods and apparatus |
| US9123456 | 187 / 103 | High frequency cable, high frequency coil and method for manufacturing … |
| US9912849 | 182 / 114 | Mobile device and optical imaging lens thereof |
| US11223344 | 17 / 17 | Scan flip-flop, flip-flop and scan test circuit including the same |
| US12345678 | 175 / 109 | — (does not exist) |

- Other numbers do resolve to titles on the claimed subject: US10144532B2 "Craft using an inertial mass reduction device", US20060168937A1 "Magnetic monopole spacecraft", US20030197093A1 "Magnetic vortex wormhole generator", US4877027 "Hearing system". Newly checked numbers in that neighborhood include US5973999 "Acoustic cannon", US8049173 "Dual use RF directed energy weapon and imager", US20030171688 "Mind controller", US5213562 "Method of inducing mental, emotional and physical states of consciousness", US5551879 "Dream state teaching machine", US6122322 "Subliminal message protection".
- Whether each title matches the claim attached to it in the sources is for operator review. The CSVs have the URL for every number.

## Heimdall correlation summary

From `BUILD_MANIFEST.json`:
- 38 alias groups.
- The repeated-location ranking listed above.
- Top co-mention candidates remain contractor and materials pairs (Lockheed Martin, Northrop Grumman, Skunk Works, niobium, quantum, alloy). See the manifest for the current list.

All of these are CORRELATED candidates.

## Next steps

1. ~~Ingest `Data-Dumps_OperationTumbleweed` with the same export and credential scrub.~~ Done 2026-11-21. Originals left byte-identical.
2. Match each patent title against the claim attached to it in the source text, and record the result per citation.
3. Hand the graph to Heimdall and AXIOS with a larger local model. Output stays INFERRED until an operator reviews it.
4. Find a corroborating outside source for each person entity, or mark it as conversation-only. Review the dump-only single mentions listed above.
