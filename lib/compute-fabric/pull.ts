/**
 * Pull one registered Ollama tag. The name is sent as JSON to POST /api/pull.
 * It is never passed to a shell. The policy hook sees action "model.pull".
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { defaultPolicy, getPolicyHook } from "./engine.mjs"
import { LOCAL_NODE_ID } from "./nodes"
import { recordReceipt, type ExecutionReceipt } from "./route-log"
import { loadRegistry, probeOllamaTags, resolveOllamaHost, tagsMatch, type ModelEntry } from "@/lib/models/registry"

export const DEFAULT_PULL_POLICY_TIMEOUT_MS = 2000

let timeoutOverride: number | null = null
let activeTag: string | null = null

export function setModelPullPolicyTimeoutMs(ms: number | null): void {
  if (ms == null) {
    timeoutOverride = null
    return
  }
  const n = Number(ms)
  timeoutOverride = Number.isFinite(n) && n > 0 ? n : null
}

export function modelPullPolicyTimeoutMs(): number {
  if (timeoutOverride != null) return timeoutOverride
  const fromEnv = Number(process.env.POLICY_HOOK_TIMEOUT_MS)
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv
  return DEFAULT_PULL_POLICY_TIMEOUT_MS
}

export function pullInProgress(): string | null {
  return activeTag
}

export function __resetPullLockForTests(): void {
  activeTag = null
  timeoutOverride = null
}

export function findRegistryModel(tag: string, env?: Record<string, string | undefined>): ModelEntry | null {
  const wanted = tag.trim()
  if (!wanted) return null
  const registry = loadRegistry(env)
  return registry.models.find((m) => m.ollamaTag && tagsMatch(m.ollamaTag, wanted)) ?? null
}

export function pullSizeLabel(approxSizeGB: number | null | undefined): string {
  return typeof approxSizeGB === "number" && Number.isFinite(approxSizeGB) && approxSizeGB >= 0 ? `${approxSizeGB} GB` : "size unknown"
}

/** Warn only when a recorded size is larger than the registry GPU. No size means no warning. */
export function vramOffloadWarning(approxSizeGB: number | null | undefined, vramGB: number | null | undefined): string | null {
  if (typeof approxSizeGB !== "number" || !Number.isFinite(approxSizeGB)) return null
  if (typeof vramGB !== "number" || !Number.isFinite(vramGB)) return null
  if (approxSizeGB > vramGB) {
    return `This model is about ${approxSizeGB} GB, larger than the ${vramGB} GB GPU. Part of it will run on CPU and be slow.`
  }
  return null
}

/** Keep Ollama's own error line. Drop stack frames. */
export function safePullError(raw: string): string {
  const lines = String(raw || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => !/^at\s+\S+/.test(l) && !l.includes("node_modules") && !l.includes("node:internal"))
  const msg = (lines[0] || "Ollama pull failed").replace(/\s+/g, " ").slice(0, 240)
  return `Ollama pull failed: ${msg}`
}

const VERDICTS = new Set(["allow", "deny", "needs-approval", "frozen"])

type PolicyOut = { verdict: "allow" | "deny" | "needs-approval" | "frozen"; reason: string }

function classify(out: unknown): PolicyOut {
  if (out == null) return { verdict: "deny", reason: "policy hook returned null" }
  if (typeof out !== "object" || Array.isArray(out)) return { verdict: "deny", reason: "policy hook returned a malformed verdict" }
  const rec = out as { verdict?: unknown; reason?: unknown }
  if (rec.verdict == null || String(rec.verdict).trim() === "") return { verdict: "deny", reason: "policy hook returned a malformed verdict" }
  const verdict = String(rec.verdict)
  if (!VERDICTS.has(verdict)) return { verdict: "deny", reason: `policy hook returned an unknown verdict: ${verdict.slice(0, 80)}` }
  return { verdict: verdict as PolicyOut["verdict"], reason: rec.reason != null ? String(rec.reason) : "" }
}

