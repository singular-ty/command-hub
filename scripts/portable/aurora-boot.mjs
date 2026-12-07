#!/usr/bin/env node
/**
 * AURORA PORTABLE launcher (docs/AURORA_PORTABLE.md). Runs under the stick's own Node runtime:
 *   Windows: AURORA.cmd [command]        Linux: bash aurora.sh [command]
 *
 *   start [--port N] [--ollama-port N] [--no-browser] [--no-ollama] [--no-invite]   (default command)
 *   stop | status
 *   init                         create config/env.enc with fresh hub tokens (asks for a new passphrase)
 *   encrypt-env --in FILE [--out FILE] [--force] [--exclude REGEX]... [--keep-host-paths] [--no-add-missing]
 *   pull [TAG...]                download models into ai/models through the stick's Ollama (default: catalog default)
 *   models                       list the model catalog + what is on the stick
 *   invite [--hours N]           mint a one-time AURORA operator invite (hub key comes from env.enc)
 *   token                        copy HUB_API_TOKEN to the clipboard (never printed unless --print)
 *   verify                       check every shipped file against SHA256SUMS
 *
 * Rules: 127.0.0.1 only; SECURE_MODE=1 and HUB_OPEN_LAB=0 are forced; secrets are decrypted into memory only
 * and passed to the hub/Ollama as process env; HOME/TEMP/APPDATA/caches are redirected onto the stick.
 * AURORA_ENV_PASSPHRASE (automation/testing only) is read once and removed from the environment.
 */
import fs from "node:fs"
import path from "node:path"
import net from "node:net"
import crypto from "node:crypto"
import { spawn, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { decryptEnv, encryptEnv, parseEnv, serializeEnv, filterEnv, addMissingTokens, tokenCollisions, MIN_PASSPHRASE } from "./aurora-envcrypt.mjs"

const T0 = Date.now()
const IS_WIN = process.platform === "win32"
const LAUNCHER = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(LAUNCHER, "..")
const P = {
  app: path.join(ROOT, "app"),
  data: path.join(ROOT, "data"),
  config: path.join(ROOT, "config"),
  logs: path.join(ROOT, "logs"),
  ai: path.join(ROOT, "ai"),
  models: path.join(ROOT, "ai", "models"),
  run: path.join(ROOT, "data", "run"),
  tmp: path.join(ROOT, "data", "tmp"),
  home: path.join(ROOT, "data", "home"),
  envEnc: path.join(ROOT, "config", "env.enc"),
  conf: path.join(ROOT, "config", "aurora.json"),
  runFile: path.join(ROOT, "data", "run", "aurora.json"),
}
const IS_TERMUX = !IS_WIN && /com\.termux/.test(process.env.PREFIX || "")
// Ollama: AURORA_OLLAMA_BIN wins, then the stick's own build, then an ollama on PATH (Termux `pkg install ollama`,
// or a PC that already has Ollama installed; see docs/AURORA_PHONE.md).
function findOllama() {
  const own = IS_WIN ? path.join(P.ai, "ollama-win", "ollama.exe") : path.join(P.ai, "ollama-linux", "bin", "ollama")
  if (process.env.AURORA_OLLAMA_BIN) return process.env.AURORA_OLLAMA_BIN
  if (fs.existsSync(own)) return own
  for (const d of (process.env.PATH || "").split(path.delimiter)) {
    const f = d && path.join(d, IS_WIN ? "ollama.exe" : "ollama")
    if (f && fs.existsSync(f)) return f
  }
  return own
}
const OLLAMA_BIN = findOllama()
const MODEL_ENV_KEYS = ["LOCAL_LLM_MODEL", "OLLAMA_OPS_MODEL", "OLLAMA_MODEL", "BRAIN_OLLAMA_MODEL", "HARMONIC_LOCAL_MODEL", "KEPLER_OLLAMA_MODEL", "COMPANION_MODEL"]
// *_ROOT paths the hub resolves outside its own tree; on the stick they all live under data/roots/.
const ROOT_KEYS = ["G18_DATA_ROOT", "TRANSLILUCENSE_ROOT", "VENICE_VAULT_ROOT", "VERCEL_V0_ROOT", "ENGINES_ROOT", "HEIMDALL_ENGINES_ROOT", "EVIDENCE_ROOT", "RECLAIM_PACKS_ROOT", "DIMM_ROOT"]

const argv = process.argv.slice(2)
const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : "start"
const args = argv[0] === cmd ? argv.slice(1) : argv
const has = (k) => args.includes(`--${k}`)
const flag = (k, d) => {
  const i = args.indexOf(`--${k}`)
  return i >= 0 && args[i + 1] !== undefined && !args[i + 1].startsWith("--") ? args[i + 1] : d
}
const flags = (k) => args.flatMap((a, i) => (a === `--${k}` && args[i + 1] ? [args[i + 1]] : []))
const say = (m) => console.log(`[AURORA] ${m}`)
const die = (m, code = 1) => {
  console.error(`[AURORA] ERROR: ${m}`)
  process.exit(code)
}

function readJson(f, d) {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"))
  } catch {
    return d
  }
}
function config() {
  const catalog = readJson(path.join(LAUNCHER, "models.json"), { default: "huihui_ai/qwen3-abliterated:14b", models: [] })
  const c = readJson(P.conf, {})
  return { port: 3300, ollamaPort: 11500, model: catalog.default, ...c, catalog }
}
function ensureDirs() {
  for (const d of [P.data, P.config, P.logs, P.models, P.run, P.tmp, P.home, path.join(P.home, "AppData", "Roaming"), path.join(P.home, "AppData", "Local"), path.join(P.data, "cache"), path.join(P.data, "roots")])
    fs.mkdirSync(d, { recursive: true })
}

