/**
 * Companion AI — Phase 1 read-only status tools for hub surfaces that were not
 * already in the twin registry (marketplace, phone/voice, Device Bridge, docs
 * roots, models catalog).
 *
 * Every function is read-only. Results use real loaders or an honest
 * `{ ok: false, available: false, error }` — never a fabricated catalog, session,
 * or "ready" badge. Phone numbers, geolocation, tokens, and env *values* are
 * stripped or masked (last two digits only). Env names may appear with a boolean "set" flag.
 *
 * Does not change grants, approvals, audit, kill switch, the companion model
 * router, or compute-fabric. Designed by Christian Wilford (s3v3n), Founder,
 * Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { loadRegistryIndex, readInstallState } from "@/lib/modules/registry-index"
import {
  ACCOUNT_PLAN,
  ENV_VARS,
  ESIM_VERDICT,
  FUNDING_VERDICT,
  TELEPHONY,
  checkAddins,
  lineConfigured,
  listAlerts,
  listCallers,
  sttStatus,
  ttsConfigured,
  tuningReport,
  vendorList,
} from "@/lib/phone-suite"
import { getVoiceStatus } from "@/lib/voice/status"
import { listSessions, publicStatus } from "@/lib/companion/store"
import { FIELD_MODULES } from "@/lib/companion/types"
import { getInstalledStatus } from "@/lib/models/registry"
import { loadBridgePolicy } from "@/lib/echonexus/bridge-policy"

const PHONE_RE = /(?:\+?\d[\d().\-\s]{7,}\d)/g
const SECRET_KEY = /(token|secret|password|passwd|authorization|api[_-]?key|private[_-]?key|cookie|pin\b|mnemonic|seed|credential|bearer)/i
const PHONE_KEY = /^(number|phone|from|to|msisdn|caller|called|e164)$/i

const MASK_EMPTY = "•••"
const MASK_RE = /^•••(?:-••\d{2})?$/
const NUM_HASH_RE = /\bnum:[0-9a-f]{8}\b/gi

/**
 * Mask a phone number for companion output. Shows only the last two digits
 * (`•••-••47`). Empty or short input (fewer than two digits) returns `•••`.
 * No hash — two numbers that share a suffix get the same mask.
 */
export function maskPhone(raw: string): string {
  const s = String(raw ?? "")
  if (MASK_RE.test(s)) return s
  const digits = s.replace(/\D/g, "")
  if (digits.length < 2) return MASK_EMPTY
  return `${MASK_EMPTY}-••${digits.slice(-2)}`
}

export function scrubPhonesInText(text: string): string {
  return String(text ?? "")
    .replace(PHONE_RE, (m) => maskPhone(m))
    .replace(NUM_HASH_RE, MASK_EMPTY)
}

