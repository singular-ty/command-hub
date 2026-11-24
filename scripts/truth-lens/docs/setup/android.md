# Android — reduce telemetry (honest limits)

Stock Android with a Google account is a Google-services environment. A device running GrapheneOS or a similarly audited, unlocked-bootloader build can go much further. The two should not be confused.

## What you can reasonably do (stock / OEM Android)

1. **Google account.** Every signed-in account is a telemetry and ads-identity path. A research device can stay without a Google account; then Play Store, backup, and Find My Device will not work as usual.
2. **Ads & personalization.** Settings → Google → Ads: reset advertising ID, or delete it if the version offers that, and turn off “Personalized ads.” This is an interest flag, not an off switch for Google’s device checks.
3. **Usage & diagnostics.** Settings → Google → (usage & diagnostics) and the OEM’s own “diagnostic data” / “user experience program” toggles (Samsung, Xiaomi, etc. each have one). Turn them off if you do not want the program.
4. **Location, nearby devices, scanning.** Disable Wi-Fi and Bluetooth scanning that is used to improve location when those radios are “off.” Review app location access: allow only While in use, and never for apps that do not need it.
5. **Autofill, backup, timeline / Web & App Activity, Location History, YouTube history.** These live in myactivity.google.com and in Google Settings. They are among the largest voluntary data flows. Pause or delete what you do not need.
6. **App permissions and unused apps.** Revoke unused permissions. Uninstall OEM bloat you can uninstall; disable what you cannot uninstall if the OEM allows it. Disabled is not uninstalled: some receivers may still run.
7. **DNS / Private DNS.** Settings → Network → Private DNS can point at a filtering resolver (DNS-over-TLS). This is one of the few stock, official levers. It will not catch apps that use hard-coded IPs or their own DoH.
8. **Firewall.** Stock Android has no full outbound firewall in the Settings UI. A VPN-based firewall app can work; you are then trusting that app and a always-on VPN. On a work profile, your admin may forbid this.
9. **Browser.** Use a current browser; avoid logging into personal accounts in the research profile. For stronger isolation, use a separate user / work profile if the OEM provides one.

## GrapheneOS / audited de-Googled builds (different category)

A device that officially supports a locked, verified GrapheneOS (or similar) install can run without Google Play, with per-network and per-app sensors, and with a thinner telemetry surface. This is a **reinstall**, not a Settings toggle, and it is only as good as the project and the hardware. It is still not radio-silent (cellular, NTP, certificate checks, and whatever apps you install).

## What you cannot fully disabled

- **The baseband / radio stack** is a separate computer. You cannot audit it from the Android UI.
- **SafetyNet / Play Integrity, carrier services, IMS, and emergency location** can still contact vendors and carriers when those features are in use.
- **OEM un-removable apps** (especially on locked bootloaders) may ignore your “disable.”
- **iOS-style lockdown is not a single Android switch.** Stock Android with a Google account will still talk to Google when Play services are present.
- **A stolen-device or factory-reset protection account** is a trade against theft, not a telemetry feature, but it is still an identity path.

## Copy-paste prompt for your own AI

```
I have an Android phone. I will tell you the OEM, Android version, and whether this is stock, a work profile, or a GrapheneOS-style build. I want to reduce Google and OEM telemetry and tighten app permissions for privacy research. Walk me through official Settings only first. Do not tell me to root the phone or flash a random ROM. If a toggle does not exist on my OEM skin, say so. Explain the trade of removing my Google account. List what still leaves the device (including the radio) when we finish.
```
