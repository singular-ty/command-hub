"use client"

/**
 * Minimal markdown → React renderer for model replies. No HTML sink: everything becomes React elements/text (escaped
 * by React). Supports fenced code (with copy), headings, lists, quotes, paragraphs, inline code, bold, italic and
 * http(s) links. Anything else stays plain text.
 */
import { Fragment, useState, type ReactNode } from "react"
import { CheckIcon, CopyIcon } from "@/components/ui/icons"

export type Block =
  | { kind: "code"; lang: string; code: string; open: boolean }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; text: string }
  | { kind: "para"; text: string }

/** Block-level parse. An unterminated fence (still streaming) becomes an open code block. */
export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r/g, "").split("\n")
  const out: Block[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) out.push({ kind: "para", text: para.join("\n") })
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const fence = l.match(/^\s*```\s*([\w+#.-]*)\s*$/)
    if (fence) {
      flush()
      const body: string[] = []
      let j = i + 1
      while (j < lines.length && !/^\s*```\s*$/.test(lines[j])) body.push(lines[j++])
      out.push({ kind: "code", lang: fence[1] || "", code: body.join("\n"), open: j >= lines.length })
      i = j
      continue
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      flush()
      out.push({ kind: "heading", level: h[1].length, text: h[2] })
      continue
    }
    const li = l.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/)
    if (li) {
      flush()
      const ordered = /\d/.test(li[1])
      const prev = out[out.length - 1]
      if (prev && prev.kind === "list" && prev.ordered === ordered) prev.items.push(li[2])
      else out.push({ kind: "list", ordered, items: [li[2]] })
      continue
    }
    const q = l.match(/^>\s?(.*)$/)
    if (q) {
      flush()
      const prev = out[out.length - 1]
      if (prev && prev.kind === "quote") prev.text += "\n" + q[1]
      else out.push({ kind: "quote", text: q[1] })
      continue
    }
    if (!l.trim()) flush()
    else para.push(l)
  }
  flush()
  return out
}

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*|_[^_\n]+_)|(\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\))/g

export function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let k = 0
  for (const m of text.matchAll(INLINE)) {
    const i = m.index ?? 0
    if (i > last) out.push(text.slice(last, i))
    const t = m[0]
    if (m[1]) out.push(<code key={k++} className="cai-icode">{t.slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={k++}>{t.slice(2, -2)}</strong>)
    else if (m[3]) out.push(<em key={k++}>{t.slice(1, -1)}</em>)
    else if (m[4]) {
      const label = t.slice(1, t.indexOf("]("))
      out.push(
        <a key={k++} href={m[5]} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-dotted underline-offset-2">
          {label}
        </a>,
      )
    }
    last = i + t.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function withBreaks(text: string) {
  return text.split("\n").map((line, i) => (
    <Fragment key={i}>
      {i ? <br /> : null}
      {renderInline(line)}
    </Fragment>
  ))
}

export function CodeBlock({ lang, code, open }: { lang: string; code: string; open?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="cai-code group">
      <div className="cai-code-bar">
        <span>{lang || "code"}{open ? " · streaming…" : ""}</span>
        <button
          type="button"
          aria-label="Copy code"
          className="ghost-btn !py-0.5"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1200)
            })
          }}
        >
          {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />} {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  )
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="cai-md">
      {parseBlocks(text).map((b, i) => {
        if (b.kind === "code") return <CodeBlock key={i} lang={b.lang} code={b.code} open={b.open} />
        if (b.kind === "heading") {
          const cls = b.level <= 2 ? "cai-h2" : "cai-h3"
          return <div key={i} className={cls} role="heading" aria-level={b.level}>{renderInline(b.text)}</div>
        }
        if (b.kind === "list") {
          const items = b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)
          return b.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>
        }
        if (b.kind === "quote") return <blockquote key={i}>{withBreaks(b.text)}</blockquote>
        return <p key={i}>{withBreaks(b.text)}</p>
      })}
    </div>
  )
}

/** Hide qwen3-style <think> blocks; an unclosed one means the model is still reasoning. */
export function visibleReply(raw: string): { text: string; thinking: boolean } {
  let t = raw.replace(/<think>[\s\S]*?<\/think>/g, "")
  const open = t.indexOf("<think>")
  const thinking = open >= 0
  if (thinking) t = t.slice(0, open)
  t = t.replace(/```companion-action\s*\n[\s\S]*?(```|$)/g, "")
  return { text: t.trimStart(), thinking }
}
