# Building and verifying Command Hub Native

## What builds today (verified on the build box, Debian 13, rustc 1.85.1)

```bash
# Confined backend: library + live sandbox tests (needs bubblewrap)
cd src-tauri/crates/console-broker && cargo test      # 11/11 pass

# Sandbox evidence
scripts/native/console-proof.sh          # no network
scripts/native/console-proof.sh --net    # plus pip install from PyPI

# KVM gate
scripts/native/kvm-probe.sh              # static pre-flight → UNVERIFIED (exit 3)
scripts/native/kvm-probe.sh --live       # real KVM_CREATE_VCPU + HLT guest → PASS/FAIL
```

## What does NOT build yet: the Tauri app crate

`cd src-tauri && cargo build` fails at `gobject-sys`: `pkg-config` was not found, and the GTK/WebKitGTK development packages are not installed. On the build box, `apt-get` cannot reach the Debian mirrors (HTTP 500 / TLS EOF from the egress proxy), so these packages could not be installed.

### Requirements (Debian/Ubuntu)

```bash
sudo apt-get install -y pkg-config build-essential libssl-dev \
  libwebkit2gtk-4.1-dev librsvg2-dev libxdo-dev libayatana-appindicator3-dev \
  bubblewrap zsh
```

- Rust: `Cargo.lock` is resolved for **rustc 1.85** (tauri 2.11.6), using `CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback cargo generate-lockfile`. The newest tauri (2.12.x) needs rustc ≥ 1.90. With a newer toolchain you can run `cargo update` freely.
- Optional CLI for bundling: `cargo install tauri-cli --version "^2" --locked`, then `cargo tauri build` (produces .deb and AppImage).

### Run (dev)

```bash
npm run dev                      # hub on http://127.0.0.1:3000 (or npm run build && npm run start)
cd src-tauri && cargo run        # opens the hub UI in the native window
COMMAND_HUB_URL=http://127.0.0.1:3100/ cargo run   # another loopback port; non-loopback is refused
```

### Acceptance checklist before calling the shell "working"

- [ ] `cargo build` succeeds
- [ ] the window loads the hub at the loopback URL with identical UI
- [ ] `consoleBridge({op:"capabilities"})` from the UI reports `rootless_sandbox: true`, `vm_tier_enabled: false`
- [ ] `consoleBridge({op:"exec", session:"s1", profile:"python", script:"import os;print(os.getuid())"})` returns `1000`, with the workdir under the app data dir
- [ ] navigating the window to a non-loopback URL is blocked
- [ ] in a plain browser, `consoleBridge` returns `unavailable`

## CI scope (honest)

Command Hub's GitHub Actions CI (`.github/workflows/ci.yml`) is **Node-only**: `npm ci`, typecheck, unit tests, production build, gitleaks. It does **not** install Rust, GTK/WebKitGTK, or bubblewrap, and it does **not** run `cargo test` or `cargo build` for `src-tauri/`.

What lands through CI for this tier:
- `lib/native/console-bridge.ts` (typechecked with the hub)
- `scripts/native/*` and `docs/native/*` (copied as content; not executed in CI)
- `src-tauri/**` as source + lockfile (present in the tree; **not built** in CI)

What stays out of CI until a dedicated native job exists:
- `cargo test -p console-broker` (11/11 verified on the build box with bubblewrap)
- `cargo build` / `cargo tauri build` for the desktop shell (blocked on this box by missing webkit2gtk packages — see above)

Do not treat a green hub CI run as proof that the Tauri shell builds.
