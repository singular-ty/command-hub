/**
 * EchoPulse analysis stages: ingest → normalize → analyze → features → events.
 * Every number in `features` is computed from the artifact bytes. Classification
 * labels come from explicit rules (method named); confidence stays null unless computed.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash, randomUUID } from "node:crypto"
import {
  bandEnergy,
  detectOutliers,
  findPeaks,
  median,
  rms,
  spectralCentroid,
  spectralFlatness,
  spectrogramReal,
  summarize,
  welchComplex,
  welchReal,
  type Spectrum,
} from "./dsp"
import { PORT_LABELS, parseCapture, sniffCapture, type PcapPacket } from "./ingest/pcap"
import { isWav, parseWav } from "./ingest/wav"
import { decodeIq, parseSigmfMeta, type IqDatatype, type SigmfMeta } from "./ingest/iq"
import { parseTelemetry } from "./ingest/telemetry"
import { parseLogs } from "./ingest/logs"
import {
  PARSER_VERSION,
  type Anomaly,
  type ArtifactKind,
  type ArtifactProvenance,
  type EchoPulseEvent,
  type NormalizedRecord,
  type SignalDomain,
} from "./types"

export interface AnalyzeInput {
  bytes: Uint8Array
  filename: string
  /** URL / path / "operator-upload"; null when unknown */
  source?: string | null
  kind?: ArtifactKind
  nodeId?: string
  artifactId?: string
  /** SigMF metadata JSON text (required for .sigmf-data) */
  sigmfMeta?: string
  /** raw IQ declaration when no SigMF meta exists */
  rawIq?: { datatype: IqDatatype; sampleRate: number; centerHz?: number | null }
  /** treat a 2-channel WAV as I/Q */
  wavIsIq?: boolean
  logYear?: number
  /** telemetry: numeric columns to run anomaly detection on (default: all numeric except lat/lon) */
  metricColumns?: string[]
  now?: () => Date
}

export interface EchoPulseResult {
  provenance: ArtifactProvenance
  domain: SignalDomain
  record: NormalizedRecord
  features: Record<string, unknown>
  anomalies: Anomaly[]
  events: EchoPulseEvent[]
  warnings: string[]
}

export function sha256Hex(b: Uint8Array): string {
  return createHash("sha256").update(b).digest("hex")
}

export function detectKind(filename: string, bytes: Uint8Array): ArtifactKind {
  const f = filename.toLowerCase()
  const cap = sniffCapture(bytes)
  if (cap) return cap
  if (isWav(bytes)) return "wav"
  if (f.endsWith(".sigmf-data")) return "sigmf"
  if (/\.(iq|cfile|cs16|cu8|raw)$/.test(f)) return "iq-raw"
  if (f.endsWith(".csv")) return "csv"
  if (f.endsWith(".json") || f.endsWith(".geojson")) return "json"
  if (/\.(log|txt)$/.test(f)) return "log"
  throw new Error(`cannot determine artifact kind for ${filename}`)
}

const DTMF_LOW = [697, 770, 852, 941]
const DTMF_HIGH = [1209, 1336, 1477, 1633]
const DTMF_KEYS = ["123A", "456B", "789C", "*0#D"]

/** Rule: two strongest tones each within 1.5% of a DTMF row/column frequency. */
export function classifyDtmf(peaks: { frequencyHz: number }[]): string | null {
  const top = peaks.slice(0, 2).map((p) => p.frequencyHz)
  if (top.length < 2) return null
  const near = (f: number, set: number[]) => set.findIndex((t) => Math.abs(f - t) / t <= 0.015)
  const [a, b] = top.sort((x, y) => x - y)
  const r = near(a, DTMF_LOW)
  const c = near(b, DTMF_HIGH)
  return r >= 0 && c >= 0 ? DTMF_KEYS[r][c] : null
}

function round(n: number, d = 3): number {
  return Number.isFinite(n) ? Number(n.toFixed(d)) : n
}

