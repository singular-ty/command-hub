/**
 * Normalize a real iKy task result (list of single-key objects) into a view model the hub
 * renders in its own Ghostlight style. Pure function: it only reshapes what iKy returned;
 * it never fills gaps with invented values (missing → empty arrays / null).
 *
 * iKy result shape (observed, upstream f223ad5): [{module},{param},{validation},{raw},
 * {graphic:[{<group>:[...]}]},{profile:[...]},{timeline:[...]},{tasks:[...]}]
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface IkyNode {
  id: string
  title: string
  subtitle: string
  icon: string | null
  picture: string | null
}
export interface IkyNodeGroup {
  key: string
  nodes: IkyNode[]
}
export interface IkyTable {
  key: string
  columns: string[]
  rows: Array<Record<string, string>>
}
export interface IkyCalendar {
  key: string
  cells: Array<{ date: string; level: number }>
}
export interface IkyTimelineItem {
  date: string
  action: string
  icon: string | null
}
export interface IkyProfile {
  names: string[]
  emails: string[]
  usernames: string[]
  photos: Array<{ url: string; title: string }>
  social: Array<{ name: string; url: string | null; username: string | null }>
  presence: Array<{ name: string; metrics: Array<{ name: string; value: string }> }>
}
export interface IkyView {
  module: string | null
  param: string | null
  validation: string | null
  messages: Array<{ status: string; reason: string }>
  groups: IkyNodeGroup[]
  tables: IkyTable[]
  calendars: IkyCalendar[]
  timeline: IkyTimelineItem[]
  profile: IkyProfile
  hasData: boolean
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v)

function str(v: unknown): string {
  if (v === null || v === undefined) return ""
  if (typeof v === "string") return v
  if (typeof v === "number" || typeof v === "boolean") return String(v)
  if (isObj(v)) {
    return Object.entries(v)
      .map(([k, x]) => `${k}: ${str(x)}`)
      .join(", ")
  }
  if (Array.isArray(v)) return v.map(str).join(", ")
  return ""
}

function pick(list: unknown[], key: string): unknown {
  for (const item of list) if (isObj(item) && key in item) return item[key]
  return undefined
}

function asNodes(arr: unknown[]): IkyNode[] | null {
  if (!arr.length || !arr.every((x) => isObj(x) && "name-node" in x)) return null
  return (arr as Obj[]).map((x) => ({
    id: str(x["name-node"]),
    title: str(x.title) || str(x["name-node"]),
    subtitle: str(x.subtitle),
    icon: typeof x.icon === "string" ? x.icon : null,
    picture: typeof x.picture === "string" && /^https?:\/\//.test(x.picture) ? x.picture : null,
  }))
}

function asCalendar(arr: unknown[]): IkyCalendar["cells"] | null {
  if (!arr.length || !arr.every((x) => isObj(x) && typeof x.date === "string" && typeof x.level === "number")) return null
  return (arr as Obj[]).map((x) => ({ date: x.date as string, level: x.level as number }))
}

function asTable(key: string, arr: unknown[]): IkyTable | null {
  const objs = arr.filter(isObj)
  if (!objs.length) return null
  const columns: string[] = []
  for (const o of objs) for (const k of Object.keys(o)) if (!columns.includes(k)) columns.push(k)
  return { key, columns, rows: objs.map((o) => Object.fromEntries(columns.map((c) => [c, str(o[c])]))) }
}

function treeToTable(key: string, v: Obj): IkyTable | null {
  if (!Array.isArray(v.children)) return null
  return asTable(key, v.children as unknown[])
}

function emptyProfile(): IkyProfile {
  return { names: [], emails: [], usernames: [], photos: [], social: [], presence: [] }
}

function normalizeProfile(list: unknown): IkyProfile {
  const p = emptyProfile()
  if (!Array.isArray(list)) return p
  const push = (arr: string[], v: unknown) => {
    const s = str(v).trim()
    if (s && !arr.includes(s)) arr.push(s)
  }
  for (const item of list) {
    if (!isObj(item)) continue
    for (const [k, v] of Object.entries(item)) {
      if (k === "name") push(p.names, v)
      else if (k === "email") push(p.emails, v)
      else if (k === "username") (Array.isArray(v) ? v : [v]).forEach((x) => push(p.usernames, isObj(x) ? x.value ?? x.name : x))
      else if (k === "photos" && Array.isArray(v))
        v.filter(isObj).forEach((x) => {
          const url = str(x.picture)
          if (/^https?:\/\//.test(url)) p.photos.push({ url, title: str(x.title) })
        })
      else if (k === "social" && Array.isArray(v))
        v.filter(isObj).forEach((x) => {
          const url = str(x.url)
          p.social.push({ name: str(x.name) || str(x.source), url: /^https?:\/\//.test(url) ? url : null, username: str(x.username) || null })
        })
      else if (k === "presence" && Array.isArray(v))
        v.filter(isObj).forEach((x) =>
          p.presence.push({
            name: str(x.name),
            metrics: Array.isArray(x.children) ? x.children.filter(isObj).map((c) => ({ name: str(c.name), value: str(c.value ?? c.total) })) : [],
          }),
        )
    }
  }
  return p
}

export function normalizeIkyResult(result: unknown): IkyView {
  const list = Array.isArray(result) ? result : []
  const view: IkyView = {
    module: str(pick(list, "module")) || null,
    param: str(pick(list, "param")) || null,
    validation: str(pick(list, "validation")) || null,
    messages: [],
    groups: [],
    tables: [],
    calendars: [],
    timeline: [],
    profile: normalizeProfile(pick(list, "profile")),
    hasData: false,
  }
  const raw = pick(list, "raw")
  if (Array.isArray(raw)) {
    for (const r of raw) if (isObj(r) && typeof r.status === "string" && "reason" in r) view.messages.push({ status: r.status, reason: str(r.reason) })
  }
  const graphic = pick(list, "graphic")
  if (Array.isArray(graphic)) {
    for (const g of graphic) {
      if (!isObj(g)) continue
      for (const [key, v] of Object.entries(g)) {
        if (Array.isArray(v)) {
          const nodes = asNodes(v)
          if (nodes) {
            view.groups.push({ key, nodes })
            continue
          }
          const cal = asCalendar(v)
          if (cal) {
            view.calendars.push({ key, cells: cal })
            continue
          }
          const t = asTable(key, v)
          if (t) view.tables.push(t)
        } else if (isObj(v)) {
          const t = treeToTable(key, v)
          if (t) view.tables.push(t)
        }
      }
    }
  }
  const tl = pick(list, "timeline")
  if (Array.isArray(tl)) {
    view.timeline = tl
      .filter(isObj)
      .map((x) => ({ date: str(x.date), action: str(x.action), icon: typeof x.icon === "string" ? x.icon : null }))
      .filter((x) => x.date || x.action)
      .sort((a, b) => a.date.localeCompare(b.date))
  }
  const p = view.profile
  view.hasData =
    view.groups.some((g) => g.nodes.length > 1) ||
    view.tables.length > 0 ||
    view.timeline.length > 0 ||
    p.names.length + p.emails.length + p.photos.length + p.social.length + p.presence.length > 0
  return view
}
