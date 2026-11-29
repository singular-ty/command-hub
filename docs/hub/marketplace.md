---
title: Marketplace modules
slug: marketplace
section: Surfaces
sectionOrder: 30
order: 100
status: PARTIAL
href: /marketplace
summary: In-hub module marketplace and the modules list. Signed registry publishing is optional and off until configured.
---

## What it does

`/marketplace` and `/modules` list add-in modules shipped under `modules/` (Intel Graph, DB Search, Ghostlight, iKy, connector mesh, compute fabric, and others). A signed remote registry is optional.

## Status

**PARTIAL**. The pages and many module packages exist in this tree. A remote `REGISTRY_INDEX_URL` / `REGISTRY_PUBLIC_KEY` pair is only used if you set it. Do not treat an unsigned or empty index as a verified catalog.

## Environment (names only)

`REGISTRY_INDEX_URL`, `REGISTRY_PUBLIC_KEY`, plus the per-module names on the [environment](/docs/environment) page (for example `DB_SEARCH_*`, `IKY_*`, `GHOSTLIGHT_*`).

## Setup

1. Open `/modules` or `/marketplace`.
2. Enable a module only after you have its env names and a lawful use.
3. Leave the remote registry unset to stay on the local tree.

## How to verify

- `/marketplace` and `/modules` return 200
- A module that needs a key should show as needs-key, not as a fake live feed

## Troubleshooting

- Marketplace install state persists under `data/` or `local-data/` (compose volumes). A fresh volume looks like a fresh install