function peaksOut(spec: Spectrum, count: number, sepHz: number) {
  return findPeaks(spec, count, sepHz).map((p) => ({ frequencyHz: round(p.frequencyHz, 2), powerDb: round(10 * Math.log10(p.power + 1e-300), 2) }))
}

/** Bandwidth containing `frac` of total power, centered on the power-weighted median. */
function occupiedBandwidth(spec: Spectrum, frac = 0.99): number {
  const total = spec.power.reduce((a, b) => a + b, 0)
  if (total <= 0) return 0
  const tail = ((1 - frac) / 2) * total
  let acc = 0
  let lo = 0
  for (let k = 0; k < spec.power.length; k++) {
    acc += spec.power[k]
    if (acc >= tail) {
      lo = k
      break
    }
  }
  acc = 0
  let hi = spec.power.length - 1
  for (let k = spec.power.length - 1; k >= 0; k--) {
    acc += spec.power[k]
    if (acc >= tail) {
      hi = k
      break
    }
  }
  return (hi - lo + 1) * spec.binHz
}

function analyzeNetwork(bytes: Uint8Array) {
  const cap = parseCapture(bytes)
  const pk = cap.packets
  const times = pk.map((p) => p.ts).filter((t) => Number.isFinite(t))
  const first = times.length ? Math.min(...times) : null
  const last = times.length ? Math.max(...times) : null
  const l3: Record<string, number> = {}
  const l4: Record<string, number> = {}
  const app: Record<string, number> = {}
  const flows = new Map<string, { src: string; dst: string; proto: string; srcPort: number | null; dstPort: number | null; packets: number; bytes: number; first: number; last: number }>()
  for (const p of pk) {
    const d = p.decoded
    l3[d.l3] = (l3[d.l3] ?? 0) + 1
    if (d.l4) l4[d.l4] = (l4[d.l4] ?? 0) + 1
    const port = d.dstPort != null && PORT_LABELS[d.dstPort] ? d.dstPort : d.srcPort != null && PORT_LABELS[d.srcPort] ? d.srcPort : null
    if (port != null) app[PORT_LABELS[port]] = (app[PORT_LABELS[port]] ?? 0) + 1
    if (d.src && d.dst) {
      const key = `${d.l4}|${d.src}|${d.srcPort}|${d.dst}|${d.dstPort}`
      const f = flows.get(key) ?? { src: d.src, dst: d.dst, proto: d.l4 ?? "other", srcPort: d.srcPort, dstPort: d.dstPort, packets: 0, bytes: 0, first: p.ts, last: p.ts }
      f.packets++
      f.bytes += p.originalLength
      f.last = p.ts
      flows.set(key, f)
    }
  }
  const sizes = pk.map((p) => p.originalLength)
  let outOfOrder = 0
  for (let i = 1; i < pk.length; i++) if (pk[i].ts < pk[i - 1].ts) outOfOrder++
  const iat: number[] = []
  for (let i = 1; i < pk.length; i++) if (Number.isFinite(pk[i].ts) && Number.isFinite(pk[i - 1].ts)) iat.push(pk[i].ts - pk[i - 1].ts)
  const sizeOut = detectOutliers(sizes)
  const iatOut = detectOutliers(iat)
  const anomalies: Anomaly[] = [
    ...sizeOut.hits.map((h) => ({ index: h.index, metric: "packet.originalLength", value: h.value, score: h.score, method: sizeOut.method, threshold: sizeOut.threshold, timestamp: tsIso(pk[h.index]) })),
    ...iatOut.hits.map((h) => ({ index: h.index + 1, metric: "packet.interArrivalSeconds", value: round(h.value, 6), score: h.score, method: iatOut.method, threshold: iatOut.threshold, timestamp: tsIso(pk[h.index + 1]) })),
  ]
  const flowList = [...flows.values()].sort((a, b) => b.packets - a.packets)
  const dominantProto = Object.entries(app).sort((a, b) => b[1] - a[1])[0]?.[0] ?? Object.entries(l4).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  return {
    timestamp: first != null ? new Date(first * 1000).toISOString() : null,
    protocol: dominantProto,
    features: {
      format: cap.format,
      linkTypes: cap.linkTypes,
      packetCount: pk.length,
      totalBytes: sizes.reduce((a, b) => a + b, 0),
      durationSeconds: first != null && last != null ? round(last - first, 6) : null,
      firstPacketAt: first != null ? new Date(first * 1000).toISOString() : null,
      lastPacketAt: last != null ? new Date(last * 1000).toISOString() : null,
      l3Counts: l3,
      l4Counts: l4,
      applicationByPort: app,
      applicationLabelMethod: "well-known-port-table",
      packetSize: summarize(sizes),
      interArrivalSeconds: summarize(iat),
      outOfOrderTimestamps: outOfOrder,
      flowCount: flowList.length,
      topFlows: flowList.slice(0, 10).map((f) => ({ ...f, first: new Date(f.first * 1000).toISOString(), last: new Date(f.last * 1000).toISOString() })),
      warnings: cap.warnings,
    },
    anomalies,
  }
}

