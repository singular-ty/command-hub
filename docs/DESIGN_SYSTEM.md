# Command Hub design system

Operator-approved visual language for every module. New surfaces inherit this
system; they do not invent a parallel theme.

The live reference pages are the GB-76 home shell (`/`), `/docs`, and
`/echonexus`. Tokens live in `app/globals.css`. The shared page chrome is
`components/layout/hub-module-shell.tsx`.

## Default theme: blackframe (dark)

Dark is the default (`html.dark`, FOUC guard in `app/layout.tsx`).

| Token | Value | Use |
|---|---|---|
| `--ghost-bg` | `#05070a` | Page and panel ground |
| `--ghost-ink` | `rgba(226, 232, 238, 0.92)` | Primary text |
| `--ghost-dim` | `rgba(196, 206, 216, 0.55)` | Secondary text |
| `--ghost-faint` | `rgba(196, 206, 216, 0.28)` | Hints, timestamps |
| `--ghost-line` | `rgba(196, 206, 216, 0.14)` | Hairline borders |
| `--ghost-line-strong` | `rgba(196, 206, 216, 0.32)` | Focus / active edges |
| `--ghost-accent` | `#b9c6cf` | Steel accent (not teal, not neon purple) |
| `--ghost-accent-soft` | `rgba(185, 198, 207, 0.12)` | Accent wash |
| `--ghost-danger` | `#d26a5c` | Errors, destructive |

`--hub-accent` (and `-soft`, `-glow`, `-border`) follows `data-accent`. The
default Ghostlight accent is steel `#a3a3a3`. Module pages should use these
tokens or zinc utility classes that the porcelain remaps already cover.

## Light theme: porcelain

Toggled by `html.light` / `data-theme="light"` (localStorage key `hub-theme-mode`).

| Token | Value |
|---|---|
| `--gl-porcelain` | `#f7f7f5` |
| `--gl-porcelain-elevated` | `#ffffff` |
| `--gl-porcelain-soft` | `#fafaf8` |
| `--gl-ink` | `#171717` |
| `--gl-ink-muted` | `#404040` |
| `--gl-border` | `rgba(23, 23, 23, 0.12)` |

In light mode the same `--ghost-*` names remap onto the porcelain tokens so
components written against `--ghost-ink` / `--ghost-bg` do not keep a black
frame on a light page. Prefer tokens over hard-coded hex backgrounds.

## Semantic color (existing accents, not a new palette)

- OK / RUNNABLE: emerald (`#34d399`, `data-accent="emerald"`)
- PARTIAL / pending approval: amber
- Error / destructive: `--ghost-danger` / rose
- Information: sky / cyan
- Brain / glyph / harmonic: violet, used sparingly and never as a page chrome color

## Typography and chrome

- Titles: monospace, uppercase, wide tracking (see `Header`, `.hub-wireframe-title`, `.ghost-label`)
- Body: Inter via the root layout
- Metrics, ids, glyphs: ui-monospace / Menlo
- Buttons: `.ghost-btn` (2px radius, mono, uppercase)
- Inputs: `.ghost-input` (2px radius, token borders)
- Chips: `.ghost-chip` (2px, not pills)
- Panels: `.hub-wireframe`, `.ghost-glass`, `.ghost-brackets` — sharp 2px corners, L-bracket ticks, hairline borders
- Background texture: `.ghost-grid-bg` (reticle field + vignette). Home also uses `.grid-bg`.
- Scrollbars: the global 6px track in `globals.css` / `.ghost-scroll`
- Icons: lucide-react at 12–16px; `.hub-shell svg.lucide` must not shrink

Do not introduce 10px “SaaS card” radii, pill buttons, circular chatbot avatars
as the section chrome, or a module-local color palette (`--cai-*` hardcoded
hex, or similar).

## Layout inheritance

Wrap every module page in `HubModuleShell`:

```tsx
import { HubModuleShell } from "@/components/layout/hub-module-shell"

export default function SignalFramePage() {
  return (
    <HubModuleShell title="SignalFrame">
      {/* module content only — no second sidebar or page-local theme */}
    </HubModuleShell>
  )
}
```

This provides:

- `components/layout/sidebar` (GB-76 restored shell)
- `components/layout/header` (theme toggle, workspace switcher)
- `.hub-shell` / `.hub-shell-main` / `.hub-shell-scroll`
- `.ghost-grid-bg` and `text-[color:var(--ghost-ink)]`

`components/app-shell.tsx` is the older GHOSTLIGHT / shadcn sidebar. It is not
the operator-approved GB-76 chrome. Do not adopt it for new modules.

The hash-pinned home page (`app/page.tsx`) already uses Sidebar + Header +
hub-shell directly; leave it unless a hash-integrity review re-pins it.

## Changing tokens

`tests/design-tokens-guard.test.ts` snapshots the approved `--ghost-*`,
`--gl-*`, and default `--hub-accent*` declarations in `app/globals.css`.
A failure means the global palette changed and needs explicit review. Do not
silently update the snapshot to “make the test pass.”

Playwright visual coverage (`tests/e2e/visual-theme.spec.ts`) baselines
desktop and one narrow width, in both themes, and checks sidebar continuity
across `/`, `/docs`, `/echonexus`, and `/companion`.
