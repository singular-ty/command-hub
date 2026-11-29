/**
 * Overflow ladder + spend gate (G18, 2026-11-29).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, expect, it } from "vitest"
import { classifyTier, gateCall, isPrivateHost, readSpendGate, spendGateAllows } from "@/lib/overflow-ladder/spend-gate"
import { ladderChat, ladderStatus, resolveRungs } from "@/lib/overflow-ladder/ladder"
import { runPodChat, runPodSubmitJob } from "@/lib/compute-fabric/runpod"
import { resolveDimmctl, resolveDimmRoot } from "@/lib/dimm-drive"

const noFile = () => null
const fileWith = (t: string) => () => t

describe("spend gate (port of termux_engine _spend_allowed)", () => {
  it("defaults to free_only and blocks paid without an allow file", () => {
    const g = readSpendGate({ env: {}, readFile: noFile })
    expect(g.mode).toBe("free_only")
    expect(g.approved).toBe(false)
    expect(gateCall("paid", g).allowed).toBe(false)
    expect(gateCall("existing-pod", g).allowed).toBe(true)
    expect(gateCall("free", g).allowed).toBe(true)
  })

  it("SPEND_GATE env alone never opens paid rungs", () => {
    const g = readSpendGate({ env: { SPEND_GATE: "approved" }, readFile: noFile })
    expect(g.approved).toBe(false)
  })

  it("needs the phrase, honours budget and expiry", () => {
    expect(readSpendGate({ env: {}, readFile: fileWith("yes please") }).approved).toBe(false)
    const ok = readSpendGate({ env: {}, readFile: fileWith("i-approve-spend\nbudget_usd=5\nexpires=2026-12-31"), now: () => Date.parse("2026-11-29") })
    expect(ok.approved).toBe(true)
    expect(ok.budgetUsd).toBe(5)
    const expired = readSpendGate({ env: {}, readFile: fileWith("i-approve-spend\nexpires=2026-11-01"), now: () => Date.parse("2026-11-29") })
    expect(expired.approved).toBe(false)
    expect(readSpendGate({ env: {}, readFile: fileWith("i-approve-spend\nbudget_usd=0") }).approved).toBe(false)
  })

  it("classifies cost tiers by host", () => {
    expect(classifyTier("https://api.runpod.ai/v2/abc")).toBe("paid")
    expect(classifyTier("https://abc-11434.proxy.runpod.net")).toBe("paid")
    expect(classifyTier("http://host.docker.internal:11435")).toBe("existing-pod")
    expect(classifyTier("http://100.101.102.103:11434")).toBe("existing-pod")
    expect(classifyTier("http://pod.tail1234.ts.net:11434")).toBe("existing-pod")
    expect(classifyTier("https://api.example-runpod.test")).toBe("unverified")
    expect(classifyTier("http://127.0.0.1:11435", "paid")).toBe("paid")
    expect(classifyTier("https://api.runpod.ai/v2/abc", "community")).toBe("free")
  })

  it("private host detection", () => {
    for (const h of ["127.0.0.1", "localhost", "host.docker.internal", "10.0.0.5", "192.168.1.2", "172.20.0.1", "100.64.0.1", "x.ts.net"]) expect(isPrivateHost(h)).toBe(true)
    for (const h of ["8.8.8.8", "203.0.113.10", "100.128.0.1", "172.32.0.1", "example.com"]) expect(isPrivateHost(h)).toBe(false)
  })
})

describe("overflow ladder rungs", () => {
  it("local first, tunnel unconfigured, paid api blocked by default", () => {
    const rungs = resolveRungs({ env: { OLLAMA_BASE_URL: "http://host.docker.internal:11434", RUNPOD_ENDPOINT_URL: "https://api.runpod.ai/v2/x" }, readFile: noFile })
    expect(rungs.map((r) => r.id)).toEqual(["local-ollama", "runpod-tunnel", "runpod-api"])
    expect(rungs[0].url).toBe("http://host.docker.internal:11434")
    expect(rungs[1].configured).toBe(false)
    expect(rungs[2].tier).toBe("paid")
    expect(rungs[2].gate.allowed).toBe(false)
  })

  it("refuses a public tunnel URL (never a public :11434)", () => {
    const rungs = resolveRungs({ env: { RUNPOD_OLLAMA_URL: "http://203.0.113.10:11434" }, readFile: noFile })
    expect(rungs[1].refusedReason).toMatch(/refused/)
    expect(rungs[1].gate.allowed).toBe(false)
  })

  it("never sends a request to blocked, refused or unconfigured rungs", async () => {
    const hit: string[] = []
    const fetchImpl = (async (url: string) => {
      hit.push(String(url))
      return new Response(JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }), { status: 200 })
    }) as unknown as typeof fetch
    const st = await ladderStatus({
      env: { OLLAMA_BASE_URL: "http://127.0.0.1:11434", RUNPOD_OLLAMA_URL: "http://8.8.8.8:11434", RUNPOD_ENDPOINT_URL: "https://api.runpod.ai/v2/x" },
      readFile: noFile,
      fetchImpl,
    })
    expect(hit).toEqual(["http://127.0.0.1:11434/api/tags"])
    expect(st.rungs.map((r) => r.state)).toEqual(["up", "refused", "blocked"])
    expect(st.firstUp).toBe("local-ollama")
  })

  it("overflows local → tunnel when local is down", async () => {
    const fetchImpl = (async (url: string) => {
      const u = String(url)
      if (u.startsWith("http://127.0.0.1:11434")) throw new Error("ECONNREFUSED")
      if (u.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }), { status: 200 })
      if (u.endsWith("/api/chat")) return new Response(JSON.stringify({ model: "qwen2.5:7b", message: { content: "OK" } }), { status: 200 })
      return new Response("{}", { status: 404 })
    }) as unknown as typeof fetch
    const r = await ladderChat(
      { messages: [{ role: "user", content: "ping" }] },
      { env: { OLLAMA_BASE_URL: "http://127.0.0.1:11434", RUNPOD_OLLAMA_URL: "http://host.docker.internal:11435" }, readFile: noFile, fetchImpl },
    )
    expect(r.ok).toBe(true)
    expect(r.rung).toBe("runpod-tunnel")
    expect(r.attempts[0]).toMatchObject({ rung: "local-ollama", outcome: "skipped" })
    expect(r.attempts.at(-1)).toMatchObject({ rung: "runpod-tunnel", outcome: "ok" })
  })

  it("paid rung is reachable only with an approving allow file", async () => {
    const fetchImpl = (async (url: string) => {
      const u = String(url)
      if (u.endsWith("/v1/models")) return new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 })
      if (u.endsWith("/v1/chat/completions")) return new Response(JSON.stringify({ choices: [{ message: { content: "paid ok" } }] }), { status: 200 })
      throw new Error("down")
    }) as unknown as typeof fetch
    const env = { OLLAMA_BASE_URL: "http://127.0.0.1:1", RUNPOD_ENDPOINT_URL: "https://api.runpod.ai/v2/x" }
    const blocked = await ladderChat({ messages: [{ role: "user", content: "x" }] }, { env, readFile: noFile, fetchImpl })
    expect(blocked.ok).toBe(false)
    expect(blocked.attempts.find((a) => a.rung === "runpod-api")?.reason).toMatch(/spend_gate/)
    const allowed = await ladderChat({ messages: [{ role: "user", content: "x" }] }, { env, readFile: fileWith("i-approve-spend\nbudget_usd=2"), fetchImpl })
    expect(allowed.ok).toBe(true)
    expect(allowed.rung).toBe("runpod-api")
  })
})

describe("model choice", () => {
  it("uses the hub default model on R0 when present, else auto-picks", async () => {
    const used: string[] = []
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "big:30b" }, { name: "qwen2.5:7b" }] }), { status: 200 })
      used.push(JSON.parse(String(init?.body)).model)
      return new Response(JSON.stringify({ message: { content: "OK" } }), { status: 200 })
    }) as unknown as typeof fetch
    await ladderChat({ messages: [{ role: "user", content: "x" }] }, { env: { OLLAMA_BASE_URL: "http://127.0.0.1:11434", OLLAMA_MODEL: "qwen2.5:7b" }, readFile: noFile, fetchImpl })
    await ladderChat({ messages: [{ role: "user", content: "x" }] }, { env: { OLLAMA_BASE_URL: "http://127.0.0.1:11434", OLLAMA_MODEL: "absent:1b" }, readFile: noFile, fetchImpl })
    expect(used).toEqual(["qwen2.5:7b", "big:30b"])
  })
})

describe("fabric RunPod adapter respects the spend gate", () => {
  it("blocks a paid *.runpod.ai chat without sending", async () => {
    let called = false
    const r = await runPodChat(
      { messages: [{ role: "user", content: "x" }] },
      { env: { RUNPOD_ENDPOINT: "https://api.runpod.ai/v2/abc", SPEND_GATE_FILE: "/nonexistent/spend-gate.allow" }, postJson: async () => ((called = true), { ok: true, status: 200, body: {} }) },
    )
    expect(called).toBe(false)
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/spend_gate/)
  })

  it("blocks a paid serverless job submit without sending", async () => {
    let called = false
    const r = await runPodSubmitJob({}, { env: { RUNPOD_ENDPOINT: "https://api.runpod.ai/v2/abc", SPEND_GATE_FILE: "/nonexistent/x" }, postJson: async () => ((called = true), { ok: true, status: 200, body: {} }) })
    expect(called).toBe(false)
    expect(r.submitted).toBe(false)
  })

  it("spendGateAllows passes a private tunnel", () => {
    expect(spendGateAllows("http://host.docker.internal:11435", null, { env: {}, readFile: noFile }).allowed).toBe(true)
  })
})

describe("DIMM Drive path resolution (G18 container has no /workspace)", () => {
  it("falls back to the vendored dimmctl and local-data root", () => {
    expect(resolveDimmctl({}, () => false)).toMatch(/scripts[\\/]dimm-drive[\\/]dimmctl\.sh$/)
    expect(resolveDimmRoot({}, () => false)).toMatch(/local-data[\\/]dimm-drive$/)
    expect(resolveDimmctl({ DIMMCTL: "/x/d.sh" }, () => false)).toBe("/x/d.sh")
    expect(resolveDimmRoot({}, (p) => p === "/workspace")).toBe("/workspace/dimm-drive")
  })
})