function tsIso(p: PcapPacket | undefined): string | null {
  return p && Number.isFinite(p.ts) ? new Date(p.ts * 1000).toISOString() : null
}

const AUDIO_BANDS = [
  { label: "sub-bass 20-60Hz", loHz: 20, hiHz: 60 },
  { label: "bass 60-250Hz", loHz: 60, hiHz: 250 },
  { label: "low-mid 250-500Hz", loHz: 250, hiHz: 500 },
  { label: "mid 500-2kHz", loHz: 500, hiHz: 2000 },
  { label: "high-mid 2-4kHz", loHz: 2000, hiHz: 4000 },
  { label: "presence 4-6kHz", loHz: 4000, hiHz: 6000 },
  { label: "brilliance 6-20kHz", loHz: 6000, hiHz: 20000 },
]

function analyzeRealSignal(x: Float64Array, fs: number) {
  const spec = welchReal(x, fs, 8192)
  const peaks = peaksOut(spec, 6, 30)
  const sg = spectrogramReal(x, fs, 1024, 512)
  const energyOut = detectOutliers(sg.frameEnergy)
  const anomalies: Anomaly[] = energyOut.hits.map((h) => ({
    index: h.index,
    metric: "spectrogram.frameEnergy",
    value: round(h.value, 6),
    score: h.score,
    method: energyOut.method,
    threshold: energyOut.threshold,
  }))
  const dtmf = classifyDtmf(peaks)
  const totalPower = spec.power.reduce((a, b) => a + b, 0)
  let twoTone = 0
  if (dtmf) {
    for (const p of peaks.slice(0, 2)) {
      for (let k = 0; k < spec.freqs.length; k++) if (Math.abs(spec.freqs[k] - p.frequencyHz) <= 2 * spec.binHz) twoTone += spec.power[k]
    }
  }
  return {
    spec,
    features: {
      sampleRate: fs,
      samples: x.length,
      durationSeconds: round(x.length / fs, 6),
      rms: round(rms(x), 6),
      fft: { method: "welch-hann-50pct", nfft: spec.nfft, segments: spec.segments, binHz: round(spec.binHz, 4) },
      peaks,
      dominantFrequencyHz: peaks[0]?.frequencyHz ?? null,
      spectralCentroidHz: round(spectralCentroid(spec), 2),
      spectralFlatness: round(spectralFlatness(spec), 6),
      bandEnergy: bandEnergy(spec, AUDIO_BANDS.filter((b) => b.loHz < fs / 2)).map((b) => ({ ...b, fraction: round(b.fraction, 6) })),
      spectrogram: { frames: sg.frames, bins: sg.bins, hopSeconds: round(sg.hopSeconds, 6), binHz: round(sg.binHz, 3), frameEnergyMedian: round(median(sg.frameEnergy), 6) },
      dtmf: dtmf ? { key: dtmf, method: "two-peak-rule-1.5pct", twoToneEnergyFraction: totalPower > 0 ? round(twoTone / totalPower, 4) : null } : null,
    },
    spectrogram: sg,
    anomalies,
    label: dtmf ? `dtmf:${dtmf}` : "unknown",
    labelMethod: dtmf ? "dtmf-two-peak-rule" : null,
  }
}

