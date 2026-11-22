#!/usr/bin/env node
/**
 * SignalFrame RelayDaemon — standalone loopback WebSocket relay (Next route handlers can't host WS).
 * Run:  npm run relay:daemon        (reads .env.local / .env from repo root)
 * Env:  HUB_API_TOKEN (required — fail closed)  SIGNALFRAME_RELAY_HOST=127.0.0.1
 *       SIGNALFRAME_RELAY_PORT=8790  SIGNALFRAME_RELAY_ALLOWED_ORIGINS=http://127.0.0.1:3000,http://localhost:3000
 * Hub side: set SIGNALFRAME_RELAY_URL=ws://127.0.0.1:8790/relay and NEXT_PUBLIC_SIGNALFRAME_RELAY=1.
 * Logs metadata only (ids, lengths, counts). HOLD_VYRNA_UNSYNC · lattice_sync: false.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { WebSocketServer } from "ws"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")
for (const f of [path.join(ROOT, ".env.local"), path.join(ROOT, ".env")]) {
  let txt
  try {
    txt = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  for (const line of txt.split("\n")) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*"?([^"\n]*)"?\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2]
  }
}

const R = await import("../../lib/signalframe/relay/core.mjs")
const token =
  process.env.HUB_API_TOKEN?.trim() || process.env.OPERATOR_API_TOKEN?.trim() || process.env.HEIMDALL_API_KEY?.trim() || ""
if (!token || token.includes("placeholder")) {
  console.error("relay-daemon: HUB_API_TOKEN is not set — refusing to start (fail closed).")
  process.exit(1)
}
const host = process.env.SIGNALFRAME_RELAY_HOST?.trim() || "127.0.0.1"
const port = Number(process.env.SIGNALFRAME_RELAY_PORT || 8790)
const allowedOrigins = (process.env.SIGNALFRAME_RELAY_ALLOWED_ORIGINS || "http://127.0.0.1:3000,http://localhost:3000")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
if (!["127.0.0.1", "::1", "localhost"].includes(host)) {
  console.warn(`relay-daemon: binding non-loopback host ${host} — tickets still required; put TLS in front.`)
}
const d = await R.createRelayDaemon({
  token,
  host,
  port,
  allowedOrigins,
  WebSocketServer,
  log: (m) => console.log(`⟐ relay-daemon · ${m} · lattice_sync: false`),
})
console.log(`⟐ relay-daemon · listening ws://${d.host}:${d.port}/relay · ${R.RELAY_PROTOCOL} · HOLD_VYRNA_UNSYNC`)
const stop = async () => {
  await d.close()
  process.exit(0)
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
