/**
 * scripts/hub-start.sh — refuses to launch half-configured.
 * Runs the real script in --check mode (and once without, against an empty root) with a clean env
 * and a throwaway HUB_LOCAL_DATA_DIR. The Ollama model pick is exercised against a real local HTTP
 * server that speaks /api/tags.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterAll, describe, expect, it } from "vitest"
import { spawn, spawnSync, type ChildProcess } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"

const ROOT = path.resolve(__dirname, "..")
const SCRIPT = path.join(ROOT, "scripts", "hub-start.sh")
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), `hubstart-${p}-`))

// The /api/tags server runs in a child process: spawnSync below blocks this event loop.
const TAGS_SERVER = `
const http = require("http")
const body = process.env.TAGS_BODY
http.createServer((req, res) => {
  if (req.url === "/api/tags") { res.setHeader("content-type", "application/json"); res.end(body) }
  else { res.statusCode = 404; res.end() }
}).listen(0, "127.0.0.1", function () { process.stdout.write("PORT " + this.address().port + "\\n") })
`
const children: ChildProcess[] = []
async function tagsServer(body: unknown): Promise<string> {
  const c = spawn(process.execPath, ["-e", TAGS_SERVER], { env: { TAGS_BODY: JSON.stringify(body) } as unknown as NodeJS.ProcessEnv })
  children.push(c)
  const port = await new Promise<string>((resolve, reject) => {
    c.stdout.on("data", (b: Buffer) => {
      const m = b.toString().match(/PORT (\d+)/)
      if (m) resolve(m[1])
    })
    c.on("exit", () => reject(new Error("tags server exited")))
  })
  return `http://127.0.0.1:${port}`
}
afterAll(() => {
  for (const c of children) c.kill()
})

function isolatedStartRoot(): string {
  const root = tmp("src")
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true })
  fs.copyFileSync(SCRIPT, path.join(root, "scripts", "hub-start.sh"))
  return root
}

function run(args: string[], env: Record<string, string> = {}) {
  // Isolate HUB_START_ROOT so a developer checkout's .env.local (HUB_API_TOKEN, etc.)
  // cannot collide with the throwaway secrets dir. Tests that need a custom root pass HUB_START_ROOT.
  const isolated: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: os.tmpdir(),
    OLLAMA_BASE_URL: "http://127.0.0.1:9",
    ...env,
  }
  if (!isolated.HUB_START_ROOT) isolated.HUB_START_ROOT = isolatedStartRoot()
  const r = spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: isolated as unknown as NodeJS.ProcessEnv,
    timeout: 30_000,
  })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

describe("hub-start.sh", () => {
  it("creates missing secrets 0600 in a 0700 dir and passes --check in secure mode", () => {
    const d = tmp("create")
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    expect(r.code).toBe(0)
    for (const f of ["hub-api-token", "commander-token-secret", "hub-mint-token", "hub-approver-token"]) {
      const p = path.join(d, "secrets", f)
      expect((fs.statSync(p).mode & 0o777).toString(8)).toBe("600")
      expect(fs.readFileSync(p, "utf8")).toMatch(/^[0-9a-f]{64}$/)
    }
    expect((fs.statSync(path.join(d, "secrets")).mode & 0o777).toString(8)).toBe("700")
    expect(r.out).toContain("SECURE_MODE=1")
    expect(r.out).toContain("mode=secure")
  })

  it("never prints the secret values", () => {
    const d = tmp("noprint")
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    const tok = fs.readFileSync(path.join(d, "secrets", "hub-api-token"), "utf8")
    const cmd = fs.readFileSync(path.join(d, "secrets", "commander-token-secret"), "utf8")
    expect(r.out).not.toContain(tok)
    expect(r.out).not.toContain(cmd)
  })

  it("keeps an existing token stable across runs", () => {
    const d = tmp("stable")
    run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    const a = fs.readFileSync(path.join(d, "secrets", "hub-api-token"), "utf8")
    run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    expect(fs.readFileSync(path.join(d, "secrets", "hub-api-token"), "utf8")).toBe(a)
  })

  it("refuses a group/world-readable token file", () => {
    const d = tmp("perm")
    run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    fs.chmodSync(path.join(d, "secrets", "hub-api-token"), 0o644)
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    expect(r.code).toBe(3)
    expect(r.out).toMatch(/REFUSED: .*mode 644/)
  })

  it("refuses a short or placeholder token", () => {
    for (const bad of ["short", "placeholder-placeholder-placeholder-placeholder"]) {
      const d = tmp("bad")
      fs.mkdirSync(path.join(d, "secrets"), { recursive: true, mode: 0o700 })
      fs.writeFileSync(path.join(d, "secrets", "hub-api-token"), bad, { mode: 0o600 })
      const r = run(["--check"], { HUB_LOCAL_DATA_DIR: d })
      expect(r.code).toBe(3)
      expect(r.out).toContain("REFUSED")
    }
  })

  it("refuses a short commander secret", () => {
    const d = tmp("cmd")
    fs.mkdirSync(path.join(d, "secrets"), { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(d, "secrets", "commander-token-secret"), "x".repeat(10), { mode: 0o600 })
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    expect(r.code).toBe(3)
    expect(r.out).toMatch(/commander token secret .*shorter than 32/)
  })

  it("refuses an env/.env.local HUB_API_TOKEN that contradicts the token file", () => {
    const d = tmp("conflict")
    run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: d, HUB_API_TOKEN: "f".repeat(64) })
    expect(r.code).toBe(3)
    expect(r.out).toMatch(/HUB_API_TOKEN is set .* differs/)
  })

  it("refuses when the secrets path cannot be created", () => {
    const d = tmp("ro")
    fs.writeFileSync(path.join(d, "secrets"), "not a dir")
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: d })
    expect(r.code).not.toBe(0)
  })

  it("open-lab sets HUB_OPEN_LAB=1, SECURE_MODE=0 and refuses a non-loopback bind", () => {
    const d = tmp("lab")
    const ok = run(["--open-lab", "--check"], { HUB_LOCAL_DATA_DIR: d })
    expect(ok.code).toBe(0)
    expect(ok.out).toContain("SECURE_MODE=0 HUB_OPEN_LAB=1")
    const bad = run(["--open-lab", "--host", "0.0.0.0", "--check"], { HUB_LOCAL_DATA_DIR: d })
    expect(bad.code).toBe(4)
  })

  it("picks llama3.2 when pulled", async () => {
    const tagsUrl = await tagsServer({ models: [{ name: "nomic-embed-text:latest", capabilities: ["embedding"] }, { name: "qwen2.5:0.5b" }, { name: "llama3.2:3b" }] })
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: tmp("llama"), OLLAMA_BASE_URL: tagsUrl })
    expect(r.out).toContain("OLLAMA_OPS_MODEL=llama3.2:3b")
    expect(r.out).toContain("BRAIN_OLLAMA_MODEL=llama3.2:3b")
  })

  it("falls back to a pulled chat model (skipping embedding/vision) when llama3.2 is absent", async () => {
    const tagsUrl = await tagsServer({
      models: [
        { name: "moondream2:latest", capabilities: ["completion", "vision"] },
        { name: "nomic-embed-text:latest", capabilities: ["embedding"] },
        { name: "qwen2.5:0.5b", capabilities: ["tools", "completion"] },
      ],
    })
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: tmp("qwen"), OLLAMA_BASE_URL: tagsUrl })
    expect(r.out).toContain("OLLAMA_OPS_MODEL=qwen2.5:0.5b (ollama:/api/tags)")
  })

  it("leaves the model unset (honest) when Ollama is unreachable, and respects an explicit model", () => {
    const r = run(["--check"], { HUB_LOCAL_DATA_DIR: tmp("down") })
    expect(r.out).toContain("OLLAMA_OPS_MODEL=<unset>")
    const e = run(["--check"], { HUB_LOCAL_DATA_DIR: tmp("explicit"), OLLAMA_OPS_MODEL: "mistral:7b" })
    expect(e.out).toContain("OLLAMA_OPS_MODEL=mistral:7b (env)")
  })

  it("reads .env.local without eval and lets the process env win", () => {
    const root = tmp("root")
    fs.mkdirSync(path.join(root, "scripts"))
    fs.copyFileSync(SCRIPT, path.join(root, "scripts", "hub-start.sh"))
    const pwned = path.join(root, "pwned")
    fs.writeFileSync(path.join(root, ".env.local"), `OLLAMA_OPS_MODEL="from-env-local"\nIKY_OSINT_ENABLED=$(touch ${pwned})\n# comment\n`)
    const r = run(["--check"], { HUB_START_ROOT: root })
    expect(r.out).toContain("OLLAMA_OPS_MODEL=from-env-local (env)")
    expect(fs.existsSync(pwned)).toBe(false)
    const w = run(["--check"], { HUB_START_ROOT: root, OLLAMA_OPS_MODEL: "from-process" })
    expect(w.out).toContain("OLLAMA_OPS_MODEL=from-process")
  })

  it("refuses to start without a production build (no silent dev fallback)", () => {
    const root = tmp("nobuild")
    const r = run([], { HUB_START_ROOT: root })
    expect(r.code).toBe(5)
    expect(r.out).toContain("no production build")
  })

  it("rejects unknown flags", () => {
    expect(run(["--yolo"]).code).toBe(2)
  })
})
