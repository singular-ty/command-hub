/** Transform tests. Network is injected (resolver/fetch) so CI never touches the internet. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. */
import { describe, it, expect } from "vitest"
import { getTransform, parseCrtSh, transformsFor, type TransformResolver } from "@/lib/intel-graph/transforms"

const resolver: TransformResolver = {
  resolve4: async (h) => (h === "acme.io" ? ["203.0.113.7"] : Promise.reject(Object.assign(new Error("nx"), { code: "ENOTFOUND" }))),
  resolve6: async () => Promise.reject(Object.assign(new Error("nodata"), { code: "ENODATA" })),
  resolveMx: async () => [{ exchange: "mx1.acme.io", priority: 10 }],
  resolveNs: async () => ["ns1.dnsprovider.net"],
  resolveTxt: async () => [["v=spf1 include:_spf.google.com ip4:198.51.100.0/24 -all"], ["google-site-verification=x"]],
  reverse: async () => ["host7.acme.io"],
}

describe("local transforms", () => {
  it("email→domain and url→domain", async () => {
    const e = await getTransform("sd.EmailToDomain")!.run({ type: "email", value: "a@Acme.io" }, {})
    expect(e).toMatchObject({ ok: true, entities: [{ type: "domain", value: "acme.io" }] })
    const u = await getTransform("sd.UrlToDomain")!.run({ type: "url", value: "https://sub.acme.io/x?y" }, {})
    expect(u.ok && u.entities[0].value).toBe("sub.acme.io")
    expect(transformsFor("email").map((t) => t.id)).toContain("sd.EmailToDomain")
  })
})

describe("passive DNS transforms (injected resolver)", () => {
  it("A/AAAA, MX, NS, SPF, PTR", async () => {
    const a = await getTransform("sd.DomainToIP")!.run({ type: "domain", value: "acme.io" }, { resolver })
    expect(a.ok && a.entities.map((x) => x.value)).toEqual(["203.0.113.7"])
    const none = await getTransform("sd.DomainToIP")!.run({ type: "domain", value: "nx.example" }, { resolver })
    expect(none.ok && none.entities).toEqual([])
    const mx = await getTransform("sd.DomainToMX")!.run({ type: "domain", value: "acme.io" }, { resolver })
    expect(mx.ok && mx.entities[0]).toMatchObject({ value: "mx1.acme.io", props: { priority: "10" } })
    const ns = await getTransform("sd.DomainToNS")!.run({ type: "domain", value: "acme.io" }, { resolver })
    expect(ns.ok && ns.entities[0].value).toBe("ns1.dnsprovider.net")
    const spf = await getTransform("sd.DomainToSPFIncludes")!.run({ type: "domain", value: "acme.io" }, { resolver })
    expect(spf.ok && spf.entities.map((x) => `${x.type}:${x.value}`)).toEqual(["domain:_spf.google.com", "ip:198.51.100.0"])
    const ptr = await getTransform("sd.IPToReverseDNS")!.run({ type: "ip", value: "203.0.113.7" }, { resolver })
    expect(ptr.ok && ptr.entities[0].value).toBe("host7.acme.io")
  })
  it("rejects bad input", async () => {
    expect(await getTransform("sd.DomainToIP")!.run({ type: "domain", value: "not a host" }, { resolver })).toMatchObject({ ok: false })
  })
})

describe("certificate transparency", () => {
  it("parses crt.sh rows (dedupe, wildcard strip, apex filter, limit)", () => {
    const rows = [
      { name_value: "acme.io\nwww.acme.io", issuer_name: "R3", not_before: "2024-02-01" },
      { name_value: "*.api.acme.io", issuer_name: "R3", not_before: "2023-01-01" },
      { name_value: "evil-acme.io\nwww.acme.io", issuer_name: "R3", not_before: "2022-05-05" },
    ]
    const r = parseCrtSh(rows, "acme.io", 10)
    expect(r.entities.map((e) => e.value)).toEqual(["api.acme.io", "www.acme.io"])
    expect(r.entities.find((e) => e.value === "www.acme.io")!.props!.first_seen_cert).toBe("2022-05-05")
    expect(parseCrtSh(rows, "acme.io", 1).messages[0]).toMatch(/2 names found/)
    expect(parseCrtSh({}, "acme.io", 10).entities).toEqual([])
  })
  it("uses the injected fetch and reports HTTP errors honestly", async () => {
    const ok = await getTransform("sd.DomainToSubdomainsCT")!.run({ type: "domain", value: "acme.io" }, {
      fetchImpl: (async () => new Response(JSON.stringify([{ name_value: "vpn.acme.io", not_before: "2024-01-01" }]), { status: 200 })) as typeof fetch,
    })
    expect(ok.ok && ok.entities[0].value).toBe("vpn.acme.io")
    const bad = await getTransform("sd.DomainToSubdomainsCT")!.run({ type: "domain", value: "acme.io" }, {
      fetchImpl: (async () => new Response("busy", { status: 502 })) as typeof fetch,
    })
    expect(bad).toMatchObject({ ok: false, error: "crtsh_http_error" })
  })
})

describe("corpus transforms", () => {
  it("returns documented Tumbleweed relations for a real corpus entity", async () => {
    const r = await getTransform("sd.ToTumbleweedRelated")!.run({ type: "organization", value: "Raytheon Technologies" }, {})
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.entities.length).toBeGreaterThan(0)
      expect(r.entities.map((e) => e.value)).toContain("Operation Tumbleweed")
    }
    const miss = await getTransform("sd.ToTumbleweedRelated")!.run({ type: "note", value: "zz-not-an-entity" }, {})
    expect(miss.ok && miss.entities).toEqual([])
  })
})
