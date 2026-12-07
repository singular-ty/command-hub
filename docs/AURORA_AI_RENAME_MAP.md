# AURORA BLACK — AI rename map (t1758u / GB-103)

Status: **approved and applied** (t1778u — operator: "name the ai however you'd like").
The table in §3 was applied exactly as proposed, including **OMEGA SENTINEL**.
**Ghostlight Vault stays Ghostlight Vault** (not OBSIDIAN VAULT): the ChatGPT
plugin and tunnel use that name. See §3.2.

Inventoried at `859070c`; proposal doc at `cba4619`. Implementation is add-only:
display names, titles, nav labels, persona registry, and pack titles changed;
old ids and old names remain aliases; all routes stay; no feature dropped.
Persona names are hub artifacts. They are never Grok Bot's identity, and Grok Bot
must not claim to be AXIOS, Heimdall, EchoNexus, or any name in this table.

Times below are America/Los_Angeles.

---

## 1. Naming locks (do not break)

| Lock | Rule |
| --- | --- |
| Companion → EchoNexus | The Command Hub companion is named **EchoNexus** on screen (operator direction, 2026-11-30). |
| AXIOS | Keep the name. Standard display: **AXIOS — Eye of Truth**. Do **not** add vesica framing. `Axiom` is a rejected alias (already in the VEDIC AXIOS pack `reject_aliases`) and is **not adopted**. |
| Heimdall | Keep the name. Venice pack **Heimdallr / HOFUD** stays an alias of Heimdall, not a second engine. |
| Shadow Reclamation | Heimdall / Reclaim protocol name. **Keep.** Never rename to Veil, Shadow Veil, or Shadow-Veil. |
| HOFUD handshake | Admit Operator signal; reject bare **Sentinel**, **Axiom**, and **Shadow-Veil** as false identities. The proposed compound **OMEGA SENTINEL** is a display name in the operator's brand style, not a bare Sentinel identity. Veto it if that is too close. |
| Style for everything else | Two-word command names in the **OMEGA SENTINEL / OBSIDIAN WARDEN / OMEGA SYSTEM** register. One distinct name each, with a one-line role. |
| Vendors | Do not rename third-party products: Venice, Ollama, OpenAI / GPT, xAI / Grok, Groq, Mistral, NVIDIA NIM, Whisper, Hermes Agent (Nous Research), v0. |

---

## 2. Inventory (current display names)

### 2.1 Persona engines (canonical roster)

Source of truth: `lib/engines/personas.ts` (`PersonaId`), `components/engines/EngineChat.tsx` labels, `lib/ai/ops-router.ts` `ALLOWED_ENGINES`, `/ai/engines` header.

| Id | Current display name | Role (as shipped) | Other labels found | Surfaces |
| --- | --- | --- | --- | --- |
| `axios` | AXIOS — Eye of Truth | Analysis and truth-seeking engine. Evidence ladder, competing hypotheses, no invented access. | AXIOS; Axios (Vedic); AXIOS · Eye of Truth; VEDIC AXIOS; Truth Lens / AXIOS; AXIOS Command Deck | `/ai/engines`, `/intel/truth-lens`, `/api/engines/axios`, Venice pack `axios-vedic`, SYMTRAIN student `axios`, S3v3n Panel seat `axios` |
| `heimdall` | Heimdall — watch & defense | Defensive security analyst: logs, configs, alerts, severity, defensive next steps. | Heimdall; Heimdallr / HOFUD; Watchful Eye | `/ai/engines`, `/ops/heimdall`, `/api/engines/heimdall`, Venice pack `heimdallr`, SYMTRAIN student `heimdall`, ops-router provider id `heimdall` |
| `ghostlight` | Ghostlight — recall & search | Recall assistant: notes, search queries, cited summaries of pasted material. | Ghostlight; Ghostlight Core | `/ai/engines`, Venice pack `ghostlight` |
| `echonexus` | EchoNexus — synthesis | Synthesis engine: merge viewpoints/drafts into one plan, flag contradictions. | EchoNexus; Echo (persona stub) | `/ai/engines`, ops-router `echonexus`, SYMTRAIN student `echo` |
| `nova_prime` | Nova Prime — planner | Planner: goals → short, ordered, testable plans with owners and checkpoints. Ethics Council spine (doctrine). | Nova Prime; Nova | `/ai/engines`, ops-router `nova_prime`, voice status “Nova Prime / Singularity IP TTS” (TTS seat label, not a second persona) |
| `shadowvox` | Shadowvox — voice & script | Voice/script writer: spoken scripts, call outlines, polite human-sounding lines. | Shadowvox | `/ai/engines`, ops-router `shadowvox` |
| `ob1` | OB-1 — operator copilot | General Command Hub copilot: explain modules, debug setup, suggest next steps. | OB-1 | `/ai/engines`, ops-router `ob1` |

