/**
 * EchoPulse ingest against REAL public sample files (tests/fixtures/echopulse/SOURCES.md).
 */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { parseCapture } from "@/lib/echopulse/ingest/pcap"
import { parseWav, encodeWav16 } from "@/lib/echopulse/ingest/wav"
import { decodeIq, parseSigmfMeta } from "@/lib/echopulse/ingest/iq"
import { parseCsv, toCsv } from "@/lib/echopulse/ingest/csv"
import { parseTelemetry, normalizeTimestamp } from "@/lib/echopulse/ingest/telemetry"
import { parseLogs } from "@/lib/echopulse/ingest/logs"

const F = "tests/fixtures/echopulse/"
const read = (f: string) => new Uint8Array(readFileSync(F + f))
const sha = (f: string) => createHash("sha256").update(readFileSync(F + f)).digest("hex")

describe("fixture provenance", () => {
  it("fixture hashes match SOURCES.md", () => {
    const src = readFileSync(F + "SOURCES.md", "utf8")
    for (const f of ["dhcp.pcap", "dns_port.pcap", "tls12-dsb.pcapng", "dns+icmp.pcapng", "dtmf9.wav", "slim.sigmf-data", "slim.sigmf-meta", "usgs_2.5_week.csv", "Apache_2k.log"]) {
      expect(src).toContain(sha(f))
    }
  })
})

describe("pcap / pcapng (Wireshark sample captures)", () => {
  it("dhcp.pcap: 4 Ethernet/IPv4/UDP packets on ports 67/68", () => {
    const c = parseCapture(read("dhcp.pcap"))
    expect(c.format).toBe("pcap")
    expect(c.linkTypes).toEqual([1])
    expect(c.packets).toHaveLength(4)
    for (const p of c.packets) {
      expect(p.decoded.l3).toBe("ipv4")
      expect(p.decoded.l4).toBe("udp")
      expect([67, 68]).toContain(p.decoded.dstPort)
    }
    // DHCP DISCOVER from 0.0.0.0 to broadcast
    expect(c.packets[0].decoded.src).toBe("0.0.0.0")
    expect(c.packets[0].decoded.dst).toBe("255.255.255.255")
    expect(new Date(c.packets[0].ts * 1000).toISOString()).toBe("2004-12-05T19:16:24.317Z")
  })
  it("dns+icmp.pcapng: pcapng blocks parsed, 33 packets (11 UDP / 22 ICMP)", () => {
    const c = parseCapture(read("dns+icmp.pcapng"))
    expect(c.format).toBe("pcapng")
    expect(c.packets).toHaveLength(33)
    expect(c.packets.filter((p) => p.decoded.l4 === "udp")).toHaveLength(11)
    expect(c.packets.filter((p) => p.decoded.l4 === "icmp")).toHaveLength(22)
  })
  it("tls12-dsb.pcapng: raw-IPv4 link type 228 decodes TCP/443", () => {
    const c = parseCapture(read("tls12-dsb.pcapng"))
    expect(c.linkTypes).toEqual([228])
    expect(c.packets.every((p) => p.decoded.l4 === "tcp")).toBe(true)
    expect(c.packets.some((p) => p.decoded.dstPort === 443 || p.decoded.srcPort === 443)).toBe(true)
  })
  it("rejects non-capture bytes", () => {
    expect(() => parseCapture(new Uint8Array([1, 2, 3, 4, 5]))).toThrow()
  })
})

describe("WAV (Wikimedia Commons DTMF '9')", () => {
  it("reads 16-bit mono 44.1 kHz, 5.0 s", () => {
    const w = parseWav(read("dtmf9.wav"))
    expect(w.sampleRate).toBe(44100)
    expect(w.channels).toBe(1)
    expect(w.bitsPerSample).toBe(16)
    expect(w.durationSeconds).toBeCloseTo(5, 3)
  })
  it("round-trips a TEST SIGNAL through encodeWav16", () => {
    const x = Float64Array.from({ length: 100 }, (_, i) => Math.sin(i / 5) * 0.5)
    const w = parseWav(encodeWav16(x, 8000))
    expect(w.frames).toBe(100)
    expect(w.mono[10]).toBeCloseTo(x[10], 3)
  })
})

describe("SigMF IQ (CAMRAS Dwingeloo SLIM capture)", () => {
  it("reads metadata: 1 Msps ci16_le @ 437.2 MHz, no geolocation in meta", () => {
    const m = parseSigmfMeta(readFileSync(F + "slim.sigmf-meta", "utf8"))
    expect(m.sampleRate).toBe(1_000_000)
    expect(m.datatype).toBe("ci16_le")
    expect(m.centerHz).toBe(437_200_000)
    expect(m.location).toBeNull()
  })
  it("decodes 100000 complex samples", () => {
    const iq = decodeIq(read("slim.sigmf-data"), "ci16_le", 1e6, 437.2e6)
    expect(iq.samples).toBe(100000)
    expect(Math.max(...Array.from(iq.i.slice(0, 5000), Math.abs))).toBeLessThanOrEqual(1)
  })
  it("rejects unsupported datatypes", () => {
    expect(() => parseSigmfMeta(JSON.stringify({ global: { "core:datatype": "rf64_le", "core:sample_rate": 1 } }))).toThrow()
  })
})

describe("CSV / telemetry (USGS feed snapshot)", () => {
  it("RFC 4180 quoting", () => {
    const t = parseCsv('a,b\n"x, y","he said ""hi"""\n1,2\n')
    expect(t.rows[0]).toEqual(["x, y", 'he said "hi"'])
    expect(parseCsv(toCsv(["a"], [["q,\"r"]])).rows[0]).toEqual(['q,"r'])
  })
  it("USGS: 327 rows, time + latitude/longitude columns detected from the data", () => {
    const t = parseTelemetry(readFileSync(F + "usgs_2.5_week.csv", "utf8"), "csv")
    expect(t.rows).toHaveLength(327)
    expect(t.timestampColumn).toBe("time")
    expect(t.latColumn).toBe("latitude")
    expect(t.lonColumn).toBe("longitude")
    expect(t.numericColumns).toContain("mag")
    expect(t.timestamps[0]).toBe("2026-11-15T05:54:13.361Z")
  })
  it("epoch seconds and ms normalize; garbage stays null", () => {
    expect(normalizeTimestamp(1700000000)).toBe("2023-11-14T22:13:20.000Z")
    expect(normalizeTimestamp("1700000000000")).toBe("2023-11-14T22:13:20.000Z")
    expect(normalizeTimestamp("not a date")).toBeNull()
  })
})

describe("logs (loghub Apache_2k)", () => {
  it("parses 2000 lines with bracketed timestamps and levels", () => {
    const { lines, tzAssumed } = parseLogs(readFileSync(F + "Apache_2k.log", "utf8"))
    expect(lines).toHaveLength(2000)
    expect(lines.every((l) => l.timestamp)).toBe(true)
    expect(lines[0].timestamp).toBe("2005-12-04T04:47:44.000Z")
    expect(lines.filter((l) => l.level === "error")).toHaveLength(595)
    expect(tzAssumed).toBe(true)
  })
  it("syslog without a year stays null unless a year is declared", () => {
    expect(parseLogs("Nov 14 22:01:02 host sshd[1]: hello").lines[0].timestamp).toBeNull()
    expect(parseLogs("Nov 14 22:01:02 host sshd[1]: hello", { assumeYear: 2026 }).lines[0].timestamp).toBe("2026-11-14T22:01:02.000Z")
  })
})
