# Setup and telemetry-hardening guides

These guides help an operator reduce **OS, cloud, and browser telemetry** that can contaminate a research observation (the same threat model as Truth Lens: cookies, advertising IDs, and vendor analytics changing what you are shown). They are **not** instructions to evade bans, hide from lawful process, or impersonate another person.

**Honesty first:** you cannot fully disable telemetry on most commercial operating systems, phones, or clouds. The vendor still needs some crash, billing, or security signals. A hardened setup *reduces* the data you volunteer; it does not make you invisible.

| Guide | Path |
| --- | --- |
| Windows | [windows.md](windows.md) |
| macOS | [macos.md](macos.md) |
| Linux | [linux.md](linux.md) |
| Android | [android.md](android.md) |
| iOS / iPadOS | [ios.md](ios.md) |
| Local VMs (VirtualBox, KVM, Whonix, Tails, Qubes) | [vm-local.md](vm-local.md) |
| Google Cloud VM | [vm-gcp.md](vm-gcp.md) |

Each file ends with a **copy-paste prompt** you can give your own AI so it can walk *you* through the steps on *your* machine, slowly, and stop when a setting is missing or needs an admin.

Shared principles:

- Prefer official settings and documented vendor tools over random “debloat” scripts.
- A hosts/DNS blocklist can break captive portals, vendor update channels, or banking apps. Keep a way to undo it.
- Blocking a domain is not the same as uninstalling a service. Some clients use hard-coded IPs or certificate-pinned channels you cannot see in DNS.
- If you use a vendor account (Microsoft, Apple, Google, a phone OEM), that account is itself a telemetry path.
- These guides were written 2026-11-22. Menu names move; treat them as a map, not a screenshot of your OS.
