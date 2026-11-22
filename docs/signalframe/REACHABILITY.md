# SignalFrame reachability audit — `lib/signalframe-bridge.ts`, `lib/signalframe-markdown.ts`

Date: 2026-11-14 (UTC) · branch `feature/signalframe-whispermesh-rebuild` · audited on top of `fix: shadowrelay truth-only status` (483f958)
Status labels: **DOCUMENTED** = observed with the commands below · **NOT PROVEN** = not established.

## Method

All searches exclude `node_modules/`, `.next/`, `*.tsbuildinfo`.

| Check | Command (abridged) | Result |
|---|---|---|
| Static imports by module specifier (alias `@/lib/...`, relative `./` `../`, any extension) across `*.ts *.tsx *.js *.mjs *.cjs *.json` | `rg -e 'signalframe-bridge' -e 'signalframe-markdown'` | **0 code hits.** Only prose in `MERGE_MANIFEST.md`, `CommandHub_Manifest.md`, `docs/WHISPERMESH_SSE_BRIDGE.md`, `docs/SIGNALFRAME_CONSOLE.md` |
| Exported symbols | `rg -w signalFrameBridge SignalFrameBridge highlightSyntax` | 0 consumers. (`app/terminal/page.tsx` defines its *own* local `highlightSyntax`.) |
| `renderMarkdown` / `parseMarkdown` consumers | `rg 'renderMarkdown\|parseMarkdown'` | None import `lib/signalframe-markdown`. `components/frame/message-bubble.tsx` imports the **different** `lib/markdown.ts`; `app/intelligence/messages` and `lib/offsec/report` define their own. |
| Dynamic imports with computed specifiers | `rg 'import\(\s*[\`a-zA-Z]'` | 0 hits |
| Barrel re-exports | `rg 'export \* from'` in lib/components/hooks | Only `lib/train/index.ts`, `lib/mesh/index.ts`; neither re-exports these modules. No `lib/index.*`, no `lib/signalframe/index.*` |
| Tests / dev routes | `tests/`, `app/test-harness`, `app/integration-tests`, all of `app/` | 0 references |
| Runtime global | `window.signalframe.bridge` | Bound by `lib/signalframe/whisper-bridge-client.ts` (`bindSignalFrameBridgeApi`), **not** by `lib/signalframe-bridge.ts` |
| Live `/signalframe` path | `app/signalframe/page.tsx` → `signal-frame-workspace.tsx` → `hooks/useSignalFrame.ts` (+ enhanced-frame-window, control-panel, frame-tabs, team-collab-panel, frame-template-menu) | SEND uses `/api/signalframe/messages` + `/api/s3v3n-panel` + whisper-bridge-client. Neither audited module is on this path. |
| Legacy workspace route | `components/workspace/signal-frame.tsx` → `frame-manager.tsx` → `components/frame/*` | `components/workspace/signal-frame.tsx` is itself **not imported by any route** (also dormant; not moved in this pass). |

## `dangerouslySetInnerHTML` check

DOCUMENTED: output of `lib/signalframe-markdown.ts` reaches **no** `dangerouslySetInnerHTML` sink
(it has no importers). Therefore the conditional "safe signalframe markdown rendering" fix
(react-markdown replacement) is **not triggered** in this pass.

Note on the unsafe helper itself (why it must not be revived as-is): `renderMarkdown` performs
regex substitution into HTML **without escaping input**, and its link regex
(`/\[([^\]]+)\]$$([^)]+)$$/`) is malformed (v0 `$$` artefact). If ever wired to an HTML sink
it would be an XSS vector. Any future SignalFrame markdown must use `react-markdown` with no
raw HTML and a link-protocol allowlist (http, https, mailto, relative).

Adjacent observation (out of scope, not changed): `components/frame/message-bubble.tsx` renders
`lib/markdown.ts#parseMarkdown` via `dangerouslySetInnerHTML`. `lib/markdown.ts` escapes input first
and allowlists link protocols, and its component chain is not reachable from any route (see table).
Listed for a later hardening pass.

## `lib/signalframe-bridge.ts` behaviour (why it must not leak into the live UI)

- `sendMessage` schedules an invented `Echo: <content>` reply with model `whisper-mesh-v1` and
  `processingTime: Math.random() * 1000` after a random 0.5–2 s delay — simulated AI reply.
- `injectSocket` sets `connectionStatus = "connected"` without any handshake.

## Verdict

- DOCUMENTED: no static, dynamic, barrel, test, dev-route, or runtime-global consumer of either module.
- DOCUMENTED (after the archive commit): `npx tsc --noEmit` shows no new errors and `next build`
  result is recorded in ENGINEERING_LOG.md — a build that compiles every route with the files moved
  is evidence that no route imports them.
- NOT PROVEN: that no out-of-repo consumer (another repo, a copy-pasted snippet) depends on them.

Action: both files moved, unmodified apart from the path, to
`lib/_quarantine/signalframe-dormant/` (already excluded from `tsc` via `tsconfig.json` →
`exclude: ["lib/_quarantine"]`) with a `DORMANT.md` label. They are **ARCHIVAL / RECONSTRUCTED**
v0 material, not deleted.

## Security commit A — re-verification and regression lock (2026-11-14)

Re-ran the reachability search on `c45a342` (direct / barrel / dynamic imports, legacy components,
test/demo routes, `dangerouslySetInnerHTML`, `parseMarkdown`, `renderMarkdown`, `highlightSyntax`).
Result unchanged: the regex helper lives only at `lib/_quarantine/signalframe-dormant/` and has no
importer; live SignalFrame renders `displayContent` / `content` as React text children (auto-escaped).
Verdict **UNREACHABLE → quarantine path**; no react-markdown dependency added (none needed: no HTML sink).

Locked by `tests/signalframe/markdown-safety.test.ts`:
- transitive import graph from `app/signalframe/**` + `app/api/signalframe/**` (static, dynamic, `require`,
  re-exports) must not reach `lib/_quarantine/**`, `signalframe-markdown`, or `lib/markdown.ts`;
- no raw-HTML sink (`dangerouslySetInnerHTML`, `innerHTML=`, `insertAdjacentHTML`, `document.write`,
  `eval`, `new Function`) in the SignalFrame part of that graph;
- no file outside the quarantine imports it in any form;
- 12 hostile fixtures (`<script>`, `<img onerror>`, `<svg onload>`, `javascript:` / obfuscated / `data:` links,
  attribute breakout, `iframe srcdoc`, nested markdown, unclosed fence, comment tricks, autolink) × RAW and
  FILTERED rendered through the live `MessageBubble`: zero elements/attributes created from input.
- Mutation check: wiring `dangerouslySetInnerHTML` + a quarantine import into `message-bubble.tsx` → 19 failures.

Still out of scope (not SignalFrame, not reachable from `/signalframe`): `components/frame/message-bubble.tsx`
(legacy, uses escape-first `lib/markdown.ts`), `app/terminal`, `app/intelligence/messages`,
`app/markdown-editor`, `components/CommandHub/legacy/MarkdownEditor.tsx` HTML sinks.