// ---------------------------------------------------------------- passphrase input (hidden)
async function promptHidden(question) {
  const stdin = process.stdin
  if (!stdin.isTTY) {
    // piped input: read one line
    process.stdout.write(question)
    return await new Promise((res) => {
      let buf = ""
      const on = (d) => {
        buf += d
        const i = buf.search(/\r?\n/)
        if (i >= 0) {
          stdin.off("data", on)
          stdin.pause()
          res(buf.slice(0, i))
        }
      }
      stdin.setEncoding("utf8")
      stdin.on("data", on)
      stdin.resume()
    })
  }
  process.stdout.write(question)
  return await new Promise((res) => {
    let buf = ""
    stdin.setRawMode(true)
    stdin.setEncoding("utf8")
    const done = () => {
      stdin.setRawMode(false)
      stdin.off("data", on)
      stdin.pause()
      process.stdout.write("\n")
      res(buf)
    }
    const on = (s) => {
      for (const ch of s) {
        if (ch === "\r" || ch === "\n") return done()
        if (ch === "\u0003") {
          stdin.setRawMode(false)
          process.stdout.write("\n")
          process.exit(130)
        }
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1)
        else if (ch >= " ") buf += ch
      }
    }
    stdin.on("data", on)
    stdin.resume()
  })
}
function takeEnvPassphrase() {
  const v = process.env.AURORA_ENV_PASSPHRASE
  delete process.env.AURORA_ENV_PASSPHRASE
  return v || null
}
async function unlockEnv() {
  if (!fs.existsSync(P.envEnc)) return null
  const blob = fs.readFileSync(P.envEnc, "utf8")
  const auto = takeEnvPassphrase()
  for (let i = 0; i < 3; i++) {
    const pass = auto ?? (await promptHidden("Passphrase for config/env.enc: "))
    try {
      const env = parseEnv(decryptEnv(blob, pass))
      return env
    } catch (e) {
      console.error(`[AURORA] ${e.message}`)
      if (auto) break
    }
  }
  die("could not unlock config/env.enc", 3)
}
async function newPassphrase() {
  const auto = takeEnvPassphrase()
  if (auto) return auto
  for (;;) {
    const a = await promptHidden(`New passphrase for env.enc (min ${MIN_PASSPHRASE} chars, it is the only key): `)
    if (a.length < MIN_PASSPHRASE) {
      console.error(`[AURORA] too short`)
      continue
    }
    const b = await promptHidden("Repeat passphrase: ")
    if (a !== b) {
      console.error("[AURORA] did not match")
      continue
    }
    return a
  }
}

