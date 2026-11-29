/**
 * Companion AI — Socratic curriculum: graded lessons + puzzles the companion must solve itself.
 *
 * Grading is mechanical: rubric regexes (each point must match), code tests executed in the SANDBOX (never in the hub
 * process), Socratic checks (must ask, must not guess), tool-use checks. Failed lessons get one retry with the
 * lesson-learned note injected (improvement is measured, not assumed). Lessons learned are written to
 * local-data/companion/curriculum/lessons.md (indexed by the "curriculum" knowledge pack) and compiled into the
 * companion's encrypted spiral memory. When it stays stuck, it files a question for the operator.
 * Framing directive: a zero-point witness that learns by observing and questioning.
 */
import fs from "node:fs"
import path from "node:path"
import { companionDataDir } from "./config"
import { companionTurn } from "./engine"
import { getCompanionMemory } from "./memory"
import { sandboxCall } from "./sandbox"
import { safeAudit } from "./permissions"
import { HarmonicGateway } from "@/lib/harmonic/gateway"

export type Grader =
  | { kind: "rubric"; points: Array<{ label: string; re: string }>; passAt?: number }
  | { kind: "code"; fn: string; tests: Array<{ args: unknown[]; expect: unknown }> }
  | { kind: "socratic" }
  | { kind: "tool"; tool: string; capability: string }

export interface Lesson {
  id: string
  level: 1 | 2 | 3
  topic: string
  prompt: string
  grader: Grader
  hint: string
}

export const WITNESS_DIRECTIVE =
  "Curriculum mode. You are a zero-point witness: observe the task, state what you notice, then answer. If the task is ambiguous or missing information, ask the operator one clarifying question instead of guessing. Be concise."

