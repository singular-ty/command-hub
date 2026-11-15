import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getArtifact, listArtifacts, readArtifactBytes, recordArtifact, sha256Bytes } from "@/lib/compute-fabric/artifacts"
import { LOCAL_NODE_ID } from "@/lib/compute-fabric/nodes"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"

describe("artifact provenance", () => {
  let dir: string
  let env: Record<string, string>
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fabric-art-"))
    env = { COMPUTE_FABRIC_DATA_DIR: dir }
    setFabricDataDirForTests(dir)
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it("stores source node, model, timestamp, and SHA-256 of the bytes", () => {
    const body = "model output for provenance test"
    const rec = recordArtifact(
      {
        content: body,
        mime: "text/plain",
        sourceNodeId: LOCAL_NODE_ID,
        model: "qwen2.5:0.5b",
        label: "route-output",
        id: "art-1",
        createdAt: 1_700_000_000_000,
      },
      env,
    )
    expect(rec.id).toBe("art-1")
    expect(rec.sourceNodeId).toBe(LOCAL_NODE_ID)
    expect(rec.model).toBe("qwen2.5:0.5b")
    expect(rec.createdAt).toBe(1_700_000_000_000)
    expect(rec.size).toBe(Buffer.byteLength(body))
    expect(rec.mime).toBe("text/plain")
    expect(rec.sha256).toBe(createHash("sha256").update(body).digest("hex"))
    expect(rec.sha256).toBe(sha256Bytes(Buffer.from(body)))
    expect(readArtifactBytes("art-1", env)?.toString("utf8")).toBe(body)
    expect(getArtifact("art-1", env)).toEqual(rec)
    expect(listArtifacts(10, env)).toEqual([rec])
  })

  it("keeps a distinct id even when two artifacts share a hash", () => {
    const a = recordArtifact({ content: "same", mime: "text/plain", sourceNodeId: LOCAL_NODE_ID, id: "a" }, env)
    const b = recordArtifact({ content: "same", mime: "text/plain", sourceNodeId: "phone-termux", model: "qwen2.5:0.5b", id: "b" }, env)
    expect(a.sha256).toBe(b.sha256)
    expect(a.id).not.toBe(b.id)
    expect(listArtifacts(0, env)).toHaveLength(2)
    expect(b.sourceNodeId).toBe("phone-termux")
  })
})
