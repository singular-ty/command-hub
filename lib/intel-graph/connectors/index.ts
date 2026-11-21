/**
 * Connector catalog for the mesh: what each connector needs, whether it is configured, and live probes.
 * Never returns key material — only presence booleans.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { TransformCtx } from "../transforms"
import { connectorEnv } from "./common"
import { exploitDbStatus } from "./exploitdb"
import { probeLeakConnector } from "./leaks"
import { probeShodan } from "./shodan"
import { probeSecurityTrails } from "./outlier"

export type ConnectorState = "ready" | "needs-key" | "not-installed" | "web-fallback"

export interface ConnectorInfo {
  id: string
  name: string
  cost: "free" | "keyed" | "local"
  state: ConnectorState
  envKeys: string[]
  detail: string
  transforms: string[]
  signup: string
  probe: boolean
}

export function listConnectors(): ConnectorInfo[] {
  const has = (k: string) => Boolean(connectorEnv(k))
  const edb = exploitDbStatus()
  return [
    {
      id: "shodan-internetdb", name: "Shodan InternetDB", cost: "free", state: "ready", envKeys: [],
      detail: "Keyless: ports, hostnames, CPEs, unverified CVEs.", transforms: ["sd.IPToShodanInternetDB"], signup: "https://internetdb.shodan.io/", probe: false,
    },
    {
      id: "shodan", name: "Shodan API", cost: "keyed", state: has("SHODAN_API_KEY") ? "ready" : "needs-key", envKeys: ["SHODAN_API_KEY"],
      detail: has("SHODAN_API_KEY") ? "Key configured." : "Set SHODAN_API_KEY (account.shodan.io).", transforms: ["sd.IPToShodanHost", "sd.DomainToShodanDNS", "sd.FaviconToShodanHosts"], signup: "https://account.shodan.io/", probe: true,
    },
    {
      id: "exploitdb", name: "Exploit-DB / searchsploit", cost: "free",
      state: edb.installed ? "ready" : edb.webFallback ? "web-fallback" : "not-installed", envKeys: ["EXPLOITDB_PATH"],
      detail: edb.installed
        ? `Offline archive ${edb.path} · ${edb.rows} exploits · fetched ${edb.updated?.slice(0, 10)}`
        : edb.webFallback
          ? "Offline archive not installed — using exploit-db.com web search. Run scripts/install-exploitdb.sh for offline."
          : "Not installed and web fallback disabled.",
      transforms: ["sd.CVEToExploits", "sd.TechnologyToExploits"], signup: "https://gitlab.com/exploit-database/exploitdb", probe: false,
    },
    {
      id: "hibp-catalog", name: "HIBP breach catalog", cost: "free", state: "ready", envKeys: [],
      detail: "Keyless: breaches OF a domain.", transforms: ["sd.DomainToBreachCatalogHIBP"], signup: "https://haveibeenpwned.com/API/v3", probe: false,
    },
    {
      id: "xposedornot", name: "XposedOrNot", cost: "free", state: "ready", envKeys: [],
      detail: "Keyless email exposure check.", transforms: ["sd.EmailToBreachesXposedOrNot"], signup: "https://xposedornot.com/api_doc", probe: false,
    },
    {
      id: "hibp", name: "Have I Been Pwned (account)", cost: "keyed", state: has("HIBP_API_KEY") ? "ready" : "needs-key", envKeys: ["HIBP_API_KEY"],
      detail: has("HIBP_API_KEY") ? "Key configured." : "Set HIBP_API_KEY (paid subscription).", transforms: ["sd.EmailToBreachesHIBP"], signup: "https://haveibeenpwned.com/API/Key", probe: true,
    },
    {
      id: "dehashed", name: "DeHashed", cost: "keyed", state: has("DEHASHED_API_KEY") ? "ready" : "needs-key", envKeys: ["DEHASHED_API_KEY"],
      detail: has("DEHASHED_API_KEY") ? "Key configured. No free probe — searches spend credits." : "Set DEHASHED_API_KEY (paid API credits).", transforms: ["sd.DeHashedSearch"], signup: "https://dehashed.com/pricing", probe: false,
    },
    {
      id: "leaklookup", name: "Leak-Lookup", cost: "keyed", state: has("LEAKLOOKUP_API_KEY") ? "ready" : "needs-key", envKeys: ["LEAKLOOKUP_API_KEY"],
      detail: has("LEAKLOOKUP_API_KEY") ? "Key configured. No free probe — searches count against quota." : "Set LEAKLOOKUP_API_KEY (public key: names only; private: records).", transforms: ["sd.LeakLookupSearch"], signup: "https://leak-lookup.com/api", probe: false,
    },
    {
      id: "intelx", name: "Intelligence X", cost: "keyed", state: has("INTELX_API_KEY") ? "ready" : "needs-key", envKeys: ["INTELX_API_KEY", "INTELX_API_URL"],
      detail: has("INTELX_API_KEY") ? `Key configured · ${connectorEnv("INTELX_API_URL") || "https://free.intelx.io"}` : "Set INTELX_API_KEY (+ INTELX_API_URL=https://2.intelx.io for paid).", transforms: ["sd.IntelXSearch"], signup: "https://intelx.io/account?tab=developer", probe: true,
    },
    {
      id: "ct-certs", name: "Certificate transparency (crt.sh → Cert Spotter)", cost: "free", state: "ready", envKeys: ["CERTSPOTTER_API_KEY"],
      detail: has("CERTSPOTTER_API_KEY") ? "crt.sh with Cert Spotter fallback · Cert Spotter key configured (higher quota)." : "Keyless: crt.sh, falling back to Cert Spotter (free tier, rate-limited) when crt.sh is down.",
      transforms: ["sd.DomainToCertificates", "sd.DomainToCertificatesCertSpotter"], signup: "https://sslmate.com/certspotter/api/", probe: false,
    },
    {
      id: "mnemonic-pdns", name: "mnemonic PassiveDNS", cost: "free", state: "ready", envKeys: [],
      detail: "Keyless passive-DNS history (first/last seen) for domains and IPs; rate-limited.", transforms: ["sd.PassiveDNSMnemonic"], signup: "https://docs.mnemonic.no/display/public/API/PassiveDNS+Integration+Guide", probe: false,
    },
    {
      id: "securitytrails", name: "SecurityTrails", cost: "keyed", state: has("SECURITYTRAILS_API_KEY") ? "ready" : "needs-key", envKeys: ["SECURITYTRAILS_API_KEY"],
      detail: has("SECURITYTRAILS_API_KEY") ? "Key configured." : "Set SECURITYTRAILS_API_KEY.", transforms: ["sd.PassiveDNSSecurityTrails"], signup: "https://securitytrails.com/app/signup", probe: true,
    },
    {
      id: "virustotal", name: "VirusTotal", cost: "keyed", state: has("VIRUSTOTAL_API_KEY") ? "ready" : "needs-key", envKeys: ["VIRUSTOTAL_API_KEY"],
      detail: has("VIRUSTOTAL_API_KEY") ? "Key configured (public keys: 4 req/min)." : "Set VIRUSTOTAL_API_KEY.", transforms: ["sd.PassiveDNSVirusTotal"], signup: "https://www.virustotal.com/gui/join-us", probe: false,
    },
    {
      id: "circl-pdns", name: "CIRCL Passive DNS", cost: "keyed", state: has("CIRCL_PDNS_USER") && has("CIRCL_PDNS_PASSWORD") ? "ready" : "needs-key", envKeys: ["CIRCL_PDNS_USER", "CIRCL_PDNS_PASSWORD"],
      detail: has("CIRCL_PDNS_USER") && has("CIRCL_PDNS_PASSWORD") ? "Credentials configured." : "Set CIRCL_PDNS_USER + CIRCL_PDNS_PASSWORD (access granted by CIRCL on request).", transforms: ["sd.PassiveDNSCIRCL"], signup: "https://www.circl.lu/services/passive-dns/", probe: false,
    },
    {
      id: "favicon", name: "Favicon hash (local MurmurHash3)", cost: "free", state: "ready", envKeys: [],
      detail: "Computed on the hub from the target's favicon (direct request to the target). Pivot with Shodan / FOFA.", transforms: ["sd.DomainToFaviconHash"], signup: "https://github.com/hajimes/mmh3", probe: false,
    },
    {
      id: "fofa", name: "FOFA", cost: "keyed", state: has("FOFA_API_KEY") ? "ready" : "needs-key", envKeys: ["FOFA_API_KEY"],
      detail: has("FOFA_API_KEY") ? "Key configured." : "Set FOFA_API_KEY.", transforms: ["sd.FaviconToFOFAHosts"], signup: "https://en.fofa.info/", probe: false,
    },
    {
      id: "rdap", name: "RDAP (rdap.org)", cost: "free", state: "ready", envKeys: [],
      detail: "Keyless registration / expiry / registrar / nameservers; network name + CIDR for IPs.", transforms: ["sd.ToRDAP"], signup: "https://about.rdap.org/", probe: false,
    },
  ]
}

export async function probeConnector(id: string, ctx: TransformCtx = {}): Promise<{ ok: boolean; detail: string }> {
  if (id === "shodan") return probeShodan(ctx)
  if (id === "hibp" || id === "intelx") return probeLeakConnector(id, ctx)
  if (id === "securitytrails") return probeSecurityTrails(ctx)
  return { ok: false, detail: "no free probe for this connector" }
}
