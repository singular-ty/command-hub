/**
 * Harmonic Resonance brain as modular add-ins: dependency-aware one-click install/disable, route gating,
 * pack integrity (file-level import closure), and the signed-pack installer (verify → hash → copy → state).
 */
import crypto from "crypto"
import fs from "fs"
import os from "os"
import path from "path"
import { execFileSync } from "child_process"
import { NextRequest } from "next/server"
import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { effectiveState, HARMONIC_ADDINS, HARMONIC_BUNDLE_ID, installOrder, isAddinEnabled, setAddin, addinForAction } from "@/lib/harmonic/addins"
import { validatePluginManifest } from "@/lib/modules/plugin-sdk"
import { checkAddins } from "../scripts/harmonic-addins-pack.mjs"
import { installAddin } from "../scripts/install-addin.mjs"

const env = { ...process.env }
let dir = ""
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "haddins-"))
  process.env = { ...env, HARMONIC_DATA_DIR: dir }
  delete process.env.HR_SONIFY_ENABLED
})
afterAll(() => {
  process.env = { ...env }
})

describe("harmonic add-in manifests", () => {
  it("every add-in is a valid plugin manifest with resolvable, acyclic requires", () => {
    for (const a of HARMONIC_ADDINS) {
      expect(validatePluginManifest(a).ok, a.id).toBe(true)
      expect(installOrder(a.id).at(-1)).toBe(a.id)
    }
    expect(installOrder("harmonic-gateway").indexOf("harmonic-sigil2vec")).toBeLessThan(installOrder("harmonic-gateway").indexOf("harmonic-spiral-memory"))
    expect(addinForAction("compile")?.id).toBe("harmonic-sigil2vec")
    expect(addinForAction("pluck")?.id).toBe("harmonic-lattice")
  })

  it("pack check: every relative import is shipped by the add-in or its requires", () => {
    const { problems, hostRequires } = checkAddins()
    expect(problems).toEqual([])
    expect(hostRequires).toContain("lib/brain-hemisphere/embedder.ts")
    expect(hostRequires.some((f: string) => f.startsWith("lib/harmonic/"))).toBe(false)
  })
})

describe("one-click install / dependency-aware disable", () => {
  it("defaults: all on except the experimental sonify (which follows HR_SONIFY_ENABLED)", () => {
    expect(isAddinEnabled("harmonic-gateway")).toBe(true)
    expect(isAddinEnabled("harmonic-sonify")).toBe(false)
    process.env.HR_SONIFY_ENABLED = "1"
    expect(isAddinEnabled("harmonic-sonify")).toBe(true)
  })

  it("refuses to disable a required add-in, cascades on request, bundle re-installs in order", () => {
    const r = setAddin("harmonic-spiral-memory", "disable")
    expect(r.ok).toBe(false)
    expect(r.blockedBy).toEqual(expect.arrayContaining(["harmonic-lattice", "harmonic-gateway"]))
    const c = setAddin("harmonic-spiral-memory", "uninstall", { cascade: true })
    expect(c.ok).toBe(true)
    expect(c.changed).toEqual(expect.arrayContaining(["harmonic-spiral-memory", "harmonic-gateway", "harmonic-anti-drift", "harmonic-pods", "harmonic-lattice"]))
    expect(isAddinEnabled("harmonic-sigil2vec")).toBe(true)
    expect(fs.statSync(path.join(dir, "addins.json")).mode & 0o777).toBe(0o600)
    const b = setAddin(HARMONIC_BUNDLE_ID, "install")
    expect(b.ok).toBe(true)
    expect(b.changed.indexOf("harmonic-spiral-memory")).toBeLessThan(b.changed.indexOf("harmonic-gateway"))
    expect(isAddinEnabled("harmonic-sonify")).toBe(false)
    expect(Object.values(effectiveState()).filter((s) => s.enabled).length).toBe(HARMONIC_ADDINS.length - 1)
    expect(setAddin("nope", "install").ok).toBe(false)
  })

  it("installing one add-in pulls in its requires", () => {
    setAddin("harmonic-sigil2vec", "uninstall", { cascade: true })
    expect(isAddinEnabled("harmonic-anti-drift")).toBe(false)
    const r = setAddin("harmonic-anti-drift", "install")
    expect(r.changed).toEqual(["harmonic-sigil2vec", "harmonic-spiral-memory", "harmonic-anti-drift"])
  })
})

