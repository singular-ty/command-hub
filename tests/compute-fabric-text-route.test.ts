/** Text/code routes must not land on a vision model when a text model is present (seen live: moondream2). */
import { describe, expect, it } from "vitest"
import { LOCAL_NODE_ID } from "@/lib/compute-fabric/nodes"
import { pickLocalModel } from "@/lib/compute-fabric/policy"
import { inferCapabilities } from "@/lib/compute-fabric/models"
import type { ModelRecord } from "@/lib/compute-fabric/types"

const rec = (name: string): ModelRecord => ({
  id: `present:${LOCAL_NODE_ID}:ollama:${name}`,
  name,
  capabilities: inferCapabilities(name),
  presence: "present",
  available: true,
  runtime: "ollama",
  nodeId: LOCAL_NODE_ID,
  baseUrl: "http://127.0.0.1:11434",
  source: "probed",
})

describe("local text routing prefers text-only models", () => {
  // the exact model list probed on the build box, in Ollama's order
  const models = [rec("moondream2:latest"), rec("nomic-embed-text:latest"), rec("qwen2.5:0.5b")]
  it("text → qwen2.5, not the vision model listed first", () => {
    expect(pickLocalModel(models, "text")?.name).toBe("qwen2.5:0.5b")
  })
  it("vision → moondream2", () => {
    expect(pickLocalModel(models, "vision")?.name).toBe("moondream2:latest")
  })
  it("falls back to a vision-capable model for text when it is the only text-capable one", () => {
    expect(pickLocalModel([rec("moondream2:latest")], "text")?.name).toBe("moondream2:latest")
  })
  it("an explicit preference still wins", () => {
    expect(pickLocalModel(models, "text", "moondream2")?.name).toBe("moondream2:latest")
  })
})
