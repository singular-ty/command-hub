/**
 * Persistence for Heimdall restart actions. Never stores secrets or kill results
 * that did not happen.
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fabricDataDir, writeJsonFile } from "@/lib/compute-fabric/store"
import type { RestartAction } from "./types"

export function healthDataDir(env: Record<string, string | undefined> = process.env): string {
  const override = env.HEIMDALL_HEALTH_DIR?.trim()
  if (override) return override
  return path.join(fabricDataDir(env), "heimdall-health")
}

function actionsPath(env?: Record<string, string | undefined>): string {
  return path.join(healthDataDir(env), "restarts.json")
}

export function listRestartActions(env?: Record<string, string | undefined>): RestartAction[] {
  const file = actionsPath(env)
  if (!existsSync(file)) return []
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown
    return Array.isArray(parsed) ? (parsed as RestartAction[]) : []
  } catch {
    return []
  }
}

export function saveRestartActions(actions: RestartAction[], env?: Record<string, string | undefined>): void {
  writeJsonFile(actionsPath(env), actions)
}
