/**
 * Optional external engines, detected at runtime and never vendored:
 *  - socialscan (MPL-2.0, pip) — username/email usage on platforms that have no public profile API.
 *    Note: socialscan queries platform signup/availability endpoints; check each platform's terms for your use.
 *  - exiftool (Perl, Artistic/GPL) — metadata for formats the native parser does not cover (HEIC, MP4, PDF…).
 * Invoked with execFile (no shell), fixed argument vectors, timeouts and temp files.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { execFile } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"

function onPath(bin: string): string | null {
  for (const p of (process.env.PATH || "").split(path.delimiter)) {
    const f = path.join(p, bin)
    try {
      if (fs.existsSync(f)) return f
    } catch {
      /* ignore */
    }
  }
  return null
}
export function socialscanBin(): string | null {
  const e = (process.env.SOCIALSCAN_BIN || "").trim()
  if (e) return fs.existsSync(e) ? e : null
  return onPath("socialscan")
}
export function exiftoolBin(): string | null {
  const e = (process.env.EXIFTOOL_BIN || "").trim()
  if (e) return fs.existsSync(e) ? e : null
  return onPath("exiftool")
}

function run(bin: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const env = { PATH: process.env.PATH || "", HOME: os.tmpdir() } as unknown as NodeJS.ProcessEnv
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, env, encoding: "utf8" }, (err: Error | null, stdout: string, stderr: string) => {
      resolve({ code: err ? 1 : 0, stdout: String(stdout), stderr: String(stderr) })
    })
  })
}

export interface SocialscanRow {
  platform: string
  exists: boolean | null
  link?: string
  message: string
}
/** Parse socialscan --json output: { "<query>": [ {platform, available, valid, success, message, link?} ] }. */
export function parseSocialscan(json: unknown, query: string): SocialscanRow[] {
  const rows = ((json || {}) as Record<string, unknown>)[query]
  if (!Array.isArray(rows)) return []
  const t = (v: unknown) => String(v).toLowerCase() === "true"
  return (rows as Array<Record<string, unknown>>).map((r) => ({
    platform: String(r.platform || ""),
    exists: t(r.success) && t(r.valid) ? !t(r.available) : null,
    ...(r.link ? { link: String(r.link) } : {}),
    message: String(r.message || "").slice(0, 200),
  }))
}

export async function runSocialscan(query: string): Promise<{ ok: true; rows: SocialscanRow[] } | { ok: false; error: string; detail?: string }> {
  const bin = socialscanBin()
  if (!bin) return { ok: false, error: "not_installed", detail: "pip install socialscan (or set SOCIALSCAN_BIN)" }
  if (!/^[^\s;|&`$<>]{1,254}$/.test(query)) return { ok: false, error: "invalid_query" }
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "socialscan-")), "out.json")
  try {
    const r = await run(bin, [query, "--json", out], 90_000)
    if (!fs.existsSync(out)) return { ok: false, error: "engine_failed", detail: (r.stderr || r.stdout).slice(0, 300) }
    return { ok: true, rows: parseSocialscan(JSON.parse(fs.readFileSync(out, "utf8")), query) }
  } catch (e) {
    return { ok: false, error: "engine_failed", detail: (e as Error).message.slice(0, 300) }
  } finally {
    fs.rmSync(path.dirname(out), { recursive: true, force: true })
  }
}

/** exiftool -j -n on a temp copy; returns the flat tag map. */
export async function runExiftool(buf: Buffer, ext: string): Promise<{ ok: true; tags: Record<string, string> } | { ok: false; error: string; detail?: string }> {
  const bin = exiftoolBin()
  if (!bin) return { ok: false, error: "not_installed", detail: "install exiftool (libimage-exiftool-perl) or set EXIFTOOL_BIN" }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exif-"))
  const f = path.join(dir, `media.${ext.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin"}`)
  try {
    fs.writeFileSync(f, buf, { mode: 0o600 })
    const r = await run(bin, ["-j", "-n", "-G1", f], 60_000)
    const arr = JSON.parse(r.stdout || "[]") as Array<Record<string, unknown>>
    const tags: Record<string, string> = {}
    for (const [k, v] of Object.entries(arr[0] || {})) if (!/SourceFile|System:|ExifTool:/.test(k) && v !== "" && v !== null) tags[k] = String(v).slice(0, 300)
    return { ok: true, tags }
  } catch (e) {
    return { ok: false, error: "engine_failed", detail: (e as Error).message.slice(0, 300) }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
