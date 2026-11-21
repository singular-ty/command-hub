import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { SOURCE_WEIGHTS, SOURCE_WEIGHT_BASIS, AGGREGATE_WEIGHT_BASIS } from "@/lib/threat-intel/source-weights"

const dir = path.resolve(__dirname, "../lib/threat-intel")

describe("threat-intel source weights", () => {
  it("keeps the previous weight values (behavior unchanged)", () => {
    expect(SOURCE_WEIGHTS).toEqual({ virustotal: 0.9, abuseipdb: 0.9, censys: 0.85, otx: 0.85, greynoise: 0.85, greynoise_not_found: 0.6, threatcrowd: 0.7, threatcrowd_no_data: 0.5 })
    expect(SOURCE_WEIGHT_BASIS).toMatch(/not a measured probability/)
    expect(AGGREGATE_WEIGHT_BASIS).toMatch(/not a measured probability/)
  })
  it("no provider hardcodes a bare confidence literal; each labels its basis", () => {
    for (const f of ["censys", "otx", "greynoise", "virustotal", "abuseipdb", "threatcrowd"]) {
      const src = fs.readFileSync(path.join(dir, `${f}.ts`), "utf8")
      expect(src, f).not.toMatch(/\bconfidence:\s*0\.\d+/)
      const uses = (src.match(/confidence:\s*SOURCE_WEIGHTS\./g) || []).length
      expect(uses, f).toBeGreaterThan(0)
      expect((src.match(/confidence_basis:\s*SOURCE_WEIGHT_BASIS/g) || []).length, f).toBe(uses)
    }
  })
})
