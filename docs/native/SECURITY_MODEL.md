# Command Hub Native — Security Model

Copyright 2026 Singular/ty Defense Solutions, LLC — Christian Wilford (s3v3n), Founder. Apache-2.0.

## Trust boundary chain

```
sandboxed UI  ──►  allow-listed command bridge  ──►  confined backend  ──►  host op
(untrusted)        (1 IPC command, closed enum)      (rootless bwrap)       (fork/exec bwrap only)
```

Each arrow narrows what the caller can do. Nothing on the left may skip a stage.

### 1. UI: untrusted

- The webview content is treated as attacker-controlled. That covers model output, markdown, and anything a remote page could inject.
- The webview has **no** Tauri core, fs, shell, http, or dialog plugin permissions. `capabilities/default.json` grants only `allow-console-bridge`, only to the `main` window, only for loopback origins.
- The window URL must be loopback (`127.0.0.1`, `localhost`, `[::1]`). Any other `COMMAND_HUB_URL` aborts startup. `on_navigation` refuses to leave the hub origin, so a link or redirect cannot carry the IPC-capable window to a foreign site.
- `withGlobalTauri: false`, `freezePrototype: true`. A restrictive CSP applies to the bundled fallback page. The live hub must keep sending its own CSP headers.
- In a plain browser the UI has no IPC at all. `lib/native/console-bridge.ts` reports `unavailable` and never simulates results.

### 2. Bridge: allow-list

- Exactly one command, `console_bridge`, is declared in `build.rs` (`AppManifest::commands`). Commands not declared there cannot be granted.
- The payload is deserialized into `BridgeRequest`, a closed enum (`capabilities` | `exec`) with `deny_unknown_fields`. Unknown ops, unknown fields, or unknown profiles are rejected before any logic runs.
- `profile` is a closed enum: bash, sh, zsh, python. The UI cannot name a host binary.
- Limits: script ≤ 64 KiB, stdout/stderr ≤ 256 KiB each (excess dropped and flagged), 120 s wall clock by default.
- Work runs on a blocking worker thread, so it cannot stall the UI event loop.

### 3. Confined backend: console-broker

- `session` must match `[a-z0-9-]{1,64}` and not start with `-`. It names `<app_data>/console/<session>`. After canonicalizing, the path must stay strictly under the base, which guards against symlinks.
- bwrap is located only at fixed system paths, never through `$PATH`.
- The host `Command` runs with `env_clear()`, and the argv is built item by item. **No host shell ever parses UI input.** The script is passed as a single argv element to the interpreter *inside* the sandbox.
- The VM-tier gate fails closed. It reads `kvm-probe.json` and enables only on `verdict=PASS`, `live=true`, and a kernel release and hostname that match the current host.

### 4. Sandbox: rootless bubblewrap

| Control | Setting | Verified by |
|---|---|---|
| No host root | unprivileged user namespace (bwrap is not setuid on this box) | `id` → uid 1000 inside, and the host uid is the same unprivileged user |
| Capabilities | `--cap-drop ALL` | `CapEff: 0000000000000000` |
| No privilege regain | bwrap sets `PR_SET_NO_NEW_PRIVS` | `NoNewPrivs: 1` |
| Nested namespaces | `--disable-userns` | `unshare -U` fails inside |
| Process visibility | `--unshare-pid` | only sandbox PIDs in `/proc` |
| Filesystem | only `/usr` (ro), CA certs (ro), synthetic `/etc/passwd,group,hostname`, tmpfs `/tmp` `/run`, ONE RW `/work` | `/home`, `/root`, `/workspace`, `/etc/shadow` absent; `/usr` not writable |
| Workdir safety | the launcher refuses `/`, `$HOME`, `/etc`, `/usr`, `/proc`, `/sys`, `/dev`, `/boot`, `/root`, `/run`; the broker only uses `<app_data>/console/<session>` | refusal transcript in evidence |
| Network | `--unshare-net` by default; `--net`/`network:true` is an explicit opt-in | "network: UNREACHABLE" by default |
| Environment | `--clearenv` plus a fixed allow-list of variables | no tokens or keys inherited |
| Terminal injection | `--new-session` (blocks TIOCSTI) | flag present (unit test) |
| Lifetime | `--die-with-parent`, broker timeout kill | `timeout_kills_runaway` test |
| RAM-only mode | `--ephemeral` → tmpfs `/work` (512 MiB) | `/proc/mounts` shows tmpfs |

### 5. Host op

The only host operation the native tier performs is starting `/usr/bin/bwrap` with the argv above. No other host process, file, or network action is reachable from the UI.

## Known gaps (stated, not hidden)

1. **Shared kernel.** bwrap is namespace isolation, not a VM. A kernel exploit inside the sandbox could reach the host. High-risk tooling (exploits, malware analysis) must wait for the VM tier on a host where the KVM probe passes.
2. **No seccomp filter yet.** bwrap supports `--seccomp`. A syscall deny-list (keyctl, bpf, perf_event_open, userfaultfd, ptrace across sessions, and others) is the next hardening step.
3. **No resource cgroups yet.** No CPU, memory, or PID limits beyond the wall-clock timeout and tmpfs size. A fork bomb or memory hog can still pressure the host. The plan is systemd-run --user scopes or cgroup v2 delegation.
4. **`--net` shares the host network namespace.** When enabled, the sandbox can reach anything the host can, including loopback services such as the hub on :3000. A filtered network (slirp4netns/pasta with loopback blocked) is planned before network is exposed in the UI.
5. **Tauri shell not yet compiled.** The IPC and capability configuration has not been exercised at runtime. Treat the bridge as unreviewed until `cargo build` passes and the window is smoke-tested.
6. **Hub HTTP API is unauthenticated on loopback.** Any local process can call it. That is tracked separately (SignalFrame bus gating). The native console does not go over HTTP; it uses IPC only.
7. **KVM probe PASS path is untested.** No KVM-capable host was available.

## Out of scope for this tier

Exploit, PowerSploit, AD, or offensive tooling. When it is added, it must run only inside the VM tier on an isolated lab network, against authorized targets, behind an explicit "arm lab" step. It must never run in the shared-kernel console sandbox.