function analyzeIq(i: Float64Array, q: Float64Array, fs: number, centerHz: number | null) {
  const spec = welchComplex(i, q, fs, centerHz, 4096)
  const peaks = peaksOut(spec, 5, fs / 200)
  const powerDb = Array.from(spec.power, (p) => 10 * Math.log10(p + 1e-300))
  const floor = median(powerDb)
  // block power over time (1024-sample blocks) for burst / anomaly timing
  const block = 1024
  const blockPower: number[] = []
  for (let s = 0; s + block <= i.length; s += block) {
    let e = 0
    for (let k = s; k < s + block; k++) e += i[k] * i[k] + q[k] * q[k]
    blockPower.push(e / block)
  }
  const bo = detectOutliers(blockPower)
  return {
    features: {
      sampleRate: fs,
      samples: i.length,
      durationSeconds: round(i.length / fs, 6),
      centerFrequencyHz: centerHz,
      fft: { method: "welch-hann-50pct-complex", nfft: spec.nfft, segments: spec.segments, binHz: round(spec.binHz, 4) },
      peaks: peaks.map((p) => ({ ...p, snrDb: round(p.powerDb - floor, 2) })),
      noiseFloorDb: round(floor, 2),
      occupiedBandwidth99Hz: round(occupiedBandwidth(spec, 0.99), 1),
      meanPower: round(blockPower.reduce((a, b) => a + b, 0) / Math.max(1, blockPower.length), 9),
      blockPower: { blockSamples: block, blocks: blockPower.length, ...summarize(blockPower) },
      frequencyReference: centerHz == null ? "offset-from-0Hz (no center frequency in metadata)" : "absolute (center + offset)",
    },
    anomalies: bo.hits.map((h) => ({ index: h.index, metric: "iq.blockPower", value: round(h.value, 9), score: h.score, method: bo.method, threshold: bo.threshold })) as Anomaly[],
  }
}

