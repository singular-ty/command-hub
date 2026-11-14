#!/usr/bin/env bash
# Command Hub — native VM tier: KVM capability probe.
# Copyright 2026 Singular/ty Defense Solutions, LLC (Christian Wilford / s3v3n)
# SPDX-License-Identifier: Apache-2.0
#
# The VM/hypervisor tier is GATED on this probe. "/dev/kvm exists" is NOT
# accepted as evidence: on nested-virt hosts /dev/kvm can be present with
# nested=Y while KVM_CREATE_VCPU oopses the host kernel.
#
# Modes:
#   kvm-probe.sh            pre-flight only (safe, no ioctls beyond open):
#                           reports static facts and verdict UNVERIFIED.
#                           UNVERIFIED keeps the VM tier DISABLED (fail-closed).
#   kvm-probe.sh --live     additionally runs kvm-probe-vcpu.py in a child under
#                           a timeout: KVM_CREATE_VM -> KVM_CREATE_VCPU ->
#                           KVM_RUN a 1-instruction (HLT) guest. PASS only if the
#                           guest actually executed. Kernel log is diffed for a
#                           KVM oops during the attempt.
#
#   WARNING: on a host with broken nested VMX, --live triggers a host kernel
#   BUG (kvm_spurious_fault) and can leave the probe process stuck in the
#   kernel or, with panic_on_oops=1, reboot the host. Do not run --live on a
#   shared machine without the owner's go-ahead.
#
# Output: human-readable lines plus a final JSON line (prefix "JSON ").
# Exit:   0 PASS | 1 FAIL | 3 UNVERIFIED (pre-flight only) | 2 usage error
# State:  --live writes the result to ${XDG_STATE_HOME:-~/.local/state}/command-hub/kvm-probe.json
#         The native app enables the VM tier only if that file says PASS for the
#         current kernel release and host.
set -uo pipefail
HERE="$(cd -- "$(dirname -- "$0")" && pwd -P)"
LIVE=0
TIMEOUT_S=10
case "${1:-}" in
  "") ;;
  --live) LIVE=1 ;;
  -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
  *) echo "usage: $0 [--live]" >&2; exit 2 ;;
esac

jstr() { python3 -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$1"; }
KREL="$(uname -r)"; HOST="$(hostname)"
CPU_FLAG="$(grep -m1 -o -wE 'vmx|svm' /proc/cpuinfo || true)"
IS_GUEST="$(grep -qw hypervisor /proc/cpuinfo && echo yes || echo no)"
NESTED="$(cat /sys/module/kvm_intel/parameters/nested 2>/dev/null || cat /sys/module/kvm_amd/parameters/nested 2>/dev/null || echo n/a)"
DEV="absent"; DEV_ACCESS="no"
if [[ -c /dev/kvm ]]; then
  DEV="present ($(stat -c '%A %U:%G' /dev/kvm))"
  [[ -r /dev/kvm && -w /dev/kvm ]] && DEV_ACCESS="yes"
fi
echo "kernel:              $KREL"
echo "host:                $HOST (running as a VM guest: $IS_GUEST)"
echo "cpu virt flag:       ${CPU_FLAG:-none}"
echo "kvm nested param:    $NESTED"
echo "/dev/kvm:            $DEV; current user can open rw: $DEV_ACCESS"

emit() { # verdict reason stages
  local v="$1" r="$2" s="${3:-}"
  echo "VERDICT: $v — $r"
  local json
  json="{\"probe\":\"kvm\",\"version\":1,\"verdict\":\"$v\",\"reason\":$(jstr "$r"),\"live\":$([[ $LIVE -eq 1 ]] && echo true || echo false),\"kernel\":$(jstr "$KREL"),\"host\":$(jstr "$HOST"),\"guest\":\"$IS_GUEST\",\"cpu_flag\":$(jstr "${CPU_FLAG:-none}"),\"nested\":$(jstr "$NESTED"),\"dev_kvm\":$(jstr "$DEV"),\"stages\":$(jstr "$s"),\"checked_at\":\"$(date -u +%FT%TZ)\"}"
  echo "JSON $json"
  if [[ $LIVE -eq 1 ]]; then
    local sd="${XDG_STATE_HOME:-$HOME/.local/state}/command-hub"
    mkdir -p "$sd" && printf '%s\n' "$json" > "$sd/kvm-probe.json"
  fi
}

if [[ -z "$CPU_FLAG" ]]; then emit FAIL "CPU exposes no vmx/svm"; exit 1; fi
if [[ "$DEV" == absent ]]; then emit FAIL "/dev/kvm absent (kvm module not loaded or not exposed)"; exit 1; fi

if [[ $LIVE -eq 0 ]]; then
  emit UNVERIFIED "static pre-flight only; /dev/kvm presence is not proof. Run --live to attempt KVM_CREATE_VCPU + a HLT guest. VM tier stays DISABLED."
  exit 3
fi

if [[ "$DEV_ACCESS" != yes ]]; then
  emit FAIL "current user cannot open /dev/kvm read-write (add to the kvm device group); live probe not attempted"
  exit 1
fi

klog() { dmesg 2>/dev/null || sudo -n dmesg 2>/dev/null || true; }
BEFORE="$(klog | grep -c 'kvm_spurious_fault' || true)"
OUT="$(mktemp)"; trap 'rm -f -- "$OUT"' EXIT
timeout --kill-after=2 "$TIMEOUT_S" python3 "$HERE/kvm-probe-vcpu.py" >"$OUT" 2>&1
RC=$?
cat "$OUT"
AFTER="$(klog | grep -c 'kvm_spurious_fault' || true)"
STAGES="$(grep -E '^STAGE' "$OUT" | tr '\n' ';')"

if [[ "${AFTER:-0}" -gt "${BEFORE:-0}" ]]; then
  emit FAIL "host kernel BUG kvm_spurious_fault during the live probe: nested VMX is broken on this host" "$STAGES"; exit 1
fi
if [[ $RC -eq 124 || $RC -eq 137 ]]; then
  emit FAIL "live probe timed out after ${TIMEOUT_S}s (process stuck in KVM ioctl; consistent with a host KVM fault)" "$STAGES"; exit 1
fi
if [[ $RC -eq 0 ]] && grep -q '^RESULT PASS' "$OUT"; then
  emit PASS "KVM_CREATE_VCPU succeeded and a guest executed HLT" "$STAGES"; exit 0
fi
emit FAIL "live probe failed (exit $RC)" "$STAGES"; exit 1
