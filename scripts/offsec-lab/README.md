# offsec-lab: honeypot + DPI + Cerberus Sentinel (defensive, engagement-gated)

Stdlib-first Python toolkit for Singular/ty Defense:

- isolated-netns bait listener (`honeypot.py`)
- real AF_PACKET pcap capture (`pcapio.py`)
- deep packet inspection (`dpi.py`)
- sealed evidence bundles with chain of custody (`evidence.py`)
- **Cerberus Sentinel** — real-time detect → mirror isolate → contain → seal & refer (`sentinel.py`, `referral.py`)

Everything passes the staged engagement ladder (`OFFSEC_HONEYPOT=1` → active scope → attestation). Cerberus mutations additionally require a strict AXA1 token signed by AXIOS or HEIMDALL. Nothing here connects out or answers back to a visitor. Hack-back is refused (18 U.S.C. § 1030).

Docs:
- **`docs/offsec/HONEYPOT_DPI.md`** — honeypot/DPI architecture, legal scope, evidence
- **`docs/offsec/CERBERUS_SENTINEL.md`** — Cerberus capability & compliance brief (SBIR / DARPA / DoD Mentor-Protégé)

```bash
python3 lab.py --operator <you> selftest --out /tmp/bundles          # honeypot+DPI pipeline
python3 sentinel.py --operator <you> selftest --out /tmp/cerberus \
    --hub-root /path/to/command-hub                                  # full Cerberus loop (+ hub copy)
python3 sentinel.py verify-ledger /tmp/cerberus/CSR-*/containment-ledger.jsonl
python3 referral.py verify /tmp/cerberus/CSR-*/referral
python3 -m unittest -v test_honeypot_dpi test_cerberus_sentinel      # 45+ tests
```

Maturity: BUILT + TESTED (core + Cerberus in lab netns) / DESIGNED (host-network deployment, veth bridge, decoy fleet, RFC 3161, Ed25519 packet seal).
Provenance: CO-DESIGNED. S3v3n specified it; the assistant built it.
