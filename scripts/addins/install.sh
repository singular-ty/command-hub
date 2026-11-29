#!/usr/bin/env bash
# One-click installer dispatcher for the phone/voice marketplace add-ins.
#   bash scripts/addins/install.sh <voice-pipeline|phone-line|telecom-defense-pack|esim-assessor|xmr-checkout|all>
# Each installer is idempotent, installs only into user-owned paths, never deletes user files,
# and never writes a secret anywhere except .env.local (chmod 600) / ~/.config/command-hub (0700).
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ids=(voice-pipeline phone-line telecom-defense-pack esim-assessor xmr-checkout)
want="${1:-}"
if [ -z "$want" ]; then echo "usage: $0 <${ids[*]// /|}|all>"; exit 1; fi
run() { echo "== add-in: $1"; bash "$HERE/$1.sh"; }
if [ "$want" = all ]; then for i in "${ids[@]}"; do run "$i"; done; exit 0; fi
for i in "${ids[@]}"; do [ "$i" = "$want" ] && { run "$i"; exit 0; }; done
echo "unknown add-in: $want"; exit 1
