/**
 * EchoNexus Prime 42 merge: yaml-lite, registries, default-deny bridge policy (approvals + hash-chained audit),
 * WhisperMesh envelopes, Heimdall planning/fallback with injected lanes, inter-AI chain, sigil registry,
 * GhostRoot markdown search, add-in dependencies. No network: every lane is an injected function.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { parseYamlLite } from "@/lib/echonexus/yaml-lite"
import { liveRoster, loadModelRegistry, loadNodeRegistry, pickForRole } from "@/lib/echonexus/registry"
import { checkBridge, loadBridgePolicy, listApprovals, readAudit, resolveApproval, verifyAudit } from "@/lib/echonexus/bridge-policy"
import { sealEnvelope, verifyChain, verifyEnvelope } from "@/lib/echonexus/whispermesh-envelope"
import { heimdallCall, planRoute, type HeimdallDeps } from "@/lib/echonexus/heimdall"
import { runChain } from "@/lib/echonexus/chain"
import { getSigilEntity, upsertSigilEntity, verifySigilEntity } from "@/lib/echonexus/sigil-registry"
import { searchMarkdownTree } from "@/lib/echonexus/ghostroot"
import { echoAddinState, setEchoAddin } from "@/lib/echonexus/addins"
import { applyLive, LAYERS } from "@/lib/echonexus/layers"

const env0 = { ...process.env }
let dir = ""
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "enx-"))
  process.env = { ...env0, ECHONEXUS_DATA_DIR: dir }
  delete process.env.ECHONEXUS_CONFIG_DIR
})
afterAll(() => {
  process.env = { ...env0 }
})

describe("yaml-lite", () => {
  it("parses maps, lists of maps, inline lists, scalars, comments", () => {
    const y = parseYamlLite(`# c\na: 1\nb: "x # not comment"\nc: [p, "q r", 3]\nd:\n  e: true\n  f: null\ng:\n  - name: one\n    v: 2\n  - two\n`) as any
    expect(y).toEqual({ a: 1, b: "x # not comment", c: ["p", "q r", 3], d: { e: true, f: null }, g: [{ name: "one", v: 2 }, "two"] })
  })
  it("fails loudly on unsupported syntax", () => {
    expect(() => parseYamlLite("a:\n\tb: 1")).toThrow(/tabs/)
    expect(() => parseYamlLite("a: &x 1")).toThrow(/anchors/)
    expect(() => parseYamlLite("a: 1\na: 2")).toThrow(/duplicate/)
  })
  it("parses the shipped config files", () => {
    for (const f of ["MODEL_REGISTRY.yaml", "NODE_REGISTRY.yaml", "MCP_POLICY.yaml"]) {
      expect(() => parseYamlLite(fs.readFileSync(path.join(process.cwd(), "config", "echonexus", f), "utf8"))).not.toThrow()
    }
  })
})

describe("registries", () => {
  it("loads model + node registry; presence comes only from the live probe", () => {
    const reg = loadModelRegistry()
    expect(reg.default_local).toBe("huihui_ai/qwen3-abliterated:14b")
    expect(reg.historical_roster.length).toBe(20)
    const live = liveRoster(reg, { up: true, models: ["huihui_ai/qwen3-abliterated:14b", "nomic-embed-text:latest", "random:1b"] })
    expect(live.models.find((m) => m.name === "huihui_ai/qwen3-abliterated:14b")?.presence).toBe("present")
    expect(live.models.find((m) => m.name === "mistral-small3.2:24b")?.presence).toBe("missing")
    expect(live.unregistered).toEqual(["random:1b"])
    expect(live.roles.find((r) => r.role === "CHAT")?.status).toBe("RUNNABLE")
    expect(live.roles.find((r) => r.role === "VISION")?.status).toBe("MISSING")
    expect(live.roles.find((r) => r.role === "IMAGE")?.status).toBe("PLANNED")
    expect(live.roles.find((r) => r.role === "AUDIO")?.status).toBe("EXTERNAL")
    const down = liveRoster(reg, { up: false, models: ["huihui_ai/qwen3-abliterated:14b"] })
    expect(down.models.every((m) => m.presence === "missing")).toBe(true)
    expect(pickForRole(reg, "EMBED", ["nomic-embed-text"])).toBe("nomic-embed-text")
    const nodes = loadNodeRegistry()
    expect(nodes.active[0].id).toBe("g18-strix")
    expect(nodes.retired.map((n) => n.id)).toContain("echonexus-prime-42")
  })
})

describe("bridge policy (default deny)", () => {
  it("denies unknown bridges/actions, permits listed reads, denies arbitrary execution", () => {
    expect(checkBridge("nope", "x", { subject: "companion" }).verdict).toBe("denied")
    expect(checkBridge("vault", "drop_table", { subject: "companion" }).verdict).toBe("denied")
    expect(checkBridge("vault", "search", { subject: "companion" }).verdict).toBe("permitted")
    expect(checkBridge("system", "arbitrary_execution", { subject: "companion" }).verdict).toBe("denied")
    expect(checkBridge("runpod", "create_account", { subject: "companion" }).verdict).toBe("denied")
  })
  it("enforces filesystem permitted_roots", () => {
    expect(checkBridge("filesystem", "read", { subject: "nex", path: "docs/README.md" }).verdict).toBe("permitted")
    expect(checkBridge("filesystem", "read", { subject: "nex", path: "../etc/passwd" }).verdict).toBe("denied")
    expect(checkBridge("filesystem", "read", { subject: "nex", path: "lib/security/api-auth.ts" }).verdict).toBe("denied")
  })
  it("approval flow is single-use and bound to subject + args", () => {
    const d1 = checkBridge("git", "push", { subject: "companion", args: { branch: "x" } })
    expect(d1.verdict).toBe("approval_required")
    expect(listApprovals().map((a) => a.id)).toContain(d1.approvalId)
    // same call again reuses the pending approval
    expect(checkBridge("git", "push", { subject: "companion", args: { branch: "x" } }).approvalId).toBe(d1.approvalId)
    expect(resolveApproval(d1.approvalId!, "approve").ok).toBe(true)
    // different args cannot ride the approval
    expect(checkBridge("git", "push", { subject: "companion", args: { branch: "main" }, approvalId: d1.approvalId }).verdict).toBe("approval_required")
    // different subject cannot ride the approval
    expect(checkBridge("git", "push", { subject: "phone", args: { branch: "x" }, approvalId: d1.approvalId }).verdict).toBe("approval_required")
    const ok = checkBridge("git", "push", { subject: "companion", args: { branch: "x" }, approvalId: d1.approvalId })
    expect(ok.verdict).toBe("permitted")
    expect(ok.reason).toBe("operator_approved")
    // used up
    expect(checkBridge("git", "push", { subject: "companion", args: { branch: "x" }, approvalId: d1.approvalId }).verdict).toBe("approval_required")
  })
  it("audit log is a verifiable hash chain and detects tampering", () => {
    checkBridge("vault", "search", { subject: "a" })
    checkBridge("vault", "write", { subject: "a" })
    expect(verifyAudit()).toEqual({ ok: true, rows: 2, brokenAt: null })
    expect(readAudit(10)).toHaveLength(2)
    const f = path.join(dir, "bridge-audit.jsonl")
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace('"subject":"a"', '"subject":"b"'))
    expect(verifyAudit().ok).toBe(false)
  })
  it("unreadable policy denies everything; typo'd default stays deny", () => {
    const cfg = fs.mkdtempSync(path.join(os.tmpdir(), "enxcfg-"))
    process.env.ECHONEXUS_CONFIG_DIR = cfg
    expect(checkBridge("vault", "search", { subject: "x" }).verdict).toBe("denied")
    fs.writeFileSync(path.join(cfg, "MCP_POLICY.yaml"), "default_access: permitt\nbridges:\n  vault:\n    actions:\n      search: maybe\n")
    expect(loadBridgePolicy().default_access).toBe("deny")
    expect(checkBridge("vault", "search", { subject: "x" }).verdict).toBe("denied")
    expect(checkBridge("other", "x", { subject: "x" }).verdict).toBe("denied")
  })
})

describe("WhisperMesh envelope", () => {
  it("seals, verifies, detects tampering, and links a chain", () => {
    const a = sealEnvelope({ trace_id: "t1", source: "local-reason", destination: "local-code", classification: "local-only", task: "verify_generated_code", payload: { kind: "text", body: "hello" } })
    expect(a.integrity.digest).toMatch(/^[0-9a-f]{64}$/)
    expect(verifyEnvelope(a).ok).toBe(true)
    expect(verifyEnvelope({ ...a, destination: "cloud" }).ok).toBe(false)
    expect(verifyEnvelope({ ...a, permissions: { filesystem: "read-only", network: true } }).ok).toBe(false)
    const b = sealEnvelope({ trace_id: "t1", source: "local-code", destination: "archive", classification: "local-only", task: "x", payload: { kind: "text", body: "ok" }, hop: 1, parent_digest: a.integrity.digest })
    expect(verifyChain([a, b]).ok).toBe(true)
    const c = sealEnvelope({ trace_id: "t1", source: "x", destination: "y", classification: "local-only", task: "x", payload: { kind: "text", body: "ok" }, hop: 1, parent_digest: "f".repeat(64) })
    expect(verifyChain([a, c]).ok).toBe(false)
  })
})

function fakeDeps(over: Partial<{ ollamaUp: boolean; keys: string[]; podOk: boolean; rungUp: boolean; failLocal: boolean }> = {}): HeimdallDeps & { calls: string[] } {
  const calls: string[] = []
  const o = { ollamaUp: true, keys: [] as string[], podOk: false, rungUp: false, failLocal: false, ...over }
  return {
    calls,
    registry: () => loadModelRegistry(),
    ollamaModels: async () => ({ up: o.ollamaUp, models: o.ollamaUp ? ["huihui_ai/qwen3-abliterated:14b", "nomic-embed-text:latest"] : [] }),
    route: async (r) => ({
      decision: o.ollamaUp
        ? { at: 0, requestId: r.requestId ?? "x", capability: r.capability, privacy: r.privacy, chosenTarget: { nodeId: "hub-local", runtime: "ollama" as any, baseUrl: "http://ollama", model: r.modelPreference ?? "huihui_ai/qwen3-abliterated:14b" }, reason: "local present model", allowedRemote: false, outcome: "routed_local" as const }
        : { at: 0, requestId: "x", capability: r.capability, privacy: r.privacy, chosenTarget: null, reason: "no local", allowedRemote: false, outcome: "runtime_unreachable" as const },
    }),
    gateway: () => ({
      status: async () => ({
        providers: ["venice", "xai", "openai", "gemini", "groq"].map((id) => ({ id, keyPresent: o.keys.includes(id) })),
        pods: [
          { id: "local-ollama", kind: "local", costPerHourUsd: 0, status: { reachable: true, models: [] }, spend: { ok: true, reason: "free_provider" } },
          { id: "runpod", kind: "pod", costPerHourUsd: 0, status: { reachable: o.podOk, models: o.podOk ? ["qwen3:32b"] : [], detail: o.podOk ? "ok" : "down" }, spend: { ok: true, reason: "free_provider" } },
        ],
      }),
      call: async (i) => {
        calls.push(`${i.provider}:${i.model ?? ""}`)
        if (i.provider === "ollama" && o.failLocal) return { ok: false, error: "boom" }
        return { ok: true, text: `answer from ${i.provider}`, model: i.model ?? null, callId: "hrc_x", antiDrift: { action: "pass" }, memory: { added: 0 } }
      },
    }),
    ladderStatus: async () => ({ rungs: [{ id: "local-ollama", state: "up", tier: "free", gate: { allowed: true, reason: "free" }, models: [] }, { id: "runpod-tunnel", state: o.rungUp ? "up" : "unconfigured", tier: "existing-pod", gate: { allowed: true, reason: "ok" }, models: ["m"] }] }),
    ladderChat: async (r) => {
      calls.push(`ladder:${r.startAt}`)
      return { ok: true, text: "ladder answer", rung: r.startAt, model: "m", attempts: [] }
    },
  }
}

describe("Heimdall router", () => {
  it("local-first: picks the registry role model through GhostRelay", async () => {
    const d = fakeDeps()
    const p = await planRoute({ role: "CHAT" }, d)
    expect(p.chosen?.lane).toBe("local")
    expect(p.chosen?.model).toBe("huihui_ai/qwen3-abliterated:14b")
    expect(p.candidates.filter((c) => c.leavesMachine).every((c) => !c.ok)).toBe(true)
  })
  it("REASON with a registry-named model asks GhostRelay for text (relay name heuristics are not the role authority)", async () => {
    const d = fakeDeps()
    const seen: string[] = []
    const route = d.route
    d.route = async (r) => (seen.push(r.capability ?? ""), route(r))
    const p = await planRoute({ role: "REASON" }, d)
    expect(p.capability).toBe("reasoning")
    expect(p.relayCapability).toBe("text")
    expect(seen).toEqual(["text"])
    expect(p.chosen?.lane).toBe("local")
  })
  it("PRIVATE context never leaves the machine even with remote-ok + keys + pods", async () => {
    const d = fakeDeps({ ollamaUp: false, keys: ["venice"], podOk: true, rungUp: true })
    const p = await planRoute({ role: "CHAT", privacy: "remote-ok", contextTags: ["PRIVATE"] }, d)
    expect(p.lockedPrivate).toBe(true)
    expect(p.chosen).toBeNull()
    expect(p.candidates.filter((c) => c.leavesMachine).every((c) => c.reason === "private_context_stays_local")).toBe(true)
    const r = await heimdallCall({ role: "CHAT", privacy: "remote-ok", contextTags: ["private"], prompt: "x" }, d)
    expect(r.ok).toBe(false)
    expect(r.error).toBe("no_usable_candidate")
    expect(d.calls).toEqual([])
  })
  it("remote-ok falls back local → pod → ladder → cloud(with key), never cloud without key", async () => {
    const d = fakeDeps({ failLocal: true, podOk: true, keys: ["groq"] })
    const r = await heimdallCall({ role: "CHAT", privacy: "remote-ok", prompt: "x" }, d)
    expect(r.ok).toBe(true)
    expect(r.via?.provider).toBe("pod:runpod")
    expect(d.calls).toEqual(["ollama:huihui_ai/qwen3-abliterated:14b", "pod:runpod:qwen3:32b"])
    const p = await planRoute({ role: "CHAT", privacy: "remote-ok" }, fakeDeps({ keys: ["groq"] }))
    expect(p.candidates.find((c) => c.provider === "groq")?.ok).toBe(true)
    expect(p.candidates.find((c) => c.provider === "venice")?.reason).toBe("no_api_key")
    const d2 = fakeDeps({ ollamaUp: false, rungUp: true })
    const r2 = await heimdallCall({ role: "CHAT", privacy: "remote-ok", prompt: "x" }, d2)
    expect(r2.via?.provider).toBe("ladder:runpod-tunnel")
  })
  it("reports ok:false with attempts when every lane is down (nothing invented)", async () => {
    const r = await heimdallCall({ role: "CHAT", prompt: "x" }, fakeDeps({ ollamaUp: false }))
    expect(r.ok).toBe(false)
    expect(r.text).toBe("")
  })
})

describe("inter-AI chain", () => {
  it("runs 4 seats through Heimdall with a verified, archived envelope chain", async () => {
    const d = fakeDeps()
    const r = await runChain({ objective: "test objective", postToBus: false }, d)
    expect(r.ok).toBe(true)
    expect(r.seats.map((s) => s.seat)).toEqual(["planner", "reasoner", "verifier", "synthesizer"])
    expect(r.envelopes).toHaveLength(5)
    expect(r.verified.ok).toBe(true)
    expect(fs.existsSync(path.join(dir, "chains", `${r.traceId}.json`))).toBe(true)
  })
  it("chain seats get a long per-call timeout (default 300 s, clamped)", async () => {
    const d = fakeDeps()
    const seen: (number | undefined)[] = []
    const gw = d.gateway()
    d.gateway = () => ({ ...gw, call: async (i: any) => (seen.push(i.timeoutMs), gw.call(i)) })
    await runChain({ objective: "t", postToBus: false, archive: false }, d)
    expect(seen.every((t) => t === 300_000)).toBe(true)
    seen.length = 0
    await runChain({ objective: "t", postToBus: false, archive: false, seatTimeoutMs: 5 }, d)
    expect(seen.every((t) => t === 10_000)).toBe(true)
  })
  it("prior-seat context is budgeted so local 4096-token models are not overrun", async () => {
    const d = fakeDeps()
    const gw = d.gateway()
    const lens: number[] = []
    d.gateway = () => ({ ...gw, call: async (i: any) => (lens.push(i.prompt.length), { ...(await gw.call(i)), text: "x".repeat(20000) }) })
    const r = await runChain({ objective: "t", postToBus: false, archive: false, contextChars: 6000 }, d)
    expect(r.ok).toBe(true)
    expect(Math.max(...lens)).toBeLessThan(6000 + 600)
    expect(r.envelopes[1].payload.body.length).toBe(12000)
  })
  it("stops at a failed seat and says so", async () => {
    const r = await runChain({ objective: "x", postToBus: false, archive: false }, fakeDeps({ ollamaUp: false }))
    expect(r.ok).toBe(false)
    expect(r.final).toBe("")
    expect(r.envelopes[1].payload.body).toMatch(/SEAT FAILED/)
    expect(r.verified.ok).toBe(true)
  })
})

describe("sigil registry", () => {
  it("validates, stores with sha256 integrity, requires a version bump", () => {
    const e = upsertSigilEntity({ id: "sigil-anchor-001", glyph: "⟐", semantic_tags: ["integrity"], relationships: ["memory"], version: "0.1.0" })
    expect(e.id).toBe("SIGIL-ANCHOR-001")
    expect(verifySigilEntity(e)).toBe(true)
    expect(verifySigilEntity({ ...e, semantic_tags: ["truth"] })).toBe(false)
    expect(() => upsertSigilEntity({ id: "SIGIL-ANCHOR-001", glyph: "⟐", version: "0.1.0" })).toThrow(/bump version/)
    expect(upsertSigilEntity({ id: "SIGIL-ANCHOR-001", glyph: "⟐", version: "0.2.0" }).version).toBe("0.2.0")
    expect(getSigilEntity("SIGIL-ANCHOR-001")?.createdAt).toBe(e.createdAt)
    expect(() => upsertSigilEntity({ id: "x", glyph: "⟐" })).toThrow()
  })
})

describe("GhostRoot markdown search + layers + add-ins", () => {
  it("finds notes by term frequency and stays inside the root", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "enxvault-"))
    fs.writeFileSync(path.join(root, "a.md"), "SIGIL2VEC is the glyph layer. sigil2vec again.")
    fs.mkdirSync(path.join(root, "sub"))
    fs.writeFileSync(path.join(root, "sub", "b.md"), "unrelated")
    const hits = searchMarkdownTree(root, "sigil2vec", 5)
    expect(hits).toHaveLength(1)
    expect(hits[0].ref).toBe("a.md")
    expect(hits[0].score).toBe(2)
  })
  it("live probes only lower RUNNABLE claims", () => {
    const down = applyLive(LAYERS, { ollamaUp: false, vaultUp: false, trainedPacksVerified: 0, enginesFound: false })
    expect(down.find((l) => l.id === "heimdall")?.status).toBe("PARTIAL")
    expect(down.find((l) => l.id === "ghostroot")?.status).toBe("PARTIAL")
    const up = applyLive(LAYERS, { ollamaUp: true, vaultUp: true, trainedPacksVerified: 1, enginesFound: true })
    expect(up.find((l) => l.id === "symtrain")?.status).toBe("PARTIAL")
    expect(LAYERS).toHaveLength(12)
  })
  it("add-ins: dependency-aware enable/disable", () => {
    expect(echoAddinState()["enx-chain"].enabled).toBe(true)
    expect(setEchoAddin("enx-heimdall", false).error).toBe("required_by_enabled_addins")
    expect(setEchoAddin("enx-chain", false).ok).toBe(true)
    expect(setEchoAddin("enx-heimdall", false).ok).toBe(true)
    expect(setEchoAddin("enx-chain", true).changed).toEqual(["enx-heimdall", "enx-chain"])
    expect(setEchoAddin("nope", true).ok).toBe(false)
  })
})
