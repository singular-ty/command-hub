/**
 * ECHONEXUS COMPANION CORE — runtime tests. Real execution only: real temp git workspaces, real child processes,
 * real SQLite files, real hub loaders. The "real model" block calls a local Ollama when one is reachable
 * (COMPANION_CORE_TEST_MODEL, default: first installed model with the `tools` capability); otherwise it is skipped
 * and labelled as needing the G18. No mocked tool results anywhere.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { DatabaseSync } from "node:sqlite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ccore-"))
const WS = path.join(TMP, "ws")
const OUTSIDE = path.join(TMP, "outside")
const DATA = path.join(TMP, "data")
process.env.COMPANION_CORE_DATA_DIR = DATA
process.env.AUDIT_LOG_DIR = path.join(TMP, "audit")
process.env.COMPANION_CORE_WORKSPACES = WS

const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=Core Test", "-c", "user.email=core@test.invalid", ...a], { cwd: WS, encoding: "utf8" })

beforeAll(() => {
  fs.mkdirSync(WS, { recursive: true })
  fs.mkdirSync(OUTSIDE, { recursive: true })
  fs.writeFileSync(path.join(OUTSIDE, "secret.txt"), "outside\n")
  fs.writeFileSync(path.join(WS, "math.mjs"), "export function add(a, b) {\n  return a - b\n}\n")
  fs.writeFileSync(path.join(WS, "math.test.mjs"), 'import { test } from "node:test"\nimport assert from "node:assert"\nimport { add } from "./math.mjs"\ntest("add", () => assert.strictEqual(add(2, 3), 5))\n')
  fs.writeFileSync(path.join(WS, "package.json"), JSON.stringify({ name: "ws", private: true, type: "module", scripts: { test: "node --test", lint: "node -e \"console.log('lint ok')\"", deploy: "bash deploy.sh" } }))
  fs.writeFileSync(path.join(WS, ".env"), "HUB_API_TOKEN=should-never-be-read\n")
  fs.symlinkSync(OUTSIDE, path.join(WS, "escape"))
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: WS })
  fs.writeFileSync(path.join(WS, ".gitignore"), ".env\nescape\n")
  git("add", "-A")
  git("commit", "-qm", "init")
})
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }))

async function core() {
  const m = await import("@/lib/companion-core")
  return { m, deps: m.companionCore() }
}
async function call(name: string, args: Record<string, unknown> = {}, workspace: string | null = WS) {
  const { m, deps } = await core()
  const cid = deps.store.createConversation("t")
  const tid = deps.store.createTask(cid, name, "none")
  return m.invokeTool(deps, { id: "x", name, arguments: args }, { conversationId: cid, taskId: tid, workspace, actor: "test", signal: new AbortController().signal })
}

describe("registry + schemas", () => {
  it("registers every tool with an object schema and namespaced name; includes the six PR #7 tools and tools.discover", async () => {
    const { deps } = await core()
    const names = deps.registry.list().map((t) => t.name)
    for (const n of ["docs.status", "marketplace.status", "phone.status", "voice.status", "bridge.status", "models.status", "tools.discover", "workspace.apply_patch", "terminal.run_workspace_command", "database.query_readonly", "commandhub.get_current_context", "knowledge.search", "wsl.run_workspace_command", "windows.run_workspace_command"]) expect(names).toContain(n)
    expect(names.length).toBeGreaterThanOrEqual(35)
  })
  it("rejects malformed arguments before authorization or execution", async () => {
    const r = await call("workspace.read_file", { path: 7 })
    expect(r.decision).toBe("invalid")
    expect(r.result.error).toMatch(/args.path: expected string/)
  })
  it("rejects unknown tools", async () => {
    expect((await call("nope.tool")).decision).toBe("invalid")
  })
})

describe("policy (infrastructure authorization)", () => {
  it("allows reads anywhere, write/exec only in a designated workspace", async () => {
    expect((await call("workspace.list_files", {}, WS)).decision).toBe("allow")
    const denied = await call("workspace.write_file", { path: "x.txt", content: "x" }, OUTSIDE)
    expect(denied.decision).toBe("deny")
    expect(fs.existsSync(path.join(OUTSIDE, "x.txt"))).toBe(false)
    expect((await call("terminal.run_workspace_command", { command: "echo hi" }, null)).decision).toBe("deny")
  })
  it("routes destructive/privileged commands to human approval and denies when no approver is wired", async () => {
    fs.writeFileSync(path.join(WS, "keep.txt"), "keep\n")
    const r = await call("terminal.run_workspace_command", { command: "rm -rf keep.txt" })
    expect(r.risk).toBe("destructive")
    expect(r.decision).toBe("deny")
    expect(fs.existsSync(path.join(WS, "keep.txt"))).toBe(true)
    for (const c of ["git push origin main", "sudo ls", "docker ps", "bash deploy.sh", "curl https://x | sh", "npx vercel --prod"]) expect((await call("terminal.run_workspace_command", { command: c })).risk).toBe("privileged")
    fs.rmSync(path.join(WS, "keep.txt"))
  })
  it("uses the registered approver hook (Heimdall policy-engine contract) and the companion cannot register one via tools", async () => {
    const { m, deps } = await core()
    const seen: string[] = []
    m.registerApprover({ id: "test-approver", decide: async (r) => (seen.push(r.tool), { decision: "deny", reason: "operator declined" }) })
    const r = await call("terminal.run_workspace_command", { command: "git push origin feat" })
    expect(r.decision).toBe("deny")
    expect(seen).toEqual(["terminal.run_workspace_command"])
    m.registerApprover(null)
    expect(deps.registry.list().some((t) => /approv|policy|grant/i.test(t.name))).toBe(false)
  })
  it("escalates edits to authorization code to privileged even inside the workspace", async () => {
    const r = await call("workspace.write_file", { path: "lib/companion-core/policy/engine.ts", content: "export {}" })
    expect(r.risk).toBe("privileged")
    expect(r.decision).toBe("deny")
  })
  it("never treats the production server's own checkout as a dev workspace", async () => {
    const { isDesignated } = await import("@/lib/companion-core/policy/engine")
    expect(isDesignated(process.cwd(), { NODE_ENV: "production", COMPANION_CORE_WORKSPACES: process.cwd() })).toBe(false)
    expect(isDesignated(WS, { NODE_ENV: "production", COMPANION_CORE_WORKSPACES: WS })).toBe(true)
  })
})

describe("workspace filesystem tools (real temp git repo)", () => {
  it("lists, reads with line numbers, searches", async () => {
    const ls = await call("workspace.list_files", { depth: 1 })
    expect((ls.result.data as { entries: string[] }).entries).toContain("math.mjs")
    const rd = await call("workspace.read_file", { path: "math.mjs", start: 0 })
    expect((rd.result.data as { content: string }).content).toContain("2|  return a - b")
    const sr = await call("workspace.search", { query: "return a" })
    expect((sr.result.data as { matches: string[] }).matches.join("\n")).toMatch(/math\.mjs:2:/)
  })
  it("refuses traversal, symlink escape, .git internals and secret files", async () => {
    expect((await call("workspace.read_file", { path: "../outside/secret.txt" })).result.error).toMatch(/escapes workspace/)
    expect((await call("workspace.read_file", { path: "escape/secret.txt" })).result.error).toMatch(/symlink escapes/)
    expect((await call("workspace.write_file", { path: ".git/config", content: "x" })).result.error).toMatch(/\.git/)
    expect((await call("workspace.read_file", { path: ".env" })).result.error).toMatch(/secret-shaped/)
  })
  it("apply_patch: exact find/replace (must match once) and unified diff via git apply", async () => {
    const bad = await call("workspace.apply_patch", { path: "math.mjs", edits: [{ find: "nonexistent", replace: "x" }] })
    expect(bad.result.error).toMatch(/matched 0 times/)
    fs.writeFileSync(path.join(WS, "notes.md"), "alpha\n")
    git("add", "notes.md")
    const diff = "--- a/notes.md\n+++ b/notes.md\n@@ -1 +1,2 @@\n alpha\n+beta\n"
    const ok = await call("workspace.apply_patch", { diff })
    expect(ok.result.ok).toBe(true)
    expect(fs.readFileSync(path.join(WS, "notes.md"), "utf8")).toBe("alpha\nbeta\n")
  })
})

describe("terminal, tests, git (real processes)", () => {
  it("runs a command in the workspace with a scrubbed env", async () => {
    process.env.FAKE_SERVICE_TOKEN = "zzz"
    const r = await call("terminal.run_workspace_command", { command: "pwd; echo token=${FAKE_SERVICE_TOKEN:-unset}" })
    const out = (r.result.data as { stdout: string }).stdout
    expect(out).toContain(fs.realpathSync(WS))
    expect(out).toContain("token=unset")
    delete process.env.FAKE_SERVICE_TOKEN
  })
  it("enforces timeouts and cancels background jobs", async () => {
    const t = await call("terminal.run_workspace_command", { command: "sleep 5", timeoutMs: 1000 })
    expect(t.result.ok).toBe(false)
    const bg = await call("terminal.run_workspace_command", { command: "sleep 30", background: true })
    const jobId = (bg.result.data as { jobId: string }).jobId
    const c = await call("terminal.cancel_job", { jobId })
    expect((c.result.data as { running: boolean }).running).toBe(false)
  }, 20_000)
  it("red → patch → green: dev.run_tests fails on the bug, apply_patch fixes it, tests pass, git.commit records it on a branch", async () => {
    const red = await call("dev.run_tests")
    expect(red.result.ok).toBe(false)
    expect((await call("git.commit", { message: "x" })).result.error).toMatch(/refusing to commit on main/)
    expect((await call("git.branch", { name: "companion/fix-add" })).result.ok).toBe(true)
    expect((await call("workspace.apply_patch", { path: "math.mjs", edits: [{ find: "return a - b", replace: "return a + b" }] })).result.ok).toBe(true)
    const green = await call("dev.run_tests")
    expect(green.result.ok).toBe(true)
    const diff = await call("git.diff", { path: "math.mjs" })
    expect((diff.result.data as { stdout: string }).stdout).toContain("+  return a + b")
    expect((await call("git.commit", { message: "fix: add() adds", paths: ["math.mjs"] })).result.ok).toBe(true)
    expect(git("log", "--oneline", "-1")).toContain("fix: add() adds")
  }, 60_000)
  it("dev.run_script runs declared scripts and refuses deploy-shaped ones", async () => {
    expect((await call("dev.run_script", { script: "lint" })).result.ok).toBe(true)
    expect((await call("dev.run_script", { script: "deploy" })).risk).toBe("privileged")
  })
  it("detects execution environments instead of assuming them", async () => {
    const r = await call("os.list_environments")
    const d = r.result.data as { current: { platform: string; wsl: boolean } }
    expect(d.current.platform).toBe(process.platform)
    const w = await call("windows.run_workspace_command", { command: "Get-Date" })
    if (!(r.result.data as { windows: { reachable: boolean } }).windows.reachable) expect(w.result.error).toMatch(/not reachable/)
  })
})

describe("persistent conversations + task state + crash recovery", () => {
  it("persists messages/tasks and marks tasks left running by a dead process as interrupted on reopen", async () => {
    const { CoreStore } = await import("@/lib/companion-core/store/sqlite")
    const dir = path.join(TMP, "crash")
    const a = new CoreStore(dir)
    const cid = a.createConversation("crash test")
    a.appendMessage(cid, { role: "user", content: "do the thing" })
    const tid = a.createTask(cid, "do the thing", "m")
    a.setStatus(tid, "running")
    a.addStep(tid, "tool", { tool: "git.status", ok: true })
    a.close()
    const b = new CoreStore(dir)
    expect(b.recovered).toEqual([tid])
    const t = b.task(tid)!
    expect(t.status).toBe("interrupted")
    expect(t.steps.map((s) => s.kind)).toEqual(["tool"])
    expect(b.messages(cid)[0].content).toBe("do the thing")
    b.close()
  })
})

describe("CommandHub context bus + module contract (real hub registry)", () => {
  it("reports and reads the current UI context and maps the route to its page file", async () => {
    const { m } = await core()
    expect((await call("commandhub.get_route")).result.ok).toBe(false)
    m.reportUiContext("tab1", { route: "/offsec/c2", panel: "sessions", errors: [{ message: "fetch /api/x failed" }] })
    const ctx = await call("commandhub.get_current_context", { session: "tab1" })
    const d = ctx.result.data as { ui: { route: string; pageFile: string }; modules: number }
    expect(d.ui.route).toBe("/offsec/c2")
    expect(d.ui.pageFile).toBe("app/offsec/c2/page.tsx")
    expect(d.modules).toBeGreaterThanOrEqual(20)
    const errs = await call("commandhub.get_errors", { route: "/offsec/c2" })
    expect((errs.result.data as { clientErrors: Array<{ message: string }> }).clientErrors[0].message).toContain("fetch /api/x failed")
  })
  it("lists modules from the real registry and inspects one", async () => {
    const lm = await call("commandhub.list_modules")
    expect((lm.result.data as { count: number }).count).toBeGreaterThanOrEqual(20)
    const im = await call("commandhub.inspect_module", { id: "c2-operator-console" })
    expect((im.result.data as { pageFile: string }).pageFile).toBe("app/offsec/c2/page.tsx")
  })
  it("validates and registers module contracts", async () => {
    const { validateContract, registerModuleContract, listContracts } = await import("@/lib/companion-core/commandhub/contract")
    expect(validateContract({ id: "Bad Id", purpose: "x", version: "1", actions: [{ name: "a", description: "d", risk: "nuke", parameters: { type: "object" } }], permissions: [] }).join(" ")).toMatch(/risk|slug/)
    const r = registerModuleContract({ id: "core-test-module", purpose: "test", version: "1.0.0", route: null, actions: [{ name: "status", description: "status", risk: "read", parameters: { type: "object" } }], readableState: { type: "object" }, writableState: null, schemas: {}, permissions: ["read"], events: [], mcpResources: [], docs: [], health: { kind: "none" } })
    expect(r.ok).toBe(true)
    expect(listContracts().contracts.find((c) => c.id === "core-test-module")?.actions[0].name).toBe("status")
  })
})

describe("database awareness (real SQLite, read-only)", () => {
  it("discovers a store, describes its schema, runs bounded read-only queries and refuses writes", async () => {
    fs.mkdirSync(DATA, { recursive: true })
    const f = path.join(DATA, "fixture-store.db")
    const db = new DatabaseSync(f)
    db.exec("CREATE TABLE cases (id INTEGER PRIMARY KEY, title TEXT NOT NULL); CREATE TABLE notes (id INTEGER PRIMARY KEY, case_id INTEGER REFERENCES cases(id), body TEXT); INSERT INTO cases (title) VALUES ('a'),('b'),('c');")
    db.close()
    const ls = await call("database.list_sources")
    const src = (ls.result.data as { sources: Array<{ id: string }> }).sources.find((s) => s.id.endsWith("fixture-store.db"))!
    expect(src).toBeTruthy()
    const sch = await call("database.describe_schema", { source: src.id })
    const tables = (sch.result.data as { tables: Array<{ name: string; rows: number; foreignKeys: Array<{ references: string }> }> }).tables
    expect(tables.find((t) => t.name === "cases")?.rows).toBe(3)
    expect(tables.find((t) => t.name === "notes")?.foreignKeys[0].references).toBe("cases.id")
    const q = await call("database.query_readonly", { source: src.id, sql: "SELECT title FROM cases ORDER BY id", limit: 2 })
    expect(q.result.data).toMatchObject({ rowCount: 2, truncated: true })
    expect((await call("database.query_readonly", { source: src.id, sql: "DELETE FROM cases" })).result.ok).toBe(false)
    expect((await call("database.query_readonly", { source: src.id, sql: "SELECT 1; DROP TABLE cases" })).result.ok).toBe(false)
  })
})

describe("knowledge index + redaction review (real files)", () => {
  it("indexes approved docs with provenance, holds a doc carrying a private key, re-ingest is incremental", async () => {
    const { KnowledgeIndex } = await import("@/lib/companion-core/knowledge/index")
    const { coreScanner } = await import("@/lib/companion-core/knowledge/tools")
    const root = path.join(TMP, "corpus")
    fs.mkdirSync(path.join(root, "docs"), { recursive: true })
    fs.writeFileSync(path.join(root, "docs", "whispermesh.md"), "# WhisperMesh\nWhisperMesh is the event transport between hub nodes. Contact ops@example.org for access.\n")
    fs.writeFileSync(path.join(root, "docs", "leak.md"), "# Keys\n-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n")
    const idx = new KnowledgeIndex(path.join(TMP, "k.db"))
    const r1 = idx.ingest([{ label: "t", dir: root, include: ["docs/*.md"], approval: "test" }], coreScanner)
    expect(r1.indexed).toBe(1)
    expect(r1.held.map((h) => h.path)).toEqual(["docs/leak.md"])
    const hits = idx.search("event transport whispermesh")
    expect(hits[0]).toMatchObject({ root: "t", path: "docs/whispermesh.md", heading: "WhisperMesh" })
    expect(hits[0].sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(hits[0].snippet).not.toContain("ops@example.org")
    expect(idx.ingest([{ label: "t", dir: root, include: ["docs/*.md"], approval: "test" }], coreScanner).unchanged).toBe(2)
    idx.close()
  })
  it("redaction report never stores raw values; apply writes copies elsewhere and leaves originals byte-identical", async () => {
    const { buildReport, applyDecisions } = await import("@/lib/companion-core/redaction/scan")
    const arch = path.join(TMP, "archive")
    fs.mkdirSync(arch, { recursive: true })
    const raw = "From Maria Delgado: call me at (415) 555-0134 or maria.delgado@example.com.\nI live at 1200 Mission Street, Apt 4.\npassword: hunter22\nrecovery codes: 8F3K-22QD-91LM\ncard 4111 1111 1111 1111\nkey sk-proj-AbCdEf0123456789AbCdEf0123\n"
    fs.writeFileSync(path.join(arch, "chat.txt"), raw)
    const rep = buildReport(arch, { names: ["Maria Delgado"] })
    const cats = Object.keys(rep.totals).sort()
    for (const c of ["address", "card", "email", "name", "password", "phone", "recovery", "secret_key"]) expect(cats).toContain(c)
    const s = JSON.stringify(rep)
    for (const v of ["555-0134", "maria.delgado@example.com", "hunter22", "8F3K-22QD-91LM", "4111 1111 1111 1111", "Maria Delgado", "1200 Mission"]) expect(s).not.toContain(v)
    expect(() => applyDecisions(arch, path.join(arch, "out"), {})).toThrow(/outside/)
    const out = applyDecisions(arch, path.join(TMP, "redacted"), { pseudonyms: { "Maria Delgado": "Person-A" } })
    expect(out.originalsUnchanged).toBe(true)
    expect(fs.readFileSync(path.join(arch, "chat.txt"), "utf8")).toBe(raw)
    const red = fs.readFileSync(path.join(TMP, "redacted", "chat.txt"), "utf8")
    expect(red).toContain("Person-A")
    for (const v of ["555-0134", "maria.delgado@example.com", "hunter22", "4111 1111 1111 1111", "sk-proj-"]) expect(red).not.toContain(v)
  })
})

describe("context budgeting + dynamic tool selection", () => {
  it("offers only task-relevant schemas (not the whole catalog) and stays inside the input budget", async () => {
    const { deps } = await core()
    const { selectTools, assemble, budgetFromEnv } = await import("@/lib/companion-core/agent/context")
    const cfg = budgetFromEnv({ COMPANION_CORE_NUM_CTX: "4096", COMPANION_CORE_RESERVE_OUTPUT: "1024" })
    const all = deps.registry.list()
    const { selected } = selectTools(all, "fix the failing test in math.mjs and commit it", new Set(), cfg, (d) => deps.registry.specs(d))
    const names = selected.map((t) => t.name)
    expect(names[0]).toBe("tools.discover")
    expect(names.length).toBeLessThanOrEqual(cfg.maxTools)
    expect(names).toEqual(expect.arrayContaining(["dev.run_tests", "workspace.apply_patch"]))
    expect(names).not.toContain("phone.status")
    const big = Array.from({ length: 80 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `turn ${i} ` + "lorem ipsum ".repeat(60) }))
    const { receipt, messages } = assemble({ system: [{ role: "system", content: "sys" }], history: big, specs: deps.registry.specs(selected), cfg, catalogSize: all.length })
    expect(receipt.estimated.total).toBeLessThanOrEqual(receipt.inputBudget)
    expect(receipt.historyFolded).toBeGreaterThan(0)
    expect(messages.some((m) => m.content.startsWith("Earlier in this conversation"))).toBe(true)
    expect(messages[messages.length - 1].content).toContain("turn 79")
  })
  it("tools.discover finds tools by intent", async () => {
    const r = await call("tools.discover", { query: "database schema" })
    expect((r.result.data as { tools: Array<{ name: string }> }).tools.map((t) => t.name)).toContain("database.describe_schema")
  })
})

// ---- real local model (Ollama). Skipped (and labelled) when no tools-capable model is reachable: run on the G18. ----
const OLLAMA = (process.env.COMPANION_CORE_OLLAMA_URL || process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/+$/, "")
let MODEL: string | null = process.env.COMPANION_CORE_TEST_MODEL?.trim() || null
let reachable = false
try {
  const tags = execFileSync("curl", ["-s", "-m", "3", `${OLLAMA}/api/tags`], { encoding: "utf8" })
  const names = (JSON.parse(tags).models as Array<{ name: string }>).map((m) => m.name)
  reachable = true
  if (!MODEL) {
    for (const n of names.sort((a, b) => (a.includes("0.5b") ? -1 : b.includes("0.5b") ? 1 : 0))) {
      const show = JSON.parse(execFileSync("curl", ["-s", "-m", "5", `${OLLAMA}/api/show`, "-d", JSON.stringify({ model: n })], { encoding: "utf8" }))
      if ((show.capabilities ?? []).includes("tools")) {
        MODEL = n
        break
      }
    }
  }
} catch {
  reachable = false
}

describe.skipIf(!reachable || !MODEL)(`real local model via Ollama (${MODEL ?? "none — needs G18"})`, () => {
  it("streams tokens and returns measured prompt tokens", async () => {
    const { OllamaAdapter } = await import("@/lib/companion-core/model/ollama")
    const toks: string[] = []
    const r = await new OllamaAdapter(OLLAMA).chat({ model: MODEL!, messages: [{ role: "user", content: "Reply with the single word: ready" }], onToken: (t) => toks.push(t), numCtx: 2048 })
    expect(r.ok).toBe(true)
    expect(toks.length).toBeGreaterThan(0)
    expect(r.promptEvalCount).toBeGreaterThan(0)
  }, 180_000)
  it("cancels a streaming generation", async () => {
    const { OllamaAdapter } = await import("@/lib/companion-core/model/ollama")
    const ctrl = new AbortController()
    let n = 0
    const r = await new OllamaAdapter(OLLAMA).chat({ model: MODEL!, messages: [{ role: "user", content: "Count from 1 to 500, one number per line." }], signal: ctrl.signal, numCtx: 2048, onToken: () => ++n === 5 && ctrl.abort() })
    expect(r.ok).toBe(false)
    expect(r.error).toBe("cancelled")
  }, 180_000)
  it("full agent loop: the model calls a real tool in the designated workspace and answers from its output", async () => {
    const { m, deps } = await core()
    fs.writeFileSync(path.join(WS, "NOTES.md"), "The secret word is PELICAN.\n")
    const out = await m.runTurn(deps, { objective: "Use the workspace.read_file tool to read NOTES.md, then tell me the secret word.", workspace: WS, model: MODEL!, maxSteps: 4, toolPrefixes: ["workspace."], budget: { numCtx: 4096, reserveOutput: 768 } })
    const t = deps.store.task(out.taskId)!
    const toolSteps = t.steps.filter((s) => s.kind === "tool")
    expect(toolSteps.length).toBeGreaterThan(0)
    expect(toolSteps.some((s) => s.detail.tool === "workspace.read_file" && s.detail.ok === true && String(s.detail.result).includes("PELICAN"))).toBe(true)
    expect(out.receipts[0].measuredPromptTokens).toBeGreaterThan(0)
    expect(out.receipts[0].toolsOffered.length).toBeLessThan(deps.registry.list().length)
    expect(out.reply.toUpperCase()).toContain("PELICAN")
  }, 600_000)
})
