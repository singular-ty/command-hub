/**
 * Frequency bands = named PRIORITY BANDS for the constellation dispatch scheduler.
 * TS port of ty.brain.FrequencyPulseScheduler (Kotlin canonical, parity-tested).
 *
 * 963 / 594 / 109 / 108 Hz are S3v3n's naming labels. They are NOT measured, NOT played, NOT an
 * authentication factor and NOT a consciousness claim. What is real: integer weights + smooth
 * weighted round-robin (nginx SWRR): in any window of sum(weights) picks each non-empty band gets
 * exactly `weight` slots, higher bands first, no band starves. Dispatch counts + waits are measured.
 */
export type BandId = "HZ_963" | "HZ_594" | "HZ_109" | "HZ_108"

export const BANDS: ReadonlyArray<{ id: BandId; hz: number; weight: number; role: string }> = [
  { id: "HZ_963", hz: 963, weight: 8, role: "control: abort / return-to-self / operator-critical" },
  { id: "HZ_594", hz: 594, weight: 5, role: "primary: constellation work nodes (default)" },
  { id: "HZ_109", hz: 109, weight: 3, role: "support: recall / enrichment / checks" },
  { id: "HZ_108", hz: 108, weight: 2, role: "background: learning write-back / housekeeping" },
]

export function parseBand(s: string | number | null | undefined): BandId {
  if (s === null || s === undefined || String(s).trim() === "") return "HZ_594"
  const t = String(s).trim().toUpperCase().replace(/^HZ_/, "").replace(/HZ$/, "").trim()
  return (BANDS.find((b) => b.id === `HZ_${t}` || String(b.hz) === t)?.id ?? "HZ_594") as BandId
}

export type BandStats = { band: BandId; hz: number; weight: number; queued: number; enqueued: number; dispatched: number; avgWaitMs: number }

export class FrequencyPulseScheduler<T> {
  private q = new Map<BandId, Array<{ v: T; at: number }>>()
  private cur = new Map<BandId, number>()
  private enq = new Map<BandId, number>()
  private disp = new Map<BandId, number>()
  private wait = new Map<BandId, number>()
  constructor(
    private weights: Partial<Record<BandId, number>> = {},
    private clock: () => number = () => performance.now(),
  ) {
    for (const b of BANDS) {
      this.q.set(b.id, [])
      this.cur.set(b.id, 0)
      this.enq.set(b.id, 0)
      this.disp.set(b.id, 0)
      this.wait.set(b.id, 0)
    }
  }
  private w(id: BandId) {
    return Math.max(1, Math.floor(this.weights[id] ?? BANDS.find((b) => b.id === id)!.weight))
  }
  enqueue(v: T, band: BandId = "HZ_594") {
    this.q.get(band)!.push({ v, at: this.clock() })
    this.enq.set(band, this.enq.get(band)! + 1)
  }
  next(): [BandId, T] | null {
    const live = BANDS.filter((b) => this.q.get(b.id)!.length > 0)
    if (!live.length) return null
    const total = live.reduce((s, b) => s + this.w(b.id), 0)
    let best: (typeof BANDS)[number] | null = null
    for (const b of live) {
      this.cur.set(b.id, this.cur.get(b.id)! + this.w(b.id))
      if (!best || this.cur.get(b.id)! > this.cur.get(best.id)! || (this.cur.get(b.id) === this.cur.get(best.id) && b.hz > best.hz)) best = b
    }
    const id = best!.id
    this.cur.set(id, this.cur.get(id)! - total)
    const item = this.q.get(id)!.shift()!
    this.disp.set(id, this.disp.get(id)! + 1)
    this.wait.set(id, this.wait.get(id)! + (this.clock() - item.at))
    return [id, item.v]
  }
  purge(pred: (v: T) => boolean): number {
    let n = 0
    for (const [k, arr] of this.q) {
      const keep = arr.filter((i) => !pred(i.v))
      n += arr.length - keep.length
      this.q.set(k, keep)
    }
    return n
  }
  size() {
    let n = 0
    for (const a of this.q.values()) n += a.length
    return n
  }
  stats(): BandStats[] {
    return BANDS.map((b) => {
      const d = this.disp.get(b.id)!
      return { band: b.id, hz: b.hz, weight: this.w(b.id), queued: this.q.get(b.id)!.length, enqueued: this.enq.get(b.id)!, dispatched: d, avgWaitMs: d ? this.wait.get(b.id)! / d : 0 }
    })
  }
  /** Deterministic pick order with every band saturated (parity with the Kotlin --sched-fixture). */
  static saturatedOrder(picks: number): number[] {
    const s = new FrequencyPulseScheduler<number>({}, () => 0)
    for (const b of BANDS) for (let i = 0; i < picks; i++) s.enqueue(i, b.id)
    return Array.from({ length: picks }, () => {
      const id = s.next()![0]
      return BANDS.find((b) => b.id === id)!.hz
    })
  }
}
