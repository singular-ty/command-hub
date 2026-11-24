# Truth Lens: opsearch and the operator canary

Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Status: **BUILT + TESTED** (offline unit tests on real capture excerpts) and **run live once**
on 2026-11-22 (see `docs/progress/BUILD_LOG.md`). Not VALIDATED: there is one live run from one egress.

## Why this exists

Search operators (`site:`, `intext:`, `filetype:` …) can stop working. An engine can quietly
treat them as plain words, or answer with a captcha, an "access denied" page or a 429.
From the outside that looks like the operators were "switched off". This adds two tools:

1. **`canary.py`, a detector.** It shows, with the result lists as evidence, whether a given
   engine, from a given egress, at a given time, obeyed each operator.
2. **`opsearch.py`, our own operator engine.** It applies the operators itself, so an upstream
   that ignores them can't switch them off. Upstream support is used when it exists, but the
   final filter always runs locally.

## Pieces (`scripts/truth-lens/`)

| file | role |
|---|---|
| `operator_parser.py` | Parses `site: -site: inurl: allinurl: intitle: allintitle: intext: allintext: inbody: filetype:/ext: before: after: "exact" -term OR \| AROUND(n) related: cache:` into a conjunction of OR-groups plus a plain-text core. Literal `AND` is dropped (Google ignores it). Lowercase `or` is kept as a word. A bare `site` is flagged as a broken operator. |
| `verifier.py` | Gives each result one of three states per operator group: **pass / fail / unknown**. Compliance = pass / (pass + fail). Unknowns are reported and never counted as pass or fail. This is the detector core and also opsearch's hard filter. |
| `canary.py` | Runs paired queries (operator query vs plain twin), classifies them, writes an append-only JSONL log, and builds a summary with change points. |
| `opsources.py` | Source adapters with operator push-down (below). |
| `opsearch.py` | Fan-out, merge/dedupe, reciprocal rank fusion (k=60), text fetch for `intext:`, local enforcement, per-result provenance. |
| `fixtures/` | Real capture excerpts used by `test_opsearch.py`. |

## Honesty rules in the verifier

- `intext:` / `"phrase"` / `AROUND(n)` / `-term`: a snippet can prove a word is **present**.
  It can't prove a word is **absent**, because snippets are truncated. So absence only counts as
  `fail` once page text has been fetched. `intext:` never matches the URL.
- `intitle:`: a title cut off with "…" can't prove absence.
- `inurl:` / `filetype:` on domain-only manual captures (path unseen): `unknown`.
- `before:` with no publication date: `unknown`. The exception is when the earliest Wayback
  snapshot of the exact URL is older than the bound. That proves the page existed by then,
  so it passes. Snapshots can never prove `after:`.
- `related:` can't be checked locally, so it's always `unknown`.

## Canary classes

`c_min` is the compliance of the **worst** verifiable operator in the query. That way, one
ignored `site:` next to an obeyed phrase can't average out to "partial". `report` re-derives
classes from the stored fields, so the log stays valid if the thresholds change.

| class | meaning |
|---|---|
| HONORED | c_min ≥ 0.9 |
| IGNORED | c_min < 0.5 **and** the list looks like the plain twin (Jaccard ≥ 0.5 or RBO ≥ 0.5) |
| DEGRADED | c_min < 0.5, but the twin is missing or the list differs from it |
| PARTIAL | 0.5 ≤ c_min < 0.9 |
| EMPTY | engine answered with zero results |
| UNVERIFIABLE | there are results, but no operator could be checked |
| BLOCKED | CAPTCHA / access denied / suspended / 403 / 429 |
| SKIPPED | adapter not configured (no key) |

Each event records the timestamp, run id, engine, egress (mode/route/exit class; never the
proxy URL), both queries, HTTP status, per-operator compliance, the verifiable fraction,
Jaccard and RBO against the twin, the block flag and the top-10 URLs. The summary also
lists **identical sibling lists**, meaning different operator queries on the same engine
that returned the exact same list, which is a strong sign the operators were discarded.
**Change points** flag any (engine, egress route, canary) whose class flips between
consecutive observations.

```bash
cd scripts/truth-lens
python3 canary.py ingest     # historical captures (manual/google.json, round2, tumbleweed rerun); idempotent
python3 canary.py run        # live; SearXNG upstreams + google_cse + brave by default
python3 canary.py report     # canary-summary.json / .md next to the log
```

Log: `$CANARY_LOG` (default `/workspace/deliverables/truth-lens/opsearch/canary.jsonl`).

### What the detector can and cannot prove

It **can** show that operators were ignored, partly obeyed or blocked, broken down by engine,
egress and time, with reproducible evidence: the lists, the compliance arithmetic and the
overlap with the twin. It can also show *when* the behaviour changed for a series.

It **cannot by itself** prove who or what flipped the behaviour, or why. A change point is
consistent with an engine-wide product change, per-IP or per-egress risk scoring, query-pattern
heuristics, an index change, or our own SearXNG upstream adapter breaking. Telling those apart
takes the same canary run from several egresses at the same time (`TRUTH_LENS_EGRESS`,
operator exits map), repeated over time, plus official channels (CSE / Brave API) as controls.
Even then, the result is a correlation and not an attribution.

## opsearch

```bash
python3 opsearch.py 'site:patents.google.com intext:niobium superalloy' [--sources …] [--json] [--strict] [--out f.json]
python3 opsearch.py 'cache:example.com/page'                       # nearest Wayback snapshot (+ neighbours)
python3 opsearch.py 'cache:example.com/page before:2015-06'        # nearest to that date
```

Default sources: `google_cse searxng brave wikipedia openalex commoncrawl wayback`.
`marginalia` is opt-in because its documented public key is slow and has a daily limit.

