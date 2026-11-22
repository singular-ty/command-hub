/**
 * SignalFrame browser console inspection API (G).
 *
 * Read-heavy: `window.signalframe.status()`, `.frames.list()`, `.inspect(id)`, `.mesh.status()`,
 * `.transports()`, `.events.recent(n)`, `.help()`. Every return value passes `redactForConsole`
 * (no tokens, keys, cookies, tickets, private keys). Message BODIES are never returned — lengths only.
 *
 * Mutating calls (whisper / vision / ghostlog.write / addInjection / bridge.publish|start|stop /
 * _heimdall handle / CommandHubDev.whisper) answer `developer_mode_required` until developer mode is
 * explicitly enabled with `signalframe.dev.enable()` — itself only allowed when the build is a dev
 * build (`NODE_ENV=development`) or `NEXT_PUBLIC_SIGNALFRAME_DEV_CONSOLE=1`. Dev mode is per-tab
 * (sessionStorage). Server routes stay guarded regardless; this is defence-in-depth, not auth.
 *
 * Add-only: existing window.signalframe keys are kept; mutators are wrapped, not removed.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { Frame } from "@/types/signalframe"

export const CONSOLE_API_VERSION = "sf-console-1"
const DEV_KEY = "sf.devConsole"
const EVENTS_MAX = 200
const HOLD = { lattice_sync: false as const, hold: "HOLD_VYRNA_UNSYNC" as const }

// ── redaction ────────────────────────────────────────────────────────────────

const SECRET_KEY =
  /(token(?!s$|Count$)|secret|passw|cookie|authori[sz]ation|api[-_]?key|private[-_]?key|privkey|ticket|credential|bearer|session[-_]?id|csrf|signature|\bsig\b|hmac)/i
const SECRET_VALUE = [
  /^\s*bearer\s+\S+/i,
  /eyJ[\w-]{8,}\.[\w-]{8,}\./, // JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /^r1\.\d+\.[^.]+\.[^.]+\.[^.]+$/, // relay ticket format
  /\b(sk|pk|rk|ghp|gho|ghs|github_pat|xox[abprs])[-_][A-Za-z0-9_-]{16,}/,
]

export function redactForConsole(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === "string") return SECRET_VALUE.some((re) => re.test(value)) ? "[redacted]" : value
  if (typeof value === "number" || typeof value === "boolean") return value
  if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") return undefined
  if (depth > 6) return "[depth]"
  const obj = value as object
  if (seen.has(obj)) return "[cycle]"
  seen.add(obj)
  if (Array.isArray(obj)) return obj.slice(0, 500).map((v) => redactForConsole(v, depth + 1, seen))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (SECRET_KEY.test(k)) {
      out[k] = "[redacted]"
      continue
    }
    const r = redactForConsole(v, depth + 1, seen)
    if (r !== undefined) out[k] = r
  }
  return out
}

// ── sources (registered by the page; injectable for tests) ───────────────────

export type ConsoleEventMeta = {
  id: string
  channel: string
  from: string
  source: string
  bodyLen: number
  at: string
}

export type ConsoleSources = {
  frames?: () => Frame[]
  bridgeStatus?: () => unknown
  registry?: () => { status: unknown; transports: Array<{ id: string; kind: string; connected: boolean }> }
  fetchJson?: (path: string) => Promise<{ status: number; json: unknown }>
  devAllowed?: () => boolean
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null
}

const sources: ConsoleSources = {}
const events: ConsoleEventMeta[] = []

export function setConsoleSources(s: ConsoleSources): void {
  Object.assign(sources, s)
}

/** Record event METADATA only (never the body). */
export function recordConsoleEvent(ev: { id?: unknown; channel?: unknown; from?: unknown; source?: unknown; body?: unknown; bodyLen?: unknown; createdAt?: unknown }): void {
  events.push({
    id: typeof ev.id === "string" ? ev.id : "?",
    channel: typeof ev.channel === "string" ? ev.channel : "?",
    from: typeof ev.from === "string" ? ev.from.slice(0, 64) : "?",
    source: typeof ev.source === "string" ? ev.source : "?",
    bodyLen: typeof ev.bodyLen === "number" ? ev.bodyLen : typeof ev.body === "string" ? ev.body.length : 0,
    at: typeof ev.createdAt === "string" ? ev.createdAt : new Date().toISOString(),
  })
  if (events.length > EVENTS_MAX) events.splice(0, events.length - EVENTS_MAX)
}

export function __resetConsoleApiForTests(): void {
  for (const k of Object.keys(sources)) delete (sources as Record<string, unknown>)[k]
  events.length = 0
}

// ── developer mode ───────────────────────────────────────────────────────────

export function devModeAllowed(): boolean {
  if (sources.devAllowed) return sources.devAllowed()
  return process.env.NODE_ENV === "development" || process.env.NEXT_PUBLIC_SIGNALFRAME_DEV_CONSOLE === "1"
}

function storage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  if (sources.storage !== undefined) return sources.storage
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null
  } catch {
    return null
  }
}

