/**
 * Companion Core — CommandHub context bus (read side). The open hub tab reports what the operator is looking at
 * (route, workspace, active panel, selection, open documents, client errors) through the guarded API; the companion
 * reads it here together with server-side facts (modules, services, version, active tasks). Nothing is guessed: with no
 * report, get_current_context says so.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { healthSnapshot } from "@/lib/heimdall-health"
import { redactSecrets } from "@/lib/companion-ai/readonly-status"
import type { ToolDef } from "../types"
import { obj, str } from "../tools/registry"
import { listContracts } from "./contract"

export interface UiContextReport {
  route: string
  title?: string
  workspace?: string | null
  panel?: string | null
  signalframeSession?: string | null
  selection?: unknown
  openDocuments?: string[]
  errors?: Array<{ message: string; source?: string; at?: string }>
  viewport?: { w: number; h: number }
}

interface Stored extends UiContextReport {
  session: string
  receivedAt: string
}

const reports = new Map<string, Stored>()
const clientErrors: Array<{ session: string; route: string; message: string; source?: string; at: string }> = []

export function reportUiContext(session: string, r: UiContextReport): Stored {
  const s: Stored = {
    session: session.slice(0, 80),
    route: String(r.route ?? "").slice(0, 500),
    title: r.title ? String(r.title).slice(0, 200) : undefined,
    workspace: r.workspace ?? null,
    panel: r.panel ?? null,
    signalframeSession: r.signalframeSession ?? null,
    selection: redactSecrets(r.selection ?? null),
    openDocuments: (r.openDocuments ?? []).slice(0, 50).map((d) => String(d).slice(0, 300)),
    errors: (r.errors ?? []).slice(0, 20),
    viewport: r.viewport,
    receivedAt: new Date().toISOString(),
  }
  reports.set(s.session, s)
  for (const e of s.errors ?? []) {
    clientErrors.push({ session: s.session, route: s.route, message: String(e.message).slice(0, 1000), source: e.source, at: e.at ?? s.receivedAt })
    if (clientErrors.length > 500) clientErrors.shift()
  }
  if (reports.size > 100) reports.delete(reports.keys().next().value as string)
  return s
}

function latest(session?: string): Stored | null {
  if (session && reports.has(session)) return reports.get(session)!
  let best: Stored | null = null
  for (const r of reports.values()) if (!best || r.receivedAt > best.receivedAt) best = r
  return best
}

function appVersion(root = process.cwd()) {
  let version: string | null = null
  try {
    version = (JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version?: string }).version ?? null
  } catch {
    /* none */
  }
  let commit: string | null = process.env.HUB_BUILD_SHA?.trim() || process.env.GIT_COMMIT?.trim() || null
  if (!commit) {
    try {
      const head = fs.readFileSync(path.join(root, ".git", "HEAD"), "utf8").trim()
      commit = head.startsWith("ref:") ? fs.readFileSync(path.join(root, ".git", head.slice(5).trim()), "utf8").trim() : head
    } catch {
      /* not a git checkout (container image) */
    }
  }
  return { version, commit, nodeEnv: process.env.NODE_ENV ?? null }
}

function pageFileFor(route: string, root = process.cwd()): string | null {
  const clean = route.split("?")[0].replace(/\/+$/, "") || "/"
  const rel = clean === "/" ? "app/page.tsx" : `app${clean}/page.tsx`
  return fs.existsSync(path.join(root, rel)) ? rel : null
}

export function contextTools(getActiveTasks: () => unknown): ToolDef[] {
  return [
    {
      name: "commandhub.get_current_context",
      risk: "read",
      description: "What the operator is looking at right now (route, page source file, workspace, panel, selection, open docs, client errors) + app version, module count and active companion tasks",
      parameters: obj({ session: str("hub tab session id (optional)", 80) }),
      run: async (a) => {
        const ui = latest(a.session ? String(a.session) : undefined)
        return {
          ok: true,
          data: {
            ui: ui ? { ...ui, pageFile: pageFileFor(ui.route), ageMs: Date.now() - Date.parse(ui.receivedAt) } : null,
            uiNote: ui ? undefined : "No hub tab has reported UI context yet (the companion panel posts it on navigation).",
            app: appVersion(),
            modules: listContracts().contracts.length,
            activeTasks: getActiveTasks(),
          },
        }
      },
    },
    {
      name: "commandhub.get_route",
      risk: "read",
      description: "The current route reported by the hub tab and the page source file that renders it",
      parameters: obj({ session: str("hub tab session id (optional)", 80) }),
      run: async (a) => {
        const ui = latest(a.session ? String(a.session) : undefined)
        return ui ? { ok: true, data: { route: ui.route, pageFile: pageFileFor(ui.route), reportedAt: ui.receivedAt } } : { ok: false, error: "no hub tab has reported a route yet" }
      },
    },
    {
      name: "commandhub.list_modules",
      risk: "read",
      description: "Every registered CommandHub module with its companion contract (actions, readable/writable state, permissions, health)",
      parameters: obj(),
      run: async () => {
        const { contracts, invalid } = listContracts()
        return { ok: true, data: { count: contracts.length, modules: contracts.map((c) => ({ id: c.id, route: c.route, purpose: c.purpose.slice(0, 160), actions: c.actions.map((x) => `${x.name}[${x.risk}]`), source: c.source })), invalidContracts: invalid } }
      },
    },
    {
      name: "commandhub.inspect_module",
      risk: "read",
      description: "Full contract of one module plus whether its page/API source files exist",
      parameters: obj({ id: str("module id", 80) }, ["id"]),
      run: async (a) => {
        const c = listContracts().contracts.find((x) => x.id === String(a.id))
        if (!c) return { ok: false, error: `no module ${a.id}` }
        const root = process.cwd()
        const apiDir = c.route ? path.join(root, "app", "api", c.route.replace(/^\//, "")) : null
        return { ok: true, data: { ...c, pageFile: c.route ? pageFileFor(c.route) : null, apiDir: apiDir && fs.existsSync(apiDir) ? path.relative(root, apiDir) : null, moduleDir: fs.existsSync(path.join(root, "modules", c.id)) ? `modules/${c.id}` : null } }
      },
    },
    {
      name: "commandhub.get_service_status",
      risk: "read",
      description: "Heimdall health probes of hub services (measured, not assumed)",
      parameters: obj(),
      run: async () => {
        try {
          const snap = await healthSnapshot()
          return { ok: true, data: redactSecrets({ generatedAt: new Date(snap.generatedAt).toISOString(), services: snap.services, note: snap.note }) }
        } catch (e) {
          return { ok: false, error: `heimdall-health probe failed: ${(e as Error).message}` }
        }
      },
    },
    {
      name: "commandhub.get_errors",
      risk: "read",
      description: "Recent client-side errors reported by hub tabs and services Heimdall probes report offline",
      parameters: obj({ route: str("filter by route", 500) }),
      run: async (a) => {
        const errs = clientErrors.filter((e) => !a.route || e.route === String(a.route)).slice(-50)
        let down: unknown[] = []
        let probeError: string | null = null
        try {
          down = (await healthSnapshot()).services.filter((s) => (s as { status?: string }).status === "offline")
        } catch (e) {
          probeError = (e as Error).message
        }
        return { ok: true, data: { clientErrors: errs, servicesOffline: redactSecrets(down), probeError } }
      },
    },
  ]
}
