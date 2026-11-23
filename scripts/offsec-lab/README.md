# offsec-lab: honeypot + DPI (defensive, engagement-gated)

This is a stdlib-only Python toolkit:

- an isolated-netns bait listener;
- real pcap capture;
- deep packet inspection;
- sealed evidence bundles with chain of custody.

Everything passes the staged engagement ladder (`OFFSEC_HONEYPOT=1` → active scope → attestation). Nothing here connects out or answers back to a visitor.

Full documentation (architecture, legal scope, BUILT vs DESIGNED, evidence handling, threat model) is in **`docs/offsec/HONEYPOT_DPI.md`**.

```bash
python3 lab.py --operator <you> selftest --out /tmp/bundles   # full pipeline in a fresh isolated netns
python3 lab.py verify /tmp/bundles/EVB-...                     # re-verify a bundle
python3 -m unittest -v test_honeypot_dpi                       # 25 tests
```

Maturity: BUILT + TESTED (core) / DESIGNED (lab-network veth attach, decoy fleet, RFC 3161, hub spawn route).
Provenance: CO-DESIGNED. S3v3n specified it; the assistant built it.
