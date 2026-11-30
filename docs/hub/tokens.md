---
title: Hub tokens (one-click setup)
slug: tokens
section: Getting Started
sectionOrder: 10
order: 45
status: RUNNABLE
summary: Create, copy, and rotate HUB_API_TOKEN and HUB_APPROVER_TOKEN with one command. Values are never printed. Never share yours.
---

## What the tokens are for

| Token | Used for | Where you paste it |
|---|---|---|
| `HUB_API_TOKEN` | Hub API access. Every protected route checks it: companion chat from another device, operator actions, the constellation, /command-prompt. | `/companion`, then **Ops > settings**, in the hub token field (stored in this browser only). |
| `HUB_APPROVER_TOKEN` | Approving gated actions, such as dev-operator / SHDL approvals. Keep it separate from the hub token. | Only when an **approver prompt** asks for it. |

The two tokens must be different. `HUB_MINT_TOKEN` is separate and also has to differ from both. The script does not create it.

## The one command

```bash
bash scripts/setup-tokens.sh
```

- If a token is missing from `.env.local`, the script adds it with a fresh `openssl rand -hex 32` value. It creates `.env.local` if needed.
- Before any change, it backs up the file (`.env.local.bak.<time>`) and sets it to `chmod 600`.
- Tokens that already exist are left alone, so running it again changes nothing.
- Token values are **never printed**.

Then restart the hub so it reads the new values:

```bash
docker compose up -d
```

If your hub is deployed with `scripts/deploy.sh`, use that instead.

## Copy a token

```bash
bash scripts/setup-tokens.sh --copy api        # HUB_API_TOKEN
bash scripts/setup-tokens.sh --copy approver   # HUB_APPROVER_TOKEN
```

The script uses `clip.exe` (WSL), `wl-copy`, `xclip` or `pbcopy`. If none of these is installed, it tells you so and shows the `grep` command to read the value yourself, privately.

## Rotate a token

```bash
bash scripts/setup-tokens.sh --rotate HUB_API_TOKEN
bash scripts/setup-tokens.sh --rotate HUB_APPROVER_TOKEN
```

The script asks you to confirm, backs up the file, and writes a new value. Restart the hub afterwards and paste the new value everywhere the old one was saved. Until you do, those places get **401**.

## Troubleshooting

- **401 / "Not authorized":**
  1. Run `--copy api`.
  2. Paste the token into Ops > settings.
  3. If you just rotated or created a token, restart the hub.
  4. Check that the browser origin is listed in `HUB_ALLOWED_ORIGINS`.
- **Approver prompt:** run `--copy approver` and paste it into the prompt. Do not paste the hub token there; approvals need the separate approver token.
- **"tokens are identical" warning:** run `--rotate HUB_APPROVER_TOKEN`.

## Never share your tokens

Every hub generates its own tokens. Nobody else, including testers, support and AI assistants, needs yours. Do not put tokens in chat messages, screenshots, issues or commits. If one leaks, rotate it.