export function devModeEnabled(): boolean {
  if (!devModeAllowed()) return false
  try {
    return storage()?.getItem(DEV_KEY) === "1"
  } catch {
    return false
  }
}

const DEV_REQUIRED = {
  ok: false as const,
  error: "developer_mode_required",
  detail: "Mutating console calls need explicit developer mode: signalframe.dev.enable()",
  ...HOLD,
}

// ── read API ─────────────────────────────────────────────────────────────────

function frameSummary(f: Frame) {
  return {
    id: f.id,
    title: f.title,
    messageCount: f.messages.length,
    lastActivity: f.metadata?.lastActivity ?? null,
    syncState: f.metadata?.syncState ?? "unknown",
    isActive: f.isActive,
    isMinimized: f.isMinimized,
    isMuted: Boolean(f.isMuted),
    inputMode: f.inputMode,
    templateId: f.templateId ?? null,
    preferSeat: f.preferSeat ?? null,
    mirrorSourceId: f.mirrorSourceId ?? null,
    forkSourceId: f.forkSourceId ?? null,
  }
}

function listFrames() {
  const fs = sources.frames?.()
  if (!fs) return { ok: false as const, error: "frames_source_not_registered", frames: [] as ReturnType<typeof frameSummary>[], ...HOLD }
  return { ok: true as const, count: fs.length, frames: fs.map(frameSummary), ...HOLD }
}

function inspectFrame(id: unknown) {
  if (typeof id !== "string" || !id) return { ok: false as const, error: "frame_id_required", ...HOLD }
  const f = sources.frames?.().find((x) => x.id === id)
  if (!f) return { ok: false as const, error: "frame_not_found", id, ...HOLD }
  return {
    ok: true as const,
    frame: {
      ...frameSummary(f),
      position: f.position,
      size: f.size,
      theme: f.theme,
      piiMask: Boolean(f.piiMask),
      metadata: f.metadata,
    },
    // Metadata only — bodies stay in the Frame UI, never in console output.
    messages: f.messages.map((m) => ({
      id: m.id,
      sender: m.sender,
      type: m.type,
      timestamp: m.timestamp,
      rawLen: m.rawContent?.length ?? 0,
      displayLen: m.displayContent?.length ?? 0,
      model: m.metadata?.model ?? null,
      tokenCount: m.metadata?.tokens ?? null,
      processingTime: m.metadata?.processingTime ?? null,
    })),
    bodies: "not exposed",
    ...HOLD,
  }
}

function transports() {
  const r = sources.registry?.()
  if (!r) return { ok: false as const, error: "registry_not_started", transports: [], ...HOLD }
  return { ok: true as const, transports: r.transports, status: r.status, ...HOLD }
}

async function getJson(path: string): Promise<{ status: number; json: unknown } | { status: 0; json: null; error: string }> {
  try {
    if (sources.fetchJson) return await sources.fetchJson(path)
    const res = await fetch(path, { cache: "no-store", credentials: "same-origin" })
    return { status: res.status, json: await res.json().catch(() => null) }
  } catch {
    return { status: 0, json: null, error: "unreachable" }
  }
}

async function meshStatus() {
  const [session, relay] = await Promise.all([getJson("/api/signalframe/session"), getJson("/api/signalframe/relay")])
  const s = (session.json ?? {}) as Record<string, unknown>
  const rj = (relay.json ?? {}) as Record<string, unknown>
  return {
    ok: true as const,
    measuredAt: new Date().toISOString(),
    badge: "LOCAL MULTI-TAB",
    scope: "same-origin tabs + optional loopback relay daemon; not a cross-host mesh",
    bus: session.status === 200 ? { mode: (s.bus as Record<string, unknown> | undefined)?.mode ?? null, label: (s.bus as Record<string, unknown> | undefined)?.label ?? null, signedIn: Boolean(s.session) } : { httpStatus: session.status },
    bridge: sources.bridgeStatus?.() ?? null,
    relay: relay.status === 200 ? (rj.relay ?? null) : { httpStatus: relay.status, error: (rj.error as string | undefined) ?? null },
    ...HOLD,
  }
}

function recentEvents(n?: unknown) {
  const k = Math.max(1, Math.min(EVENTS_MAX, typeof n === "number" && Number.isFinite(n) ? Math.floor(n) : 20))
  return { ok: true as const, count: Math.min(k, events.length), events: events.slice(-k), bodies: "not exposed", ...HOLD }
}

function spineStatus() {
  const fs = sources.frames?.()
  const r = sources.registry?.()
  return {
    api: CONSOLE_API_VERSION,
    frames: fs ? fs.length : null,
    transports: r ? r.transports.map((t) => `${t.kind}:${t.connected ? "up" : "down"}`) : null,
    eventsBuffered: events.length,
    devMode: devModeEnabled(),
    devModeAllowed: devModeAllowed(),
    ...HOLD,
  }
}

