/** Split an NDJSON stream buffer into parsed events + the unfinished tail. Garbled lines are skipped. */
export function parseNdjsonChunk(buf: string): { events: Array<Record<string, unknown>>; rest: string } {
  const events: Array<Record<string, unknown>> = []
  let rest = buf
  let i: number
  while ((i = rest.indexOf("\n")) >= 0) {
    const line = rest.slice(0, i).trim()
    rest = rest.slice(i + 1)
    if (!line) continue
    try {
      events.push(JSON.parse(line))
    } catch {
      /* partial/garbled line: skip */
    }
  }
  return { events, rest }
}
