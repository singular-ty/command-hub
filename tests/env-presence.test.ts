import { describe, it, expect } from "vitest"
import { envPresence, ENV_PRESENCE_ALLOWLIST } from "@/lib/system/env-presence"
import { GET } from "@/app/api/system/env-presence/route"
import { useTestHubToken } from "./helpers/hub-auth"

describe("GET /api/system/env-presence", () => {
  it("reports booleans for the allowlist only, never values", async () => {
    const p = envPresence({ XAI_API_KEY: "secret-value-xyz", GROQ_API_KEY: "", UNRELATED: "x" } as unknown as NodeJS.ProcessEnv)
    expect(p.XAI_API_KEY).toBe(true)
    expect(p.GROQ_API_KEY).toBe(false)
    expect(Object.keys(p).sort()).toEqual([...ENV_PRESENCE_ALLOWLIST].sort())
    expect(JSON.stringify(p)).not.toContain("secret-value-xyz")
  })
  it("route body contains no env values", async () => {
    process.env.XAI_API_KEY = "route-secret-abc"
    const res = await GET(new Request("http://hub.local/api/system/env-presence", { headers: useTestHubToken() }))
    const text = await res.text()
    expect(text).not.toContain("route-secret-abc")
    expect(JSON.parse(text).present.XAI_API_KEY).toBe(true)
    delete process.env.XAI_API_KEY
  })
})
