import { afterEach, describe, expect, it } from "vitest"
import { externalDropConfig } from "@/lib/black-aurora/external-drop"

const saved = { url: process.env.DROP_URL, token: process.env.DROP_ADMIN_TOKEN }

afterEach(() => {
  process.env.DROP_URL = saved.url
  process.env.DROP_ADMIN_TOKEN = saved.token
  if (saved.url === undefined) delete process.env.DROP_URL
  if (saved.token === undefined) delete process.env.DROP_ADMIN_TOKEN
})

describe("external drop config", () => {
  it("fails closed without DROP_URL / DROP_ADMIN_TOKEN", () => {
    delete process.env.DROP_URL
    delete process.env.DROP_ADMIN_TOKEN
    expect(externalDropConfig().ok).toBe(false)
  })
  it("refuses a non-https drop URL", () => {
    process.env.DROP_URL = "http://black-aurora-drop.vercel.app"
    process.env.DROP_ADMIN_TOKEN = "x".repeat(64)
    const c = externalDropConfig()
    expect(c.ok).toBe(false)
  })
  it("refuses a short admin token", () => {
    process.env.DROP_URL = "https://black-aurora-drop.vercel.app"
    process.env.DROP_ADMIN_TOKEN = "short"
    expect(externalDropConfig().ok).toBe(false)
  })
  it("accepts https + strong token and strips the trailing slash", () => {
    process.env.DROP_URL = "https://black-aurora-drop.vercel.app/"
    process.env.DROP_ADMIN_TOKEN = "x".repeat(64)
    const c = externalDropConfig()
    expect(c.ok && c.url).toBe("https://black-aurora-drop.vercel.app")
  })
})
