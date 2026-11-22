/**
 * osec5 — OS / browser hook points: real detection → honest status; hub hooks stay WIP;
 * BeEF stays reference-only; WIP cards expose no runnable command.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect } from "vitest"
import fs from "fs"
import path from "path"
import { HOOK_BINS, detectHookEnvironment, resolveHooks, type HookEnvironment } from "@/lib/offsec/hooks"

const none = (): HookEnvironment => ({ bins: Object.fromEntries(HOOK_BINS.map((b) => [b, null])), kernelBtf: false, playwrightBrowsers: [] })
const byId = (env: HookEnvironment) => new Map(resolveHooks(env).map((h) => [h.id, h]))

describe("resolveHooks", () => {
  it("nothing installed → not_installed everywhere detection applies; never 'available'", () => {
    const hooks = resolveHooks(none())
    expect(hooks.filter((h) => h.status === "available")).toEqual([])
    expect(new Set(hooks.map((h) => h.layer))).toEqual(new Set(["os", "browser"]))
  })
  it("detected tools flip to available with evidence", () => {
    const env = none()
    env.bins["google-chrome"] = "/usr/bin/google-chrome"
    env.bins.bpftrace = "/usr/bin/bpftrace"
    env.kernelBtf = true
    env.playwrightBrowsers = ["chromium-1255"]
    const m = byId(env)
    expect(m.get("own-browser-cdp")).toMatchObject({ status: "available" })
    expect(m.get("own-browser-cdp")!.evidence[0]).toContain("google-chrome")
    expect(m.get("ebpf-trace")!.status).toBe("available")
    expect(m.get("ebpf-trace")!.evidence.join(" ")).toMatch(/BTF present/)
    expect(m.get("playwright")!.evidence[0]).toContain("chromium-1255")
    expect(m.get("auditd")!.status).toBe("not_installed")
  })
  it("BTF alone does not make eBPF available", () => {
    const env = none()
    env.kernelBtf = true
    expect(byId(env).get("ebpf-trace")!.status).toBe("not_installed")
  })
  it("hub-side hooks are WIP regardless of detection, and BeEF is reference-only even when installed", () => {
    const env = none()
    for (const b of HOOK_BINS) env.bins[b] = `/usr/bin/${b}`
    env.kernelBtf = true
    env.playwrightBrowsers = ["chromium-1"]
    const m = byId(env)
    expect(m.get("hub-os-hook")!.status).toBe("wip")
    expect(m.get("hub-browser-extension")!.status).toBe("wip")
    expect(m.get("beef")!.status).toBe("reference")
    expect(m.get("beef")!.command).toBeUndefined()
    for (const h of resolveHooks(env)) if (h.status === "wip") expect(h.command).toBeUndefined()
  })
  it("CDP command binds loopback only", () => {
    expect(byId(none()).get("own-browser-cdp")!.command).toContain("--remote-debugging-address=127.0.0.1")
  })
})

describe("detectHookEnvironment", () => {
  it("uses only the fixed binary list and reads Playwright cache / BTF", async () => {
    const asked: string[] = []
    const env = await detectHookEnvironment({
      which: async (b) => (asked.push(b), b === "google-chrome" ? "/usr/bin/google-chrome" : null),
      exists: (p) => p === "/sys/kernel/btf/vmlinux",
      readdir: () => ["chromium-1255", "chromium_headless_shell-1255", "ffmpeg-1013", ".links"],
      home: "/home/x",
    })
    expect(asked.sort()).toEqual([...HOOK_BINS].sort())
    expect(env.bins["google-chrome"]).toBe("/usr/bin/google-chrome")
    expect(env.kernelBtf).toBe(true)
    expect(env.playwrightBrowsers).toEqual(["chromium-1255", "chromium_headless_shell-1255"])
  })
  it("missing Playwright cache → empty, never throws", async () => {
    const env = await detectHookEnvironment({ which: async () => null, exists: () => false, readdir: () => { throw new Error("ENOENT") }, home: "/nope" })
    expect(env.playwrightBrowsers).toEqual([])
  })
  it("API route is hub-auth gated and takes no client input", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "app/api/offsec/hooks/route.ts"), "utf8")
    expect(src).toMatch(/requireHubAuth\(req, \{ surface: "offsec:hooks" \}\)/)
    expect(src).not.toMatch(/searchParams|req\.json|formData/)
  })
})
