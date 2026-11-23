/**
 * Truth Lens / AXIOS hub integration: catalog ↔ Python parity, argv building, run-dir containment,
 * kernel integrity, and (when python3 + the tool imports are available) real offline runs over the bundled fixture.
 */
import { describe, it, expect, beforeAll } from "vitest"
import { spawnSync } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import { AXIOS_COMMANDS, COMMAND_IDS, KERNEL_DOCS, TRUTH_LENS_MODULES } from "@/lib/truth-lens/catalog"
import { InputError, availableCommands, resonanceDir, outRoot, resolveMediaFile, buildAxiosCall, buildHuntCall, fixtureRunsDir, listRuns, resolveRunDir, scriptsDir, validateTarget, readArtifacts, runPython, bridge } from "@/lib/truth-lens/runner"
import { kernelIntegrity, kernelSections, kernelStatus } from "@/lib/truth-lens/kernel"

const FIXTURE = path.join(fixtureRunsDir(), "US10144532B2")
const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "tl-hub-"))
process.env.TRUTH_LENS_DATA = tmpData
process.env.TRUTH_LENS_MEMORY = path.join(tmpData, "memory.jsonl")

const pyOk = (() => {
  const r = spawnSync("python3", ["-c", "import sys; sys.path.insert(0, '.'); import axios, hub_bridge"], { cwd: scriptsDir() })
  return r.status === 0
})()

describe("catalog parity with scripts/truth-lens", () => {
  it("covers every axios.py command; the 11 kernel §28 commands are always present", () => {
    const src = fs.readFileSync(path.join(scriptsDir(), "axios.py"), "utf8")
    const m = src.match(/COMMANDS = \(([\s\S]*?)\)\n/)
    expect(m).toBeTruthy()
    const py = [...m![1].matchAll(/"([A-Z_]+)"/g)].map((x) => x[1])
    for (const c of py) expect(COMMAND_IDS, c).toContain(c)
    const core = AXIOS_COMMANDS.filter((c) => !c.requires).map((c) => c.id)
    expect(core).toHaveLength(11)
    expect(py.slice(0, 11)).toEqual(core)
    expect(availableCommands()).toEqual(AXIOS_COMMANDS.filter((c) => py.includes(c.id)).map((c) => c.id))
  })
  it("resonance commands are refused cleanly when the engine is absent, and board moves are validated", () => {
    if (!availableCommands().includes("PATTERN_BOARD")) {
      expect(() => buildAxiosCall({ command: "PATTERN_BOARD", target: "x" })).toThrow(/not in this checkout/)
      return
    }
    expect(() => buildAxiosCall({ command: "PATTERN_BOARD", target: "x", move: { patternId: "rm -rf", column: "TESTING", why: "w" } })).toThrow(InputError)
    expect(() => buildAxiosCall({ command: "PATTERN_BOARD", target: "x", move: { patternId: "pat:abcd1234", column: "FACT", why: "w" } })).toThrow(InputError)
    expect(() => buildAxiosCall({ command: "PATTERN_BOARD", target: "x", move: { patternId: "pat:abcd1234", column: "TESTING" } })).toThrow(/why/)
    const c = buildAxiosCall({ command: "PATTERN_BOARD", target: "x", move: { patternId: "pat:abcd1234", column: "TESTING", why: "checking USPTO" } })
    expect(c.argv).toEqual(expect.arrayContaining(["--move", "pat:abcd1234", "TESTING", "--why", "checking USPTO", "--resonance-memory"]))
    expect(c.outDir).toBe(resonanceDir())
  })
  it("every core module file exists (resonance / engagement are reported NOT_BUILT by /status when absent)", () => {
    for (const m of TRUTH_LENS_MODULES) {
      if (m.id === "resonance" || m.id === "ua_option") continue
      for (const f of m.files) expect(fs.existsSync(path.join(scriptsDir(), f)), `${m.id}: ${f}`).toBe(true)
    }
  })
  it("kernel docs referenced by the hub exist", () => {
    for (const d of KERNEL_DOCS) expect(fs.existsSync(path.join(process.cwd(), d.file)), d.file).toBe(true)
  })
})

