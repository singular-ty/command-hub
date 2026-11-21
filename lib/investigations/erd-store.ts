/**
 * LiamERD board persistence (server only): local-data/erd/board.json.
 * Model and validation live in ./erd-board (client-safe).
 *
 * Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
 */
import fs from "node:fs"
import path from "node:path"
import { sanitizeBoard, type ErdBoard } from "./erd-board"

export * from "./erd-board"

export function boardPath(root = process.cwd()): string {
  return path.join(root, "local-data", "erd", "board.json")
}

export function loadBoard(file = boardPath()): ErdBoard & { exists: boolean } {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as ErdBoard
    return { ...sanitizeBoard(raw), updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined, exists: true }
  } catch {
    return { nodes: [], connections: [], exists: false }
  }
}

export function saveBoard(input: unknown, file = boardPath()): ErdBoard {
  const board: ErdBoard = { ...sanitizeBoard(input), updatedAt: new Date().toISOString() }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(board), { mode: 0o600 })
  fs.renameSync(tmp, file)
  return board
}