async function consultPullPolicy(tag: string): Promise<PolicyOut> {
  const request = {
    callerId: "models-pull",
    action: "model.pull",
    providerId: "ollama-local",
    model: tag,
    classification: "local-only",
    locality: "local" as const,
  }
  const plain = JSON.parse(JSON.stringify(request)) as typeof request
  const hook = getPolicyHook() || defaultPolicy
  const timeoutMs = modelPullPolicyTimeoutMs()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`policy hook timed out after ${timeoutMs}ms`)
      ;(err as { code?: string }).code = "POLICY_TIMEOUT"
      reject(err)
    }, timeoutMs)
  })
  const invocation = new Promise((resolve, reject) => {
    try {
      const result = hook(plain) as unknown
      if (result && typeof (result as { then?: unknown }).then === "function") {
        ;(result as Promise<unknown>).then(resolve, (err) => {
          const wrapped = err instanceof Error ? err : new Error(String(err))
          ;(wrapped as { policyHookKind?: string }).policyHookKind = "rejected"
          reject(wrapped)
        })
      } else {
        resolve(result)
      }
    } catch (err) {
      const wrapped = err instanceof Error ? err : new Error(String(err))
      ;(wrapped as { policyHookKind?: string }).policyHookKind = "threw"
      reject(wrapped)
    }
  })
  invocation.catch(() => {})
  try {
    return classify(await Promise.race([invocation, timeout]))
  } catch (err) {
    const coded = err as { code?: string; message?: string; policyHookKind?: string }
    if (coded?.code === "POLICY_TIMEOUT") return { verdict: "deny", reason: String(coded.message || "policy hook timed out") }
    const kind = coded?.policyHookKind === "threw" ? "threw" : "rejected"
    const message = err instanceof Error ? err.message : String(err ?? "")
    return { verdict: "deny", reason: `policy hook ${kind}: ${message.slice(0, 200)}` }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export interface PullProgress {
  status: string
  completed: number | null
  total: number | null
}

export interface PullResult {
  ok: boolean
  status: number
  outcome: ExecutionReceipt["outcome"]
  error: string | null
  tag: string
  installed: boolean
  digest: string | null
  sizeLabel: string
  warning: string | null
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null
}

async function readPullStream(
  res: Response,
  onProgress?: (p: PullProgress) => void,
): Promise<{ error: string | null; digest: string | null; sawSuccess: boolean }> {
  let digest: string | null = null
  let error: string | null = null
  let sawSuccess = false
  const take = (obj: Record<string, unknown>) => {
    if (typeof obj.digest === "string" && obj.digest.trim()) digest = obj.digest.trim()
    if (typeof obj.error === "string" && obj.error.trim()) error = obj.error
    const status = typeof obj.status === "string" ? obj.status : ""
    if (status.toLowerCase() === "success") sawSuccess = true
    onProgress?.({ status: status || (error ? "error" : "pulling"), completed: num(obj.completed), total: num(obj.total) })
  }
  const text = res.body ? await new Response(res.body).text() : await res.text()
  for (const line of text.split("\n")) {
    const t = line.trim()
    if (!t) continue
    try {
      const obj = JSON.parse(t) as Record<string, unknown>
      if (obj && typeof obj === "object") take(obj)
    } catch {
      if (!error) error = t.slice(0, 240)
    }
  }
  return { error, digest, sawSuccess }
}

function writeReceipt(
  partial: {
    requestId: string
    tag: string
    verdict: ExecutionReceipt["verdict"]
    outcome: ExecutionReceipt["outcome"]
    totalMs: number
    digest: string | null
  },
  env?: Record<string, string | undefined>,
): void {
  recordReceipt(
    {
      recordType: "execution",
      at: Date.now(),
      requestId: partial.requestId,
      callerId: "models-pull",
      providerId: "ollama-local",
      model: partial.tag,
      nodeId: LOCAL_NODE_ID,
      privacy: "local-only",
      classification: "local-only",
      locality: "local",
      billing: "unmetered",
      verdict: partial.verdict,
      ttftMs: null,
      totalMs: partial.totalMs,
      outcome: partial.outcome,
      streamed: false,
      digest: partial.digest,
    },
    env,
  )
}

export async function pullRegisteredModel(opts: {
  tag: string
  confirm: boolean
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  signal?: AbortSignal
  onProgress?: (p: PullProgress) => void
}): Promise<PullResult> {
  const started = Date.now()
  const tag = String(opts.tag || "").trim()
  const env = opts.env
  const entry = tag ? findRegistryModel(tag, env) : null
  const registry = (() => {
    try {
      return loadRegistry(env)
    } catch {
      return null
    }
  })()
  const sizeLabel = pullSizeLabel(entry?.approxSizeGB)
  const warning = vramOffloadWarning(entry?.approxSizeGB, registry?.hardware.vramGB)
  const base = { tag, installed: false, digest: null as string | null, sizeLabel, warning }

  if (!entry || !entry.ollamaTag) {
    return { ...base, ok: false, status: 400, outcome: "error", error: "model is not in the compute-fabric registry" }
  }
  if (opts.confirm !== true) {
    return { ...base, ok: false, status: 400, outcome: "error", error: "confirm the pull before it starts" }
  }
  if (activeTag) {
    return { ...base, ok: false, status: 409, outcome: "error", error: `A pull is already running for ${activeTag}. Wait for it to finish.` }
  }

  activeTag = entry.ollamaTag
  const requestId = randomUUID()
  try {
    const policy = await consultPullPolicy(entry.ollamaTag)
    if (policy.verdict !== "allow") {
      const failClosed = policy.reason.startsWith("policy hook ")
      const outcome: ExecutionReceipt["outcome"] = failClosed ? "denied" : policy.verdict === "frozen" ? "frozen" : policy.verdict === "needs-approval" ? "needs-approval" : "policy_denied"
      const verdict: ExecutionReceipt["verdict"] = policy.verdict === "frozen" ? "frozen" : policy.verdict === "needs-approval" ? "needs-approval" : "deny"
      writeReceipt({ requestId, tag: entry.ollamaTag, verdict, outcome, totalMs: Date.now() - started, digest: null }, env)
      return { ...base, tag: entry.ollamaTag, ok: false, status: 403, outcome, error: policy.reason || "policy denied the pull" }
    }
    if (opts.signal?.aborted) {
      writeReceipt({ requestId, tag: entry.ollamaTag, verdict: "deny", outcome: "cancelled", totalMs: Date.now() - started, digest: null }, env)
      return { ...base, tag: entry.ollamaTag, ok: false, status: 499, outcome: "cancelled", error: "cancelled" }
    }

    const fetchImpl = opts.fetchImpl ?? fetch
    const host = resolveOllamaHost(env)
    const res = await fetchImpl(`${host}/api/pull`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/x-ndjson" },
      body: JSON.stringify({ model: entry.ollamaTag, stream: true }),
      signal: opts.signal,
    })
    const parsed = await readPullStream(res, opts.onProgress)
    if (!res.ok || parsed.error) {
      const error = safePullError(parsed.error || `HTTP ${res.status}`)
      writeReceipt({ requestId, tag: entry.ollamaTag, verdict: "allow", outcome: "error", totalMs: Date.now() - started, digest: parsed.digest }, env)
      return { ...base, tag: entry.ollamaTag, ok: false, status: res.status || 502, outcome: "error", error, digest: parsed.digest }
    }
    if (!parsed.sawSuccess) {
      const error = safePullError("Ollama ended the pull without status success")
      writeReceipt({ requestId, tag: entry.ollamaTag, verdict: "allow", outcome: "error", totalMs: Date.now() - started, digest: parsed.digest }, env)
      return { ...base, tag: entry.ollamaTag, ok: false, status: 502, outcome: "error", error, digest: parsed.digest }
    }

    const probe = await probeOllamaTags({ env, fetchImpl })
    const installed = probe.reachable && probe.tags.some((name) => tagsMatch(name, entry.ollamaTag as string))
    const outcome: ExecutionReceipt["outcome"] = installed ? "completed" : "error"
    const error = installed ? null : "Ollama reported success but the live tag probe does not list this model"
    writeReceipt({ requestId, tag: entry.ollamaTag, verdict: "allow", outcome, totalMs: Date.now() - started, digest: parsed.digest }, env)
    return { ...base, tag: entry.ollamaTag, ok: installed, status: installed ? 200 : 502, outcome, error, installed, digest: parsed.digest }
  } catch (err) {
    const aborted = opts.signal?.aborted || (err instanceof Error && err.name === "AbortError")
    const outcome: ExecutionReceipt["outcome"] = aborted ? "cancelled" : "error"
    const error = aborted ? "cancelled" : safePullError(err instanceof Error ? err.message : String(err))
    writeReceipt({ requestId, tag: entry.ollamaTag, verdict: "allow", outcome, totalMs: Date.now() - started, digest: null }, env)
    return { ...base, tag: entry.ollamaTag, ok: false, status: aborted ? 499 : 502, outcome, error }
  } finally {
    activeTag = null
  }
}
