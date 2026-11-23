# Honeypot + Deep Packet Inspection (defensive, engagement-gated)

**Maturity:** core BUILT + TESTED (25 Python tests + 1 hub vitest case); network and fleet pieces DESIGNED (§6).
**Provenance:** CO-DESIGNED. S3v3n set the requirements (t969u, 2026-11-23); the assistant built and tested it.
**Code:** `scripts/offsec-lab/` uses only the Python stdlib. There is no scapy, tshark or tcpdump on the build box, so the capture code reads raw AF_PACKET sockets directly.
**Hub card:** Lab → "Honeypot + Deep Packet Inspection (defensive)" (`lib/offsec/wip-modules.ts`). It links to `/offsec/deception`.

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

---

## 1. What it is, in one breath

The module has four steps:

1. **Lure.** A bait listener runs inside an **isolated network namespace** that contains only `lo` and has no route anywhere.
2. **Record.** It writes every byte a visitor sends to a session log and a real **pcap**.
3. **Inspect.** It reassembles the traffic and inspects it with **DPI rules mapped to MITRE ATT&CK**.
4. **Seal.** It packages originals and analysis into an **evidence bundle** with sha256 hashes, a hash-chained **chain of custody**, and a tamper verifier.

Every step goes through the same **engagement ladder** as the rest of the offsec suite.

It is **passive defense**. It never connects out, never answers back to a visitor beyond the bait banner, and never runs anything it receives.

## 2. Legal and scope. Read this first.

- **Authorized targets only.** A honeypot runs only on networks you own or are authorized in writing (SOW/ROE) to defend or test. The ladder's Stage 2 enforces this by requiring an active, in-window scope whose `authorizedTargets` include the bind address or the lab network label.
- **No hack-back.** Accessing someone else's computer without authorization is a federal crime in the US, **even when that person attacked you first**: 18 U.S.C. § 1030 (CFAA). Most other countries have equivalents, such as the UK Computer Misuse Act 1990 and the EU Directive 2013/40/EU. This module therefore does not:
  - reverse-shell, scan, or fingerprint an attacker's host;
  - "mirror" an attacker's traffic back to them;
  - redirect attackers into third-party infrastructure.
  The right move with evidence is to **report it**: your ISP or host abuse desk, the attacker's network abuse contact, CISA (report.cisa.gov), or FBI IC3 (ic3.gov). The evidence bundle (§5) is built to make that report credible.
- **Capturing traffic.** Capture only traffic on networks you are authorized to monitor. In the US, the provider and consent exceptions in the Wiretap Act (18 U.S.C. § 2511(2)(a)(i), (2)(c)) are what make honeypot logging lawful. Visitors who connect to your own bait are communicating with you, but a production deployment needs a login/warning banner policy and counsel's sign-off. **This is not legal advice.**
- **Credentials typed into the bait.** The bait records them as evidence. The telnet bait logs only a sha256 of the password in its structured event, but the raw bytes are still in the session log and pcap. Handle bundles as sensitive.

## 3. The ladder (same three stages as `lib/offsec/scope-ladder.ts`)

| Stage | Gate | How |
|---|---|---|
| 1 | Capability OFF by default | env `OFFSEC_HONEYPOT=1` on an authorized lab host |
| 2 | Active, in-window engagement scope authorizes the target | `data/offsec/scopes.json` (the same file `/offsec/engagements` writes) |
| 3 | Per-action attestation | `--attest "authorized under scope <id>"` |

`ladder.py` is a Python mirror of the TS ladder, with the same target-matching semantics. Every check, allowed or refused, is appended to `local-data/scope-audit/audit.jsonl` with the same hash chain the TS ladder uses: `sha256(prevHash + JSON.stringify(entry))`. A test runs Node's `JSON.stringify` on a Python-written entry and gets the same hash, so the hub's audit view and verification cover these actions too. Refusals are audited as well, so the trail also shows what someone *tried* to do.

The `selftest` mode creates a throwaway LAB scope (targets `127.0.0.1` and `lab-netns`, 30-minute window) in a temp root and attests to it. It still goes through the ladder; it does not skip it.

