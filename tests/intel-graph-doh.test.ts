/** DoH resolver parsing + fake-IP guard. Fetch injected — no network. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. */
import { describe, expect, it } from "vitest"
import { createDohResolver, isFakeIp, parseTxtData, reverseName } from "@/lib/intel-graph/doh"
import { getTransform } from "@/lib/intel-graph/transforms"

function fakeFetch(table: Record<string, unknown>, seen: string[] = []): typeof fetch {
  return (async (url: string | URL) => {
    const u = new URL(String(url))
    const key = `${u.searchParams.get("type")} ${u.searchParams.get("name")}`
    seen.push(key)
    const body = table[key] ?? { Status: 0, Answer: [] }
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/dns-json" } })
  }) as unknown as typeof fetch
}

describe("DoH resolver", () => {
  it("parses A/MX/NS/TXT/PTR and filters CNAME chains", async () => {
    const seen: string[] = []
    const r = createDohResolver({
      fetchImpl: fakeFetch({
        "A www.example.com": { Status: 0, Answer: [{ type: 5, data: "example.com." }, { type: 1, data: "93.184.215.14" }] },
        "MX example.com": { Status: 0, Answer: [{ type: 15, data: "10 mx.example.com." }] },
        "NS example.com": { Status: 0, Answer: [{ type: 2, data: "a.iana-servers.net." }] },
        "TXT example.com": { Status: 0, Answer: [{ type: 16, data: '"v=spf1 include:_spf.example.net" " -all"' }] },
        "PTR 8.8.8.8.in-addr.arpa": { Status: 0, Answer: [{ type: 12, data: "dns.google." }] },
      }, seen),
    })
    expect(await r.resolve4("www.example.com")).toEqual(["93.184.215.14"])
    expect(await r.resolveMx("example.com")).toEqual([{ priority: 10, exchange: "mx.example.com" }])
    expect(await r.resolveNs("example.com")).toEqual(["a.iana-servers.net"])
    expect(await r.resolveTxt("example.com")).toEqual([["v=spf1 include:_spf.example.net", " -all"]])
    expect(await r.reverse("8.8.8.8")).toEqual(["dns.google"])
    expect(seen).toContain("PTR 8.8.8.8.in-addr.arpa")
  })
  it("maps NXDOMAIN / empty answers to node-style codes", async () => {
    const r = createDohResolver({ fetchImpl: fakeFetch({ "A nope.example": { Status: 3 } }) })
    await expect(r.resolve4("nope.example")).rejects.toMatchObject({ code: "ENOTFOUND" })
    await expect(r.resolve6("nope2.example")).rejects.toMatchObject({ code: "ENODATA" })
  })
  it("helpers", () => {
    expect(parseTxtData('"a\\"b" "c"')).toEqual(['a"b', "c"])
    expect(reverseName("2001:db8::1")).toBe("1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa")
    expect(isFakeIp("198.18.0.1")).toBe(true)
    expect(isFakeIp("198.19.255.1")).toBe(true)
    expect(isFakeIp("198.20.0.1")).toBe(false)
  })
  it("DomainToIP refuses fake-IP proxy answers instead of graphing them", async () => {
    const t = getTransform("sd.DomainToIP")!
    const out = await t.run({ type: "domain", value: "example.com" }, {
      resolver: { resolve4: async () => ["198.18.0.1"], resolve6: async () => [], resolveMx: async () => [], resolveNs: async () => [], resolveTxt: async () => [], reverse: async () => [] },
    })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.error).toBe("resolver_fake_ip")
  })
})
