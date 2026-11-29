# SS7 — how the attacks work and how to defend a phone system (defensive study)

## What SS7 is
Signalling System No. 7 is the 1970s–80s signalling protocol suite that carriers use between switches for
call setup, SMS delivery, roaming and number translation (MAP over TCAP/SCCP). It was designed for a closed
club of trusted operators and has no end-user authentication: a message that arrives from a peer network
with valid formatting is generally trusted. Diameter (4G/LTE) and GTP inherit similar trust problems;
5G SBA adds TLS/OAuth between functions but interconnect still relies on SEPP and operator hygiene.

## Attack classes (conceptual)
- Location tracking: abuse of MAP queries such as AnyTimeInterrogation / ProvideSubscriberInfo / SendRoutingInfo
  lets a party with SS7 access learn the serving cell of a subscriber.
- SMS interception: a forged UpdateLocation re-registers the victim as roaming on an attacker-controlled
  MSC/VLR so SMS (including one-time codes) is delivered there.
- Call interception / redirection: call-forwarding manipulation (RegisterSS / InsertSubscriberData) routes
  calls through an attacker number.
- Denial of service: cancelling a subscriber's location or corrupting the profile drops service.
- Fraud: unauthorised roaming / USSD manipulation.
Access usually comes from leased global titles, compromised or careless operators, or grey-market SS7
gateways; it is not something an end user can block on the handset.

## Signals that suggest an attack
- SMS one-time codes that never arrive while the account receives login alerts.
- Sudden loss of service with "no network" while others nearby are fine; calls going straight to voicemail.
- Unexpected call-forwarding settings (check with *#21# / *#62# / *#67# on GSM networks).
- Carrier notices of SIM change or roaming registration you did not make.

## Mitigations for the operator's phone system
1. Never use SMS or voice calls as an authentication factor for anything that matters; use FIDO2 security
   keys or TOTP apps. Remove the phone number as a recovery path where possible.
2. Carry sensitive voice/text over end-to-end encrypted apps (Signal) or SIP over TLS + SRTP (ZRTP where
   possible) instead of the circuit-switched network; SS7 interception then yields only ciphertext/metadata.
3. Use a data-only eSIM (e.g. a privacy eSIM provider) and a VoIP number from a provider that supports
   TLS/SRTP; this removes the circuit-switched voice/SMS path from the main line.
4. Carrier controls: SIM/port-out PIN, number lock, account passcode; ask whether the carrier runs an SS7/Diameter
   signalling firewall (GSMA FS.11/FS.19/FS.21 guidance).
5. Lock down the SIP trunk: TLS 5061 only, SRTP mandatory, strong per-device credentials, IP allowlists,
   fail2ban/rate limits on REGISTER/INVITE, disable guest calls, no open SIP on 5060 from the internet.
6. Monitoring: alert on call-forward changes, new device registrations on the SIP account, SMS-OTP failures,
   and roaming registrations; log every inbound/outbound call to the hub audit stream.
7. Phone OS hygiene: GrapheneOS-class hardening, disable 2G (2G downgrade enables IMSI-catcher attacks),
   enable "require LTE/5G only" where supported, keep baseband updated.

## What the companion should and should not do
Explain, detect and harden. It never sends SS7/Diameter traffic, never acquires global-title access and never
helps target a third party's phone.
