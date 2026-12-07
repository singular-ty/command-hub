# AURORA BLACK — START HERE

You received this tree through an invite from the hub operator (Black Aurora Labs portal).

1. **Check the download.** Compare the SHA-256 shown on the portal with `sha256sum <file>` (Windows: `Get-FileHash <file>`).
2. **Unpack.** `git clone <file>.bundle aurora-black` or `unzip <file>.zip`.
3. **Scan prerequisites (read-only).** `bash scripts/aurora/prereq-scan.sh` (Windows: `powershell -File scripts/aurora/prereq-scan.ps1`). It writes `setup-prompt.txt` — paste that into your own AI assistant for guided setup.
4. **Install + configure.** `npm install`, `cp .env.example .env.local`. Keep `SECURE_MODE=1` and `HUB_OPEN_LAB=0`. Fill secrets yourself; never paste them into chat or commit them.
5. **Build + run locally.** `npm run build && npm start` (binds 127.0.0.1).
6. **Create your login.** `node scripts/aurora/invite.mjs create --purpose operator --role owner --label me`, open the printed link, pick a username + strong password, scan the TOTP QR, confirm a code.
7. **Linking pods (optional).** Pods talk over a private Tailscale tailnet only. Ask the operator to add your node handle + tailnet URL in the admin panel. No public tunnels.
8. **Sending changes back.** Commit locally, then `bash scripts/aurora/contrib-bundle.sh`. Send the `.bundle` and `.sha256` to the operator. Do not push anywhere.

By downloading you accepted the tester waiver shown on the portal (see `GETTING_STARTED/WAIVER.md`).
