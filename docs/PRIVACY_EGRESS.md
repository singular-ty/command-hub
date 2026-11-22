# Privacy egress — fail-closed gate + real VPN probe (osec3)

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## What changed and why

Before osec3, `privacyFetch` / `egressAwareFetch` (used by the Venice routes) sent requests
**directly** whenever the selected privacy route was missing or the proxy failed. With
`S3V3N_EGRESS_MODE=vpn` and no proxy, every request went out on the operator's real IP.

Now every non-direct mode **fails closed**: the request throws `EgressBlockedError` and is
never re-sent direct.

| Mode | Ready when | Otherwise |
| --- | --- | --- |
| `direct` (default) | always | — |
| `vpn` | `S3V3N_HTTP_PROXY` is http(s) **or** the VPN probe says `connected` | refused |
| `tor` | `S3V3N_HTTP_PROXY` points at an HTTP→SOCKS bridge | refused |
| `proxy-chain` | `S3V3N_HTTP_PROXY` is http(s) (first hop; later hops are operator infra) | refused |

A proxied request that errors (proxy down, `undici` missing) is also refused rather than
retried direct. Loopback / `.local` seats (Ollama etc.) bypass the gate — they never leave the host.

**Legacy opt-out (leak risk):** `S3V3N_EGRESS_ALLOW_DIRECT_FALLBACK=1` restores the old
behaviour. It is off by default, and the UI and API flag it as `IP LEAK RISK` while it is on.

## VPN probe — `lib/privacy/vpn-probe.ts`

Read-only, with a fixed argv, no client input and a 4 s timeout:

1. `protonvpn-cli status` → `protonvpn status` → `proton-vpn-cli status` (Proton community v2 and official v3 output)
2. `wg show interfaces` (WireGuard; needs CAP_NET_ADMIN — a permission error reports `unknown`)
3. sysfs scan of `proton*/pvpn*/wg*/tun*` interfaces — **informational only**

Honesty rules:
- The probe reports `connected` **only** on an explicit positive CLI signal. "Disconnected" never matches.
- An interface that merely exists is not proof of a connection.
- Missing binaries report `not_installed`. Errors or unrecognised output report `unknown`. Both refuse egress in `vpn` mode.
- The VPN exit IP is never extracted or returned.

## Proton → hub wiring (wm-protonvpn)

1. On the hub host, install the Proton VPN CLI or app, log in and connect. The account login
   stays in Proton's own keychain; the hub stores **no** VPN credentials and nothing goes in git.
2. Set `S3V3N_EGRESS_MODE=vpn` in `.env.local`.
3. The hub verifies the tunnel (15 s cache) before each remote egress. If the tunnel drops,
   requests are refused instead of leaking.
4. Turn on Proton's kill-switch as well (`protonvpn-cli ks --on` / app setting) for OS-level defence in depth.

Proton Mail Bridge, SimpleLogin reverse aliases, proxychains, reverse proxies and age/GPG
remain documented setup panels with presence detection on `/offsec/privacy`. They hold no
credentials (secrets go in `.env.local` or the OS keychain).

## Staged ladder position

Privacy egress protects the **operator's own** traffic, so it sits at **Stage 1**: a safe
default (`direct`), and any requested privacy route fails closed. It touches no third-party
target, so it needs no Stage 2 scope or Stage 3 attestation. Redirectors and catch-points
that face a target remain operator-run, on infrastructure you control and inside an active
engagement scope (`lib/offsec/scope-ladder.ts`).

## Surfaces

- `GET /api/offsec/privacy/egress` — hub-auth gated (`offsec:privacy-egress`, required even outside SECURE_MODE). Returns mode, readiness and the probe result. It never returns proxy URLs or credentials.
- `/offsec/privacy` → **Egress gate · fail-closed** panel. It shows READY/BLOCKED and the honest VPN state; without auth it shows "status unknown — nothing assumed".

## Tested vs not

- **TESTED:** parser formats, probe source precedence, all fail-closed paths (no direct call), legacy opt-out, and loopback bypass (`tests/privacy-vpn-probe.test.ts`, `tests/privacy-egress-failclosed.test.ts`). The live probe on the build box returned `not_installed`, which is correct because no Proton or WireGuard CLI is installed there.
- **NOT TESTED:** a real connected Proton or WireGuard tunnel. No VPN binary or account is available on the build box, and logging in to an account from CI would need credentials. The parser is tested against the documented CLI output formats; a live pass on an operator host is still required.