// ---------------------------------------------------------------- env assembly
function portableEnv(secrets, cfg, port, ollamaPort) {
  const base = { ...process.env }
  for (const k of Object.keys(base)) if (/^(NODE_OPTIONS|NODE_PATH|NODE_EXTRA_CA_CERTS|npm_.*)$/i.test(k)) delete base[k]
  const { kept, dropped } = filterEnv(secrets || {}, { stripHostPaths: true })
  if (dropped.burned.length) say(`excluded burned keys: ${dropped.burned.join(", ")}`)
  if (dropped.hostPath.length) say(`re-pointed ${dropped.hostPath.length} host path setting(s) to the stick: ${dropped.hostPath.join(", ")}`)
  const ollamaUrl = `http://127.0.0.1:${ollamaPort}`
  const roots = Object.fromEntries(ROOT_KEYS.map((k) => [k, path.join(P.data, "roots", k.replace(/_ROOT$/, "").toLowerCase())]))
  for (const d of Object.values(roots)) fs.mkdirSync(d, { recursive: true })
  const redirect = {
    HOME: P.home,
    USERPROFILE: P.home,
    APPDATA: path.join(P.home, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(P.home, "AppData", "Local"),
    TEMP: P.tmp,
    TMP: P.tmp,
    TMPDIR: P.tmp,
    XDG_CACHE_HOME: path.join(P.data, "cache"),
    XDG_CONFIG_HOME: path.join(P.home, ".config"),
    XDG_DATA_HOME: path.join(P.home, ".local", "share"),
    npm_config_cache: path.join(P.data, "cache", "npm"),
    CUDA_CACHE_PATH: path.join(P.data, "cache", "nv"),
    PLAYWRIGHT_BROWSERS_PATH: path.join(P.data, "cache", "ms-playwright"),
  }
  const forced = {
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    HOSTNAME: "127.0.0.1",
    HUB_HOST: "127.0.0.1",
    PORT: String(port),
    SECURE_MODE: "1",
    HUB_OPEN_LAB: "0",
    AURORA_PORTABLE: "1",
    AURORA_PORTABLE_ROOT: ROOT,
    OLLAMA_BASE_URL: ollamaUrl,
    LOCAL_LLM_BASE_URL: ollamaUrl,
    OLLAMA_HOST: `127.0.0.1:${ollamaPort}`,
    OLLAMA_MODELS: P.models,
    NEXT_INTERNAL_URL: `http://127.0.0.1:${port}`,
    AUDIT_LOG_DIR: path.join(P.logs, "audit"),
    ...roots,
  }
  // Defaults (env.enc wins): the dev AI builder answers through the local model instead of the symbolic short-circuit.
  const defaults = { DEV_OPERATOR_PREFER_LLM: "1" }
  return { ...base, ...redirect, ...defaults, ...kept, ...forced }
}

// ---------------------------------------------------------------- processes
function portFree(port) {
  return new Promise((res) => {
    const s = net.createServer()
    s.once("error", () => res(false))
    s.listen(port, "127.0.0.1", () => s.close(() => res(true)))
  })
}
async function pickPort(start, label) {
  for (let p = start; p < start + 50; p++) if (await portFree(p)) return p
  die(`no free port near ${start} for ${label}`)
}
async function waitHttp(url, ms, okFn = (r) => r.status < 500) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(3000) })
      if (okFn(r)) return true
    } catch {}
    await new Promise((r) => setTimeout(r, 400))
  }
  return false
}
function launch(bin, argsList, env, logName, cwd) {
  const log = fs.openSync(path.join(P.logs, logName), "a")
  fs.writeSync(log, `\n===== ${new Date().toISOString()} start ${path.basename(bin)} ${argsList.join(" ")} =====\n`)
  const child = spawn(bin, argsList, { env, cwd, stdio: ["ignore", log, log], windowsHide: true, detached: !IS_WIN })
  fs.closeSync(log)
  return child
}
function killTree(pid) {
  if (!pid) return
  try {
    if (IS_WIN) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
    else {
      try {
        process.kill(-pid, "SIGTERM")
      } catch {
        process.kill(pid, "SIGTERM")
      }
    }
  } catch {}
}
function alive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === "EPERM"
  }
}
function wipeTmp() {
  try {
    for (const f of fs.readdirSync(P.tmp)) fs.rmSync(path.join(P.tmp, f), { recursive: true, force: true })
  } catch {}
}
function openBrowser(url) {
  try {
    if (IS_WIN) spawn("rundll32", ["url.dll,FileProtocolHandler", url], { detached: true, stdio: "ignore", windowsHide: true }).unref()
    else spawn(IS_TERMUX ? "termux-open-url" : "xdg-open", [url], { detached: true, stdio: "ignore" }).unref()
  } catch {
    say(`open ${url} in your browser`)
  }
}
async function ollamaTags(base) {
  try {
    const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) })
    const j = await r.json()
    return (j.models || []).map((m) => m.name)
  } catch {
    return []
  }
}
function normTag(t) {
  return t.includes(":") ? t : `${t}:latest`
}
async function startOllama(env, ollamaPort) {
  if (!fs.existsSync(OLLAMA_BIN)) {
    say(`portable Ollama not found at ${path.relative(ROOT, OLLAMA_BIN)}; local AI is offline (cloud keys in env.enc still work)`)
    return null
  }
  if (!IS_WIN) {
    try {
      fs.chmodSync(OLLAMA_BIN, 0o755)
    } catch {}
  }
  const child = launch(OLLAMA_BIN, ["serve"], { ...env, OLLAMA_NOHISTORY: "1" }, "ollama.log", P.ai)
  const ok = await waitHttp(`http://127.0.0.1:${ollamaPort}/api/version`, 60000, (r) => r.ok)
  if (!ok) {
    killTree(child.pid)
    say("Ollama did not come up in 60 s (see logs/ollama.log); continuing without local AI")
    return null
  }
  return child
}

