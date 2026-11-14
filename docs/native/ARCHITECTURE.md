# Command Hub Native — Architecture

Copyright 2026 Singular/ty Defense Solutions, LLC — Christian Wilford (s3v3n), Founder. Apache-2.0.

Status date: 2026-11-14. Every component below has a status label. **WORKING** means it has run on real hardware with captured evidence. **SCAFFOLD** means the code exists but has not run end to end. **GATED** means it is turned off until a probe passes.

## Decision

Command Hub moves to a **native desktop app** (Tauri 2: Rust core with the system webview). The app keeps the **exact same Next.js GUI/UX**. A plain browser becomes a lightweight **connect-in client**: it can reach the same loopback hub server, but it gets **no execution capability**.

Why native: a browser sandbox cannot run a real shell, start containers, or touch a hypervisor. That limit is deliberate. Real execution needs a trusted local process with an explicit, narrow interface. That process is the native shell plus the console broker.

## Layers

```
┌───────────────────────────────────────────────────────────────┐
│ 1. UI  (UNTRUSTED)                                            │
│    Existing Next.js hub, served on loopback (127.0.0.1:3000).  │
│    Rendered in the Tauri webview  ── or ──  in any browser.    │
│    lib/native/console-bridge.ts  → returns "unavailable" in a  │
│    browser; calls IPC only inside the native shell.            │
└──────────────────────────────┬────────────────────────────────┘
                               │ Tauri IPC: ONE command, console_bridge
                               │ (capabilities/default.json, main window,
                               │  loopback origin only)
┌──────────────────────────────▼────────────────────────────────┐
│ 2. BRIDGE  (src-tauri/src/main.rs)                    SCAFFOLD │
│    JSON → closed enum BridgeRequest {capabilities | exec}.     │
│    Unknown ops/fields rejected. Runs on a blocking worker.     │
└──────────────────────────────┬────────────────────────────────┘
                               │ Rust function call (same process)
┌──────────────────────────────▼────────────────────────────────┐
│ 3. CONFINED BACKEND  (src-tauri/crates/console-broker) WORKING │
│    Validates session id / profile / size limits, builds an     │
│    explicit bwrap argv (no host shell), enforces timeout and   │
│    output caps.                                               │
└──────────────────────────────┬────────────────────────────────┘
                               │ fork/exec /usr/bin/bwrap
┌──────────────────────────────▼────────────────────────────────┐
│ 4. SANDBOX  (rootless bubblewrap)                      WORKING │
│    user+pid+ipc+uts+net namespaces, CapEff=0, no nested userns,│
│    cleared env, read-only /usr, ONE RW workdir at /work (or a   │
│    RAM tmpfs), network OFF unless explicitly requested.        │
│    bash / sh / python3 (+ venv, pip). zsh once installed.      │
└──────────────────────────────┬────────────────────────────────┘
                               │ (future, GATED)
┌──────────────────────────────▼────────────────────────────────┐
│ 5. VM TIER  (KVM microVMs: attacker + target on a lab net)  GATED │
│    Enabled ONLY if scripts/native/kvm-probe.sh --live records  │
│    PASS for the current kernel + host. FAILS on the build box. │
└───────────────────────────────────────────────────────────────┘
```

## Component status

| Component | Path | Status | Evidence |
|---|---|---|---|
| Rootless sandbox launcher (shell) | `scripts/native/console-sandbox.sh` | **WORKING** | `docs/native/evidence/console-proof.txt`: 21/21 isolation checks pass; venv + pip work; pip install from PyPI works with `--net` |
| Console broker (Rust) | `src-tauri/crates/console-broker` | **WORKING** (headless library) | `cargo test`: 6 unit + 5 live tests that start real bwrap sandboxes, 11/11 pass |
| Tauri desktop shell | `src-tauri/` | **SCAFFOLD**. Does not build on the build box | `cargo build` stops at `gobject-sys`: pkg-config and webkit2gtk-4.1 dev headers are missing. See `BUILD.md` |
| UI client shim | `lib/native/console-bridge.ts` | **SCAFFOLD**. Typechecks, not wired into any page | `tsc` passes |
| KVM probe | `scripts/native/kvm-probe.sh` + `kvm-probe-vcpu.py` | **WORKING** as a probe; it reports FAIL on this box. The PASS path is untested | `docs/native/evidence/kvm-probe.txt` |
| VM / hypervisor tier | — | **GATED / NOT BUILT** | Nested VMX on the build box is broken: `KVM_CREATE_VCPU` causes a host kernel BUG (6 oopses on record) |
| Podman / Docker / Kali images | — | **NOT AVAILABLE** on the build box | Not installed. apt mirrors are unreachable from this box. bwrap covers the console tier without them |
| Exploit / AD / PowerSploit tooling | — | **OUT OF SCOPE** | It will come later, isolated to the lab and limited to authorized targets |

## Browser as connect-in client

The Next.js server keeps serving on loopback. A browser pointed at it gets the same UI. `nativeConsoleAvailable()` returns false there, and console calls return `{result:"unavailable", reason:"BROWSER CLIENT …"}`. The browser never gets a back door to execution. Remote (non-loopback) access to the hub needs its own authentication layer, which is out of scope here. See the SignalFrame API gating work on `feature/signalframe-whispermesh-rebuild`.

## Hub server inside the native app

Command Hub depends on Next.js API routes, so it cannot be a static export. For now the native shell loads an **already-running** loopback hub (`npm run start` or `npm run dev`). The planned next step is a Tauri **sidecar**: the shell would start `next start -H 127.0.0.1 -p <random free port>` with a per-launch token and pass that URL to the webview. It is not implemented yet.

## Ephemeral ("DIMM drive") storage

`--ephemeral` (script) / `ephemeral: true` (bridge) mounts `/work` as a 512 MiB RAM-backed tmpfs. Nothing written during the session reaches disk, and the data is gone when the sandbox exits. This is the console tier's hook for the RAM-disk idea in `docs/DIMM_DRIVE.md`.

## Companion / Kotlin coroutines

The desktop core is Rust. A coroutine-based Kotlin bridge belongs on the Android companion side. It would talk to the hub over the same authenticated API as any other client. It is not part of this tier and has not been built.

## Roadmap (in order)

1. Install the webkit2gtk-4.1 toolchain on a build host, get `cargo build` green, then smoke-test the window against the loopback hub.
2. Add a sidecar-launched hub with a per-launch IPC/HTTP token.
3. Add an interactive PTY session (streaming) on top of `exec`, still inside bwrap. Add a seccomp filter (see SECURITY_MODEL gaps).
4. Ship zsh and pwsh in the sandbox image path. Install them on the host first, or use a read-only rootfs per profile.
5. Add rootless OCI images (podman) for a Kali userland where apt/registry access exists.
6. Build the VM tier, only on a host where `kvm-probe.sh --live` passes.
