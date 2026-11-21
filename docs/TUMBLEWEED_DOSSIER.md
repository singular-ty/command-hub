# Operation Tumbleweed — dossier

Research operation by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

This dossier explains what was built into the hub, where it came from, and how sure each part is. The dataset is `data/tumbleweed/`. It loads in the hub through `GET /api/kepler-engine?action=tumbleweed`, or the **Load Operation Tumbleweed** button on `/intelligence/kepler/engine`.

## Evidence policy

- Every entity and stated relationship is **DOCUMENTED**: it was stated in one of the operation's sources. Nothing here is **OBSERVED**; the hub has not measured any of these claims.
- Every row has `claim_status = unverified`. A DOCUMENTED claim means *a source says so*, not *it is true*.
- Co-mention edges are **CORRELATED candidates**. Two names appearing in the same message or page is a lead, not a link.
- Model output, if added later, is **INFERRED**. Operator conjecture is **HYPOTHESIS**.
- Places get coordinates only from the offline GeoNames gazetteer, by a qualified match ("San Jose, California") or a unique match. Countries and states (Cayman Islands, Delaware, …) are never given a point. Their scope is recorded instead.
- No confidence scores are given.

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
| 2026-11-15 | this PR | Corpus built into the Kepler Intelligence Engine |

## Sources used

121 sources and 5 560 records went in. The full list, with hashes, is `data/tumbleweed/tumbleweed-sources.csv`.

| Kind | Count | Notes |
|---|---|---|
| Website pages | 34 with text | 12 pages are **0-byte stubs** and hold nothing: advanced-materials, antigravity-and-propulsion-systems, directed-energy-weapons-dews, extraterrestrial-technology-reverse-engineering, hypersonic-and-stealth-technologies, lockheed-martin-skunk-works, majestic-12-re-programs, nanotechnology-for-energy-storage, notable-scientists-engineers, project-thor, special-access-programs-and-black-budget-projects, zodiac-program |
| Research documents | 28 (694 chunks) | OneDrive `Desktop/tumble-weed` and `Tumbleweed-structured` |
| Vault conversations | 59 (2 650 messages) | The core threads above, plus every conversation that mentions "tumbleweed". The Jerry and Gemini profiles are excluded |

- **Raw text is not committed.** The box-local export `tumbleweed-sources.json` (sha256 `ec3cb528…`) stays on the box. The repo holds structured fields and citations only.
- **Credential-looking lines were dropped** before extraction: 31 lines.
- **Not yet ingested:** `Data-Dumps_OperationTumbleweed`, about 6 MB of text dumps in the OneDrive vault (`raw/`, `extracted/`, `organized/ops_dumps/`). This is the next corpus step.

## Dataset

Built by `scripts/tumbleweed/export_sources.py` → `scripts/tumbleweed/build-corpus.ts`, with rules extraction only. The build timestamp is pinned to 2026-11-15 03:00 EST so rebuilds are reproducible.

| File | Rows | Content |
|---|---|---|
| `tumbleweed-entities.csv` | 685 | technology 43, organization 163, program 136, location 142, patent 90, person 111. 89 are placed by the gazetteer |
| `tumbleweed-relations.csv` | 633 | 133 stated (`mentions` / documented) and the top 500 of 16 796 co-mention candidates |
| `tumbleweed-citations.csv` | 10 879 | entity → source, with mention counts |
| `tumbleweed-sources.csv` | 121 | source list with hashes and dates |
| `patent-registry-check.csv` | 90 | registry lookup per cited patent number |
| `BUILD_MANIFEST.json` | — | counts, input hash, Heimdall summary |

### Most-cited entities (mentions / sources)

- **Programs:** Operation Tumbleweed (608/215), Majestic-12 (473/166), Project Aurora (385/145), TR-3B (229/87), Zodiac Program (218/79), Project Serpo (117/54), Operation Looking Glass (79/37), Operation EchoPulse (47/14)
- **Organizations:** Lockheed Martin (818/276), Northrop Grumman (655/240), Department of Energy (634/163), Skunk Works (590/188), DARPA (587/115), Raytheon Technologies (572/222), Battelle Memorial Institute (571/189), Boeing (534/197), Bechtel (531/217)
- **Technology:** quantum (1102/239), directed energy (902/265), niobium (784/186), hypersonic (680/216), stealth (666/212), neural interface (589/132), synthetic telepathy (369/73), anti-gravity (361/125)
- **Locations** (by records): Cayman Islands 448, Delaware 284, Switzerland 251, Nevada 202, Panama 174, Singapore 135, British Virgin Islands 122, Luxembourg 119, New Mexico 103. This is the shell-company and jurisdiction thread.
- **Persons:** Eric W. Davis (153/73), Harold Puthoff (140/71), Robert Bigelow (110/56).
  - Some high-count names (Alan Smith, Maria Gonzalez, Viktor Petrov, David Lee, Emily Davis) appear only in research documents and vault conversations from 2024-10-16 to 2024-12-21, never on the website.
  - They may be example names produced in the chats. Treat them as unverified until a source outside the conversations names them.

### Patent registry check

Every cited US patent number was looked up on Google Patents, 2026-11-15 between 03:07 and 03:17 EST.

- **82 numbers resolve to a registry entry** and **8 do not exist**: US12345678, US20305678, US60881744, US15678910, US20230567, US20230567890A1, US87654321, US8987654.
- A "found" result proves only that the number exists. It does not prove the patent is about what the source says.
- Several of the most-cited numbers have sequential or repeated digit patterns, and their registry titles are unrelated industrial inventions:

| Cited as | Mentions / sources | Registry title |
|---|---|---|
| US5981795 | 155 / 48 | Method for the N-denitration of N-nitro-dinitroaniline in a homogeneous phase |
| US10829835 | 102 / 30 | Method for the treatment of an object contaminated with metallic particles |
| US9123456 | 98 / 22 | High frequency cable, high frequency coil and method for manufacturing … |
| US6986874 | 97 / 35 | Method and apparatus for the production of nitrogen trifluoride |
| US9912849 | 95 / 34 | Mobile device and optical imaging lens thereof |
| US12345678 | 71 / 11 | — (does not exist) |
| US9999999 | 27 / 4 | Injector for plastic material injection molding apparatus |

- Other numbers do resolve to titles on the claimed subject: US10144532B2 "Craft using an inertial mass reduction device", US20060168937A1 "Magnetic monopole spacecraft", US20030197093A1 "Magnetic vortex wormhole generator", US4877027 "Hearing system".
- Whether each title matches the claim attached to it in the sources is for operator review. The CSV has the URL for every number.

## Heimdall correlation summary

From `BUILD_MANIFEST.json`:
- 38 alias groups.
- The repeated-location ranking listed above.
- Top co-mention candidates: Lockheed Martin ↔ Northrop Grumman, niobium ↔ quantum, alloy ↔ niobium, Lockheed Martin ↔ Skunk Works, Boeing ↔ Lockheed Martin.

All of these are CORRELATED candidates.

## Next steps

1. Ingest `Data-Dumps_OperationTumbleweed` with the same export and credential scrub.
2. Match each patent title against the claim attached to it in the source text, and record the result per citation.
3. Hand the graph to Heimdall and AXIOS with a larger local model. Output stays INFERRED until an operator reviews it.
4. Find a corroborating outside source for each person entity, or mark it as conversation-only.