describe("routes honour add-in state", () => {
  const TOKEN = "harmonic-addins-test-token-0123456789"
  const req = (url: string, method: string, body?: unknown) =>
    new NextRequest(url, { method, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
  it("409 addin_disabled when the owning add-in is off; addins API switches it", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    process.env.BRAIN_EMBEDDER = "local"
    const addins = await import("@/app/api/harmonic/addins/route")
    const route = await import("@/app/api/harmonic/route")
    const lattice = await import("@/app/api/harmonic/lattice/route")
    const list = await (await addins.GET(req("http://hub.local/api/harmonic/addins", "GET"))).json()
    expect(list.addins.length).toBe(HARMONIC_ADDINS.length)
    const off = await addins.POST(req("http://hub.local/api/harmonic/addins", "POST", { action: "disable", id: "harmonic-lattice" }))
    expect(off.status).toBe(409)
    expect((await addins.POST(req("http://hub.local/api/harmonic/addins", "POST", { action: "disable", id: "harmonic-lattice", cascade: true }))).status).toBe(200)
    const p = await route.POST(req("http://hub.local/api/harmonic", "POST", { action: "signals", text: "x" }))
    expect(p.status).toBe(409)
    expect((await p.json()).addin).toBe("harmonic-lattice")
    expect((await lattice.GET(req("http://hub.local/api/harmonic/lattice", "GET"))).status).toBe(409)
    expect((await route.POST(req("http://hub.local/api/harmonic", "POST", { action: "compile", text: "still on" }))).status).toBe(200)
    expect((await addins.POST(req("http://hub.local/api/harmonic/addins", "POST", { action: "install", id: HARMONIC_BUNDLE_ID }))).status).toBe(200)
    expect((await route.POST(req("http://hub.local/api/harmonic", "POST", { action: "signals", text: "x" }))).status).toBe(200)
    expect((await addins.POST(req("http://hub.local/api/harmonic/addins", "POST", { action: "explode", id: "x" }))).status).toBe(400)
  })
})

describe("signed pack installer", () => {
  it("packs, signs, verifies, installs into a fresh hub, and refuses tampering / unsigned / conflicts", () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "hpack-"))
    const out = path.join(work, "packs")
    execFileSync(process.execPath, ["scripts/harmonic-addins-pack.mjs", "--out", out], { cwd: process.cwd() })
    const indexPath = path.join(out, "harmonic-index.json")
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519")
    fs.writeFileSync(`${indexPath}.sig`, crypto.sign(null, fs.readFileSync(indexPath), privateKey).toString("base64"))
    const hub = path.join(work, "hub")
    const index = JSON.parse(fs.readFileSync(indexPath, "utf8"))
    for (const f of index.hostRequires) {
      fs.mkdirSync(path.dirname(path.join(hub, f)), { recursive: true })
      fs.writeFileSync(path.join(hub, f), "// host\n")
    }
    fs.mkdirSync(path.join(hub, "public/registry"), { recursive: true })
    fs.writeFileSync(path.join(hub, "public/registry/registry.pub"), publicKey.export({ type: "spki", format: "pem" }))
    delete process.env.HARMONIC_DATA_DIR
    delete process.env.REGISTRY_PUBLIC_KEY
    const logs: string[] = []
    const r = installAddin({ indexPath, id: "harmonic-anti-drift", hub, log: (m: string) => logs.push(m) })
    expect(r.signature).toBe("verified")
    expect(r.order).toEqual(["harmonic-sigil2vec", "harmonic-spiral-memory", "harmonic-anti-drift"])
    expect(fs.readFileSync(path.join(hub, "lib/harmonic/baseline.ts"), "utf8")).toBe(fs.readFileSync("lib/harmonic/baseline.ts", "utf8"))
    expect(fs.existsSync(path.join(hub, "lib/harmonic/gateway.ts"))).toBe(false)
    const st = JSON.parse(fs.readFileSync(path.join(hub, "local-data/harmonic/addins.json"), "utf8"))
    expect(Object.keys(st).sort()).toEqual(["harmonic-anti-drift", "harmonic-sigil2vec", "harmonic-spiral-memory"])
    // bundle on top: identical files skipped
    const b = installAddin({ indexPath, id: HARMONIC_BUNDLE_ID, hub, dryRun: true, log: () => {} })
    expect(b.plan.same.length).toBeGreaterThan(0)
    expect(b.plan.conflict).toEqual([])
    // local edit → conflict refused without --force
    fs.appendFileSync(path.join(hub, "lib/harmonic/baseline.ts"), "// local edit\n")
    expect(() => installAddin({ indexPath, id: "harmonic-anti-drift", hub, log: () => {} })).toThrow(/differ/)
    const f = installAddin({ indexPath, id: "harmonic-anti-drift", hub, force: true, log: () => {} })
    expect(f.plan.conflict).toEqual(["lib/harmonic/baseline.ts"])
    expect(fs.readdirSync(path.join(hub, "lib/harmonic")).some((n) => n.startsWith("baseline.ts.bak-"))).toBe(true)
    // tampered pack → hash mismatch vs signed index
    const packFile = path.join(out, index.packs.find((p: { id: string }) => p.id === "harmonic-lattice").file)
    fs.appendFileSync(packFile, " ")
    expect(() => installAddin({ indexPath, id: "harmonic-lattice", hub, log: () => {} })).toThrow(/sha256/)
    // tampered index → signature invalid
    fs.appendFileSync(indexPath, " ")
    expect(() => installAddin({ indexPath, id: "harmonic-sigil2vec", hub, log: () => {} })).toThrow(/INVALID/)
    // unsigned → refused unless --allow-unsigned
    fs.rmSync(`${indexPath}.sig`)
    expect(() => installAddin({ indexPath, id: "harmonic-sigil2vec", hub, dryRun: true, log: () => {} })).toThrow(/unsigned/)
    expect(installAddin({ indexPath, id: "harmonic-sigil2vec", hub, dryRun: true, allowUnsigned: true, log: () => {} }).signature).toBe("unsigned")
    // missing host files → refused
    fs.rmSync(path.join(hub, index.hostRequires[0]))
    expect(() => installAddin({ indexPath, id: "harmonic-sigil2vec", hub, dryRun: true, allowUnsigned: true, log: () => {} })).toThrow(/host files/)
  })
})
