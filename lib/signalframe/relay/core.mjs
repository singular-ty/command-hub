/**
 * SignalFrame RelayDaemon core — plain ESM shared by the Next app (ticket minting)
 * and the standalone daemon process (server/relay-daemon/index.mjs).
 *
 * What it is: a loopback-bound WebSocket fan-out relay for WhisperMesh envelopes between
 * authenticated SignalFrame clients. What it is NOT: a persistent store, a cross-host mesh,
 * or lattice sync. HOLD_VYRNA_UNSYNC · lattice_sync: false.
 *
 * Auth: every socket must present a short-lived, single-use HMAC ticket within AUTH_TIMEOUT_MS.
 * Tickets are minted by POST /api/signalframe/relay (behind lib/signalframe/api-guard) and keyed
 * from the hub token, so rotating HUB_API_TOKEN invalidates every ticket. No token → no daemon.
 * Privacy: never logs bodies, tickets, or tokens.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHmac, randomBytes, timingSafeEqual, createHash } from "node:crypto"
import http from "node:http"

export const RELAY_PROTOCOL = "signalframe-relay/v1"
export const TICKET_TTL_S = 60
export const AUTH_TIMEOUT_MS = 5000
export const MAX_FRAME_BYTES = 16 * 1024
export const MAX_CLIENTS = 64
export const RELAY_CHANNELS = ["team", "whisper"]
export const HOLD = "HOLD_VYRNA_UNSYNC"

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}
function fromB64url(s) {
  return Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
}
function digest(s) {
  return createHash("sha256").update(String(s)).digest()
}
function ticketKey(token) {
  return createHmac("sha256", token).update("signalframe-relay-ticket-v1").digest()
}

/** Mint a single-use ticket: r1.<exp>.<principal b64url>.<nonce>.<sig>. Returns null with no token. */
export function mintRelayTicket(token, principalId, nowMs = Date.now()) {
  if (!token) return null
  const exp = Math.floor(nowMs / 1000) + TICKET_TTL_S
  const pid = b64url(String(principalId || "operator").slice(0, 64))
  const nonce = b64url(randomBytes(12))
  const payload = `r1.${exp}.${pid}.${nonce}`
  const sig = b64url(createHmac("sha256", ticketKey(token)).update(payload).digest())
  return { ticket: `${payload}.${sig}`, expiresAt: new Date(exp * 1000).toISOString() }
}

/** Verify signature + expiry. Does NOT enforce single use (the daemon does, via its nonce set). */
export function verifyRelayTicket(token, ticket, nowMs = Date.now()) {
  if (!token || typeof ticket !== "string" || ticket.length > 512) return { ok: false, reason: "malformed" }
  const parts = ticket.split(".")
  if (parts.length !== 5 || parts[0] !== "r1") return { ok: false, reason: "malformed" }
  const [v, expS, pid, nonce, sig] = parts
  const expected = b64url(createHmac("sha256", ticketKey(token)).update(`${v}.${expS}.${pid}.${nonce}`).digest())
  if (!timingSafeEqual(digest(expected), digest(sig))) return { ok: false, reason: "bad_signature" }
  const exp = Number(expS)
  if (!Number.isFinite(exp) || exp * 1000 <= nowMs) return { ok: false, reason: "expired" }
  return { ok: true, principal: fromB64url(pid).slice(0, 64), nonce, exp }
}

function sanitizeName(v, fallback) {
  if (typeof v !== "string") return fallback
  const s = v.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 64)
  return s || fallback
}

/** Validate a client publish envelope. Returns { ok, envelope } or { ok:false, code }. */
export function validateEnvelope(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, code: "invalid_schema" }
  const { id, channel, body, createdAt, tabId, from } = raw
  if (typeof id !== "string" || !id || id.length > 128) return { ok: false, code: "invalid_schema" }
  if (!RELAY_CHANNELS.includes(channel)) return { ok: false, code: "unsupported_channel" }
  if (typeof body !== "string") return { ok: false, code: "invalid_schema" }
  return {
    ok: true,
    envelope: {
      id,
      channel,
      body,
      createdAt: typeof createdAt === "string" ? createdAt.slice(0, 40) : new Date().toISOString(),
      tabId: typeof tabId === "string" ? tabId.slice(0, 32) : "unknown",
      from: sanitizeName(from, "peer"),
      type: channel,
      lattice_sync: false,
      hold: HOLD,
    },
  }
}

function originAllowed(origin, allowed) {
  if (!origin) return true // non-browser clients (node ws) send no Origin; ticket still required
  return allowed.includes(origin)
}

/**
 * Create (and listen) a relay daemon. Resolves with { port, close(), stats() }.
 * opts: { token, host='127.0.0.1', port=8790, allowedOrigins=[], WebSocketServer, log? }
 */
