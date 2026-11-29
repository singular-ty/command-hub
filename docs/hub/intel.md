---
title: Intelligence suite
slug: intel
section: Surfaces
sectionOrder: 30
order: 60
status: PARTIAL
href: /intelligence
summary: Intel Graph, OSINT, threat intel, Kepler, CCTV, DB Search, and related connectors. Keyed sources stay unavailable until configured.
---

## What it does

`/intelligence` is the suite home. Primary surfaces include Intel Graph (`/intelligence/graph`), the kanban investigator, OSINT, threat intel, Shodan, CCTV, DB Search, Hunter, SIGINT/Signal, Kepler, vault streams, and the map. OffSec person-recon and iKy are documented with the [OffSec lab](/docs/offsec) because they share the same lawful-use rules.

## Status

**PARTIAL**. Many modules have real routes and tests in this repo (Intel Graph, connector mesh, DB Search, Kepler engine, threat-intel, person-recon, iKy). Paid or keyed connectors are needs-key until you set them. A 200 on the page is not a live enrichment. iKy was validated on a box install in an earlier PR; it is **UNKNOWN on the G18** unless you have run it there.

## Prerequisites

- Lawful, authorized scope for any recon
- Optional API keys for the connectors you actually use
- Optional local Postgres/SQLite for DB Search
- Optional local gazetteer / evidence dirs for Kepler

## Environment (names only)

Common: `SHODAN_API_KEY`, `CENSYS_API_ID`, `CENSYS_API_SECRET`, `VIRUSTOTAL_API_KEY`, `ABUSEIPDB_API_KEY`, `GREYNOISE_API_KEY`, `OTX_API_KEY`, `SEARXNG_URL`, `NEXT_PUBLIC_MAPBOX_TOKEN`, `INTEL_GRAPH_DATA_DIR`, `INVESTIGATOR_DATA_DIR`, `DB_SEARCH_DATABASE_URL`, `DB_SEARCH_SQLITE_PATH`, `KEPLER_ENGINE_DATA_DIR`, `KEPLER_GAZETTEER_DIR`, `KEPLER_OLLAMA_MODEL`, `CCTV_CONNECT_ENABLED`, `IKY_OSINT_ENABLED`, `IKY_API_URL`, `PERSON_RECON_ENABLED`, `HIBP_API_KEY`, `DEHASHED_API_KEY`, `LEAKLOOKUP_API_KEY`, `INTELX_API_KEY`, `SECURITYTRAILS_API_KEY`, `FLICKR_API_KEY`, `WIGLE_API_NAME`, `WIGLE_API_TOKEN`

Prefer server-side keys over `NEXT_PUBLIC_*` twins. Leave a name unset to keep that connector honestly unavailable.

## Setup

1. Open `/intelligence/graph` as the primary intel surface.
2. Set only the connector names you have a legal basis to use.
3. For DB Search, point `DB_SEARCH_DATABASE_URL` or `DB_SEARCH_SQLITE_PATH` at a database you are allowed to query. The console is intended to be read-only.
4. Person-recon is off by default and expects scope, lawful basis, and an attestation per lookup.

## How to verify

- Suite pages return 200
- A connector without a key reports needs-key or unavailable
- DB Search without a URL should say no DB is configured

## Troubleshooting

- Map tiles need `NEXT_PUBLIC_MAPBOX_TOKEN` (this one is public by nature)
- CCTV connect is gated by `CCTV_CONNECT_ENABLED` and should stay off unless you intend to attach feeds
- Breach or leak connectors must not import secrets into git or screenshots
