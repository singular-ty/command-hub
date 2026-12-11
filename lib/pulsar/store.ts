/**
 * Pulsar local state: <PULSAR_DATA_DIR or local-data/pulsar>/state.json (mode 600).
 * One file so a claim of a run and the schedule cursor commit together.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"
import type { Env, PulsarState } from "./types"

const MAX_RUNS = 1000

export function pulsarDataDir(env: Env = process.env): string {
  return path.resolve(env.PULSAR_DATA_DIR?.trim() || path.join(process.cwd(), "local-data", "pulsar"))
}

export function statePath(env?: Env): string {
  return path.join(pulsarDataDir(env), "state.json")
}

export function eventsPath(env?: Env): string {
  return path.join(pulsarDataDir(env), "events.jsonl")
}

function empty(): PulsarState {
  return { version: 1, schedules: [], runs: [] }
}

export function loadState(env?: Env): PulsarState {
  const file = statePath(env)
  if (!fs.existsSync(file)) return empty()
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown
  } catch {
    throw new Error("pulsar_store_unreadable")
  }
  if (!parsed || typeof parsed !== "object") throw new Error("pulsar_store_unreadable")
  const rec = parsed as { version?: unknown; schedules?: unknown; runs?: unknown }
  if (rec.version !== 1) throw new Error("pulsar_store_version")
  if (!Array.isArray(rec.schedules) || !Array.isArray(rec.runs)) throw new Error("pulsar_store_unreadable")
  return { version: 1, schedules: rec.schedules as PulsarState["schedules"], runs: rec.runs as PulsarState["runs"] }
}

function trimRuns(state: PulsarState): PulsarState {
  if (state.runs.length <= MAX_RUNS) return state
  const running = state.runs.filter((r) => r.status === "running")
  const rest = state.runs.filter((r) => r.status !== "running")
  const room = Math.max(0, MAX_RUNS - running.length)
  return { ...state, runs: [...rest.slice(-room), ...running] }
}

export function saveState(state: PulsarState, env?: Env): void {
  const dir = pulsarDataDir(env)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, "state.json")
  const tmp = path.join(dir, `state.json.${process.pid}.tmp`)
  const body = trimRuns(state)
  fs.writeFileSync(tmp, JSON.stringify(body, null, 2) + "\n", { mode: 0o600 })
  fs.renameSync(tmp, file)
  fs.chmodSync(file, 0o600)
}
