/**
 * Security commit B — `/api/signalframe/*` is gated by ONE shared layer (lib/signalframe/api-guard).
 * Route handlers are exercised directly with real `Request` objects; stores go to a temp dir.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "sf-guard-"))
process.env.S3V3N_TEAM_BUS_DIR = path.join(TMP, "bus")
process.env.S3V3N_PRESENCE_DIR = path.join(TMP, "presence")

const TOKEN = "test-operator-token-0123456789abcdef"
const ENV_KEYS = ["HUB_API_TOKEN", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY", "SECURE_MODE", "SIGNALFRAME_LOCAL_DEV_BUS"]
const saved: Record<string, string | undefined> = {}

type Routes = {
  messages: typeof import("@/app/api/signalframe/messages/route")
  stream: typeof import("@/app/api/signalframe/bus/stream/route")
  presence: typeof import("@/app/api/signalframe/presence/route")
  session: typeof import("@/app/api/signalframe/session/route")
  guard: typeof import("@/lib/signalframe/api-guard")
}
let R: Routes

beforeAll(async () => {
  for (const k of ENV_KEYS) saved[k] = process.env[k]
  R = {
    messages: await import("@/app/api/signalframe/messages/route"),
    stream: await import("@/app/api/signalframe/bus/stream/route"),
    presence: await import("@/app/api/signalframe/presence/route"),
    session: await import("@/app/api/signalframe/session/route"),
    guard: await import("@/lib/signalframe/api-guard"),
  }
})
afterAll(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
  fs.rmSync(TMP, { recursive: true, force: true })
})
beforeEach(() => {
  for (const k of ENV_KEYS) delete process.env[k]
  R.guard.__resetSignalFrameGuardState()
})

function authMode() {
  process.env.HUB_API_TOKEN = TOKEN
}
function localDevMode() {
  process.env.SIGNALFRAME_LOCAL_DEV_BUS = "1"
}

const BASE = "http://localhost:3000"
function req(
  pathq: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; base?: string; rawBody?: BodyInit } = {},
): Request {
  const headers: Record<string, string> = { ...(init.headers || {}) }
  let body: BodyInit | undefined = init.rawBody
  if (init.body !== undefined) {
    body = JSON.stringify(init.body)
    if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) headers["content-type"] = "application/json"
  }
  return new Request((init.base || BASE) + pathq, {
    method: init.method || (body ? "POST" : "GET"),
    headers,
    body,
    // @ts-expect-error — undici needs duplex for stream bodies
    duplex: "half",
  })
}
const bearer = { authorization: `Bearer ${TOKEN}` }
const sameOrigin = { origin: BASE, "sec-fetch-site": "same-origin" }
async function json(res: Response) {
  const text = await res.text()
  expect(text).not.toContain(TOKEN) // never return secret material
  return JSON.parse(text)
}

describe("bus modes", () => {
  it("defaults to BUS LOCKED: localhost is never silently trusted", async () => {
    const g = await R.messages.GET(req("/api/signalframe/messages"))
    expect(g.status).toBe(503)
    const p = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "hi" }, headers: sameOrigin }))
    expect(p.status).toBe(503)
    const d = await json(p)
    expect(d.error).toBe("bus_locked")
    expect(d.bus.label).toBe("BUS LOCKED")
  })

  it("explicit local-dev mode is visibly labelled LOCAL DEVELOPMENT BUS", async () => {
    localDevMode()
    const s = await json(await R.session.GET(req("/api/signalframe/session")))
    expect(s.bus).toMatchObject({ mode: "local-dev", label: "LOCAL DEVELOPMENT BUS", authRequired: false })
    const g = await json(await R.messages.GET(req("/api/signalframe/messages")))
    expect(g.bus.label).toBe("LOCAL DEVELOPMENT BUS")
    expect(g.principal).toEqual({ id: "local-dev", kind: "local-dev" })
    expect(g.store).not.toContain(path.sep) // no server filesystem path disclosed
  })

  it("SECURE_MODE overrides the local-dev opt-in (locked)", async () => {
    localDevMode()
    process.env.SECURE_MODE = "1"
    expect((await R.messages.GET(req("/api/signalframe/messages"))).status).toBe(503)
  })

  it("local-dev only answers on a loopback Host (DNS-rebinding defence)", async () => {
    localDevMode()
    const r = await R.messages.GET(req("/api/signalframe/messages", { base: "http://evil.example.com" }))
    expect(r.status).toBe(403)
    expect((await json(r)).error).toBe("forbidden_host")
  })

  it("a configured token switches to AUTHENTICATED OPERATOR BUS even if local-dev is set", async () => {
    authMode()
    localDevMode()
    const s = await json(await R.session.GET(req("/api/signalframe/session")))
    expect(s.bus).toMatchObject({ mode: "authenticated", label: "AUTHENTICATED OPERATOR BUS", authRequired: true })
    expect((await R.messages.GET(req("/api/signalframe/messages"))).status).toBe(401)
  })
})

describe("authentication", () => {
  it("anonymous POST is rejected when auth is required", async () => {
    authMode()
    const r = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "x" }, headers: sameOrigin }))
    expect(r.status).toBe(401)
    expect(r.headers.get("www-authenticate")).toMatch(/Bearer/)
    expect((await json(r)).error).toBe("auth_required")
  })

  it("wrong token is rejected", async () => {
    authMode()
    const r = await R.messages.POST(
      req("/api/signalframe/messages", { body: { channel: "team", body: "x" }, headers: { authorization: "Bearer nope" } }),
    )
    expect(r.status).toBe(401)
    expect((await json(r)).error).toBe("unauthorized")
  })

  it("GET history and the SSE stream respect the same access boundary", async () => {
    authMode()
    expect((await R.messages.GET(req("/api/signalframe/messages?channel=team"))).status).toBe(401)
    expect((await R.stream.GET(req("/api/signalframe/bus/stream?channel=team"))).status).toBe(401)
    expect((await R.presence.GET(req("/api/signalframe/presence"))).status).toBe(401)
    expect((await R.presence.POST(req("/api/signalframe/presence", { body: { action: "heartbeat", name: "x" }, headers: sameOrigin }))).status).toBe(401)
    // cross-site read attempts are refused even with a valid token
    const cross = await R.messages.GET(req("/api/signalframe/messages", { headers: { ...bearer, "sec-fetch-site": "cross-site" } }))
    expect(cross.status).toBe(403)
    const ok = await R.messages.GET(req("/api/signalframe/messages", { headers: bearer }))
    expect(ok.status).toBe(200)
    expect((await json(ok)).principal).toEqual({ id: "operator", kind: "token" })
  })

  it("valid operator message succeeds (bearer)", async () => {
    authMode()
    const r = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "hello team" }, headers: bearer }))
    expect(r.status).toBe(200)
    const d = await json(r)
    expect(d).toMatchObject({ ok: true, channel: "team", from: "operator" })
    const list = await json(await R.messages.GET(req("/api/signalframe/messages?channel=team&limit=5", { headers: bearer })))
    expect(list.messages.some((m: { id: string }) => m.id === d.id)).toBe(true)
  })

  it("valid local-dev message succeeds and is attributed to local-dev", async () => {
    localDevMode()
    const r = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "whisper", body: "dev note" }, headers: sameOrigin }))
    expect(r.status).toBe(200)
    const d = await json(r)
    expect(d.from).toBe("local-dev")
    expect(d.bus.label).toBe("LOCAL DEVELOPMENT BUS")
  })
})

describe("operator session (browser path)", () => {
  it("exchanges the token for an HttpOnly SameSite=Strict cookie that authorizes reads and same-origin writes", async () => {
    authMode()
    const login = await R.session.POST(req("/api/signalframe/session", { body: { token: TOKEN }, headers: sameOrigin }))
    expect(login.status).toBe(200)
    const cookie = login.headers.get("set-cookie") || ""
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Strict/)
    expect(cookie).toMatch(/Path=\/api\/signalframe/)
    expect(cookie).not.toContain(TOKEN)
    expect(cookie).not.toMatch(/Secure/) // plain http request
    await json(login)
    const tls = await R.session.POST(req("/api/signalframe/session", { body: { token: TOKEN }, headers: { ...sameOrigin, "x-forwarded-proto": "https" } }))
    expect(tls.headers.get("set-cookie")).toMatch(/; Secure/)
    const pair = cookie.split(";")[0]

    const g = await R.messages.GET(req("/api/signalframe/messages", { headers: { cookie: pair } }))
    expect(g.status).toBe(200)
    const p = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "via session" }, headers: { cookie: pair, ...sameOrigin } }))
    expect(p.status).toBe(200)
    // session writes without an Origin proof are refused (CSRF)
    const noOrigin = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "x" }, headers: { cookie: pair } }))
    expect(noOrigin.status).toBe(403)
    // tampered cookie
    const bad = pair.slice(0, -2) + (pair.endsWith("A") ? "BB" : "AA")
    expect((await R.messages.GET(req("/api/signalframe/messages", { headers: { cookie: bad } }))).status).toBe(401)
  })

  it("rejects a wrong token, cross-origin login, and logins when no token is configured", async () => {
    authMode()
    expect((await R.session.POST(req("/api/signalframe/session", { body: { token: "nope" }, headers: sameOrigin }))).status).toBe(401)
    expect((await R.session.POST(req("/api/signalframe/session", { body: { token: TOKEN }, headers: { origin: "https://evil.example" } }))).status).toBe(403)
    delete process.env.HUB_API_TOKEN
    localDevMode()
    expect((await R.session.POST(req("/api/signalframe/session", { body: { token: TOKEN }, headers: sameOrigin }))).status).toBe(409)
  })

  it("rotating the hub token invalidates existing sessions", async () => {
    authMode()
    const v = R.guard.mintSessionValue()!
    expect(R.guard.verifySessionValue(v)).toBe(true)
    process.env.HUB_API_TOKEN = TOKEN + "-rotated"
    expect(R.guard.verifySessionValue(v)).toBe(false)
  })
})

describe("CSRF / same-origin", () => {
  it("cross-origin POST is refused even on the local-dev bus", async () => {
    localDevMode()
    const r = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "x" }, headers: { origin: "https://evil.example" } }))
    expect(r.status).toBe(403)
    expect((await json(r)).error).toBe("forbidden_origin")
    const n = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "x" }, headers: { origin: "null" } }))
    expect(n.status).toBe(403)
  })

  it("non-JSON content types (simple CORS requests) are refused", async () => {
    localDevMode()
    const r = await R.messages.POST(
      req("/api/signalframe/messages", { rawBody: JSON.stringify({ channel: "team", body: "x" }), headers: { "content-type": "text/plain", ...sameOrigin } }),
    )
    expect(r.status).toBe(415)
  })
})

describe("schema validation", () => {
  it("malformed schema is rejected", async () => {
    authMode()
    const cases: Array<[unknown, string]> = [
      [{ channel: "team", body: "x", admin: true }, "invalid_schema"],
      [{ channel: "team", body: 42 }, "invalid_schema"],
      [{ channel: "team", body: "   " }, "invalid_schema"],
      [{ body: "x" }, "invalid_schema"],
      [[1, 2, 3], "invalid_schema"],
      [{ channel: "team", body: "x", displayName: { a: 1 } }, "invalid_schema"],
      [{ channel: "team", body: "x".repeat(8001) }, "invalid_schema"],
    ]
    for (const [body, code] of cases) {
      const r = await R.messages.POST(req("/api/signalframe/messages", { body, headers: bearer }))
      expect(r.status, JSON.stringify(body).slice(0, 60)).toBe(400)
      expect((await json(r)).error).toBe(code)
    }
    const notJson = await R.messages.POST(req("/api/signalframe/messages", { rawBody: "{nope", headers: { ...bearer, "content-type": "application/json" } }))
    expect(notJson.status).toBe(400)
    expect((await json(notJson)).error).toBe("invalid_json")
    const badLimit = await R.messages.GET(req("/api/signalframe/messages?limit=abc", { headers: bearer }))
    expect(badLimit.status).toBe(400)
    const badSince = await R.stream.GET(req("/api/signalframe/bus/stream?since=not-a-date", { headers: bearer }))
    expect(badSince.status).toBe(400)
  })

  it("presence POST is strictly validated", async () => {
    authMode()
    const bad = await R.presence.POST(req("/api/signalframe/presence", { body: { action: "heartbeat", name: "a", color: "red;x" }, headers: bearer }))
    expect(bad.status).toBe(400)
    const extra = await R.presence.POST(req("/api/signalframe/presence", { body: { action: "heartbeat", name: "a", isAdmin: true }, headers: bearer }))
    expect(extra.status).toBe(400)
    const unk = await R.presence.POST(req("/api/signalframe/presence", { body: { action: "shell" }, headers: bearer }))
    expect(unk.status).toBe(400)
    const ok = await R.presence.POST(req("/api/signalframe/presence", { body: { action: "heartbeat", name: "Ana", workspace: null }, headers: bearer }))
    expect(ok.status).toBe(200)
  })
})

describe("payload limits", () => {
  it("oversized body is rejected by Content-Length before parsing", async () => {
    authMode()
    const big = JSON.stringify({ channel: "team", body: "x".repeat(20_000) })
    const r = await R.messages.POST(
      req("/api/signalframe/messages", { rawBody: big, headers: { ...bearer, "content-type": "application/json", "content-length": String(big.length) } }),
    )
    expect(r.status).toBe(413)
    expect((await json(r)).error).toBe("payload_too_large")
  })

  it("oversized chunked body (no Content-Length) is cut off while streaming", async () => {
    authMode()
    const chunk = new TextEncoder().encode("x".repeat(4096))
    let sent = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ < 10) c.enqueue(chunk)
        else c.close()
      },
    })
    const r = await R.messages.POST(req("/api/signalframe/messages", { rawBody: stream, headers: { ...bearer, "content-type": "application/json" } }))
    expect(r.status).toBe(413)
  })
})

describe("channel authorization", () => {
  it("unsupported channel is rejected on write, read, and stream", async () => {
    authMode()
    const w = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "admin", body: "x" }, headers: bearer }))
    expect(w.status).toBe(400)
    expect((await json(w)).error).toBe("unsupported_channel")
    expect((await R.messages.GET(req("/api/signalframe/messages?channel=../../etc", { headers: bearer }))).status).toBe(400)
    expect((await R.stream.GET(req("/api/signalframe/bus/stream?channel=evil", { headers: bearer }))).status).toBe(400)
  })

  it("the system channel is server-only (clients cannot write to it)", async () => {
    authMode()
    const r = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "system", body: "fake system notice" }, headers: bearer }))
    expect(r.status).toBe(403)
    expect((await json(r)).error).toBe("forbidden_channel")
  })
})

describe("identity", () => {
  it("client-supplied `from` / displayName never override the authenticated principal", async () => {
    authMode()
    for (const spoof of [{ from: "system" }, { from: "admin", displayName: "root" }, { displayName: "hive-intel:hub-1" }]) {
      const r = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "spoof attempt", ...spoof }, headers: bearer }))
      expect(r.status).toBe(200)
      const d = await json(r)
      expect(d.from).toBe("operator")
      const list = await json(await R.messages.GET(req("/api/signalframe/messages?channel=team&limit=1", { headers: bearer })))
      expect(list.messages[0].id).toBe(d.id)
      expect(list.messages[0].from).toBe("operator")
      expect(list.messages[0].displayName).toBe(spoof.displayName ?? spoof.from)
    }
  })

  it("local-dev principal cannot claim to be the operator", async () => {
    localDevMode()
    const d = await json(await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: "x", from: "operator" }, headers: sameOrigin })))
    expect(d.from).toBe("local-dev")
    expect(d.displayName).toBe("operator")
  })

  it("display names are sanitized (control / bidi chars stripped, capped)", () => {
    expect(R.guard.sanitizeDisplayName("ad\u202emin\u0000\n", "x")).toBe("admin")
    expect(R.guard.sanitizeDisplayName("a".repeat(200), "x")).toHaveLength(64)
    expect(R.guard.sanitizeDisplayName(42, "fallback")).toBe("fallback")
  })

  it("presence notes record the server principal, not the claimed author", async () => {
    authMode()
    const r = await R.presence.POST(
      req("/api/signalframe/presence", { body: { action: "note", engagementId: "eng-x", from: "someone-else", body: "n" }, headers: bearer }),
    )
    const d = await json(r)
    expect(d.note.principal).toBe("operator")
    expect(d.note.from).toBe("someone-else")
  })
})

describe("rate limits", () => {
  it("message injection is rate limited per principal with Retry-After", async () => {
    authMode()
    let limited: Response | null = null
    for (let i = 0; i < 40 && !limited; i++) {
      const r = await R.messages.POST(req("/api/signalframe/messages", { body: { channel: "team", body: `m${i}` }, headers: bearer }))
      if (r.status === 429) limited = r
      else expect(r.status).toBe(200)
    }
    expect(limited).not.toBeNull()
    expect(Number(limited!.headers.get("retry-after"))).toBeGreaterThan(0)
    expect((await json(limited!)).error).toBe("rate_limited")
  })

  it("concurrent SSE streams are capped and released on abort", async () => {
    authMode()
    const ctrls: AbortController[] = []
    for (let i = 0; i < R.guard.MAX_STREAMS_PER_PRINCIPAL; i++) {
      const c = new AbortController()
      ctrls.push(c)
      const r = await R.stream.GET(new Request(BASE + "/api/signalframe/bus/stream?channel=team", { headers: bearer, signal: c.signal }))
      expect(r.status).toBe(200)
      const reader = r.body!.getReader()
      const first = new TextDecoder().decode((await reader.read()).value)
      expect(first).toContain("AUTHENTICATED OPERATOR BUS")
      reader.releaseLock()
    }
    const over = await R.stream.GET(req("/api/signalframe/bus/stream?channel=team", { headers: bearer }))
    expect(over.status).toBe(429)
    expect((await json(over)).error).toBe("too_many_streams")
    ctrls[0].abort()
    const c = new AbortController()
    const again = await R.stream.GET(new Request(BASE + "/api/signalframe/bus/stream?channel=team", { headers: bearer, signal: c.signal }))
    expect(again.status).toBe(200)
    c.abort()
    for (const x of ctrls) x.abort()
  })
})

describe("static guarantees", () => {
  const ROOT = path.resolve(__dirname, "..", "..")
  const routeFiles = (function walk(d: string): string[] {
    return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
  })(path.join(ROOT, "app", "api", "signalframe"))

  it("every /api/signalframe route goes through the shared guard", () => {
    expect(routeFiles.length).toBeGreaterThanOrEqual(4)
    for (const f of routeFiles) {
      const src = fs.readFileSync(f, "utf8")
      expect(src, f).toMatch(/@\/lib\/signalframe\/api-guard/)
      const handlers = [...src.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1])
      expect(handlers.length, f).toBeGreaterThan(0)
      if (!f.includes(`${path.sep}session${path.sep}`)) {
        expect((src.match(/guardSignalFrame\(/g) || []).length, f).toBe(handlers.length)
      }
    }
  })

  it("routes and guard never log (bodies, tokens, cookies)", () => {
    for (const f of [...routeFiles, path.join(ROOT, "lib", "signalframe", "api-guard.ts")]) {
      const code = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
      expect(code, f).not.toMatch(/console\.(log|info|warn|error|debug)/)
    }
  })
})
