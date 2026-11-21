/** Maltego TRX XML parse/build tests. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. */
import { describe, it, expect } from "vitest"
import { buildTrxException, buildTrxResponse, intelToMaltego, parseTrxRequest } from "@/lib/intel-graph/maltego"

const REQ = `<MaltegoMessage><MaltegoTransformRequestMessage><Entities><Entity Type="maltego.Domain"><Value>acme.io</Value><Weight>100</Weight>
<AdditionalFields><Field Name="fqdn" DisplayName="DNS Name">acme.io</Field></AdditionalFields></Entity></Entities>
<Limits SoftLimit="12" HardLimit="12"/><TransformFields><Field Name="hub.token">t&amp;k</Field></TransformFields></MaltegoTransformRequestMessage></MaltegoMessage>`

describe("parseTrxRequest", () => {
  it("parses entity, fields, transform settings and limits", () => {
    const r = parseTrxRequest(REQ)
    expect(r).toMatchObject({ entityType: "maltego.Domain", value: "acme.io", fields: { fqdn: "acme.io" }, transformFields: { "hub.token": "t&k" }, softLimit: 12 })
  })
  it("rejects DOCTYPE/ENTITY (no XXE) and non-TRX bodies", () => {
    expect(() => parseTrxRequest(`<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>` + REQ)).toThrow(/doctype/)
    expect(() => parseTrxRequest("<foo/>")).toThrow(/not_a_trx_request/)
  })
})

describe("buildTrxResponse", () => {
  it("emits typed, escaped entities and UI messages", () => {
    const x = buildTrxResponse([{ type: "ip", value: "203.0.113.7", link: "A", props: { note: "<b>&" } }, { type: "ip", value: "2001:db8::1", link: "AAAA" }], ["hi & bye"])
    expect(x).toContain('<Entity Type="maltego.IPv4Address"><Value>203.0.113.7</Value>')
    expect(x).toContain("maltego.IPv6Address")
    expect(x).toContain("&lt;b&gt;&amp;")
    expect(x).toContain('<UIMessage MessageType="Inform">hi &amp; bye</UIMessage>')
    expect(buildTrxException("boom <x>")).toContain("<Exception>boom &lt;x&gt;</Exception>")
    expect(intelToMaltego("technology", "q")).toBe("maltego.Phrase")
  })
})