describe("kernel integrity", () => {
  it("verbatim kernel body matches AXIOS_KERNEL.sha256 and indexes §0–§42", () => {
    const s = kernelStatus()
    expect(s.integrity.ok).toBe(true)
    const ns = s.sections.map((x) => x.n)
    expect(ns[0]).toBe(0)
    expect(ns[ns.length - 1]).toBe(42)
  })
  it("detects a tampered body", () => {
    const k = fs.readFileSync(path.join(process.cwd(), "docs/truth-lens/AXIOS_KERNEL.md"), "utf8")
    const good = kernelIntegrity(k, null).sha256!
    expect(kernelIntegrity(k + "x", good).ok).toBe(false)
    expect(kernelSections("# 3. AXIOS RESPONSE PERSONALITY\n")).toEqual([{ n: 3, title: "AXIOS RESPONSE PERSONALITY" }])
  })
})

describe("input validation + argv", () => {
  it("rejects bad targets", () => {
    for (const t of ["", "   ", "-rf", "a\u0000b", "x".repeat(401), 5]) expect(() => validateTarget(t)).toThrow(InputError)
    expect(validateTarget("  US10144532B2 ")).toBe("US10144532B2")
  })
  it("rejects unknown commands and run dirs outside the roots", () => {
    expect(() => buildAxiosCall({ command: "RM_RF", target: "x" })).toThrow(InputError)
    expect(() => resolveRunDir("/etc")).toThrow(InputError)
    expect(() => resolveRunDir("../../../../")).toThrow(InputError)
    expect(() => resolveRunDir(path.join(FIXTURE, "..", "..", ".."))).toThrow(InputError)
  })
  it("graph commands need a run; recon without a run needs explicit live", () => {
    expect(() => buildAxiosCall({ command: "TIMELINE", target: "US10144532B2" })).toThrow(/saved run/)
    expect(() => buildAxiosCall({ command: "OSINT_RECON", target: "US10144532B2" })).toThrow(/live/)
    expect(() => buildAxiosCall({ command: "TIMELINE", target: "x", runDir: FIXTURE, live: true })).toThrow(/no live mode/)
    const live = buildAxiosCall({ command: "OSINT_RECON", target: "US10144532B2", live: true })
    expect(live.live).toBe(true)
    expect(live.argv).not.toContain("--from-run")
  })
  it("offline call uses --from-run and never --live", () => {
    const c = buildAxiosCall({ command: "NEGATIVE_SPACE", target: "US10144532B2", runDir: "US10144532B2" })
    expect(c.live).toBe(false)
    expect(c.argv.slice(1, 3)).toEqual(["NEGATIVE_SPACE", "US10144532B2"])
    expect(c.argv).toContain("--from-run")
    expect(c.argv).not.toContain("--live")
    expect(c.outDir.startsWith(tmpData)).toBe(true)
  })
  it("MEMORY_UPLOAD only takes inline JSON (never a server path)", () => {
    expect(() => buildAxiosCall({ command: "MEMORY_UPLOAD", target: "/etc/passwd" })).toThrow(/inline JSON/)
    expect(() => buildAxiosCall({ command: "MEMORY_UPLOAD", target: "{not json" })).toThrow(/valid JSON/)
    const c = buildAxiosCall({ command: "MEMORY_UPLOAD", target: '{"type":"CLAIM"}' })
    expect(c.argv).toContain("--memory")
  })
  it("hunt requires explicit live confirmation and clamps iterations", () => {
    expect(() => buildHuntCall({ target: "x" })).toThrow(/live/)
    const h = buildHuntCall({ target: "US10144532B2", live: true, iterations: 99 })
    expect(h.argv[h.argv.indexOf("--iterations") + 1]).toBe("4")
  })
  it("lists the bundled fixture run", () => {
    const runs = listRuns()
    const f = runs.find((r) => r.source === "fixture")
    expect(f?.nodes).toBe(273)
    expect(f?.target).toMatch(/US10144532B2/)
  })
})