// ---------------------------------------------------------------- commands
async function cmdStart() {
  ensureDirs()
  const prev = readJson(P.runFile, null)
  if (prev && alive(prev.launcherPid)) {
    say(`already running at ${prev.url} (pid ${prev.launcherPid}); use "stop" first`)
    if (!has("no-browser")) openBrowser(prev.url)
    return
  }
  if (!fs.existsSync(path.join(P.app, "server.js"))) die(`hub build missing (${path.join(P.app, "server.js")})`)
  const cfg = config()
  let secrets = await unlockEnv()
  if (!secrets) {
    say("no config/env.enc yet: creating one with fresh hub tokens (run make-env on your main machine to bring your own keys)")
    secrets = await cmdInit()
  }
  const collide = tokenCollisions(secrets)
  if (collide.length) die(`hub tokens must be distinct (${collide.join(", ")}); fix env.enc`, 3)
  if (!secrets.HUB_API_TOKEN) say("WARNING: env.enc has no HUB_API_TOKEN; SECURE_MODE will refuse privileged API calls")
  const tUnlock = Date.now()
  const port = await pickPort(Number(flag("port", cfg.port)), "hub")
  const ollamaPort = await pickPort(Number(flag("ollama-port", cfg.ollamaPort)), "ollama")
  const env = portableEnv(secrets, cfg, port, ollamaPort)
  secrets = null

  const children = {}
  let stopping = false
  const stop = (why, code = 0) => {
    if (stopping) return
    stopping = true
    say(`stopping (${why})`)
    killTree(children.hub?.pid)
    killTree(children.ollama?.pid)
    try {
      fs.rmSync(P.runFile, { force: true })
    } catch {}
    wipeTmp()
    say("stopped; temp wiped")
    process.exit(code)
  }
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
    try {
      process.on(s, () => stop(s))
    } catch {}
  }

  if (!has("no-ollama")) {
    say(`starting local AI (Ollama) on 127.0.0.1:${ollamaPort}, models in ${path.relative(ROOT, P.models)}`)
    children.ollama = await startOllama(env, ollamaPort)
  }
  const tOllama = Date.now()
  const installed = children.ollama ? await ollamaTags(`http://127.0.0.1:${ollamaPort}`) : []
  const want = normTag(cfg.model)
  const pick = installed.includes(want) ? want : installed.find((m) => !/embed/i.test(m)) || want
  for (const k of MODEL_ENV_KEYS) {
    if (!env[k] || !installed.includes(normTag(env[k]))) env[k] = pick
  }
  if (children.ollama) say(installed.length ? `local models: ${installed.join(", ")} (default ${pick})` : `no models on the stick yet: run "pull" (default ${want})`)

  say(`starting hub on http://127.0.0.1:${port}`)
  children.hub = launch(process.execPath, [path.join(P.app, "server.js")], env, "hub.log", P.app)
  children.hub.on("exit", (c) => {
    if (!stopping) {
      console.error(`[AURORA] hub exited (code ${c}); see logs/hub.log`)
      stop("hub exited", 1)
    }
  })
  children.ollama?.on("exit", (c) => {
    if (!stopping) say(`Ollama exited (code ${c}); local AI offline (see logs/ollama.log)`)
  })
  // The hub only listens on 127.0.0.1, but Next builds its own redirects (login, 301s) as http://localhost:<port>.
  // Use the same host in the browser so session cookies stay on one origin.
  const url = `http://localhost:${port}`
  const up = await waitHttp(`http://127.0.0.1:${port}/boot`, 180000)
  if (!up) stop("hub did not answer within 180 s", 1)
  const tReady = Date.now()
  fs.writeFileSync(
    P.runFile,
    JSON.stringify({ launcherPid: process.pid, hubPid: children.hub.pid, ollamaPid: children.ollama?.pid || null, url, port, ollamaPort, model: pick, startedAt: new Date().toISOString() }, null, 1),
  )
  say(`READY ${url}  (unlock ${((tUnlock - T0) / 1000).toFixed(1)}s, ollama ${((tOllama - tUnlock) / 1000).toFixed(1)}s, hub ${((tReady - tOllama) / 1000).toFixed(1)}s, total ${((tReady - T0) / 1000).toFixed(1)}s)`)

  let openUrl = url
  if (!has("no-invite") && !hasOperators()) {
    const inv = mintInvite(env, url, 2)
    if (inv?.link) {
      openUrl = inv.link
      say("first run: no operator account on this stick yet. The browser opens a one-time enrollment link (expires in 2 h).")
      say(`if it does not open, use: ${inv.link}`)
    }
  }
  if (!has("no-browser")) openBrowser(openUrl)
  say("leave this window open; Ctrl+C (or closing it, or AURORA stop) shuts everything down")
  await new Promise(() => {})
}

