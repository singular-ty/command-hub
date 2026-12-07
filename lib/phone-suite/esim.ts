/**
 * eSIM feasibility (Silent.link eSIM from the laptop / a "virtual eSIM phone" in the hub).
 * Verdict researched 2026-11-29. Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const ESIM_VERDICT = {
  summary:
    "Not feasible to virtualize. An eSIM profile can only be installed into a physical eUICC chip (GSMA SGP.22): the profile's keys are provisioned into secure hardware and are never exported, so no emulator, VM or hub process can 'run' the Silent.link eSIM.",
  whatIsProgrammableFromTheLaptop: [
    "Silent.link order status / balance / expiry via its public order API (already in the hub: SILENTLINK_ORDER_TOKEN).",
    "Top-ups and renewals: manual on silent.link (pay XMR); the hub can show the invoice target and track it with the XMR wallet.",
    "Reading inbound SMS on US.PLUS: only on the device holding the eSIM (no API). With a phone attached by ADB, the hub's existing Phone Suite (/signal/phone, adb) can read the SMS inbox of YOUR device with your consent.",
    "Laptop with built-in WWAN + eSIM (some business laptops; Windows 'Cellular' settings): can hold the profile for DATA only. The RTX 5080 G18 has no WWAN modem — UNVERIFIED for your exact SKU; check Device Manager › Network adapters for a 'Mobile Broadband' device.",
  ],
  notFeasible: [
    "Android Emulator / Waydroid / Genymotion: emulated radios only; they cannot hold a real eSIM or connect to a carrier.",
    "Cloning or exporting the profile: blocked by design (SGP.22), and against the carrier/Silent.link terms.",
    "Calls/SMS through the hub over the eSIM: Silent.link provides no voice and no outbound SMS at all.",
  ],
  makeItWork: [
    "Physical route (recommended): a spare eSIM-capable Android (Pixel 6+ on GrapheneOS fits your WRAITH plans) holds the Silent.link eSIM for private data; attach it by USB/ADB or Wi-Fi ADB so the hub reads its status/SMS (your device, your consent).",
    "Removable eUICC route: a 9eSIM / eSIM.me card in a USB SIM reader or LTE USB modem (e.g. Quectel EC25 / EM12 in a USB enclosure) — profiles can be downloaded with lpac (open-source LPA) onto the removable card, then the modem gives the laptop data over the Silent.link profile (DATA.PLUS is data-only). Requires the profile's activation code before first install; Silent.link activation codes are single-use, so install once.",
    "AI voice line stays on Twilio/Telnyx VoIP (no SIM) — that is the part the hub drives.",
  ],
  sources: [
    "GSMA SGP.22 RSP technical specification (consumer eSIM)",
    "https://silent.link/ (no voice, inbound SMS only on US.PLUS)",
    "lpac — open-source Local Profile Assistant (github.com/estkme-group/lpac)",
  ],
}
