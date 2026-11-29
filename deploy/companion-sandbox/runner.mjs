// Companion sandbox runner — tiny HTTP API inside the hardened sandbox container. No dependencies.
// Auth: Bearer SANDBOX_TOKEN. Commands run as the unprivileged container user with a minimal env (no hub secrets).
// Filesystem tools are jailed to /repo (companion dev clone); labs live in /work/labs/<name>.
import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import { spawn } from "node:child_process"
import crypto from "node:crypto"

const TOKEN = process.env.SANDBOX_TOKEN || ""
const PORT = Number(process.env.PORT || 7811)
const REPO = "/repo"
const WORK = "/work"
const LABS = path.join(WORK, "labs")
const MAX_OUT = 64_000
fs.mkdirSync(LABS, { recursive: true })

const which = (b) => ["/usr/bin", "/usr/local/bin", "/bin", "/opt/microsoft/powershell/7"].some((d) => fs.existsSync(path.join(d, b)))
const SHELLS = ["bash", which("pwsh") ? "pwsh" : null, which("pwsh") ? "cmd(compat)" : null, "python3", "node"].filter(Boolean)
const SAFE_ENV = { PATH: "/usr/local/bin:/usr/bin:/bin:/opt/microsoft/powershell/7", HOME: WORK, LANG: "C.UTF-8", DOTNET_CLI_TELEMETRY_OPTOUT: "1", POWERSHELL_TELEMETRY_OPTOUT: "1", CI: "1" }

function run(bin, args, { cwd = WORK, timeoutMs = 60_000, input } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    let out = "", err = "", done = false
    const p = spawn(bin, args, { cwd, env: SAFE_ENV })
    const kill = setTimeout(() => { p.kill("SIGKILL") }, Math.min(timeoutMs, 300_000))
    p.stdout.on("data", (d) => { if (out.length < MAX_OUT) out += d })
    p.stderr.on("data", (d) => { if (err.length < 16_000) err += d })
    p.on("error", (e) => { if (!done) { done = true; clearTimeout(kill); resolve({ ok: false, error: e.message, durationMs: Date.now() - t0 }) } })
    p.on("close", (code, sig) => { if (!done) { done = true; clearTimeout(kill); resolve({ ok: code === 0, exitCode: code, timedOut: sig === "SIGKILL", stdout: out.slice(0, MAX_OUT), stderr: err.slice(0, 16_000), durationMs: Date.now() - t0 }) } })
    if (input) p.stdin.end(input)
    else p.stdin.end()
  })
}

