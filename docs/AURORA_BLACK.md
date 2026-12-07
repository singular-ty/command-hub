# AURORA BLACK

Consolidated, rebranded command hub with an invite-gated boot portal. Branch `feat/aurora-black`
(base `103d22c`, the 2026-12-05 G18 snapshot) plus the `/ai-hub` chat-persistence work.

Nothing here is deployed. The live hub on :3100 is untouched. Deploy only after the operator says
`deploy <hash>`.

## What is real (implemented + tested)

| Piece | Where | Notes |
|---|---|---|
| Boot gate | `middleware.ts`, `lib/aurora/session.ts` | Every hub page needs a signed operator session cookie (HMAC, httpOnly, SameSite=Strict, 12 h). APIs keep their own token/scope guards. `AURORA_BOOT_GATE=0` disables the page gate. |
| First-run enrollment | `/boot?invite=…`, `/api/aurora/auth/enroll`, `/enroll/confirm` | Operator invite → username + complex password (Argon2id, m=19 MiB t=2) → RFC 6238 TOTP with QR → confirm code → session. Invite consumed only after inputs validate. |
| Login | `/boot`, `/api/aurora/auth/login` | username + password + TOTP; generic errors; lockout after 5 failures (15 min); TOTP step replay refused; per-IP rate limit. |
| Hub key | `lib/aurora/hub-key.ts` | `AURORA_HUB_KEY` env or `data/aurora-black/hub.key` (generated, chmod 600). Signs invites + sessions, seals TOTP secrets (AES-256-GCM). |
| Invite generator | `/black-aurora/admin`, `/api/black-aurora/invites`, `scripts/aurora/invite.mjs` | Gated by `HUB_APPROVER_TOKEN`. Codes stored only as HMAC hashes; links carry hub-signed expiring tokens; every invite expires (default 7 d, max 30 d); revocable; purpose = portal or operator. Code + link shown once. Legacy plaintext invites still verify. |
| Pods panel | admin page, `/api/aurora/pods`, `/api/aurora/node` | Lists other hub nodes (handle + live health probe). URLs restricted to loopback, LAN, Tailscale 100.64/10 or *.ts.net. |
| Invitee portal | `/black-aurora` (landing), `/verify`, `/drop/[token]`, `/access/[token]`, `/report/[id]` | Waiver checkbox enforced server-side before redemption; bundle / tar / zip download with SHA-256 (server header + browser recompute); report page shows the real invite audit trail. |
| Theme | `app/aurora-black.css`, `components/aurora/*` | Monochrome #000/#fff, radius 0, scanlines, glitch, redacted bars, terminal text, live timestamp footer. Root grayscale filter (per-browser opt-out: `localStorage["aurora-mono"]="0"`). |
| UI relabel | see `docs/AURORA_BLACK_PARITY.md` | "Operator Twin" → "Operator Assistant", "S3v3n Method" → "Operator Method", displayed `HOLD_VYRNA_UNSYNC` → "Sync Hold" (the constant and logic are unchanged). Credit lines, LICENSE, LLC name, env-var names and repo URLs left as-is. |
| Skill packs | `hub-skills/`, `lib/hub-skills/registry.ts`, Dev Operator page | `echonexus-signal-lock` installed verbatim by its committed installer. Off by default; auto/always modes inject SKILL.md body into the local model system prompt (Dev Operator + `/api/engines/*/chat`). |
| Launcher | `windows/launcher/` | Ordered start script + custom icon + shortcut creator (creates a new shortcut; never replaces the old one without `-ReplaceExisting`). |
| Parity | `docs/AURORA_BLACK_PARITY.md`, `tests/aurora-parity.test.ts`, `scripts/aurora/route-smoke.mjs` | Add-only, 0 missing. |

## Not yet wired (honest list)

- Hosting the public portal on Cloudflare Pages/Workers: code path only (`installer/README.md`); nothing deployed.
- Tailscale: pods are expected on a tailnet; the hub does not install or configure Tailscale.
- Duplicate surfaces (file-browser/file-explorer, recruit/recruitment, companion/device-bridge-mobile, terminal variants) are identified but kept side by side under the add-only rule.
- Session revocation list: sessions expire after 12 h; there is no server-side "log out everywhere" yet.
- The boot gate covers pages; APIs are still protected by `HUB_API_TOKEN` / scoped tokens, not by the session cookie.
- Skill-pack token savings: UNVERIFIED unless `docs/hub-skills/echonexus-signal-lock-measurements.json` exists (see that doc).

## First run on a host

```bash
node scripts/aurora/invite.mjs create --purpose operator --role owner --label owner --base http://127.0.0.1:3100
# open the printed link on the host, create login, scan QR, confirm code
```

## Data roots (no hardcoded box paths)

`lib/paths/data-roots.ts` + `lib/engines/root.ts`. Defaults match docker-compose.override.yml (`~/singular-ty-data` → `/g18/*:ro`, engines → `/engines:ro`).
`/workspace/<name>` is used only when the `/g18` path is absent and the old alias exists.

| Env | Default |
|---|---|
| `G18_DATA_ROOT` | `/g18` |
| `TRANSLILUCENSE_ROOT` | `/g18/translilucense` |
| `VENICE_VAULT_ROOT` | `/g18/venice-vault` |
| `VERCEL_V0_ROOT` | `/g18/vercel-v0` |
| `ENGINES_ROOT` (alias `HEIMDALL_ENGINES_ROOT`) | `/engines` |

Still literal (outside this change): `/workspace/chatgpt-vault/*` (Ghostlight search, privacy vault), `/workspace/dimm-drive/*`, `/workspace/deliverables/*`.

## Snapshot restore

See `docs/AURORA_BLACK_SNAPSHOT_RESTORE.md`: the 2026-12-05 snapshot rolled back 79 files to older committed versions
and turned `lib/echonexus/bridge-policy.ts` fail-open. Both were fixed on this branch.

## Test instance

`http://127.0.0.1:3200` (systemd user unit `aurora-black-3200`, loopback only, its own `.env.local` and `HUB_DATA_DIR`).
Note: Next.js rewrites loopback middleware redirects to `localhost`, so the boot gate lands on `http://localhost:3200/boot`.
The session cookie is then set for `localhost`.