### 2.2 Operator-facing AI surfaces (IA + route titles)

| Current display name | Current route | Where the label lives | What it actually is |
| --- | --- | --- | --- |
| AI Hub / AI Hub overview | `/ai` | `lib/aurora/ia.ts`, section index | Section, not a persona. |
| Engines (AI Ops); AI OPS HUB — BEAST MODE | `/ai/engines` | IA; `Header title` on the engines page | Persona-engine board + Beast AI Ops provider rail. |
| Companion AI; Companion Assistant; displayName `Companion` | `/ai/companion`; `/device-bridge-mobile/assistant` | IA; page titles; `lib/companion-ai/hub.ts` | Operator companion / AI twin with tools. This is the seat that must become EchoNexus on screen. |
| Operator Assistant; OPERATOR TWIN v1 — LOCAL VAULT | `/ai/assistant` | IA title vs page title disagree today | Local vault-retrieval Twin (`lib/ai/operator-twin.ts`). Honest: retrieval, not a full persona clone. SYMTRAIN student `twin`. Venice pack `Operator Twin (retrieval)`. |
| EchoNexus; EchoNexus Prime 42 | `/ai/echonexus` | IA vs page title | EchoNexus **platform console** (router, inter-AI chain, GhostRoot, packs, add-ins). Separate from the synthesis *persona* and from the companion seat. |
| EchoNexus Signal Lock | `/ai/skills` | IA (non-primary); skills page | Hub skill pack. Canonical id `aurora-signal-lock`, alias `echonexus-signal-lock`. |
| Venice; VENICE — PRIVATE INFERENCE | `/ai/venice` | IA; page header | Operator-owned Venice inference + local character packs. Vendor name, keep. |
| Triadic Local AI; TRIADIC LOCAL AI — COMMAND HUB SEAT | `/ai/triadic` | IA; page header | Local hub AI seat: Ollama brainstem, DIMM quota, Ghostlight MCP, mesh chain. |
| Brain Hemisphere; Brain Hemisphere Runtime | `/ai/brain` | IA; page header | Kotlin / TS brain runtime. Control-plane cross-link at `/ops/control-plane`. System, not a persona. |
| NEX; NEX Agent | `/ai/nex` | Page header `NEX`; IA `NEX Agent` | Operator-facing **agent identity layer** (context → GhostRelay route → tools → transcript). Not a model. |
| SYMTRAIN; Σ3D-SYMTRAIN — TRAIN LANE | `/ai/symtrain` | IA; page header | Teacher→Student train lane. Default Teacher = Dev Operator. System, not a persona. |
| Voice / Sound / AI Caller | `/ai/voice`, `/ai/sound` | IA; tab labels | Feature surfaces, not personas. Voice/script persona is Shadowvox. |
| Heimdall | `/ops/heimdall` | IA (Operations) | Heimdall ops console (same kept name). Includes Reclaim / Shadow Reclamation. |
| Truth Lens; Truth Lens / AXIOS | `/intel/truth-lens` | IA; page title; “AXIOS Command Deck” | Intel surface for AXIOS. Not a second engine. |
| Dev Operator AI; DEV OPERATOR AI · learn/adapt · Operator Panel / Assistant | `/dev/operator` | IA; page header | Learn/adapt operator workbench. Designated SYMTRAIN Teacher. |
| Ghostlight Vault; GHOSTLIGHT VAULT | `/vault` | IA; vault header | Vault search product (MCP + REST). Related to the Ghostlight persona, but not itself a chat engine. |
| S3v3n Panel of Experts; Panel of Experts (live seats) | `/api/s3v3n-panel`; `/dev/tests` harness | API + test harness UI | Fan-out over real seats (ollama, axios, twin-rag, ghostlight-vault, owned cloud). |
| Harmonic Resonance AI | `/ai/brain` panels | `HarmonicPanel`, `HarmonicAddins` | Glyph-compile gateway into the brain. System brand, not a persona. |

### 2.3 Venice local packs (display names)

Under `data/venice-characters/`:

| Pack id | Current pack name | Bound to |
| --- | --- | --- |
| `axios-vedic` | VEDIC AXIOS | AXIOS persona / kernel. Aliases: AXIOS, Eye of Truth. Rejects: Axiom. Protocol: Shadow Reclamation. |
| `heimdallr` | Heimdallr / HOFUD | Heimdall. Aliases: Heimdall, HOFUD. |
| `ghostlight` | Ghostlight Core | Ghostlight Vault HTTP API. |
| `twin` | Operator Twin (retrieval) | Operator-twin local index. Notes already say Grok Bot ≠ this seat. |

### 2.4 Found, but not proposed as AI-persona renames

