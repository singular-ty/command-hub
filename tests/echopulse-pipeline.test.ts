/**
 * EchoPulse end-to-end: real public files → normalized record → features → events → WhisperMesh bus.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const F = "tests/fixtures/echopulse/"
const read = (f: string) => new Uint8Array(readFileSync(F + f))
let dir = ""
let ep: typeof import("@/lib/echopulse")

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "echopulse-"))
  process.env.S3V3N_TEAM_BUS_DIR = path.join(dir, "bus")
  process.env.ECHOPULSE_DATA_DIR = path.join(dir, "ep")
  ep = await import("@/lib/echopulse")
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("audio: DTMF '9' public WAV (known answer 852 Hz + 1477 Hz)", () => {
  it("finds both DTMF tones within 1% and labels by rule, confidence not invented", () => {
    const r = ep.analyzeArtifact({ bytes: read("dtmf9.wav"), filename: "dtmf9.wav", source: "https://upload.wikimedia.org/wikipedia/commons/4/43/DTMF_tone_9_for_5_seconds.wav" })
    const peaks = (r.features.peaks as { frequencyHz: number }[]).slice(0, 2).map((p) => p.frequencyHz).sort((a, b) => a - b)
    expect(Math.abs(peaks[0] - 852) / 852).toBeLessThan(0.01)
    expect(Math.abs(peaks[1] - 1477) / 1477).toBeLessThan(0.01)
    const ev = r.events[0]
    expect(ev.type).toBe("echopulse.signal.observed")
    expect(ev.classification.label).toBe("dtmf:9")
    expect(ev.classification.method).toBe("dtmf-two-peak-rule")
    expect(ev.classification.confidence).toBeNull()
    expect(ev.evidence).toBe("OBSERVED")
    expect(ev.location).toBeNull()
    expect(ev.provenance.sha256).toBe("849500a2a3cb02301ee65f3525fce7a8194b0901df2b97dad78f7d7860cf9348")
    // WAV carries no capture time → event time is ingest time and says so
    expect(ev.features.timestampOrigin).toBe("ingest-time")
  })
  it("a 2600 Hz TEST SIGNAL is found at 2600 Hz and is NOT labeled DTMF", () => {
    const fs = 8000
    const x = Float64Array.from({ length: fs }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 2600 * i) / fs))
    const r = ep.analyzeArtifact({ bytes: ep.encodeWav16(x, fs), filename: "TEST-SIGNAL-2600Hz.wav", source: "test-signal" })
    expect(Math.abs((r.features.dominantFrequencyHz as number) - 2600)).toBeLessThan(1)
    expect(r.events[0].classification.label).toBe("unknown")
  })
})

describe("rf: CAMRAS SigMF capture", () => {
  it("frequency comes from metadata; features computed; no invented location", () => {
    const r = ep.analyzeArtifact({ bytes: read("slim.sigmf-data"), filename: "slim.sigmf-data", sigmfMeta: readFileSync(F + "slim.sigmf-meta", "utf8") })
    expect(r.domain).toBe("rf")
    expect(r.record.frequencyHz).toBe(437_200_000)
    expect(r.record.timestamp).toBe("2024-01-19T15:15:34.000Z")
    expect(r.record.location).toBeNull()
    expect(r.features.samples).toBe(100000)
    const peaks = r.features.peaks as { frequencyHz: number; snrDb: number }[]
    expect(peaks.length).toBeGreaterThan(0)
    for (const p of peaks) {
      expect(p.frequencyHz).toBeGreaterThanOrEqual(437_200_000 - 500_000)
      expect(p.frequencyHz).toBeLessThanOrEqual(437_200_000 + 500_000)
    }
  })
  it("refuses SigMF data without its metadata", () => {
    expect(() => ep.analyzeArtifact({ bytes: read("slim.sigmf-data"), filename: "slim.sigmf-data" })).toThrow(/sigmf-meta/)
  })
})

describe("network: Wireshark captures", () => {
  it("dns+icmp.pcapng: counts, protocol mix, IAT anomalies flagged as OBSERVED outliers", () => {
    const r = ep.analyzeArtifact({ bytes: read("dns+icmp.pcapng"), filename: "dns+icmp.pcapng" })
    expect(r.domain).toBe("network")
    expect(r.features.packetCount).toBe(33)
    expect(r.features.l4Counts).toEqual({ udp: 11, icmp: 22 })
    expect(r.record.protocol).toBe("dns")
    expect(r.anomalies.some((a) => a.metric === "packet.interArrivalSeconds" && a.value > 5)).toBe(true)
    const an = r.events.filter((e) => e.type === "echopulse.anomaly.observed")
    expect(an.length).toBe(r.anomalies.length)
    expect(an.every((e) => e.evidence === "OBSERVED" && e.classification.label === "statistical-outlier")).toBe(true)
  })
  it("dns_port.pcap: out-of-order timestamps are counted, not hidden", () => {
    const r = ep.analyzeArtifact({ bytes: read("dns_port.pcap"), filename: "dns_port.pcap" })
    expect(r.features.outOfOrderTimestamps).toBeGreaterThan(0)
  })
})

describe("telemetry: USGS CSV snapshot", () => {
  it("location only from the data's own latitude/longitude columns", () => {
    const r = ep.analyzeArtifact({ bytes: read("usgs_2.5_week.csv"), filename: "usgs_2.5_week.csv", metricColumns: ["mag"] })
    expect(r.features.rowsWithLocation).toBe(327)
    const an = r.events.filter((e) => e.type === "echopulse.anomaly.observed")
    for (const e of an) {
      expect(e.location?.origin).toBe("data-column")
      expect((e.features.anomaly as any).metric).toBe("mag")
    }
    const pts = r.features.observationPoints as { lat: number; lon: number; row: number }[]
    expect(pts[0]).toMatchObject({ row: 1, origin: "data-column" })
  })
})

describe("logs: loghub Apache", () => {
  it("level counts and templates", () => {
    const r = ep.analyzeArtifact({ bytes: read("Apache_2k.log"), filename: "Apache_2k.log" })
    expect(r.features.levelCounts).toEqual({ notice: 1405, error: 595 })
    expect(r.warnings.join(" ")).toMatch(/no zone/)
  })
})

describe("publish on WhisperMesh (existing SignalFrame system bus)", () => {
  it("stores full events and posts metadata-only summaries to the bus", async () => {
    const r = ep.analyzeArtifact({ bytes: read("dhcp.pcap"), filename: "dhcp.pcap" })
    const pub = await ep.publishEvents(r.events)
    expect(pub.stored).toBe(r.events.length)
    expect(pub.bus.ok).toBe(true)
    expect(pub.bus.posted).toBe(r.events.length)
    expect(ep.listEvents().map((e) => e.eventId)).toEqual(r.events.map((e) => e.eventId))
    const { listTeamMessages } = await import("@/lib/signalframe/team-bus")
    const msgs = listTeamMessages({ channel: "system" })
    expect(msgs.length).toBe(r.events.length)
    expect(msgs[0].from).toBe("echopulse")
    expect(msgs[0].body).toMatch(/^\[echopulse\] echopulse\./)
    expect(msgs[0].body).toContain(r.provenance.sha256.slice(0, 16))
  })
})
