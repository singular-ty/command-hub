# AURORA PHONE: home-screen launcher (Termux:Widget) with 4 modes

The step-by-step user guide is `phone/README-START-HERE.md` (it also ships inside the zip as `AURORA/README-START-HERE.md`/`.txt`).
This page covers the technical design and the test results.

## Pieces

| Path | Runs on | Role |
|---|---|---|
| `phone/install-phone.sh` | phone (Termux) | copies the launcher into `~/.aurora-phone/bin`, creates `~/.shortcuts/AURORA` plus 4 per-mode shortcuts with icons, creates the phone's ed25519 key, and pre-pairs the G18 with a pinned host key |
| `phone/termux/AURORA` | phone | the menu: Run here / Deploy to laptop / Share nearby / Remote in / Pair / Stop / Status |
| `phone/termux/aurora-run-here.sh` | phone | unpacks the zip into `$HOME/aurora` (private storage; skips the x64 runtimes and the 14b model), then runs `launcher/aurora-boot.mjs` with Termux `node` + `ollama` on 127.0.0.1:3300 using the 0.6b model |
| `phone/termux/aurora-deploy.sh` | phone | finds the paired device (LAN, then Tailscale, then phone-link), compares sha256, copies and unpacks only when needed, starts AURORA there, and tunnels `-L 127.0.0.1:P:127.0.0.1:P` |
| `phone/termux/aurora-remote.sh` | phone | Deploy restricted to the device's Tailscale address, with no copy step, on port 3300 |
| `phone/termux/aurora-share.sh`, `aurora-share-server.mjs` | phone | one-time link server: binds only to a private Wi-Fi/hotspot IP, uses a 24-byte random token, serves one complete download or lasts 10 minutes, shows a QR (qrencode) and the sha256 |
| `phone/termux/aurora-pair.sh` | phone | pairing: shows the phone key, asks for the device's details, then ssh-keyscan + fingerprint confirmation, and pins the key as HostKeyAlias=name |
| `phone/laptop/aurora-sshd.sh` | laptop (WSL) | user-mode OpenSSH server (no root): `~/.aurora-sshd`, port 22022, key-only, `AllowUsers` limited to RFC1918 + 100.64/10, `PermitOpen` limited to the AURORA ports, ed25519 + ed25519-sk. Also `pair`, `unpair`, `autostart` (Startup folder, no admin) and `phone-link` |
| `phone/laptop/aurora-target.sh` | laptop/any Linux | `info` / `unpack` / `start` on the target side (deploy sends it; on the G18 it's a symlink to the repo) |
| `phone/laptop/aurora-tailscale.sh` | laptop (WSL) | official static Tailscale build, `tailscaled --tun=userspace-networking` (no root/admin, no firewall change). Login is the owner's step |
| `phone/laptop/allow-lan-ssh.ps1` | laptop (admin, optional) | Windows + Hyper-V firewall rule: TCP 22022 from LocalSubnet + 100.64/10 only, Private profile |
| `phone/laptop/build-phone-zip.ps1` | laptop | builds `AURORA-phone-<commit>-enc.zip` (AES-256, same password file as the USB zip); `-Full` also builds the full zip with README + phone scripts |
| `phone/receivers/aurora-receive.{ps1,sh}` | other PC | download from a Share link, verify sha256, unlock with 7-Zip, run |
| `phone/receivers/aurora-remote-in.{ps1,sh}` | other PC | Remote in over Tailscale: `ssh -L 3300:127.0.0.1:3300 -p 22022 s3v3n@fortune` and then open the browser |

`scripts/portable/aurora-boot.mjs`: Ollama lookup order is `AURORA_OLLAMA_BIN`, then the stick's own build, then `ollama` on PATH
(Termux `pkg install ollama`, or a PC that already has Ollama). On Termux it opens the browser with `termux-open-url`.

## Security

- Every hub keeps binding 127.0.0.1 only. Remote viewing always goes through an SSH local forward; nothing listens on the LAN except
  the SSH door (key-only) and, while Share is open, the one-time link server.
- There are no public port-forwards or public tunnels (tests forbid ngrok/cloudflared/funnel). Remote access uses only Tailscale (WireGuard mesh, the owner's own tailnet).
- The phone's private key stays in Termux (`~/.ssh/aurora_ed25519`, 0600). The laptop only stores public keys, each tagged
  `no-agent-forwarding,no-X11-forwarding,permitopen=<AURORA ports>`. A forward to :3100 is refused (tested).
- Host keys are pinned per device name (`~/.aurora-phone/known_hosts`, `StrictHostKeyChecking=yes`, `HostKeyAlias`), so a DHCP address change doesn't matter and a different machine is rejected.
- Neither the ZIP password nor the AURORA passphrase is stored anywhere by these scripts. 7-Zip prompts run with echo off. Unpacked data lives in Termux private storage.
- The scripts never touch :3100 (docker hub), :3200 (aurora-black-3200), EIDOS (:8000), Hermes or Qwen. Deploy uses port 3310 by default; Remote in uses 3300.
- YubiKey: the SSH door accepts `sk-ssh-ed25519@openssh.com`. On PCs, `AURORA_SSH_KEY` / `-Key` switches to `~/.ssh/aurora_ed25519_sk`.
  Termux OpenSSH can't reach a FIDO2 key over NFC, so the phone keeps its own ed25519 key (`AURORA_SSH_KEY` in `~/.aurora-phone/config` is ready for when it can).

## Why the laptop door is user-mode WSL sshd

This shell has no admin and no sudo. The Wi-Fi profile is **Public**, and the Hyper-V firewall default inbound for WSL is **Block**.
A phone on the Wi-Fi timed out on 192.168.4.32:22022 (tested). There are three ways in, and none needs a permanent change:
1. **phone-link** (works now, no admin): the laptop dials the phone's Termux sshd (`ssh moto`, outbound) with
   `-R 127.0.0.1:22022:127.0.0.1:22022`. The phone then reaches the door at its own 127.0.0.1:22022.
2. **Tailscale userspace** (no admin): tailnet peers reach the door through tailscaled's netstack.
3. **allow-lan-ssh.ps1** (one UAC "Yes"): scoped firewall rules.

## Test results (2026-12-07, G18 FORTUNE, laptop side)

| Test | Result |
|---|---|
| Phone → laptop SSH key login over phone-link (real phone, `aurora_ed25519`) | `LOGIN_OK FORTUNE s3v3n` |
| Password / keyboard-interactive login attempt | `Permission denied (publickey)` |
| Forward to 127.0.0.1:3100 through the door | refused (`stdio forwarding failed`) |
| Phone → 192.168.4.32:22022 directly over Wi-Fi | **timed out** (Public profile + Hyper-V block; needs Way B or Tailscale) |
| Deploy, copy path (fresh target): info → scp 440,653,082 B → sha256 verify → 7-Zip unpack (password typed at prompt) | OK; 4,834 files, 537 MB unpacked, `.aurora-zip.sha256` recorded |
| Deploy again (sha/full-build check) | "already has the full AURORA build: nothing to copy" |
| Deploy start + tunnel (test env.enc) | passphrase prompt in 5 s, `READY` in 21.3 s (unlock 0.5 s, ollama 19.6 s, hub 1.1 s); 27.6 s from tap to "hub is up"; `/boot` 200 through the tunnel |
| Chat through the tunnel `/api/llm/chat` auto → ollama 0.6b | cold: timeout at 49 s (model load from /mnt/c); warm: "AURORA PHONE TUNNEL ONLINE" in 1.7 s and then 0.36 s |
| Close the tunnel (kill the phone-side ssh) | hub, ollama and launcher all exit; ports 3310/3311/11500 closed |
| Share server: public bind (8.8.8.8) | refused |
| Share: wrong token | 404 |
| Share → Linux receiver | sha256 OK, unpacked, launcher started (stopped at the passphrase prompt) |
| Share → Windows receiver (`aurora-receive.ps1`) | 440 MB downloaded + sha256 OK in 7 s, 7-Zip prompt reached |
| Second download of a used link | refused (server exits after one complete download) |
| Tailscale userspace on laptop | installed 1.106.4 (sha256 verified), tailscaled running, state `Logged out` (the login is the owner's step) |
| vitest `tests/aurora-portable.test.ts` + `tests/aurora-phone.test.ts` | 9 + 6 passed |

### Not tested yet (phone storage full; phone-side steps on hold)

The phone has **1.8 GB free of 49 GB** and **3.6 GB RAM**. The full USB zip (13.27 GB) and even the no-models zip (4.03 GB) can't fit.
The phone build (`AURORA-phone-*-enc.zip`, about 440 MB, 0.6b model) fits once about 1.3 GB is free. These steps haven't run yet:
pushing the zip to `/sdcard/Documents/AURORA/`, `install-phone.sh`, adding the widget, Run here on ARM64 (boot time, RAM, chat reply),
Share served from the phone's own Wi-Fi IP, Remote in from the phone, and the phone Tailscale app.