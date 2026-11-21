/**
 * Username correlation across platforms via their PUBLIC, documented APIs only (no login, no scraping
 * of locked content, no signup-endpoint enumeration). Each hit carries the profile URL and the fields the
 * subject published there; links the subject declared themselves (website, other handles) and Keybase's
 * cryptographic proofs become correlation evidence.
 *
 * Confidence is honest: "proven" (Keybase signed proof), "self-declared" (profile links the other account),
 * "same-handle" (only the handle matches — NOT evidence of the same person).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { getJson, s, type ReconCtx } from "./http"

export type Linked = { type: "username" | "url" | "domain" | "email" | "person" | "location" | "organization"; value: string; label: string }
export interface SiteHit {
  site: string
  url: string
  exists: boolean | null
  status: number
  fields: Record<string, string>
  linked: Linked[]
  error?: string
}
interface Site {
  id: string
  name: string
  profile: (u: string) => string
  check: (u: string, ctx: ReconCtx) => Promise<SiteHit>
}

const HANDLE_RE = /^[a-z0-9._-]{1,39}$/i

function hit(site: string, url: string, status: number, exists: boolean | null, fields: Record<string, unknown> = {}, linked: Linked[] = [], error?: string): SiteHit {
  const f: Record<string, string> = {}
  for (const [k, v] of Object.entries(fields)) if (s(v)) f[k] = s(v).slice(0, 300)
  return { site, url, status, exists, fields: f, linked: linked.filter((l) => l.value), ...(error ? { error } : {}) }
}
function urlLinks(raw: string, label: string): Linked[] {
  const v = s(raw)
  if (!v) return []
  const url = /^https?:\/\//i.test(v) ? v : `https://${v}`
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "")
    return [{ type: "url", value: url, label }, { type: "domain", value: host, label }]
  } catch {
    return []
  }
}
const loc = (v: unknown): Linked[] => (s(v) ? [{ type: "location", value: s(v), label: "self-declared location" }] : [])
const person = (v: unknown): Linked[] => (s(v) ? [{ type: "person", value: s(v), label: "display name" }] : [])
const org = (v: unknown): Linked[] => (s(v) ? [{ type: "organization", value: s(v).replace(/^@/, ""), label: "self-declared company" }] : [])

async function simple(site: string, url: string, profile: string, ctx: ReconCtx, map: (j: Record<string, unknown>) => { fields: Record<string, unknown>; linked: Linked[] }, existsFn?: (j: unknown, status: number) => boolean | null): Promise<SiteHit> {
  const r = await getJson(ctx, url)
  if (r.status === 0) return hit(site, profile, 0, null, {}, [], r.error)
  const ex = existsFn ? existsFn(r.json, r.status) : r.status === 200 ? true : r.status === 404 || r.status === 410 ? false : null
  if (!ex) return hit(site, profile, r.status, ex, {}, [], ex === null ? `HTTP ${r.status}` : undefined)
  const j = (Array.isArray(r.json) ? r.json[0] : r.json) as Record<string, unknown>
  const m = map(j || {})
  return hit(site, profile, r.status, true, m.fields, m.linked)
}

export const SITES: Site[] = [
  {
    id: "github",
    name: "GitHub",
    profile: (u) => `https://github.com/${u}`,
    check: (u, ctx) =>
      simple("github", `https://api.github.com/users/${encodeURIComponent(u)}`, `https://github.com/${u}`, ctx, (j) => ({
        fields: { name: j.name, company: j.company, blog: j.blog, location: j.location, email: j.email, twitter: j.twitter_username, bio: j.bio, created: j.created_at, public_repos: j.public_repos },
        linked: [
          ...person(j.name), ...org(j.company), ...urlLinks(s(j.blog), "website (GitHub profile)"), ...loc(j.location),
          ...(s(j.email) ? [{ type: "email" as const, value: s(j.email), label: "public email (GitHub)" }] : []),
          ...(s(j.twitter_username) ? [{ type: "username" as const, value: s(j.twitter_username), label: "X/Twitter handle (GitHub profile)" }] : []),
        ],
      })),
  },
  {
    id: "gitlab",
    name: "GitLab",
    profile: (u) => `https://gitlab.com/${u}`,
    check: (u, ctx) =>
      simple("gitlab", `https://gitlab.com/api/v4/users?username=${encodeURIComponent(u)}`, `https://gitlab.com/${u}`, ctx, (j) => ({ fields: { name: j.name, public_email: j.public_email, state: j.state }, linked: [...person(j.name), ...(s(j.public_email) ? [{ type: "email" as const, value: s(j.public_email), label: "public email (GitLab)" }] : [])] }), (j, st) => (st === 200 ? Array.isArray(j) && j.length > 0 : st === 404 ? false : null)),
  },
  {
    id: "codeberg",
    name: "Codeberg",
    profile: (u) => `https://codeberg.org/${u}`,
    check: (u, ctx) => simple("codeberg", `https://codeberg.org/api/v1/users/${encodeURIComponent(u)}`, `https://codeberg.org/${u}`, ctx, (j) => ({ fields: { name: j.full_name, location: j.location, website: j.website, description: j.description, created: j.created }, linked: [...person(j.full_name), ...loc(j.location), ...urlLinks(s(j.website), "website (Codeberg profile)")] })),
  },
  {
    id: "keybase",
    name: "Keybase",
    profile: (u) => `https://keybase.io/${u}`,
    async check(u, ctx) {
      const profile = `https://keybase.io/${u}`
      const r = await getJson(ctx, `https://keybase.io/_/api/1.0/user/lookup.json?usernames=${encodeURIComponent(u)}&fields=basics,profile,proofs_summary`)
      if (r.status === 0) return hit("keybase", profile, 0, null, {}, [], r.error)
      const j = (r.json || {}) as { status?: { code?: number }; them?: Array<Record<string, unknown> | null> }
      const them = j.them?.[0]
      if (!them) return hit("keybase", profile, r.status, j.status?.code === 0 || j.status?.code === 100 || r.status === 404 ? false : null)
      const p = (them.profile || {}) as Record<string, unknown>
      const proofs = (((them.proofs_summary || {}) as Record<string, unknown>).all || []) as Array<Record<string, unknown>>
      const linked: Linked[] = [...person(p.full_name), ...loc(p.location)]
      for (const pr of proofs) {
        const type = s(pr.proof_type)
        const tag = s(pr.nametag)
        if (!tag) continue
        if (type === "dns" || type === "generic_web_site") linked.push({ type: "domain", value: tag.toLowerCase(), label: `PROVEN (Keybase ${type} proof)` })
        else linked.push({ type: "username", value: tag, label: `PROVEN ${type} account (Keybase signed proof)` }, ...(s(pr.service_url) ? [{ type: "url" as const, value: s(pr.service_url), label: `PROVEN ${type} profile` }] : []))
      }
      return hit("keybase", profile, r.status, true, { name: p.full_name, location: p.location, bio: p.bio, proofs: proofs.map((x) => `${s(x.proof_type)}:${s(x.nametag)}`).join(", ") }, linked)
    },
  },
  {
    id: "hackernews",
    name: "Hacker News",
    profile: (u) => `https://news.ycombinator.com/user?id=${u}`,
    check: (u, ctx) => simple("hackernews", `https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(u)}.json`, `https://news.ycombinator.com/user?id=${u}`, ctx, (j) => ({ fields: { karma: j.karma, created: j.created ? new Date(Number(j.created) * 1000).toISOString().slice(0, 10) : "", about: s(j.about).replace(/<[^>]+>/g, " ").slice(0, 300) }, linked: [] }), (j, st) => (st === 200 ? j !== null : null)),
  },
  {
    id: "devto",
    name: "DEV Community",
    profile: (u) => `https://dev.to/${u}`,
    check: (u, ctx) =>
      simple("devto", `https://dev.to/api/users/by_username?url=${encodeURIComponent(u)}`, `https://dev.to/${u}`, ctx, (j) => ({
        fields: { name: j.name, location: j.location, website: j.website_url, twitter: j.twitter_username, github: j.github_username, joined: j.joined_at },
        linked: [
          ...person(j.name), ...loc(j.location), ...urlLinks(s(j.website_url), "website (DEV profile)"),
          ...(s(j.twitter_username) ? [{ type: "username" as const, value: s(j.twitter_username), label: "X/Twitter handle (DEV profile)" }] : []),
          ...(s(j.github_username) ? [{ type: "username" as const, value: s(j.github_username), label: "GitHub handle (DEV profile)" }] : []),
        ],
      })),
  },
  {
    id: "bluesky",
    name: "Bluesky",
    profile: (u) => `https://bsky.app/profile/${u}.bsky.social`,
    check: (u, ctx) => simple("bluesky", `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(u + ".bsky.social")}`, `https://bsky.app/profile/${u}.bsky.social`, ctx, (j) => ({ fields: { name: j.displayName, description: j.description, did: j.did, created: j.createdAt, posts: j.postsCount }, linked: person(j.displayName) }), (_j, st) => (st === 200 ? true : st === 400 || st === 404 ? false : null)),
  },
  {
    id: "mastodon",
    name: "Mastodon (mastodon.social)",
    profile: (u) => `https://mastodon.social/@${u}`,
    check: (u, ctx) => simple("mastodon", `https://mastodon.social/.well-known/webfinger?resource=${encodeURIComponent(`acct:${u}@mastodon.social`)}`, `https://mastodon.social/@${u}`, ctx, (j) => ({ fields: { subject: j.subject, aliases: Array.isArray(j.aliases) ? (j.aliases as unknown[]).join(" ") : "" }, linked: [] })),
  },
  {
    id: "dockerhub",
    name: "Docker Hub",
    profile: (u) => `https://hub.docker.com/u/${u}`,
    check: (u, ctx) => simple("dockerhub", `https://hub.docker.com/v2/users/${encodeURIComponent(u)}/`, `https://hub.docker.com/u/${u}`, ctx, (j) => ({ fields: { name: j.full_name, location: j.location, company: j.company, joined: j.date_joined }, linked: [...person(j.full_name), ...loc(j.location), ...org(j.company)] })),
  },
  {
    id: "chesscom",
    name: "Chess.com",
    profile: (u) => `https://www.chess.com/member/${u}`,
    check: (u, ctx) => simple("chesscom", `https://api.chess.com/pub/player/${encodeURIComponent(u.toLowerCase())}`, `https://www.chess.com/member/${u}`, ctx, (j) => ({ fields: { name: j.name, location: j.location, joined: j.joined ? new Date(Number(j.joined) * 1000).toISOString().slice(0, 10) : "", twitch: j.twitch_url }, linked: [...person(j.name), ...loc(j.location)] })),
  },
  {
    id: "lichess",
    name: "Lichess",
    profile: (u) => `https://lichess.org/@/${u}`,
    check: (u, ctx) =>
      simple("lichess", `https://lichess.org/api/user/${encodeURIComponent(u)}`, `https://lichess.org/@/${u}`, ctx, (j) => {
        const p = (j.profile || {}) as Record<string, unknown>
        const name = [s(p.realName) || [s(p.firstName), s(p.lastName)].filter(Boolean).join(" ")].filter(Boolean)[0] || ""
        return { fields: { name, location: p.location, bio: p.bio, created: j.createdAt ? new Date(Number(j.createdAt)).toISOString().slice(0, 10) : "" }, linked: [...person(name), ...loc(p.location)] }
      }),
  },
]

export interface Correlation {
  kind: "proven" | "self-declared" | "same-handle"
  from: string
  to: string
  detail: string
}

/** Derive honest correlation evidence between the hits. */
export function correlate(username: string, hits: SiteHit[]): Correlation[] {
  const found = hits.filter((h) => h.exists)
  const out: Correlation[] = []
  for (const h of found) {
    for (const l of h.linked) {
      if (l.label.startsWith("PROVEN") && l.type === "username") out.push({ kind: "proven", from: `keybase:${username}`, to: `${l.label.replace(/^PROVEN (\w+).*/, "$1")}:${l.value}`, detail: l.label })
      else if (l.label.startsWith("PROVEN") && l.type === "domain") out.push({ kind: "proven", from: `keybase:${username}`, to: `domain:${l.value}`, detail: l.label })
      else if (l.type === "username" && l.value.toLowerCase() !== username.toLowerCase()) out.push({ kind: "self-declared", from: `${h.site}:${username}`, to: `username:${l.value}`, detail: l.label })
    }
  }
  // Shared self-declared websites / names across platforms
  const byDomain = new Map<string, string[]>()
  for (const h of found) for (const l of h.linked) if (l.type === "domain" && !l.label.startsWith("PROVEN")) byDomain.set(l.value, [...(byDomain.get(l.value) || []), h.site])
  for (const [d, sites] of byDomain) if (sites.length > 1) out.push({ kind: "self-declared", from: sites.join("+"), to: `domain:${d}`, detail: `${sites.length} profiles declare the same website` })
  if (found.length > 1) out.push({ kind: "same-handle", from: found.map((h) => h.site).join("+"), to: `username:${username}`, detail: `handle "${username}" exists on ${found.length} platforms — same handle alone does NOT prove the same person` })
  return out
}

export async function correlateUsername(username: string, ctx: ReconCtx = {}, siteIds?: string[]): Promise<{ ok: true; username: string; hits: SiteHit[]; correlations: Correlation[] } | { ok: false; error: string }> {
  const u = username.trim().replace(/^@/, "")
  if (!HANDLE_RE.test(u)) return { ok: false, error: "invalid_handle" }
  const sites = SITES.filter((x) => !siteIds?.length || siteIds.includes(x.id))
  const hits = await Promise.all(sites.map((x) => x.check(u, ctx).catch((e) => hit(x.id, x.profile(u), 0, null, {}, [], (e as Error).message))))
  return { ok: true, username: u, hits, correlations: correlate(u, hits) }
}
