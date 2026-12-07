/**
 * SignalFrame markdown / HTML-sink safety (security commit A).
 *
 * Finding: the regex-to-HTML helper `lib/signalframe-markdown.ts` is UNREACHABLE from live
 * SignalFrame. It was moved to `lib/_quarantine/signalframe-dormant/` in 3e597cc. Live SignalFrame
 * renders message text as React text children (auto-escaped), never via an HTML sink.
 * MessageBubble was later quarantined on main to `legacy/quarantine/`; live render is
 * `enhanced-frame-window` text child `{m.displayContent}`.
 *
 * These tests lock that in:
 *   1. static: the live /signalframe import graph never reaches the quarantined helper, the
 *      legacy `lib/markdown.ts`, or any raw-HTML sink;
 *   2. static: no non-quarantine source file anywhere imports the quarantined helper;
 *   3. dynamic: hostile fixtures rendered the same way live does (React text child of
 *      displayContent) + RAW/FILTERED pipeline — inert escaped text only.
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { processContent } from "@/lib/signalframe/pipeline"

const ROOT = path.resolve(__dirname, "..", "..")
const EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]

function resolveSpec(fromFile: string, spec: string): string | null {
  let base: string
  if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2))
  else if (spec.startsWith("./") || spec.startsWith("../")) base = path.resolve(path.dirname(fromFile), spec)
  else return null // package import — outside the repo graph
  const candidates = [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => path.join(base, "index" + e))]
  for (const c of candidates) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c
  return null
}

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g

/** Transitive in-repo import graph (static + dynamic + require + re-exports/barrels). */
function importGraph(entries: string[]): Set<string> {
  const seen = new Set<string>()
  const stack = [...entries]
  while (stack.length) {
    const f = stack.pop()!
    if (seen.has(f)) continue
    seen.add(f)
    const src = fs.readFileSync(f, "utf8")
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2] ?? m[3]
      const r = resolveSpec(f, spec)
      if (r && !seen.has(r)) stack.push(r)
    }
  }
  return seen
}

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", ".git"].includes(ent.name)) continue
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) walk(p, out)
    else if (EXTS.includes(path.extname(ent.name))) out.push(p)
  }
  return out
}

const LIVE_ENTRIES = [
  ...walk(path.join(ROOT, "app", "signal", "frame")),
  ...walk(path.join(ROOT, "app", "api", "signalframe")),
]
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join("/")