function hasOperators() {
  for (const f of [path.join(P.app, "data", "aurora-black", "operators.json"), path.join(P.app, "data", "aurora", "operators.json")]) {
    const j = readJson(f, null)
    if (Array.isArray(j) ? j.length : j && Object.keys(j.operators || j).length) return true
  }
  return false
}
function mintInvite(env, base, hours) {
  const r = spawnSync(process.execPath, [path.join(P.app, "scripts", "aurora", "invite.mjs"), "create", "--purpose", "operator", "--role", "owner", "--label", "portable-owner", "--hours", String(hours), "--base", base, "--json"], {
    cwd: P.app,
    env,
    encoding: "utf8",
    windowsHide: true,
  })
  try {
    return JSON.parse(r.stdout.trim().split(/\r?\n/).pop())
  } catch {
    say(`could not mint an invite: ${(r.stderr || "").trim().slice(0, 200)}`)
    return null
  }
}

async function cmdStop() {
  const prev = readJson(P.runFile, null)
  if (!prev) return say("not running")
  killTree(prev.hubPid)
  killTree(prev.ollamaPid)
  killTree(prev.launcherPid)
  fs.rmSync(P.runFile, { force: true })
  wipeTmp()
  say("stopped")
}
async function cmdStatus() {
  const prev = readJson(P.runFile, null)
  if (!prev || !alive(prev.launcherPid)) return say("not running")
  const hub = await waitHttp(`http://127.0.0.1:${prev.port}/boot`, 3000)
  const oll = await ollamaTags(`http://127.0.0.1:${prev.ollamaPort}`)
  say(`running: ${prev.url} hub=${hub ? "up" : "DOWN"} ollama=${oll.length ? `up (${oll.join(", ")})` : "down/no models"} since ${prev.startedAt}`)
}