const HELP = [
  "⟐ window.signalframe · inspection API (read-only by default)",
  "  .status()            — core status + spine summary",
  "  .frames.list()       — frame summaries (no message bodies)",
  "  .inspect(frameId)    — one frame + message metadata (lengths, not bodies)",
  "  .mesh.status()       — measured bus / bridge / relay status (async)",
  "  .transports()        — registered WhisperMesh transports",
  "  .events.recent(n)    — last n bridge events, metadata only",
  "  .dev.enable()/.disable()/.enabled() — explicit developer mode for mutating calls",
  "Never returns tokens, keys, cookies or tickets. HOLD_VYRNA_UNSYNC · lattice_sync: false",
].join("\n")

// ── install ──────────────────────────────────────────────────────────────────

const MUTATOR_KEYS = ["whisper", "vision", "addInjection"] as const
const BRIDGE_MUTATORS = ["publish", "start", "stop"] as const

function gate<F extends (...a: never[]) => unknown>(fn: F): F {
  if ((fn as { __sfGated?: boolean }).__sfGated) return fn
  const g = ((...a: Parameters<F>) => (devModeEnabled() ? fn(...a) : DEV_REQUIRED)) as unknown as F
  ;(g as { __sfGated?: boolean }).__sfGated = true
  return g
}

function gateBridge(b: unknown): unknown {
  if (!b || typeof b !== "object") return b
  const o = b as Record<string, unknown>
  for (const k of BRIDGE_MUTATORS) if (typeof o[k] === "function") o[k] = gate(o[k] as (...a: never[]) => unknown)
  return o
}

/**
 * Add the inspection API onto `target` (default window.signalframe), keeping existing keys,
 * wrapping mutators behind developer mode. Idempotent.
 */
export function installSignalFrameConsoleApi(target?: Record<string, unknown>): Record<string, unknown> | null {
  let sf = target
  if (!sf) {
    if (typeof window === "undefined") return null
    const w = window as unknown as { signalframe?: Record<string, unknown> }
    if (!w.signalframe) w.signalframe = {}
    sf = w.signalframe
  }
  const prevStatus = typeof sf.status === "function" && !(sf.status as { __sfConsole?: boolean }).__sfConsole ? (sf.status as () => unknown) : (sf.__sfPrevStatus as (() => unknown) | undefined)
  if (prevStatus) sf.__sfPrevStatus = prevStatus
  const status = () => {
    let core: unknown = null
    try {
      core = prevStatus ? prevStatus() : null
    } catch {
      core = { error: "core_status_failed" }
    }
    const base = core && typeof core === "object" ? (core as Record<string, unknown>) : { core }
    return redactForConsole({ ...base, spine: spineStatus(), ...HOLD })
  }
  ;(status as { __sfConsole?: boolean }).__sfConsole = true
  sf.status = status
  sf.frames = { list: () => redactForConsole(listFrames()) }
  sf.inspect = (id: unknown) => redactForConsole(inspectFrame(id))
  sf.mesh = { status: async () => redactForConsole(await meshStatus()) }
  sf.transports = () => redactForConsole(transports())
  sf.events = { recent: (n?: unknown) => redactForConsole(recentEvents(n)) }
  sf.help = () => HELP
  sf.dev = {
    allowed: () => devModeAllowed(),
    enabled: () => devModeEnabled(),
    enable: () => {
      if (!devModeAllowed()) return { ok: false, error: "developer_mode_not_allowed", detail: "Needs a dev build or NEXT_PUBLIC_SIGNALFRAME_DEV_CONSOLE=1", ...HOLD }
      storage()?.setItem(DEV_KEY, "1")
      return { ok: true, devMode: devModeEnabled(), ...HOLD }
    },
    disable: () => {
      storage()?.removeItem(DEV_KEY)
      return { ok: true, devMode: false, ...HOLD }
    },
  }

  for (const k of MUTATOR_KEYS) if (typeof sf[k] === "function") sf[k] = gate(sf[k] as (...a: never[]) => unknown)
  const gl = sf.ghostlog as Record<string, unknown> | undefined
  if (gl && typeof gl.write === "function") gl.write = gate(gl.write as (...a: never[]) => unknown)

  // bridge: gate now and on any later re-bind (startWhisperBridge rebinds after stop/start).
  let bridgeVal = gateBridge(sf.bridge)
  const bd = Object.getOwnPropertyDescriptor(sf, "bridge")
  if (!bd || bd.configurable !== false) {
    Object.defineProperty(sf, "bridge", {
      configurable: true,
      enumerable: true,
      get: () => bridgeVal,
      set: (v) => {
        bridgeVal = gateBridge(v)
      },
    })
  }
  // _heimdall is a live mutating handle — only visible in developer mode.
  let heimdall = sf._heimdall
  const hd = Object.getOwnPropertyDescriptor(sf, "_heimdall")
  if (!hd || !hd.get) {
    Object.defineProperty(sf, "_heimdall", {
      configurable: true,
      enumerable: false,
      get: () => (devModeEnabled() ? heimdall : null),
      set: (v) => {
        heimdall = v
      },
    })
  }
  return sf
}

/** Gate CommandHubDev.whisper (posts to the team bus) behind developer mode. */
export function gateCommandHubDev(dev: Record<string, unknown> | undefined): void {
  if (dev && typeof dev.whisper === "function") dev.whisper = gate(dev.whisper as (...a: never[]) => unknown)
}
