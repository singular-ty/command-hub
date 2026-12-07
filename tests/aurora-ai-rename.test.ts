import { describe, expect, it } from "vitest"
import { PERSONAS, isPersonaId, resolvePersonaId } from "@/lib/engines/personas"
import { listCharacterPacks, resolveCharacterPackId } from "@/lib/venice/characters"
import { IA_SECTIONS } from "@/lib/aurora/ia"

describe("AURORA AI rename map (t1778u)", () => {
  it("keeps stable persona ids and maps old names as aliases", () => {
    const expected: Record<string, string> = {
      axios: "AXIOS — Eye of Truth",
      heimdall: "Heimdall",
      ghostlight: "OBSIDIAN WARDEN",
      echonexus: "OMEGA FORGE",
      nova_prime: "OMEGA SENTINEL",
      shadowvox: "OBSIDIAN CADENCE",
      ob1: "OMEGA HELM",
    }
    for (const [id, name] of Object.entries(expected)) {
      expect(isPersonaId(id)).toBe(true)
      expect(PERSONAS[id as keyof typeof PERSONAS].name).toBe(name)
      expect(resolvePersonaId(id)).toBe(id)
    }
    expect(resolvePersonaId("Nova Prime")).toBe("nova_prime")
    expect(resolvePersonaId("Shadowvox")).toBe("shadowvox")
    expect(resolvePersonaId("OB-1")).toBe("ob1")
    expect(resolvePersonaId("Ghostlight")).toBe("ghostlight")
    expect(resolvePersonaId("Ghostlight — recall & search")).toBe("ghostlight")
    expect(resolvePersonaId("EchoNexus — synthesis")).toBe("echonexus")
    expect(resolvePersonaId("EchoNexus")).toBe("echonexus")
    expect(resolvePersonaId("VEDIC AXIOS")).toBe("axios")
    expect(resolvePersonaId("Axios (Vedic)")).toBe("axios")
    expect(resolvePersonaId("Heimdallr")).toBe("heimdall")
    expect(resolvePersonaId("HOFUD")).toBe("heimdall")
  })

  it("does not adopt Axiom and does not resolve reject-aliases", () => {
    expect(resolvePersonaId("Axiom")).toBeNull()
    expect(PERSONAS.axios.rejectAliases).toContain("Axiom")
    expect(PERSONAS.axios.role).toMatch(/not Axiom/)
    expect(PERSONAS.axios.role).toMatch(/vesica/i)
    expect(PERSONAS.axios.name).not.toMatch(/vesica/i)
  })

  it("does not rename Shadow Reclamation to Veil", () => {
    expect(PERSONAS.axios.role).not.toMatch(/Shadow Veil/)
    expect(PERSONAS.heimdall.role).not.toMatch(/Shadow Veil/)
  })

  it("resolves Venice packs by old names and rejects Axiom", () => {
    expect(resolveCharacterPackId("axios-vedic")).toBe("axios-vedic")
    expect(resolveCharacterPackId("VEDIC AXIOS")).toBe("axios-vedic")
    expect(resolveCharacterPackId("AXIOS — Eye of Truth")).toBe("axios-vedic")
    expect(resolveCharacterPackId("Axiom")).toBeNull()
    expect(resolveCharacterPackId("Ghostlight Core")).toBe("ghostlight")
    expect(resolveCharacterPackId("OBSIDIAN WARDEN")).toBe("ghostlight")
    expect(resolveCharacterPackId("Operator Twin (retrieval)")).toBe("twin")
    expect(resolveCharacterPackId("OBSIDIAN TWIN")).toBe("twin")
    expect(resolveCharacterPackId("Heimdallr / HOFUD")).toBe("heimdallr")
    const axios = listCharacterPacks().find((p) => p.id === "axios-vedic")
    expect(axios?.name).toBe("AXIOS — Eye of Truth")
    expect(axios?.reject_aliases).toContain("Axiom")
  })

  it("uses the approved IA display titles and keeps Ghostlight Vault", () => {
    const titles = IA_SECTIONS.flatMap((s) => s.links.map((l) => [l.title, l.href] as const))
    const want: Record<string, string> = {
      "/ai/engines": "OMEGA OPS",
      "/ai/companion": "EchoNexus",
      "/ai/assistant": "OBSIDIAN TWIN",
      "/ai/echonexus": "EchoNexus Prime 42",
      "/ai/skills": "EchoNexus Signal Lock",
      "/ai/triadic": "OMEGA SYSTEM",
      "/ai/nex": "OMEGA ENVOY",
      "/dev/operator": "OMEGA BENCH",
      "/vault": "Ghostlight Vault",
    }
    for (const [href, title] of Object.entries(want)) {
      expect(titles).toContainEqual([title, href])
    }
    expect(titles.some(([, href]) => href === "/vault" && titles.find(([t, h]) => h === "/vault")?.[0] === "Ghostlight Vault")).toBe(true)
    expect(titles.map(([t]) => t)).not.toContain("OBSIDIAN VAULT")
    expect(titles.map(([t]) => t)).not.toContain("Companion AI")
    expect(titles.map(([t]) => t)).not.toContain("NEX Agent")
  })
})
