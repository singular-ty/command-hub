import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { attachRouteToJob, submitFabricJob } from "@/lib/compute-fabric/jobs"
import { decideRoute } from "@/lib/compute-fabric/policy"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"

const runpodMissing = {
  configured: false,
  status: "not_configured" as const,
  endpointSet: false,
  apiKeyPresent: false,
  endpointEnv: null,
  apiKeyEnv: null,
  baseUrl: null,
  note: "not configured",
}

describe("job schema", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fabric-jobs-"))
    setFabricDataDirForTests(dir)
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it("defaults privacy to local-only and stores artifact references as inputs", () => {
    const env = { COMPUTE_FABRIC_DATA_DIR: dir }
    const job = submitFabricJob(
      { id: "job-art", inputs: [{ artifactId: "art-1", sha256: "abc" }], type: "analyze" },
      env,
    )
    expect(job.privacy).toBe("local-only")
    expect(job.inputs).toEqual([{ artifactId: "art-1", sha256: "abc" }])
    expect(job.provenance).toEqual({ sourceNodeId: null, model: null, routeRequestId: null, decidedAt: null })
  })

  it("records provenance from the route decision and does not invent a remote target", async () => {
    const env = { COMPUTE_FABRIC_DATA_DIR: dir }
    const job = submitFabricJob({ id: "job-2", privacy: "remote-ok", capability: "vision" }, env)
    const route = await decideRoute({ privacy: "remote-ok", capability: "vision", requestId: "req-9" }, [], runpodMissing, 42)
    const updated = attachRouteToJob(job.id, route, "failed", env)
    expect(route.outcome).toBe("not_configured")
    expect(updated?.status).toBe("failed")
    expect(updated?.provenance).toEqual({
      sourceNodeId: null,
      model: null,
      routeRequestId: "req-9",
      decidedAt: 42,
    })
  })
})
