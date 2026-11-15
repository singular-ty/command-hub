/**
 * Deterministic NEX loop tests.
 * The model client used here is a test double and lives only in this file,
 * never in lib/nex runtime.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { MultiDimPool, makeSymbol } from "@/lib/brain-hemisphere/pool"
import { listNexTurns, runNexTurn, type NexModelClient } from "@/lib/nex"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"

function testDoubleModelClient(reply: string): NexModelClient {
  return {
    async complete(req) {
      return { ok: true, text: `${reply} [model=${req.model}]`, model: req.model, error: null, latencyMs: 1 }
    },
  }
}

function hooks(dir: string, models: string[], over: Partial<ProbeHooks> = {}): ProbeHooks {
  return {
    readCpuInfo: () => "processor\t: 0\nmodel name\t: Test CPU\n",
    readMemInfo: () => "MemTotal:       1024 kB\nMemAvailable:    512 kB\n",
    readOsRelease: () => 'PRETTY_NAME="Test OS"\n',
    hostname: () => "nex-host",
    arch: () => "x86_64",
    logicalCpus: () => 1,
    nvidiaSmi: async () => null,
    now: () => 9_000,
    fetchJson: async (url) => {
      if (url.includes("/api/tags")) {
        return { ok: true, status: 200, latencyMs: 3, body: { models: models.map((name) => ({ name })) } }
      }
      return { ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }
    },
    ...over,
    env: { COMPUTE_FABRIC_DATA_DIR: dir, NEX_DATA_DIR: path.join(dir, "nex"), ...(over.env || {}) },
  }
}

describe("NEX agent loop (injected model client)", () => {
  let dir: string
  let prevBus: string | undefined
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "nex-loop-"))
    setFabricDataDirForTests(dir)
    prevBus = process.env.S3V3N_TEAM_BUS_DIR
    process.env.S3V3N_TEAM_BUS_DIR = path.join(dir, "team-bus")
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    if (prevBus === undefined) delete process.env.S3V3N_TEAM_BUS_DIR
    else process.env.S3V3N_TEAM_BUS_DIR = prevBus
    rmSync(dir, { recursive: true, force: true })
  })

  it("assembles pool context, routes local, and records provenance without inventing vault memory", async () => {
    const pool = new MultiDimPool()
    pool.putLearned(
      makeSymbol({
        glyph: "Σ",
        query: "what is the operator callsign",
        answer: "s3v3n",
        lane: "build",
        mode: "BUILD",
        source: "operator",
        tier: "learned",
      }),
    )
    const vaultSearchFn = async () =>
      ({ ok: false, degraded: true, reason: "vault not running in this test" }) as const
    const vaultHealthFn = async () =>
      ({ ok: false, degraded: true, reason: "vault not running in this test" }) as const

    const turn = await runNexTurn(
      { text: "what is the operator callsign", privacy: "local-only" },
      {
        pool,
        vaultSearchFn: vaultSearchFn as never,
        vaultHealthFn: vaultHealthFn as never,
        probe: hooks(dir, ["qwen2.5:0.5b"]),
        modelClient: testDoubleModelClient("callsign from context"),
        env: { COMPUTE_FABRIC_DATA_DIR: dir, NEX_DATA_DIR: path.join(dir, "nex") },
      },
    )
    expect(turn.routeClass).toBe("private")
    expect(turn.route?.outcome).toBe("routed_local")
    expect(turn.model.name).toBe("qwen2.5:0.5b")
    expect(turn.reply).toMatch(/callsign from context/)
    expect(turn.reply).toMatch(/qwen2\.5:0\.5b/)
    const brain = turn.context.sources.find((s) => s.id === "brain-hemisphere")
    const vault = turn.context.sources.find((s) => s.id === "ghostlight-vault")
    expect(brain?.available).toBe(true)
    expect(brain?.excerpts.some((e) => e.text.includes("s3v3n"))).toBe(true)
    expect(vault?.available).toBe(false)
    expect(vault?.note).toMatch(/vault not running/)
    expect(turn.provenance.routeRequestId).toBeTruthy()
    expect(turn.provenance.transport).toBe("ollama")
    const stored = listNexTurns(10, { NEX_DATA_DIR: path.join(dir, "nex") })
    expect(stored).toHaveLength(1)
    expect(stored[0].id).toBe(turn.id)
  })

  it("routes a VISION turn to a present moondream2 model and passes images to the client", async () => {
    let sawImages = false
    const client: NexModelClient = {
      async complete(req) {
        sawImages = Boolean(req.images?.length || req.messages.some((m) => m.images?.length))
        return { ok: true, text: "a test image", model: req.model, error: null, latencyMs: 2 }
      },
    }
    const turn = await runNexTurn(
      { text: "describe this", images: ["aaa"], privacy: "local-only" },
      {
        probe: hooks(dir, ["qwen2.5:0.5b", "moondream2"]),
        modelClient: client,
        env: { COMPUTE_FABRIC_DATA_DIR: dir, NEX_DATA_DIR: path.join(dir, "nex") },
        vaultHealthFn: async () => ({ ok: false, degraded: true, reason: "unset" }) as never,
      },
    )
    expect(turn.routeClass).toBe("vision")
    expect(turn.route?.outcome).toBe("routed_local")
    expect(turn.model.name).toMatch(/moondream2/)
    expect(turn.reply).toBe("a test image")
    expect(sawImages).toBe(true)
  })

  it("denies a destructive tool mid-turn without Commander approval and still completes a local reply", async () => {
    const turn = await runNexTurn(
      { text: "hello", tools: ["purge_context"], commanderApproved: false, privacy: "local-only" },
      {
        probe: hooks(dir, ["qwen2.5:0.5b"]),
        modelClient: testDoubleModelClient("ok"),
        env: { COMPUTE_FABRIC_DATA_DIR: dir, NEX_DATA_DIR: path.join(dir, "nex") },
        vaultHealthFn: async () => ({ ok: false, degraded: true, reason: "unset" }) as never,
      },
    )
    expect(turn.tools[0]?.status).toBe("denied")
    expect(turn.tools[0]?.detail).toMatch(/Commander approval/)
    expect(turn.reply).toMatch(/^ok/)
  })
})
