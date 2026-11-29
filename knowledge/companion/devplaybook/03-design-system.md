# Hub dev playbook — UI/UX design system

- Default theme: dark "blackframe" — near-black background `#05070a` (`--ghost-bg`), soft ink
  `rgba(226,232,238,.92)` (`--ghost-ink`), dim `--ghost-dim`, hairlines `--ghost-line`, accent steel `#b9c6cf`
  (`--ghost-accent`), danger `#d26a5c`. Tailwind zinc scale for panels: `border-zinc-800 bg-black/40`.
- Light theme: "porcelain" — `--gl-porcelain #f7f7f5`, elevated `#ffffff`, ink `#171717`, borders
  `rgba(23,23,23,.12)`. Toggled by `html.light` / `data-theme="light"` (key `hub-theme-mode`). Use tokens or zinc
  classes so the porcelain remaps apply; avoid hard-coded hex backgrounds.
- Accents: emerald for OK/RUNNABLE, amber for PARTIAL/pending approval, rose/red for errors and destructive,
  sky/cyan for information, violet for brain/glyph/harmonic visuals.
- Components: `.ghost-btn`, `.ghost-input`, small uppercase tracking-wider labels (`text-[10px] uppercase
  tracking-wider text-zinc-500`), lucide-react icons at 12–16 px, monospace for ids/glyphs/metrics.
- Layout: every hub page = Sidebar + Header + `main.mx-auto.max-w-6xl.p-6`. Mobile-first spacing; no layout shift.
- Always show state honestly: loading, empty, not configured (with the exact env key), error text.
