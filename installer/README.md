# AURORA BLACK portal + installer (code only — nothing hosted)

Flow for testers:

1. Operator mints a **portal** invite (`/black-aurora/admin` or `node scripts/aurora/invite.mjs create`). The link carries
   a hub-signed, expiring token; the code is stored only as a keyed hash.
2. Tester opens `/black-aurora/drop/<token>` → the hub verifies the signature + store → **waiver checkbox** (enforced
   server-side) → one-time download grant.
3. Download: git bundle, tarball or **zip**, each with a SHA-256 (`X-Content-SHA256` header, recomputed in the browser).
   The tree includes `GETTING_STARTED/STARTHERE.md` and `WAIVER.md`.
4. Tester runs `scripts/aurora/prereq-scan.sh` (or `.ps1`) → `setup-prompt.txt` (copy-paste prompt for their assistant).
5. Contributions come back as `scripts/aurora/contrib-bundle.sh` git bundles (+ .sha256). Testers never push.
6. Pods link over a private Tailscale tailnet (admin panel → HUB NODES). No public tunnels.

## Later: public landing on Cloudflare (NOT deployed)

Planned shape: a static Pages site for `/black-aurora/*` UI plus a Worker that forwards `/api/black-aurora/verify` and
`/download` to the operator's hub over a private connector. The Worker would hold no hub key; verification stays on
the hub. Nothing in this branch creates DNS, Pages projects, Workers or tunnels. Requires explicit operator approval.
