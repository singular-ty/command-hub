/**
 * SHDL event log — in-memory, bounded, ordered. Every SHDL module writes here so the
 * /shdl page and /api/shdl show one timeline. Not persisted (restart clears it).
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type ShdlModule = "C3L" | "SIGMA_C2L" | "HAM6" | "FDCE" | "ENGINE"

export type ShdlEvent = {
  seq: number
  atMs: number
  module: ShdlModule
  type: string
  data: Record<string, unknown>
}

export class ShdlEventLog {
  private items: ShdlEvent[] = []
  private seq = 0
  constructor(
    readonly cap = 500,
    private now: () => number = Date.now,
  ) {}

  emit(module: ShdlModule, type: string, data: Record<string, unknown> = {}): ShdlEvent {
    const ev: ShdlEvent = { seq: ++this.seq, atMs: this.now(), module, type, data }
    this.items.push(ev)
    if (this.items.length > this.cap) this.items.splice(0, this.items.length - this.cap)
    return ev
  }

  recent(n = 100, module?: ShdlModule): ShdlEvent[] {
    const src = module ? this.items.filter((e) => e.module === module) : this.items
    return src.slice(-n).reverse()
  }

  count(): number {
    return this.seq
  }
}
