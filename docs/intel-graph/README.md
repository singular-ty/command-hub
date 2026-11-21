# Singular/ty Intel Graph

Marketplace module `intel-graph` · route `/intelligence/graph` · **primary intel surface**.

**Credit:** Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Proprietary to Singular/ty. **No Maltego needed.** Maltego interop is an optional extra for operators who already own Maltego Desktop.

## Views
- **3D data web**: deck.gl `OrbitView` (same deck.gl stack as GeoMap). The layout is deterministic, with no randomness. Node colour shows type, size shows degree, and a white ring marks a node seen in more than one source.
- **Kanban**: lanes are lead → investigating → confirmed → dismissed. Drag cards between lanes; the lane is saved server-side.
- **Table** plus an inspector panel (properties, sources, links, transforms, lane).

## Sources ("databases talk and mesh")
Nodes merge on a canonical key (`type:normalized-value`). When the same email, domain or IP comes from several sources, it becomes one node that lists every source.

| Source | How | Real? |
| --- | --- | --- |
| Tumbleweed corpus | `data/tumbleweed/tumbleweed-{entities,relations}.csv` (committed) | Real: 722 entities / 633 relations |
| DB Search: JSON | JSONPath over uploaded docs, linked to the doc node | Real |
| DB Search: SQL | Read-only SELECT; value column plus optional link column → edges | Real when a DB is configured; otherwise honest `no_db_configured` |
| OSINT seed | Classifies the selector and attaches launcher links. **No third-party query** | Real (no lookup) |
| iKy result | Re-fetches a completed iKy task server-side and imports its profile | Real when iKy is running |
| Transforms | See below | Real |

**Cross-link pass:** email → domain, URL → host, and literal "mentions" edges (word-boundary match only, no inference).

## Transforms (shared by the native graph and Maltego)
| id | kind | what |
| --- | --- | --- |
| sd.EmailToDomain / sd.UrlToDomain | local | parse |
| sd.DomainToIP / MX / NS | passive-network | live DNS (DoH by default; see below) |
| sd.DomainToSPFIncludes | passive-network | TXT → SPF include/ip4/ip6 |
| sd.IPToReverseDNS | passive-network | PTR |
| sd.DomainToSubdomainsCT | passive-network | public crt.sh certificate transparency |
| sd.ToTumbleweedRelated | corpus | documented corpus relations |
| sd.ToDbSearchMatches | corpus | text search across DB-search JSON docs |

Every run requires the hub token and is written to the hash-chained offsec audit log (`intel-graph:transform:<id>`).
The connector mesh (Shodan, Exploit-DB/searchsploit, leak databases) and one-query fan-out are documented in [docs/connector-mesh/README.md](../connector-mesh/README.md).

## Maltego interop (optional)
**Maltego Desktop is a Maltego Technologies product and needs its own license. The native graph does not.**

- **TRX endpoint:** `POST /api/intel-graph/trx/<transformId>` with a `MaltegoTransformRequestMessage` XML body.
  - Auth: `Authorization: Bearer <hub token>`, or a transform setting named `hub.token`.
  - The parser rejects any DOCTYPE/ENTITY (no XXE).
- **Local transform:** in Maltego Desktop, open *Transforms → New Local Transform* and set:
  - Command: `node`
  - Parameters: `/path/to/command-hub/scripts/maltego-local-transform.mjs sd.DomainToIP`
  - Environment: `HUB_URL=http://127.0.0.1:<port>`, `HUB_API_TOKEN=<token>`; optionally `MALTEGO_ENTITY_TYPE=maltego.Domain`
- **Entity mapping:** Domain/DNSName/MX/NS/Website ↔ domain, IPv4/IPv6 ↔ ip, EmailAddress ↔ email, Person, Alias ↔ username, PhoneNumber, URL, Organization/Company, Location, Document, Phrase (classified by value).

Maltego is a trademark of Maltego Technologies GmbH. Singular/ty is not affiliated with it.

## Env
```
INTEL_GRAPH_DATA_DIR=""        # default local-data/intel-graph
INTEL_GRAPH_TUMBLEWEED_DIR=""  # default data/tumbleweed
INTEL_GRAPH_DNS_MODE=""        # "doh" (default) or "system"
INTEL_GRAPH_DOH_URL=""         # default https://cloudflare-dns.com/dns-query
```

### Why DNS-over-HTTPS by default
On sandboxed or proxied hosts, the system resolver can sit behind a fake-IP DNS proxy that intercepts UDP/53 and answers `198.18.x.x` with no TXT/PTR. The build box behaves this way. Recon built on that resolver is poisoned. DoH goes over HTTPS to a public recursive resolver, so the answers are real. `sd.DomainToIP` refuses to graph any 198.18.0.0/15 answer (`resolver_fake_ip`) and does not graph it as fact.
