# AXIOS Outlier Transforms

Module 5 of the intel suite: the pivots that surface what ordinary DNS/WHOIS misses. They live in the Intel Graph transform registry, so they work from the inspector, the connector-mesh fan-out, and Maltego TRX.
Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

| Transform | Backend | Cost / state |
|---|---|---|
| `sd.DomainToCertificates` | crt.sh full certificate records. If crt.sh errors or times out, it falls back to **Cert Spotter** automatically (the message says so) | free |
| `sd.DomainToCertificatesCertSpotter` | SSLMate Cert Spotter issuances (first page) | free; `CERTSPOTTER_API_KEY` raises the quota |
| `sd.PassiveDNSMnemonic` | mnemonic PassiveDNS for a domain or IP, with first/last seen on the edge | free (rate-limited) |
| `sd.PassiveDNSSecurityTrails` | SecurityTrails A-record history | needs `SECURITYTRAILS_API_KEY` (free `/v1/ping` probe) |
| `sd.PassiveDNSVirusTotal` | VirusTotal v3 resolutions for a domain or IP | needs `VIRUSTOTAL_API_KEY` |
| `sd.PassiveDNSCIRCL` | CIRCL Passive DNS (COF / NDJSON) | needs `CIRCL_PDNS_USER` + `CIRCL_PDNS_PASSWORD` |
| `sd.DomainToFaviconHash` | Fetches the favicon (`<link rel=icon>` or `/favicon.ico`) with a **direct request to the target**. The hub computes the Shodan/FOFA MurmurHash3 plus MD5 and SHA-256 locally | free. Refuses hosts or redirects that resolve to private, loopback or fake-proxy space |
| `sd.FaviconToShodanHosts` | Shodan `http.favicon.hash:<mmh3>`, which finds other hosts serving the same icon (origin servers behind CDNs, phishing kits, admin panels) | needs `SHODAN_API_KEY` with query credits |
| `sd.FaviconToFOFAHosts` | FOFA `icon_hash="<mmh3>"` | needs `FOFA_API_KEY` |
| `sd.ToRDAP` | rdap.org bootstrap. Domains: registration, expiry, last-changed, status, registrar, nameservers. IPs: network name and CIDR | free |

**MurmurHash3** is verified bit-for-bit against Python `mmh3.hash(codecs.encode(data, "base64"))`, including the 76-character base64 line wrapping that Shodan's hash depends on. On 2026-11-21, github.com gave 1848946384 on both the hub and Python.

## Breach → identity (Identities tab, `POST /api/intel-graph {action:"identities"}`)
This uses breach data **already in the graph** (DeHashed / Leak-Lookup co-occurrence) and makes no network calls.
- **What it groups:** emails, usernames, names and phones that co-occur with a queried selector inside breach records become identity candidates.
- **No mixing of people:** co-occurrence edges now record which queried selector produced them (`anchors`), so a breach shared by two queries never links unrelated people. Older unattributed edges are used only when the breach has a single anchor; otherwise they are counted as skipped.
- **Labels:** **corroborated** means the pair appears together in at least 2 distinct breaches; **single-breach** means one breach only. `minBreaches: 2` keeps only corroborated links.
- **Writing to the graph:** `commit: true` writes `note` nodes labelled "Identity candidate: …", linked to each member. They are leads, **not identifications**.
- **Secrets:** breach secrets were never imported (Module 3), so none are involved here.

## Timeline (Timeline tab, `POST /api/intel-graph {action:"timeline", kinds?, focus?, from?, to?}`)
A single sorted list of every dated fact in the graph:

| Kind | Dates read |
|---|---|
| certificate | `not_before` / `not_after` |
| dns | passive-DNS `first_seen` / `last_seen` (edge props) |
| breach | `breach_date`, catalog `added` |
| account | `created` / `joined` (person-recon profiles) |
| capture | EXIF `captured`, public photo `taken` |
| registration | RDAP registered / last changed / expires |
| document | IntelX `date` |
| signal | WiGLE `last_seen` |

Unparseable values are skipped rather than guessed; for example, bare short numbers are not read as dates. `focus` limits the timeline to one node and its neighbours.
