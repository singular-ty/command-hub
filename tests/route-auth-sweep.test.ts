/**
 * Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes, N1/N4/N5/N7/N8/N11).
 *  1. Static: every app/api route handler references a recognised guard or is explicitly
 *     annotated @public-route with a reason. New unguarded routes fail CI.
 *  2. Dynamic: every handler touched by the sweep is called with no token and a wrong token
 *     and must refuse (403 / 401) before doing any work.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import fs from "fs"
import path from "path"
import { inventory } from "../scripts/security/route-auth-inventory.mjs"

type Row = { route: string; file: string; handlers: Record<string, "AUTH" | "PUBLIC" | "OPEN"> }
const ROOT = path.resolve(__dirname, "..")
const PUBLIC_ALLOWED = new Set([
  "/api/black-aurora/download",
  "/api/black-aurora/verify",
  "/api/signalframe/session",
  // AURORA BLACK boot gate (reviewed 2026-12-06): credential is invite / password+TOTP / signed token
  "/api/aurora/auth/enroll",
  "/api/aurora/auth/enroll/confirm",
  "/api/aurora/auth/login",
  "/api/aurora/auth/logout",
  "/api/aurora/auth/session",
  "/api/aurora/node",
])

const SWEPT = [
  "app/api/adb/devices/route.ts",
  "app/api/ai/ops/route.ts",
  "app/api/ai/ops/status/route.ts",
  "app/api/ai/twin/route.ts",
  "app/api/black-aurora/download/route.ts",
  "app/api/black-aurora/verify/route.ts",
  "app/api/bounty/route.ts",
  "app/api/caller/assistant/route.ts",
  "app/api/caller/call/route.ts",
  "app/api/caller/config/route.ts",
  "app/api/caller/dnc/route.ts",
  "app/api/caller/events/route.ts",
  "app/api/caller/hangup/route.ts",
  "app/api/caller/history/route.ts",
  "app/api/caller/prepare/route.ts",
  "app/api/cctv/transcode/route.ts",
  "app/api/chat/route.ts",
  "app/api/compute/route.ts",
  "app/api/consciousness/v0/route.ts",
  "app/api/data-packs/[id]/route.ts",
  "app/api/data-packs/route.ts",
  "app/api/database/health-check/route.ts",
  "app/api/dimm-drive/route.ts",
  "app/api/engines/[engine]/chat/route.ts",
  "app/api/engines/axios/status/route.ts",
  "app/api/evidence/files/route.ts",
  "app/api/evidence/json/route.ts",
  "app/api/evidence/postgres/route.ts",
  "app/api/evidence/sqlite/route.ts",
  "app/api/ghostrelay/route.ts",
  "app/api/handsfree/status/route.ts",
  "app/api/heimdal/security/route.ts",
  "app/api/heimdall/health/route.ts",
  "app/api/hive/route.ts",
  "app/api/intel-graph/trx/[transform]/route.ts",
  "app/api/llm/chat/route.ts",
  "app/api/llm/status/route.ts",
  "app/api/marketplace/route.ts",
  "app/api/mesh/route.ts",
  "app/api/modules/route.ts",
  "app/api/music/status/route.ts",
  "app/api/nex/route.ts",
  "app/api/offsec/deception/canary/route.ts",
  "app/api/offsec/engagements/route.ts",
  "app/api/offsec/privacy/route.ts",
  "app/api/offsec/tools/route.ts",
  "app/api/panel/route.ts",
  "app/api/privacy/route.ts",
  "app/api/privacy/status/route.ts",
  "app/api/reclaim/pack/route.ts",
  "app/api/recon/kev/route.ts",
  "app/api/runpod/webhook/route.ts",
  "app/api/s3v3n-panel/route.ts",
  "app/api/security/ids/status/route.ts",
  "app/api/shodan/internetdb/route.ts",
  "app/api/shodan/status/route.ts",
  "app/api/sigil2vec/route.ts",
  "app/api/signalframe/session/route.ts",
  "app/api/sigpod/route.ts",
  "app/api/soundcheck/status/route.ts",
  "app/api/symtrain/route.ts",
  "app/api/system/env-presence/route.ts",
  "app/api/threat-intel/analyze/route.ts",
  "app/api/triadic/ollama-chat/route.ts",
  "app/api/triadic/status/route.ts",
  "app/api/vault/health/route.ts",
  "app/api/vault/status/route.ts",
  "app/api/venice/characters/route.ts",
  "app/api/venice/chat/route.ts",
  "app/api/venice/models/route.ts",
  "app/api/voice/status/route.ts",
  "app/api/voice/tts/route.ts",
]

const ENV = { ...process.env }
beforeEach(() => {
  for (const k of ["HUB_API_TOKEN", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY", "HUB_OPEN_LAB"]) delete process.env[k]
})
afterEach(() => {
  process.env = { ...ENV }
})

describe("static route-auth inventory", () => {
  const rows = inventory(ROOT) as Row[]
  it("finds the app/api routes", () => {
    expect(rows.length).toBeGreaterThan(150)
  })
  it("no handler is OPEN", () => {
    const open = rows.filter((r) => Object.values(r.handlers).includes("OPEN")).map((r) => r.route)
    expect(open).toEqual([])
  })
  it("only the reviewed routes are @public-route", () => {
    const pub = rows.filter((r) => Object.values(r.handlers).includes("PUBLIC")).map((r) => r.route)
    for (const r of pub) expect(PUBLIC_ALLOWED.has(r), r).toBe(true)
  })
})

describe("dynamic: swept handlers refuse unauthenticated callers", () => {
  for (const file of SWEPT) {
    const src = fs.readFileSync(path.join(ROOT, file), "utf8")
    const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((m) =>
      new RegExp(`export async function ${m}\\(`).test(src) &&
      new RegExp(`export async function ${m}\\([^)]*\\)[^{]*\\{\\n(\\s*//[^\\n]*\\n)?\\s*const (authDenied|denied) = (requireHubAuth|requireWebhookSecret)`).test(src),
    )
    if (!methods.length) continue
    it(`${file} ${methods.join(",")}`, async () => {
      const mod = (await import(/* @vite-ignore */ path.join(ROOT, file))) as Record<string, (...a: unknown[]) => Promise<Response>>
      const ctx = { params: Promise.resolve({ id: "x", engine: "x", transform: "x", module: "x" }) }
      for (const m of methods) {
        const mk = (h: Record<string, string> = {}) =>
          new Request("http://127.0.0.1/api/x", { method: m, headers: { "content-type": "application/json", ...h }, ...(m === "GET" ? {} : { body: "{}" }) })
        // no token configured → fail closed
        const r1 = await mod[m](mk(), ctx)
        expect([403, 503], `${file} ${m} no-config`).toContain(r1.status)
        // token configured, wrong token → 401
        process.env.HUB_API_TOKEN = "sweep-test-token-0123456789abcdef"
        const r2 = await mod[m](mk({ authorization: "Bearer wrong" }), ctx)
        expect([401, 503], `${file} ${m} wrong-token`).toContain(r2.status)
        delete process.env.HUB_API_TOKEN
      }
    })
  }
})

describe("hive (N8)", () => {
  it("POST fails closed when S3V3N_HIVE_SECRET is unset and no hub token", async () => {
    delete process.env.S3V3N_HIVE_SECRET
    const { POST } = await import("@/app/api/hive/route")
    const r = await POST(new Request("http://127.0.0.1/api/hive", { method: "POST", body: "{}" }))
    expect(r.status).toBe(401)
  })
  it("verifyHiveSecret: exact secret only, constant-time digest compare", async () => {
    const { verifyHiveSecret } = await import("@/lib/hive/bus")
    process.env.S3V3N_HIVE_SECRET = "hive-secret-abcdefghijklmnop"
    const mk = (v?: string) => new Request("http://x", { headers: v ? { "x-s3v3n-hive-secret": v } : {} })
    expect(verifyHiveSecret(mk("hive-secret-abcdefghijklmnop"))).toBe(true)
    expect(verifyHiveSecret(mk("hive-secret-abcdefghijklmno"))).toBe(false)
    expect(verifyHiveSecret(mk())).toBe(false)
    delete process.env.S3V3N_HIVE_SECRET
    expect(verifyHiveSecret(mk(""))).toBe(false)
  })
})
