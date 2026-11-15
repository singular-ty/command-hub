/**
 * Pure-TypeScript pcap / pcapng reader + L2–L4 decoder (no tshark dependency).
 * Supports classic pcap (LE/BE, µs/ns) and pcapng (SHB, IDB, EPB, SPB, obsolete PB).
 * Link types: Ethernet (1), Linux cooked SLL (113), raw IPv4/IPv6 (101 / 228 / 229).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface PcapPacket {
  index: number
  /** seconds since epoch (float) */
  ts: number
  capturedLength: number
  originalLength: number
  linkType: number
  interfaceId: number
  decoded: DecodedPacket
}

export interface DecodedPacket {
  l3: "ipv4" | "ipv6" | "arp" | "other"
  l4: "tcp" | "udp" | "icmp" | "icmpv6" | "other" | null
  src: string | null
  dst: string | null
  srcPort: number | null
  dstPort: number | null
  etherType: number | null
  ipProto: number | null
  tcpFlags: number | null
  payloadLength: number
}

export interface PcapFile {
  format: "pcap" | "pcapng"
  linkTypes: number[]
  packets: PcapPacket[]
  warnings: string[]
}

const PCAP_MAGIC_US = 0xa1b2c3d4
const PCAP_MAGIC_NS = 0xa1b23c4d
const PCAPNG_SHB = 0x0a0d0d0a

export function sniffCapture(buf: Uint8Array): "pcap" | "pcapng" | null {
  if (buf.length < 4) return null
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const le = dv.getUint32(0, true)
  const be = dv.getUint32(0, false)
  if (be === PCAPNG_SHB) return "pcapng"
  if ([PCAP_MAGIC_US, PCAP_MAGIC_NS].includes(le) || [PCAP_MAGIC_US, PCAP_MAGIC_NS].includes(be)) return "pcap"
  return null
}

export function parseCapture(buf: Uint8Array): PcapFile {
  const fmt = sniffCapture(buf)
  if (fmt === "pcap") return parsePcap(buf)
  if (fmt === "pcapng") return parsePcapng(buf)
  throw new Error("not a pcap/pcapng capture (bad magic)")
}

function parsePcap(buf: Uint8Array): PcapFile {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const magicLe = dv.getUint32(0, true)
  const little = magicLe === PCAP_MAGIC_US || magicLe === PCAP_MAGIC_NS
  const magic = dv.getUint32(0, little)
  const nano = magic === PCAP_MAGIC_NS
  const linkType = dv.getUint32(20, little) & 0x0fffffff
  const packets: PcapPacket[] = []
  const warnings: string[] = []
  let off = 24
  while (off + 16 <= buf.length) {
    const sec = dv.getUint32(off, little)
    const frac = dv.getUint32(off + 4, little)
    const incl = dv.getUint32(off + 8, little)
    const orig = dv.getUint32(off + 12, little)
    off += 16
    if (off + incl > buf.length) {
      warnings.push(`truncated packet at offset ${off - 16}`)
      break
    }
    const data = buf.subarray(off, off + incl)
    off += incl
    packets.push({
      index: packets.length,
      ts: sec + frac / (nano ? 1e9 : 1e6),
      capturedLength: incl,
      originalLength: orig,
      linkType,
      interfaceId: 0,
      decoded: decodeFrame(data, linkType),
    })
  }
  return { format: "pcap", linkTypes: [linkType], packets, warnings }
}

interface NgIface {
  linkType: number
  tsResol: number // ticks per second
}