function stripUrlSecrets(url: string): string {
  try {
    const u = new URL(url)
    u.username = ""
    u.password = ""
    u.search = ""
    u.hash = ""
    return u.toString()
  } catch {
    return url.replace(/\/\/[^@/]+@/g, "//").replace(/\?[^#\s]*/g, "")
  }
}

function looksLikeSecretValue(v: string): boolean {
  if (/^(\+?\d[\d().\-\s]{7,}\d)$/.test(v.trim())) return true
  if (/^bearer\s+/i.test(v)) return true
  if (/^(sk-|rk-|ghp_|gho_|xox[baprs]-)/i.test(v)) return true
  if (v.length >= 24 && /^[A-Za-z0-9_\-/=+.]+$/.test(v) && /[A-Z]/.test(v) && /[a-z]/.test(v) && /\d/.test(v)) return true
  return false
}

/** Deep-copy a value, masking phone fields and dropping secret-shaped keys/values. */
export function redactSecrets(input: unknown, key = ""): unknown {
  if (input == null) return input
  if (typeof input === "string") {
    if (PHONE_KEY.test(key) || (key && SECRET_KEY.test(key))) {
      return PHONE_KEY.test(key) ? maskPhone(input) : "[redacted]"
    }
    if (looksLikeSecretValue(input)) return "[redacted]"
    if (/^https?:\/\//i.test(input)) return stripUrlSecrets(scrubPhonesInText(input))
    return scrubPhonesInText(input)
  }
  if (typeof input === "number" || typeof input === "boolean") return input
  if (Array.isArray(input)) return input.map((v) => redactSecrets(v, key))
  if (typeof input === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SECRET_KEY.test(k) && typeof v === "string") {
        out[k] = "[redacted]"
        continue
      }
      out[k] = redactSecrets(v, k)
    }
    return out
  }
  return String(input)
}

function fail(err: unknown, hint: string) {
  const message = err instanceof Error ? err.message : String(err)
  return { ok: false as const, available: false as const, error: `${hint}: ${message.slice(0, 240)}` }
}

export async function marketplaceStatus() {
  try {
    const loaded = await loadRegistryIndex()
    const state = readInstallState()
    const modules = (loaded.index?.modules ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      version: m.version ?? null,
      category: m.category ?? null,
      publisher: m.publisher ?? null,
      license: m.license ?? null,
      valid: m.valid ?? null,
      validationErrors: m.validationErrors ?? [],
      installed: Boolean(state[m.id]?.installed),
      enabled: Boolean(state[m.id]?.enabled),
      installedAt: state[m.id]?.installedAt ?? null,
    }))
    const signature = {
      status: loaded.signature.status,
      verified: loaded.signature.verified,
      keySource: loaded.signature.keySource,
      detail: loaded.signature.detail,
    }
    if (!loaded.ok || !loaded.index) {
      return {
        ok: false,
        available: false,
        source: loaded.source,
        url: loaded.url ? stripUrlSecrets(loaded.url) : null,
        signature,
        error: loaded.error ?? "marketplace index not available",
        modules: [],
        stateCount: Object.keys(state).length,
      }
    }
    return {
      ok: true,
      available: true,
      source: loaded.source,
      url: loaded.url ? stripUrlSecrets(loaded.url) : null,
      version: loaded.index.version,
      generatedAt: loaded.index.generatedAt,
      signature,
      moduleCount: modules.length,
      modules,
      hold: "HOLD_VYRNA_UNSYNC" as const,
      lattice_sync: false as const,
    }
  } catch (e) {
    return fail(e, "marketplace index")
  }
}

function envPresence(): Record<string, Record<string, boolean>> {
  const out: Record<string, Record<string, boolean>> = {}
  for (const [group, keys] of Object.entries(ENV_VARS)) {
    out[group] = Object.fromEntries(keys.map((k) => [k, Boolean(process.env[k]?.trim())]))
  }
  return out
}

export async function phoneStatus() {
  try {
    const [addins, stt] = await Promise.all([checkAddins(), sttStatus()])
    const line = lineConfigured()
    const alerts = listAlerts().map((a) => ({
      id: a.id,
      at: a.at,
      kind: a.kind,
      severity: a.severity,
      number: maskPhone(a.number),
      detail: scrubPhonesInText(a.detail),
    }))
    const callers = listCallers().map((c) => ({
      number: maskPhone(c.number),
      isOperator: c.isOperator,
      remember: c.remember,
      firstSeen: c.firstSeen,
      lastSeen: c.lastSeen,
      calls: c.calls,
      turnCount: c.turnCount,
      baselineN: c.baselineN,
    }))
    const tuning = tuningReport()
    return redactSecrets({
      ok: true,
      available: true,
      addins,
      line: { voice: line.voice, sms: line.sms, missing: line.missing },
      stt: { state: stt.state, detail: stt.detail },
      tts: { configured: ttsConfigured() },
      alerts,
      callerCount: callers.length,
      callers,
      tuning: { arms: tuning.arms, table: tuning.table, samples: tuning.samples },
      telephony: TELEPHONY,
      accountPlan: ACCOUNT_PLAN,
      funding: FUNDING_VERDICT,
      esim: ESIM_VERDICT,
      envSet: envPresence(),
      vendors: vendorList(),
      hold: "HOLD_VYRNA_UNSYNC",
      lattice_sync: false,
    })
  } catch (e) {
    return fail(e, "phone suite")
  }
}

