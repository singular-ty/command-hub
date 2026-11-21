/**
 * /api/sigil-channel — auth gate and the full identity → seal → open → decode flow through the route.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

const TOKEN = "sigil-route-test-token-0123456789abcdef"
const env = { ...process.env }
let route: typeof import("@/app/api/sigil-channel/route")
let dataDir = ""

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sigil-route-"))
  route = await import("@/app/api/sigil-channel/route")
})
afterAll(() => {
  process.env = { ...env }
  fs.rmSync(dataDir, { recursive: true, force: true })
})
beforeEach(() => {
  for (const k of ["HUB_API_TOKEN", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY", "SECURE_MODE", "HUB_OPEN_LAB", "SYMTRAIN_PYTHON"]) delete process.env[k]
  process.env.SIGIL_CHANNEL_DATA_DIR = dataDir
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1"
})

const get = (token?: string) => new NextRequest("http://hub.local/api/sigil-channel", { headers: token ? { authorization: `Bearer ${token}` } : {} })
const post = (body: unknown, token?: string) =>
  new NextRequest("http://hub.local/api/sigil-channel", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })

describe("sigil-channel auth", () => {
  it("fails closed with no token configured, even in open lab", async () => {
    expect((await route.GET(get())).status).toBe(403)
    process.env.HUB_OPEN_LAB = "1"
    expect((await route.GET(get())).status).toBe(403)
    expect((await route.POST(post({ op: "identity.create", id: "x" }))).status).toBe(403)
  })
  it("401 on missing/wrong token", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    expect((await route.GET(get())).status).toBe(401)
    expect((await route.GET(get("wrong"))).status).toBe(401)
    expect((await route.POST(post({ op: "encode", glyph: { text: "x" } }, "wrong"))).status).toBe(401)
  })
})

describe("sigil-channel flow", () => {
  it("creates identities, seals a glyph+tone+cymatic packet, opens and decodes it", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    for (const id of ["route-alice", "route-bob"]) {
      const r = await route.POST(post({ op: "identity.create", id }, TOKEN))
      expect(r.status).toBe(200)
      const j = await r.json()
      expect(j.identity.ed25519PublicKeyHex).toMatch(/^[0-9a-f]{64}$/)
      expect(JSON.stringify(j)).not.toMatch(/secret|keyPath/i)
    }
    expect((await route.POST(post({ op: "identity.create", id: "route-bob" }, TOKEN))).status).toBe(409)

    const status = await (await route.GET(get(TOKEN))).json()
    expect(status.identities.map((i: any) => i.id)).toEqual(expect.arrayContaining(["route-alice", "route-bob"]))
    expect(status.music21.available).toBe(false)
    expect(status.music21.reason).toMatch(/SYMTRAIN_PYTHON/)

    const sealed = await (await route.POST(post({ op: "seal", from: "route-alice", to: "route-bob", text: "hello bob", glyph: { text: "ward of returning" }, grid: 32 }, TOKEN))).json()
    expect(sealed.ok).toBe(true)
    expect(sealed.glyph.provider).toBe("local")
    expect(sealed.affect.felt).toBe(false)
    expect(sealed.music21.available).toBe(false)
    expect(sealed.rawB64).not.toContain(Buffer.from("hello bob").toString("base64"))

    const opened = await (await route.POST(post({ op: "open", as: "route-bob", raw: sealed.rawB64, grid: 32 }, TOKEN))).json()
    expect(opened.ok).toBe(true)
    expect(opened.verified).toBe(true)
    expect(opened.from).toBe("route-alice")
    expect(opened.text).toBe("hello bob")
    expect(opened.sigil.consistency).toEqual({ toneMatchesGlyph: true, cymaticMatchesTone: true })
    expect(opened.sigil.tone.notes).toEqual(sealed.tone.notes)
    expect(opened.sigil.pattern.energySha256).toBe(sealed.pattern.energySha256)
    expect(opened.sigil.affect.label).toMatch(/SIMULATED FEELING/)

    const replay = await route.POST(post({ op: "open", as: "route-bob", raw: sealed.rawB64 }, TOKEN))
    expect(replay.status).toBe(422)
    expect((await replay.json()).error).toBe("replay rejected")

    const wrong = await route.POST(post({ op: "open", as: "route-alice", raw: sealed.rawB64 }, TOKEN))
    expect((await wrong.json()).error).toBe("recipient mismatch")
  })

  it("rejects bad input honestly", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    expect((await route.POST(post({ op: "encode", glyph: {} }, TOKEN))).status).toBe(400)
    expect((await route.POST(post({ op: "encode", glyph: { sigilId: "sg_missing" } }, TOKEN))).status).toBe(404)
    expect((await route.POST(post({ op: "seal", from: "nobody", to: "route-bob", glyph: { text: "x" } }, TOKEN))).status).toBe(404)
    expect((await route.POST(post({ op: "nope" }, TOKEN))).status).toBe(400)
  })
})
