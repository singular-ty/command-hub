# Person & Place Recon — `/offsec/person-recon`

The modern, lawful successor to FBStalker/GeoStalker (history: [GRAPH_SEARCH_HISTORY.md](GRAPH_SEARCH_HISTORY.md)).
Public data and official APIs only, for **authorized engagements, consenting subjects, self-audits or lawful process**.
Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## Gate (every lookup, audited)

| Step | Requirement | Failure |
|---|---|---|
| Hub auth | Hub API token (fail closed) | 401 |
| Stage 1 | `PERSON_RECON_ENABLED=1` (off by default) | 423 `stage1_locked` |
| Lawful use | `acknowledged: true` + `lawfulBasis` ∈ authorized-engagement, subject-consent, self-audit, legal-process | 412 |
| Stage 2 | Active, in-window scope (`/offsec/engagements`) listing the **typed subject exactly**: `username:<h>`, `email:<e>`, `geo:<lat>/<lon>/<radius_m>` (point must fall in the fence), `media:*` | 412 / 403 |
| Stage 3 | Attestation `authorized under scope <id>` → hash-chained audit (`basis=… ack=lawful-use` appended) | 403 |

Denials are audited with their reason. Person recon is **not** registered as an intel-graph transform, so it cannot be
reached through TRX, Maltego or fan-out without passing this gate.

## Capabilities

| Capability | Backends | Real vs needs-key |
|---|---|---|
| Username correlation | Public APIs: GitHub, GitLab, Codeberg, Keybase (signed proofs), Hacker News, DEV, Bluesky, Mastodon (webfinger), Docker Hub, Chess.com, Lichess | Real, free. Reddit excluded (requires OAuth). |
| socialscan (optional) | `socialscan` CLI (MPL-2.0, run as a separate binary) | `not installed` until on PATH / `SOCIALSCAN_BIN` |
| iKy | Separately-run iKy (GPL-3.0) via `/offsec/iky` | Status shown honestly (running / not running) |
| Media metadata | Native JPEG/TIFF/PNG EXIF, XMP, GPS parser; exiftool for other formats | Real. exiftool optional (`EXIFTOOL_BIN`) |
| Place recon | OSM Nominatim (reverse/forward geocode, 1 req/s), Wikimedia Commons geosearch | Real, free |
| | Flickr geotagged photos | needs-key: `FLICKR_API_KEY` |
| | WiGLE networks | needs-key: `WIGLE_API_NAME` + `WIGLE_API_TOKEN` |

Correlation labels: **proven** (Keybase signed proof), **self-declared** (the profile links it), **same-handle**
(the handle exists elsewhere — *not* evidence of the same person). Media is processed in memory; only extracted
fields and the SHA-256 are returned or stored. `toGraph: true` cross-links results into the Intel Graph (source `osint`).

## API

`GET /api/recon/person` → status (enabled, bases, notice, sites, engines, iKy, geo sources, scopes with typed recon targets).

```
POST /api/recon/person  (JSON)
  { capability: "username", username, sites?, socialscan?, scopeId, lawfulBasis, acknowledged: true, attestation, operator?, toGraph? }
  { capability: "geo", lat, lon | address, radiusM?, …gate }
POST /api/recon/person  (multipart)  capability=exif, file (≤ 25 MB), reverse=1?, engine=exiftool?, …gate fields
```

## Setup

```
PERSON_RECON_ENABLED=1
FLICKR_API_KEY=…              # optional
WIGLE_API_NAME=… WIGLE_API_TOKEN=…   # optional
pip install socialscan        # optional (or SOCIALSCAN_BIN)
apt install libimage-exiftool-perl   # optional (or EXIFTOOL_BIN)
```

Then create **and activate** an engagement scope (`/offsec/engagements`; scopes start inactive) listing the subjects, e.g. `username:octocat, geo:51.5007/-0.1246/300, media:*`.