| source | how operators are handled |
|---|---|
| google_cse | **Native params:** one `site:` → `siteSearch` (+ include/exclude), one `filetype:` → `fileType`, first phrase → `exactTerms`, `-term` → `excludeTerms`, `before:/after:` → `sort=date:r:START:END`. Everything else stays in `q`. Skipped cleanly if `GOOGLE_CSE_KEY`/`GOOGLE_CSE_CX` are unset. |
| searxng_* | Full operator query passed to each upstream through the local instance. We *ask* the upstream to apply the operators; we don't trust that it did. |
| brave | Official API (`BRAVE_SEARCH_API_KEY`, or `BRAVE_API_KEY` as an alias). `site: filetype: intitle:`, and `intext:` rewritten as `inbody:`. |
| marginalia | `site:` + phrases + `-term`. |
| wikipedia | Skipped when `site:` excludes wikipedia.org. `intitle:` is native in CirrusSearch. |
| openalex | Skipped when `site:` excludes it. Publication year is used as the date for `before:/after:`. |
| commoncrawl | CDX URL-prefix index. Needs exactly one host-level `site:`. `inurl:` and `filetype:` become server-side URL filters. URLs are ranked by core-term tokens in the path. Text for `intext:` comes from the WARC record by byte range at data.commoncrawl.org, so the origin is never hit. |
| wayback | CDX with `collapse=urlkey`. `inurl:`/`filetype:` become regex filters, and `before:/after:` bound the snapshot date. `intext:` text comes via `id_` replay from archive.org. |

After the fan-out:
1. Dedupe on the canonical URL (tracking parameters and `www.` stripped).
2. Fuse ranks with RRF: score = Σ 1/(60 + rank).
3. For `before:`, look up the earliest Wayback snapshot of the top N undated candidates.
4. For the top N (`--fetch-top`, default 8) results still `unknown` on a text operator, fetch
   text: archive copy first, then the live page **only if robots.txt allows**. Fetches use
   the honest Truth Lens UA, a 4 s gap per host, and one 429 retry that honours Retry-After.
5. Run the local hard filter. `rejected` = some operator provably fails. `unverified` = no
   fail, but at least one unknown (dropped with `--strict`). `verified` = every operator passes.

Every result lists `found_by` (source + rank), the per-operator `local_state`, and
`asked_natively_at` (the sources that were asked to enforce that operator server-side).
Each source report includes its own compliance. Every opsearch run is therefore a
detector reading too.

## Legal posture (white-hat)

- Official APIs and public archive indexes only. **Google HTML is never scraped.** The
  Google path is the Programmable Search JSON API, plus manual, human-paced captures
  ingested as data.
- No CAPTCHA solving, no rate-limit evasion, no rotating identity/UA/fingerprint after a block,
  no posing as a real user. Blocks and 429s are **logged as data**. 429 honours Retry-After
  with the same identity.
- No cookies in or out. The client compartment id is never put on the wire.
- Live page fetches respect robots.txt and fail closed when robots.txt can't be read.
- SearXNG is self-hosted on `127.0.0.1:8888`, private and unpublished. Its own inbound limiter
  is off on this box because no Redis is available here. That limiter protects the instance
  from inbound clients and has no effect on upstream engines.
- Egress (VPN/Tor/proxy) is declared and recorded per event. It is used for *measurement*
  (comparing egresses), never to get around a block. See `docs/PRIVACY_EGRESS.md`.

## Adding keys

**Google Custom Search JSON API status (checked 2026-11-22):** Google's API overview says it is
*closed to new customers* and will be *discontinued on January 1, 2027*. Since January 20, 2026,
new Programmable Search engines must use "Sites to search" (≤ 50 domains); existing "entire web"
engines keep working until 2027-01-01. Sources: Google PSE blog post, 2026-01-20; heise, 2026-01-24;
API overview quoted by searlo.tech, 2026-09-29. So the `google_cse` adapter only helps if you
*already* have a key and CX. It stops working at the end of 2026. Google's replacements are
Vertex AI Search, now Agent Search (≤ 50 domains, Google Cloud billing; patents.google.com fits),
or a quote-only "full web search" product. Neither is wired in yet.

```bash
export GOOGLE_CSE_KEY=…   # existing customers only; never commit; use the vault / local env file
export GOOGLE_CSE_CX=…
# Brave Search API (https://api-dashboard.search.brave.com/) is the best official web index
# with documented operators that is still open to new sign-ups.
export BRAVE_SEARCH_API_KEY=…   # BRAVE_API_KEY also accepted
export SEARXNG_URL=http://127.0.0.1:8888
```

## Known limits / what testing still needs

- One live run from one egress (box, direct). Change points need repeated runs, and an
  attribution-style comparison needs ≥2 egresses at the same time.
- Common Crawl is unreachable from this box: the box network resets TLS to
  `index.commoncrawl.org` / `data.commoncrawl.org`. It's recorded as `error` and needs a different
  local egress to test live.
- Wayback CDX regex filters over large hosts (e.g. all of patents.google.com) time out with a
  504. Use `inurl:` to narrow the prefix.
- CSE and Brave paths are BUILT but untested live (no keys on the box).
- web.archive.org sometimes drops the TLS handshake from this box. Archive calls retry
  transport errors up to 3× with the same identity. HTTP errors are not retried.
- SearXNG's Brave parser can return host-less `http:///go/v1/…` redirect URLs. `site:` can't
  be checked on those, so they stay `unverified`.
- patents.google.com returned 503 (robots.txt and page) after a handful of polite fetches. The
  fetcher fails closed. Use `--no-live-fetch` to rely on archive copies only.
- Source compliance in each source report is computed **before** any text fetch (snippets
  only), so `intext:` / phrase compliance per source is often `None`. The per-result
  `operator_states` reflect fetched text.
