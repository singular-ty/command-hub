/**
 * WIP / local-tool integration modules for the Lab. "wip" = honest non-functional shell.
 *
 * osec4: every entry carries an honest status. Hard-limit capabilities (IMEI /
 * chip-serial rewrite, live call interception or audio injection, self-propagating
 * malware, packaged leaked exploits) are WIP shells or reference-only — they hold
 * no binaries to run and this file imports nothing that executes.
 * Where a REAL hub module already covers the need, `route` links to it instead of
 * duplicating it. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type LabKind = "wip" | "local"

export interface LabModule {
  id: string
  title: string
  kind: LabKind
  summary: string
  /** For kind="local": what it would drive + how to set up. For "wip": why it's a shell. */
  detail: string[]
  bins?: string[]
  credit?: string
  link?: string
  /** Internal route of an existing REAL hub module that covers the lawful part of this need. */
  route?: string
  routeLabel?: string
  /** Legal limit / hard line, shown verbatim on the card. Not legal advice. */
  legalLimit?: string
  /** Reference documentation only — nothing is packaged, downloaded, or runnable. */
  referenceOnly?: boolean
}

export const LAB_MODULES: LabModule[] = [
  {
    id: "spoofer",
    title: "Caller-ID / IMEI / Location Spoofer",
    kind: "wip",
    summary: "WORK IN PROGRESS — non-functional shell. No spoofing is implemented or will be shipped.",
    detail: [
      "Caller-ID, IMEI, and location spoofing are hardware-gated and, in most jurisdictions, illegal to use for fraud.",
      "This suite will not ship working interception/spoofing code. This page is an honest placeholder only.",
    ],
    legalLimit:
      "HARD LIMIT — never shipped. US: modifying telecom identifiers (IMEI/ESN) is 18 U.S.C. § 1029(a)(9); caller-ID spoofing with intent to defraud violates the Truth in Caller ID Act (47 U.S.C. § 227(e)). IMEI lives in modem firmware/secure storage.",
    route: "/offsec/phone",
    routeLabel: "Phone Suite (your own device, ADB/scrcpy)",
  },
  {
    id: "sip-diptrunk",
    title: "SIP / Dip-Trunk Telephony",
    kind: "wip",
    summary: "WORK IN PROGRESS — non-functional shell.",
    detail: [
      "Carrier 'dip' trunking and SIP origination abuse are telecom-fraud vectors.",
      "No dialing/trunking is implemented. Placeholder for lawful lab-only VoIP research documentation.",
    ],
    legalLimit: "No origination, dialing, or trunk access. Toll fraud / unauthorized trunk use is wire fraud (18 U.S.C. § 1343).",
    route: "/offsec/hardware",
    routeLabel: "Hardware & RF → VoIP panel (sngrep / Asterisk reference)",
  },
  {
    id: "phreaking",
    title: "Phone Phreaking Tools",
    kind: "wip",
    summary: "WORK IN PROGRESS — historical/education placeholder.",
    detail: ["Reserved for historical/educational reference material only. Nothing functional is shipped."],
    legalLimit: "Historical/educational only. No tone generators or signalling tools are bundled.",
    referenceOnly: true,
  },
  {
    id: "cell-intercept",
    title: "Active Cellular Interception",
    kind: "wip",
    summary: "WORK IN PROGRESS — will remain a non-functional shell.",
    detail: [
      "Active interception of cellular communications is illegal for unauthorized parties and hardware-gated.",
      "This will never ship as working code.",
      "For YOUR own device ops, use the real Phone Suite at /offsec/phone (scrcpy + ADB).",
    ],
    legalLimit:
      "HARD LIMIT — never shipped. Intercepting others' calls or injecting audio into them violates the Wiretap Act (18 U.S.C. § 2511). IMSI-catcher operation also breaks FCC rules.",
    route: "/offsec/phone",
    routeLabel: "Phone Suite (your own device only)",
  },
  {
    id: "kali-adb",
    title: "Kali / ADB Integration",
    kind: "local",
    summary: "Launcher/config for your own locally-installed Android Debug Bridge + Kali tooling.",
    detail: [
      "Detect `adb` and drive YOUR connected device: adb devices · adb shell · adb install.",
      "Kali: run inside your own Kali VM/WSL/NetHunter; this panel documents the toolchain and builds safe commands.",
      "No device is accessed without you connecting it and authorizing debugging.",
    ],
    bins: ["adb", "fastboot"],
    credit: "Android Open Source Project / Offensive Security (Kali)",
    link: "https://www.kali.org/",
    route: "/offsec/android-lab",
    routeLabel: "Android Lab (disposable AVDs + adb) · Phone Suite at /offsec/phone",
    legalLimit: "Only devices you own or are authorized to test. External real devices are staged-ladder gated.",
  },
  {
    id: "virtualization",
    title: "Virtualization",
    kind: "local",
    summary: "Config/launcher references for your own hypervisors.",
    detail: [
      "QEMU/KVM, VirtualBox, libvirt, Docker: documented commands to spin up isolated lab VMs/containers.",
      "Build disposable attack/victim labs; nothing auto-provisions.",
    ],
    bins: ["qemu-system-x86_64", "VBoxManage", "virsh", "docker", "vagrant"],
    credit: "QEMU / Oracle VirtualBox / libvirt / Docker",
    link: "https://www.qemu.org/",
    route: "/offsec/android-lab",
    routeLabel: "Android Lab (real emulator/AVD virtualization on this host)",
  },
  {
    id: "lora",
    title: "LoRa / SDR Radio",
    kind: "local",
    summary: "Reference/config for your own SDR + LoRa hardware.",
    detail: [
      "GNU Radio, rtl_sdr, gqrx, LoRa gateways: documented, lawful RX workflows for hardware you own.",
      "Transmit only on bands/power you are licensed for. No TX helper is bundled.",
    ],
    bins: ["gnuradio-companion", "rtl_sdr", "gqrx"],
    credit: "GNU Radio / Osmocom",
    link: "https://www.gnuradio.org/",
    route: "/offsec/hardware",
    routeLabel: "Hardware & RF (SDR: rtl-sdr / HackRF / GNU Radio panels)",
    legalLimit: "RX only by default. TX only on bands/power you are licensed for (FCC Part 15/97).",
  },
  {
    id: "forensics",
    title: "Forensics / Anti-Forensics",
    kind: "local",
    summary: "Launcher/reference for your own forensic suite.",
    detail: [
      "Drives Volatility3, Autopsy/Sleuth Kit, binwalk, foremost on images you are authorized to examine.",
      "Anti-forensics coverage is defensive/educational (what to detect), not evidence destruction.",
    ],
    bins: ["vol", "autopsy", "binwalk", "foremost", "mmls"],
    credit: "Volatility Foundation / Brian Carrier / ReFirmLabs",
    link: "https://github.com/volatilityfoundation/volatility3",
    route: "/offsec/toolkit",
    routeLabel: "Data toolkit / Hash-ID (offline)",
    legalLimit: "Evidence you are authorized to examine. Anti-forensics content is detection-oriented — no evidence destruction tooling.",
  },
  {
    id: "reverse-engineering",
    title: "Reverse Engineering (OSED pairing)",
    kind: "local",
    summary: "LIVE: the RE Workbench at /offsec/reverse-engineering (REA MCP broker + radare2/Ghidra headless, evidence records, local-model assist).",
    detail: [
      "Open /offsec/reverse-engineering — static analysis of binaries/APKs/firmware you own or are authorized to analyze.",
      "Engines: REA (morluto/rea, MIT) via MCP, radare2 (sandboxed headless), Ghidra analyzeHeadless. Honest not-installed states.",
      "gdb+pwndbg/GEF, angr, apktool/jadx and Cutter remain local launchers; dynamic REA tools are staged-ladder gated.",
    ],
    bins: ["r2", "analyzeHeadless", "rea", "gdb", "apktool"],
    credit: "morluto (REA, MIT) / NSA (Ghidra) / pancake (radare2) / GNU",
    link: "https://github.com/morluto/rea",
    route: "/offsec/reverse-engineering",
    routeLabel: "RE Workbench (live)",
  },
  {
    id: "driver-hooks",
    title: "Driver Hooks (kernel / KMDF / BYOVD research)",
    kind: "wip",
    summary: "WORK IN PROGRESS — non-functional shell. No driver is built, signed, loaded, or bundled.",
    detail: [
      "Planned scope: lawful kernel-driver research on your own lab VM. WinDbg/KD kernel debugging, KMDF/WDM sample drivers, Linux kernel modules, and BYOVD (vulnerable-driver) detection.",
      "Nothing here loads code into a kernel. Use the Android Lab or your own disposable VM. Never test on a production host.",
      "Defensive references: Microsoft vulnerable driver blocklist, LOLDrivers catalogue.",
    ],
    credit: "Microsoft (WinDbg / driver blocklist) / LOLDrivers",
    link: "https://www.loldrivers.io/",
    legalLimit: "No vulnerable or malicious drivers are packaged. Loading unsigned drivers on systems you don't own is unauthorized access (18 U.S.C. § 1030).",
  },
  {
    id: "leaked-toolkits",
    title: "Leaked Toolkits & Auth-Bypass (Shadow Brokers · Kon-Boot)",
    kind: "wip",
    summary: "REFERENCE ONLY — nothing packaged, downloaded, or runnable.",
    detail: [
      "Shadow Brokers (2016–17) leak: EternalBlue/EternalRomance (MS17-010) and related tools. Covered here as history, patch status and detection only.",
      "Kon-Boot: a commercial login-bypass boot tool. Covered here for awareness and mitigations only (full-disk encryption, Secure Boot, BIOS/UEFI passwords).",
      "Defenders: patch MS17-010, disable SMBv1, enable BitLocker/LUKS with pre-boot auth. The hub ships none of these tools or payloads.",
    ],
    credit: "Microsoft Security Bulletin MS17-010",
    link: "https://learn.microsoft.com/en-us/security-updates/securitybulletins/2017/ms17-010",
    legalLimit: "HARD LIMIT — no packaged Shadow Brokers exploits or Kon-Boot images. Reference documentation only.",
    referenceOnly: true,
  },
  {
    id: "os-hook",
    title: "OS Hook Scaffolding",
    kind: "wip",
    summary: "Documented, SAFE placeholder — no real hooking is performed.",
    detail: [
      "A scaffold describing lawful instrumentation (eBPF/auditd for defense, Frida for authorized app testing).",
      "No kernel/userland hooks are installed by this page. Reference only.",
    ],
    credit: "Frida / eBPF / auditd",
    link: "https://frida.re/",
    route: "/offsec/hooks",
    routeLabel: "OS + browser hook points (real detection, installs nothing)",
  },
  {
    id: "browser-hook",
    title: "Browser Hook Scaffolding",
    kind: "wip",
    summary: "Documented, SAFE placeholder — no real hooking is performed.",
    detail: [
      "Describes authorized web-testing instrumentation (BeEF for authorized engagements, Playwright/CDP for your own browsers).",
      "No hook is injected by this page. Reference only.",
    ],
    credit: "BeEF Project / Playwright",
    link: "https://beefproject.com/",
    route: "/offsec/hooks",
    routeLabel: "OS + browser hook points (real detection, installs nothing)",
  },
  {
    id: "honeypot-dpi",
    title: "Honeypot + Deep Packet Inspection (defensive)",
    kind: "local",
    summary:
      "BUILT + TESTED (scripts/offsec-lab): bait listener in an isolated netns, real pcap capture, stdlib DPI, sealed evidence bundles. Staged-ladder gated; OFF by default.",
    detail: [
      "Run: python3 scripts/offsec-lab/lab.py --operator <you> selftest --out <dir> (isolated user+net namespace, only `lo`, no route out).",
      "Bait services: ssh / http / redis / docker-API lure / telnet / raw, with tarpit option and full JSONL session logs.",
      "DPI: Ethernet/IPv4/IPv6/TCP/UDP, TCP reassembly, HTTP/SSH/TLS-SNI/Redis/Docker/DNS identification, ATT&CK-mapped rules, defanged IOCs.",
      "Evidence: byte-exact originals, sha256 manifest, hash-chained custody log, HMAC seal (OFFSEC_EVIDENCE_KEY), tamper verifier.",
      "Ladder: OFFSEC_HONEYPOT=1 → active in-window scope from /offsec/engagements → per-action attestation; every check audited.",
      "DESIGNED, not built: veth bridge into a lab network, decoy-host fleet, RFC 3161 trusted timestamps. See docs/offsec/HONEYPOT_DPI.md.",
    ],
    bins: ["python3", "unshare"],
    credit: "Singular/ty Defense (CO-DESIGNED: S3v3n spec, assistant build); MITRE ATT&CK mapping",
    link: "https://attack.mitre.org/",
    route: "/offsec/deception",
    routeLabel: "Deception mesh (decoys, canaries, Heimdall IDS events)",
    legalLimit:
      "Passive defense only. Never pointed at third parties; no hack-back. Unauthorized access to someone else's computer — including 'counter-hacking' an attacker — is a crime (18 U.S.C. § 1030). Authorized, scoped engagements only. Not legal advice.",
  },
  {
    id: "cerberus-sentinel",
    title: "Cerberus Sentinel (active defense + DOJ/DHS referral)",
    kind: "local",
    summary:
      "BUILT + TESTED: real-time detect → mirror isolate → contain → seal & refer. Kernel nftables inside the lab netns (or userspace RST/steer), strict AXA1 (AXIOS/HEIMDALL), engagement ladder, hash-chained ledgers, FRE 901/902(14) referral packet. Hack-back permanently refused.",
    detail: [
      "Run: python3 scripts/offsec-lab/sentinel.py --operator <you> selftest --out <dir> [--hub-root .] (fresh unshare -rn; only lo).",
      "StreamDetector taps honeypot.SessionLog live; DPI rules + CERB-LEAK (scoped lab cred fingerprint only); alerts.jsonl + Heimdall feed.",
      "Containment: isolate_source (nft redirect / userspace steer), kill_session (SO_LINGER=0 RST), block_source (nft reject / RST-on-accept), rotate_credential (live 401 on revoked token). Every action has rollback(action_id).",
      "ContainmentGate: lab target + ladder + unexpired single-use AXA1 signed by AXIOS/HEIMDALL. No token → dry-run plan only. Hack-back / external targets refused and ledgered (18 U.S.C. § 1030).",
      "Referral: referral_packet.json + REFERRAL_BRIEF.md + SEAL; verify_referral_packet detects any single-byte tamper. Placeholders only — never EIN/TIN/SSN.",
      "Hub: /offsec/cerberus + /api/offsec/cerberus (auth required) reads/verifies runs, exports sealed referral, Heimdall feed. See docs/offsec/CERBERUS_SENTINEL.md.",
      "DESIGNED, not built: host-network deployment (rules EXPORTED as host-remediation.nft for a human to apply), RFC 3161 TSA, Ed25519 packet seal, decoy fleet.",
    ],
    bins: ["python3", "unshare", "nft"],
    credit: "Singular/ty Defense (CO-DESIGNED: S3v3n spec / t971u-t972u, assistant build); MITRE ATT&CK; FRE 901/902(14)",
    link: "https://attack.mitre.org/",
    route: "/offsec/cerberus",
    routeLabel: "Cerberus Sentinel panel (runs, timeline, Heimdall feed, referral export)",
    legalLimit:
      "Active defense on OUR systems only. No hack-back, no outbound counter-attack, no third-party targeting. Unauthorized access to someone else's computer — including 'counter-hacking' an attacker — is a crime under 18 U.S.C. § 1030 with no self-defense exception. The Aug 2026 presidential memo covers only vetted, DOJ/DHS-supervised programs. Authorized, scoped engagements only. Not legal advice.",
  },
]

/** Every binary a Lab card advertises — probed by GET /api/offsec/tools so cards never show a false "not detected". */
export function labBins(): string[] {
  return [...new Set(LAB_MODULES.flatMap((m) => m.bins || []))]
}
