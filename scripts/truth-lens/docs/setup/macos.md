# macOS — reduce telemetry (honest limits)

Written against macOS as commonly shipped in 2025–2026 (Ventura and later). Apple moves panes inside System Settings often.

## What you can reasonably do

1. **Analytics & Improvements.** System Settings → Privacy & Security → Analytics & Improvements: turn off “Share Mac Analytics,” “Share with App Developers,” and “Share iCloud Analytics” if listed. Improve Siri & Dictation can also be off.
2. **Advertising.** System Settings → Privacy & Security → Apple Advertising: turn off personalized ads. This is an ad-interest flag, not a claim that Apple stops all measurement.
3. **Location Services.** Disable globally or per-app. System Services (down the same pane) has “Significant Locations,” “Location-Based Suggestions,” etc. Review each line. Some system services will still use location for Find My or emergency calls if those are on.
4. **Siri, Spotlight Suggestions, Look Up.** Disable Siri if you do not use it. In Spotlight settings, disable “Help Apple Improve Search” / Siri Suggestions if present. These features send queries to Apple when enabled.
5. **iCloud.** What you sync (Photos, Drive, Keychain, Mail) is data leaving the machine. A Mac used as a research compartment can stay signed out of iCloud; then Find My, iMessage sync, and Keychain sync will not work. That is a trade.
6. **Screen Time / sharing analytics** if you do not use them.
7. **Hosts / DNS.** `/etc/hosts` or a local DNS resolver (for example a filtered resolver, or a tool like Little Snitch / Lulu for outbound alerts). Blocking `*.apple.com` will break updates, iCloud, and Notarization. Be surgical. Keep a backup.
8. **Firewall.** System Settings → Network → Firewall: turn on. The built-in firewall is mainly inbound. For outbound, you need a third-party prompt-based firewall and patience. Expect false positives.
9. **Background items.** System Settings → General → Login Items & Extensions: remove helpers you did not choose (OEM updaters, chat apps).
10. **Browser.** Same rules as in [windows.md](windows.md) (separate profile, tracking protection, few extensions). Safari has an Intelligent Tracking Prevention path; it is not a full anti-telemetry switch.

## What you cannot fully disable

- **Apple system updates, notarization, OCSP/certificate checks, and iCloud (when signed in)** will still contact Apple.
- **T2 / Apple silicon** devices have a secure enclave and firmware update path you do not fully instrument from the Settings app.
- **iPhone-for-Mac continuity** (Handoff, AirDrop, Universal Clipboard) is itself a radio and identity path if left on.
- Apple does not offer a public “security-only diagnostic data” knob comparable to Windows LTSC. Off means *less*, not *none*.
- If the Mac is MDM-enrolled (work/school), your local toggles may be cosmetic.

## Copy-paste prompt for your own AI

```
I am on macOS (I will paste the exact version from System Settings → General → About). I want to reduce Apple analytics, advertising personalization, Spotlight/Siri suggestion traffic, and browser tracking for privacy research. Walk me through System Settings pane by pane and wait for me to confirm what I see. Do not tell me to disable Software Update or SIP. If I am signed into iCloud, explain the trade of signing out rather than commanding it. List what still contacts Apple when we finish. No random “privacy scripts” from GitHub unless you name a well-known, auditable project and I ask for it.
```