export function analyzeArtifact(input: AnalyzeInput): EchoPulseResult {
  const now = input.now ?? (() => new Date())
  const kind = input.kind ?? detectKind(input.filename, input.bytes)
  const provenance: ArtifactProvenance = {
    artifactId: input.artifactId ?? `ep-art-${randomUUID()}`,
    filename: input.filename,
    kind,
    sha256: sha256Hex(input.bytes),
    bytes: input.bytes.byteLength,
    ingestedAt: now().toISOString(),
    source: input.source ?? null,
    parserVersion: PARSER_VERSION,
  }
  const warnings: string[] = []
  let domain: SignalDomain
  let timestamp: string | null = null
  let frequencyHz: number | null = null
  let protocol: string | null = null
  let channel: string | null = null
  let sourceId: string | null = null
  let location: NormalizedRecord["location"] = null
  let features: Record<string, unknown> = {}
  let anomalies: Anomaly[] = []
  let label = "unknown"
  let labelMethod: string | null = null
  const rowLocations: Array<{ index: number; lat: number; lon: number; ts: string | null; source: string | null }> = []

  if (kind === "pcap" || kind === "pcapng") {
    domain = "network"
    const r = analyzeNetwork(input.bytes)
    timestamp = r.timestamp
    protocol = r.protocol
    features = r.features
    anomalies = r.anomalies
  } else if (kind === "wav") {
    const w = parseWav(input.bytes)
    if (input.wavIsIq && w.channels === 2) {
      domain = "rf"
      const r = analyzeIq(w.channelData[0], w.channelData[1], w.sampleRate, input.rawIq?.centerHz ?? null)
      features = { container: "wav-iq", ...r.features }
      anomalies = r.anomalies
      frequencyHz = input.rawIq?.centerHz ?? null
    } else {
      domain = "audio"
      const r = analyzeRealSignal(w.mono, w.sampleRate)
      features = { container: "wav", channels: w.channels, bitsPerSample: w.bitsPerSample, ...r.features }
      anomalies = r.anomalies
      label = r.label
      labelMethod = r.labelMethod
      frequencyHz = (r.features.dominantFrequencyHz as number | null) ?? null
      channel = w.channels === 1 ? "mono" : `${w.channels}ch-mixdown`
    }
  } else if (kind === "sigmf" || kind === "iq-raw") {
    domain = "rf"
    let meta: SigmfMeta | null = null
    if (kind === "sigmf") {
      if (!input.sigmfMeta) throw new Error("SigMF data requires its .sigmf-meta")
      meta = parseSigmfMeta(input.sigmfMeta)
    } else if (!input.rawIq) throw new Error("raw IQ requires a declared datatype and sample rate")
    const datatype = meta?.datatype ?? input.rawIq!.datatype
    const fs = meta?.sampleRate ?? input.rawIq!.sampleRate
    const center = meta ? meta.centerHz : input.rawIq?.centerHz ?? null
    const iq = decodeIq(input.bytes, datatype, fs, center)
    const r = analyzeIq(iq.i, iq.q, fs, center)
    features = { container: kind, datatype, description: meta?.description ?? null, recorder: meta?.recorder ?? null, ...r.features }
    anomalies = r.anomalies
    frequencyHz = center
    timestamp = meta?.datetime ? new Date(/Z|[+-]\d\d:?\d\d$/.test(meta.datetime) ? meta.datetime : `${meta.datetime}Z`).toISOString() : null
    if (meta?.datetime && !/Z|[+-]\d\d:?\d\d$/.test(meta.datetime)) warnings.push("SigMF datetime has no zone; read as UTC per SigMF spec")
    if (meta?.location) location = { ...meta.location, origin: "sigmf-meta" }
    channel = center != null ? `${round(center / 1e6, 6)}MHz` : null
  } else if (kind === "csv" || kind === "json") {
    domain = "telemetry"
    const t = parseTelemetry(new TextDecoder().decode(input.bytes), kind)
    warnings.push(...t.warnings)
    const cols: Record<string, unknown> = {}
    const metricCols = input.metricColumns ?? t.numericColumns.filter((c) => c !== t.latColumn && c !== t.lonColumn)
    for (const c of t.numericColumns) {
      const vals = t.rows.map((r) => (r[c] === "" ? NaN : Number(r[c])))
      cols[c] = summarize(vals)
      if (!metricCols.includes(c)) continue
      const o = detectOutliers(vals)
      for (const h of o.hits) anomalies.push({ index: h.index, metric: c, value: h.value, score: h.score, method: o.method, threshold: o.threshold, timestamp: t.timestamps[h.index] })
    }
    const tsSorted = t.timestamps.filter((x): x is string => Boolean(x)).sort()
    timestamp = tsSorted[0] ?? null
    if (t.latColumn && t.lonColumn) {
      t.rows.forEach((r, idx) => {
        const lat = Number(r[t.latColumn!])
        const lon = Number(r[t.lonColumn!])
        if (r[t.latColumn!] !== "" && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
          rowLocations.push({ index: idx, lat, lon, ts: t.timestamps[idx], source: t.sourceColumn ? r[t.sourceColumn] : null })
      })
    }
    features = {
      rows: t.rows.length,
      columns: t.columns,
      timestampColumn: t.timestampColumn,
      locationColumns: t.latColumn && t.lonColumn ? [t.latColumn, t.lonColumn] : null,
      rowsWithLocation: rowLocations.length,
      observationPoints: rowLocations.slice(0, 500).map((r) => ({ row: r.index + 1, lat: r.lat, lon: r.lon, timestamp: r.ts, sourceId: r.source, origin: "data-column" })),
      firstTimestamp: tsSorted[0] ?? null,
      lastTimestamp: tsSorted[tsSorted.length - 1] ?? null,
      numericColumns: cols,
      anomalyColumns: metricCols,
    }
  } else {
    domain = "log"
    const { lines, tzAssumed } = parseLogs(new TextDecoder().decode(input.bytes), { assumeYear: input.logYear })
    if (tzAssumed) warnings.push("log timestamps carry no zone; recorded as written (UTC wall-clock)")
    const levels: Record<string, number> = {}
    const templates = new Map<string, number>()
    const perMinute = new Map<string, number>()
    for (const l of lines) {
      levels[l.level ?? "none"] = (levels[l.level ?? "none"] ?? 0) + 1
      const tpl = l.message.replace(/\b0x[0-9a-f]+\b/gi, "<hex>").replace(/\d+/g, "<n>").slice(0, 160)
      templates.set(tpl, (templates.get(tpl) ?? 0) + 1)
      if (l.timestamp) perMinute.set(l.timestamp.slice(0, 16), (perMinute.get(l.timestamp.slice(0, 16)) ?? 0) + 1)
    }
    const minutes = [...perMinute.keys()].sort()
    const counts = minutes.map((m) => perMinute.get(m)!)
    const o = detectOutliers(counts)
    anomalies = o.hits.map((h) => ({ index: h.index, metric: "log.linesPerMinute", value: h.value, score: h.score, method: o.method, threshold: o.threshold, timestamp: `${minutes[h.index]}:00.000Z` }))
    const ts = lines.map((l) => l.timestamp).filter((x): x is string => Boolean(x)).sort()
    timestamp = ts[0] ?? null
    features = {
      lines: lines.length,
      linesWithTimestamp: ts.length,
      firstTimestamp: ts[0] ?? null,
      lastTimestamp: ts[ts.length - 1] ?? null,
      levelCounts: levels,
      distinctTemplates: templates.size,
      topTemplates: [...templates.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([template, count]) => ({ template, count })),
      linesPerMinute: summarize(counts),
    }
    protocol = "text-log"
  }

  const record: NormalizedRecord = { timestamp, sourceId, domain, channel, frequencyHz, protocol, location, provenance }
  const nodeId = input.nodeId ?? "local"
  const prov = { artifactId: provenance.artifactId, sha256: provenance.sha256, filename: provenance.filename, source: provenance.source, parserVersion: PARSER_VERSION }
  const base = (type: EchoPulseEvent["type"]): Omit<EchoPulseEvent, "features" | "classification"> => ({
    type,
    eventId: `ep-${randomUUID()}`,
    timestamp: timestamp ?? provenance.ingestedAt,
    source: { nodeId, sourceId },
    signal: { domain, frequencyHz, protocol, channel },
    location,
    evidence: "OBSERVED",
    provenance: prov,
    hold: "HOLD_VYRNA_UNSYNC",
    lattice_sync: false,
  })
  const events: EchoPulseEvent[] = [
    {
      ...base("echopulse.signal.observed"),
      features: { ...features, timestampOrigin: timestamp ? "artifact" : "ingest-time" },
      classification: { label, confidence: null, method: labelMethod },
    },
  ]
  anomalies.sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
  for (const a of anomalies.slice(0, 50)) {
    const loc = rowLocations.find((r) => r.index === a.index)
    events.push({
      ...base("echopulse.anomaly.observed"),
      timestamp: a.timestamp ?? timestamp ?? provenance.ingestedAt,
      source: { nodeId, sourceId: loc?.source ?? sourceId },
      location: loc ? { lat: loc.lat, lon: loc.lon, origin: "data-column" } : location,
      features: { anomaly: a },
      classification: { label: "statistical-outlier", confidence: null, method: a.method },
    })
  }
  if (anomalies.length > 50) warnings.push(`${anomalies.length - 50} further anomalies not emitted as events (cap 50)`)
  return { provenance, domain, record, features, anomalies, events, warnings }
}