describe("signalframe markdown: unsafe helper stays quarantined", () => {
  const graph = importGraph(LIVE_ENTRIES)
  const sfFiles = [...graph].filter((f) => /(^|\/)(signalframe|whisper)/i.test(rel(f)))

  it("live entry points were found and the graph covers the SignalFrame workspace", () => {
    expect(LIVE_ENTRIES.length).toBeGreaterThan(0)
    expect([...graph].map(rel)).toContain("components/signalframe/signal-frame-workspace.tsx")
    expect([...graph].map(rel)).toContain("lib/signalframe/pipeline.ts")
  })

  it("old helper is not at its live path and the quarantine copy is excluded from tsc", () => {
    expect(fs.existsSync(path.join(ROOT, "lib", "signalframe-markdown.ts"))).toBe(false)
    expect(fs.existsSync(path.join(ROOT, "lib", "_quarantine", "signalframe-dormant", "DORMANT.md"))).toBe(true)
    const tsconfig = fs.readFileSync(path.join(ROOT, "tsconfig.json"), "utf8")
    expect(tsconfig).toMatch(/"lib\/_quarantine"/)
  })

  it("live /signalframe import graph never reaches the quarantine, the old helper, or lib/markdown.ts", () => {
    const bad = [...graph]
      .map(rel)
      .filter((r) => r.startsWith("lib/_quarantine/") || /signalframe-markdown/.test(r) || r === "lib/markdown.ts")
    expect(bad).toEqual([])
  })

  it("no raw-HTML sink anywhere in the SignalFrame part of the live graph", () => {
    const sinks = /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write\s*\(|new\s+Function\s*\(|\beval\s*\(/
    const hits = sfFiles.filter((f) => sinks.test(fs.readFileSync(f, "utf8"))).map(rel)
    expect(hits).toEqual([])
  })

  it("no source file outside the quarantine imports the quarantined helper (any form)", () => {
    const all = ["app", "components", "lib", "hooks", "server", "utils", "types", "modules", "scripts"]
      .flatMap((d) => walk(path.join(ROOT, d)))
      .filter((f) => !rel(f).startsWith("lib/_quarantine/") && !rel(f).startsWith("legacy/quarantine/"))
    const re = /["'][^"']*(?:_quarantine|signalframe-markdown)[^"']*["']/
    const hits = all.filter((f) => re.test(fs.readFileSync(f, "utf8"))).map(rel)
    expect(hits).toEqual([])
  })

  it("live frame window renders displayContent as a React text child, not HTML", () => {
    const src = fs.readFileSync(path.join(ROOT, "components", "signalframe", "enhanced-frame-window.tsx"), "utf8")
    expect(src).toMatch(/>\{m\.displayContent\}</)
    expect(src).not.toMatch(/__html/)
  })
})

const HOSTILE: Array<[string, string]> = [
  ["script tag", "<script>alert(1)</script>"],
  ["img onerror", '<img src=x onerror="alert(1)">'],
  ["svg onload", "<svg/onload=alert(1)>"],
  ["javascript link", "[x](javascript:alert(1))"],
  ["obfuscated javascript link", "[x](JaVaScRiPt&#58;alert(1))"],
  ["data html link", "[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)"],
  ["crafted attribute breakout", '"><a href="javascript:alert(1)" onclick="alert(2)" style="x:expression(1)">y</a>'],
  ["iframe srcdoc", '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
  ["nested markdown in link label", "[**[`<b onmouseover=alert(1)>`](javascript:void 0)**](https://ok.example)"],
  ["unclosed fence with html", "```html\n<script>alert(1)</script>\n<img src=x onerror=alert(2)>"],
  ["html comment + entity tricks", "<!--><img src=x onerror=alert(1)>--> &lt;script&gt;"],
  ["autolink javascript", "<javascript:alert(1)>"],
]

/**
 * Live SignalFrame (enhanced-frame-window) renders `{m.displayContent}` as a React text child.
 * MessageBubble was quarantined on main; this helper mirrors the live contract.
 */
function renderLiveText(content: string): string {
  return renderToStaticMarkup(
    createElement("div", { className: "whitespace-pre-wrap break-words text-[12px] leading-relaxed" }, content),
  )
}

/** Extract the text-child region (everything between the opening div and its close). */
function contentRegion(html: string): string {
  const marker = 'leading-relaxed">'
  const i = html.indexOf(marker)
  expect(i).toBeGreaterThan(-1)
  const rest = html.slice(i + marker.length)
  return rest.slice(0, rest.indexOf("</div>"))
}

describe("signalframe markdown: hostile fixtures render inert", () => {
  const benign = renderLiveText("BENIGN")
  const CHROME = benign.replace("BENIGN", "")
  for (const [name, payload] of HOSTILE) {
    for (const mode of ["raw", "filtered"] as const) {
      it(`${name} (${mode})`, () => {
        const processed = processContent(payload, mode, { now: () => "2026-11-14T08:00:00.000Z" })
        // RAW/FILTERED never rewrites the source.
        expect(processed.rawContent).toBe(payload)
        // Pipeline never extracts a non-http(s) citation.
        for (const c of processed.processing.citations ?? []) expect(c.url).toMatch(/^https?:\/\//)

        const html = renderLiveText(processed.displayContent)
        const region = contentRegion(html)
        // No element of any kind is created from input — the region is pure escaped text.
        expect(region).not.toMatch(/<[a-zA-Z!/]/)
        // Therefore no live attributes / URLs either, anywhere in the render.
        expect(html).not.toMatch(/<script/i)
        expect(html).not.toMatch(/<(img|iframe|a)\b/i)
        expect(html.replace(region, "")).not.toMatch(/href=/i)
        // Every markup-significant char from input is entity-escaped, so text like `onerror=` or
        // `srcdoc=` can only ever be visible characters, never an attribute.
        expect(region).not.toMatch(/[<>"']/)
        // Wrapper chrome is identical to a benign render: input adds no tags.
        expect(html.replace(region, "")).toBe(CHROME)
        // Text survives (escaped), nothing silently dropped.
        if (payload.includes("<")) expect(region).toContain("&lt;")
      })
    }
  }

  it("benign markdown stays readable as plain text (degrades to text, never HTML)", () => {
    const region = contentRegion(renderLiveText("**bold** and `code` and [ok](https://ok.example)"))
    expect(region).toBe("**bold** and `code` and [ok](https://ok.example)")
  })
})
