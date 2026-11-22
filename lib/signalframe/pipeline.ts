/**
 * SignalFrame RAW / FILTERED response pipeline.
 *
 * RAW      = source-preserving: displayContent === rawContent, byte for byte.
 *            No processor runs and nothing is rewritten. It is a display mode,
 *            not a way around any provider's safety behaviour.
 * FILTERED = an explicit, ordered, deterministic processor pipeline whose output
 *            goes ONLY to displayContent. rawContent is never modified.
 *
 * Processors (all deterministic, no network, no model calls):
 *   markdown-normalize  line endings, trailing whitespace, blank-line runs, unclosed code fence
 *   metadata-extract    counts, code-block languages, links, headings
 *   citation-attach     structured citations when the text contains them (never invents any)
 *   pii-mask            OPTIONAL, off by default — masks emails / phones / SSNs / card numbers in display only
 *   audit               sha-256 of raw and display text + processor list
 *
 * If any processor throws, display falls back to rawContent and the error is
 * recorded in processing.errors. The original response is never lost.
 */
import type { Message, MessageProcessing, DisplayMode, Citation, ExtractedMetadata } from "@/types/signalframe"
import { sha256Hex } from "./sha256"
import { nowIso } from "./timestamps"

export type PipelineOptions = {
  /** Mask PII in displayContent. Default false. */
  piiMask?: boolean
  /** Inject a clock for deterministic tests. */
  now?: () => string
  /** Test hook: extra processors appended after the built-ins (e.g. a deliberately failing one). */
  extraProcessors?: Processor[]
}

export type ProcessorContext = {
  text: string
  extracted: ExtractedMetadata
  citations: Citation[]
  audit?: MessageProcessing["audit"]
}

export type Processor = {
  id: string
  version: string
  run: (ctx: ProcessorContext, raw: string) => ProcessorContext
}

// ── markdown-normalize ──────────────────────────────────────────────
export const markdownNormalize: Processor = {
  id: "markdown-normalize",
  version: "1.0.0",
  run(ctx) {
    let t = ctx.text.replace(/\r\n?/g, "\n")
    t = t
      .split("\n")
      .map((l) => l.replace(/[ \t]+$/, ""))
      .join("\n")
    t = t.replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "").replace(/\n+$/, "")
    const fences = (t.match(/^```/gm) || []).length
    if (fences % 2 === 1) t = `${t}\n\`\`\``
    return { ...ctx, text: t }
  },
}

// ── metadata-extract ────────────────────────────────────────────────
const URL_RE = /\bhttps?:\/\/[^\s<>()\]]+[^\s<>()\].,;:!?'"]/g
export const metadataExtract: Processor = {
  id: "metadata-extract",
  version: "1.0.0",
  run(ctx) {
    const t = ctx.text
    const langs: string[] = []
    for (const m of t.matchAll(/^```([\w+-]*)/gm)) {
      // only opening fences carry a language; closing fences are bare
      if (m[1]) langs.push(m[1].toLowerCase())
    }
    const extracted: ExtractedMetadata = {
      chars: t.length,
      words: t.trim() ? t.trim().split(/\s+/).length : 0,
      lines: t ? t.split("\n").length : 0,
      headings: (t.match(/^#{1,6}\s+\S/gm) || []).length,
      codeBlocks: Math.floor((t.match(/^```/gm) || []).length / 2),
      codeLanguages: Array.from(new Set(langs)),
      links: Array.from(new Set(t.match(URL_RE) || [])),
    }
    return { ...ctx, extracted }
  },
}

// ── citation-attach ─────────────────────────────────────────────────
// Recognises (a) markdown links [label](https://...), (b) numbered reference
// lines "[1] https://..." / "1. https://...". Only what is literally present.
export const citationAttach: Processor = {
  id: "citation-attach",
  version: "1.0.0",
  run(ctx) {
    const out: Citation[] = []
    const seen = new Set<string>()
    for (const m of ctx.text.matchAll(/^\s*\[?(\d{1,3})[\].)]\s+(?:(.+?)\s+[-—:]\s+)?(https?:\/\/\S+)\s*$/gm)) {
      const url = m[3]
      if (seen.has(url)) continue
      seen.add(url)
      out.push({ index: Number(m[1]), url, label: m[2]?.trim() || undefined, kind: "reference" })
    }
    for (const m of ctx.text.matchAll(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g)) {
      const url = m[2]
      if (seen.has(url)) continue
      seen.add(url)
      out.push({ url, label: m[1], kind: "link" })
    }
    return { ...ctx, citations: out }
  },
}

// ── pii-mask (optional) ─────────────────────────────────────────────
function luhnOk(digits: string): boolean {
  let sum = 0
  let dbl = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48
    if (dbl) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    dbl = !dbl
  }
  return sum % 10 === 0
}
export const piiMask: Processor = {
  id: "pii-mask",
  version: "1.0.0",
  run(ctx) {
    let t = ctx.text
    t = t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email masked]")
    t = t.replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[ssn masked]")
    t = t.replace(/\b(?:\d[ -]?){13,19}\b/g, (m) => {
      const d = m.replace(/\D/g, "")
      return d.length >= 13 && d.length <= 19 && luhnOk(d) ? `[card masked …${d.slice(-4)}]` : m
    })
    t = t.replace(/(?<!\w)(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}(?!\w)/g, "[phone masked]")
    return { ...ctx, text: t }
  },
}