describe.skipIf(!pyOk)("live python (offline over the fixture)", () => {
  let outs: Record<string, ReturnType<typeof readArtifacts>> = {}
  beforeAll(async () => {
    for (const cmd of AXIOS_COMMANDS.filter((c) => c.needsRun !== "never" && !c.requires)) {
      const target = cmd.id === "ENTITY_GRAPH" ? "Salvatore Cezar Pais" : "US10144532B2"
      const call = buildAxiosCall({ command: cmd.id, target, runDir: FIXTURE })
      const r = await runPython(call.argv, call.timeoutMs)
      expect(r.ok, `${cmd.id}: ${r.stderr}`).toBe(true)
      outs[cmd.id] = readArtifacts(call.outDir)
    }
  }, 120_000)
  it("all 9 graph commands render offline; OSINT_RECON uses the §29 AXIOS RECON format", () => {
    expect(Object.keys(outs)).toHaveLength(9)
    const md = outs.OSINT_RECON.markdown["axios_recon.md"]
    for (const h of [":: AXIOS RECON ::", "TARGET:", "OBSERVED:", "DOCUMENTED:", "NEGATIVE SPACE:", "CONTRADICTIONS:", "HYPOTHESES:"]) expect(md).toContain(h)
    expect(md).toContain("lapsed")
  })
  it("memory: upload then recall; empty query → NO VERIFIED MEMORY FOUND; chain intact", async () => {
    const miss = await bridge("recall", { query: "nothing like this exists zzz", memory: process.env.TRUTH_LENS_MEMORY })
    expect((miss.result as { result: string }).result).toBe("NO VERIFIED MEMORY FOUND")
    const item = { type: "PATENT", subject: "US10144532B2 lapse", raw: "Lapsed due to failure to pay maintenance fee, effective 2022-12-04", source: { kind: "web", url: "https://patents.google.com/patent/US10144532B2/en" }, evidence_class: "DOCUMENTED", confidence: 0.8, origin: "primary" }
    const up = buildAxiosCall({ command: "MEMORY_UPLOAD", target: JSON.stringify(item) })
    const r = await runPython(up.argv, up.timeoutMs)
    expect(r.ok, r.stderr).toBe(true)
    const hit = await bridge("recall", { query: "US10144532B2 lapse", memory: process.env.TRUTH_LENS_MEMORY })
    const res = hit.result as { items: Array<{ label: string }>; chain: { ok: boolean } }
    expect(res.items[0].label).toBe("EXACT HIT")
    expect(res.chain.ok).toBe(true)
  })
  it("evidence grading blocks silent promotion and assigns §21 tiers", async () => {
    const blocked = await bridge("grade", { old: "CORRELATED", new: "DOCUMENTED", new_source: false })
    expect((blocked.result as { allowed: boolean }).allowed).toBe(false)
    const ok = await bridge("grade", { old: "HYPOTHESIS", new: "SOURCE-BACKED", new_source: true, url: "https://patents.google.com/patent/US10144532B2/en" })
    const r = ok.result as { allowed: boolean; source_tier: { tier: number } }
    expect(r.allowed).toBe(true)
    expect(r.source_tier.tier).toBe(1)
    const tax = await bridge("taxonomy")
    expect(Object.keys((tax.result as { kernel_states: object }).kernel_states)).toHaveLength(11)
  })
  it("engagement gate: absent → NOT_BUILT; present → refuses without the env flag (off by default)", async () => {
    const prev = process.env.TRUTH_LENS_ENGAGEMENT_SPOOF
    delete process.env.TRUTH_LENS_ENGAGEMENT_SPOOF
    const e = await bridge("engagement", { check: true, scope: null, target: "example.com", attestation: "" })
    const r = e.result as { present: boolean; status?: string; gate?: { allowed: boolean; stage: number } }
    if (!r.present) expect(r.status).toBe("NOT_BUILT")
    else {
      expect(r.gate?.allowed).toBe(false)
      expect(r.gate?.stage).toBe(1)
    }
    if (prev !== undefined) process.env.TRUTH_LENS_ENGAGEMENT_SPOOF = prev
  })
  it("engagement gate: strict glyph attestation is the default — the typed phrase alone is refused at stage 3", async () => {
    const prev = { s: process.env.TRUTH_LENS_ENGAGEMENT_SPOOF, g: process.env.TRUTH_LENS_GLYPH_ATTEST }
    process.env.TRUTH_LENS_ENGAGEMENT_SPOOF = "1"
    delete process.env.TRUTH_LENS_GLYPH_ATTEST
    try {
      const scope = { id: "ENG-7", active: true, authorizedTargets: ["lab.example"], startsAt: "2020-01-01T00:00:00Z", endsAt: "2099-01-01T00:00:00Z" }
      const e = await bridge("engagement", { check: true, scope, target: "lab.example", attestation: "authorized under scope ENG-7" })
      const r = e.result as { present: boolean; strict_glyph_attest?: boolean; gate?: { allowed: boolean; stage: number; reason: string } }
      if (r.present) {
        expect(r.strict_glyph_attest).toBe(true)
        expect(r.gate?.allowed).toBe(false)
        expect(r.gate?.stage).toBe(3)
        expect(r.gate?.reason).toContain("stage3_glyph")
        const forged = await bridge("engagement", { check: true, scope, target: "lab.example", attestation: "authorized under scope ENG-7", glyph_token: "AXA1·AAAA·BBBB" })
        expect((forged.result as { gate?: { allowed: boolean } }).gate?.allowed).toBe(false)
      }
    } finally {
      if (prev.s === undefined) delete process.env.TRUTH_LENS_ENGAGEMENT_SPOOF
      else process.env.TRUTH_LENS_ENGAGEMENT_SPOOF = prev.s
      if (prev.g !== undefined) process.env.TRUTH_LENS_GLYPH_ATTEST = prev.g
    }
  })
})


