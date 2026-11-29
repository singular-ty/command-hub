#!/usr/bin/env bash
# XMR Checkout: checks for monero-wallet-rpc on loopback (read-only). The checkout planner is built in.
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -uo pipefail
command -v monero-wallet-rpc >/dev/null && echo "[xmr] monero-wallet-rpc found: $(command -v monero-wallet-rpc)" || echo "[xmr] monero-wallet-rpc not found — get the CLI bundle from getmonero.org/downloads (verify the hashes.txt GPG signature) or use Feather Wallet"
ss -ltn 2>/dev/null | grep -E '127\.0\.0\.1:18088' && echo "[xmr] wallet RPC listening on loopback" || echo "[xmr] wallet RPC not running (see docs/COMPUTE_PAY_PHONE.md §3)"
