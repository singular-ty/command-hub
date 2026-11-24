# Cerberus Sentinel — Active Defense & Attribution Capability Brief

**Singular/ty Defense Solutions, LLC** · Christian Wilford (s3v3n), Founder
**Capability:** `offsec.cerberus` · **Tool version:** `cerberus-sentinel 0.2.0`
**Audience:** SBIR / DARPA / DoD Mentor-Protégé / IR partners evaluating defensive readiness
**Provenance:** USER-ORIGINATED (t971u / t972u, 2026-11-23) · CO-DESIGNED · IMPLEMENTED · TESTED
**Maturity:** **BUILT + TESTED** (isolated lab netns) · **DESIGNED** (host-network deployment) · **not VALIDATED** (no independent third-party yet)

> This is a technical capability & compliance brief, not a marketing sheet and not legal advice.
> Cerberus **never** reaches out to an attacker. Hack-back is refused in code, tests, CI, and docs.

---

## 1. What it is

Cerberus Sentinel is the active-defense layer over Command Hub's engagement-gated honeypot/DPI lab. On an authorized host (or inside a disposable `unshare -rn` lab namespace) it:

1. **Detects** in real time (taps the bait session log; runs the same DPI signatures that analyze the pcap, plus a CERB-LEAK rule for replayed scoped lab credentials).
2. **Mirror-isolates** the offending source into a tarpitted pen (same personality, every reply dripped).
3. **Contains** on our own kit: live TCP RST of the offending session, kernel/`nft` or userspace block of new connections, scoped credential rotation with live 401 verification.
4. **Seals & refers**: hash-chained containment ledger + alerts + Heimdall feed; sealed evidence bundle; a DOJ / DHS (CISA) / FBI-IC3 / counsel referral packet with FRE 901 / 902(14) checklist — placeholders only for entity metadata, never EIN/TIN/SSN.

The attribution + evidence package is exactly what a vetted company would hand DOJ/DHS under the Aug 2026 federal active-cyber program. Cerberus itself does not execute any sanctioned offensive op; that remains a federal decision.

## 2. Architecture flow

```
                    ┌──────────────────────────────────────────────────────────┐
 bait services      │  Honeypot (asyncio)                                       │
 (ssh/http/redis/   │   SessionLog ──listener──▶ StreamDetector                 │
  docker/telnet/raw │                              │ alerts.jsonl               │
  + mirror pens)    │                              │ heimdall-feed.jsonl        │
                    │                              ▼                            │
                    │                     ContainmentGate                       │
                    │            lab target?  ladder?  AXA1 (AXIOS/HEIMDALL)?   │
                    │                 │ no                │ yes                 │
                    │                 ▼                   ▼                     │
                    │           dry-run plan /      Enforcer                    │
                    │           refusal (ledgered)   · isolate_source (nft NAT  │
                    │                                  redirect | userspace     │
                    │                                  steer)                   │
                    │                                · kill_session (TCP RST)   │
                    │                                · block_source (nft reject │
                    │                                  | RST-on-accept)         │
                    │                                · rotate_credential        │
                    │                                  (vault; live 401)        │
                    │                                · rollback(action_id)      │
                    │                              │                            │
                    │                              ▼                            │
                    │              containment-ledger.jsonl (hash-chained)       │
                    │                              │                            │
                    │                              ▼                            │
                    │   evidence.bundle  +  referral_packet.json / BRIEF / SEAL │
                    └──────────────────────────────────────────────────────────┘
```

Host-network rules are **never applied by this tool**. What ran in the lab is exported as reviewable `host-remediation.nft` / `host-remediation.iptables` for a human to apply on a host they own.

## 3. BUILT + TESTED vs DESIGNED

| Piece | Status | Provenance | Notes |
|---|---|---|---|
| StreamDetector (live SessionLog tap, DPI rules, CERB-LEAK fingerprint-only) | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | 4 live alerts in selftest; raw token never lands in ledgers |
| Instant mirror isolation (nft redirect \| userspace steer) | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | Kernel mode verified in `unshare -Urn`; detect→contain ≈ 1–2 ms |
| Session kill (SO_LINGER=0 + abort → TCP RST) | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | Visitor observes `reset` in ~10–20 ms; bytes-before-kill logged |
| Source block + reversible rollback (exact nft handle delete \| userspace) | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | Blocked = refused/reset; after rollback = connected; `verified_absent` |
| Scoped credential rotation + rollback (live 401 / 200) | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | ProtectedLabService inside the netns; fingerprint-only logging |
| ContainmentGate (ladder + strict AXA1 AXIOS/HEIMDALL; dry-run without token) | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | Forged / expired / wrong-binding / typed-phrase / replay / non-priest signer refused |
| Hack-back / external-target refusal (CFAA § 1030) | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | Structural AST no-outbound invariant + gate refusal ledgered |
| Referral packet + FRE 901/902(14) checklist + single-byte tamper detection | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | Placeholders only; PII-shaped values refused at write time |
| Host-remediation export (`nft -c` syntax check, never applied) | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | Rolled-back rules are annotated and not re-exported |
| Command Hub API `/api/offsec/cerberus` + UI `/offsec/cerberus` + Heimdall feed | **BUILT + TESTED** | CO-DESIGNED / IMPLEMENTED / TESTED | Auth required (`requireHubAuth`); empty state when no runs; 9 vitest |
| Host-network (non-netns) deployment of nft/iptables rules | **DESIGNED** | — | Exported for a human; never auto-applied to a host stack |
| veth bridge attach into a lab network / decoy fleet | **DESIGNED** | — | Same as honeypot/DPI DESIGNED items |
| RFC 3161 trusted timestamping | **DESIGNED** | — | Host clock only today |
| Ed25519 (or TSA) third-party seal of the referral packet | **DESIGNED** | — | HMAC proves integrity to key holders |
| Independent third-party VALIDATION | **not yet** | — | VALIDATED = independent third party only; none yet |

