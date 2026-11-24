# Manual capture ingest (Truth Lens)

Use this folder for **operator-captured** top-10 result lists from a real
browser. Truth Lens does not scrape Google HTML, solve captchas, or rotate
identities to bypass a block. A signed-out (or otherwise declared) browser
session that *you* copy from is the legal path for a Google web ranking
snapshot when no official API key is available.

Drop files here and run:

```bash
# After a live run (or later, once captures arrive):
truth-lens merge \
  --results /workspace/deliverables/truth-lens/round2/results.json \
  --manual /workspace/deliverables/truth-lens/manual \
  --out /workspace/deliverables/truth-lens/round2
```

The merger reads every `*.json` and `*.csv` in this directory except
`README.md` and files whose names start with `example`. For this mission,
place the Google browser capture at:

```
/workspace/deliverables/truth-lens/manual/google.json
```

## Required fields

Each result row needs:

| Field | Type | Notes |
| --- | --- | --- |
| `query` | string | Must match the dossier / run query text (case-insensitive, trimmed). |
| `engine` | string | Engine label, e.g. `google`. Used as the metric column. |
| `rank` | integer | 1-based rank in the captured list (ads may be marked separately). |
| `url` | string | Result URL. |
| `title` | string | Visible title. |

Optional: `snippet`, `is_ad` (boolean), `captured_at`, `notes`.

Truth Lens then computes the same Jaccard / RBO / diversity / commercial-share
/ buried-gem metrics it uses for live adapters. Rows are not invented or
filled in.

## JSON shape A — one file per engine (preferred for `google.json`)

```json
{
  "source": "manual-capture",
  "engine": "google",
  "captured_how": "Signed-out desktop browser; top 10 organic results copied by the operator. Ads included only when is_ad is true.",
  "captured_at": "2026-11-22T19:30:00-05:00",
  "queries": [
    {
      "query": "Minoan labrys meaning",
      "engine": "google",
      "results": [
        {
          "rank": 1,
          "url": "https://example.org/labrys",
          "title": "Labrys",
          "snippet": "",
          "is_ad": false
        }
      ]
    }
  ]
}
```

`engine` on the file may be omitted when every query object or row already
has `engine`. A missing `query` on a result inherits the parent object.

## JSON shape B — flat list of rows

```json
[
  {
    "query": "Minoan labrys meaning",
    "engine": "google",
    "rank": 1,
    "url": "https://example.org/labrys",
    "title": "Labrys"
  }
]
```

## CSV

Header required. Column names are case-insensitive:

```csv
query,engine,rank,url,title,snippet,is_ad
Minoan labrys meaning,google,1,https://example.org/labrys,Labrys,,false
```

## What not to put here

- Challenge / captcha pages, or lists obtained by solving a bot wall for the
  tool.
- Results from a public shared SearXNG instance.
- Invented or recalled ranks. If you did not see a hit, omit it.

Organic vs ads: mark sponsored results with `"is_ad": true` (CSV: `true`/`1`).
They count toward commercial/ad share and are not treated as organic ranks
when `is_ad` is set.


## JSON shape C — browser export with display domains

Some browser captures (including the Round 2 Google snapshot) record only the
**visible display domain** and an organic/ads split, not the destination URL or
title (Google often hides the real URL behind a token). This shape is accepted:

```json
{
  "captured": "2026-11-22 ~19:05 EST, signed-out browser; notes about the session",
  "ai_overview_present": ["Minoan labrys meaning"],
  "results": [
    {
      "query": "Minoan labrys meaning",
      "engine": "google",
      "status": "ok",
      "organic": [
        {"rank": 1, "domain": "en.wikipedia.org"}
      ],
      "ads": [
        {"domain": "theschumann.com"}
      ]
    }
  ]
}
```

Domain-only rows are stored as `https://<domain>/` with `url_precision=host`
(or `alias` for labels like `youtube(video)` → youtube.com, or `label` for
non-DNS tokens such as `forum` / `social`). URL-level Jaccard against article
links will usually be zero; use the host-level pairs in the metrics for these
lists. Operators that were not honored in the capture should be described in
`captured` / notes — they are not rewritten.
