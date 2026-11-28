/**
 * /api/sigil2vec POST add/clear require the hub token (GET status/search stay open).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

const TOKEN = "sigil2vec-auth-test-token-0123456789"
const env = { ...process.env }
let route: typeof import("@/app/api/sigil2vec/route")
let dir = ""

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sigil2vec-auth-"))
  process.chdir(dir)
  route = await import("@/app/api/sigil2vec/route")
})
afterAll(() => {
  process.env = { ...env }
  process.chdir(env.PWD || process.cwd())
  fs.rmSync(dir, { recursive: true, force: true })
})
beforeEach(() => {
  for (const k of ["HUB_API_TOKEN", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY", "SECURE_MODE", "HUB_OPEN_LAB", "OPENAI_API_KEY"]) delete process.env[k]
  // Keep embed offline so the auth test does not hang on a busy Ollama.
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1"
})

const get = () => new NextRequest("http://hub.local/api/sigil2vec")
const post = (body: unknown, token?: string) =>
  new NextRequest("http://hub.local/api/sigil2vec", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })

describe("/api/sigil2vec auth", () => {
  it("GET status requires the hub token (route-auth sweep 2026-11-27)", async () => {
    expect((await route.GET(get())).status).toBe(403)
    process.env.HUB_API_TOKEN = TOKEN
    expect((await route.GET(get())).status).toBe(401)
    const r = await route.GET(new NextRequest("http://hub.local/api/sigil2vec", { headers: { authorization: `Bearer ${TOKEN}` } }))
    expect(r.status).toBe(200)
    expect((await r.json()).ok).toBe(true)
  })

  it("POST add/clear fail closed with no token configured, even in open lab", async () => {
    expect((await route.POST(post({ action: "clear" }))).status).toBe(403)
    process.env.HUB_OPEN_LAB = "1"
    expect((await route.POST(post({ action: "clear" }))).status).toBe(403)
    expect((await route.POST(post({ items: [{ text: "x" }] }))).status).toBe(403)
  })

  it("POST add/clear 401 on missing/wrong token; succeed with the correct token", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    expect((await route.POST(post({ action: "clear" }))).status).toBe(401)
    expect((await route.POST(post({ items: [{ text: "ward" }] }, "wrong"))).status).toBe(401)
    const add = await route.POST(post({ items: [{ text: "ward of returning" }] }, TOKEN))
    expect(add.status).toBe(200)
    expect((await add.json()).added).toBe(1)
    const clear = await route.POST(post({ action: "clear" }, TOKEN))
    expect(clear.status).toBe(200)
    expect((await clear.json()).cleared).toBe(true)
  }, 30_000)
})
