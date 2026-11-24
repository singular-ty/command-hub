# iOS / iPadOS — reduce telemetry (honest limits)

iOS is a locked-down, tightly integrated system. You have fewer levers than on a desktop, and several important ones are **all-or-nothing Apple-account choices**.

## What you can reasonably do

1. **Analytics.** Settings → Privacy & Security → Analytics & Improvements: turn off Share iPhone/iPad Analytics, Share with App Developers, Improve Siri & Dictation, Improve Assistive features, as present. This reduces, it does not zero, Apple’s device analytics.
2. **Apple Advertising.** Settings → Privacy & Security → Apple Advertising: turn off Personalized Ads.
3. **Tracking permission.** Settings → Privacy & Security → Tracking: disable “Allow Apps to Request to Track.” This is the App Tracking Transparency switch. Apps can still use other signals.
4. **Location.** Review every app. Set to Never or While Using. In System Services, review Significant Locations, iPhone Analytics, Routing & Traffic, and similar. Some system services are required for Find My or Emergency SOS.
5. **Siri, Search, Look Up, Apple Intelligence features.** If you do not want query text leaving the device, disable Siri & suggestions and review the current Apple Intelligence / private-cloud toggles for your version. Features you leave on will use Apple’s path for those features.
6. **iCloud and the Apple ID.** Mail, Photos, backup, Keychain, and iMessage in the cloud are large data flows. Signing out is the hard isolation option and costs you those services. Two-factor and Find My are also tied to that account.
7. **Background App Refresh, Bluetooth, and unused apps.** Turn off unused radios’ extra services; delete apps you do not use.
8. **Lockdown Mode** (Settings → Privacy & Security). Apple’s official high-threat mode. It shrinks the attack surface (and some features). It is not marketed as a telemetry-off switch, but it is the strongest official “make this phone do less” mode. Read Apple’s current list of what it breaks before you enable it on a daily driver.
9. **DNS.** Settings → VPN & Device Management can add a DNS or VPN profile you trust. As on other platforms, this is incomplete against hard-coded endpoints.
10. **Safari / another browser.** Prevent cross-site tracking, clear data, use a separate tab group or device for research. Third-party browsers on iOS still use WebKit and still run on top of the same OS identity.

## What you cannot fully disable

- **You cannot remove or replace iOS**, inspect the baseband, or run a packet-level outbound firewall the way a desktop can (without a VPN app you then have to trust).
- **Apple ID, APNs (push), certificate/OCSP, Software Update, and Find My** (when enabled) will contact Apple.
- **ATT off is not “apps cannot fingerprint me.”** It mainly stops the official tracking *prompt* and IDFA-style path.
- **Work/school MDM** can silently enforce settings.
- There is no supported “iOS without Apple.” Anyone claiming otherwise is asking you to jailbreak or to install an unofficial OS; this guide will not walk that path.

## Copy-paste prompt for your own AI

```
I am on iOS or iPadOS (I will give the version from Settings → General → About). I want to reduce Apple analytics, ad personalization, app tracking requests, and optional Siri/Search sharing for privacy research. Walk me through official Settings only, one pane at a time, and wait for me. Explain Lockdown Mode as an option, including what it breaks. Do not tell me to jailbreak. If I am using iCloud, explain the trade of signing out. List what still contacts Apple when we are done.
```
