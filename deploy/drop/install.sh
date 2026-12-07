#!/usr/bin/env bash
# AURORA BLACK — external drop installer.
# Verifies the download (sha256 + Sigstore signature when cosign is present), then unpacks the
# Command Hub source into a fresh directory. It never runs the hub, never touches system settings,
# and refuses to continue if any checksum fails.
#
#   bash install.sh ./command-hub.bundle [target-dir]
#   bash install.sh ./command-hub.tar.gz [target-dir]
set -euo pipefail

say()  { printf '\033[1m[aurora-drop]\033[0m %s\n' "$*"; }
die()  { printf '\033[1m[aurora-drop] ERROR:\033[0m %s\n' "$*" >&2; exit 1; }

ARTIFACT="${1:-}"
[ -n "$ARTIFACT" ] && [ -f "$ARTIFACT" ] || die "usage: bash install.sh <command-hub.bundle|command-hub.tar.gz> [target-dir]"
TARGET="${2:-$HOME/command-hub}"
HERE="$(cd "$(dirname "$ARTIFACT")" && pwd)"
NAME="$(basename "$ARTIFACT")"
SUMS="$HERE/SHA256SUMS"
SIG="$HERE/SHA256SUMS.sigstore.json"
META="$HERE/release.json"

[ -f "$SUMS" ] || die "SHA256SUMS not found next to $NAME — download it from the same drop page."

# 1. checksums -------------------------------------------------------------------------------
say "verifying sha256 for $NAME"
expected="$(awk -v n="$NAME" '$2==n || $2=="*"n {print $1}' "$SUMS")"
[ -n "$expected" ] || die "$NAME is not listed in SHA256SUMS"
if command -v sha256sum >/dev/null 2>&1; then actual="$(sha256sum "$ARTIFACT" | awk '{print $1}')"
elif command -v shasum >/dev/null 2>&1; then actual="$(shasum -a 256 "$ARTIFACT" | awk '{print $1}')"
else die "need sha256sum or shasum"; fi
[ "$expected" = "$actual" ] || die "CHECKSUM MISMATCH for $NAME (expected $expected, got $actual). Do not use this file."
say "sha256 OK  $actual"

# 2. signature ---------------------------------------------------------------------------------
if [ -f "$SIG" ] && command -v cosign >/dev/null 2>&1; then
  [ -f "$META" ] || die "release.json missing; cannot read the expected signer identity"
  identity="$(sed -n 's/.*"signerIdentity": *"\([^"]*\)".*/\1/p' "$META" | head -1)"
  issuer="$(sed -n 's/.*"signerIssuer": *"\([^"]*\)".*/\1/p' "$META" | head -1)"
  [ -n "$identity" ] && [ -n "$issuer" ] || die "release.json has no signer identity"
  case "$identity" in
    https://github.com/singular-ty/command-hub/.github/workflows/drop-release.yml@*) ;;
    *) die "unexpected signer identity in release.json: $identity" ;;
  esac
  say "verifying Sigstore signature (signer: $identity)"
  cosign verify-blob "$SUMS" --bundle "$SIG" --certificate-identity "$identity" --certificate-oidc-issuer "$issuer" >/dev/null \
    || die "SIGNATURE VERIFICATION FAILED. Do not use this file."
  say "signature OK"
else
  say "cosign not installed: signature NOT checked (checksums only). Install cosign >= 2.2 for full verification."
fi

# 3. unpack ------------------------------------------------------------------------------------
[ -e "$TARGET" ] && die "$TARGET already exists; pass a different target dir"
case "$NAME" in
  *.bundle)
    command -v git >/dev/null 2>&1 || die "git is required for the .bundle file"
    # `git bundle verify` needs a repository; use a throwaway one so nothing on the host is touched.
    vdir="$(mktemp -d)"
    git init -q "$vdir"
    git -C "$vdir" bundle verify "$(cd "$HERE" && pwd)/$NAME" >/dev/null 2>&1 || { rm -rf "$vdir"; die "git bundle verify failed"; }
    rm -rf "$vdir"
    branch="$(git bundle list-heads "$ARTIFACT" | awk '{print $2}' | sed -n 's#^refs/heads/##p' | head -1)"
    git clone --quiet ${branch:+-b "$branch"} "$ARTIFACT" "$TARGET"
    git -C "$TARGET" remote remove origin 2>/dev/null || true
    ;;
  *.tar.gz|*.tgz)
    mkdir -p "$TARGET"
    tar -xzf "$ARTIFACT" -C "$TARGET" --strip-components=1
    ;;
  *) die "unknown artifact type: $NAME" ;;
esac
say "unpacked into $TARGET"

# 4. first-run prep (no secrets, no services started) -----------------------------------------
if [ -f "$TARGET/.env.example" ] && [ ! -f "$TARGET/.env.local" ]; then
  cp "$TARGET/.env.example" "$TARGET/.env.local"
  chmod 600 "$TARGET/.env.local"
  say "created $TARGET/.env.local from .env.example (chmod 600). Fill in only what you need; never commit it."
fi
if [ -x "$TARGET/scripts/aurora/prereq-scan.sh" ] || [ -f "$TARGET/scripts/aurora/prereq-scan.sh" ]; then
  say "running prerequisite scan (read-only)"
  (cd "$TARGET" && bash scripts/aurora/prereq-scan.sh) || say "prereq scan reported issues (see above)"
fi

say "done. Next: read $TARGET/GETTING_STARTED/STARTHERE.md, then 'npm ci && npm run dev' or 'docker compose up -d' inside $TARGET."
say "Sign in to the hub with the operator-issued token from your invite; it is not included in this download."