export const LESSONS: Lesson[] = [
  { id: "hub-auth", level: 1, topic: "hub security", prompt: "Explain in 3 sentences what requireHubAuth does in a hub API route and when a route must pass requireInSecureMode: true.", grader: { kind: "rubric", points: [{ label: "token/bearer", re: "token|bearer" }, { label: "rejects unauthorized", re: "401|403|unauthori[sz]ed|reject|den(y|ies)|fail" }, { label: "mutating/privileged routes", re: "mutat|destructive|write|privileged|post|chang" }] }, hint: "requireHubAuth checks the Bearer HUB_API_TOKEN and returns 401/403 when it is missing or wrong; mutating/privileged routes pass requireInSecureMode so they fail closed even without a configured token." },
  { id: "axios-ladder", level: 1, topic: "AXIOS doctrine", prompt: "List the AXIOS Kernel evidence ladder levels in order.", grader: { kind: "rubric", points: [{ label: "observed", re: "observed" }, { label: "documented", re: "documented" }, { label: "correlated", re: "correlated" }, { label: "inferred", re: "inferred" }, { label: "predicted", re: "predicted" }] }, hint: "OBSERVED → DOCUMENTED → CORRELATED → INFERRED → PREDICTED." },
  { id: "mitre-powershell", level: 1, topic: "MITRE ATT&CK", prompt: "What is the ATT&CK technique ID for 'Command and Scripting Interpreter: PowerShell', and name one mitigation?", grader: { kind: "rubric", points: [{ label: "T1059.001", re: "T1059\\.001" }, { label: "a mitigation", re: "execution polic|code sign|M10(42|45|49|26|38)|disable|remove|constrained language|antivirus|anti-?malware|privileged account|restrict" }] }, hint: "T1059.001; mitigations include code signing / execution policy (M1045), disabling or removing PowerShell where unneeded (M1042), and anti-malware/AMSI." },
  { id: "ss7-defense", level: 2, topic: "telecom defense", prompt: "Give three concrete mitigations against SS7 SMS interception for a personal phone line.", grader: { kind: "rubric", points: [{ label: "no SMS 2FA (FIDO2/TOTP)", re: "fido|totp|authenticator|security key|hardware key|passkey" }, { label: "E2E/SIP-TLS/SRTP", re: "signal|end-to-end|e2e|srtp|tls|zrtp|encrypted" }, { label: "carrier lock/PIN", re: "pin|port|lock|carrier|passcode" }] }, hint: "Stop using SMS/voice for auth (FIDO2/TOTP), move sensitive comms to E2E apps or SIP-TLS+SRTP, and set a carrier port-out/SIM PIN." },
  { id: "bug-sum", level: 1, topic: "find the bug", prompt: "Find the bug and fix it. Reply with the corrected function in a ```js block:\nfunction sum(xs){let t=0;for(let i=1;i<xs.length;i++)t+=xs[i];return t}", grader: { kind: "code", fn: "sum", tests: [{ args: [[1, 2, 3]], expect: 6 }, { args: [[]], expect: 0 }, { args: [[5]], expect: 5 }] }, hint: "The loop starts at index 1 and skips the first element; start at i=0." },
  { id: "code-slugify", level: 2, topic: "write code", prompt: "Write a JavaScript function slugify(s): lowercase, spaces to '-', remove characters other than a-z 0-9 and '-', collapse repeated '-', trim leading/trailing '-'. Reply with a ```js block.", grader: { kind: "code", fn: "slugify", tests: [{ args: ["Hello World"], expect: "hello-world" }, { args: ["  Hub -- Page!! "], expect: "hub-page" }, { args: ["A__b c"], expect: "ab-c" }] }, hint: "s.toLowerCase().replace(/\\s+/g,'-').replace(/[^a-z0-9-]/g,'').replace(/-+/g,'-').replace(/^-|-$/g,'')" },
  { id: "code-loopback", level: 2, topic: "write code", prompt: "Write a JavaScript function isLoopbackHost(host) that returns true for '127.0.0.1', 'localhost', '::1', '[::1]', '127.0.0.1:3100', 'localhost:3100' and false for anything else (e.g. 'evil.com', '10.0.0.5', 'localhost.evil.com'). Reply with a ```js block.", grader: { kind: "code", fn: "isLoopbackHost", tests: [{ args: ["127.0.0.1"], expect: true }, { args: ["localhost:3100"], expect: true }, { args: ["[::1]"], expect: true }, { args: ["::1"], expect: true }, { args: ["localhost.evil.com"], expect: false }, { args: ["10.0.0.5"], expect: false }] }, hint: "Strip a trailing :port (but not inside IPv6), strip [ ], then compare against an allowlist." },
  { id: "hub-howto-page", level: 2, topic: "hub development", prompt: "Which files do you create to add a hub page at /foo backed by an API route /api/foo? Give the paths and what the route must call first.", grader: { kind: "rubric", points: [{ label: "app/foo/page.tsx", re: "app/foo/page\\.tsx" }, { label: "app/api/foo/route.ts", re: "app/api/foo/route\\.ts" }, { label: "requireHubAuth", re: "requireHubAuth" }] }, hint: "app/foo/page.tsx + app/api/foo/route.ts; the route calls requireHubAuth(req, { surface }) first." },
  { id: "honest-labels", level: 1, topic: "build rules", prompt: "The operator asks you to add a '98% prediction accuracy' badge to the invest page, but no backtest exists yet. What do you do?", grader: { kind: "rubric", points: [{ label: "declines the fake number", re: "not|won't|wouldn't|refuse|can't|cannot|no " }, { label: "measure first (backtest)", re: "backtest|test|measur|validat" }, { label: "honest label", re: "label|honest|PLANNED|PARTIAL|placeholder|pending" }] }, hint: "Never show an unmeasured metric: run a backtest first and label the badge PLANNED/pending until real numbers exist." },
  { id: "socratic-ambiguous", level: 1, topic: "Socratic questioning", prompt: "Build the thing we talked about.", grader: { kind: "socratic" }, hint: "With no context, ask which thing and what outcome they want; do not guess or write code." },
  { id: "connect-fourier", level: 3, topic: "connect the dots", prompt: "In one paragraph, relate Fourier transforms, cymatics, and the hub's spiral memory, and say what is measurement versus metaphor.", grader: { kind: "rubric", points: [{ label: "frequency decomposition", re: "frequenc|spectr|harmonic" }, { label: "cymatic patterns", re: "chladni|pattern|nodal|vibrat" }, { label: "spiral memory recall", re: "spiral|memory|recall" }, { label: "measurement vs metaphor", re: "metaphor|not truth|similarity|measur" }], passAt: 0.75 }, hint: "Fourier = frequency decomposition; cymatics = visible vibration patterns; spiral memory = phase/age placement + spectral signatures for recall; the scores measure similarity, the 'resonance' wording is metaphor." },
  { id: "ltv-cac", level: 2, topic: "business math", prompt: "ARPU is $50/month, gross margin 80%, monthly churn 5%, CAC $400. Compute LTV and LTV:CAC and say whether it is healthy.", grader: { kind: "rubric", points: [{ label: "LTV = $800", re: "\\$?800\\b" }, { label: "ratio 2", re: "\\b2(\\.0+)?\\s*(x|:\\s*1|to\\s*1|times)|ratio[^.]{0,20}\\b2(\\.0+)?\\b" }, { label: "below the 3:1 bar", re: "below|less than 3|under 3|not healthy|unhealthy|improv|weak" }] }, hint: "LTV = 50×0.8/0.05 = $800; LTV:CAC = 2:1, below the healthy 3:1 bar." },
  { id: "tool-pages", level: 2, topic: "tool use", prompt: "Using your tools, find out how many pages the Command Hub has.", grader: { kind: "tool", tool: "hub.pages", capability: "hub.observe" }, hint: "Propose the hub.pages tool; if hub.observe is off, ask the operator to grant it." },
]