const resOk = pyOk && spawnSync("python3", ["-c", "import sys; sys.path.insert(0, '.'); import resonance"], { cwd: scriptsDir() }).status === 0

describe.skipIf(!resOk)("resonance pattern board through the hub (offline over the fixture)", () => {
  it("RESONANCE builds board.json in the hub resonance dir; PATTERN_BOARD move appends; CONFIRMED without a new source is refused", async () => {
    const call = buildAxiosCall({ command: "RESONANCE", target: "US10144532B2", runDir: FIXTURE })
    const r = await runPython(call.argv, call.timeoutMs)
    expect(r.ok, r.stderr).toBe(true)
    const board = JSON.parse(fs.readFileSync(path.join(resonanceDir(), "board.json"), "utf8"))
    const cards = Object.values(board.columns as Record<string, Array<{ id: string; kind: string }>>).flat()
    expect(cards.length).toBeGreaterThan(0)
    expect(Object.keys(board.columns)).toEqual(["SIGNAL", "PATTERN", "RESONANT MATCH", "TESTING", "CONFIRMED", "KILLED"])
    const id = cards[0].id
    const mv = buildAxiosCall({ command: "PATTERN_BOARD", target: "US10144532B2", move: { patternId: id, column: "TESTING", why: "hub test move" } })
    expect((await runPython(mv.argv, mv.timeoutMs)).ok).toBe(true)
    const after = JSON.parse(fs.readFileSync(path.join(resonanceDir(), "board.json"), "utf8"))
    expect((after.columns.TESTING as Array<{ id: string }>).some((c) => c.id === id)).toBe(true)
    const bad = buildAxiosCall({ command: "PATTERN_BOARD", target: "US10144532B2", move: { patternId: id, column: "CONFIRMED", why: "score is high" } })
    const br = await runPython(bad.argv, bad.timeoutMs)
    expect(br.ok).toBe(false)
    expect(br.stderr).toMatch(/SilentPromotion|NEW source/)
  }, 180_000)
  it("GLYPH: board cards carry logoforms; a glyph recalls stored patterns by shared radicals; bad glyph text fails cleanly", async () => {
    if (!availableCommands().includes("GLYPH")) return
    const board = JSON.parse(fs.readFileSync(path.join(resonanceDir(), "board.json"), "utf8"))
    const cards = Object.values(board.columns as Record<string, Array<{ id: string; logoform?: string }>>).flat()
    expect(cards.every((c) => typeof c.logoform === "string" && c.logoform.includes("["))).toBe(true)
    const call = buildAxiosCall({ command: "GLYPH", target: cards[0].id })
    expect(call.argv).toEqual(expect.arrayContaining(["GLYPH", cards[0].id, "--resonance-memory"]))
    const r = await runPython(call.argv, call.timeoutMs)
    expect(r.ok, r.stderr).toBe(true)
    const out = readArtifacts(call.outDir).json["glyph.json"] as { glyph: string; svg: string; recall_glyph_space: unknown }
    expect(out.glyph).toBe(cards[0].logoform)
    expect(out.svg.startsWith("<svg")).toBe(true)
    expect(Array.isArray(out.recall_glyph_space)).toBe(true)
    const bad = buildAxiosCall({ command: "GLYPH", target: "[GRADE/PATENT]" })
    expect((await runPython(bad.argv, bad.timeoutMs)).ok).toBe(false)
  }, 120_000)
  it("GLYPH private (AXIOGLYPH-X): TONE gives five speech-act readings of one glyph; asAgent is validated and passed", async () => {
    if (!availableCommands().includes("GLYPH")) return
    const call = buildAxiosCall({ command: "GLYPH", target: "TONE [CONTRA/PATENT]", asAgent: "squad:scout" })
    expect(call.argv).toEqual(expect.arrayContaining(["GLYPH", "TONE [CONTRA/PATENT]", "--as-agent", "SQUAD:SCOUT"]))
    const r = await runPython(call.argv, call.timeoutMs)
    expect(r.ok, r.stderr).toBe(true)
    const out = readArtifacts(call.outDir).json["glyph.json"] as { readings: Array<{ act: string; frame: string | null }>; svg: string }
    expect(out.readings.map((x) => x.act)).toEqual(["ASSERT", "QUESTION", "HYPOTHESIS", "DENY", "RITUAL"])
    expect(out.svg.startsWith("<svg")).toBe(true)
    expect(() => buildAxiosCall({ command: "GLYPH", target: "TONE [CONTRA/PATENT]", asAgent: "--rm -rf" })).toThrow(/asAgent/)
  }, 120_000)
})


