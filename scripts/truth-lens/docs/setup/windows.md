# Windows — reduce telemetry (honest limits)

Applies to Windows 10/11 Home and Pro as commonly shipped. Enterprise/Education/LTSC can go further with Group Policy and official “Security Baseline” packs. Names below are typical; they move between feature updates.

## What you can reasonably do

1. **Diagnostic data.** Settings → Privacy & security → Diagnostics & feedback. Set diagnostic data to the lowest available level (often “Required” only). Turn off “Tailored experiences,” optional diagnostic data, and “Improve inking & typing” if present. On Home you usually cannot set this to “Security” (the lowest Enterprise/LTSC level).
2. **Advertising ID and tracking.** Settings → Privacy & security → General: turn off advertising ID, “Let websites show me locally relevant content,” and “Let Windows improve Start and search results by tracking app launches” if you do not want those. Settings → Privacy & security → Search: reduce Cloud search / history if listed.
3. **Activity history and timeline.** Privacy & security → Activity history: stop collecting, clear history, do not send to Microsoft if the toggle exists.
4. **Connected experiences / optional services.** Under Privacy & security and in Microsoft Store settings, decline optional online experiences you do not use. In Settings → Apps, uninstall Store apps you never wanted (they can still wake up and phone home while installed).
5. **Find My Device, location, camera, microphone.** Disable location access globally or per-app if you do not need it. This is a privacy choice, not a telemetry off switch (Windows still uses other signals).
6. **Microsoft account vs local account.** A local account avoids a continuous Microsoft-account sync path. Some Store and OneDrive features then simply will not work. That is a trade, not a bug.
7. **Hosts / DNS blocklists.** You may point DNS at a filtering resolver you trust, or add well-known telemetry hostnames to `C:\Windows\System32\drivers\etc\hosts` (needs Administrator). This is incomplete: some endpoints are not in public lists, and breaking `*.microsoft.com` wholesale will break updates and Store. Prefer a maintained list you can audit, and keep a backup of the original hosts file.
8. **Firewall.** Windows Defender Firewall inbound is already fairly tight. For outbound, the built-in UI is limited; a careful outbound policy is possible with advanced firewall rules or a third-party tool. Block only hosts you have identified. Do not download a random “Windows spy disabler” executable.
9. **Services.** Official guidance is to use Settings and Group Policy, not to disable half of `services.msc` by a viral list. Disconnecting Connected User Experiences and Telemetry (`DiagTrack`) is a common hardening step on machines you administer; it can also break Feedback Hub and some diagnostics. On a work-managed PC, your organization may override this.
10. **Browser.** See the browser section at the end of this file. Edge “optional diagnostic data” has its own toggle.

## What you cannot fully disable

- **Required diagnostic data** on Home/Pro still leaves the device. Microsoft documents that this includes device and reliability data.
- **Windows Update, licensing, Defender cloud, and SmartScreen** talk to Microsoft if those features are on. Turning them all off raises security risk; this guide does not recommend running unpatched Windows to “go quiet.”
- **Hardware and firmware** (OEM utilities, NVIDIA/AMD/Intel helpers, printer tools) have their own channels. Windows settings do not cover them.
- **A Microsoft 365 / work tenant** can apply policies you cannot see locally.
- **Kernel-level or attested services** (for example some anti-cheat or HVCI paths) are outside these toggles.

## Browser hardening (Windows or any desktop)

- Use a current browser; apply updates.
- Prefer a strict tracking-protection / default-deny third-party cookie mode (Firefox Standard→Strict, or a Chromium browser with an audit-able uBlock Origin filter set).
- Turn off “improve [browser] by sending crash/usage reports” if you want less vendor telemetry; leave crash reports on if you need them.
- Do not log into a personal search or social account in the same profile you use for clean-session research. Truth Lens already uses cookieless sessions; your interactive browser is a different compartment.
- Disable or do not install unnecessary extensions. Each extension is a new trust root.
- Consider a separate browser profile or a VM for research (see [vm-local.md](vm-local.md)).

## Copy-paste prompt for your own AI

```
I am on Windows (tell the assistant the exact edition and version: Settings → System → About). I want to reduce OS, Microsoft-account, and browser telemetry for privacy research, not to evade bans or break licensing. Walk me through the official Settings and, if I have Pro, the relevant Group Policy paths. After each step, wait for me to confirm what I see. If a toggle is missing, say so and do not invent a registry hack unless you label it optional and reversible. Warn me before anything that disables Windows Update, Defender, or login. Also list what still phones home when we are done. Do not give me a random “debloat” script.
```
