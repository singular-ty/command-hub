# Hub dev playbook — repo map and architecture

Stack: Next.js (App Router) + TypeScript + Tailwind, Node 22, vitest for tests, Docker image `command-hub:latest`
served on 127.0.0.1:3100 (docker-compose.yml, loopback only). Ollama runs on the Windows host and is reached from the
container at http://host.docker.internal:11434.

## Folders
- `app/<route>/page.tsx` — pages. `app/api/<name>/route.ts` — API routes (`export const dynamic = "force-dynamic"`,
  `export const runtime = "nodejs"`). Every API route calls `requireHubAuth(req, { surface: "<name>" })` first; mutating
  routes add `requireInSecureMode: true`.
- `lib/<domain>/` — server logic. Key domains: `harmonic/` (Harmonic Resonance brain: SIGIL2VEC compiler, Fourier spiral
  memory, gateway), `companion-ai/` (this companion), `nex/` (gated tool surface), `security/` (api-auth, commander-token,
  audit-log, request-guard), `modules/` (module registry + plugin SDK + signed marketplace index), `pod-providers/`
  (Runpod/Vast/Akash behind spend cap), `signalframe/` (team bus, WhisperMesh transports), `llm/` (provider core).
- `components/` — React components (client components start with "use client"). Layout: `components/layout/sidebar.tsx`,
  `header.tsx`; pages use `<div className="hub-shell ..."><Sidebar/><div className="hub-shell-main"><Header/>...`.
- `modules/<id>/module.json` — disk-scanned module manifests. `public/registry/modules.json` + `.sig` — signed
  marketplace index. Add-in frameworks: `lib/harmonic/addins.ts` and `lib/companion-ai/addins.ts` (manifest JSON,
  dependency-ordered one-click install, signed cross-hub packs via scripts/*-addins-pack.mjs + scripts/install-addin.mjs).
- `docs/` — design docs; `docs/progress/BUILD_LOG.md` and `docs/progress/TEST_MATRIX.md` are updated with every change.
- `tests/*.test.ts` — vitest (node environment). Live tests that need Ollama are opt-in via env flags.
- `local-data/` and `data/` — runtime state (git-ignored; docker volumes). Secrets live only in `.env.local` (chmod 600).
