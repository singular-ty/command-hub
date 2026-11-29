# Hub dev playbook — UI/UX design system

The canonical reference is `docs/DESIGN_SYSTEM.md` (also `/docs/design-system`).

- Default theme: dark "blackframe" — `--ghost-bg` `#05070a`, `--ghost-ink`, `--ghost-dim`, `--ghost-line`, steel `--ghost-accent` `#b9c6cf`, `--ghost-danger` `#d26a5c`.
- Light theme: "porcelain" — `--gl-porcelain #f7f7f5`, elevated `#ffffff`, ink `#171717`. Toggled by `html.light` / `data-theme="light"` (key `hub-theme-mode`). In light mode `--ghost-*` remaps onto porcelain. Avoid hard-coded hex backgrounds.
- Accents: emerald for OK/RUNNABLE, amber for PARTIAL/pending approval, rose/red for errors and destructive, sky/cyan for information. Do not invent a module-local palette.
- Components: `.ghost-btn`, `.ghost-input`, `.ghost-chip`, `.hub-wireframe`, `.ghost-glass`, `.ghost-brackets`. Corners are 2px. lucide-react icons at 12–16 px, monospace for ids/glyphs/metrics.
- Layout: every module page wraps in `HubModuleShell` (`components/layout/hub-module-shell.tsx`) — GB-76 Sidebar + Header + `hub-shell` + `ghost-grid-bg`. Do not use `components/app-shell.tsx` for new modules.
- Always show state honestly: loading, empty, not configured (with the exact env key), error text.
- Changing global tokens fails `tests/design-tokens-guard.test.ts` until explicitly reviewed.
