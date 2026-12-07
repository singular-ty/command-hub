#!/usr/bin/env node
// AURORA "Share nearby" server: serves ONE file on the local Wi-Fi/hotspot behind a random one-time link.
//   node aurora-share-server.mjs --file ZIP --host <phone Wi-Fi IP> [--port 0] [--minutes 10] [--sha HEX] [--extra DIR]
// The link stops working after one complete download or after --minutes, whichever comes first, then the server exits.
// It also serves the two receiver scripts (aurora-receive.ps1 / .sh) under the same secret path; those are plain text.
import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"

const a = process.argv.slice(2)
const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d }
const file = opt("file"); const host = opt("host"); const minutes = Number(opt("minutes", "10")); const sha = opt("sha", "")
const extra = opt("extra", "")
if (!file || !fs.existsSync(file)) { console.error("share: --file missing"); process.exit(2) }
if (!host || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) { console.error(`share: refusing to serve on ${host}: not a private Wi-Fi/hotspot address`); process.exit(2) }
const token = crypto.randomBytes(24).toString("base64url")
const name = path.basename(file)
const size = fs.statSync(file).size
let used = false, active = 0
const extras = {}
if (extra) for (const f of ["aurora-receive.ps1", "aurora-receive.sh"]) { const p = path.join(extra, f); if (fs.existsSync(p)) extras[f] = p }

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x")
  const parts = u.pathname.split("/").filter(Boolean)
  const from = req.socket.remoteAddress
  if (parts[0] !== token) { res.writeHead(404).end("not found\n"); return }
  const what = decodeURIComponent(parts[1] || "")
  if (extras[what]) { res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); fs.createReadStream(extras[what]).pipe(res); return }
  if (what === "sha256") { res.writeHead(200, { "content-type": "text/plain" }).end(`${sha}  ${name}\n`); return }
  if (what !== name && what !== "") { res.writeHead(404).end("not found\n"); return }
  if (what === "") { res.writeHead(302, { location: `/${token}/${encodeURIComponent(name)}` }).end(); return }
  if (used || active) { res.writeHead(410).end("this link was already used\n"); return }
  active++
  console.log(`[share] download started by ${from}`)
  res.writeHead(200, { "content-type": "application/zip", "content-length": size, "content-disposition": `attachment; filename="${name}"`, "x-sha256": sha })
  const s = fs.createReadStream(file)
  s.pipe(res)
  res.on("finish", () => { used = true; active--; console.log(`[share] download finished (${size} bytes) by ${from}; link is now dead`); done("used") })
  res.on("close", () => { if (!used) { active--; console.log(`[share] download by ${from} broke off; the link still works until it expires`) } })
})
function done(why) { console.log(`[share] stopping (${why})`); srv.close(); setTimeout(() => process.exit(0), 500).unref() }
srv.listen(Number(opt("port", "0")), host, () => {
  const { port } = srv.address()
  const url = `http://${host}:${port}/${token}/${encodeURIComponent(name)}`
  fs.writeFileSync(opt("urlfile", "/dev/null"), `${url}\n`)
  console.log(`URL ${url}`)
  console.log(`BASE http://${host}:${port}/${token}`)
  setTimeout(() => done(`expired after ${minutes} min`), minutes * 60000).unref()
})