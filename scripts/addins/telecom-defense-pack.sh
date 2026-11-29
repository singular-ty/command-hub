#!/usr/bin/env bash
# Telecom Defense Pack: no packages to install — detectors are built into the hub. This checks the
# host-side hardening items from the threat model and prints what to fix (read-only).
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -uo pipefail
echo "[defense] hub bound to loopback only:"; ss -ltn 2>/dev/null | grep -E ':3100\b' || echo "  (hub port not listening in this namespace)"
echo "[defense] public SIP listeners (should be none):"; ss -lun 2>/dev/null | grep -E ':(5060|5061)\b' || echo "  none"
echo "[defense] webhook gate listening only on 127.0.0.1:9311:"; ss -ltn 2>/dev/null | grep ':9311' || echo "  gate not running (bash scripts/addins/install.sh phone-line)"
echo "[defense] Windows side (run in PowerShell as you): Get-SmbServerConfiguration | Select EnableSMB1Protocol   → expect False"
echo "[defense] Phone: disable 2G (Android 12+: Settings › Network › SIMs › Allow 2G = off); carrier port-out PIN set; SMS never used for 2FA."
