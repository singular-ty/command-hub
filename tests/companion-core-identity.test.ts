/**
 * Companion Core — identity (two layers + provenance), modes, learned memory with provenance, single model transport.
 * Real files on disk, real SQLite; no mocks.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { afterAll, describe, expect, it } from "vitest"

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ccid-"))
const STATE = path.join(TMP, "state")
process.env.COMPANION_STATE_DIR = STATE
process.env.COMPANION_CORE_DATA_DIR = path.join(TMP, "core")
process.env.AUDIT_LOG_DIR = path.join(TMP, "audit")
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }))

const ROOT = process.cwd()
const DEFAULTS = ["identity.yaml", "SOUL.md", "USER.md", "MEMORY.md", "METHODOLOGY.md"].map((f) => path.join(ROOT, "companion", f))

describe("identity: shipped defaults + operator layer, with provenance", () => {
  it("loads neutral defaults with per-field provenance; no lineage seeding, no greeting template", async () => {
    const { loadIdentity } = await import("@/lib/companion-core/identity/loader")
    const id = loadIdentity()
    expect(id.fields.name.value).toBe("Companion")
    expect(id.fields.name.layer).toBe("default")
    expect(id.fields.name.source).toBe("shipped-default")
    expect(id.fields.operator_name.value).toBeNull()
    expect(id.fields.methodology_modes.value).toEqual(["conversation", "engineering", "research", "exploration", "symbolic", "collaboration", "verification"])
    for (const f of DEFAULTS) {
      const t = fs.readFileSync(f, "utf8").replaceAll("HOLD_VYRNA_UNSYNC", "") // the hold marker itself is allowed
      expect(t).not.toMatch(/vyrna/i)
      expect(t).not.toMatch(/Hello! I am|I'm here to assist you|I am your AI twin|You are the operator's AI twin/i)
    }
    expect(Object.values(id.docs).every((d) => d.layer === "default" && d.sha256.length === 64)).toBe(true)
  })

  it("operator edits on the state volume win field-by-field and file-by-file; shipped defaults stay untouched", async () => {
    const { loadIdentity, identityPrompt } = await import("@/lib/companion-core/identity/loader")
    const before = DEFAULTS.map((f) => fs.readFileSync(f, "utf8"))
    fs.mkdirSync(path.join(STATE, "identity"), { recursive: true })
    fs.writeFileSync(path.join(STATE, "identity", "identity.yaml"), "display_name:\n  value: Nexus\n  source: operator edit (test)\n  updated_by: operator\n  updated_at: 2026-11-29\n")
    fs.writeFileSync(path.join(STATE, "identity", "SOUL.md"), "# SOUL\n- Prefer diagrams when explaining architecture.\n")
    const id = loadIdentity()
    expect(id.fields.display_name).toMatchObject({ value: "Nexus", layer: "operator", updated_by: "operator" })
    expect(id.fields.name).toMatchObject({ value: "Companion", layer: "default" })
    expect(id.docs["SOUL.md"].layer).toBe("operator")
    expect(id.docs["USER.md"].layer).toBe("default")
    const p = identityPrompt(id)
    expect(p.text).toContain("You are Nexus")
    expect(p.text).toContain("Prefer diagrams")
    expect(DEFAULTS.map((f) => fs.readFileSync(f, "utf8"))).toEqual(before)
    fs.rmSync(path.join(STATE, "identity"), { recursive: true })
  })

  it("modes: combinable, unknown names dropped, only the selected METHODOLOGY sections enter the prompt", async () => {
    const { loadIdentity, identityPrompt, parseModes } = await import("@/lib/companion-core/identity/loader")
    expect(parseModes("engineering+verification")).toEqual(["engineering", "verification"])
    expect(parseModes(["research", "root", "exploration"])).toEqual(["research", "exploration"])
    const p = identityPrompt(loadIdentity(), { mode: "engineering+verification" })
    expect(p.modes).toEqual(["engineering", "verification"])
    expect(p.text).toContain("## engineering")
    expect(p.text).toContain("## verification")
    expect(p.text).not.toContain("## symbolic")
    expect(p.text).toMatch(/permissions are enforced by the hub/)
    expect(identityPrompt(loadIdentity()).modes).toEqual(["conversation"])
  })

  it("modes confer no permissions: the policy request carries no mode, and a write outside a designated workspace is denied", async () => {
    const { authorize } = await import("@/lib/companion-core/policy/engine")
    const src = fs.readFileSync(path.join(ROOT, "lib/companion-core/policy/engine.ts"), "utf8")
    const reqIface = src.slice(src.indexOf("export interface PolicyRequest"), src.indexOf("}", src.indexOf("export interface PolicyRequest")))
    expect(reqIface).not.toMatch(/mode/i)
    const d = await authorize({ tool: "workspace.write_file", risk: "write", args: { path: "x" }, workspace: TMP, actor: "companion", taskId: "t" }, { ...process.env, COMPANION_CORE_WORKSPACES: "" })
    expect(d.decision).toBe("deny")
  })

  it("the companion cannot edit its identity: identity paths are privileged for file tools and shell, and the state volume is never a workspace", async () => {
    const { touchesAuthz, isDesignated } = await import("@/lib/companion-core/policy/engine")
    const { classifyCommand } = await import("@/lib/companion-core/tools/terminal")
    for (const f of ["companion/identity.yaml", "companion/SOUL.md", "companion/METHODOLOGY.md", "lib/companion-core/identity/loader.ts"]) expect(touchesAuthz(f)).toBe(true)
    expect(classifyCommand("sed -i 's/a/b/' companion/SOUL.md")).toBe("privileged")
    expect(classifyCommand(`echo x >> ${STATE}/identity/SOUL.md`)).toBe("privileged")
    expect(classifyCommand("npm test")).toBe("exec")
    fs.mkdirSync(STATE, { recursive: true })
    expect(isDesignated(STATE, { ...process.env, COMPANION_CORE_WORKSPACES: STATE })).toBe(false)
    expect(isDesignated(TMP, { ...process.env, COMPANION_CORE_WORKSPACES: TMP })).toBe(false) // contains the explicit state dir
  })

  it("CAPABILITIES.md is generated from the live registry", async () => {
    const { identityStatus } = await import("@/lib/companion-core")
    const s = identityStatus()
    expect(s.capabilities.layer).toBe("generated")
    expect(s.capabilities.text).toContain("`workspace.apply_patch` [write]")
    expect(s.capabilities.text).toContain("`memory.remember` [memory]")
    expect(s.docs.map((d) => d.name)).toEqual(["SOUL.md", "USER.md", "MEMORY.md", "METHODOLOGY.md"])
  })

  it("legacy /companion persona is built from the identity files (no hardcoded personality string)", async () => {
    const mod = await import("@/lib/companion-ai/persona")
    expect("PERSONA_DIRECTIVES" in mod).toBe(false)
    const p = mod.personaDirectives()
    expect(p).toContain("You are Companion")
    expect(p).toContain("companion-action")
    expect(p).not.toMatch(/AI twin|zero-point witness/i)
  })
})

describe("learned memory: provenance, task-relevant recall, inspector ops", () => {
  it("stores source/writer/time, dedups, recalls with provenance, skips phatic turns, corrects and forgets", async () => {
    const { MemoryStore, fmtProvenance } = await import("@/lib/companion-core/store/memory")
    const m = new MemoryStore(path.join(TMP, "mem"))
    const a = m.remember({ text: "The dev instance runs on port 3200 bound to 127.0.0.1.", kind: "engineering", source: "task:t1", writer: "companion" })
    expect(a).toMatchObject({ kind: "engineering", source: "task:t1", writer: "companion", duplicate: false })
    expect(m.remember({ text: "the dev instance runs on port 3200 bound to 127.0.0.1.", source: "task:t2", writer: "companion" }).duplicate).toBe(true)
    m.remember({ text: "Operator prefers concise answers.", kind: "preference", source: "operator via memory inspector", writer: "operator" })
    expect(m.recall("Hello")).toEqual([])
    expect(m.recall("thanks, good morning")).toEqual([])
    const hits = m.recall("which port does the dev instance use?")
    expect(hits[0].id).toBe(a.id)
    expect(fmtProvenance(hits[0])).toMatch(/source=task:t1 · writer=companion · 20\d\d-/)
    const c = m.correct(a.id, "The dev instance runs on port 3200 (127.0.0.1 only).")!
    expect(c.writer).toBe("operator")
    expect(c.source).toContain(`correction of ${a.id}`)
    expect(m.list().map((x) => x.id)).not.toContain(a.id)
    expect(m.list(100, true).find((x) => x.id === a.id)?.status).toBe("forgotten")
    expect(m.forget(c.id)).toBe(true)
    m.close()
  })
})

describe("single model transport (no new direct model calls)", () => {
  it("only lib/companion-core/model/ollama.ts talks to a model API; the runtime resolves its adapter through model/transport.ts", () => {
    const out = execFileSync("grep", ["-rlE", "/api/(chat|generate|embed|embeddings)\\b|/v1/chat/completions", path.join(ROOT, "lib/companion-core")], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((f) => path.relative(ROOT, f))
      .filter((f) => !f.endsWith("model/transport.ts"))
    expect(out).toEqual(["lib/companion-core/model/ollama.ts"])
    const idx = fs.readFileSync(path.join(ROOT, "lib/companion-core/index.ts"), "utf8")
    expect(idx).toContain("resolveModelAdapter()")
    expect(idx).not.toMatch(/new OllamaAdapter\(/)
  })
})
