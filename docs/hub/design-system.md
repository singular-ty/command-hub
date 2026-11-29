---
title: Design system
slug: design-system
section: Getting Started
sectionOrder: 10
order: 25
status: RUNNABLE
summary: Operator-approved blackframe / porcelain tokens and the shared HubModuleShell every module page must use.
---

Command Hub has one visual language. New modules inherit it; they do not ship a private theme.

The canonical write-up is `docs/DESIGN_SYSTEM.md` in the repository root. The rules that matter when you add a page:

1. Wrap the page in `HubModuleShell` from `components/layout/hub-module-shell.tsx`. That is the GB-76 sidebar, header, hub-shell layout, and ghost-grid background.
2. Color comes from `app/globals.css` tokens: `--ghost-*` (blackframe dark) and `--gl-*` (porcelain light). In light mode `--ghost-*` remaps onto porcelain so you do not keep a black chat frame on a light page.
3. Use `.ghost-btn`, `.ghost-input`, `.ghost-chip`, `.hub-wireframe`, `.ghost-glass`, and `.ghost-brackets`. Corners are 2px, not 10px cards or pills.
4. The steel accent is `--ghost-accent` (`#b9c6cf`). Do not invent a teal or neon-purple module chrome.
5. Do not add a second sidebar, a page-local `--cai-*` (or similar) palette, or the older `components/app-shell.tsx` GHOSTLIGHT shadcn chrome.

Semantic color already in the system: emerald for OK / RUNNABLE, amber for PARTIAL / pending, `--ghost-danger` for errors, sky/cyan for information.

If you must change a global token, the change will fail `tests/design-tokens-guard.test.ts` until it receives explicit review. Do not re-pin the snapshot to silence the test.