export async function voiceStatus() {
  try {
    const status = await getVoiceStatus()
    return redactSecrets({ ...status, available: true })
  } catch (e) {
    return fail(e, "voice bus")
  }
}

export function bridgeStatus() {
  try {
    const base = publicStatus()
    const live = listSessions({ liveOnly: true }).map((s) => ({
      id: s.id,
      label: s.label,
      updatedAt: s.updatedAt,
      phoneJoinedAt: s.phoneJoinedAt ?? null,
      hubJoinedAt: s.hubJoinedAt ?? null,
      media: s.media,
      telemetry: s.lastTelemetry
        ? {
            ts: s.lastTelemetry.ts,
            battery: s.lastTelemetry.battery ?? null,
            network: s.lastTelemetry.network ?? null,
            hasGeo: Boolean(s.lastTelemetry.geo),
          }
        : null,
    }))
    return {
      ...base,
      available: true,
      liveSessionCount: live.length,
      sessions: live,
      openTargets: FIELD_MODULES.map((m) => ({ id: m.id, name: m.name, path: m.path })),
      remoteActions: base.features.remoteActions,
      lattice_sync: false as const,
    }
  } catch (e) {
    return fail(e, "device bridge")
  }
}

export function docsStatus() {
  try {
    const policy = loadBridgePolicy()
    const fsBridge = policy.bridges.filesystem
    const roots = fsBridge?.permitted_roots ?? ["docs"]
    const cwd = process.cwd()
    const rows = roots.map((rel) => {
      const abs = path.resolve(cwd, rel)
      if (abs !== cwd && !abs.startsWith(cwd + path.sep)) {
        return { path: rel, ok: false, available: false, error: "path escapes the hub root" }
      }
      try {
        const st = fs.statSync(abs)
        if (st.isDirectory()) {
          return { path: rel, ok: true, available: true, kind: "directory" as const, entries: fs.readdirSync(abs).length }
        }
        return { path: rel, ok: true, available: true, kind: "file" as const, bytes: st.size }
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code
        return {
          path: rel,
          ok: false,
          available: false,
          error: code === "ENOENT" ? "not found" : (e as Error).message.slice(0, 200),
        }
      }
    })
    return {
      ok: true,
      available: rows.some((r) => r.available),
      permitted_roots: roots,
      actions: fsBridge?.actions ?? { read: "permitted", list: "permitted" },
      roots: rows,
      tools: ["docs.list", "docs.read", "docs.status"],
    }
  } catch (e) {
    return fail(e, "docs roots")
  }
}

export async function modelsStatus() {
  try {
    const { ollama, models } = await getInstalledStatus({ timeoutMs: 1500 })
    const counts = {
      total: models.length,
      installed: models.filter((m) => m.installed === "installed").length,
      missing: models.filter((m) => m.installed === "missing").length,
      unknown: models.filter((m) => m.installed === "unknown").length,
      not_applicable: models.filter((m) => m.installed === "not_applicable").length,
    }
    return {
      ok: true,
      available: ollama.reachable,
      ollama: {
        reachable: ollama.reachable,
        host: stripUrlSecrets(ollama.host),
        error: ollama.error ?? null,
      },
      counts,
      models: models.map((m) => ({
        id: m.id,
        name: m.name,
        role: m.role,
        ollamaTag: m.ollamaTag,
        abliterated: m.abliterated,
        installed: m.installed,
      })),
      note: ollama.reachable
        ? "installed flags are from a live Ollama /api/tags probe"
        : `Ollama not reachable (${ollama.error ?? "no error"}) — catalog is real, install state is unknown`,
    }
  } catch (e) {
    return fail(e, "models registry")
  }
}
