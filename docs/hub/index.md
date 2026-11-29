---
title: Overview
slug: index
section: Getting Started
sectionOrder: 10
order: 10
status: RUNNABLE
summary: How to use this documentation, how status badges work, and where to start.
---

Command Hub is the operator interface for Singular/ty Defense Solutions. These pages document **setup and configuration** for every hub section that needs it, so you can install the hub, fill `.env.local`, and find your way around.

This site is rendered from Markdown in `docs/hub/`. Edit those files and rebuild to update a page. No secrets belong in the docs or in git.

## Status badges

Build status is a separate axis from evidence class (OBSERVED / DOCUMENTED / INFERRED / UNKNOWN). Badges used here:

| Badge | Meaning |
|---|---|
| **RUNNABLE** | The path exists in this hub tree and has been exercised enough to follow. |
| **PARTIAL** | Real code or a real UI exists, but a live dependency, merge, or verification is still missing. |
| **PLANNED** | Design, research, or a patch exists; it is not shipped in the branch this image was built from. |
| **IN PROGRESS** | Work is underway and **should not be treated as ready to run**. |

For the local-AI push (companion, EchoNexus registry, Ghostlight MCP bridges, Heimdall permission/router layer, AXIOS symbolic training, Kairos Forge deploy), badges are capped by Truth Lens's honesty audit (`docs/progress/LOCAL_AI_STATUS.md` at `f88da9b`). Nothing in those rows is badged higher than that audit.

## Start here

1. [Install on Windows / WSL + Docker](/docs/install)
2. [Environment variables](/docs/environment) — names only; values live in `.env.local`
3. [G18, Ollama, and Hermes](/docs/g18-ollama-hermes) — measured on the operator laptop
4. Then open the section you are configuring from the left nav

## Honesty notes

- A page that returns HTTP 200 is a shipped UI, not proof that the backend is fully wired.
- `/api/health` is **not** on the running image today (404, OBSERVED). [Stack Health](/docs/stack-health) documents Ohm Sentinel's unmerged PR #3 as **PARTIAL / pending**.
- ChatGPT export ingest into Ghostlight is **unverified** and should be treated as not imported.
- Conversation is not implementation. If a squad note and the checkout disagree, the checkout and the audit win.

Repo home: private `singular-ty/command-hub`.
