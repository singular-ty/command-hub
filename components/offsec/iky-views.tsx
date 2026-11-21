"use client"

/**
 * Hub-styled renderers for real iKy results (graph, profile, timeline, calendar, tables).
 * Visual concept credit: iKy's own result views (radial module graph, profile, timeline,
 * GitHub calendar) by Kennedy Bro (kennbroorg) and contributors — https://github.com/kennbroorg/iKy
 * (GPL-3.0). These components are an independent reimplementation in the Ghostlight HUD style;
 * no iKy source or asset is copied. They only draw what iKy returned — empty input renders empty.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useMemo, useState } from "react"
import {
  AtSign, Bug, Calendar, Code, FolderOpen, Github, Globe, Info, Mail, Music, User, Users, Video, CircleDot, ExternalLink,
} from "lucide-react"
import type { IkyCalendar, IkyNodeGroup, IkyProfile, IkyTable, IkyTimelineItem, IkyView } from "@/lib/offsec/iky/normalize"

function iconFor(fa: string | null) {
  const s = (fa || "").toLowerCase()
  if (s.includes("github")) return Github
  if (s.includes("at")) return AtSign
  if (s.includes("envelope")) return Mail
  if (s.includes("user-friends") || s.includes("users")) return Users
  if (s.includes("user")) return User
  if (s.includes("code")) return Code
  if (s.includes("folder")) return FolderOpen
  if (s.includes("bug")) return Bug
  if (s.includes("info")) return Info
  if (s.includes("music") || s.includes("spotify")) return Music
  if (s.includes("video") || s.includes("youtube") || s.includes("tiktok")) return Video
  if (s.includes("calendar")) return Calendar
  if (s.includes("globe") || s.includes("google")) return Globe
  return CircleDot
}

/** Radial graph: center = selector, ring 1 = module groups, ring 2 = nodes iKy returned. */
export function IkyGraph({ param, groups }: { param: string; groups: IkyNodeGroup[] }) {
  const [hover, setHover] = useState<string | null>(null)
  const W = 720
  const H = 520
  const cx = W / 2
  const cy = H / 2
  const layout = useMemo(() => {
    const live = groups.filter((g) => g.nodes.length)
    // One module group: its leaves ring the selector directly (iKy's single-module view).
    if (live.length === 1) {
      const g = live[0]
      const leaves = g.nodes.slice(1)
      const pts = leaves.map((n, i) => {
        const a = -Math.PI / 2 + (Math.PI * 2 * i) / Math.max(1, leaves.length)
        return { x: cx + Math.cos(a) * 190, y: cy + Math.sin(a) * 190, a, node: n }
      })
      return [{ key: g.key, hub: { x: cx, y: cy, node: g.nodes[0] }, pts, single: true }]
    }
    const total = live.reduce((n, g) => n + Math.max(1, g.nodes.length - 1), 0) || 1
    let angle = -Math.PI / 2
    return live.map((g) => {
      const leaves = g.nodes.slice(1)
      const span = (Math.max(1, leaves.length) / total) * Math.PI * 2
      const mid = angle + span / 2
      const hub = { x: cx + Math.cos(mid) * 110, y: cy + Math.sin(mid) * 110, node: g.nodes[0] }
      const pts = leaves.map((n, i) => {
        const a = angle + (span * (i + 0.5)) / Math.max(1, leaves.length)
        return { x: cx + Math.cos(a) * 215, y: cy + Math.sin(a) * 215, a, node: n }
      })
      angle += span
      return { key: g.key, hub, pts, single: false }
    })
  }, [groups, cx, cy])
  if (!layout.length) return <div className="text-[11px] text-[color:var(--ghost-faint)]">iKy returned no graph nodes for this run.</div>
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="iKy result graph" data-testid="iky-graph">
      <defs>
        <radialGradient id="iky-core" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--ghost-accent)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--ghost-accent)" stopOpacity="0" />
        </radialGradient>
      </defs>
      {(layout.length === 1 ? [190] : [110, 215]).map((r) => (
        <circle key={r} cx={cx} cy={cy} r={r} fill="none" stroke="var(--ghost-line)" strokeDasharray="2 6" />
      ))}
      <circle cx={cx} cy={cy} r={60} fill="url(#iky-core)" />
      {layout.map((g) => (
        <g key={g.key}>
          <line x1={cx} y1={cy} x2={g.hub.x} y2={g.hub.y} stroke="var(--ghost-line-strong)" />
          {g.pts.map((p) => (
            <line key={p.node.id + p.x} x1={g.hub.x} y1={g.hub.y} x2={p.x} y2={p.y} stroke="var(--ghost-line)" />
          ))}
        </g>
      ))}
      {layout.map((g) => (
        <g key={g.key + "-n"}>
          {!g.single && <circle cx={g.hub.x} cy={g.hub.y} r={9} fill="black" stroke="var(--ghost-accent)" strokeWidth={1.5} />}
          <text x={g.hub.x} y={g.single ? g.hub.y + 22 : g.hub.y - 14} textAnchor="middle" className="fill-[color:var(--ghost-ink)] font-mono text-[10px] uppercase tracking-[0.12em]">
            {g.hub.node.title}
          </text>
          {g.pts.map((p) => {
            const id = g.key + p.node.id
            const right = Math.cos(p.a) >= 0
            return (
              <g key={id} onMouseEnter={() => setHover(id)} onMouseLeave={() => setHover(null)} className="cursor-default">
                <circle cx={p.x} cy={p.y} r={hover === id ? 6 : 4} fill={p.node.subtitle ? "var(--ghost-accent)" : "var(--ghost-faint)"} />
                <text x={p.x + (right ? 9 : -9)} y={p.y + 3} textAnchor={right ? "start" : "end"} className="fill-[color:var(--ghost-dim)] font-mono text-[9px]">
                  {p.node.title}
                  {hover === id && p.node.subtitle ? `: ${p.node.subtitle.slice(0, 60)}` : ""}
                </text>
              </g>
            )
          })}
        </g>
      ))}
      <text x={cx} y={cy + 4} textAnchor="middle" className="fill-[color:var(--ghost-ink)] font-mono text-[11px]">
        {param.length > 26 ? param.slice(0, 25) + "…" : param}
      </text>
    </svg>
  )
}