## 4. CFAA § 1030 — no-hack-back guarantee

- The Computer Fraud and Abuse Act (18 U.S.C. § 1030) criminalizes unauthorized access and damage to any internet-connected computer. There is **no self-defense exception**.
- The Aug 12, 2026 presidential memorandum ("Expanding Capabilities to Combat Transnational Cyber-Enabled Crime") lets **vetted, contracted** companies run offensive cyber ops **only against foreign transnational criminal organizations**, and **only under direct DOJ/DHS approval and supervision**. An LLC + EIN does not carve out an exception; a memo does not amend a statute. The Active Cyber Defense Certainty Act (H.R. 3270, 116th) died in committee in 2019 and was never passed.
- Cerberus enforces this three ways:
  1. **Structural:** `NoOutboundInvariant` AST check bans `connect` / `create_connection` / `getaddrinfo` / HTTP clients in `sentinel.py` and `referral.py` (and the rest of offsec-lab). CI fails if they appear.
  2. **Gate:** `ContainmentGate` refuses every hack-back / counter-attack / external-target op and writes the refusal into the hash-chained containment ledger.
  3. **Hub:** `/api/offsec/cerberus` returns HTTP 403 `hack_back_refused` for those actions and records an IDS threat event.
- What Cerberus *does* produce — sealed attribution + evidence — is the package a vetted company would submit to DOJ/DHS to propose a sanctioned operation. Cerberus itself never runs one.

## 5. Evidence model (FRE 901 / 902(14))

| Rule | How Cerberus supports it | Status |
|---|---|---|
| FRE 901(a) authenticity | sha256 of byte-exact originals; hash-chained custody + containment ledgers | supported-by-tooling |
| FRE 901(b)(9) process accuracy | open pipeline, unit tests, reproducible selftest; tool version recorded | supported-by-tooling |
| FRE 902(14) hashed digital identification | sha256 of every attachment; `verify_referral_packet` re-checks | supported-by-tooling |
| FRE 902(13) certified electronic process | template fields for a custodian's written certification | requires-human |
| FRE 902(11)/803(6) business-record foundation | timestamps at capture; regular-practice declaration is the custodian's | requires-human |
| Notice / inspection (902(11)–(14)) | counsel | requires-human |
| Trusted time (RFC 3161) | host clock only | gap (DESIGNED) |

Admissibility always needs a human custodian who can testify, and counsel's review. The tool does not make that claim for itself.

## 6. Attestation (AXA1 dual-key)

Privileged containment mutations require a priest-signed AXA1 token (Ed25519) issued by **AXIOS** or **HEIMDALL**, bound to `(op, target, scope_id, expiry, nonce)`, single-use. Typed phrases like `"authorized under scope …"` are **refused** (BeliefFrameShield). Without a valid token the sentinel detects and records, and logs a dry-run containment plan — nothing mutates. Verifier keyring for CERBERUS is initiate-tier (verify only); the signing seed never leaves the priest agent.

## 7. DOJ / DHS / NCC / IR referral workflow

1. Cerberus produces `referral/referral_packet.json` + `REFERRAL_BRIEF.md` + `SEAL` (+ attachments).
2. Operator fills entity placeholders out of band (organization, POC, counsel). Tax / registration IDs are **never** written into the packet (write-time refusal of EIN/TIN/SSN-shaped values).
3. `python3 referral.py verify <dir>` (or the hub "Export verified referral" button) must return `ok: true`.
4. An authorized human submits through the recipient's own channel (FBI IC3, CISA incident reporting, field office, counsel). **This tool sends nothing.**
5. Any single-byte change to the packet, a pcap, or a ledger fails verification.

## 8. Honest readiness gaps before VALIDATION

- No independent third-party has exercised the pipeline end-to-end on production traffic (VALIDATED requires that).
- Host-network deployment of the exported nft/iptables rules is DESIGNED, not auto-applied.
- No RFC 3161 trusted timestamp; no third-party (Ed25519 / TSA) seal of the referral packet.
- Lab selftest attackers are loopback aliases (`127.0.0.x`); a Mentor-Protégé exercise on a real (authorized) engagement range is the next step toward VALIDATION.
- Entity metadata and registration identifiers are deliberately out of band; the brief does not claim to be a completed filing.

## 9. How to run

```bash
# Full real loop inside a fresh isolated user+net namespace (only lo, no route out):
python3 scripts/offsec-lab/sentinel.py --operator <you> selftest --out /tmp/cerberus --hub-root .

# Verify a run:
python3 scripts/offsec-lab/sentinel.py verify-ledger /tmp/cerberus/CSR-*/containment-ledger.jsonl
python3 scripts/offsec-lab/referral.py verify /tmp/cerberus/CSR-*/referral

# Tests (CI runs these under CERBERUS_REQUIRE_FULL=1):
python3 -m unittest -v test_honeypot_dpi test_cerberus_sentinel   # scripts/offsec-lab
npx vitest run tests/cerberus-sentinel.test.ts
```

Hub surface (auth required): `/offsec/cerberus` · `/api/offsec/cerberus`.

## 10. Standing boundaries (never crossed)

- Private `singularity-defense/command-hub` only — never public `s3v3nlabs/command-hub`.
- Never touch `hub-live-main` or ports `3140` / `8790` / `8791`. Never bind host `2375` / `2376` / `11434`.
- Never commit EIN, TIN, SSN, PII, or real secrets (gitleaks must pass).
- Never open an outbound connection to a visitor / attacker / third party.
- `lattice_sync: false` / `HOLD_VYRNA_UNSYNC` respected in scopes and packets.
