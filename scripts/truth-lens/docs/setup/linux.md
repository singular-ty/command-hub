# Linux — reduce telemetry (honest limits)

Linux is not one product. Ubuntu, Fedora, Debian, Arch, Fedora Silverblue, and a custom Arch install have very different default “phoning home.” This is a map, not a single switch.

## What you can reasonably do

1. **Know your distro’s official telemetry.**
   - Ubuntu has had `ubuntu-report`, popularity-contest (often off), and snap/Store traffic. Check Settings → Privacy and `ubuntu-report` docs for your release before deleting packages.
   - Fedora may enable countme / ABRT / GNOME health; see the current Fedora privacy docs.
   - Debian’s `popularity-contest` is opt-in on install. If you never agreed, it should not be running.
   - A minimal Debian or Alpine install with no desktop has almost no vendor analytics; you still have NTP, DNS, and package mirrors.
2. **Uninstall or disable only what you identified.** Use the distro’s package manager (`apt`, `dnf`, `pacman`) so removals are reversible. Avoid “privacy” install scripts that rewrite systemd units you have not read.
3. **GNOME / KDE / desktop “improvements.”** In GNOME Settings → Privacy, disable location, file-history if you want, and diagnostics if shown. KDE has its own telemetry checkbox in System Settings → User Feedback. Wayland vs X11 is a security/privacy surface, not an analytics off switch.
4. **Package mirrors and automatic updates.** These are not “spyware,” but they do reveal a package list and an IP to the mirror. You can use a local mirror or Tor for apt in some setups (Whonix — see [vm-local.md](vm-local.md)). Breaking updates to hide the mirror is a bad trade.
5. **Hosts / DNS / firewall.** `systemd-resolved` or a local Unbound/dnsmasq can use a filtering DNS you trust. `nftables` or `iptables` plus a documented inbound-default-deny is standard. Outbound default-deny is possible and high-maintenance. Keep a console path if you lock yourself out of SSH.
6. **Flatpak / snap / AppImage.** Each has its own update and remote; Flatpak remotes and snapd talk to their stores. Disable remotes you do not use.
7. **Firmware (fwupd) and OEM utilities.** Useful and networked. Decide per machine.
8. **Browser.** Same compartment advice as other platforms. A dedicated Firefox profile with strict tracking protection, or a throwaway VM, is more effective than a 400-line sysctl file.

## What you cannot fully disable

- **Kernel, CA certificates, NTP, and DNS** will still emit traffic as long as you are on a network.
- **If you use a vendor kernel or a cloud image**, the image may include a guest agent (see [vm-gcp.md](vm-gcp.md)) that is not “Linux telemetry” in the desktop sense but still reports.
- **Secure Boot / OEM firmware** is outside the distro.
- **You cannot “Linux away” an account** you still use in the browser (Google, Microsoft, GitHub). That traffic is the account, not the kernel.

## Copy-paste prompt for your own AI

```
I run Linux. I will paste `uname -a`, the distro name and version from /etc/os-release, and whether this is a laptop, desktop, or VM. I want to reduce distro and desktop telemetry and tighten DNS/firewall without breaking updates or SSH. Walk me through official settings and packages for MY distro only. Wait after each step. Do not give me a generic “disable systemd” list. Name the package or toggle, how to undo it, and what will still leave the machine when we are done.
```
