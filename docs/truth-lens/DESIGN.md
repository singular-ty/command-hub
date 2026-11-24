# Truth Lens — search-ranking bias measurement

A privacy-research tool for measuring how the same query is ranked across search engines and reference indexes **without personalization, cookies, or account telemetry contaminating the observation**.

This is a measurement instrument, not a bypass kit. It does not spoof identities, solve challenges, evade bans, or reverse-engineer ranking algorithms in order to hide from an engine. It records what a clean, unauthenticated client is actually served, and it says so when an engine refuses the request.

Designed for the private Command Hub (`singularity-defense/command-hub`). Prototype: `scripts/truth-lens/`.

---

## 1. Threat model

The object of study is **ranking and corpus difference**, not a target person and not an engine's internal model weights.

### 1.1 Contamination of the observation

Search engines personalize. Cookies, logins, prior query history, advertising IDs, precise geolocation, and A/B experiments can all change which results appear and in what order. If the observer carries that state, the measured list is no longer "what the engine ranks" — it is "what the engine ranks *for this profile*." That is the bias we are trying to *measure across engines*, not *introduce ourselves*.

### 1.2 Observer effect

The act of measuring can change the thing measured:

- A logged-in or cookied session teaches the engine about the observer.
- A burst of automated queries can trip a bot challenge (we observed this on DuckDuckGo HTML: HTTP 202 + "Unfortunately, bots use DuckDuckGo too."). Solving that challenge, rotating user agents, or otherwise pretending to be a different client would both (a) violate the engine's will and (b) put the observer into a *different* experimental condition.
- If the engine detects a research client and serves a different slice, that fact itself is data: we record `blocked` / `challenged` rather than invent a result list.

### 1.3 Telemetry leaving the observer

A conventional browser sends cookies, referrers, and often third-party telemetry. Truth Lens uses stateless HTTP, a documented User-Agent, and no cookie jar so that (1) we do not leak a browsing profile and (2) we do not let those signals back-contaminate later queries in the same run.

### 1.4 What is *out of scope* (hard limits)

These are hard limits, not backlog:

- **No captcha solving**, challenge-response puzzles, or "anomaly" form submission.
- **No anti-bot or rate-limit evasion** — no UA rotation, IP hopping, or profile switching to slip a block. If an engine blocks or challenges a session, that outcome is **data**. The tool backs off.
- **No impersonation of real users** — no stolen or randomized personal fingerprints, no pretending to be a specific person or a fully-fledged Tor Browser when we are an HTTP client.
- Scraping an engine that requires an official API key or that disallows the path in `robots.txt`.
- Studying a third party, stalking, or collecting personal data about people.
- Claims that "the first page is a lie" without a comparison and a method.

