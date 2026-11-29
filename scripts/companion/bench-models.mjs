#!/usr/bin/env node
// Measure generation speed of local Ollama models (eval_count / eval_duration from Ollama itself).
//   OLLAMA_BASE_URL=http://127.0.0.1:11434 node scripts/companion/bench-models.mjs model1 model2 ...
const base = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "")
const prompt = "Write a TypeScript function that parses a semver string into {major, minor, patch} and explain it in two sentences."
for (const model of process.argv.slice(2)) {
  const runs = []
  for (let i = 0; i < 2; i++) {
    const t0 = Date.now()
    const r = await fetch(`${base}/api/generate`, { method: "POST", body: JSON.stringify({ model, prompt: (model.includes("qwen3") ? "/no_think " : "") + prompt, stream: false, options: { num_predict: 256, temperature: 0.2 } }) })
    const j = await r.json()
    runs.push({ wallMs: Date.now() - t0, evalTokens: j.eval_count, tokPerSec: j.eval_count && j.eval_duration ? +(j.eval_count / (j.eval_duration / 1e9)).toFixed(1) : null, loadMs: j.load_duration ? Math.round(j.load_duration / 1e6) : null, promptTokPerSec: j.prompt_eval_count && j.prompt_eval_duration ? +(j.prompt_eval_count / (j.prompt_eval_duration / 1e9)).toFixed(1) : null, error: j.error })
  }
  console.log(JSON.stringify({ model, cold: runs[0], warm: runs[1] }))
}