function writeEnvEnc(envObj, pass, out) {
  const blob = encryptEnv(serializeEnv(envObj), pass)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  if (fs.existsSync(out)) {
    if (!has("force")) die(`${out} exists; pass --force to replace it (the old one is kept as .bak)`)
    fs.copyFileSync(out, `${out}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`)
  }
  const tmp = `${out}.tmp-${process.pid}`
  fs.writeFileSync(tmp, blob, { mode: 0o600 })
  fs.renameSync(tmp, out)
  try {
    fs.chmodSync(out, 0o600)
  } catch {}
}
async function cmdInit() {
  ensureDirs()
  if (fs.existsSync(P.envEnc) && !has("force")) die("config/env.enc already exists (use encrypt-env --force to replace)")
  const { env, added } = addMissingTokens({})
  const pass = await newPassphrase()
  writeEnvEnc(env, pass, P.envEnc)
  say(`config/env.enc created with ${added.length} fresh secrets (${added.join(", ")})`)
  return env
}
async function cmdEncryptEnv() {
  const inFile = flag("in")
  if (!inFile) die("encrypt-env needs --in <path to .env.local>")
  const out = path.resolve(flag("out", P.envEnc))
  const raw = parseEnv(fs.readFileSync(inFile, "utf8"))
  const extra = flags("exclude").map((s) => new RegExp(s, "i"))
  const { kept, dropped } = filterEnv(raw, { extraExclude: extra, stripHostPaths: !has("keep-host-paths") })
  let env = kept
  let added = []
  if (!has("no-add-missing")) ({ env, added } = addMissingTokens(kept))
  const collide = tokenCollisions(env)
  if (collide.length) die(`hub tokens must be distinct (${collide.join(", ")})`, 3)
  const pass = await newPassphrase()
  writeEnvEnc(env, pass, out)
  say(`wrote ${out}: ${Object.keys(env).length} keys encrypted (names only below, never values)`)
  if (dropped.burned.length) say(`  dropped burned: ${dropped.burned.join(", ")}`)
  if (dropped.excluded.length) say(`  dropped by --exclude: ${dropped.excluded.join(", ")}`)
  if (dropped.hostPath.length) say(`  dropped host paths (the stick sets its own): ${dropped.hostPath.join(", ")}`)
  if (added.length) say(`  generated (were missing): ${added.join(", ")}`)
}

