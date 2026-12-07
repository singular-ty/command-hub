# External drop (BLACK AURORA LABS)

Artifacts for external testers are built **only in GitHub Actions** (`.github/workflows/drop-release.yml`),
signed with Sigstore keyless (the workflow's GitHub OIDC identity; no signing key exists anywhere),
and uploaded to the private Vercel Blob store behind `singular-ty/black-aurora-drop`. The operator's
laptop never builds, signs, uploads or serves them.

- `install.sh` — shipped inside every release. Verifies sha256 (+ Sigstore signature when cosign is present),
  then unpacks; refuses on any mismatch. Never starts services.
- `upload.mjs` — CI-only uploader (presigned per-file PUTs from the drop site, then server-side re-hash + publish).

Cut a release: push a tag `drop-*` (e.g. `git tag drop-20261206a && git push origin drop-20261206a`),
or run the workflow manually once it is on the default branch.

Secrets (names only): GitHub `DROP_UPLOAD_TOKEN` (Actions secret) + variable `DROP_URL`.
Hub: `DROP_URL` and `DROP_ADMIN_TOKEN` in `.env.local` power **Invites & Pods → Mint external invite**.