export function IkyNodeList({ groups }: { groups: IkyNodeGroup[] }) {
  return (
    <div className="grid gap-2 md:grid-cols-2">
      {groups.map((g) => (
        <div key={g.key} className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-2">
          <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[color:var(--ghost-dim)]">{g.key}</div>
          {g.nodes.map((n) => {
            const I = iconFor(n.icon)
            return (
              <div key={n.id + n.title} className="flex items-start gap-2 py-0.5 text-[11px]">
                <I size={12} className="mt-0.5 shrink-0 text-[color:var(--ghost-accent)]" />
                <span className="text-[color:var(--ghost-ink)]">{n.title}</span>
                {n.subtitle && <span className="break-all text-[color:var(--ghost-faint)]">{n.subtitle}</span>}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

export function IkyProfileCard({ profile }: { profile: IkyProfile }) {
  const empty = !profile.names.length && !profile.emails.length && !profile.photos.length && !profile.social.length && !profile.presence.length && !profile.usernames.length
  if (empty) return <div className="text-[11px] text-[color:var(--ghost-faint)]">iKy returned no profile fields for this run.</div>
  return (
    <div className="flex flex-wrap gap-4 text-[11px]" data-testid="iky-profile">
      {profile.photos.slice(0, 4).map((p) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={p.url} src={p.url} alt={p.title || "profile photo"} className="h-16 w-16 rounded border border-[color:var(--ghost-line-strong)] object-cover grayscale" referrerPolicy="no-referrer" />
      ))}
      <div className="min-w-[220px] space-y-1">
        {[["names", profile.names], ["emails", profile.emails], ["usernames", profile.usernames]].map(([k, arr]) =>
          (arr as string[]).length ? (
            <div key={k as string}>
              <span className="ghost-label mr-2">{k as string}</span>
              <span className="break-all text-[color:var(--ghost-ink)]">{(arr as string[]).join(" · ")}</span>
            </div>
          ) : null,
        )}
        {profile.social.map((s) => (
          <div key={s.name + (s.url || "")} className="flex items-center gap-1">
            <span className="ghost-chip">{s.name}</span>
            {s.username && <span className="text-[color:var(--ghost-dim)]">@{s.username}</span>}
            {s.url && (
              <a href={s.url} target="_blank" rel="noreferrer noopener" className="text-[color:var(--ghost-accent)] hover:underline">
                <ExternalLink size={10} />
              </a>
            )}
          </div>
        ))}
      </div>
      {profile.presence.map((p) => (
        <div key={p.name} className="min-w-[160px]">
          <div className="ghost-label">{p.name}</div>
          {p.metrics.map((m) => (
            <div key={m.name} className="flex justify-between gap-4 font-mono">
              <span className="text-[color:var(--ghost-dim)]">{m.name}</span>
              <span className="text-[color:var(--ghost-ink)]">{m.value}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export function IkyTimeline({ items }: { items: IkyTimelineItem[] }) {
  if (!items.length) return <div className="text-[11px] text-[color:var(--ghost-faint)]">iKy returned no timeline events for this run.</div>
  return (
    <ol className="relative ml-2 border-l border-[color:var(--ghost-line-strong)]" data-testid="iky-timeline">
      {items.map((t, i) => (
        <li key={t.date + i} className="mb-2 ml-3">
          <span className="absolute -left-[4px] mt-1 h-2 w-2 rounded-full bg-[color:var(--ghost-accent)]" />
          <div className="font-mono text-[10px] text-[color:var(--ghost-faint)]">{t.date}</div>
          <div className="text-[11px] text-[color:var(--ghost-ink)]">{t.action}</div>
        </li>
      ))}
    </ol>
  )
}

export function IkyCalendarHeat({ cal }: { cal: IkyCalendar }) {
  const cells = [...cal.cells].sort((a, b) => a.date.localeCompare(b.date))
  const max = Math.max(1, ...cells.map((c) => c.level))
  const span = cells.length ? `${cells[0].date} → ${cells[cells.length - 1].date}` : ""
  return (
    <div>
      <div className="ghost-label mb-1">{cal.key} · {cells.length} days · {span}</div>
      <div className="grid grid-flow-col grid-rows-7 gap-[3px] overflow-x-auto" style={{ gridAutoColumns: "11px" }}>
        {cells.map((c) => (
          <div
            key={c.date}
            title={`${c.date} · level ${c.level}`}
            className="h-[11px] w-[11px] rounded-[2px] border border-[color:var(--ghost-line)]"
            style={{ background: c.level ? `color-mix(in srgb, var(--ghost-accent) ${Math.round((c.level / max) * 100)}%, transparent)` : "transparent" }}
          />
        ))}
      </div>
    </div>
  )
}

export function IkyTableView({ table }: { table: IkyTable }) {
  return (
    <div className="overflow-auto rounded border border-[color:var(--ghost-line)]">
      <div className="ghost-label border-b border-[color:var(--ghost-line)] px-2 py-1">{table.key} · {table.rows.length} rows</div>
      <table className="w-full text-left font-mono text-[10px]">
        <thead>
          <tr>
            {table.columns.map((c) => (
              <th key={c} className="px-2 py-1 font-normal uppercase tracking-wider text-[color:var(--ghost-dim)]">{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.slice(0, 200).map((r, i) => (
            <tr key={i} className="border-t border-[color:var(--ghost-line)]">
              {table.columns.map((c) => (
                <td key={c} className="max-w-[320px] break-words px-2 py-0.5 text-[color:var(--ghost-ink)]">{r[c]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function IkyResultView({ view }: { view: IkyView }) {
  const [tab, setTab] = useState<"graph" | "profile" | "timeline" | "data">("graph")
  return (
    <div className="ghost-glass ghost-brackets is-active space-y-3 p-3" data-testid="iky-result">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="ghost-chip">{view.module}</span>
        <span className="font-mono text-[color:var(--ghost-ink)]">{view.param}</span>
        {view.validation && <span className="ghost-chip">validation: {view.validation}</span>}
        <span className="ml-auto flex gap-1">
          {(["graph", "profile", "timeline", "data"] as const).map((t) => (
            <button key={t} type="button" className="ghost-btn" data-on={tab === t ? "true" : undefined} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </span>
      </div>
      {view.messages.map((m, i) => (
        <div key={i} className="rounded border border-amber-700/60 bg-amber-950/30 px-2 py-1 text-[11px] text-amber-100" data-testid="iky-message">
          iKy {m.status}: {m.reason}
        </div>
      ))}
      {tab === "graph" && (
        <div className="space-y-3">
          <IkyGraph param={view.param || ""} groups={view.groups} />
          <IkyNodeList groups={view.groups} />
        </div>
      )}
      {tab === "profile" && <IkyProfileCard profile={view.profile} />}
      {tab === "timeline" && (
        <div className="space-y-3">
          <IkyTimeline items={view.timeline} />
          {view.calendars.map((c) => (
            <IkyCalendarHeat key={c.key} cal={c} />
          ))}
        </div>
      )}
      {tab === "data" && (
        <div className="space-y-2">
          {view.tables.length ? view.tables.map((t) => <IkyTableView key={t.key} table={t} />) : <div className="text-[11px] text-[color:var(--ghost-faint)]">No tabular data in this result.</div>}
        </div>
      )}
    </div>
  )
}
