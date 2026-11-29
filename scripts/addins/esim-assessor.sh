#!/usr/bin/env bash
# eSIM Assessor: read-only host check for a WWAN/eSIM-capable modem and lpac availability.
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -uo pipefail
echo "[esim] WSL cannot see Windows WWAN hardware. On Windows run: Get-NetAdapter | ? {\$_.InterfaceDescription -match 'Mobile|WWAN|Cellular'}"
echo "[esim] USB modems visible to WSL (needs usbipd attach):"; (lsusb 2>/dev/null | grep -iE 'quectel|sierra|fibocom|telit') || echo "  none"
command -v lpac >/dev/null && echo "[esim] lpac present" || echo "[esim] lpac not installed (only needed for a removable eUICC card)"
echo "[esim] Verdict: eSIM profiles live in physical eUICC hardware; no emulator/VM can hold one. See /phone-voice#esim."
