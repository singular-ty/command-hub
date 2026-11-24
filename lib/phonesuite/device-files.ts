/**
 * Pure helpers for the Phone Suite Files + Logcat panels. Shared by the API routes (server)
 * and the PhoneSuite UI (client). No I/O here — everything is derived from real adb output.
 */

export interface DeviceFileEntry {
  name: string
  type: "dir" | "file" | "link" | "other"
  size: number | null
  permissions: string
  owner: string
  group: string
  modified: string
  linkTarget?: string
}

const TOYBOX_LS = /^([dlcbps-][rwxsStT-]{9}[.+@]?)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(.+)$/
const LEGACY_LS = /^([dlcbps-][rwxsStT-]{9})\s+(\S+)\s+(\S+)\s+(?:(\d+)\s+)?(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(.+)$/

function kind(perm: string): DeviceFileEntry["type"] {
  if (perm[0] === "d") return "dir"
  if (perm[0] === "l") return "link"
  if (perm[0] === "-") return "file"
  return "other"
}

function splitLink(rest: string, type: DeviceFileEntry["type"]): { name: string; linkTarget?: string } {
  if (type === "link") {
    const i = rest.indexOf(" -> ")
    if (i > 0) return { name: rest.slice(0, i), linkTarget: rest.slice(i + 4) }
  }
  return { name: rest }
}

/** Parse `ls -la` output from Android toybox (or legacy toolbox). Skips `.`/`..`/`total`. */
export function parseLsLa(raw: string): DeviceFileEntry[] {
  const out: DeviceFileEntry[] = []
  for (const line of raw.split("\n")) {
    const l = line.replace(/\r$/, "").trimEnd()
    if (!l || l.startsWith("total ")) continue
    let m = TOYBOX_LS.exec(l)
    if (m) {
      const type = kind(m[1])
      const { name, linkTarget } = splitLink(m[7], type)
      if (name === "." || name === "..") continue
      out.push({ name, type, size: Number(m[5]), permissions: m[1], owner: m[3], group: m[4], modified: m[6].replace(/\s+/, " "), linkTarget })
      continue
    }
    m = LEGACY_LS.exec(l)
    if (m) {
      const type = kind(m[1])
      const { name, linkTarget } = splitLink(m[6], type)
      if (name === "." || name === "..") continue
      out.push({ name, type, size: m[4] ? Number(m[4]) : null, permissions: m[1], owner: m[2], group: m[3], modified: m[5].replace(/\s+/, " "), linkTarget })
    }
  }
  return out.sort((a, b) => (a.type === "dir" ? 0 : 1) - (b.type === "dir" ? 0 : 1) || a.name.localeCompare(b.name))
}

/** Join an absolute device dir with a child name (no traversal). */
export function joinDevicePath(dir: string, name: string): string {
  if (!name || name === "." || name === ".." || name.includes("/")) throw new Error("invalid entry name")
  return `${dir.replace(/\/+$/, "") || ""}/${name}`
}

export function parentDevicePath(dir: string): string {
  const trimmed = dir.replace(/\/+$/, "")
  const i = trimmed.lastIndexOf("/")
  return i <= 0 ? "/" : trimmed.slice(0, i)
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—"
  if (n < 1024) return `${n} B`
  const units = ["KB", "MB", "GB", "TB"]
  let v = n / 1024
  let u = 0
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024
    u++
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[u]}`
}

/** Priority letter of a `logcat -v time` line ("11-24 01:02:03.456 W/Tag( 123): msg"). */
export function logLevelOf(line: string): "V" | "D" | "I" | "W" | "E" | "F" | null {
  const m = /^\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3}\s+([VDIWEF])\//.exec(line)
  return m ? (m[1] as "V" | "D" | "I" | "W" | "E" | "F") : null
}

/** Client-side substring filter (case-insensitive) over already-fetched logcat lines. */
export function filterLogLines(lines: readonly string[], search: string): string[] {
  const q = search.trim().toLowerCase()
  if (!q) return [...lines]
  return lines.filter((l) => l.toLowerCase().includes(q))
}