async function cmdPull() {
  ensureDirs()
  const cfg = config()
  const tags = args.filter((a) => !a.startsWith("--"))
  if (!tags.length) tags.push(cfg.model)
  let ollamaPort = cfg.ollamaPort
  const prev = readJson(P.runFile, null)
  let tempChild = null
  if (prev && alive(prev.launcherPid) && prev.ollamaPort) ollamaPort = prev.ollamaPort
  else {
    ollamaPort = await pickPort(cfg.ollamaPort, "ollama")
    tempChild = await startOllama(portableEnv({}, cfg, cfg.port, ollamaPort), ollamaPort)
    if (!tempChild) die("cannot start the stick's Ollama")
  }
  try {
    for (const tag of tags) {
      const known = cfg.catalog.models.find((m) => m.tag === tag)
      say(`pulling ${tag}${known ? ` (${known.gb} GB)` : ""} into ${path.relative(ROOT, P.models)}`)
      const r = await fetch(`http://127.0.0.1:${ollamaPort}/api/pull`, { method: "POST", body: JSON.stringify({ model: tag, stream: true }) })
      if (!r.ok || !r.body) die(`pull ${tag} failed: HTTP ${r.status}`)
      let last = -1, buf = "", lastStatus = ""
      const dec = new TextDecoder()
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true })
        let i
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i)
          buf = buf.slice(i + 1)
          if (!line.trim()) continue
          const j = JSON.parse(line)
          if (j.error) die(`pull ${tag}: ${j.error}`)
          if (j.total && j.completed) {
            const pct = Math.floor((j.completed / j.total) * 100)
            if (pct >= last + 10) {
              last = pct
              process.stdout.write(`  ${pct}%`)
            }
          } else if (j.status && j.status !== lastStatus) {
            lastStatus = j.status
            if (!/^pulling [0-9a-f]{6,}/.test(j.status)) process.stdout.write(`\n  ${j.status}`)
          }
        }
      }
      process.stdout.write("\n")
    }
    say(`on the stick now: ${(await ollamaTags(`http://127.0.0.1:${ollamaPort}`)).join(", ")}`)
  } finally {
    if (tempChild) killTree(tempChild.pid)
  }
}
async function cmdModels() {
  const cfg = config()
  let have = []
  const prev = readJson(P.runFile, null)
  if (prev && alive(prev.launcherPid)) have = await ollamaTags(`http://127.0.0.1:${prev.ollamaPort}`)
  else {
    // read manifests directly (no server needed)
    const base = path.join(P.models, "manifests", "registry.ollama.ai")
    const walk = (d, parts = []) =>
      fs.existsSync(d)
        ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), [...parts, e.name]) : [[...parts, e.name]]))
        : []
    have = walk(base).map((p) => `${(p[0] === "library" ? p.slice(1, -1) : p.slice(0, -1)).join("/")}:${p.at(-1)}`)
  }
  console.log(`default: ${cfg.model}\n`)
  console.log("  size GB  on stick  tag  (role)")
  for (const m of cfg.catalog.models) console.log(`  ${m.gb.toFixed(2).padStart(7)}  ${have.includes(m.tag) ? "  yes   " : "   -    "}  ${m.tag}  (${m.role})`)
  const extra = have.filter((h) => !cfg.catalog.models.some((m) => m.tag === h))
  if (extra.length) console.log(`\nalso on the stick: ${extra.join(", ")}`)
}
async function cmdInvite() {
  const cfg = config()
  const secrets = await unlockEnv()
  if (!secrets) die("no config/env.enc (run init or make-env first)")
  const prev = readJson(P.runFile, null)
  const base = prev?.url || `http://localhost:${cfg.port}`
  const inv = mintInvite(portableEnv(secrets, cfg, prev?.port || cfg.port, prev?.ollamaPort || cfg.ollamaPort), base, Number(flag("hours", 2)))
  if (!inv) process.exit(1)
  say(`one-time operator invite (expires ${inv.expiresAt}):\n  ${inv.link}`)
}
async function cmdToken() {
  const secrets = await unlockEnv()
  if (!secrets?.HUB_API_TOKEN) die("env.enc has no HUB_API_TOKEN")
  if (has("print")) return console.log(secrets.HUB_API_TOKEN)
  const r = IS_WIN
    ? spawnSync("clip", [], { input: secrets.HUB_API_TOKEN, windowsHide: true })
    : spawnSync("sh", ["-c", "command -v wl-copy >/dev/null && wl-copy || xclip -selection clipboard"], { input: secrets.HUB_API_TOKEN })
  if (r.status === 0) say("HUB_API_TOKEN copied to the clipboard (paste it into Settings, then copy something else over it)")
  else die("no clipboard tool; rerun with --print to show it on this screen")
}
async function cmdVerify() {
  const sums = path.join(ROOT, "SHA256SUMS")
  if (!fs.existsSync(sums)) die("SHA256SUMS missing")
  let bad = 0, n = 0
  for (const line of fs.readFileSync(sums, "utf8").split(/\r?\n/)) {
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line)
    if (!m) continue
    n++
    const f = path.join(ROOT, m[2])
    try {
      const h = crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex")
      if (h !== m[1]) {
        bad++
        console.log(`MISMATCH ${m[2]}`)
      }
    } catch {
      bad++
      console.log(`MISSING  ${m[2]}`)
    }
  }
  say(bad ? `${bad} of ${n} files failed verification` : `all ${n} files verified`)
  process.exit(bad ? 2 : 0)
}

const table = { start: cmdStart, stop: cmdStop, status: cmdStatus, init: cmdInit, "encrypt-env": cmdEncryptEnv, pull: cmdPull, models: cmdModels, invite: cmdInvite, token: cmdToken, verify: cmdVerify }
if (cmd === "help" || has("help") || !table[cmd]) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\*\*?/, "").replace(/^ \* ?/gm, ""))
  process.exit(table[cmd] || cmd === "help" ? 0 : 2)
}
await table[cmd]()