These use “engine”, “agent”, or a brand name but are not chat personas. Keep current names unless the operator asks otherwise.

- **Shadow Reclamation** — Reclaim / Heimdall protocol (keep; never Veil).
- **Kepler Intelligence Engine** (`/intel/map/engine`) — geospatial extraction, not an LLM persona.
- **Forecast Engine** (`/signal/forecast`) — symbolic forecast panel.
- **EchoPulse** — signal analysis tool.
- **Threat Field Engine**, SHDL runtime, compute-fabric engine, GlyphSnap engines — subsystems.
- **GhostRelay**, **GhostRoot**, **WhisperMesh**, **SignalFrame**, **SIGIL2VEC** — routing / fabric / protocol brands.
- **v0 Bridge** — bridge terminal, not a persona.
- Teacher / Student — SYMTRAIN role words. Student *labels* should follow the persona mapping once approved.
- Self-healing agent panel — component, no distinct public persona name to retitle in this pass.

### 2.5 Related chrome (not in the primary table)

Left over from earlier branding and worth a later pass, but out of scope for this AI-name review unless the operator says otherwise:

- “Ghostlight chrome” copy on `/ai/engines` and `/ai/venice`.
- “Singular/ty Command Hub” in Companion / Companion Assistant document titles.
- Launch chrome “SINGULARITY HUB — LAUNCH”.
- “AI OPS HUB — BEAST MODE” / Beast AI Ops (Beastwagon is a Signal Lab module; the AI board can drop Beast from its title).

---

## 3. Proposed mapping (for review)

Locked rows first, then one new name each. Old **ids stay**. Only the on-screen name changes in the planned implementation.

| Current display name | Proposed display name | One-line role | Decision |
| --- | --- | --- | --- |
| Companion AI / Companion Assistant / Companion | **EchoNexus** | Operator-facing companion inside the hub — tools, memory, and day-to-day work with the operator. | **Locked.** Routes `/ai/companion` and `/device-bridge-mobile/assistant` stay. Do **not** 301 them onto `/ai/echonexus` (that page is the Prime 42 console). |
| AXIOS — Eye of Truth / Axios (Vedic) / VEDIC AXIOS | **AXIOS — Eye of Truth** | Analysis and truth-seeking engine: separate claims from evidence, hold competing hypotheses, never invent access. | **Keep.** Standardize chrome to this form. Vedic material stays in the kernel/digest, not as a competing title. No vesica framing. Axiom not adopted. |
| Heimdall / Heimdall — watch & defense / Heimdallr / HOFUD | **Heimdall** | Watch and defense: review what the operator pastes, rate threats, give concrete defensive next steps. | **Keep.** Heimdallr / HOFUD remain aliases. |
| EchoNexus (synthesis persona) | **OMEGA FORGE** | Synthesis engine: merge viewpoints and drafts into one coherent plan and flag contradictions. | **Rename.** Frees the EchoNexus name for the companion. Id `echonexus` and “Echo (persona stub)” stay aliases of this seat. |
| Ghostlight / Ghostlight — recall & search / Ghostlight Core | **OBSIDIAN WARDEN** | Recall and search: organize notes, build queries, and summarize pasted material into cited bullets. | **Rename.** Flagship name. Vault product name is a separate optional row below. |
| Nova Prime / Nova Prime — planner | **OMEGA SENTINEL** | Planner and ethics spine: turn goals into short, ordered, testable plans with owners and checkpoints. | **Rename.** Compound flagship name, not bare Sentinel. |
| Shadowvox / Shadowvox — voice & script | **OBSIDIAN CADENCE** | Voice and script: natural spoken scripts, call outlines, and polite human-sounding lines. | **Rename.** Avoids “Veil” and leaves “Shadow” to Shadow Reclamation. |
| OB-1 / OB-1 — operator copilot | **OMEGA HELM** | Operator copilot: explain modules, debug hub setup, and suggest next steps. | **Rename.** |
| NEX / NEX Agent | **OMEGA ENVOY** | Operator-facing agent identity layer: assemble context, route, use granted tools, record a transcript. | **Rename.** Id `nex` and route `/ai/nex` stay. |
| Operator Assistant / Operator Twin (retrieval) / OPERATOR TWIN v1 | **OBSIDIAN TWIN** | Local vault-retrieval twin — search operator archives on-box; not a full persona clone and not Grok Bot. | **Rename.** Unifies the split IA/page titles. Route `/ai/assistant` stays. |
| Dev Operator AI | **OMEGA BENCH** | Learn/adapt operator workbench and SYMTRAIN Teacher seat. | **Rename.** Id `dev-operator` stays. |
| Triadic Local AI | **OMEGA SYSTEM** | Local Command Hub AI seat: Ollama brainstem, DIMM quota, vault MCP, and mesh chain. | **Rename.** Flagship name. Route `/ai/triadic` stays. |
| S3v3n Panel of Experts / Panel of Experts | **OMEGA PANEL** | Fan-out over real seats, score overlap honestly, pick a winner; no mock seats. | **Rename.** API path `/api/s3v3n-panel` stays as an alias. |
| AI OPS HUB — BEAST MODE / Engines (AI Ops) | **OMEGA OPS** | Provider and persona-engine board for the roster above. | **Rename chrome only.** Route `/ai/engines` stays. |

