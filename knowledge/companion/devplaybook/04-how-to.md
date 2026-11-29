# Hub dev playbook — how to add things

## A page
1. `app/<route>/page.tsx` (server component wrapper) rendering a client component from `components/<area>/`.
2. Use the hub shell: `<div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]"><Sidebar /><div className="hub-shell-main"><Header title="..." /><main className="mx-auto max-w-6xl space-y-4 p-6">…</main></div></div>`.
3. Add a nav entry via a module manifest (`modules/<id>/module.json` with `route` and `nav`).

## An API route
`app/api/<name>/route.ts` with `dynamic`/`runtime` exports, `requireHubAuth` first, JSON body parsed defensively
(`await req.json().catch(() => ({}))`), validated inputs, `NextResponse.json({ ok, ... })`, honest errors.

## A module / marketplace add-in
1. Manifest fields: id, name, version (semver), description, route, nav, permissions (ui|read|dev|messaging|ai|privacy|ops),
   entry:null, kind:"route", lattice_sync:false, sdkVersion "1.0.0", publisher, license, category.
2. Built-in add-ins: add to an add-ins manifest JSON (e.g. `lib/companion-ai/addins.manifest.json`) with `requires`,
   `actions`, `files`; install = local runtime switch plus an optional real installer step.
3. Marketplace: add the entry to `public/registry/modules.json` and re-sign with `node scripts/sign-registry.mjs`
   (operator key in local-data, never committed). Unsigned indexes are shown as unverified and cannot install.
4. Cross-hub: `node scripts/companion-addins-pack.mjs` → sign index → `node scripts/install-addin.mjs <index> <id>`.

## A test
`tests/<area>.test.ts` with `import { describe, it, expect } from "vitest"`; use temp dirs via env overrides
(e.g. `COMPANION_DATA_DIR`) so tests never touch real data.