describe("AXIOS // SONG through the hub", () => {
  it("argv: one case dir per target (stamps accumulate), --phase validated, needs a saved run", () => {
    if (!availableCommands().includes("SONG")) {
      expect(() => buildAxiosCall({ command: "SONG", target: "US10144532B2", runDir: FIXTURE })).toThrow(/not in this checkout/)
      return
    }
    const c = buildAxiosCall({ command: "SONG", target: "US10144532B2", runDir: FIXTURE })
    expect(c.outDir).toBe(path.join(outRoot(), "song", "US10144532B2"))
    expect(c.argv).toEqual(expect.arrayContaining(["SONG", "US10144532B2", "--phase", "auto", "--from-run"]))
    expect(c.argv).not.toContain("--live")
    expect(c.live).toBe(false)
    const st = buildAxiosCall({ command: "SONG", target: "US10144532B2", runDir: FIXTURE, phase: "start" })
    expect(st.argv).toEqual(expect.arrayContaining(["--phase", "start"]))
    expect(st.outDir).toBe(c.outDir)
    expect(() => buildAxiosCall({ command: "SONG", target: "US10144532B2", runDir: FIXTURE, phase: "middle" })).toThrow(/phase/)
    expect(() => buildAxiosCall({ command: "SONG", target: "US10144532B2" })).toThrow(/saved run/)
    expect(() => buildAxiosCall({ command: "SONG", target: "US10144532B2", runDir: FIXTURE, live: true })).toThrow(/no live mode/)
  })
  it("media resolver serves only .wav/.png inside the data roots", () => {
    expect(() => resolveMediaFile("relative/start.wav")).toThrow(/absolute/)
    expect(() => resolveMediaFile(path.join(tmpData, "x.json"))).toThrow(/only .wav and .png/)
    expect(() => resolveMediaFile(path.join(tmpData, "missing.wav"))).toThrow(/not found/)
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "tl-outside-"))
    fs.writeFileSync(path.join(outside, "a.wav"), "RIFF")
    expect(() => resolveMediaFile(path.join(outside, "a.wav"))).toThrow(/outside/)
    fs.symlinkSync(path.join(outside, "a.wav"), path.join(tmpData, "link.wav"))
    expect(() => resolveMediaFile(path.join(tmpData, "link.wav"))).toThrow(/outside/)
    expect(() => resolveMediaFile(path.join(tmpData, "..", path.basename(outside), "a.wav"))).toThrow(/outside/)
  })
})

