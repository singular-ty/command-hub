# What FBStalker / GeoStalker did — and why most of it is gone

Context for **Person & Place Recon** (`/offsec/person-recon`): the hub's modern, lawful successor.
Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## The 2013 tools

**FBStalker** and **GeoStalker** were released by Keith Lee and Jonathan Werrett (Trustwave SpiderLabs) at
Hack In The Box Kuala Lumpur, 17 Oct 2013, as part of *osintstalker* (`github.com/milo2012/osintstalker`).

| Tool | What it did | Mechanism |
|---|---|---|
| FBStalker | Rebuilt a target's friends list, pages liked, check-ins, places visited, photos tagged in, apps used, comments, "online times" (activity heat-map) and a ranked **association strength** to other people — **even when the target's own profile was locked down** | Facebook **Graph Search** queries like `/search/<id>/friends`, `/photos-of`, `/places-visited`, `/pages-liked`, scraped from a logged-in browser session; locked profiles were reconstructed from **friends' public activity** |
| GeoStalker | Given an address or coordinates, found nearby people and their accounts | Geotagged posts from Instagram, Twitter, Foursquare, Flickr; Wi-Fi networks from WiGLE; Google Maps geocoding; then pivoted handles into FBStalker |

## What changed

| Capability | Status | When / why |
|---|---|---|
| Friends-of-friends / friends lists via API | **Gone** | Facebook Graph API v2.0 (Apr 2014) removed `friends_*` permissions; v1.0 shut down 30 Apr 2015 |
| Graph Search URL queries (`/search/<id>/...`) | **Gone** | Facebook paused Graph Search on **6–7 June 2019**; search URLs became opaque encoded tokens and community workarounds were closed within weeks (e.g. SearchBook stopped working 1 Aug 2019) |
| Post-Cambridge-Analytica API lockdown | **Gone** | 2018: Pages/Groups/Events/Search APIs restricted to approved apps; Graph API app review |
| Instagram location / media search | **Gone** | Instagram legacy API location and media-search endpoints retired 11 Dec 2018; the Basic Display API was later retired too (Dec 2024) |
| Twitter/X geo search | **Restricted** | Precise geotagging of tweets removed in 2019; search API is paid and policy-bound |
| Foursquare/Swarm public check-in lookup | **Restricted** | Check-in data is not openly queryable by location |
| Flickr geotagged photo search | **Available** | `flickr.photos.search` with lat/lon/radius, API key, per Flickr API terms |
| WiGLE Wi-Fi geo search | **Available** | Registered API token, per WiGLE terms (non-commercial unless licensed) |
| Wikimedia Commons geosearch | **Available** | Public MediaWiki API, CC-licensed media |
| OSM Nominatim geocoding | **Available** | Usage policy: identifying User-Agent, ≤ 1 request/s, no bulk geocoding on the public instance |

## Why the hub does not rebuild Graph Search

1. **Terms and access controls.** Reconstructing locked profiles required a logged-in session and automated querying
   the platform forbids; circumventing technical barriers (encoded tokens, rate limits, login walls) is outside what
   this hub does. *Van Buren v. United States*, 593 U.S. 374 (2021) narrowed the CFAA's "exceeds authorized access" to
   gates-up-or-down access, and *Meta Platforms v. Bright Data* (N.D. Cal., 23 Jan 2024) held that **logged-off**
   scraping of **public** data was not barred by Meta's terms — but neither case blesses logged-in scraping, evading
   blocks, or ignoring contractual terms you accepted (*hiQ v. LinkedIn* ended in 2022 with hiQ found to have breached
   LinkedIn's User Agreement).
2. **Privacy law.** Inferring a person's associations, movements and routine is profiling of personal data; under GDPR
   it needs a lawful basis (Art. 6), purpose limitation and minimization, and special-category inferences (Art. 9)
   are restricted. CCPA/CPRA and similar state laws add notice and purpose limits. That is why every lookup here
   requires a **named lawful basis**, an **engagement scope that lists the exact subject**, an **attestation**, and is
   **audited** — and why place recon is restricted to **geofences** written into the scope.
3. **Harm.** The original capability — "who lives near here and where do they go" — is the core workflow of stalking.
   The modern module keeps the defensible parts (exposure assessment for consenting subjects, red-team social
   engineering scoping under a signed ROE, self-audits) and drops the inference engine.

## What the modern module does instead

| FBStalker/GeoStalker feature | Lawful replacement in the hub |
|---|---|
| Friends / likes / check-ins via Graph Search | **Not offered.** No reconstruction of private/locked data or associations from third parties' activity. |
| Cross-platform identity | Username correlation over **public profile APIs**, with evidence labels: **proven** (Keybase signed proofs), **self-declared** (links the subject published), **same-handle** (explicitly *not* proof). Optional socialscan; deeper iKy modules at `/offsec/iky` (own ladder). |
| Photo location | **EXIF/XMP/GPS from media the operator provides** (in memory; only extracted fields + SHA-256 kept). |
| Geo stalking by coordinates | **Place recon inside a scoped geofence**: OSM reverse geocode, Wikimedia Commons and (keyed) Flickr public geotagged media, (keyed) WiGLE networks. No per-person tracking. |
| "Online times" activity profiling | **Not offered.** |

## Sources

- osintstalker (FBStalker/GeoStalker): https://github.com/milo2012/osintstalker — HITB2013KUL talk, Keith Lee & Jonathan Werrett.
- Facebook Graph API v2.0 changelog (friends permissions): https://developers.facebook.com/docs/graph-api/changelog/
- Graph Search shutdown coverage (June 2019): contemporaneous OSINT-community reporting (Bellingcat, Motherboard/VICE, IntelTechniques).
- Instagram Platform API deprecation (Dec 2018): https://developers.facebook.com/docs/instagram-platform/
- *Van Buren v. United States*, 593 U.S. 374 (2021).
- *Meta Platforms, Inc. v. Bright Data Ltd.*, No. 23-cv-00077-EMC (N.D. Cal. Jan. 23, 2024).
- OSM Nominatim usage policy: https://operations.osmfoundation.org/policies/nominatim/
- WiGLE API terms: https://api.wigle.net/ · Flickr API terms: https://www.flickr.com/services/api/tos/

This document is engineering context, not legal advice.