// ── audit ───────────────────────────────────────────────────────────
export const auditProcessor: Processor = {
  id: "audit",
  version: "1.0.0",
  run(ctx, raw) {
    return {
      ...ctx,
      audit: { rawSha256: sha256Hex(raw), displaySha256: sha256Hex(ctx.text), rawLength: raw.length, displayLength: ctx.text.length },
    }
  },
}

export function filteredProcessors(opts: PipelineOptions = {}): Processor[] {
  const list: Processor[] = [markdownNormalize, metadataExtract, citationAttach]
  if (opts.piiMask) list.push(piiMask)
  if (opts.extraProcessors) list.push(...opts.extraProcessors)
  list.push(auditProcessor)
  return list
}

export type ProcessedContent = Pick<Message, "rawContent" | "displayContent" | "processing">

/** Run the pipeline for one raw string. Never mutates `raw` (strings are immutable; no shared objects returned). */
export function processContent(raw: string, mode: DisplayMode, opts: PipelineOptions = {}): ProcessedContent {
  const processedAt = (opts.now ?? nowIso)()
  if (mode === "raw") {
    return {
      rawContent: raw,
      displayContent: raw,
      processing: { mode: "raw", processors: [], processorVersions: {}, processedAt, errors: [], fallback: false },
    }
  }
  const procs = filteredProcessors(opts)
  let ctx: ProcessorContext = { text: raw, extracted: emptyExtracted(), citations: [] }
  const errors: MessageProcessing["errors"] = []
  const ran: string[] = []
  const versions: Record<string, string> = {}
  for (const p of procs) {
    try {
      ctx = p.run(ctx, raw)
      if (typeof ctx?.text !== "string") throw new Error("processor returned non-string text")
      ran.push(p.id)
      versions[p.id] = p.version
    } catch (err) {
      errors.push({ processor: p.id, message: err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200) })
      break
    }
  }
  if (errors.length > 0) {
    return {
      rawContent: raw,
      displayContent: raw,
      processing: { mode: "filtered", processors: ran, processorVersions: versions, processedAt, errors, fallback: true },
    }
  }
  return {
    rawContent: raw,
    displayContent: ctx.text,
    processing: {
      mode: "filtered",
      processors: ran,
      processorVersions: versions,
      processedAt,
      errors: [],
      fallback: false,
      extracted: ctx.extracted,
      citations: ctx.citations,
      audit: ctx.audit,
      piiMasked: Boolean(opts.piiMask),
    },
  }
}

function emptyExtracted(): ExtractedMetadata {
  return { chars: 0, words: 0, lines: 0, headings: 0, codeBlocks: 0, codeLanguages: [], links: [] }
}

/** Re-derive display for a message from its rawContent. Returns a new object; rawContent identical. */
export function applyDisplayMode<M extends Pick<Message, "rawContent">>(
  message: M,
  mode: DisplayMode,
  opts: PipelineOptions = {},
): M & ProcessedContent {
  return { ...message, ...processContent(message.rawContent, mode, opts) }
}

export function applyDisplayModeToAll<M extends Pick<Message, "rawContent">>(
  messages: readonly M[],
  mode: DisplayMode,
  opts: PipelineOptions = {},
): Array<M & ProcessedContent> {
  return messages.map((m) => applyDisplayMode(m, mode, opts))
}

type FrameLike<M> = { inputMode: DisplayMode; piiMask?: boolean; messages: M[] }

function needsReprocess(m: Pick<Message, "processing">, mode: DisplayMode, pii: boolean): boolean {
  const p = m.processing
  if (!p || p.mode !== mode) return true
  if (mode === "filtered" && Boolean(p.piiMasked) !== pii) return true
  return false
}

/**
 * Bring every message's displayContent in line with its frame's display mode.
 * Messages already in the right mode are returned by reference (no work, no churn).
 * rawContent is carried over untouched.
 */
export function reconcileFrameDisplay<M extends Pick<Message, "rawContent" | "processing">, F extends FrameLike<M>>(
  frames: readonly F[],
  opts: Omit<PipelineOptions, "piiMask"> = {},
): F[] {
  let changed = false
  const out = frames.map((f) => {
    const mode: DisplayMode = f.inputMode === "raw" ? "raw" : "filtered"
    const pii = Boolean(f.piiMask)
    if (!f.messages.some((m) => needsReprocess(m, mode, pii))) return f
    changed = true
    return {
      ...f,
      messages: f.messages.map((m) => (needsReprocess(m, mode, pii) ? applyDisplayMode(m, mode, { ...opts, piiMask: pii }) : m)),
    }
  })
  return changed ? out : (frames as F[])
}
