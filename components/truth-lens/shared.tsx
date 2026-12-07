"use client"

/**
 * Truth Lens / AXIOS hub UI — shared panels. Every panel calls /api/truth-lens/* (hub token, fail closed),
 * which spawns the Python tools in scripts/truth-lens. Offline by default; Live is an explicit operator tick.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { parseTone, toneBars, toneSummary } from "@/lib/truth-lens/pattern-tone"

type Json = Record<string, unknown>

const TOKEN_KEY = "truth-lens.hub-token"

export function useHubApi() {
  const [token, setTokenState] = useState("")
  useEffect(() => {
    try {
      setTokenState(sessionStorage.getItem(TOKEN_KEY) || "")
    } catch {
      /* no storage */
    }
  }, [])
  const setToken = useCallback((t: string) => {
    setTokenState(t)
    try {
      sessionStorage.setItem(TOKEN_KEY, t)
    } catch {
      /* no storage */
    }
  }, [])
  const call = useCallback(
    async (url: string, body?: unknown): Promise<Json> => {
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
      if (body !== undefined) headers["Content-Type"] = "application/json"
      const r = await fetch(url, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" }).catch(
        (e: unknown) => ({ ok: false, status: 0, json: async () => ({ ok: false, error: String(e) }) }) as unknown as Response,
      )
      const j = (await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }))) as Json
      return { httpStatus: r.status, ...j }
    },
    [token],
  )
  return { token, setToken, call }
}

export type HubApi = ReturnType<typeof useHubApi>

