/**
 * Live VISION check against this box's local Ollama moondream2.
 * Skips if the model is not installed. This is not a test double.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { listNodes } from "@/lib/compute-fabric/nodes"
import { modelsFromNodes } from "@/lib/compute-fabric/models"
import { ghostRelayRoute } from "@/lib/ghostrelay"
import { createOllamaModelClient, runNexTurn } from "@/lib/nex"

const FIXTURE = path.join(__dirname, "fixtures", "vision-red-square-blue-bar.png")
const OLLAMA = process.env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434"

async function tags(): Promise<string[]> {
  try {
    const r = await fetch(`${OLLAMA}/api/tags`)
    if (!r.ok) return []
    const body = (await r.json()) as { models?: { name?: string }[] }
    return (body.models || []).map((m) => m.name || "").filter(Boolean)
  } catch {
    return []
  }
}

describe("live moondream2 VISION on this box", () => {
  let dir: string
  let prevBus: string | undefined
  let installed = false

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "vision-live-"))
    setFabricDataDirForTests(dir)
    prevBus = process.env.S3V3N_TEAM_BUS_DIR
    process.env.S3V3N_TEAM_BUS_DIR = path.join(dir, "team-bus")
    const names = await tags()
    installed = names.some((n) => /moondream2/.test(n))
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    if (prevBus === undefined) delete process.env.S3V3N_TEAM_BUS_DIR
    else process.env.S3V3N_TEAM_BUS_DIR = prevBus
    rmSync(dir, { recursive: true, force: true })
  })

  it("marks moondream2 present and available with vision capability", async () => {
    if (!installed) return expect.soft(installed).toBe(true)
    const nodes = await listNodes()
    const models = modelsFromNodes(nodes)
    const hit = models.find((m) => /moondream2/.test(m.name) && m.presence === "present")
    expect(hit).toBeDefined()
    expect(hit?.available).toBe(true)
    expect(hit?.capabilities).toContain("vision")
    expect(hit?.runtime).toBe("ollama")
    expect(hit?.nodeId).toBe("hub-local")
  })

  it("GhostRelay VISION routes to the present moondream2 and a real description is returned", async () => {
    if (!installed) return expect.soft(installed).toBe(true)
    const { decision } = await ghostRelayRoute({
      privacy: "local-only",
      routeClass: "vision",
      capability: "vision",
    })
    expect(decision.outcome).toBe("routed_local")
    expect(decision.chosenTarget?.model).toMatch(/moondream2/)
    expect(decision.chosenTarget?.runtime).toBe("ollama")

    const png = readFileSync(FIXTURE)
    const b64 = png.toString("base64")
    const env = { COMPUTE_FABRIC_DATA_DIR: dir, NEX_DATA_DIR: path.join(dir, "nex") }
    const turn = await runNexTurn(
      {
        text: "Describe this image in one sentence. Name the colors and shapes you see.",
        images: [b64],
        privacy: "local-only",
        routeClass: "vision",
      },
      {
        env,
        modelClient: createOllamaModelClient({ timeoutMs: 180_000 }),
        vaultHealthFn: async () => ({ ok: false, degraded: true, reason: "not required for this live vision check" }) as never,
      },
    )
    expect(turn.routeClass).toBe("vision")
    expect(turn.route?.outcome).toBe("routed_local")
    expect(turn.model.name).toMatch(/moondream2/)
    expect(turn.error).toBeNull()
    expect(turn.reply && turn.reply.trim().length).toBeGreaterThan(8)
    expect(turn.reply!.toLowerCase()).toMatch(/red|blue|white/)
    // Record the measured sentence for the test report / TEST_MATRIX.
    // eslint-disable-next-line no-console
    console.log("LIVE_VISION_DESCRIPTION:", turn.reply)
  }, 180_000)
})
