/**
 * NEX transcript store (jsonl). Metadata and replies only — image bytes are
 * not written; only an image count is kept.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { fabricDataDir } from "@/lib/compute-fabric/store"
import type { NexTurn } from "./types"

export function nexDataDir(env?: Record<string, string | undefined>): string {
  const e = env ?? process.env
  if (e.NEX_DATA_DIR?.trim()) return e.NEX_DATA_DIR.trim()
  return path.join(fabricDataDir(e), "nex")
}

export function nexTranscriptPath(env?: Record<string, string | undefined>): string {
  return path.join(nexDataDir(env), "transcript.jsonl")
}

export function appendNexTurn(turn: NexTurn, env?: Record<string, string | undefined>): void {
  const p = nexTranscriptPath(env)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.appendFileSync(p, JSON.stringify(turn) + "\n", "utf8")
}

export function listNexTurns(limit = 50, env?: Record<string, string | undefined>): NexTurn[] {
  const p = nexTranscriptPath(env)
  if (!fs.existsSync(p)) return []
  const lines = fs.readFileSync(p, "utf8").split("\n").filter(Boolean)
  const rows: NexTurn[] = []
  for (const line of lines) {
    try {
      rows.push(JSON.parse(line) as NexTurn)
    } catch {
      // skip a corrupt line; do not invent a turn
    }
  }
  if (limit <= 0) return rows
  return rows.slice(-limit)
}