export function Panel({ title, kicker, children, right }: { title: string; kicker?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          {kicker && <div className="text-[10px] uppercase tracking-widest text-emerald-500/80">{kicker}</div>}
          <h2 className="text-lg font-semibold text-zinc-100">{title}</h2>
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

const MATURITY_COLOR: Record<string, string> = {
  VALIDATED: "bg-emerald-600/30 text-emerald-300 border-emerald-700",
  TESTED: "bg-emerald-900/40 text-emerald-300 border-emerald-800",
  BUILT: "bg-sky-900/40 text-sky-300 border-sky-800",
  DESIGNED: "bg-amber-900/40 text-amber-300 border-amber-800",
  PRESENT_UNREVIEWED: "bg-amber-900/40 text-amber-200 border-amber-700",
  NOT_BUILT: "bg-zinc-800 text-zinc-400 border-zinc-700",
}

export function Badge({ label, tone }: { label: string; tone?: string }) {
  return <span className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] ${tone || MATURITY_COLOR[label] || "border-zinc-700 text-zinc-300"}`}>{label}</span>
}

export function TokenBar({ api }: { api: HubApi }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
      <label htmlFor="tl-token">Hub API token</label>
      <input
        id="tl-token"
        type="password"
        autoComplete="off"
        className="w-64 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
        placeholder="kept in this tab only"
        value={api.token}
        onChange={(e) => api.setToken(e.target.value)}
      />
      <span>Fail closed: no token → every route answers 401/403.</span>
    </div>
  )
}

function Pre({ children }: { children: ReactNode }) {
  return <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded bg-black/60 p-3 font-mono text-[11px] leading-relaxed text-zinc-200">{children}</pre>
}

function ErrorLine({ j }: { j: Json | null }) {
  if (!j || j.ok !== false) return null
  return <div className="mt-2 rounded border border-red-900 bg-red-950/40 p-2 text-xs text-red-300">{String(j.error || j.stderr || `failed (HTTP ${j.httpStatus})`)}</div>
}

// ---------------------------------------------------------------- status
export function StatusPanel({ api }: { api: HubApi }) {
  const [s, setS] = useState<Json | null>(null)
  const load = useCallback(() => api.call("/api/truth-lens/status").then(setS), [api])
  useEffect(() => {
    load()
  }, [load])
  const modules = (s?.modules as Array<Json>) || []
  const kernel = s?.kernel as Json | undefined
  const integ = kernel?.integrity as Json | undefined
  return (
    <Panel title="Modules & maturity" kicker="honest labels" right={<button className="text-xs text-emerald-400" onClick={load}>refresh</button>}>
      <ErrorLine j={s} />
      {integ && (
        <div className="mb-3 text-xs text-zinc-300">
          AXIOS kernel: <Badge label={integ.ok ? "HASH MATCH" : String(integ.reason)} tone={integ.ok ? MATURITY_COLOR.TESTED : MATURITY_COLOR.DESIGNED} />{" "}
          <span className="font-mono text-zinc-500">{String(integ.sha256 || "").slice(0, 16)}…</span> · {((kernel?.sections as unknown[]) || []).length} sections
        </div>
      )}
      <ul className="space-y-2">
        {modules.map((m) => (
          <li key={String(m.id)} className="flex flex-col gap-0.5 border-b border-zinc-900 pb-2">
            <div className="flex items-center gap-2">
              <Badge label={String(m.maturity)} />
              <span className="text-sm text-zinc-100">{String(m.name)}</span>
            </div>
            <span className="text-xs text-zinc-500">{String(m.note)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

// ---------------------------------------------------------------- runs
export function useRuns(api: HubApi) {
  const [runs, setRuns] = useState<Array<Json>>([])
  useEffect(() => {
    api.call("/api/truth-lens/runs").then((j) => setRuns((j.runs as Array<Json>) || []))
  }, [api])
  return runs
}

export function RunPicker({ runs, value, onChange }: { runs: Array<Json>; value: string; onChange: (v: string) => void }) {
  return (
    <select className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">(no saved run — live only)</option>
      {runs.map((r) => (
        <option key={String(r.dir)} value={String(r.dir)}>
          [{String(r.source)}] {String(r.label)} {r.nodes ? `· ${r.nodes} nodes` : ""} {r.target ? `· ${r.target}` : ""}
        </option>
      ))}
    </select>
  )
}

// ---------------------------------------------------------------- generic result rendering
function FindingRow({ it }: { it: unknown }) {
  if (it && typeof it === "object" && ("expected" in (it as Json) || "observed" in (it as Json))) {
    const f = it as Json
    const status = Array.isArray(f.status) ? (f.status as string[]).join("/") : String(f.status ?? f.location_status ?? "")
    return (
      <li className="rounded border border-zinc-900 bg-black/30 p-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {f.entity ? <span className="font-mono text-emerald-400">[{String(f.entity)}]</span> : null}
          <Badge label={status || "—"} tone="border-amber-800 text-amber-300" />
        </div>
        <div className="mt-1 text-zinc-300">
          <span className="text-zinc-500">EXPECTED:</span> {String(f.expected ?? "")}
        </div>
        <div className="text-zinc-300">
          <span className="text-zinc-500">OBSERVED:</span> {String(f.observed ?? "")}
        </div>
      </li>
    )
  }
  return (
    <li className="rounded border border-zinc-900 bg-black/30 p-2 font-mono text-[11px] text-zinc-300">{typeof it === "string" ? it : JSON.stringify(it).slice(0, 600)}</li>
  )
}

export function ResultSections({ data }: { data: Json }) {
  const skip = new Set(["command", "credit", "rendered_at", "run_dir"])
  const entries = Object.entries(data).filter(([k]) => !skip.has(k))
  return (
    <div className="space-y-3">
      {entries.map(([k, v]) => {
        if (Array.isArray(v))
          return (
            <details key={k} open={v.length > 0 && v.length <= 25}>
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-zinc-400">
                {k} <span className="text-zinc-600">({v.length})</span>
              </summary>
              <ul className="mt-1 space-y-1">{v.length ? v.slice(0, 200).map((it, i) => <FindingRow key={i} it={it} />) : <li className="text-xs text-zinc-600">none located this run</li>}</ul>
            </details>
          )
        if (v && typeof v === "object")
          return (
            <details key={k} open>
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-zinc-400">{k}</summary>
              <div className="ml-3 mt-1 border-l border-zinc-800 pl-3">
                <ResultSections data={v as Json} />
              </div>
            </details>
          )
        return (
          <div key={k} className="text-xs text-zinc-300">
            <span className="uppercase text-zinc-500">{k}:</span> {String(v)}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- AXIOS command console
export interface CommandSpecLite {
  id: string
  label: string
  kernel: string
  needsRun: string
  canLive: boolean
  targetHint: string
  summary: string
  requires?: string
}

const GLYPH_MODES = ["PLAIN", "TONE", "SPEAK", "VEIL", "SEAL"] as const
const GLYPH_PRIVATE_VERBS = ["VEIL", "UNVEIL", "SEAL", "UNSEAL", "SPEAK", "LISTEN", "TONE", "OUTSIDER", "SHIELD", "ATTEST", "TRIAL", "ANCHORS"]
const GLYPH_TONES = [
  { act: "ASSERT", mark: "ˉ", chao: "55" },
  { act: "QUESTION", mark: "ˊ", chao: "35" },
  { act: "HYPOTHESIS", mark: "ˇ", chao: "214" },
  { act: "DENY", mark: "ˋ", chao: "51" },
  { act: "RITUAL", mark: "·", chao: "neutral" },
]
const GLYPH_AGENTS = ["AXIOS", "HEIMDALL", "SQUAD:SCOUT", "OUTSIDER"]

export function AxiosConsole({ api, commands, initial = "OSINT_RECON", lockCommand }: { api: HubApi; commands: CommandSpecLite[]; initial?: string; lockCommand?: boolean }) {
  const runs = useRuns(api)
  const [avail, setAvail] = useState<string[] | null>(null)
  useEffect(() => {
    api.call("/api/truth-lens/status").then((j) => setAvail(Array.isArray(j.availableCommands) ? (j.availableCommands as string[]) : null))
  }, [api])
  const shown = useMemo(() => (avail ? commands.filter((c) => avail.includes(c.id)) : commands.filter((c) => !c.requires)), [avail, commands])
  const [cmd, setCmd] = useState(initial)
  const spec = useMemo(() => shown.find((c) => c.id === cmd) || shown[0] || commands[0], [cmd, shown, commands])
  const [target, setTarget] = useState("")
  const [runDir, setRunDir] = useState("")
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Json | null>(null)
  useEffect(() => {
    if (!runDir && runs.length) setRunDir(String(runs[0].dir))
  }, [runs, runDir])
  // AXIOGLYPH-X (GLYPHS_PRIVATE.md): tone actuator + private mode for the GLYPH console. Typed private verbs pass through unchanged.
  const [gMode, setGMode] = useState<(typeof GLYPH_MODES)[number]>("PLAIN")
  const [gTone, setGTone] = useState<string>("ASSERT")
  const [gAgent, setGAgent] = useState("AXIOS")
  const composeTarget = (raw: string) => {
    if (spec.id !== "GLYPH") return raw
    const first = raw.split(" ", 1)[0].toUpperCase()
    if (GLYPH_PRIVATE_VERBS.includes(first) || gMode === "PLAIN") return raw
    if (gMode === "TONE") return `TONE ${raw}`
    return `${gMode} ${gTone} ${raw}`
  }
  const run = async () => {
    setBusy(true)
    setRes(null)
    const body: Json = { command: spec.id, target: composeTarget(target.trim() || spec.targetHint), live }
    if (spec.id === "GLYPH") body.asAgent = gAgent
    if (runDir && spec.needsRun !== "never") body.runDir = runDir
    setRes(await api.call("/api/truth-lens/axios", body))
    setBusy(false)
  }
  const md = (res?.markdown as Record<string, string>) || {}
  const js = (res?.json as Record<string, Json>) || {}
  const mainEntry = Object.entries(js).find(([k]) => k !== "axios_recon.json")?.[1]
  // GLYPH returns its own deterministic SVG (generated from a parsed, type-checked glyph); shown as an <img>, never injected as HTML.
  const glyphSvg = typeof mainEntry?.svg === "string" && mainEntry.svg.startsWith("<svg") ? mainEntry.svg : null
  const mainJson = mainEntry && glyphSvg ? Object.fromEntries(Object.entries(mainEntry).filter(([k]) => k !== "svg")) : mainEntry
  return (
    <Panel title={lockCommand ? spec.label : "AXIOS // command console"} kicker={`kernel ${spec.kernel}`}>
      <div className="grid gap-2 md:grid-cols-[14rem_1fr]">
        {!lockCommand && (
          <select className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" value={cmd} onChange={(e) => setCmd(e.target.value)}>
            {shown.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id}
              </option>
            ))}
          </select>
        )}
        <input
          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100 md:col-start-2"
          placeholder={spec.targetHint}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
      </div>
      {spec.id === "GLYPH" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-zinc-500">mode</span>
          <select className="rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 text-zinc-100" value={gMode} onChange={(e) => setGMode(e.target.value as (typeof GLYPH_MODES)[number])}>
            {GLYPH_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <span className="text-zinc-500">tone</span>
          {GLYPH_TONES.map((t) => (
            <button
              key={t.act}
              title={`${t.act} · Chao ${t.chao}`}
              onClick={() => setGTone(t.act)}
              className={`rounded border px-2 py-0.5 font-mono ${gTone === t.act ? "border-amber-400 text-amber-300" : "border-zinc-700 text-zinc-400"}`}
            >
              {t.mark} {t.act}
            </button>
          ))}
          <span className="text-zinc-500">as</span>
          <select className="rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 text-zinc-100" value={gAgent} onChange={(e) => setGAgent(e.target.value)}>
            {GLYPH_AGENTS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <span className="text-zinc-600">keys stay on the box; an agent outside the roster is &apos;lay&apos; and cannot unveil</span>
        </div>
      )}
      <p className="mt-2 text-xs text-zinc-500">{spec.summary}</p>
      <div className="mt-2 grid gap-2 md:grid-cols-[1fr_auto_auto]">
        {spec.needsRun !== "never" ? <RunPicker runs={runs} value={runDir} onChange={setRunDir} /> : <span className="text-xs text-zinc-500">AXIOS memory file (append-only)</span>}
        <label className={`flex items-center gap-1 text-xs ${spec.canLive ? "text-amber-300" : "text-zinc-600"}`}>
          <input type="checkbox" disabled={!spec.canLive} checked={live && spec.canLive} onChange={(e) => setLive(e.target.checked)} /> Live (searches the web)
        </label>
        <button disabled={busy} onClick={run} className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
          {busy ? "running…" : `AXIOS // ${spec.id}`}
        </button>
      </div>
      <ErrorLine j={res} />
      {res && (
        <div className="mt-3 space-y-3">
          <div className="font-mono text-[11px] text-zinc-500">
            {String(res.command)} · {String(res.ms)} ms · {res.live ? "LIVE" : "offline"} · exit {String(res.exitCode)}
          </div>
          {glyphSvg ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt="AXIOGLYPH logoform" className="h-48 w-48 rounded border border-zinc-800" src={`data:image/svg+xml;utf8,${encodeURIComponent(glyphSvg)}`} />
          ) : null}
          {md["axios_recon.md"] ? <Pre>{md["axios_recon.md"]}</Pre> : null}
          {js["axios_recon.json"]?.ARTIFACTS ? <ReconSong api={api} artifacts={js["axios_recon.json"].ARTIFACTS as Json} /> : null}
          {js["song.json"] ? <SongResult api={api} song={js["song.json"]} /> : mainJson ? <ResultSections data={mainJson} /> : null}
          {!md["axios_recon.md"] && !mainJson && res.stdout ? <Pre>{String(res.stdout)}</Pre> : null}
        </div>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------- hunt
export function HuntPanel({ api }: { api: HubApi }) {
  const [target, setTarget] = useState("")
  const [iterations, setIterations] = useState(2)
  const [absence, setAbsence] = useState(true)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Json | null>(null)
  const go = async () => {
    setBusy(true)
    setRes(null)
    setRes(await api.call("/api/truth-lens/hunt", { target, iterations, absence, live: confirm }))
    setBusy(false)
  }
  return (
    <Panel title="Hunt (Operator Method §32 loop)" kicker="live · polite">
      <p className="mb-2 text-xs text-zinc-500">
        Observe → strip assumptions → terminology tree → search → pivot → cross-reference → map contradictions and absence → disconfirm → grade. Robots.txt and budgets respected; blocks
        are logged as evidence, never retried under another identity.
      </p>
      <div className="grid gap-2 md:grid-cols-[1fr_6rem_auto_auto_auto]">
        <input className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100" placeholder="US10144532B2 inertial mass reduction craft" value={target} onChange={(e) => setTarget(e.target.value)} />
        <input type="number" min={1} max={4} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" value={iterations} onChange={(e) => setIterations(Number(e.target.value) || 2)} />
        <label className="flex items-center gap-1 text-xs text-zinc-300">
          <input type="checkbox" checked={absence} onChange={(e) => setAbsence(e.target.checked)} /> absence
        </label>
        <label className="flex items-center gap-1 text-xs text-amber-300">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> I confirm a live run
        </label>
        <button disabled={busy || !target.trim() || !confirm} onClick={go} className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
          {busy ? "hunting… (minutes)" : "Hunt"}
        </button>
      </div>
      <ErrorLine j={res} />
      {res?.report ? (
        <div className="mt-3">
          <div className="mb-1 font-mono text-[11px] text-zinc-500">run saved: {String(res.runDir)} (now selectable as a saved run)</div>
          <Pre>{String(res.report)}</Pre>
        </div>
      ) : null}
    </Panel>
  )
}

// ---------------------------------------------------------------- evidence grading
export function EvidenceGrader({ api }: { api: HubApi }) {
  const [tax, setTax] = useState<Json | null>(null)
  const [oldS, setOld] = useState("CORRELATED")
  const [newS, setNew] = useState("DOCUMENTED")
  const [newSource, setNewSource] = useState(false)
  const [conf, setConf] = useState(0.6)
  const [url, setUrl] = useState("")
  const [res, setRes] = useState<Json | null>(null)
  useEffect(() => {
    api.call("/api/truth-lens/evidence").then(setTax)
  }, [api])
  const t = (tax?.result as Json) || {}
  const kernelStates = Object.keys((t.kernel_states as Json) || {})
  const tiers = (t.source_tiers as Record<string, string>) || {}
  const grade = async () => setRes(await api.call("/api/truth-lens/evidence", { old: oldS || undefined, new: newS, new_source: newSource, confidence: conf, url: url || undefined }))
  const r = (res?.result as Json) || null
  return (
    <Panel title="Evidence grading" kicker="kernel §7 · §21 · §27">
      <ErrorLine j={tax} />
      <div className="mb-3 flex flex-wrap gap-1">
        {kernelStates.map((s) => (
          <Badge key={s} label={s} tone={((t.evidential as string[]) || []).includes(((t.kernel_states as Json) || {})[s] as string) ? MATURITY_COLOR.TESTED : s === "DISPROVEN" ? "border-red-800 text-red-300" : MATURITY_COLOR.DESIGNED} />
        ))}
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        <label className="text-xs text-zinc-400">
          current state
          <select className="mt-1 w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" value={oldS} onChange={(e) => setOld(e.target.value)}>
            <option value="">(new claim)</option>
            {kernelStates.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-zinc-400">
          proposed state
          <select className="mt-1 w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" value={newS} onChange={(e) => setNew(e.target.value)}>
            {kernelStates.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-zinc-400">
          confidence (0.0–1.0): {conf.toFixed(1)}
          <input type="range" min={0} max={1} step={0.2} value={conf} onChange={(e) => setConf(Number(e.target.value))} className="w-full" />
        </label>
        <label className="text-xs text-zinc-400">
          source URL (for §21 tier)
          <input className="mt-1 w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://patents.google.com/…" />
        </label>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <label className="flex items-center gap-1 text-xs text-zinc-300">
          <input type="checkbox" checked={newSource} onChange={(e) => setNewSource(e.target.checked)} /> cites a NEW source (not already cited)
        </label>
        <button onClick={grade} className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white">
          Grade
        </button>
      </div>
      <ErrorLine j={res} />
      {r && (
        <div className={`mt-3 rounded border p-2 text-xs ${r.allowed ? "border-emerald-800 text-emerald-300" : "border-red-800 text-red-300"}`}>
          <div className="font-semibold">{String(r.verdict)}</div>
          <div className="text-zinc-400">
            {r.old ? `${r.old} → ` : ""}
            {String(r.new)} · {String(r.class)} {r.is_promotion ? "· promotion" : ""}
          </div>
          {r.confidence ? <div className="text-zinc-400">confidence {String((r.confidence as Json).unit)} — {String((r.confidence as Json).label)}</div> : null}
          {r.source_tier ? <div className="text-zinc-400">{String((r.source_tier as Json).label)} — {String((r.source_tier as Json).basis)}</div> : null}
        </div>
      )}
      {Object.keys(tiers).length > 0 && (
        <ul className="mt-3 grid gap-0.5 text-[11px] text-zinc-500">
          {Object.entries(tiers).map(([k, v]) => (
            <li key={k}>{v}</li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------- memory
export function MemoryPanel({ api }: { api: HubApi }) {
  const [q, setQ] = useState("")
  const [res, setRes] = useState<Json | null>(null)
  const [up, setUp] = useState("")
  const [upRes, setUpRes] = useState<Json | null>(null)
  const recall = async () => setRes(await api.call(`/api/truth-lens/memory?q=${encodeURIComponent(q)}`))
  const upload = async () => setUpRes(await api.call("/api/truth-lens/axios", { command: "MEMORY_UPLOAD", target: up }))
  const r = (res?.result as Json) || null
  const items = (r?.items as Array<Json>) || []
  const chain = r?.chain as Json | undefined
  return (
    <Panel title="AXIOS memory" kicker="append-only · hash-chained · §23–§25 · §37">
      <div className="flex gap-2">
        <input className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" placeholder="recall query" value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={recall} className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white">
          MEMORY_RECALL
        </button>
      </div>
      <ErrorLine j={res} />
      {r && (
        <div className="mt-2 text-xs">
          {chain ? <div className="mb-1 text-zinc-500">chain: {chain.ok ? "intact" : "BROKEN"} · {chain.ok ? `${String(chain.lines)} lines` : `broken at line ${String(chain.broken_at_line)}`}</div> : null}
          {items.length === 0 ? (
            <div className="font-mono text-amber-300">NO VERIFIED MEMORY FOUND</div>
          ) : (
            <ul className="space-y-1">
              {items.map((it, i) => (
                <li key={i} className="rounded border border-zinc-900 bg-black/30 p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge label={String(it.label)} tone="border-emerald-800 text-emerald-300" />
                    <Badge label={String(it["EVIDENCE CLASS"])} />
                    <span className="text-zinc-500">conf {String(it.CONFIDENCE)} · last verified {String(it["LAST VERIFIED"])}</span>
                  </div>
                  <div className="mt-1 text-zinc-100">{String(it.SUBJECT)}</div>
                  <div className="text-zinc-400">{String(it.RAW).slice(0, 400)}</div>
                  {(it.CONTRADICTIONS as unknown[])?.length ? <div className="text-amber-300">contradicts: {(it.CONTRADICTIONS as string[]).join(", ")}</div> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <details className="mt-3">
        <summary className="cursor-pointer text-xs text-zinc-400">MEMORY_UPLOAD (JSON item; evidential classes need a source url/ref)</summary>
        <textarea
          className="mt-1 h-28 w-full rounded border border-zinc-700 bg-zinc-900 p-2 font-mono text-[11px] text-zinc-100"
          placeholder='{"type":"PATENT","subject":"US10144532B2","raw":"…","source":{"kind":"web","url":"https://patents.google.com/patent/US10144532B2/en"},"evidence_class":"DOCUMENTED","confidence":0.8,"origin":"primary"}'
          value={up}
          onChange={(e) => setUp(e.target.value)}
        />
        <button onClick={upload} className="rounded bg-zinc-700 px-3 py-1 text-xs font-semibold text-white">
          MEMORY_UPLOAD
        </button>
        <ErrorLine j={upRes} />
        {upRes?.ok ? <Pre>{String(upRes.stdout).slice(0, 4000)}</Pre> : null}
      </details>
    </Panel>
  )
}

// ---------------------------------------------------------------- pattern board
const COLS = ["SIGNAL", "PATTERN", "RESONANT MATCH", "TESTING", "CONFIRMED", "KILLED"]

export function PatternBoard({ api }: { api: HubApi }) {
  const runs = useRuns(api)
  const [res, setRes] = useState<Json | null>(null)
  const [runDir, setRunDir] = useState("")
  const [busy, setBusy] = useState(false)
  const [runRes, setRunRes] = useState<Json | null>(null)
  const [mv, setMv] = useState({ patternId: "", column: "TESTING", why: "", source: "" })
  const load = useCallback(() => api.call("/api/truth-lens/patterns").then(setRes), [api])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (!runDir && runs.length) setRunDir(String(runs[0].dir))
  }, [runs, runDir])
  const status = String(res?.status || "…")
  const board = (res?.board as Record<string, Array<Json>>) || {}
  const nf = res?.noise_floor as Json | undefined
  const top = (res?.top_matches as Array<Json>) || []
  const resonate = async () => {
    setBusy(true)
    setRunRes(await api.call("/api/truth-lens/axios", { command: "RESONANCE", target: String(runs.find((r) => r.dir === runDir)?.label || "run"), runDir }))
    setBusy(false)
    load()
  }
  const move = async () => {
    setBusy(true)
    setRunRes(await api.call("/api/truth-lens/axios", { command: "PATTERN_BOARD", target: String(res?.target || "board"), move: mv }))
    setBusy(false)
    load()
  }
  return (
    <Panel title="Pattern board" kicker="resonance engine · kanban" right={<Badge label={status} tone={status === "BUILT" ? MATURITY_COLOR.TESTED : MATURITY_COLOR.NOT_BUILT} />}>
      <ErrorLine j={res} />
      {res?.note ? <p className="text-xs text-zinc-500">{String(res.note)}</p> : null}
      {status !== "NOT_BUILT" && (
        <div className="mt-2 grid gap-2 md:grid-cols-[1fr_auto]">
          <RunPicker runs={runs} value={runDir} onChange={setRunDir} />
          <button disabled={busy || !runDir} onClick={resonate} className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
            {busy ? "encoding…" : "AXIOS // RESONANCE"}
          </button>
        </div>
      )}
      <ErrorLine j={runRes} />
      {status === "BUILT" && (
        <>
          <div className="mt-2 font-mono text-[11px] text-zinc-500">
            {String(res?.target)} · {String(res?.n_patterns)} patterns · {String(res?.clusters ?? "?")} clusters · noise floor {String(nf?.floor)} (q{String(nf?.quantile)} of {String(nf?.trials)} shuffles) ·{" "}
            {String(res?.generated_at)}
          </div>
          <div className="mt-2 grid gap-2 overflow-x-auto md:grid-cols-3 2xl:grid-cols-6">
            {COLS.map((c) => (
              <div key={c} className="min-w-[12rem] rounded border border-zinc-800 bg-black/30 p-2">
                <div className="mb-1 text-[11px] font-semibold tracking-wide text-amber-200">
                  {c} <span className="text-zinc-500">{(board[c] || []).length}</span>
                </div>
                <div className="max-h-96 space-y-1 overflow-y-auto">
                  {(board[c] || []).slice(0, 60).map((card) => {
                    const m = (card.best_match as Json) || null
                    return (
                      <div key={String(card.id)} className="rounded border border-zinc-800 bg-zinc-900/70 p-1.5 text-[11px]">
                        <div className="text-sky-300">{String(card.kind)}</div>
                        <div className="text-zinc-200">{String(card.summary).slice(0, 180)}</div>
                        <div className="text-zinc-500">{String(card.reason).slice(0, 160)}</div>
                        <PatternCardMedia api={api} card={card} />
                        {m ? (
                          <div className="text-amber-300">
                            ↔ {String(m.b_subject)} · {String(m.score)} vs floor {String(m.noise_floor)}
                          </div>
                        ) : null}
                        <button className="font-mono text-[10px] text-zinc-600 hover:text-emerald-400" onClick={() => setMv((x) => ({ ...x, patternId: String(card.id) }))}>
                          {String(card.id)} · {String(card.evidence_class)}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
          {top.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-zinc-400">Top matches above the noise floor ({top.length}) — each asks WHY ARE THESE CONNECTED?</summary>
              <ul className="mt-1 space-y-1">
                {top.map((m, i) => (
                  <li key={i} className="rounded border border-zinc-900 bg-black/30 p-2 text-[11px]">
                    <div className="text-amber-300">
                      {String(m.a_subject)} ↔ {String(m.b_subject)} · score {String(m.score)} (margin {String(m.margin)})
                    </div>
                    <div className="text-violet-300">{String(m.why_connected)}</div>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-zinc-400">Move a card (appended; CONFIRMED needs a NEW source url/ref)</summary>
            <div className="mt-1 grid gap-1 md:grid-cols-4">
              <input className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-100" placeholder="pat:…" value={mv.patternId} onChange={(e) => setMv({ ...mv, patternId: e.target.value })} />
              <select className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100" value={mv.column} onChange={(e) => setMv({ ...mv, column: e.target.value })}>
                {COLS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <input className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100" placeholder="why" value={mv.why} onChange={(e) => setMv({ ...mv, why: e.target.value })} />
              <input className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100" placeholder="new source url/ref" value={mv.source} onChange={(e) => setMv({ ...mv, source: e.target.value })} />
            </div>
            <button disabled={busy || !mv.patternId || !mv.why} onClick={move} className="mt-1 rounded bg-zinc-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
              Move
            </button>
          </details>
        </>
      )}
      <p className="mt-2 text-[11px] text-zinc-600">Scores are measured similarity with the evidence behind them — never an invented resonance number. Matches are HYPOTHESIS proposals.</p>
    </Panel>
  )
}

// ---------------------------------------------------------------- case song (AXIOS // SONG)
/** Media needs the hub token, so it is fetched with the Authorization header and played from a blob URL. */
function useMediaUrl(api: HubApi, file: string | undefined) {
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!file) return
    let revoke: string | null = null
    let cancelled = false
    const headers: Record<string, string> = api.token ? { Authorization: `Bearer ${api.token}` } : {}
    fetch(`/api/truth-lens/song?file=${encodeURIComponent(file)}`, { headers, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as Json).error as string || `HTTP ${r.status}`)
        return r.blob()
      })
      .then((b) => {
        if (cancelled) return
        revoke = URL.createObjectURL(b)
        setUrl(revoke)
      })
      .catch((e: unknown) => !cancelled && setErr(String(e instanceof Error ? e.message : e)))
    return () => {
      cancelled = true
      if (revoke) URL.revokeObjectURL(revoke)
    }
  }, [api.token, file])
  return { url, err }
}

/**
 * Per-pattern glyph + tone on a board card. The tone summary/spectrum come from the partials the
 * resonance engine recorded for this card (anchors.tone_partials) — never computed or invented here.
 * Glyph PNG + tone WAV are the engine's own renders, fetched only when the operator opens them.
 */
function PatternCardMedia({ api, card }: { api: HubApi; card: Json }) {
  const [open, setOpen] = useState(false)
  const tone = parseTone(card)
  const summary = toneSummary(tone)
  const bars = toneBars(tone)
  const glyphFile = typeof card.glyph_file === "string" ? card.glyph_file : undefined
  const toneFile = typeof card.tone_file === "string" ? card.tone_file : undefined
  if (!summary && !glyphFile && !toneFile) {
    return <div className="text-[10px] text-zinc-600">glyph/tone: not rendered for this card (re-run AXIOS // RESONANCE)</div>
  }
  return (
    <div className="mt-0.5">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-1 text-left text-[10px] text-emerald-300/80 hover:text-emerald-300">
        {bars.length > 0 ? (
          <svg width="96" height="24" viewBox="0 0 96 24" aria-label="tone partials" className="shrink-0 rounded bg-black/40">
            {bars.map((b, i) => (
              <rect key={i} x={b.x - 1} y={24 - b.h} width="2" height={b.h} fill="currentColor">
                <title>{`${b.hz} Hz`}</title>
              </rect>
            ))}
          </svg>
        ) : null}
        <span className="truncate">{summary || "tone partials not recorded (older board)"}</span>
        <span className="ml-auto text-zinc-600">{open ? "▾" : "▸"}</span>
      </button>
      {open ? <PatternCardMediaOpen api={api} glyph={glyphFile} wav={toneFile} /> : null}
    </div>
  )
}

function PatternCardMediaOpen({ api, glyph, wav }: { api: HubApi; glyph?: string; wav?: string }) {
  const g = useMediaUrl(api, glyph)
  const a = useMediaUrl(api, wav)
  return (
    <div className="mt-1 grid grid-cols-[4rem_1fr] items-center gap-1">
      {g.url ? (
        <img src={g.url} alt="pattern glyph" className="h-16 w-16 rounded border border-zinc-800" />
      ) : (
        <div className="flex h-16 w-16 items-center justify-center rounded border border-zinc-900 text-[9px] text-zinc-600">{g.err ? "glyph n/a" : glyph ? "…" : "no glyph"}</div>
      )}
      {a.url ? <audio controls src={a.url} className="h-8 w-full" /> : <div className="text-[10px] text-zinc-600">{a.err ? `tone: ${a.err}` : wav ? "loading…" : "no tone file"}</div>}
    </div>
  )
}

function SongTrack({ api, label, wav, glyph, sub }: { api: HubApi; label: string; wav?: string; glyph?: string; sub?: string }) {
  const a = useMediaUrl(api, wav)
  const g = useMediaUrl(api, glyph)
  return (
    <div className="rounded border border-zinc-800 bg-black/30 p-2">
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="font-semibold tracking-wide text-amber-200">{label}</span>
        {sub ? <span className="text-zinc-500">{sub}</span> : null}
      </div>
      {g.url ? <img src={g.url} alt={`${label} glyph`} className="mb-1 aspect-square w-full rounded border border-zinc-900" /> : null}
      {a.url ? <audio controls src={a.url} className="w-full" /> : <div className="text-[11px] text-zinc-600">{a.err ? `audio: ${a.err}` : wav ? "loading…" : "no audio"}</div>}
      {wav ? <div className="mt-1 break-all font-mono text-[10px] text-zinc-600">{wav}</div> : null}
    </div>
  )
}

function DriftLine({ name, row, floor }: { name: string; row?: Json; floor?: unknown }) {
  if (!row) return null
  return (
    <div className="text-xs text-zinc-300">
      <span className="font-mono text-emerald-400">{name}</span> structural {String(row.structural)} · text {String(row.text)}
      {floor !== undefined ? <> · floor {String(floor)}</> : null}
      {row.margin !== undefined ? <> · margin {String(row.margin)}</> : null}
      {row.verdict ? <div className="text-amber-300">{String(row.verdict)}</div> : null}
    </div>
  )
}

export function SongResult({ api, song }: { api: HubApi; song: Json }) {
  const songs = (song.songs as Record<string, Json>) || {}
  const d = (song.drift as Json) || {}
  const nf = (d.noise_floor as Json) || {}
  const res = (d.residue as Json) || {}
  const un = (d.unrelated_level as Json) || {}
  const added = (res.edges_added_among_seed as Array<Json>) || []
  return (
    <div className="space-y-2">
      <div className="font-mono text-[11px] text-zinc-500">
        {String(song.command)} · seed: {String(song.seed_basis)} · mode {String(song.phase_mode)}
      </div>
      <div className="grid gap-2 md:grid-cols-3">
        {(["start", "end", "return"] as const).map((p) => {
          const s = songs[p] || {}
          const c = (s.counts as Json) || {}
          return (
            <SongTrack
              key={p}
              api={api}
              label={`${p.toUpperCase()} [${String(s.source ?? "?")}]`}
              wav={s.wav as string | undefined}
              glyph={s.glyph as string | undefined}
              sub={`${String(c.nodes ?? "?")} nodes · ${String(c.edges ?? "?")} edges · ${((s.patterns as unknown[]) || []).length} tones`}
            />
          )
        })}
      </div>
      <SongTrack api={api} label="ARC (start → end → return)" wav={song.arc_wav as string | undefined} />
      <div className="rounded border border-zinc-800 bg-black/30 p-2">
        <div className="text-xs text-zinc-400">
          drift score <span className="font-mono text-emerald-300">{String(d.drift_score)}</span> · residue score <span className="font-mono text-emerald-300">{String(d.residue_score)}</span> · noise floor{" "}
          {String(nf.structural)} (bootstrap q99) · unrelated ≥ {String(un.structural_q01)}
        </div>
        <DriftLine name="start → end" row={d.start_to_end as Json} floor={nf.structural} />
        <DriftLine name="start → return" row={d.start_to_return as Json} floor={(d.start_to_return as Json)?.floor} />
        <DriftLine name="end → return" row={d.end_to_return as Json} />
        {added.length > 0 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-[11px] text-zinc-400">Residue: {added.length} links later work attached to the seed (check each)</summary>
            <ul className="mt-1 space-y-0.5">
              {added.slice(0, 80).map((e, i) => (
                <li key={i} className="font-mono text-[10px] text-zinc-400">
                  {String(e.from)} —{String(e.relation)}→ {String(e.to)} {e.why ? <span className="text-zinc-600">· {String(e.why)}</span> : null}
                </li>
              ))}
            </ul>
          </details>
        )}
        <p className="mt-1 text-[11px] text-zinc-600">{String(d.metric || "")}</p>
        <p className="text-[11px] text-zinc-600">{String(song.note || "")}</p>
      </div>
    </div>
  )
}

function ReconSong({ api, artifacts }: { api: HubApi; artifacts: Json }) {
  const s = (artifacts.song as Json) || {}
  if (s.status !== "ok") return <div className="text-xs text-zinc-500">SONG artifact: {String(s.error || "not rendered")}</div>
  return (
    <div className="space-y-1">
      <div className="text-xs text-zinc-400">
        SONG artifact · drift {String(s.drift_score)} vs floor {String(s.noise_floor)} → <span className="text-amber-300">{String(s.start_to_end)}</span> · residue {String(s.residue_score)} →{" "}
        <span className="text-amber-300">{String(s.start_to_return)}</span>
      </div>
      <div className="grid gap-2 md:grid-cols-4">
        <SongTrack api={api} label="START" wav={s.start_wav as string} />
        <SongTrack api={api} label="END" wav={s.end_wav as string} />
        <SongTrack api={api} label="RETURN" wav={s.return_wav as string} />
        <SongTrack api={api} label="ARC" wav={s.arc_wav as string} />
      </div>
    </div>
  )
}

export function SongPanel({ api }: { api: HubApi }) {
  const runs = useRuns(api)
  const [runDir, setRunDir] = useState("")
  const [target, setTarget] = useState("")
  const [phase, setPhase] = useState("auto")
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Json | null>(null)
  useEffect(() => {
    if (!runDir && runs.length) setRunDir(String(runs[0].dir))
  }, [runs, runDir])
  const run = async () => {
    setBusy(true)
    setRes(null)
    const label = String(runs.find((r) => r.dir === runDir)?.label || "case")
    setRes(await api.call("/api/truth-lens/axios", { command: "SONG", target: target.trim() || label, runDir, phase }))
    setBusy(false)
  }
  const js = (res?.json as Record<string, Json>) || {}
  return (
    <Panel title="Case song + drift" kicker="AXIOS // SONG :: case">
      <p className="text-xs text-zinc-500">
        Start / end / return songs of a case and a drift score. <b>auto</b> builds all three from one saved run (start = the hunt&apos;s iteration-1 seed). <b>start / end / return</b> stamp that
        phase from the picked run into the case dir, so a later session can stamp the next one. Drift only counts above the noise floor.
      </p>
      <div className="mt-2 grid gap-2 md:grid-cols-[1fr_10rem_7rem_auto]">
        <RunPicker runs={runs} value={runDir} onChange={setRunDir} />
        <input className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100" placeholder="case (e.g. US10144532B2)" value={target} onChange={(e) => setTarget(e.target.value)} />
        <select className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" value={phase} onChange={(e) => setPhase(e.target.value)}>
          {["auto", "start", "end", "return"].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <button disabled={busy || !runDir} onClick={run} className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
          {busy ? "rendering…" : "AXIOS // SONG"}
        </button>
      </div>
      <ErrorLine j={res} />
      {js["song.json"] ? (
        <div className="mt-3">
          <SongResult api={api} song={js["song.json"]} />
        </div>
      ) : null}
    </Panel>
  )
}

// ---------------------------------------------------------------- engagement gate
export function EngagementPanel({ api }: { api: HubApi }) {
  const [st, setSt] = useState<Json | null>(null)
  const [scopeId, setScopeId] = useState("")
  const [target, setTarget] = useState("")
  const [att, setAtt] = useState("")
  const [tok, setTok] = useState("")
  const [res, setRes] = useState<Json | null>(null)
  useEffect(() => {
    api.call("/api/truth-lens/engagement").then(setSt)
  }, [api])
  const r = (st?.result as Json) || {}
  const scopes = (st?.scopes as Array<Json>) || []
  const gate = ((res?.result as Json)?.gate as Json) || null
  return (
    <Panel title="ENGAGEMENT_ONLY UA / client-hint option" kicker="authorized pentests · off by default" right={<Badge label={r.present ? (r.stage1_enabled ? "STAGE 1 ON" : "LOCKED") : "NOT_BUILT"} />}>
      <ErrorLine j={st} />
      <p className="text-xs text-zinc-500">
        For red-team engagements on scoped targets only. The hub checks the gate here; it never sends traffic with this option, and the Truth Lens research path always uses the research UA.
      </p>
      {r.present ? (
        <>
          <ul className="mt-2 list-disc pl-4 text-[11px] text-zinc-400">
            {((r.ladder as string[]) || []).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="mt-2 grid gap-1 md:grid-cols-3">
            <select className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100" value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
              <option value="">(pick a hub engagement scope)</option>
              {scopes.map((s) => (
                <option key={String(s.id)} value={String(s.id)}>
                  {String(s.name)} {s.active ? "" : "(inactive)"}
                </option>
              ))}
            </select>
            <input className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100" placeholder="target host / URL" value={target} onChange={(e) => setTarget(e.target.value)} />
            <input className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100" placeholder='"authorized under scope <id>"' value={att} onChange={(e) => setAtt(e.target.value)} />
          </div>
          <input className="mt-1 w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-100" placeholder={r.strict_glyph_attest ? "AXA1·… priest-signed glyph token (required: strict mode)" : "AXA1·… glyph token (legacy phrase mode on this host)"} value={tok} onChange={(e) => setTok(e.target.value)} />
          <button onClick={async () => setRes(await api.call("/api/truth-lens/engagement", { scopeId, target, attestation: att, glyphToken: tok }))} className="mt-1 rounded bg-zinc-700 px-3 py-1 text-xs font-semibold text-white">
            Check gate
          </button>
          {gate ? (
            <div className={`mt-2 text-xs ${gate.allowed ? "text-emerald-300" : "text-amber-300"}`}>
              {gate.allowed ? "ALLOWED" : "REFUSED"} at stage {String(gate.stage)} — {String(gate.reason)}
            </div>
          ) : null}
        </>
      ) : null}
    </Panel>
  )
}

// ---------------------------------------------------------------- docs
export function KernelDocs({ api, docs }: { api: HubApi; docs: Array<{ id: string; title: string }> }) {
  const [id, setId] = useState(docs[0]?.id || "kernel")
  const [res, setRes] = useState<Json | null>(null)
  useEffect(() => {
    api.call(`/api/truth-lens/kernel?doc=${id}`).then(setRes)
  }, [api, id])
  return (
    <Panel title="Kernel & method docs" kicker="verbatim · USER-ORIGINATED">
      <div className="mb-2 flex flex-wrap gap-1">
        {docs.map((d) => (
          <button key={d.id} onClick={() => setId(d.id)} className={`rounded border px-2 py-0.5 text-[11px] ${d.id === id ? "border-emerald-600 text-emerald-300" : "border-zinc-700 text-zinc-400"}`}>
            {d.title}
          </button>
        ))}
      </div>
      <ErrorLine j={res} />
      {res?.ok ? res.present ? <Pre>{String(res.text)}</Pre> : <div className="text-xs text-zinc-500">{String(res.file)} is not in this checkout.</div> : null}
    </Panel>
  )
}