const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40)
function labDir(lab) {
  if (!lab) return WORK
  const d = path.join(LABS, slug(lab))
  fs.mkdirSync(d, { recursive: true })
  return d
}
function cwdFor(b) {
  if (b.lab) return labDir(b.lab)
  if (b.cwd === "/repo" && fs.existsSync(REPO)) return REPO
  return WORK
}
function inRepo(rel) {
  const abs = path.resolve(REPO, String(rel || ".").replace(/^\/+/, ""))
  if (abs !== REPO && !abs.startsWith(REPO + "/")) throw new Error("path escapes /repo")
  if (/(^|\/)\.git(\/|$)|(^|\/)\.env|node_modules\//.test(path.relative(REPO, abs))) throw new Error("path not allowed (.git, .env*, node_modules)")
  return abs
}

const routes = {
  "/health": async () => ({ ok: true, shells: SHELLS, repo: fs.existsSync(path.join(REPO, "package.json")), labs: fs.readdirSync(LABS) }),
  "/exec": async (b) => {
    const cmd = String(b.cmd || "")
    if (!cmd) return { ok: false, error: "cmd required" }
    const cwd = cwdFor(b)
    const timeoutMs = Number(b.timeoutMs) || 60_000
    if (b.shell === "pwsh" || b.shell === "cmd") {
      if (!which("pwsh")) return { ok: false, error: "pwsh not installed in this sandbox image" }
      const r = await run("pwsh", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", cmd], { cwd, timeoutMs })
      return b.shell === "cmd" ? { ...r, note: "cmd-compat: executed by PowerShell (aliases dir/type/copy/del/cls/echo); not Windows cmd.exe" } : r
    }
    return run("bash", ["-lc", cmd], { cwd, timeoutMs })
  },
  "/run": async (b) => {
    const lang = String(b.lang || "python")
    const dir = labDir(b.lab || "scratch")
    const ext = { python: "py", node: "mjs", bash: "sh" }[lang]
    if (!ext) return { ok: false, error: "lang must be python | node | bash" }
    const f = path.join(dir, `run-${crypto.randomBytes(4).toString("hex")}.${ext}`)
    fs.writeFileSync(f, String(b.code || ""))
    const bin = { python: "python3", node: "node", bash: "bash" }[lang]
    const r = await run(bin, [f], { cwd: dir, timeoutMs: Number(b.timeoutMs) || 60_000 })
    return { ...r, file: path.relative(WORK, f) }
  },
  "/lab": async (b) => {
    if (b.op === "list") return { ok: true, labs: fs.readdirSync(LABS) }
    const name = slug(b.lab)
    if (!name) return { ok: false, error: "lab name required" }
    if (b.op === "create") return { ok: true, lab: name, path: path.relative(WORK, labDir(name)) }
    if (b.op === "destroy") { fs.rmSync(path.join(LABS, name), { recursive: true, force: true }); return { ok: true, destroyed: name } }
    return { ok: false, error: "op must be create | list | destroy" }
  },
  "/fs/list": async (b) => {
    const abs = inRepo(b.path)
    return { ok: true, path: path.relative(REPO, abs) || ".", entries: fs.readdirSync(abs, { withFileTypes: true }).filter((e) => e.name !== ".git" && e.name !== "node_modules").map((e) => (e.isDirectory() ? e.name + "/" : e.name)).slice(0, 500) }
  },
  "/fs/read": async (b) => {
    const abs = inRepo(b.path)
    const lines = fs.readFileSync(abs, "utf8").split("\n")
    const start = Math.max(1, Number(b.start) || 1)
    const end = Math.min(lines.length, Number(b.end) || start + 299)
    return { ok: true, path: path.relative(REPO, abs), totalLines: lines.length, start, end, text: lines.slice(start - 1, end).map((l, i) => `${start + i}: ${l}`).join("\n") }
  },
  "/fs/search": async (b) => {
    const q = String(b.query || "")
    if (!q) return { ok: false, error: "query required" }
    const args = ["-n", "--max-count", "5", "--max-columns", "200", "-g", "!node_modules", "-g", "!.next", "-g", "!*.lock", "-g", "!package-lock.json"]
    if (b.glob) args.push("-g", String(b.glob))
    args.push("--", q, ".")
    const r = await run("rg", args, { cwd: REPO, timeoutMs: 20_000 })
    return { ok: r.exitCode === 0 || r.exitCode === 1, matches: (r.stdout || "").split("\n").slice(0, 120).join("\n"), exitCode: r.exitCode }
  },
  "/fs/write": async (b) => {
    const abs = inRepo(b.path)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, String(b.content ?? ""))
    return { ok: true, path: path.relative(REPO, abs), bytes: Buffer.byteLength(String(b.content ?? "")) }
  },
  "/fs/patch": async (b) => {
    const abs = inRepo(b.path)
    const src = fs.readFileSync(abs, "utf8")
    const find = String(b.find ?? "")
    const n = find ? src.split(find).length - 1 : 0
    if (n !== 1) return { ok: false, error: n === 0 ? "find text not found" : `find text matches ${n} times — make it unique` }
    fs.writeFileSync(abs, src.replace(find, String(b.replace ?? "")))
    return { ok: true, path: path.relative(REPO, abs) }
  },
  "/fs/delete": async (b) => {
    const abs = inRepo(b.path)
    if (fs.statSync(abs).isDirectory()) return { ok: false, error: "directories are not deleted" }
    fs.unlinkSync(abs)
    return { ok: true, deleted: path.relative(REPO, abs) }
  },
  "/git": async (b) => {
    const op = String(b.op || "status")
    const g = (args) => run("git", ["-c", "safe.directory=/repo", ...args], { cwd: REPO, timeoutMs: 30_000 })
    if (op === "status") return g(["status", "-sb"])
    if (op === "diff") return g(["diff", "--stat", "-p", "--no-color"])
    if (op === "log") return g(["log", "--oneline", "-15"])
    if (op === "branch") return g(["branch", "--show-current"])
    if (op === "commit") {
      const br = ((await g(["branch", "--show-current"])).stdout || "").trim()
      if (!br || br === "main" || br === "master") return { ok: false, error: `refusing to commit on '${br || "detached"}' — companion commits only on its own branch` }
      const add = await g(["add", "-A"])
      if (!add.ok) return add
      return g(["-c", "user.name=Hub Companion", "-c", "user.email=companion@localhost", "commit", "-m", String(b.message || "companion change").slice(0, 200)])
    }
    return { ok: false, error: "op must be status | diff | log | branch | commit (push is not available)" }
  },
}

http
  .createServer(async (req, res) => {
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)) }
    const auth = req.headers.authorization || ""
    const want = Buffer.from(`Bearer ${TOKEN}`)
    const got = Buffer.from(auth)
    if (!TOKEN || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return send(401, { ok: false, error: "unauthorized" })
    const fn = routes[req.url?.split("?")[0] || ""]
    if (!fn || req.method !== "POST") return send(404, { ok: false, error: "not found" })
    let raw = ""
    req.on("data", (d) => { if (raw.length < 2_000_000) raw += d })
    req.on("end", async () => {
      try {
        send(200, await fn(raw ? JSON.parse(raw) : {}))
      } catch (e) {
        send(200, { ok: false, error: String(e?.message || e).slice(0, 300) })
      }
    })
  })
  .listen(PORT, "0.0.0.0", () => console.log(`companion sandbox runner on :${PORT} shells=${SHELLS.join(",")}`))
