/** Small, dependency-free Markdown renderer for hub docs. HTML is escaped. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function inline(raw: string): string {
  const escaped = escapeHtml(raw)
  const codes: string[] = []
  const withCodes = escaped.replace(/`([^`]+)`/g, (_, code: string) => {
    const i = codes.length
    codes.push(`<code>${code}</code>`)
    return `\u0000C${i}\u0000`
  })
  const linked = withCodes.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g,
    (_m, label: string, href: string) => {
      const safeHref = href.replace(/"/g, "")
      const attr = safeHref.startsWith("http")
        ? ` href="${safeHref}" target="_blank" rel="noreferrer noopener"`
        : ` href="${safeHref}"`
      return `<a${attr}>${label}</a>`
    },
  )
  const bold = linked.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
  const em = bold.replace(/(^|[^\*])\*([^*]+)\*/g, "$1<em>$2</em>")
  return em.replace(/\u0000C(\d+)\u0000/g, (_m, i: string) => codes[Number(i)] ?? "")
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line)
}

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "")
  return trimmed.split("|").map((cell) => cell.trim())
}

function renderTable(rows: string[]): string {
  if (rows.length < 2) return ""
  const header = splitRow(rows[0])
  const body = rows.slice(2).map(splitRow)
  const thead = `<thead><tr>${header.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead>`
  const tbody = `<tbody>${body
    .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
    .join("")}</tbody>`
  return `<div class="docs-table-wrap"><table>${thead}${tbody}</table></div>`
}

export function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n")
  const out: string[] = []
  let i = 0
  let paragraph: string[] = []
  let list: { kind: "ul" | "ol"; items: string[] } | null = null
  let quote: string[] = null as string[] | null

  const flushParagraph = () => {
    if (!paragraph.length) return
    out.push(`<p>${inline(paragraph.join(" "))}</p>`)
    paragraph = []
  }
  const flushList = () => {
    if (!list) return
    const tag = list.kind
    out.push(`<${tag}>${list.items.map((item) => `<li>${inline(item)}</li>`).join("")}</${tag}>`)
    list = null
  }
  const flushQuote = () => {
    if (!quote) return
    out.push(`<blockquote>${quote.map((q) => `<p>${inline(q)}</p>`).join("")}</blockquote>`)
    quote = null
  }
  const flushAll = () => {
    flushParagraph()
    flushList()
    flushQuote()
  }

  while (i < lines.length) {
    const line = lines[i]
    if (line.startsWith("```")) {
      flushAll()
      const fenceLang = escapeHtml(line.slice(3).trim())
      const buf: string[] = []
      i += 1
      while (i < lines.length && !lines[i].startsWith("```")) {
        buf.push(lines[i])
        i += 1
      }
      const langClass = fenceLang ? ` class="language-${fenceLang}"` : ""
      out.push(`<pre><code${langClass}>${escapeHtml(buf.join("\n"))}</code></pre>`)
      i += 1
      continue
    }
    if (/^\s*\|.+\|\s*$/.test(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      flushAll()
      const rows = [line, lines[i + 1]]
      i += 2
      while (i < lines.length && /^\s*\|.+\|\s*$/.test(lines[i])) {
        rows.push(lines[i])
        i += 1
      }
      out.push(renderTable(rows))
      continue
    }
    if (/^\s*---+\s*$/.test(line)) {
      flushAll()
      out.push("<hr />")
      i += 1
      continue
    }
    const heading = /^(#{1,4})\s+(.+)$/.exec(line)
    if (heading) {
      flushAll()
      const level = heading[1].length
      const text = heading[2].trim()
      const id = text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-")
      out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`)
      i += 1
      continue
    }
    const ul = /^\s*[-*]\s+(.+)$/.exec(line)
    if (ul) {
      flushParagraph()
      flushQuote()
      if (!list || list.kind !== "ul") {
        flushList()
        list = { kind: "ul", items: [] }
      }
      list.items.push(ul[1])
      i += 1
      continue
    }
    const ol = /^\s*\d+\.\s+(.+)$/.exec(line)
    if (ol) {
      flushParagraph()
      flushQuote()
      if (!list || list.kind !== "ol") {
        flushList()
        list = { kind: "ol", items: [] }
      }
      list.items.push(ol[1])
      i += 1
      continue
    }
    const bq = /^\s*>\s?(.*)$/.exec(line)
    if (bq) {
      flushParagraph()
      flushList()
      quote = quote ?? []
      if (bq[1]) quote.push(bq[1])
      i += 1
      continue
    }
    if (!line.trim()) {
      flushAll()
      i += 1
      continue
    }
    flushList()
    flushQuote()
    paragraph.push(line.trim())
    i += 1
  }
  flushAll()
  return out.join("\n")
}

export function markdownToSearchText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#>*_|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}
