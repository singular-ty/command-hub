import { describe, expect, it } from "vitest"
import { fromCensys, fromShodan, fromUrl, IMPORT_PRIORS, IMPORT_PRIOR_BASIS } from "@/lib/cctv/recon-import"

describe("cctv recon import priors", () => {
  it("labels each imported confidence as a fixed per-source prior", () => {
    const s = fromShodan({ ip_str: "198.51.100.7", port: 554, data: "RTSP/1.0 200 OK" })
    const c = fromCensys({ ip: "198.51.100.8", services: [] })
    const d = fromUrl("rtsp://198.51.100.9/stream")
    expect(s.exposure.confidence).toBe(IMPORT_PRIORS.shodan)
    expect(c.exposure.confidence).toBe(IMPORT_PRIORS.censys)
    expect(d.exposure.confidence).toBe(IMPORT_PRIORS.dork)
    for (const m of [s, c, d]) expect(m.exposure.confidenceBasis).toBe(IMPORT_PRIOR_BASIS)
    expect(IMPORT_PRIOR_BASIS).toMatch(/not measured/)
  })
})
