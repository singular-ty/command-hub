/**
 * Venice Ghostlight + Twin packs bound to real sources.
 * The vault side uses a loopback HTTP server speaking the Ghostlight Vault API; the Twin side
 * indexes a small on-disk FIXTURE vault. The last test probes this box's real vault (skips if down).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { startLocalChatServer } from "./helpers/local-chat-server"
import { useTestHubToken } from "./helpers/hub-auth"

let dir: string
let vault: Awaited<ReturnType<typeof startLocalChatServer>>
let bindings: typeof import("@/lib/venice/bindings")
let twin: typeof import("@/lib/ai/operator-twin")
let route: typeof import("@/app/api/venice/characters/route")

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "venice-bind-"))
  fs.mkdirSync(path.join(dir, "vaults", "grok-vault"), { recursive: true })
  fs.writeFileSync(path.join(dir, "vaults", "grok-vault", "FIXTURE_lambda.md"), "# FIXTURE lambda tier\nInterferometer drift calibration sweep notes.\n")
  vault = await startLocalChatServer((r) => {
    if (r.url === "/healthz") return { json: "live" }
    if (r.url === "/readyz") return { json: "ready" }
    if (r.headers.authorization !== "Bearer t0k") return { status: 401, json: { ok: false, error: "unauthorized" } }
    if (r.url.startsWith("/api/status")) return { json: { ready: true, db_exists: true, conversations: 12, messages_fts: 340 } }
    if (r.url.startsWith("/api/stats")) return { json: { conversations: 12, messages_fts: 340 } }
    if (r.url.startsWith("/api/search")) return { json: { count: 1, backend: "fts5", hits: [{ conversation_id: "conv-9", role: "assistant", snip: "lambda tier sweep", create_time: "2026-10-02", title: "Phase 9", profile: "grok" }] } }
    return { status: 404, json: {} }
  })
  vi.stubEnv("GHOSTLIGHT_VAULT_URL", vault.base)
  vi.stubEnv("GHOSTLIGHT_VAULT_TOKEN", "t0k")
  vi.stubEnv("TWIN_INDEX_DIR", path.join(dir, "twin-index"))
  vi.stubEnv("HUB_VAULT_BASE", path.join(dir, "vaults"))
  // GB-76 defaults the twin hub-code root to process.cwd(); keep this fixture isolated.
  vi.stubEnv("TWIN_HUB_CODE_ROOT", "off")
  vi.resetModules()
  bindings = await import("@/lib/venice/bindings")
  twin = await import("@/lib/ai/operator-twin")
  route = await import("@/app/api/venice/characters/route")
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await vault.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

const get = (qs: string) => route.GET(new NextRequest(`http://hub.local/api/venice/characters?${qs}`, { headers: useTestHubToken() }))

describe("Venice pack bindings", () => {
  it("ghostlight and twin manifests are bound, not stubs", async () => {
    const body = await (await get("")).json()
    const by = Object.fromEntries(body.packs.map((p: { id: string }) => [p.id, p]))
    expect(by.ghostlight.binding).toBe("ghostlight-vault")
    expect(by.ghostlight.stub).toBe(false)
    expect(by.twin.binding).toBe("operator-twin")
    expect(by.twin.stub).toBe(false)
    expect(by["axios-vedic"].binding).toBeNull()
  })

  it("ghostlight is live with real counts, and queries return vault hits", async () => {
    const st = await bindings.bindingStatus("ghostlight-vault")
    expect(st.state).toBe("live")
    expect(st.counts).toEqual({ conversations: 12, messages: 340 })
    const res = await get("id=ghostlight&query=lambda")
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.hits[0]).toMatchObject({ title: "Phase 9", excerpt: "lambda tier sweep", when: "2026-10-02" })
    expect(JSON.stringify(j)).not.toContain("t0k")
  })

  it("ghostlight reports unavailable + needs when the token is rejected", async () => {
    vi.stubEnv("GHOSTLIGHT_VAULT_TOKEN", "bad")
    const st = await bindings.bindingStatus("ghostlight-vault")
    const res = await get("id=ghostlight&query=lambda")
    vi.stubEnv("GHOSTLIGHT_VAULT_TOKEN", "t0k")
    expect(st.state).toBe("unavailable")
    expect(st.needs).toContain("GHOSTLIGHT_VAULT_TOKEN")
    expect(res.status).toBe(503)
    expect((await res.json()).hits).toEqual([])
  })

  it("twin is unavailable until the index is built, then retrieves from it", async () => {
    const before = await bindings.bindingStatus("operator-twin")
    expect(before.state).toBe("unavailable")
    expect(before.needs).toContain("Twin index")
    twin.buildTwinIndex({ force: true })
    const after = await bindings.bindingStatus("operator-twin")
    expect(after.state).toBe("live")
    expect(after.counts.chunks).toBeGreaterThan(0)
    const j = await (await get("id=twin&query=interferometer drift")).json()
    expect(j.ok).toBe(true)
    expect(j.hits[0].source).toContain("FIXTURE_lambda.md")
  })

  it("list with live=1 carries binding status; digest-only packs cannot be queried", async () => {
    const j = await (await get("live=1")).json()
    expect(Object.keys(j.bindings).sort()).toEqual(["ghostlight", "twin"])
    expect((await get("id=axios-vedic&query=x")).status).toBe(400)
  })
})

describe("this box's real Ghostlight Vault (skips when not listening)", () => {
  it("live: reachable vault without a hub token is reported unavailable with the token as the need", async (ctx) => {
    const up = await fetch("http://127.0.0.1:8765/healthz", { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false)
    if (!up) ctx.skip()
    vi.stubEnv("GHOSTLIGHT_VAULT_URL", "http://127.0.0.1:8765")
    vi.stubEnv("GHOSTLIGHT_VAULT_TOKEN", "")
    vi.stubEnv("GHOSTLIGHT_MCP_TOKEN", "")
    const st = await bindings.bindingStatus("ghostlight-vault")
    vi.stubEnv("GHOSTLIGHT_VAULT_URL", vault.base)
    vi.stubEnv("GHOSTLIGHT_VAULT_TOKEN", "t0k")
    console.log("live vault binding:", st.state, st.detail)
    expect(st.state).toBe("unavailable")
    expect(st.needs).toContain("GHOSTLIGHT_VAULT_TOKEN")
  })
})
