# Connector Mesh: Shodan, Exploit-DB and leak databases

Marketplace module `connector-mesh` · UI: `/intelligence/graph` (fan-out bar, **Connectors** tab, inspector "Fan out") · API: `/api/intel-graph` `{action:"fanout"}`, `/api/intel-graph/connectors`.

**Credit:** Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Each connector is a transform in the same registry as the native intel graph and the Maltego TRX server, so any connector works in three places:
- the graph inspector
- a fan-out query
- Maltego (Desktop needs its own license)

## How one query fans out
`fanout` takes `{ selector }` (a new query, seeded as an OSINT node) or `{ id }` (an existing node). It runs **every transform that applies to the node type** in parallel, merges each result under the node, and runs the cross-link pass.

- **Hop 1:**
  - Runs free, local, and configured keyed transforms.
  - Keyed transforms without a key appear as `needs_key` rows and never call out.
  - Untick "use keyed connectors" (`includeKeyed:false`) to avoid spending credits.
- **Hop 2** (default `depth:2`):
  - Runs only free on-box transforms (Exploit-DB offline, Tumbleweed, DB-search) on the nodes hop 1 created, capped at 40.
  - Example: IP → InternetDB/Shodan CVEs → public exploits, with no extra credits spent.
- **Related links:** a result can carry chained links (subdomain → A record, exploit → CVE, breach → breached site). The graph meshes across providers: a CVE from Shodan and the same CVE from an Exploit-DB row become one node.

## Connectors
| Connector | Cost | Key | Transforms | Real backend |
| --- | --- | --- | --- | --- |
| Shodan InternetDB | free | – | `sd.IPToShodanInternetDB` | `internetdb.shodan.io` (ports, hostnames, CPEs, *unverified* CVEs) |
| Shodan API | keyed | `SHODAN_API_KEY` | `sd.IPToShodanHost`, `sd.DomainToShodanDNS` | `/shodan/host/{ip}`, `/dns/domain/{d}`. "Test key" calls `/api-info` (no credits) |
| Exploit-DB / searchsploit | free | – (`EXPLOITDB_PATH` optional) | `sd.CVEToExploits`, `sd.TechnologyToExploits` | Offline `files_exploits.csv` (searchsploit's index); falls back to the `exploit-db.com/search` JSON |
| HIBP breach catalog | free | – | `sd.DomainToBreachCatalogHIBP` | `/api/v3/breaches?domain=`: breaches **of a site**, not of a mailbox |
| XposedOrNot | free | – | `sd.EmailToBreachesXposedOrNot` | `api.xposedornot.com/v1/check-email` |
| Have I Been Pwned (account) | keyed (paid) | `HIBP_API_KEY` | `sd.EmailToBreachesHIBP` | `/breachedaccount/{email}`. "Test key" calls `/subscription/status` |
| DeHashed | keyed (paid credits) | `DEHASHED_API_KEY` | `sd.DeHashedSearch` | `POST api.dehashed.com/v2/search` (`Dehashed-Api-Key`). No free probe |
| Leak-Lookup | keyed | `LEAKLOOKUP_API_KEY` | `sd.LeakLookupSearch` | `POST leak-lookup.com/api/search`. A public key returns names only; a private key returns records |
| Intelligence X | keyed | `INTELX_API_KEY` (+`INTELX_API_URL`) | `sd.IntelXSearch` | `/intelligent/search` → poll `/result` → `/terminate`. Free accounts use `https://free.intelx.io` (default); paid accounts use `https://2.intelx.io`. "Test key" calls `/authenticate/info` |

Upstream errors are mapped to honest states:
- 401/403 → `key_rejected`
- 402 → `no_credits`
- 429 → `rate_limited`
- unreachable → `upstream_unreachable`

Private, loopback and reserved IPs are never sent to a third party (`non_public_ip`).

## Breach data handling
- **Secrets are never imported.** Any field matching password/hash/salt/secret/token/key/PIN/CVV/SSN/DOB is dropped. The breach node only records `has_secrets: yes (password, hashed_password) — values not imported`.
- **Co-occurring selectors are imported as linked leads:** email, username, name, phone, IP.
- **Leads, not facts:** breach hits are often years old and duplicated across dumps. Use the Kanban lanes (lead → confirmed).
- **Authorization:** use leak databases only on selectors you are authorized to investigate, and within each provider's terms (DeHashed, IntelX and HIBP all restrict use).

## Offline Exploit-DB
```
scripts/install-exploitdb.sh                 # → local-data/exploitdb (gitignored), or pass a path
EXPLOITDB_PATH=/path/to/exploitdb            # optional; otherwise auto-detected
```
**Auto-detection order:**
1. `EXPLOITDB_PATH`
2. a `searchsploit` on `PATH` (resolved through its symlink)
3. `/usr/share/exploitdb` (Kali)
4. `/opt/exploitdb`
5. `local-data/exploitdb`

**Licensing:** the archive is GPL-2.0, so it is downloaded at install time and **never vendored** into this Apache-2.0 repository. The hub reads the CSV natively (the same index searchsploit uses) and never shells out.

**Web fallback:** if no archive is found, the exploit-db.com public search is used. Set `EXPLOITDB_WEB_FALLBACK=0` to forbid it (`not_installed` state).

## Marketplace note
The signed-index marketplace path validates the module id and permissions; `connector-mesh` passes. The **dev self-registration** path (`POST /api/modules`) also keyword-screens name and description for `exploit|pwn|…`. It would reject this manifest because the description names Exploit-DB. That gate is intentional hub policy, and the manifest wording was **not** altered to slip past it. Install through the signed registry.
