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
      detail: has("SHODAN_API_KEY") ? "Key configured." : "Set SHODAN_API_KEY (account.shodan.io).", transforms: ["sd.IPToShodanHost", "sd.DomainToShodanDNS"], signup: "https://account.shodan.io/", probe: true,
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
  ]
}

export async function probeConnector(id: string, ctx: TransformCtx = {}): Promise<{ ok: boolean; detail: string }> {
  if (id === "shodan") return probeShodan(ctx)
  if (id === "hibp" || id === "intelx") return probeLeakConnector(id, ctx)
  return { ok: false, detail: "no free probe for this connector" }
}