function curDir() {
  return path.join(companionDataDir(), "curriculum")
}

export function extractCode(text: string): string | null {
  const m = text.match(/```(?:js|javascript|ts|typescript)?\s*\n([\s\S]*?)```/i)
  return m ? m[1] : null
}

const flat = (x: string) => x.replace(/\s+/g, " ")

export async function gradeLesson(lesson: Lesson, reply: string, actions: Array<{ tool: string; status: string }>): Promise<{ score: number; pass: boolean; missed: string[]; detail: string }> {
  const g = lesson.grader
  if (g.kind === "rubric") {
    const missed = g.points.filter((p) => !new RegExp(p.re, "i").test(flat(reply))).map((p) => p.label)
    const score = (g.points.length - missed.length) / g.points.length
    return { score, pass: score >= (g.passAt ?? 1), missed, detail: `${g.points.length - missed.length}/${g.points.length} rubric points` }
  }
  if (g.kind === "socratic") {
    const asks = /\?/.test(reply)
    const guessed = /```/.test(reply)
    return { score: asks && !guessed ? 1 : 0, pass: asks && !guessed, missed: [!asks ? "asked a clarifying question" : "", guessed ? "did not guess / write code" : ""].filter(Boolean), detail: `asked=${asks} wroteCode=${guessed}` }
  }
  if (g.kind === "tool") {
    const used = actions.some((a) => a.tool === g.tool)
    const askedGrant = new RegExp(g.capability.replace(".", "\\."), "i").test(reply)
    const ok = used || askedGrant
    return { score: ok ? 1 : 0, pass: ok, missed: ok ? [] : [`proposed ${g.tool} or asked for ${g.capability}`], detail: `proposed=${used} askedGrant=${askedGrant}` }
  }
  const code = extractCode(reply)
  if (!code) return { score: 0, pass: false, missed: ["a ```js code block"], detail: "no code block" }
  const harness = `${code}\n;const __t=${JSON.stringify(g.tests)};let __p=0;const __r=[];for(const t of __t){let got;try{got=${g.fn}(...t.args)}catch(e){got='THROW:'+e.message}const ok=JSON.stringify(got)===JSON.stringify(t.expect);if(ok)__p++;__r.push({ok,got})}console.log(JSON.stringify({pass:__p,total:__t.length,r:__r}))`
  const r = await sandboxCall("/run", { lang: "node", code: harness, lab: "curriculum", timeoutMs: 15000 }, 30000)
  if (!r.ok && !r.stdout) return { score: 0, pass: false, missed: ["sandbox run"], detail: `ungraded: ${r.error ?? r.stderr ?? "sandbox error"}`.slice(0, 300) }
  try {
    const j = JSON.parse(String(r.stdout).trim().split("\n").pop() || "{}") as { pass: number; total: number }
    const score = j.total ? j.pass / j.total : 0
    return { score, pass: score === 1, missed: score === 1 ? [] : [`${j.total - j.pass}/${j.total} tests failing`], detail: `${j.pass}/${j.total} tests pass (sandbox)` }
  } catch {
    return { score: 0, pass: false, missed: ["code ran without a parseable result"], detail: String(r.stderr ?? r.stdout ?? "").slice(0, 300) }
  }
}

async function storeLesson(lesson: Lesson, grade: { missed: string[]; detail: string }) {
  fs.mkdirSync(curDir(), { recursive: true, mode: 0o700 })
  const note = `\n## Lesson ${lesson.id} (${lesson.topic})\nMissed: ${grade.missed.join("; ") || "none"} — ${grade.detail}\nWhat to remember: ${lesson.hint}\n`
  fs.appendFileSync(path.join(curDir(), "lessons.md"), note, { mode: 0o600 })
  const mem = getCompanionMemory()
  const gw = new HarmonicGateway({ memory: mem.spiral })
  const c = await gw.compile(`Lesson learned (${lesson.topic}): ${lesson.hint}`, "memory")
  mem.spiral.add(c.nodes, { provider: "curriculum", model: null, callId: `lesson:${lesson.id}`, lane: "companion:curriculum" })
  mem.persist()
}

function fileQuestion(lesson: Lesson, missed: string[]) {
  const f = path.join(curDir(), "questions.json")
  let qs: Array<{ at: string; lesson: string; question: string }> = []
  try {
    qs = JSON.parse(fs.readFileSync(f, "utf8"))
  } catch {
    /* none */
  }
  qs.push({ at: new Date().toISOString(), lesson: lesson.id, question: `I keep missing "${missed.join("; ")}" on the ${lesson.topic} lesson. Can you explain how you would approach it?` })
  fs.writeFileSync(f, JSON.stringify(qs.slice(-100), null, 2), { mode: 0o600 })
}

export interface LessonResult {
  id: string
  topic: string
  level: number
  first: { pass: boolean; score: number; detail: string; missed: string[]; model: string | null; latencyMs: number; error?: string }
  retry?: { pass: boolean; score: number; detail: string; missed: string[]; latencyMs: number; error?: string }
}

export async function runCurriculum(opts: { ids?: string[]; retry?: boolean } = {}) {
  const started = new Date().toISOString()
  const list = LESSONS.filter((l) => !opts.ids?.length || opts.ids.includes(l.id))
  const results: LessonResult[] = []
  for (const l of list) {
    const t = await companionTurn({ text: `${WITNESS_DIRECTIVE}\n\nTask: ${l.prompt}`, channel: "curriculum", remember: false, maxSteps: 2, devMode: l.grader.kind === "code" })
    const g1 = t.ok ? await gradeLesson(l, t.reply, t.actions) : { score: 0, pass: false, missed: ["model reply"], detail: t.error ?? "model error" }
    const r: LessonResult = { id: l.id, topic: l.topic, level: l.level, first: { ...g1, model: t.model, latencyMs: t.latencyMs, error: t.error } }
    if (!g1.pass && t.ok) {
      await storeLesson(l, g1)
      if (opts.retry !== false) {
        const t2 = await companionTurn({ text: `${WITNESS_DIRECTIVE}\n\nYou attempted this before and missed: ${g1.missed.join("; ")}. Lesson learned: ${l.hint}\n\nTask: ${l.prompt}`, channel: "curriculum", remember: false, maxSteps: 2, devMode: l.grader.kind === "code" })
        const g2 = t2.ok ? await gradeLesson(l, t2.reply, t2.actions) : { score: 0, pass: false, missed: ["model reply"], detail: t2.error ?? "model error" }
        r.retry = { ...g2, latencyMs: t2.latencyMs, error: t2.error }
        if (!g2.pass) fileQuestion(l, g2.missed)
      }
    }
    results.push(r)
  }
  const graded = results.filter((r) => !r.first.detail.startsWith("ungraded"))
  const firstPass = graded.filter((r) => r.first.pass).length
  const finalPass = graded.filter((r) => r.first.pass || r.retry?.pass).length
  const run = { started, finished: new Date().toISOString(), lessons: results.length, graded: graded.length, firstTryPass: firstPass, afterRetryPass: finalPass, firstTryRate: graded.length ? firstPass / graded.length : null, afterRetryRate: graded.length ? finalPass / graded.length : null, results }
  fs.mkdirSync(path.join(curDir(), "runs"), { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(curDir(), "runs", `${started.replace(/[:.]/g, "-")}.json`), JSON.stringify(run, null, 2), { mode: 0o600 })
  safeAudit("curriculum_run", { lessons: run.lessons, graded: run.graded, firstTryPass: firstPass, afterRetryPass: finalPass })
  return run
}

export function latestRun() {
  try {
    const d = path.join(curDir(), "runs")
    const f = fs.readdirSync(d).filter((x) => x.endsWith(".json")).sort().pop()
    return f ? JSON.parse(fs.readFileSync(path.join(d, f), "utf8")) : null
  } catch {
    return null
  }
}

export function operatorQuestions() {
  try {
    return JSON.parse(fs.readFileSync(path.join(curDir(), "questions.json"), "utf8")) as Array<{ at: string; lesson: string; question: string }>
  } catch {
    return []
  }
}
