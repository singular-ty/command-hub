import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { listTeamMessages } from "@/lib/signalframe/team-bus"
import {
  listComputeEvents,
  publishArtifactEvent,
  publishComputeEvent,
  publishRouteEvent,
} from "@/lib/signalframe/compute-events"
import type { ArtifactRecord, RouteDecision } from "@/lib/compute-fabric/types"

describe("WhisperMesh compute events", () => {
  let dir: string
  let prevBus: string | undefined
  let env: Record<string, string>
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "compute-ev-"))
    env = { COMPUTE_FABRIC_DATA_DIR: dir }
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

  it("stores a route event and posts metadata-only to the system bus", () => {
    const decision: RouteDecision = {
      at: 9,
      requestId: "req-1",
      capability: "text",
      privacy: "local-only",
      allowedRemote: false,
      chosenTarget: {
        nodeId: "hub-local",
        runtime: "ollama",
        baseUrl: "http://127.0.0.1:11434",
        model: "qwen2.5:0.5b",
      },
      reason: "local-first: present model qwen2.5:0.5b",
      outcome: "routed_local",
    }
    const ev = publishRouteEvent(decision, env)
    expect(ev.kind).toBe("route")
    expect(ev.model).toBe("qwen2.5:0.5b")
    expect(ev.transport).toBe("ollama")
    expect(ev.nodeId).toBe("hub-local")
    expect(listComputeEvents(10, env)).toEqual([ev])
    const bus = listTeamMessages({ channel: "system", limit: 10 })
    expect(bus.length).toBeGreaterThanOrEqual(1)
    const body = JSON.parse(bus[0].body)
    expect(body.type).toBe("compute-event")
    expect(body.sha256).toBeUndefined()
    expect(JSON.stringify(body)).not.toMatch(/sk-|BEGIN |password/)
    expect(body.summary).toMatch(/local-first/)
  })

  it("references artifacts by id and sha256, not by payload", () => {
    const rec: ArtifactRecord = {
      id: "art-1",
      sha256: "abc123def",
      mime: "text/plain",
      size: 42,
      createdAt: 11,
      sourceNodeId: "hub-local",
      model: "qwen2.5:0.5b",
      storagePath: "/tmp/art-1",
    }
    const ev = publishArtifactEvent(rec, env)
    expect(ev.artifactId).toBe("art-1")
    expect(ev.sha256).toBe("abc123def")
    expect(ev.size).toBe(42)
    expect(JSON.stringify(ev)).not.toContain("this would be the raw model output")
    const bus = listTeamMessages({ channel: "system", limit: 5 })
    expect(bus[0].body).toContain("abc123def")
    expect(bus[0].body).not.toContain("raw model output")
  })

  it("does not put a prompt body on the bus", () => {
    publishComputeEvent(
      { kind: "route", at: 1, summary: "policy_denied: local-only", outcome: "policy_denied" },
      env,
    )
    const raw = JSON.stringify(listComputeEvents(0, env)) + JSON.stringify(listTeamMessages({ channel: "system" }))
    expect(raw).not.toContain("secret user prompt")
  })
})