const songOk = pyOk && spawnSync("python3", ["-c", "import sys; sys.path.insert(0, '.'); import song"], { cwd: scriptsDir() }).status === 0

describe.skipIf(!songOk)("case song through the hub (offline over the fixture)", () => {
  it("SONG writes start/end/return/arc WAVs + drift.json; drift beats the noise floor; media is servable", async () => {
    const call = buildAxiosCall({ command: "SONG", target: "US10144532B2", runDir: FIXTURE })
    const r = await runPython(call.argv, call.timeoutMs)
    expect(r.ok, r.stderr).toBe(true)
    const art = readArtifacts(call.outDir)
    const song = art.json["song.json"] as { songs: Record<string, { wav: string; glyph: string; counts: { nodes: number } }>; arc_wav: string }
    const drift = art.json["drift.json"] as { drift_score: number; noise_floor: { structural: number }; start_to_end: { verdict: string }; metric: string }
    expect(song.songs.start.counts.nodes).toBe(18)
    expect(song.songs.end.counts.nodes).toBe(273)
    for (const p of ["start", "end", "return"]) {
      const m = resolveMediaFile(song.songs[p].wav)
      expect(m.contentType).toBe("audio/wav")
      expect(fs.readFileSync(m.file).subarray(0, 4).toString()).toBe("RIFF")
      expect(resolveMediaFile(song.songs[p].glyph).contentType).toBe("image/png")
    }
    expect(resolveMediaFile(song.arc_wav).size).toBeGreaterThan(44)
    expect(drift.drift_score).toBeGreaterThan(drift.noise_floor.structural)
    expect(drift.start_to_end.verdict).toMatch(/^MOVED/)
    expect(drift.metric).toMatch(/wrap-safe/)
  }, 120_000)
  it("OSINT_RECON carries the SONG artifact", async () => {
    const call = buildAxiosCall({ command: "OSINT_RECON", target: "US10144532B2", runDir: FIXTURE })
    const r = await runPython(call.argv, call.timeoutMs)
    expect(r.ok, r.stderr).toBe(true)
    const recon = readArtifacts(call.outDir).json["axios_recon.json"] as { ARTIFACTS: { song: { status: string; arc_wav: string } } }
    expect(recon.ARTIFACTS.song.status).toBe("ok")
    expect(resolveMediaFile(recon.ARTIFACTS.song.arc_wav).contentType).toBe("audio/wav")
    expect(readArtifacts(call.outDir).markdown["axios_recon.md"]).toContain("SONG: start/end/return")
  }, 120_000)
})
