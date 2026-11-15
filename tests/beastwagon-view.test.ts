import { describe, it, expect } from "vitest"
import { readingsFromBeastWagon, parseGpsdTpv } from "@/lib/live/beastwagon-view"
import { getBeastWagon } from "@/lib/live/beastwagon"

describe("BeastWagon telemetry view", () => {
  it("parses a gpsd TPV fix", () => {
    const raw = '{"class":"VERSION"}\n{"class":"TPV","lat":45.1,"lon":-122.2,"altMSL":100.5}\n'
    expect(parseGpsdTpv(raw)).toEqual({ lat: 45.1, lng: -122.2, alt: 100.5 })
    expect(parseGpsdTpv("nope")).toBeNull()
  })
  it("real host feed → vehicle fields null, never invented", async () => {
    const body = JSON.parse(JSON.stringify(await getBeastWagon()))
    const r = readingsFromBeastWagon(body)
    expect(r.battery).toBeNull()
    expect(r.solar).toBeNull()
    expect(r.power).toBeNull()
    expect(r.signalStrength).toBeNull()
    if (!body.gpsd.present) expect(r.location).toBeNull()
    expect(r.source).toMatch(/no vehicle bus/)
  }, 20000)
  it("HTTP failure → all null with reason", () => {
    const r = readingsFromBeastWagon({}, 401)
    expect(r.temperature).toBeNull()
    expect(r.source).toMatch(/401/)
  })
})