### 3.1 Keep as-is (related AI surfaces)

| Current display name | Proposal | Why |
| --- | --- | --- |
| EchoNexus Prime 42 (`/ai/echonexus`) | **Keep** as the EchoNexus platform console | Aligns with the companion's new on-screen name. Cross-link to `/ai/companion`. Do not merge the two routes. |
| EchoNexus Signal Lock (`/ai/skills`) | **Keep** | Skill of EchoNexus. Ids already aliased (`aurora-signal-lock` / `echonexus-signal-lock`). |
| Truth Lens / AXIOS (`/intel/truth-lens`) | **Keep** Truth Lens as the AXIOS intel surface | Not a second engine. |
| Shadow Reclamation | **Keep** | Protocol name. Never Veil. |
| Brain Hemisphere | **Keep** | Runtime / control-plane system name. |
| Harmonic Resonance AI | **Keep** | Brain gateway brand, not a persona. |
| SYMTRAIN / Σ3D-SYMTRAIN | **Keep** | Train-lane system name. Student labels follow the table above once approved. |
| Venice | **Keep** | Vendor. Local pack *titles* follow the persona mapping (VEDIC AXIOS → AXIOS — Eye of Truth, and so on). |
| Voice, Sound, AI Caller | **Keep** | Feature surfaces. |
| Kepler Engine, Forecast Engine, EchoPulse | **Keep** | Not chat personas. |

### 3.2 Optional (operator call)

| Current display name | Optional proposal | Note |
| --- | --- | --- |
| Ghostlight Vault | **DECIDED (t1778u): keep Ghostlight Vault.** Optional OBSIDIAN VAULT name is not adopted. | Product, not a persona. Stays **Ghostlight Vault** because the ChatGPT plugin and tunnel use that name. Route `/vault` unchanged. |

---

## 4. Implementation plan

Add-only. Approved t1778u and applied on `feat/aurora-black`.

1. **Display layer first:** `PERSONAS.name`, EngineChat labels, IA titles, `Header` titles, ops-router `EngineSpec.name`, SYMTRAIN student labels, Venice pack `name` (ids unchanged), companion `displayName`, panel chrome, train/handsfree/status labels.
2. **Ids stay, aliases added:** e.g. `nova_prime` remains the id; accept the old display string and any short form (“Nova”, “Nova Prime”) as aliases in the registry. Same for `ghostlight`, `echonexus` (synthesis), `shadowvox`, `ob1`, `nex`, `twin`, `companion`.
3. **Routes:** default is **label-only** — keep `/ai/companion`, `/ai/echonexus`, `/ai/assistant`, `/ai/nex`, `/ai/triadic`, `/ai/engines`, `/dev/operator`, `/ops/heimdall`, `/intel/truth-lens`. If a prettier path is added later (`/ai/omega-sentinel`, etc.), the old path **301s** to it in `config/aurora/route-map.json` (or a query-aware `permanentRedirect` when query strings matter). No feature dropped.
4. **Do not collide EchoNexus routes:** `/ai/companion` (EchoNexus the companion) and `/ai/echonexus` (EchoNexus Prime 42 console) both stay live, with cross-links.
5. **Copy and prompts:** persona *ids* and system-prompt wording can keep internal names where needed; operator-visible greetings and UI use the new display names. No vesica language on AXIOS. No Veil language on Shadow Reclamation. No Axiom.
6. **Parity:** update the restructure/parity docs only after the approved names land. Integrity re-pin only if path pins change.
7. **Out of scope for that implementation unless approved:** vendor names, fabric brands, Kepler/Forecast/EchoPulse, Ghostlight Vault product rename, leftover Singular/ty launch chrome.

---

## 5. Operator decisions (t1778u)

1. Table in §3 approved as proposed, including **OMEGA SENTINEL**.
2. **OMEGA SENTINEL** accepted (compound flagship name, not bare Sentinel).
3. **EchoNexus Prime 42** kept as the EchoNexus platform console; not merged with `/ai/companion`.
4. **Ghostlight Vault** stays **Ghostlight Vault**. OBSIDIAN VAULT not adopted, so the ChatGPT plugin and tunnel keep working under the existing name.
