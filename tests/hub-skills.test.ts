import { afterAll, describe, expect, it } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "hub-skills-"))
process.env.HUB_DATA_DIR = TMP

import { activeSkillBlock, getSkill, getSkillMode, listSkills, setSkillMode, skillTriggers } from "@/lib/hub-skills/registry"

const ROOT = path.resolve(__dirname, "..")
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }))

describe("echonexus-signal-lock skill pack", () => {
  const dir = path.join(ROOT, "hub-skills", "echonexus-signal-lock")
  it("installed verbatim by the committed installer", () => {
    for (const f of ["SKILL.md", "CHANGELOG.md", "evals/evals.json", "evals/triggers.json"]) expect(fs.existsSync(path.join(dir, f))).toBe(true)
    const installerA = fs.readFileSync(path.join(ROOT, "hub-skills", "_installers", "install_echonexus_skill.sh"), "utf8")
    const installerB = fs.readFileSync(path.join(ROOT, "scripts", "skills", "install_echonexus_skill.sh"), "utf8")
    expect(installerA).toBe(installerB)
    const installer = installerA
    const skillMd = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8")
    const embedded = /cat > "\$\{TARGET_DIR\}\/SKILL\.md" << 'EOF'\n([\s\S]*?)\nEOF\n/.exec(installer)![1]
    expect(skillMd).toBe(embedded + "\n")
  })
  it("loads with provenance tags", () => {
    const s = getSkill("echonexus-signal-lock")!
    expect(s).toBeTruthy()
    expect(getSkill("echonexus-signal-lock")?.id).toBe("echonexus-signal-lock")
    expect(s.id).toBe("echonexus-signal-lock")
    expect(s.name).toBe("echonexus-signal-lock")
    expect(s.packDir).toBe("echonexus-signal-lock")
    expect(s.packDir).toBe("echonexus-signal-lock")
    expect(s.provenance.origin).toBe("USER/Grok-ORIGINATED")
    expect(s.provenance.status).toBe("IMPLEMENTED")
    expect(s.provenance.tokenSavings).toMatch(/UNVERIFIED/)
    expect(s.body.startsWith("# Echonexus Signal Lock")).toBe(true)
  })
  it("matches every case in evals/triggers.json", () => {
    const s = getSkill("echonexus-signal-lock")!
    expect(s.triggerCases.length).toBeGreaterThan(0)
    for (const c of s.triggerCases) {
      expect([c.input, skillTriggers(s.id, c.input)]).toEqual([c.input, c.should_trigger])
      expect(skillTriggers("echonexus-signal-lock", c.input)).toBe(c.should_trigger)
    }
  })
  it("is off by default and injects the SKILL.md body only when on", () => {
    expect(getSkillMode("echonexus-signal-lock")).toBe("off")
    expect(getSkillMode("echonexus-signal-lock")).toBe("off")
    expect(activeSkillBlock("process this in Echonexus signal mode").applied).toEqual([])
    expect(setSkillMode("echonexus-signal-lock", "auto").ok).toBe(true)
    expect(getSkillMode("echonexus-signal-lock")).toBe("auto")
    expect(activeSkillBlock("What is the capital of France?").applied).toEqual([])
    const on = activeSkillBlock("process this in Echonexus signal mode")
    expect(on.applied).toEqual(["echonexus-signal-lock"])
    expect(on.block).toContain(getSkill("echonexus-signal-lock")!.body)
    expect(setSkillMode("echonexus-signal-lock", "always").ok).toBe(true)
    expect(activeSkillBlock("hello").applied).toEqual(["echonexus-signal-lock"])
    expect(setSkillMode("nope", "always").ok).toBe(false)
    setSkillMode("echonexus-signal-lock", "off")
    expect(listSkills().length).toBeGreaterThan(0)
  })
})
