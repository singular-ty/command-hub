# Local VMs — VirtualBox, KVM, Whonix, Tails, Qubes (honest limits)

A virtual machine is a **compartment**: a guest you can snapshot, throw away, and keep off your main accounts. It is only as isolated as the hypervisor, the guest additions, and the network path you give it.

## Everyday hypervisors (VirtualBox, KVM/QEMU, VMware, Hyper-V)

- **Use a current hypervisor** from the official channel. Nested guests and unsigned extension packs are extra trust.
- **Do not install Guest Additions / virtio tools until you understand them.** Clipboard, folder share, and drag-and-drop are convenience channels *into* the host. For a research compartment, prefer no shared clipboard and no shared folders, and copy files out with a one-way method you chose.
- **Network modes.** NAT is simple and reuses the host IP (the destination site still sees one subscriber line). A bridged adapter looks like another LAN device. A host-only or internal network plus a separate gateway VM (the Whonix pattern) is stronger isolation. “I turned on a VPN inside the guest” still depends on the guest not leaking (WebRTC, IPv6, DNS).
- **Disable what the guest OS would disable anyway** — follow [windows.md](windows.md), [macos.md](macos.md), or [linux.md](linux.md) *inside* the guest. The hypervisor does not do that for you.
- **Host telemetry is still on the host.** A quiet guest does not silence Windows on the laptop underneath it.
- **Snapshots** are part of the method: take one at a known-clean state; roll back after a messy session.

## Whonix

Whonix is a two-VM design (Workstation + Gateway) that forces guest traffic through Tor. It is a real project with real documentation. It does **not** make you anonymous by itself (user behavior, logins, and fingerprints still count). It also does not exempt you from Tor exit steering — Truth Lens will *measure* that, not pretend it is invisible. Follow the official Whonix documentation rather than a blog mirror.

## Tails

Tails is a live, amnesiac OS that routes through Tor and forgets the session when you shut down, unless you explicitly create a persistent volume. It is well suited to “leave no research profile on disk.” It is slower, some hardware (especially Wi-Fi and newer GPUs) can be painful, and persistence is a trade. Official docs only.

## Qubes OS

Qubes is a compartmentalizing desktop (Xen VMs, templates, disposable VMs, and a networking VM you can route through a VPN or Tor). It is the strongest *standard* “many boxes on one computer” option for people willing to live inside its model and its hardware list. It is not a magic cloak: the host (dom0), the hardware, and any VM you log into are still in play. Official hardware compatibility and install docs only.

## What none of these give you

- A guarantee that a website will show you the same page it shows a “typical” user (see Truth Lens steering and canary drift).
- Immunity from hypervisor escapes, bad guest additions, or a host already compromised.
- A legal way to bypass a service’s bot challenge. If a site challenges the VM, record it and back off.

## Copy-paste prompt for your own AI

```
I want a local VM compartment for privacy research (Truth Lens-style clean sessions). I will tell you my host OS and whether I prefer VirtualBox, KVM, Whonix, Tails, or Qubes. Walk me through official install and isolation settings (no shared clipboard/folders unless I ask, network mode, snapshots). Do not tell me to run untrusted “VM stealth” packs or to spoof disk serials to evade software licenses. Explain what the host can still see and what Tor/VPN cannot hide. Wait after each step so I can confirm what I see.
```