export async function createRelayDaemon(opts) {
  const token = opts?.token
  if (!token) throw new Error("relay daemon refuses to start without HUB_API_TOKEN (fail closed)")
  const WSS = opts.WebSocketServer
  if (!WSS) throw new Error("WebSocketServer implementation required")
  const host = opts.host || "127.0.0.1"
  const allowed = Array.isArray(opts.allowedOrigins) ? opts.allowedOrigins : []
  const log = typeof opts.log === "function" ? opts.log : () => {}
  const usedNonces = new Map() // nonce -> exp (s)
  const clients = new Set()
  let relayed = 0
  let rejected = 0

  const server = http.createServer((req, res) => {
    if (req.method === "GET" && (req.url === "/health" || req.url?.startsWith("/health?"))) {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
      res.end(
        JSON.stringify({
          ok: true,
          protocol: RELAY_PROTOCOL,
          clients: [...clients].filter((c) => c.authed).length,
          relayed,
          rejected,
          lattice_sync: false,
          hold: HOLD,
          scope: "loopback relay · not a mesh",
        }),
      )
      return
    }
    res.writeHead(404, { "content-type": "application/json" })
    res.end(JSON.stringify({ ok: false, error: "not_found" }))
  })

  const wss = new WSS({ noServer: true, maxPayload: MAX_FRAME_BYTES + 1024 })

  server.on("upgrade", (req, socket, head) => {
    const url = req.url || ""
    if (!(url === "/relay" || url.startsWith("/relay?"))) {
      socket.destroy()
      return
    }
    if (!originAllowed(req.headers.origin, allowed)) {
      rejected += 1
      log("reject upgrade · origin not allowed")
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
      socket.destroy()
      return
    }
    if (clients.size >= MAX_CLIENTS) {
      rejected += 1
      socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n")
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req))
  })

  const send = (ws, obj) => {
    try {
      ws.send(JSON.stringify(obj))
    } catch {
      /* ignore */
    }
  }

  wss.on("connection", (ws) => {
    const client = { ws, authed: false, principal: null, tokens: 30, at: Date.now() }
    clients.add(client)
    const authTimer = setTimeout(() => {
      if (!client.authed) {
        rejected += 1
        ws.close(4401, "auth_timeout")
      }
    }, AUTH_TIMEOUT_MS)

    ws.on("message", (data, isBinary) => {
      if (isBinary) return ws.close(4400, "binary_not_supported")
      const text = data.toString("utf8")
      if (Buffer.byteLength(text, "utf8") > MAX_FRAME_BYTES) {
        rejected += 1
        return send(ws, { type: "error", code: "payload_too_large" })
      }
      let msg
      try {
        msg = JSON.parse(text)
      } catch {
        return send(ws, { type: "error", code: "invalid_json" })
      }
      if (!client.authed) {
        if (msg?.type !== "auth") {
          rejected += 1
          return ws.close(4401, "auth_required")
        }
        const v = verifyRelayTicket(token, msg.ticket)
        const nowS = Math.floor(Date.now() / 1000)
        for (const [n, e] of usedNonces) if (e <= nowS) usedNonces.delete(n)
        if (!v.ok || usedNonces.has(v.nonce)) {
          rejected += 1
          log(`reject auth · ${v.ok ? "replay" : v.reason}`)
          return ws.close(4401, v.ok ? "ticket_replayed" : v.reason)
        }
        usedNonces.set(v.nonce, v.exp)
        client.authed = true
        client.principal = v.principal
        clearTimeout(authTimer)
        log(`auth ok · principal=${v.principal}`)
        return send(ws, { type: "hello", protocol: RELAY_PROTOCOL, principal: v.principal, lattice_sync: false, hold: HOLD })
      }
      if (msg?.type !== "publish") return send(ws, { type: "error", code: "unsupported_type" })
      // token bucket: 30 burst, 1/s
      const now = Date.now()
      client.tokens = Math.min(30, client.tokens + (now - client.at) / 1000)
      client.at = now
      if (client.tokens < 1) {
        rejected += 1
        return send(ws, { type: "error", code: "rate_limited" })
      }
      client.tokens -= 1
      const v = validateEnvelope(msg.envelope)
      if (!v.ok) {
        rejected += 1
        return send(ws, { type: "error", code: v.code })
      }
      const out = { type: "event", envelope: { ...v.envelope, relayPrincipal: client.principal } }
      let n = 0
      for (const c of clients) {
        if (c === client || !c.authed) continue
        send(c.ws, out)
        n += 1
      }
      relayed += 1
      log(`relay · id=${v.envelope.id.slice(0, 8)} · ch=${v.envelope.channel} · len=${v.envelope.body.length} · peers=${n}`)
      send(ws, { type: "ack", id: v.envelope.id, peers: n })
    })

    ws.on("close", () => {
      clearTimeout(authTimer)
      clients.delete(client)
    })
    ws.on("error", () => {
      /* ignore */
    })
  })

  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(opts.port ?? 8790, host, () => resolve(undefined))
  })
  const addr = server.address()
  return {
    host,
    port: typeof addr === "object" && addr ? addr.port : opts.port,
    stats: () => ({ clients: [...clients].filter((c) => c.authed).length, relayed, rejected }),
    close: () =>
      new Promise((resolve) => {
        for (const c of clients) {
          try {
            c.ws.terminate()
          } catch {
            /* ignore */
          }
        }
        wss.close()
        server.close(() => resolve(undefined))
      }),
  }
}