Prefer official APIs. HTML is a guarded fallback and is abandoned as soon as a challenge appears. See [§5.1](#51-hard-limits-read-this-first).

---

## 2. Method

### 2.1 Clean sessions

For every engine × query:

- A fresh HTTP session.
- Cookies are refused (a cookie policy that rejects all `Set-Cookie`). No cookie header is sent.
- No login, no stored profile, no referrer chain.
- User-Agent is honest and descriptive, for example:

  `TruthLens/0.1 (+https://github.com/singularity-defense/command-hub; privacy-research; clean-session)`

  A generic browser UA may be configured explicitly; the default is the honest research UA. The tool will not rotate UAs to slip a challenge.

### 2.2 Egress (fail-closed)

Truth Lens honors the same idea as the hub's privacy egress gate (`docs/PRIVACY_EGRESS.md`). The fuller operator model — SOCKS5, proxychains, exit-region selection, and operator-supplied residential or self-hosted exits — is in [§5](#5-privacy-hardening). The rule that never changes: **non-direct modes fail closed**. There is no silent fallback to the raw host IP, because that would leak the observer into a dataset that claimed to be proxied.

| Mode | Behaviour |
| --- | --- |
| `direct` (default) | Ordinary unauthenticated HTTPS from this host. |
| `vpn` / `tor` / `proxy-chain` / `socks` | Requests go out only if the operator has configured a usable proxy URL (http/https or, when explicitly set, socks5/socks5h). Otherwise the run **fails closed**. |

SOCKS is never guessed or auto-discovered. A live Tor/VPN/residential pass is **untested on the build box** (no tunnel or operator exit is installed here).

### 2.3 Engine access policy (prefer official APIs)

Adapters, in preference order:

1. **Official APIs** when a key or a documented public key exists: Brave Search API, Mojeek Search API, Bing/Azure Web Search, Marginalia Search API (`API-Key: public` or operator key).
2. **Self-hosted aggregator**: SearXNG, only at an operator-configured `SEARXNG_URL`. Public shared instances are not used (unknown personalization, ToS, and contamination).
3. **HTML search pages** only when `robots.txt` for that host allows the path, at a low rate, with the honest UA, and only if the response is a real result list. A bot-challenge page is recorded as `blocked` and is not solved.
4. **Reference indexes** (clearly labeled, not general web engines): Wikipedia OpenSearch, OpenAlex works API. These exist so a query can still be compared when commercial web APIs have no key.

Google, Bing, Brave, and Mojeek **HTML** are not scraped. Those vendors publish APIs; without a key the adapter is `skipped`, not scraped.

DuckDuckGo's apex `robots.txt` disallows `/html` and `/lite` on `duckduckgo.com`. `html.duckduckgo.com/robots.txt` allows `/`. The adapter may request that host; if the engine returns an anomaly/captcha page, Truth Lens stops.

### 2.4 Rate limits and robots

- Default inter-request delay is conservative (several seconds per host; Marginalia's shared `public` key is treated as 1 query / minute after a 429).
- `Retry-After` is honored.
- HTML adapters fetch and cache `robots.txt` first and skip disallowed paths.
- No parallelism against the same host.

### 2.5 Fan-out

The same query string is sent to every enabled adapter. Each result list is stored as JSON (rank, URL, title, snippet, ad flag if the engine marked it). Failed, skipped, and blocked engines stay in the record with a reason. Nothing is filled in.

### 2.6 URL normalization (for overlap only)

Comparisons use a canonical form: lowercase host, strip `www.`, strip trailing slash, drop common tracking parameters (`utm_*`, `gclid`, `fbclid`, `mc_cid`, `mc_eid`). Raw URLs are stored unchanged alongside the canonical key.

---

## 3. Metrics

All metrics are computed only over engines that returned a non-empty result list for that query.

- **Jaccard@k** — set overlap of canonical URLs in the top *k* (k = 5 and 10, and the full returned list).
- **Rank-biased overlap (RBO)** — Webber, Moffat & Zobel, *A Similarity Measure for Indefinite Rankings*, ACM TOIS 2010. Persistence `p = 0.9` (top-weighted). We report the extrapolated RBO and, when lists are short, note that the unevaluated tail is a residual. Identical lists = 1; disjoint lists approach 0.
- **Domain diversity** — unique registrable host / result count, and Shannon entropy of the host distribution.
- **Commercial / ad share** — (a) results the engine itself marked as ads, plus (b) a **heuristic** host list (major marketplaces, ad networks, affiliate/coupon domains). Heuristic tags are labeled as such.
- **Buried-vs-top diffs** — URLs in the top 3 of engine A that are missing or ranked below 10 on engine B (and the reverse).
- **Source-credibility tag** (heuristic, not a moral judgment): `academic`, `primary` (gov/official), `encyclopedia`, `news-media` (weak), `blog`, `commercial`, `unknown`. Built from TLD and well-known hosts (`.edu`, `.gov`, `arxiv.org`, `nih.gov`, Wikipedia, etc.). This is a tagging aid, not ground truth.

---

## 4. Limits (honest)

- Without Brave / Bing / Mojeek keys, the prototype **cannot** measure those commercial web indexes. That gap is the main limit of the first live run.
- DuckDuckGo HTML may challenge automated clients; a challenge is not a result list.
- SearXNG is only as unbiased as its configured engines and is untested until an operator self-hosts it.
- Tor/VPN/SOCKS/residential egress is designed fail-closed and has not been live-tested on the build box (see §5).
- Academic and encyclopedia indexes do not share a corpus with a general web index; low overlap is expected and is a finding, not a bug.
- Heuristic commercial/credibility tags will mis-label sites.
- A single run is a snapshot, not a longitudinal study. Engines A/B-test and geo-locate even anonymous clients; IP-level effects remain.
- Truth Lens does not decide what is "true." It measures *agreement and placement* among sources.

---

## 5. Privacy hardening

The observer is also a kind of client. Engines may treat a research UA, a datacenter IP, a VPN exit, or a Tor exit differently from a "typical" household path — more captchas, thinner result lists, or a different regional slice. Truth Lens should be able to *use* operator-controlled egress and *measure* that extra steering, without turning into a bypass kit.

### 5.1 Hard limits (read this first)

| Allowed | Not allowed |
| --- | --- |
| Configuring a proxy, Tor, or chain the **operator already runs or contracts** | Buying, scraping, or brokering “undetectable residential” pools on the operator’s behalf |
| Selecting an exit **region** from a map of URLs the operator supplied | Geo-hopping after a block until a captcha goes away |
| A small set of **documented, uniform** client profiles | Random UA/screen/UUID pools meant to look like distinct real people |
| Recording challenges, 403s, 429s, degraded lists, region skew | Solving captchas, posting challenge forms, or evading rate limits |
| Preferring official APIs | Scraping a blocked HTML path until it works |

If a session is blocked or challenged: **record the status, back off, do not retry that cell with a different profile, UA, or exit** in order to get through. A later *planned* comparison cell (a different egress or profile, chosen before the run) is a new experiment, not a fallback.

### 5.2 Configurable egress

Modes: `direct`, `vpn`, `tor`, `socks`, `proxy-chain`.

- **Single hop:** `S3V3N_HTTP_PROXY` / `TRUTH_LENS_PROXY` may be `http://`, `https://`, or, when the operator sets it explicitly, `socks5://` or `socks5h://` (DNS through the proxy). SOCKS support requires an installed SOCKS client library (e.g. PySocks). If the URL is SOCKS and the library is missing, the run fails closed with that reason — it does not fall back to direct.
- **Tor:** point the proxy at the operator's Tor SOCKS port or at an HTTP→SOCKS bridge they already run. Truth Lens does not launch Tor, rewrite torrc to force exits after a challenge, or ship a bundled Tor binary for stealth.
- **Proxychains / multi-hop SOCKS:** in-process N-hop chaining is easy to get wrong and is **not implemented** in the prototype. The operator exposes the chain as **one local gateway** (proxychains-ng, a local SOCKS frontend, their own proxy-chain service) and Truth Lens uses that single URL. The chain membership is the operator's business; the tool records only `mode=proxy-chain` and operator-declared labels, never hop credentials.
- **Exit-region selection:** `TRUTH_LENS_EXIT_REGION` plus an operator-supplied map (`TRUTH_LENS_EXITS_FILE`, JSON of `{ "region-id": "proxy-url" }`). The tool picks the URL for the requested region. If a region is requested and no URL is mapped, it fails closed.
- **Non-datacenter / residential / self-hosted exits:** the operator may put their **own** household VPN, self-hosted VPS, or residential exit they already have in that map and label it with `TRUTH_LENS_EXIT_CLASS=residential` or `self-hosted`. Truth Lens does not verify the marketing claim "residential," does not harvest exit IPs, and does not log the exit IP (same rule as `docs/PRIVACY_EGRESS.md`). Region and class are **operator-declared labels**.
- Fail-closed remains the law: the requested mode and region either go out through the configured gateway or the cell is refused.

Live Tor, VPN, residential, and chained passes are **untested on the build box**.

### 5.3 Uniform fingerprint profiles (sameness, not impersonation)

The Tor Browser model is useful here: **everyone in a profile should look the same**. Uniformity grows the anonymity set. Randomizing UA, screen size, or UUIDs per request does the opposite — it makes each session unique — and is also how people try to slip bot checks. We do not do that.

Two documented profiles:

| Profile | What is sent | What is only recorded locally |
| --- | --- | --- |
| `research` (default) | Honest Truth Lens User-Agent naming the tool and the repo | No fake viewport |
| `tor-browser-uniform` | A *single, static, documented* UA string in the Tor Browser / Firefox family | A documented viewport (e.g. 1000×1000) for a future real-browser driver |

Rules:

- Profiles are chosen **before** a run, as experimental cells.
- A fresh local compartment UUID is generated per compartment and **never sent** to an engine (no `X-Request-Id` gymnastics, no seeded device IDs).
- This HTTP prototype is **not** a Tor Browser. Python's TLS stack, HTTP/2 behaviour, and lack of a JS engine will not match Tor Browser's fingerprint. We do not claim to "blend in" at that layer, and we will not bolt on canvas/WebGL/TLS spoofing to pretend otherwise.
- Driving an *actual* Tor Browser or a stock Firefox through the operator's own browser, with its real window size and no fingerprint patching, is a designed future path. It is **not built** in this prototype.
- After a challenge, the profile is not swapped.

### 5.4 Compartmentalized query sessions

A **compartment** is one tuple `(query × engine × egress condition × profile)`. Compartments must not be linkable to each other by state we control:

- New HTTP session, empty cookie jar, cookies refused.
- No shared `Referer`, no stored login, no reuse of a previous `Set-Cookie`.
- The local compartment UUID is for our records only.
- Connection pools are not reused across compartments in the prototype (a new `requests.Session` each time).
- Results from one compartment are never sent as input to another engine request.

The first live run still shares one public IP (this host, `direct` mode). IP-level linkability across queries on a single exit is a remaining limit and is one reason to measure, not deny, exit-type steering.

### 5.5 Detecting extra steering on VPN/Tor/proxy traffic and on AI/research clients

Some engines show more captchas, shorter or more generic lists, or a different country mix when the client comes from Tor, a well-known VPN ASN, a datacenter, or an obvious AI/research User-Agent. That steering is in scope to **measure**, not to dodge.

Planned comparison: the **same query**, preferably through **official APIs**, run as pre-declared cells, for example:

- egress: `direct` vs `tor` vs `vpn` vs operator `residential`/`self-hosted`
- profile: `research` vs `tor-browser-uniform`

For each cell we store the usual result list (or a `blocked` / `error` / `skipped` reason) and then compute, across cells of the same query:

- **Challenge / block rate** — HTTP 202/403, captcha/anomaly page, explicit bot messaging.
- **Degradation** — result count (including zeros), share of generic interstitial or help pages, latency.
- **Rate-limit pressure** — 429s and `Retry-After` (honored; not evaded).
- **Rank disagreement** — Jaccard@k and RBO between cells that both returned lists (same metrics as §3).
- **Region skew** — distribution of ccTLDs and, when present, language or country fields in the API response. We do not geolocate our own exit IP.

A research/AI UA getting a challenge while an official API key on the same host does not is itself a finding. The remedy in-tool is to prefer the API, not to disguise the client until the HTML page surrenders.

`--compare-egress` in the CLI is the hook for this. On the build box it cannot be live-tested beyond `direct`, because no operator tunnel is configured.

### 5.6 Prototype vs designed

| Piece | Status |
| --- | --- |
| Fail-closed direct / http(s) proxy / explicit SOCKS URL | Implemented (SOCKS live path untested here; PySocks may be absent → honest fail-closed) |
| Region map + operator-declared exit class | Implemented as config; untested without operator exits |
| In-process N-hop proxychains | **Not built** — operator exposes one local gateway |
| Compartment IDs, rejected cookies, new session per cell | Implemented |
| `research` and `tor-browser-uniform` profiles | Implemented as documented static profiles; default is `research` |
| Real Tor Browser driver | **Not built** |
| Cross-egress steering comparison metrics | Implemented in code; **live-untested** without a second egress |
| Captcha solving, UA rotation, retry-after-block with a new disguise | **Will not be built** |

## 6. Prototype layout

```
scripts/truth-lens/          standalone Python 3 prototype (stdlib + requests + bs4)
  truth_lens.py              CLI
  session.py                 clean sessions, fail-closed egress, rate limits
  robots.py                  robots.txt check for HTML adapters
  engines.py                 adapters (official APIs + guarded HTML + reference indexes)
  metrics.py                 Jaccard, RBO, diversity, diffs
  classify.py                heuristic commercial / credibility tags
  report.py                  markdown findings
  steering.py                cross-egress / cross-profile steering metrics
  motive.py                  heuristic motive / who-profits tags
  insights.py                buried gems + follow-up questions
  ledger.py                  hypothesis loop (JSONL)
  drift.py                   canary baseline and longitudinal drift
  graph.py                   accumulating puzzle-board knowledge graph
  test_metrics.py            unit tests on constructed rank lists (metric fixtures, not fake SERPs)
docs/truth-lens/DESIGN.md    this file
```

A Command Hub API route is **not wired** in this prototype (avoids touching the live hub process). The script is the working interface.

Environment (see `.env.example`): `BRAVE_SEARCH_API_KEY`, `MOJEEK_API_KEY`, `BING_SEARCH_API_KEY`, `MARGINALIA_API_KEY` (defaults to the documented `public` key), `SEARXNG_URL`, `TRUTH_LENS_EGRESS` / `S3V3N_EGRESS_MODE`, `S3V3N_HTTP_PROXY` / `TRUTH_LENS_PROXY` / `S3V3N_TOR_SOCKS`, `TRUTH_LENS_EXIT_REGION`, `TRUTH_LENS_EXIT_CLASS`, `TRUTH_LENS_EXITS_FILE`, `TRUTH_LENS_PROFILE`.

---

## 7. Run

```bash
python3 scripts/truth-lens/truth_lens.py \
  --query "Minoan labrys meaning" \
  --query "Schumann resonance frequency" \
  --query "Project Serpo" \
  --count 10 \
  --out /workspace/deliverables/truth-lens
```

Results: `results.json` (raw lists + metrics) and `FINDINGS.md`.

## 8. Investigation layers (motive, ledger, drift, gems, graph)

These layers sit on top of the fan-out. They help a researcher ask *why* a page is high, *what to test next*, and *whether the engine moved*, without turning the tool into a bypass kit. Hard limits in §5.1 still apply.

### 8.1 Motive tagging ("who benefits?")

For each result, Truth Lens attaches a **heuristic motive tag** and a short "who profits?" note. Tags are not accusations.

| Tag | Meant to capture | Signal in the *built* layer |
| --- | --- | --- |
| `commercial` / `ad-seo` | Ad inventory, affiliate, product SEO | Known commercial hosts, shop-like TLDs, affiliate query params (`aff`, `tag`, `ref` as affiliate-style) in the **URL already returned** |
| `institutional` | Universities, governments, museums, official agencies | `.edu` / `.gov` / known official and academic hosts (same family as §3 credibility tags) |
| `ideological` | Advocacy, identity, or doctrine first | A small, labeled host list plus title/snippet cues; easy to get wrong |
| `parroting` | Near-duplicate text, or a citation chain back to one origin | **Built (weak):** identical or near-identical titles across different domains in the same run. **Designed, not built:** fetch page bodies, shingle/simhash, and trace "according to / source:" citation chains to an origin |
| `honest-error` | Sincere mistake, not a campaign | **Not auto-assigned.** A human (or a later ledger note) can apply it. The tool will not pretend it can see intent. |

Ad-density, on-page tracker counts, and full affiliate-link audits need a page fetch. That is **designed**: a future optional, rate-limited, robots-respecting fetch of the landing URL, cookie-refused, with tracker host matching. It is **not built**, because the first live run must not multiply requests against every result.

### 8.2 Hypothesis loop (auditable ledger)

Every investigation is a JSON ledger entry:

`question → prediction (optional) → test → result → next questions`

Entries append to `ledger.jsonl` in the output directory so later runs stay iterative and auditable. A prediction can be supplied (`--predict …`); otherwise the entry records that none was declared. Follow-up questions from §8.7 are stored as `next_questions`.

**Built:** append-only JSONL ledger for each query in a run. **Designed, not built:** a multi-session investigator UI and automatic execution of the next question without an operator confirm.

### 8.3 Counter-adaptation (canary queries and drift)

Fixed baseline **canary** queries are re-run over time (and, when configured, across egress types). If rank lists move more than a threshold (RBO drop / Jaccard drop, or a new challenge where the baseline had results), the run **flags possible engine-side drift** — including the possibility that the engine changed what it shows *this kind of client*.

**Built:** `--canary` / `--baseline PATH` compares the current lists to a saved snapshot (`baselines/…json`) and writes a drift report. The first run *writes* a baseline; it cannot flag longitudinal drift until a second real run exists. **Designed, not built:** a scheduled runner, ASN-aware alerting, and live multi-egress canaries (those need operator tunnels).

A drift flag is a finding. It is not a reason to change UA, exit, or cadence to "get the old results back."

### 8.4 Blend-in cadence (what is allowed vs not)

**Allowed and built:** one topic per compartment (already §5.4), conservative inter-request delays, a small random jitter on those delays so we do not pulse the same host on a metronome, and backoff on 429.

**Designed, deliberately not built:** "boring personas," mixed-in ordinary decoy queries, or extra pacing whose *purpose* is to look like a typical human so a bot check goes away. That is anti-bot evasion and is inside the hard limit. If an engine challenges a session, we record it and back off. We do not warm up a persona until the captcha disappears.

### 8.5 Origin tracing / puzzle board

A knowledge graph accumulates across investigations: claims, sources (URLs/domains), engines, and citation edges, each claim carrying an optional truth tag (`DOCUMENTED` / `DISPUTED` / `FRINGE` / `LIKELY MISINFO`) when the operator (or a dossier file) provides one. The tool does **not** invent a truth tag for a raw SERP hit.

**Built:** `puzzle-board.json` is created or merged after each run (nodes + rank edges + optional pre-tagged claims, e.g. the novel dossier map). **Designed, not built:** citation-chain extraction from page text, and a visual board UI.

### 8.6 Buried-gem finder

Surface **primary or academic** sources that are ranked low, missing from larger lists, or present only in a small/independent index (Marginalia, Mojeek when a key is present).

**Built:** after each query, list academic/primary/encyclopedia hits that (a) appear only in `marginalia` or `mojeek`, or (b) are outside the top 3 of every other engine that returned a list. This is the "buried gem" view of the same buried-vs-top metric in §3.

### 8.7 Self-generated questions

From each run the tool proposes **follow-up queries and alternative hypotheses the operator did not type**: e.g. a more precise academic phrasing, a known primary-source name in a buried title, or "this looks like a data void; try the documented term."

**Built:** heuristic suggestions in `FINDINGS.md` and the ledger `next_questions`. **Designed, not built:** automatic execution of those follow-ups.

### 8.8 Built vs designed (this slice)

| Layer | Built now | Designed only |
| --- | --- | --- |
| Motive tags + who-profits notes | URL/host/title heuristics | On-page ad density, tracker counts, citation-chain parroting |
| Hypothesis ledger | `ledger.jsonl` append-only | Auto-run next question; investigator UI |
| Canary / drift | Snapshot + compare when a baseline exists | Scheduled re-runs; live multi-egress canaries |
| Cadence | Conservative delay + jitter; one topic / compartment | Decoy queries, human-persona warmup (**will not build**) |
| Puzzle board | Accumulating JSON graph + optional claim tags | Text-citation tracing; visual board |
| Buried gems | Academic/primary hidden or only in small indexes | Cross-language and paywalled-copy discovery |
| Self-generated questions | Suggestions written into the report and ledger | Autonomous follow-up loop |

## 9. Standalone package, models, and AXIOS Eye of Truth

Truth Lens is intended to be extractable as a **standalone, Apache-2.0** package (`scripts/truth-lens/`: LICENSE, NOTICE, `pyproject.toml`, this design doc, `docs/MODEL_SETUP.md`). Founder credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. It remains in the private `singularity-defense/command-hub` tree until a deliberate public release; this document does not claim a public forge URL.

The **search core is model-agnostic and runs with no LLM**. Optional backends (`openai` OpenAI-compatible, `ollama`, `venice`, or `none`) may propose follow-ups using the shipped **AXIOS Eye of Truth** system prompt (`prompts/axios_eye_of_truth.md`). Advanced search operators (`site:`, `filetype:`, `intitle:`, `inurl:`, quoted phrases, minus terms, `before:`/`after:`, archive.org / cache) are generated **deterministically** (`truth-lens operators "…"`, and on every query). An LLM, when configured, only *adds* suggestions (`--expand`). Recommended model settings are in `docs/MODEL_SETUP.md` and are labeled as recommendations, not benchmarks.

The Eye of Truth prompt restates the hard limits: no captcha or anti-bot evasion, no invented citations, rankings are not truth.

## 10. Setup guides, archetype lenses, and anchors

- **Setup / telemetry guides** live in `scripts/truth-lens/docs/setup/`. They cover Windows, macOS, Linux, Android, iOS, local VMs (VirtualBox, KVM, Whonix, Tails, Qubes), and Google Cloud VMs, plus a copy-paste prompt for the operator's own AI. Every guide states what **cannot** be fully disabled (required diagnostic data, vendor update/account channels, radio/baseband, MDM, cloud platform audit/billing logs). They are for reducing observation contamination, not for evading bans.
- **Five archetype lenses** (`prompts/archetypes/`, `archetypes.py`) re-read the same real SERP lists as skeptic, mystic, historian, investigator, and engineer — each a separate system prompt and compartment. Rule-based scoring always runs. An optional LLM may add a short reading and must not invent URLs. Agreement and divergence are Jaccard/RBO on each lens's trust lists.
- **Anchor glyphs** (`anchors.py`): a text snapshot is turned into a deterministic character/word-frequency series, then an FFT. The top bins draw a Fourier-epicycle PNG and a short chord WAV. Optional local embeddings (e.g. `nomic-embed-text`) are an extra vector when reachable. Drift is Euclidean and cosine distance of the FFT unit vector from the BEFORE anchor. WAVs stitch to `song.wav`.


## 11. Round 2 — commercial engines, legal paths only

Hard limits are unchanged: no captcha solving, no anti-bot evasion, no UA/profile
rotation after a block, no scraping of official-API engines.

Three legal paths for commercial web rankings:

1. **Self-hosted SearXNG** (`SEARXNG_URL`, bind `127.0.0.1`, JSON format enabled).
   Truth Lens requests one upstream at a time (`engines=<name>`, never also
   `categories=general`, which would add every general engine). Default upstreams:
   google, bing, brave, duckduckgo, qwant. If an upstream returns CAPTCHA, access
   denied, or 429, the adapter records `blocked` and backs off. SearXNG's own
   limiter is respected. **Mojeek is not enabled** through SearXNG: that adapter
   calls `solve_altcha`. Official `MOJEEK_API_KEY` is the Mojeek path.
   SearXNG's `google cse` engine is also disabled in the example config — it
   scrapes a third-party CX, which is not the official Programmable Search API.
2. **Google Programmable Search JSON API** (`GOOGLE_CSE_KEY` + `GOOGLE_CSE_CX`).
   Skipped if either is absent. A site-restricted CSE is not a Google web ranking
   and must be labeled as such.
3. **Manual capture ingest** (`truth-lens merge --manual …`, or `--manual` on
   `query`). Operator-copied top-10 lists from a real browser (JSON/CSV with
   `query,engine,rank,url,title`). See `docs/manual-capture.md`. These rows are
   merged into metrics as `source=manual-capture` (engine name as supplied,
   typically `google`).
