#!/usr/bin/env bash
# Command Hub — native console tier: evidence capture.
# Copyright 2026 Singular/ty Defense Solutions, LLC (Christian Wilford / s3v3n)
# SPDX-License-Identifier: Apache-2.0
#
# Runs a fixed battery of checks INSIDE the rootless sandbox and prints a
# transcript. Every PASS/FAIL line comes from a command actually executed in
# the sandbox; nothing here is simulated. Exit code is non-zero if any
# isolation check fails.
#
# Usage: console-proof.sh [--net]   (--net additionally tests pip install from PyPI)
set -uo pipefail
HERE="$(cd -- "$(dirname -- "$0")" && pwd -P)"
NET_FLAG=()
[[ "${1:-}" == "--net" ]] && NET_FLAG=(--net)
WORK="$(mktemp -d "${TMPDIR:-/tmp}/chub-console-proof.XXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
echo "== host: $(uname -srm) | host user: $(id -un) uid=$(id -u) | host workdir: $WORK"
echo "== host canary: $HOME exists on host? $([[ -d $HOME ]] && echo yes || echo no)"
HOST_HOME="$HOME"

"$HERE/console-sandbox.sh" --workdir "$WORK" "${NET_FLAG[@]}" -- /usr/bin/bash -c '
fail=0
chk() { if eval "$2" >/dev/null 2>&1; then echo "PASS  $1"; else echo "FAIL  $1"; fail=1; fi; }
echo "--- inside sandbox ---"
echo "\$ id";            id
echo "\$ uname -a";      uname -a
echo "\$ hostname";      cat /etc/hostname
echo "\$ ls /";          ls /
echo "\$ CapEff";        grep CapEff /proc/self/status
echo "\$ NoNewPrivs";    grep NoNewPrivs /proc/self/status
echo "\$ ps (pid ns)";   ls /proc | grep -E "^[0-9]+$" | tr "\n" " "; echo
echo "\$ env";           env | sort
echo "\$ python3 -m venv test && test/bin/pip --version"
python3 -m venv test && test/bin/pip --version
echo "\$ test/bin/python -c ..."
test/bin/python -c "import sys,venv; print(\"venv prefix:\", sys.prefix, \"| base:\", sys.base_prefix)"
echo "--- isolation checks ---"
chk "host home dir ('"$HOST_HOME"') not visible"     "! test -e '"$HOST_HOME"'"
chk "/home does not exist"                           "! test -e /home"
chk "/root not visible"                              "! test -e /root"
chk "/workspace (host repos) not visible"            "! test -e /workspace"
chk "host /etc/shadow not visible"                   "! test -e /etc/shadow"
chk "/usr is read-only"                              "! touch /usr/.chub-write-test"
chk "all effective capabilities dropped"             "grep -q \"CapEff:\s*0000000000000000\" /proc/self/status"
chk "cannot create nested user namespace"            "! unshare -U true"
chk "/work is writable"                              "touch /work/.ok"
chk "host env secrets not inherited (no GITHUB_TOKEN/AWS_*)" "! env | grep -Eq \"^(GITHUB_TOKEN|GH_TOKEN|AWS_|OPENAI|XAI)\""
if python3 -c "import socket;socket.create_connection((\"1.1.1.1\",443),timeout=3)" 2>/dev/null; then
  echo "INFO  network: REACHABLE (sandbox launched with --net)"
  echo "\$ test/bin/pip install --quiet six"
  test/bin/pip install --quiet six && test/bin/python -c "import six; print(\"six\", six.__version__, \"installed into\", six.__file__)"
else
  echo "PASS  network: UNREACHABLE (default --unshare-net)"
fi
exit $fail
'
rc=$?
echo "--- back on host ---"
echo "== files the sandbox created in the host workdir:"; ls -la "$WORK" | head -20
echo "== sandbox exit code: $rc"
exit $rc