## 4. Architecture: what's BUILT

```
 unshare -rn (new user + network namespace: only `lo`, no route out)
 ┌───────────────────────────────────────────────────────────────────────┐
 │  lab_visitor.py  ──TCP──▶  honeypot.py (asyncio bait services)         │
 │  (scripted 2375-hunter                ssh 2222 · http 8081 · redis 6379│
 │   playbook; refuses to run            docker-lure 2375 · telnet 2323   │
 │   outside the netns or at a           raw 3333 · tls 8443 · tarpit opt │
 │   non-loopback target)                      │ session JSONL            │
 │           ▲                                 ▼                          │
 │           └──── pcapio.Sniffer (AF_PACKET on lo) ──▶ lab-capture.pcap  │
 └───────────────────────────────────────────────────────────────────────┘
                     │ (artifacts leave the netns as files)
                     ▼
     dpi.py: parse → reassemble → identify → rules → IOCs → JSON + Markdown
                     │
                     ▼
     evidence.py: original/ + analysis/ + manifest.json + custody.jsonl + SEAL
```

| Component | File | Maturity | What was verified |
|---|---|---|---|
| Ladder gate + audit chain | `ladder.py` | BUILT + TESTED | all 3 stages refuse correctly; tamper detection; byte-compatible with the TS hash |
| Bait listener | `honeypot.py` | BUILT + TESTED | ssh/http/redis/docker/telnet/raw replies; session events; tarpit timing; refused binds |
| Bind guard | `honeypot.bind_allowed` | BUILT + TESTED | on the host: loopback only; refuses 3140/8790/8791 everywhere; refuses 2375/2376/11434 on the host stack |
| Netns detection | `honeypot.in_isolated_netns` | BUILT + TESTED | uses netlink `if_nameindex()` (`/sys/class/net` shows the *host's* interfaces inside an unprivileged netns, a real pitfall found during the build) |
| Packet capture | `pcapio.Sniffer` | BUILT + TESTED | real AF_PACKET capture in the netns; drops PACKET_OUTGOING duplicates on `lo` |
| pcap I/O | `pcapio.PcapWriter/read_pcap` | BUILT + TESTED | classic libpcap, opens in Wireshark; truncated-tail tolerant; rejects non-pcap files |
| DPI parser | `dpi.parse_frame/build_flows` | BUILT + TESTED | Ethernet/802.1Q/IPv4/IPv6/TCP/UDP; seq-ordered reassembly; retransmissions deduplicated |
| Protocol ID | `dpi.identify` | BUILT + TESTED | HTTP, Docker API, SSH banners, TLS ClientHello **SNI**, Redis RESP, DNS qname, telnet |
| Rules | `dpi.run_rules` | BUILT + TESTED | DPI-001…008 (below), on a real capture |
| Evidence bundle | `evidence.py` | BUILT + TESTED | verify OK; detects edited originals, edited manifest, planted files, an edited custody log, and a wrong HMAC key |
| Orchestrator | `lab.py` | BUILT + TESTED | `selftest` end-to-end in a fresh netns; `analyze` refused without the ladder (exit 3, refusal audited) |
| No-outbound invariant | `test_honeypot_dpi.NoOutboundInvariant` | BUILT + TESTED | AST scan: no `connect`/`create_connection`/`sendto`/DNS/HTTP-client calls in the defensive modules |

### Detection rules

| Rule | Detects | Severity | ATT&CK |
|---|---|---|---|
| DPI-001 | One source sends SYNs to ≥5 distinct ports | medium | T1046 Network Service Discovery |
| DPI-002 | Scanner/automation fingerprint (nmap, masscan, zgrab, nuclei, sqlmap, Go-http-client, curl…) | low | T1595 Active Scanning |
| DPI-003 | Docker API container create / exec / start / image pull | high | T1610 Deploy Container, T1609 |
| DPI-003a | Docker API probe (`/version`, `/_ping`, `/info`) | medium | T1046 |
| DPI-004 | Download-and-execute (`wget … \| sh`, `chmod +x /tmp/…`) | high | T1105 Ingress Tool Transfer |
| DPI-005 | Credential attempt (Redis AUTH, HTTP Basic, telnet login) | medium | T1110 Brute Force |
| DPI-006 | Exploit/injection string (traversal, `/etc/passwd`, `${jndi:`, `union select`, `nc -e`) | high | T1190 |
| DPI-007 | Crypto-miner indicator (`stratum+tcp://`, XMRig) | high | T1496 Resource Hijacking |
| DPI-008 | TLS SNI observed | info | n/a |

These are **signatures, not proof of intent.** Each finding cites its flow and frame indexes, so an analyst can open the exact packets.

The rules model what real 2375 campaigns do:

- **Graboid** (Unit 42, 2019) and **Kinsing** (Aqua, 2020) both deployed miners through exposed Docker APIs.
- **Commando Cat** (Trend Micro / Cado, 2024) used container create with a `/:/host` bind mount, and the lab playbook does the same.
- Unit 42's Docker honeypot study (2021) found that >75% of 850 attacks were cryptojacking.

### Measured selftest (this box, 2026-11-23 12:33 ET)

- **Capture:** 147 frames in about 4.1 s, from 15 honeypot sessions across 21+ flows.
- **Findings:** 4 high, 4 medium, 3 low, 1 info. All nine rule ids fired.
- **IOCs, defanged:**
  - `hxxp://payload[.]example[.]invalid/x[.]sh`
  - `stratum+tcp://pool[.]example[.]invalid:3333`
  - SNI `c2.example.invalid`
- **Integrity:** the bundle verified OK and the ladder audit chain verified OK.
- **Test inputs:** all payload hosts use the reserved `.invalid` TLD (RFC 2606/6761), so none of them resolve.

## 5. Evidence handling: making a report hold up

`evidence.py` builds one directory per bundle:

```
EVB-<UTC timestamp>-<id>/
  original/       byte-exact copies (pcap, session log); the copy hash must equal the source hash
  analysis/       derived DPI JSON + Markdown, made from the copies
  manifest.json   bundle id, scope id, operator, case ref, host, tool version, sha256 + size of every file
  custody.jsonl   hash-chained events: acquired → analyzed → sealed → verified
  SEAL            sha256(canonical manifest) [+ HMAC-SHA256 if OFFSEC_EVIDENCE_KEY is set]
```

`python3 scripts/offsec-lab/lab.py verify <bundle>` recomputes every hash and reports the first broken custody link, any edited, missing or added file, and any manifest edit.

**What this gives you:**

- **Integrity:** any byte change is detectable.
- **Provenance:** who, when, under which scope, with which tool version.
- **Custody trail:** an ordered, tamper-evident record of handling.

These are what get a report acted on instead of discarded.

**What it does NOT give you:**

- **Admissibility by itself.** That still needs a human custodian who can testify to collection, plus counsel. In the US, FRE 901 covers authentication, and FRE 902(14) self-authenticates data copied from an electronic device when a qualified person certifies the hash match. The bundle is built to support that certification; it does not replace it.
- **Third-party non-repudiation.** HMAC only proves integrity to people who hold the key.
- **Trusted time.** Timestamps come from the host clock (UTC); RFC 3161 stamping is DESIGNED.

Practice: keep the original bundle read-only (`chmod -R a-w`), hand out copies, and run `verify` again whenever custody changes hands.

## 6. DESIGNED (not built), labelled honestly

| Piece | Design | Why it's not built here |
|---|---|---|
| Lab network attach | A veth pair from the honeypot netns into an isolated lab bridge (`ip link add hp0 type veth peer name hp1`, a bridge with no uplink, nftables `drop` on forward to anything but the lab CIDR) | Needs root plus a dedicated lab network; this sandbox has neither, and bridging into its real NAT would be wrong. |
| Decoy host fleet | One netns per decoy identity (hostname, MAC OUI, TTL/window fingerprint), each a ServiceSpec set | Fingerprint shaping needs `tc`/nftables (root). |
| Medium-interaction SSH | Real key exchange that accepts no login, records client kex + auth attempts (paramiko server mode) | paramiko isn't installed; the current bait records banner + KEX bytes only. |
| Trusted timestamps | RFC 3161 TSA stamp of the SEAL digest | Needs a TSA endpoint plus a policy decision on which one. |
| Detached signatures | Ed25519 over SEAL (via the `cryptography` package, already in CI deps) | HMAC ships first; signature-key custody is an operator decision. |
| Hub API/panel | `POST /api/offsec/honeypot/{selftest,analyze}` calling `lab.py` behind `enforceLadder()`, with bundles listed in the deception panel | The current wiring is the Lab card plus a shared scope/audit file; a spawn route is the next step. |
| Heimdall IDS feed | Turn high findings into `DeceptionEvent`s (`lib/offsec/deception/types.ts`) | Same as the hub API row. |
| Suricata/Zeek interop | Export flows as EVE JSON; ingest Suricata alerts into the bundle | Neither tool is on the box. |

## 7. Threat model (honest)

**It's good at:**

- catching automated internet-wide scanners and 2375/Redis/telnet worm traffic;
- showing exactly what an intruder *tried*;
- producing evidence that holds up.

**It doesn't:**

- **Catch a careful human.** Banners are ordinary but static, and a determined human will notice an empty service.
- **Inspect encrypted payloads.** TLS content stays opaque; only the ClientHello/SNI is visible.
- **Protect a compromised host.** If the host running the honeypot is already compromised, the logs are only as trustworthy as that host, which is why bundles are copied off and re-verified.
- **Attribute anyone.** A source IP is a lead, not an identity: VPNs, Tor and compromised relays are the norm. Attribution belongs to the abuse desk or law enforcement who receive your report.

**Safety properties that are enforced, not just promised:**

- an isolated netns with only `lo`;
- loopback-only binds on the host stack;
- reserved ports refused;
- the lab visitor refuses non-netns runs and non-loopback targets;
- an AST no-outbound invariant on the defensive modules;
- every action audited, including refusals.

## 8. Run it

```bash
cd scripts/offsec-lab
python3 lab.py --operator <you> selftest --out ../../local-data/honeypot/bundles   # full lab, isolated netns
python3 lab.py verify ../../local-data/honeypot/bundles/EVB-...                     # integrity check
# Real engagement (after creating + activating a scope in /offsec/engagements):
OFFSEC_HONEYPOT=1 python3 lab.py --root ../.. --scope <id> --attest "authorized under scope <id>" \
   analyze capture.pcap --target <scope target> --out out/ --bundle --case-ref <ticket>
python3 -m unittest -v test_honeypot_dpi
```

Requires Python ≥ 3.10 and `unshare` (util-linux) with unprivileged user namespaces enabled. On Ubuntu 24.04 that means `sysctl kernel.apparmor_restrict_unprivileged_userns=0`; CI sets it, and on other hosts the netns test skips.

## References

- MITRE ATT&CK: T1046, T1105, T1110, T1190, T1496, T1595, T1609, T1610. https://attack.mitre.org/
- Unit 42, "Graboid: First-Ever Cryptojacking Worm Found in Images on Docker Hub" (2019). https://unit42.paloaltonetworks.com/graboid-first-ever-cryptojacking-worm-found-in-images-on-docker-hub/
- Unit 42, "Docker Honeypot Reveals Cryptojacking as Most Common Cloud Threat" (2021). https://unit42.paloaltonetworks.com/docker-honeypot/
- Trend Micro, "Commando Cat: A Novel Cryptojacking Attack Abusing Docker Remote API Servers" (2024). https://www.trendmicro.com/en/research/24/f/commando-cat-a-novel-cryptojacking-attack-.html
- 18 U.S.C. § 1030 (CFAA); 18 U.S.C. § 2511 (Wiretap Act); Federal Rules of Evidence 901, 902(13)–(14).
- RFC 2606 / RFC 6761 (reserved `.invalid` / `.example`); RFC 3161 (time-stamp protocol).