function parsePcapng(buf: Uint8Array): PcapFile {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let off = 0
  let little = true
  let ifaces: NgIface[] = []
  const packets: PcapPacket[] = []
  const warnings: string[] = []
  const linkTypes = new Set<number>()
  while (off + 12 <= buf.length) {
    let type = dv.getUint32(off, little)
    if (dv.getUint32(off, false) === PCAPNG_SHB) {
      const bom = dv.getUint32(off + 8, true)
      little = bom === 0x1a2b3c4d
      type = PCAPNG_SHB
      ifaces = []
    }
    const len = dv.getUint32(off + 4, little)
    if (len < 12 || off + len > buf.length) {
      warnings.push(`bad block length ${len} at ${off}`)
      break
    }
    const body = off + 8
    if (type === 1) {
      // Interface Description Block
      const linkType = dv.getUint16(body, little)
      let tsResol = 1e6
      // options start after linktype(2) reserved(2) snaplen(4)
      let o = body + 8
      const end = off + len - 4
      while (o + 4 <= end) {
        const code = dv.getUint16(o, little)
        const olen = dv.getUint16(o + 2, little)
        if (code === 0) break
        if (code === 9 && olen >= 1) {
          const v = buf[o + 4]
          tsResol = v & 0x80 ? 2 ** (v & 0x7f) : 10 ** (v & 0x7f)
        }
        o += 4 + ((olen + 3) & ~3)
      }
      ifaces.push({ linkType, tsResol })
      linkTypes.add(linkType)
    } else if (type === 6 || type === 2) {
      // Enhanced Packet Block (6) / obsolete Packet Block (2)
      const ifId = type === 6 ? dv.getUint32(body, little) : dv.getUint16(body, little)
      const hi = dv.getUint32(body + 4, little)
      const lo = dv.getUint32(body + 8, little)
      const incl = dv.getUint32(body + 12, little)
      const orig = dv.getUint32(body + 16, little)
      const iface = ifaces[ifId] ?? { linkType: 1, tsResol: 1e6 }
      if (!ifaces[ifId]) warnings.push(`packet references unknown interface ${ifId}`)
      const ticks = hi * 4294967296 + lo
      const start = body + 20
      const data = buf.subarray(start, Math.min(start + incl, off + len - 4))
      packets.push({
        index: packets.length,
        ts: ticks / iface.tsResol,
        capturedLength: incl,
        originalLength: orig,
        linkType: iface.linkType,
        interfaceId: ifId,
        decoded: decodeFrame(data, iface.linkType),
      })
    } else if (type === 3) {
      // Simple Packet Block: no timestamp
      const orig = dv.getUint32(body, little)
      const iface = ifaces[0] ?? { linkType: 1, tsResol: 1e6 }
      const data = buf.subarray(body + 4, off + len - 4)
      packets.push({
        index: packets.length,
        ts: NaN,
        capturedLength: data.length,
        originalLength: orig,
        linkType: iface.linkType,
        interfaceId: 0,
        decoded: decodeFrame(data, iface.linkType),
      })
    }
    off += len
  }
  return { format: "pcapng", linkTypes: [...linkTypes], packets, warnings }
}

function ipv4(b: Uint8Array, o: number): string {
  return `${b[o]}.${b[o + 1]}.${b[o + 2]}.${b[o + 3]}`
}

function ipv6(b: Uint8Array, o: number): string {
  const g: number[] = []
  for (let i = 0; i < 16; i += 2) g.push((b[o + i] << 8) | b[o + i + 1])
  // RFC 5952: compress the longest run (>=2) of zero groups
  let bestStart = -1
  let bestLen = 0
  for (let i = 0; i < 8; ) {
    if (g[i] !== 0) {
      i++
      continue
    }
    let j = i
    while (j < 8 && g[j] === 0) j++
    if (j - i > bestLen && j - i >= 2) {
      bestStart = i
      bestLen = j - i
    }
    i = j
  }
  const hex = g.map((x) => x.toString(16))
  if (bestStart < 0) return hex.join(":")
  return `${hex.slice(0, bestStart).join(":")}::${hex.slice(bestStart + bestLen).join(":")}`
}

const EMPTY: DecodedPacket = {
  l3: "other",
  l4: null,
  src: null,
  dst: null,
  srcPort: null,
  dstPort: null,
  etherType: null,
  ipProto: null,
  tcpFlags: null,
  payloadLength: 0,
}

