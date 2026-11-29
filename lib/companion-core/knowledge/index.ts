/**
 * Companion Core — local knowledge index (GhostRoot engineering tier). SQLite FTS5 (BM25) over APPROVED technical
 * documents only, each chunk carrying provenance: corpus root label, relative path, heading, SHA-256 of the source
 * file, source commit when the root is a git checkout, and ingest time. Originals are read, never modified; the index
 * stores masked text. Documents with high-severity personal/secret findings are HELD (not indexed) and listed for
 * operator review. Private chat archives are not ingested here — they go through redaction/scan.ts first.
 * Self-contained (node:* only); the scanner is injected so the CLI can run under plain Node type-stripping.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { DatabaseSync } from "node:sqlite"

export interface CorpusRoot {
  /** stable label, e.g. "command-hub", "engines", "axios-teachings" */
  label: string
  dir: string
  include: string[]
  exclude?: string[]
  /** why this root is approved (shown in provenance) */
  approval: string
}

export interface Scanner {
  scan: (text: string) => Array<{ severity: "high" | "medium" | "review"; category: string }>
  mask: (text: string) => string
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, root TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL,
  commit_sha TEXT, approval TEXT NOT NULL, status TEXT NOT NULL, held_reason TEXT, ingested_at TEXT NOT NULL,
  UNIQUE(root, path)
);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(doc_id UNINDEXED, heading, body, tokenize='porter unicode61');
`

function globToRe(g: string): RegExp {
  let re = ""
  for (let i = 0; i < g.length; i++) {
    const c = g[i]
    if (c === "*" && g[i + 1] === "*") {
      re += g[i + 2] === "/" ? "(?:.*/)?" : ".*"
      i += g[i + 2] === "/" ? 2 : 1
    } else if (c === "*") re += "[^/]*"
    else if (c === "?") re += "[^/]"
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`^${re}$`, "i")
}

function listFiles(dir: string): string[] {
  const out: string[] = []
  const rec = (d: string) => {
    let ents: fs.Dirent[] = []
    try {
      ents = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      if (e.name === "node_modules" || e.name === ".git" || e.name === ".next") continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) rec(p)
      else out.push(path.relative(dir, p).replace(/\\/g, "/"))
    }
  }
  rec(dir)
  return out.sort()
}

export function selectFiles(root: CorpusRoot): string[] {
  const inc = root.include.map(globToRe)
  const exc = (root.exclude ?? []).map(globToRe)
  return listFiles(root.dir).filter((f) => inc.some((r) => r.test(f)) && !exc.some((r) => r.test(f)))
}

export function chunkMarkdown(text: string, max = 1800): Array<{ heading: string; body: string }> {
  const out: Array<{ heading: string; body: string }> = []
  let heading = ""
  let buf: string[] = []
  const flush = () => {
    const body = buf.join("\n").trim()
    if (body) for (let i = 0; i < body.length; i += max) out.push({ heading, body: body.slice(i, i + max) })
    buf = []
  }
  for (const line of text.split("\n")) {
    const m = /^(#{1,4})\s+(.*)$/.exec(line)
    if (m) {
      flush()
      heading = m[2].trim().slice(0, 200)
    } else buf.push(line)
  }
  flush()
  return out
}

function gitCommit(dir: string): string | null {
  const r = spawnSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" })
  return r.status === 0 ? r.stdout.trim() : null
}

export class KnowledgeIndex {
  readonly db: DatabaseSync
  readonly file: string
  constructor(file: string) {
    this.file = file
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(file)
    this.db.exec("PRAGMA journal_mode=WAL;")
    this.db.exec(SCHEMA)
  }

  close() {
    this.db.close()
  }

  ingest(roots: CorpusRoot[], scanner: Scanner, opts: { maxBytes?: number } = {}) {
    const report = { indexed: 0, unchanged: 0, held: [] as Array<{ root: string; path: string; reason: string }>, chunks: 0, removed: 0, roots: [] as Array<{ label: string; files: number; commit: string | null }> }
    const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024
    const getDoc = this.db.prepare("SELECT id, sha256, status FROM documents WHERE root=? AND path=?")
    const delChunks = this.db.prepare("DELETE FROM chunks WHERE doc_id=?")
    const upsert = this.db.prepare(
      "INSERT INTO documents (root,path,sha256,bytes,commit_sha,approval,status,held_reason,ingested_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(root,path) DO UPDATE SET sha256=excluded.sha256, bytes=excluded.bytes, commit_sha=excluded.commit_sha, approval=excluded.approval, status=excluded.status, held_reason=excluded.held_reason, ingested_at=excluded.ingested_at RETURNING id",
    )
    const addChunk = this.db.prepare("INSERT INTO chunks (doc_id, heading, body) VALUES (?,?,?)")
    for (const root of roots) {
      if (!fs.existsSync(root.dir)) {
        report.roots.push({ label: root.label, files: 0, commit: null })
        continue
      }
      const commit = gitCommit(root.dir)
      const files = selectFiles(root)
      report.roots.push({ label: root.label, files: files.length, commit })
      const present = new Set(files)
      for (const rel of files) {
        const abs = path.join(root.dir, rel)
        const buf = fs.readFileSync(abs)
        if (buf.length > maxBytes || buf.includes(0)) continue
        const sha = crypto.createHash("sha256").update(buf).digest("hex")
        const prev = getDoc.get(root.label, rel) as { id: number; sha256: string; status: string } | undefined
        if (prev && prev.sha256 === sha) {
          report.unchanged++
          continue
        }
        const text = buf.toString("utf8")
        const findings = scanner.scan(text)
        const high = findings.filter((f) => f.severity === "high")
        this.db.exec("BEGIN")
        try {
          const row = upsert.get(root.label, rel, sha, buf.length, commit, root.approval, high.length ? "held" : "indexed", high.length ? `${high.length} high-severity finding(s): ${[...new Set(high.map((h) => h.category))].join(",")}` : null, new Date().toISOString()) as { id: number }
          delChunks.run(row.id)
          if (high.length) report.held.push({ root: root.label, path: rel, reason: [...new Set(high.map((h) => h.category))].join(",") })
          else {
            for (const c of chunkMarkdown(scanner.mask(text))) {
              addChunk.run(row.id, c.heading, c.body)
              report.chunks++
            }
            report.indexed++
          }
          this.db.exec("COMMIT")
        } catch (e) {
          this.db.exec("ROLLBACK")
          throw e
        }
      }
      // drop docs that left the corpus
      const stale = (this.db.prepare("SELECT id, path FROM documents WHERE root=?").all(root.label) as Array<{ id: number; path: string }>).filter((d) => !present.has(d.path))
      for (const d of stale) {
        delChunks.run(d.id)
        this.db.prepare("DELETE FROM documents WHERE id=?").run(d.id)
        report.removed++
      }
    }
    return report
  }

  search(query: string, k = 8) {
    const terms = query.match(/[\p{L}\p{N}_]{2,}/gu) ?? []
    if (!terms.length) return []
    const fts = terms.slice(0, 12).map((t) => `"${t.replace(/"/g, "")}"`).join(" OR ")
    return (
      this.db
        .prepare(
          `SELECT d.root, d.path, d.sha256, d.commit_sha, d.ingested_at, c.heading, snippet(chunks, 2, '[', ']', ' … ', 24) AS snippet, bm25(chunks) AS score
           FROM chunks c JOIN documents d ON d.id = c.doc_id WHERE chunks MATCH ? AND d.status='indexed' ORDER BY score LIMIT ?`,
        )
        .all(fts, Math.min(Math.max(k, 1), 30)) as Array<{ root: string; path: string; sha256: string; commit_sha: string | null; ingested_at: string; heading: string; snippet: string; score: number }>
    ).map((r) => ({ ...r, score: Number((-r.score).toFixed(3)) }))
  }

  stats() {
    const docs = this.db.prepare("SELECT root, status, COUNT(*) AS n FROM documents GROUP BY root, status ORDER BY root").all()
    const chunks = (this.db.prepare("SELECT COUNT(*) AS n FROM chunks").get() as { n: number }).n
    const held = this.db.prepare("SELECT root, path, held_reason FROM documents WHERE status='held' ORDER BY root, path LIMIT 200").all()
    return { file: this.file, docs, chunks: Number(chunks), held }
  }
}
