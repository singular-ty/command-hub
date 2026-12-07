#!/usr/bin/env node
/**
 * Real token measurement for a hub skill pack: runs every case in hub-skills/<id>/evals/evals.json
 * against the local Ollama twice (pack OFF vs pack ON = SKILL.md body appended to the system prompt)
 * and records Ollama's own prompt_eval_count / eval_count. No estimates, no fabricated numbers:
 * if Ollama is unreachable the script exits non-zero and writes nothing.
 *
 * Usage: node scripts/hub-skills/measure-tokens.mjs [--skill echonexus-signal-lock] [--model qwen2.5:3b]
 *        [--ollama http://127.0.0.1:11434] [--runs 1]
 */
import fs from "node:fs"
import path from "node:path"

const args = process.argv.slice(2)
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`)
  return i >= 0 ? args[i + 1] : d
}
const skill = opt("skill", "echonexus-signal-lock")
const ollama = (opt("ollama", process.env.OLLAMA_URL || process.env.OLLAMA_HOST || "http://127.0.0.1:11434")).replace(/\/$/, "")
const runs = Math.max(1, Number(opt("runs", "1")))
const root = process.cwd()
const dir = path.join(root, "hub-skills", skill)
const md = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8").replace(/\r\n/g, "\n")
const body = (/^---\n[\s\S]*?\n---\n?([\s\S]*)$/.exec(md)?.[1] ?? md).replace(/^\n+/, "")
const evals = JSON.parse(fs.readFileSync(path.join(dir, "evals", "evals.json"), "utf8"))
const BASE = "You are the local assistant for this operator's command hub. Answer the operator's message."

async function pickModel() {
  const want = opt("model", process.env.HUB_SKILL_MEASURE_MODEL || "")
  const r = await fetch(`${ollama}/api/tags`, { signal: AbortSignal.timeout(4000) })
  if (!r.ok) throw new Error(`ollama /api/tags HTTP ${r.status}`)
  const tags = ((await r.json()).models || []).map((m) => m.name)
  if (want) {
    if (!tags.includes(want)) throw new Error(`model ${want} not installed; have: ${tags.join(", ")}`)
    return { model: want, tags }
  }
  const pref = tags.find((t) => /qwen2\.5:(0\.5|1\.5|3)b|llama3\.2:(1|3)b|phi|gemma/.test(t)) || tags[0]
  if (!pref) throw new Error("no models installed in ollama")
  return { model: pref, tags }
}

async function run(model, system, input) {
  const t0 = Date.now()
  const r = await fetch(`${ollama}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      options: { temperature: 0, seed: 7, num_predict: 768 },
      messages: [
        { role: "system", content: system },
        { role: "user", content: input },
      ],
    }),
    signal: AbortSignal.timeout(240_000),
  })
  if (!r.ok) throw new Error(`ollama /api/chat HTTP ${r.status}`)
  const d = await r.json()
  return {
    prompt_tokens: d.prompt_eval_count ?? null,
    output_tokens: d.eval_count ?? null,
    output_chars: String(d.message?.content || "").length,
    wall_ms: Date.now() - t0,
    sample: String(d.message?.content || "").slice(0, 280),
  }
}

const { model } = await pickModel().catch((e) => {
  console.error(`OLLAMA UNREACHABLE at ${ollama}: ${e.message}. Nothing measured, nothing written.`)
  process.exit(2)
})

const rows = []
for (const c of evals.test_cases) {
  for (let i = 0; i < runs; i++) {
    const off = await run(model, BASE, c.input)
    const on = await run(model, `${BASE}\n\n## Skill pack: ${skill}\n\n${body}`, c.input)
    rows.push({ case: c.name, run: i + 1, off, on })
    console.log(`${c.name}#${i + 1}: OFF prompt=${off.prompt_tokens} out=${off.output_tokens} | ON prompt=${on.prompt_tokens} out=${on.output_tokens}`)
  }
}
const sum = (k, side) => rows.reduce((a, r) => a + (r[side][k] || 0), 0)
const totals = {
  off: { prompt: sum("prompt_tokens", "off"), output: sum("output_tokens", "off") },
  on: { prompt: sum("prompt_tokens", "on"), output: sum("output_tokens", "on") },
}
totals.off.total = totals.off.prompt + totals.off.output
totals.on.total = totals.on.prompt + totals.on.output
const result = {
  skill,
  measuredAt: new Date().toISOString(),
  ollama,
  model,
  runsPerCase: runs,
  options: { temperature: 0, seed: 7, num_predict: 768 },
  method: "Ollama prompt_eval_count / eval_count per request; OFF = base system prompt, ON = base + SKILL.md body.",
  totals,
  outputTokenDeltaPct: totals.off.output ? Math.round(((totals.on.output - totals.off.output) / totals.off.output) * 1000) / 10 : null,
  totalTokenDeltaPct: totals.off.total ? Math.round(((totals.on.total - totals.off.total) / totals.off.total) * 1000) / 10 : null,
  rows,
}
const outDir = path.join(root, "docs", "hub-skills")
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, `${skill}-measurements.json`), JSON.stringify(result, null, 2) + "\n")
console.log(JSON.stringify({ model, totals, outputTokenDeltaPct: result.outputTokenDeltaPct, totalTokenDeltaPct: result.totalTokenDeltaPct }, null, 2))
