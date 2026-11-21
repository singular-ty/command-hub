"use client"

/**
 * /offsec/person-recon — Person & Place Recon: the lawful, modern successor to FBStalker / GeoStalker.
 * Public data + official APIs only, behind engagement scope + lawful-use acknowledgement + attestation.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useState } from "react"
import { AtSign, Image as ImageIcon, MapPin, RefreshCw, ScrollText, ShieldCheck } from "lucide-react"
import { SuiteShell, SuiteNavLink } from "@/components/offsec/suite-shell"

type Tab = "username" | "media" | "place" | "history"
interface Status {
  enabled: boolean
  notice: string
  lawfulBases: Record<string, string>
  sites: Array<{ id: string; name: string }>
  engines: { socialscan: boolean; exiftool: boolean }
  iky: { running: boolean; url?: string; modules?: number; reason?: string }
  geoSources: Record<string, string>
  scopes: Array<{ id: string; name: string; active: boolean; inWindow: boolean; reconTargets: string[] }>
}
type Json = Record<string, unknown>

export default function PersonReconPage() {
  const [token, setToken] = useState("")
  const [status, setStatus] = useState<Status | null>(null)
  const [err, setErr] = useState("")
  const [tab, setTab] = useState<Tab>("username")
  const [scopeId, setScopeId] = useState("")
  const [basis, setBasis] = useState("")
  const [ack, setAck] = useState(false)
  const [attest, setAttest] = useState("")
  const [operator, setOperator] = useState("")
  const [toGraph, setToGraph] = useState(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Json | null>(null)
  const [username, setUsername] = useState("")
  const [useSocialscan, setUseSocialscan] = useState(false)
  const [lat, setLat] = useState("")
  const [lon, setLon] = useState("")
  const [address, setAddress] = useState("")
  const [radius, setRadius] = useState("250")
  const [file, setFile] = useState<File | null>(null)
  const [reverse, setReverse] = useState(true)

  const h = useCallback((tok = token): Record<string, string> => (tok ? { Authorization: `Bearer ${tok}` } : {}), [token])
  const load = useCallback(
    async (tok?: string) => {
      setErr("")
      const r = await fetch("/api/recon/person", { headers: h(tok ?? token), cache: "no-store" }).catch(() => null)
      const d = r ? await r.json().catch(() => ({})) : {}
      if (!r || !r.ok) return setErr(d.error || `HTTP ${r?.status ?? "?"}`)
      setStatus(d)
    },
    [h, token],
  )
  useEffect(() => {
    let saved = ""
    try {
      saved = window.localStorage.getItem("hubApiToken") || ""
    } catch {
      /* ignore */
    }
    if (saved) setToken(saved)
    void load(saved)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (scopeId) setAttest(`authorized under scope ${scopeId}`)
  }, [scopeId])

  const gate = { scopeId, lawfulBasis: basis, acknowledged: ack, attestation: attest, operator, toGraph }
  const send = async (body: BodyInit, json: boolean) => {
    setBusy(true)
    setResult(null)
    try {
      const r = await fetch("/api/recon/person", { method: "POST", headers: { ...h(), ...(json ? { "content-type": "application/json" } : {}) }, body })
      setResult(await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` })))
    } finally {
      setBusy(false)
    }
  }
  const runUsername = () => void send(JSON.stringify({ capability: "username", username, socialscan: useSocialscan, ...gate }), true)
  const runPlace = () => void send(JSON.stringify({ capability: "geo", ...(lat && lon ? { lat: Number(lat), lon: Number(lon) } : { address }), radiusM: Number(radius) || 250, ...gate }), true)
  const runMedia = () => {
    if (!file) return
    const fd = new FormData()
    fd.set("capability", "exif")
    fd.set("file", file)
    fd.set("reverse", reverse ? "1" : "0")
    for (const [k, v] of Object.entries(gate)) fd.set(k, String(v))
    void send(fd, false)
  }
  const scope = status?.scopes.find((s) => s.id === scopeId)
  const gateReady = Boolean(status?.enabled && scopeId && basis && ack && attest)

  return (
    <SuiteShell
      title="Person & Place Recon"
      status="real"
      nav={
        <>
          <SuiteNavLink href="/intelligence/graph" label="Intel Graph" />
          <SuiteNavLink href="/offsec/engagements" label="Engagement scopes" />
          <SuiteNavLink href="/offsec/iky" label="iKy" />
          <SuiteNavLink href="/offsec/osint" label="OSINT Suite" />
        </>
      }
    >
      <div className="space-y-3 text-xs" data-testid="person-recon-page">
        <div className="flex flex-wrap items-end gap-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-2">
          <div className="flex flex-col gap-1">
            <label className="ghost-label">Hub API token</label>
            <input
              type="password"
              className="ghost-input !w-56"
              placeholder="Hub API token"
              value={token}
              onChange={(e) => {
                setToken(e.target.value)
                try {
                  window.localStorage.setItem("hubApiToken", e.target.value)
                } catch {
                  /* ignore */
                }
              }}
            />
          </div>
          <button type="button" className="ghost-btn" onClick={() => void load()}>
            <RefreshCw size={12} className="mr-1 inline" />
            Refresh
          </button>
          <div className="font-mono text-[11px] text-[color:var(--ghost-dim)]" data-testid="person-recon-status">
            {err ? (
              <span className="text-red-300">Hub said: {err}</span>
            ) : status ? (
              <>
                <span className={status.enabled ? "text-emerald-300" : "text-amber-300"} data-testid="person-recon-enabled">
                  {status.enabled ? "stage 1 unlocked" : "LOCKED — set PERSON_RECON_ENABLED=1"}
                </span>{" "}
                · socialscan {status.engines.socialscan ? "installed" : "not installed"} · exiftool {status.engines.exiftool ? "installed" : "not installed"} ·{" "}
                <span data-testid="person-recon-iky">iKy {status.iky.running ? `running (${status.iky.modules} modules)` : "not running"}</span> ·{" "}
                {Object.entries(status.geoSources)
                  .map(([k, v]) => `${k}:${v}`)
                  .join(" ")}
              </>
            ) : (
              "loading…"
            )}
          </div>
        </div>

        <section className="ghost-glass space-y-2 p-3" data-testid="person-recon-gate">
          <div className="ghost-label flex items-center gap-1">
            <ShieldCheck size={12} /> Lawful-use gate (required for every lookup — audited)
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="text-[color:var(--ghost-dim)]">Engagement scope</span>
              <select className="ghost-input" value={scopeId} onChange={(e) => setScopeId(e.target.value)} data-testid="gate-scope">
                <option value="">— select —</option>
                {status?.scopes.map((s) => (
                  <option key={s.id} value={s.id} disabled={!s.active || !s.inWindow}>
                    {s.name} {!s.active ? "(inactive)" : !s.inWindow ? "(out of window)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[color:var(--ghost-dim)]">Lawful basis</span>
              <select className="ghost-input" value={basis} onChange={(e) => setBasis(e.target.value)} data-testid="gate-basis">
                <option value="">— select —</option>
                {Object.entries(status?.lawfulBases || {}).map(([k, v]) => (
                  <option key={k} value={k} title={v}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[color:var(--ghost-dim)]">Operator</span>
              <input className="ghost-input" value={operator} onChange={(e) => setOperator(e.target.value)} placeholder="your name" />
            </label>
          </div>
          {scope && (
            <div className="font-mono text-[10px] text-[color:var(--ghost-dim)]" data-testid="gate-scope-targets">
              subjects in scope: {scope.reconTargets.length ? scope.reconTargets.join(" · ") : "none — add username:<h>, email:<e>, geo:<lat>/<lon>/<radius_m> or media:* to the scope"}
            </div>
          )}
          <p className="text-[color:var(--ghost-dim)]">{status?.notice}</p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="gate-ack" /> I acknowledge the lawful-use terms above
            </label>
            <input className="ghost-input !w-96" value={attest} onChange={(e) => setAttest(e.target.value)} placeholder="authorized under scope <id>" data-testid="gate-attest" />
            <label className="flex items-center gap-1 text-[color:var(--ghost-dim)]">
              <input type="checkbox" checked={toGraph} onChange={(e) => setToGraph(e.target.checked)} /> send results to Intel Graph
            </label>
          </div>
        </section>

        <div className="flex flex-wrap gap-1">
          {(
            [
              ["username", "Username correlation", AtSign],
              ["media", "Media metadata (EXIF)", ImageIcon],
              ["place", "Place recon", MapPin],
              ["history", "Why not FBStalker?", ScrollText],
            ] as const
          ).map(([v, label, Icon]) => (
            <button key={v} type="button" className="ghost-btn" data-on={tab === v ? "true" : undefined} onClick={() => setTab(v)} data-testid={`recon-tab-${v}`}>
              <Icon size={12} className="mr-1 inline" />
              {label}
            </button>
          ))}
        </div>

        {tab === "username" && (
          <section className="ghost-glass space-y-2 p-3">
            <div className="text-[color:var(--ghost-dim)]">
              Public profile APIs: {status?.sites.map((s) => s.name).join(", ")}. Keybase proofs = <b>proven</b>; links the subject declared = <b>self-declared</b>; same handle only = <b>not evidence</b> of the same person. Deeper
              iKy modules run at <a className="underline" href="/offsec/iky">/offsec/iky</a> ({status?.iky.running ? "iKy running" : `iKy not running — ${status?.iky.reason || ""}`}).
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input className="ghost-input !w-64" placeholder="handle (must be username:<h> in scope)" value={username} onChange={(e) => setUsername(e.target.value)} data-testid="recon-username" />
              <label className="flex items-center gap-1 text-[color:var(--ghost-dim)]" title="socialscan checks platform signup/availability endpoints — check each platform's terms">
                <input type="checkbox" checked={useSocialscan} onChange={(e) => setUseSocialscan(e.target.checked)} disabled={!status?.engines.socialscan} /> also run socialscan
              </label>
              <button type="button" className="ghost-btn" data-on="true" disabled={busy || !gateReady || !username} onClick={runUsername} data-testid="recon-username-run">
                Correlate
              </button>
            </div>
          </section>
        )}
        {tab === "media" && (
          <section className="ghost-glass space-y-2 p-3">
            <div className="text-[color:var(--ghost-dim)]">
              Media YOU provide (scope must list <code>media:*</code>). Processed in memory, never stored; only extracted fields + SHA-256 are kept. Native JPEG/TIFF/PNG; exiftool for other formats when installed.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input type="file" accept="image/*,video/*,.pdf,.heic,.tif,.tiff" onChange={(e) => setFile(e.target.files?.[0] || null)} data-testid="recon-media-file" />
              <label className="flex items-center gap-1 text-[color:var(--ghost-dim)]">
                <input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} /> reverse-geocode GPS (OSM Nominatim)
              </label>
              <button type="button" className="ghost-btn" data-on="true" disabled={busy || !gateReady || !file} onClick={runMedia} data-testid="recon-media-run">
                Extract
              </button>
            </div>
          </section>
        )}
        {tab === "place" && (
          <section className="ghost-glass space-y-2 p-3">
            <div className="text-[color:var(--ghost-dim)]">
              Point must fall inside a <code>geo:&lt;lat&gt;/&lt;lon&gt;/&lt;radius_m&gt;</code> fence in the scope. Sources: OSM Nominatim, Wikimedia Commons (free); Flickr ({status?.geoSources.flickr}); WiGLE ({status?.geoSources.wigle}).
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input className="ghost-input !w-28" placeholder="lat" value={lat} onChange={(e) => setLat(e.target.value)} data-testid="recon-lat" />
              <input className="ghost-input !w-28" placeholder="lon" value={lon} onChange={(e) => setLon(e.target.value)} data-testid="recon-lon" />
              <span className="text-[color:var(--ghost-faint)]">or</span>
              <input className="ghost-input !w-64" placeholder="address" value={address} onChange={(e) => setAddress(e.target.value)} />
              <input className="ghost-input !w-24" placeholder="radius m" value={radius} onChange={(e) => setRadius(e.target.value)} />
              <button type="button" className="ghost-btn" data-on="true" disabled={busy || !gateReady || !((lat && lon) || address)} onClick={runPlace} data-testid="recon-place-run">
                Recon place
              </button>
            </div>
          </section>
        )}
        {tab === "history" && (
          <section className="ghost-glass space-y-2 p-3 leading-relaxed" data-testid="recon-history">
            <p>
              <b>FBStalker</b> (Keith Lee &amp; Jonathan Werrett, Trustwave SpiderLabs, HITB KL 2013) automated Facebook <b>Graph Search</b> to reverse-engineer friend lists,
              likes, check-ins, comments, photo tags and posting times — even for locked-down profiles, via their friends&apos; public activity. <b>GeoStalker</b> took an
              address or coordinates and pulled geotagged Instagram, Twitter, Foursquare and Flickr posts plus WiGLE Wi-Fi networks.
            </p>
            <p>
              <b>Gone:</b> Facebook paused Graph Search on 7 June 2019 (encoded search URLs; workarounds were closed within days), and Graph API v2.0 (2014) already removed
              friends-of-friends data. Instagram&apos;s location-search API was retired in December 2018; Foursquare check-ins and Twitter/X geo search are no longer openly
              queryable. Reconstructing a locked profile from other people&apos;s activity is exactly the inference platforms and privacy law (GDPR/CCPA) now restrict.
            </p>
            <p>
              <b>Still lawful here:</b> public profile APIs with self-declared links and Keybase proofs; EXIF from media you lawfully hold; public geotagged media (Wikimedia
              Commons, Flickr API), OSM geocoding and WiGLE under their terms — all scoped, acknowledged, attested and audited. Full write-up and sources:{" "}
              <code>docs/person-recon/GRAPH_SEARCH_HISTORY.md</code>.
            </p>
          </section>
        )}

        {result && <ReconResult r={result} />}
        <div className="text-[10px] text-[color:var(--ghost-faint)]">Person &amp; Place Recon · Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.</div>
      </div>
    </SuiteShell>
  )
}

function ReconResult({ r }: { r: Json }) {
  if (!r.ok)
    return (
      <div className="rounded border border-red-500/40 bg-red-950/20 p-2 font-mono text-[11px] text-red-200" data-testid="recon-error">
        {String(r.error)} {r.stage !== undefined ? `(stage ${String(r.stage)})` : ""} — {String(r.detail || "")}
      </div>
    )
  const graph = r.graph as { addedNodes: number; addedEdges: number } | undefined
  return (
    <div className="ghost-glass space-y-2 p-3" data-testid="recon-result">
      <div className="font-mono text-[11px] text-emerald-300">
        ok · scope {String(r.scope)} {graph ? `· intel graph +${graph.addedNodes} nodes, +${graph.addedEdges} edges` : ""}
      </div>
      {r.capability === "username" && (
        <>
          <table className="w-full font-mono text-[11px]">
            <tbody>
              {(r.hits as Array<{ site: string; url: string; exists: boolean | null; fields: Record<string, string>; error?: string }>).map((h) => (
                <tr key={h.site} className="border-t border-[color:var(--ghost-line)]" data-testid={`recon-hit-${h.site}`} data-exists={String(h.exists)}>
                  <td className="p-1">{h.site}</td>
                  <td className={`p-1 ${h.exists ? "text-emerald-300" : h.exists === false ? "text-[color:var(--ghost-faint)]" : "text-amber-300"}`}>{h.exists ? "found" : h.exists === false ? "not found" : `unknown ${h.error || ""}`}</td>
                  <td className="p-1">{h.exists ? <a className="underline" href={h.url} target="_blank" rel="noreferrer noopener">{h.url}</a> : ""}</td>
                  <td className="p-1 text-[color:var(--ghost-dim)]">{Object.entries(h.fields).map(([k, v]) => `${k}: ${v}`).join(" · ").slice(0, 220)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="space-y-0.5" data-testid="recon-correlations">
            {(r.correlations as Array<{ kind: string; from: string; to: string; detail: string }>).map((c, i) => (
              <li key={i}>
                <span className={c.kind === "proven" ? "text-emerald-300" : c.kind === "self-declared" ? "text-sky-300" : "text-amber-300"}>[{c.kind}]</span> {c.from} → {c.to} <span className="text-[color:var(--ghost-dim)]">— {c.detail}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {r.capability === "exif" && <pre className="max-h-80 overflow-auto font-mono text-[11px]" data-testid="recon-exif">{JSON.stringify({ address: r.address, ...(r.meta as Json), exiftool: r.exiftool }, null, 2)}</pre>}
      {r.capability === "geo" && (
        <div className="space-y-1" data-testid="recon-place">
          <div>{String(r.address || `${r.lat}, ${r.lon}`)} · radius {String(r.radiusM)} m</div>
          <div className="font-mono text-[10px]">{(r.sources as Array<{ source: string; status: string; count: number; detail?: string }>).map((s) => `${s.source}: ${s.status}${s.status === "ok" ? ` (${s.count})` : s.detail ? ` — ${s.detail}` : ""}`).join(" · ")}</div>
          <ul className="max-h-60 overflow-auto">
            {(r.photos as Array<{ id: string; title: string; url: string; author?: string; taken?: string; distM?: number }>).slice(0, 100).map((p) => (
              <li key={p.id}>
                <a className="underline" href={p.url} target="_blank" rel="noreferrer noopener">{p.title}</a> <span className="text-[color:var(--ghost-dim)]">{p.author ? `by ${p.author}` : ""} {p.taken ? `· ${p.taken.slice(0, 10)}` : ""} {p.distM !== undefined ? `· ${Math.round(p.distM)} m` : ""}</span>
              </li>
            ))}
          </ul>
          {(r.wifi as Array<{ ssid: string; bssid: string; lastSeen?: string; encryption?: string }>).length > 0 && (
            <ul className="max-h-40 overflow-auto font-mono text-[10px]" data-testid="recon-wifi">
              {(r.wifi as Array<{ ssid: string; bssid: string; lastSeen?: string; encryption?: string }>).map((w) => (
                <li key={w.bssid}>
                  {w.ssid || "(hidden)"} · {w.bssid} · {w.encryption || "?"} {w.lastSeen ? `· ${w.lastSeen.slice(0, 10)}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