export function decodeFrame(d: Uint8Array, linkType: number): DecodedPacket {
  try {
    if (linkType === 1) {
      if (d.length < 14) return { ...EMPTY }
      let et = (d[12] << 8) | d[13]
      let o = 14
      while ((et === 0x8100 || et === 0x88a8) && d.length >= o + 4) {
        et = (d[o + 2] << 8) | d[o + 3]
        o += 4
      }
      return decodeL3(d, o, et)
    }
    if (linkType === 113) {
      if (d.length < 16) return { ...EMPTY }
      return decodeL3(d, 16, (d[14] << 8) | d[15])
    }
    if (linkType === 101 || linkType === 228 || linkType === 229 || linkType === 12) {
      const v = d[0] >> 4
      return decodeL3(d, 0, v === 6 ? 0x86dd : 0x0800)
    }
  } catch {
    /* fall through */
  }
  return { ...EMPTY }
}

function decodeL3(d: Uint8Array, o: number, et: number): DecodedPacket {
  if (et === 0x0806) return { ...EMPTY, l3: "arp", etherType: et, payloadLength: d.length - o }
  if (et === 0x0800 && d.length >= o + 20) {
    const ihl = (d[o] & 0x0f) * 4
    const proto = d[o + 9]
    const totalLen = (d[o + 2] << 8) | d[o + 3]
    const base = { ...EMPTY, l3: "ipv4" as const, etherType: et, ipProto: proto, src: ipv4(d, o + 12), dst: ipv4(d, o + 16) }
    return decodeL4(d, o + ihl, proto, base, Math.max(0, Math.min(totalLen, d.length - o) - ihl))
  }
  if (et === 0x86dd && d.length >= o + 40) {
    const next = d[o + 6]
    const plen = (d[o + 4] << 8) | d[o + 5]
    const base = { ...EMPTY, l3: "ipv6" as const, etherType: et, ipProto: next, src: ipv6(d, o + 8), dst: ipv6(d, o + 24) }
    return decodeL4(d, o + 40, next, base, Math.min(plen, d.length - o - 40))
  }
  return { ...EMPTY, etherType: et, payloadLength: Math.max(0, d.length - o) }
}

function decodeL4(d: Uint8Array, o: number, proto: number, base: DecodedPacket, l4len: number): DecodedPacket {
  if (proto === 6 && d.length >= o + 20) {
    const off = (d[o + 12] >> 4) * 4
    return { ...base, l4: "tcp", srcPort: (d[o] << 8) | d[o + 1], dstPort: (d[o + 2] << 8) | d[o + 3], tcpFlags: d[o + 13], payloadLength: Math.max(0, l4len - off) }
  }
  if (proto === 17 && d.length >= o + 8) {
    return { ...base, l4: "udp", srcPort: (d[o] << 8) | d[o + 1], dstPort: (d[o + 2] << 8) | d[o + 3], payloadLength: Math.max(0, l4len - 8) }
  }
  if (proto === 1) return { ...base, l4: "icmp", payloadLength: l4len }
  if (proto === 58) return { ...base, l4: "icmpv6", payloadLength: l4len }
  return { ...base, l4: "other", payloadLength: l4len }
}

/** Well-known port → application label (port-based guess, labeled as such). */
export const PORT_LABELS: Record<number, string> = {
  20: "ftp-data", 21: "ftp", 22: "ssh", 23: "telnet", 25: "smtp", 53: "dns", 67: "dhcp", 68: "dhcp",
  80: "http", 110: "pop3", 123: "ntp", 137: "netbios-ns", 143: "imap", 161: "snmp", 443: "https",
  514: "syslog", 853: "dns-over-tls", 1900: "ssdp", 3389: "rdp", 5353: "mdns", 8080: "http-alt",
}
