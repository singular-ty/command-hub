---
title: Ghostlight Vault
slug: vault
section: Surfaces
sectionOrder: 30
order: 30
status: PARTIAL
href: /vault
summary: Local vault search and MCP/REST. The process can be up without any ChatGPT export ingested.
---

## What it does

`/vault` is Ghostlight Vault: search a local corpus (typically a ChatGPT export) and expose MCP + REST for other AI nodes. A compose sidecar can publish the vault on `127.0.0.1:8765`. `/obsidian-vault` is a related local-notes surface (`OBSIDIAN_VAULT_PATH`).

## Status

**PARTIAL** (Truth Lens audit). The vault MCP process has been observed up on FORTUNE (`GET :8765/mcp` returned **401** without a bearer — fail-closed). Hub `GET /api/ghostlight/search` returned 401. ChatGPT export ingest is **unverified** and should be treated as **not imported**. A running MCP process is not proof that a corpus is loaded.

EchoNexus "MCP bridges" in the hub are a **policy engine** (default-deny YAML), not a standalone EchoNexus MCP server. That standalone server remains **PLANNED**.

## Prerequisites

- Vault module at `modules/ghostlight-vault`
- A token in the vault env file (never commit it)
- An imported export if you want search results

## Environment (names only)

`GHOSTLIGHT_VAULT_URL`, `GHOSTLIGHT_VAULT_TOKEN`, `GHOST_PASSPHRASE`, `OBSIDIAN_VAULT_PATH`, `HUB_VAULT_BASE`

Do not let a companion or other agent `secrets.read_raw` these tokens. That deny is policy even before the permission gates are built.

## Setup

1. Keep vault credentials in a gitignored env file (on the G18, compose has used `.env.ghostlight`).
2. Start the sidecar with the hub compose override, or run the vault module as documented in `docs/GHOSTLIGHT_VAULT.md`.
3. Import a ChatGPT export only through the vault's documented ingest path. If ingest has not been done, the UI should stay honestly empty.

## How to verify

- `GET http://127.0.0.1:8765/mcp` without a token returns 401
- After ingest, a token-authenticated search returns real hits. Until then, document the vault as empty / unverified
- `/vault` page returns 200

## Troubleshooting

- **401 on MCP** — expected without a bearer. Not a crash.
- **No hits** — ingest may never have been run. Do not invent fixtures and label them as the operator's archive.
