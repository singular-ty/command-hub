/**
 * Runs the Operation Tumbleweed Data-Dumps ingest unit tests (Python) so `npm test` covers them.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const repo = process.cwd()
const script = path.join(repo, "scripts/tumbleweed/test_ingest_dumps.py")

describe("tumbleweed data-dump ingest", () => {
  it("passes the Python ingest unit tests (normalize, redact, dedupe, annotations, patents, dates)", () => {
    expect(existsSync(script)).toBe(true)
    const r = spawnSync("python3", [script], { cwd: repo, encoding: "utf8" })
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`
    expect(r.status, out).toBe(0)
    expect(out).toMatch(/Ran \d+ tests/)
    expect(out).toMatch(/OK/)
    expect(out).not.toMatch(/FAILED|ERROR/)
  })
})
