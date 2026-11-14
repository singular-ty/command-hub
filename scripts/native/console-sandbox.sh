#!/usr/bin/env bash
# Command Hub — native console tier: rootless sandboxed shell launcher.
#
# Copyright 2026 Singular/ty Defense Solutions, LLC (Christian Wilford / s3v3n)
# SPDX-License-Identifier: Apache-2.0
#
# Launches a shell inside a rootless bubblewrap (bwrap) sandbox:
#   * unprivileged user namespace (no setuid helper, no root on the host)
#   * new PID / IPC / UTS / cgroup / mount / network namespaces
#   * ALL capabilities dropped, nested user namespaces disabled
#   * new session (blocks TIOCSTI terminal injection), dies with parent
#   * cleared environment (no host secrets/tokens leak in via env)
#   * host filesystem NOT visible except: /usr read-only, CA certs
#     read-only, and ONE explicit read-write workdir mounted at /work
#   * network OFF by default; --net is an explicit opt-in (needed for pip
#     installs from PyPI)
#
# This is a real isolation boundary built on Linux namespaces, but it is not
# a VM: the sandbox shares the host kernel. See docs/native/SECURITY_MODEL.md.
#
# Usage:
#   console-sandbox.sh --workdir DIR [--net] [--ephemeral] [--shell bash|zsh|sh] [-- CMD...]
#
#   --workdir DIR   host directory bind-mounted read-write at /work (required
#                   unless --ephemeral). Created if missing.
#   --ephemeral     use a RAM-backed tmpfs for /work instead of a host dir;
#                   nothing written in the session touches disk.
#   --net           share the host network namespace (default: no network).
#   --shell NAME    interactive shell when no CMD is given (default: bash).
#   -- CMD...       run CMD non-interactively instead of a shell.
set -euo pipefail

WORKDIR=""
NET=0
EPHEMERAL=0
SHELL_NAME="bash"

die() { echo "console-sandbox: $*" >&2; exit 2; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --workdir) WORKDIR="${2:-}"; shift 2 ;;
    --net) NET=1; shift ;;
    --ephemeral) EPHEMERAL=1; shift ;;
    --shell) SHELL_NAME="${2:-}"; shift 2 ;;
    --) shift; break ;;
    -h|--help) sed -n '2,32p' "$0"; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done

command -v bwrap >/dev/null 2>&1 || die "bubblewrap (bwrap) not installed; apt-get install bubblewrap"

# Allow-list of shells. Anything else is rejected rather than executed.
case "$SHELL_NAME" in
  bash|zsh|sh) SHELL_BIN="/usr/bin/$SHELL_NAME" ;;
  *) die "shell not allow-listed: $SHELL_NAME" ;;
esac
[[ -x "$SHELL_BIN" ]] || die "shell not installed on host: $SHELL_BIN"

WORK_ARGS=()
if [[ $EPHEMERAL -eq 1 ]]; then
  WORK_ARGS=(--size $((512 * 1024 * 1024)) --tmpfs /work)
else
  [[ -n "$WORKDIR" ]] || die "--workdir is required (or pass --ephemeral)"
  mkdir -p -- "$WORKDIR"
  WORKDIR="$(cd -- "$WORKDIR" && pwd -P)"
  # Refuse dangerous workdirs: the sandbox must never get RW access to the
  # host root, a home directory root, or system paths.
  case "$WORKDIR" in
    /|/home|/root|/root/*|/etc|/etc/*|/usr|/usr/*|/var|/boot|/boot/*|/proc|/proc/*|/sys|/sys/*|/dev|/dev/*|/run|/run/*)
      die "refusing unsafe workdir: $WORKDIR" ;;
  esac
  [[ "$WORKDIR" == "$(cd ~ && pwd -P)" ]] && die "refusing to expose the whole home directory: $WORKDIR"
  WORK_ARGS=(--bind "$WORKDIR" /work)
fi

# Synthetic identity files: the sandbox never sees the host /etc/passwd.
ETC_TMP="$(mktemp -d)"
trap 'rm -rf -- "$ETC_TMP"' EXIT
printf 'operator:x:1000:1000:sandbox operator:/work:/usr/bin/bash\nnobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin\n' > "$ETC_TMP/passwd"
printf 'operator:x:1000:\nnogroup:x:65534:\n' > "$ETC_TMP/group"
printf 'sandbox\n' > "$ETC_TMP/hostname"

NET_ARGS=(--unshare-net)
if [[ $NET -eq 1 ]]; then
  NET_ARGS=(--share-net)
  [[ -e /etc/resolv.conf ]] && NET_ARGS+=(--ro-bind /etc/resolv.conf /etc/resolv.conf)
fi

OPTIONAL_RO=()
for p in /etc/ssl /etc/ca-certificates /etc/alternatives /etc/ld.so.cache /etc/localtime /etc/zsh; do
  [[ -e "$p" ]] && OPTIONAL_RO+=(--ro-bind "$p" "$p")
done

if [[ $# -gt 0 ]]; then
  CMD=("$@")
else
  CMD=("$SHELL_BIN" -i)
fi

set +e
bwrap \
  --unshare-user --unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup-try \
  "${NET_ARGS[@]}" \
  --uid 1000 --gid 1000 --hostname sandbox \
  --disable-userns \
  --cap-drop ALL \
  --die-with-parent --new-session \
  --clearenv \
  --setenv HOME /work --setenv USER operator --setenv LOGNAME operator \
  --setenv PATH /usr/local/bin:/usr/bin:/bin \
  --setenv TERM "${TERM:-xterm-256color}" --setenv LANG C.UTF-8 \
  --setenv PIP_DISABLE_PIP_VERSION_CHECK 1 \
  --setenv COMMAND_HUB_SANDBOX bwrap \
  --ro-bind /usr /usr \
  --symlink usr/bin /bin --symlink usr/sbin /sbin \
  --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  "${OPTIONAL_RO[@]}" \
  --ro-bind "$ETC_TMP/passwd" /etc/passwd \
  --ro-bind "$ETC_TMP/group" /etc/group \
  --ro-bind "$ETC_TMP/hostname" /etc/hostname \
  --proc /proc --dev /dev \
  --tmpfs /tmp --tmpfs /run \
  "${WORK_ARGS[@]}" \
  --chdir /work \
  -- "${CMD[@]}"
rc=$?
exit $rc
