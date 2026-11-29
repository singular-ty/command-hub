import { describe, expect, it } from "vitest"
import path from "path"
import { frontmatterToMeta, isDocStatus, parseFrontmatter } from "@/lib/docs/frontmatter"
import { buildHubDocNav, loadHubDocs } from "@/lib/docs/load-hub-docs"
import { markdownToSearchText, renderMarkdown } from "@/lib/docs/markdown"
import { DOC_STATUSES, type DocStatus } from "@/lib/docs/types"

const EXPECTED_STATUS: Record<string, DocStatus> = {
  index: "RUNNABLE",
  install: "RUNNABLE",
  environment: "RUNNABLE",
  security: "PARTIAL",
  "g18-ollama-hermes": "RUNNABLE",
  models: "PARTIAL",
  "stack-health": "PARTIAL",
  companion: "PARTIAL",
  "phone-voice": "PARTIAL",
  vault: "PARTIAL",
  brain: "PARTIAL",
  compute: "PARTIAL",
  intel: "PARTIAL",
  offsec: "PARTIAL",
  signalframe: "PARTIAL",
  heimdall: "PARTIAL",
  "axios-truth-lens": "PARTIAL",
  "voice-mcp": "PLANNED",
  "kairos-deploy": "PLANNED",
  harmonic: "PARTIAL",
  marketplace: "PARTIAL",
  nex: "PARTIAL",
}

describe("hub docs frontmatter", () => {
  it("parses YAML-ish frontmatter and rejects unknown statuses", () => {
    const parsed = parseFrontmatter("---\ntitle: Hello\nstatus: PARTIAL\n---\nBody\n")
    expect(parsed.data.title).toBe("Hello")
    expect(parsed.body.trim()).toBe("Body")
    expect(isDocStatus("IN PROGRESS")).toBe(true)
    expect(isDocStatus("DONE")).toBe(false)
    expect(() => frontmatterToMeta({ title: "X", status: "SHIPPED" }, "x")).toThrow(/Invalid docs status/)
  })
})

describe("markdown renderer", () => {
  it("renders headings, tables, code, links, and escapes HTML", () => {
    const html = renderMarkdown(
      [
        "# Title",
        "",
        "See [docs](/docs/install) and `SECURE_MODE`.",
        "",
        "```bash",
        "cp .env.example .env.local",
        "```",
        "",
        "| Name | Status |",
        "|---|---|",
        "| vault | PARTIAL |",
        "",
        "<script>alert(1)</script>",
      ].join("\n"),
    )
    expect(html).toContain("<h1 id=\"title\">Title</h1>")
    expect(html).toContain('href="/docs/install"')
    expect(html).toContain("<code>SECURE_MODE</code>")
    expect(html).toContain("<table>")
    expect(html).toContain("<td>PARTIAL</td>")
    expect(html).toContain("cp .env.example .env.local")
    expect(html).toContain("&lt;script&gt;")
    expect(html).not.toContain("<script>alert")
  })

  it("builds search text without fences", () => {
    expect(markdownToSearchText("Hello `TOKEN`\n```\nsecret\n```\n")).toContain("TOKEN")
    expect(markdownToSearchText("Hello `TOKEN`\n```\nsecret\n```\n")).not.toContain("secret")
  })
})

describe("hub documentation catalog", () => {
  const docs = loadHubDocs(path.join(process.cwd(), "docs", "hub"))

  it("loads every markdown page with unique slugs and valid badges", () => {
    expect(docs.length).toBeGreaterThanOrEqual(20)
    const slugs = docs.map((d) => d.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const doc of docs) {
      expect(DOC_STATUSES, doc.slug).toContain(doc.status)
      expect(doc.title.length).toBeGreaterThan(0)
      expect(doc.body.length).toBeGreaterThan(40)
      expect(doc.section.length).toBeGreaterThan(0)
    }
  })

  it("uses the audit-capped badges for the local-AI and squad lanes", () => {
    for (const [slug, status] of Object.entries(EXPECTED_STATUS)) {
      const doc = docs.find((d) => d.slug === slug)
      expect(doc, slug).toBeTruthy()
      expect(doc?.status, slug).toBe(status)
    }
    expect(docs.find((d) => d.slug === "companion")?.status).not.toBe("RUNNABLE")
    expect(docs.find((d) => d.slug === "models")?.status).not.toBe("RUNNABLE")
    expect(docs.find((d) => d.slug === "kairos-deploy")?.status).toBe("PLANNED")
    expect(docs.find((d) => d.slug === "voice-mcp")?.status).toBe("PLANNED")
    expect(docs.find((d) => d.slug === "stack-health")?.status).toBe("PARTIAL")
  })

  it("documents Stack Health as an unmerged PR and a 404 on the running image", () => {
    const body = docs.find((d) => d.slug === "stack-health")?.body ?? ""
    expect(body).toMatch(/PR #3/)
    expect(body).toMatch(/STACK_HEALTH_DEGRADED_MS/)
    expect(body).toMatch(/STACK_HEALTH_TIMEOUT_MS/)
    expect(body).toMatch(/CLOUD_QUOTA_EXHAUSTED/)
    expect(body).toMatch(/CURSOR_WEEKLY_QUOTA/)
    expect(body).toMatch(/PHONE_STT_URL/)
    expect(body).toMatch(/on-failure:5/)
    expect(body).toMatch(/404/)
    expect(body).toMatch(/unmerged|not merged/i)
    expect(body).toMatch(/untested on the G18|not tested on the G18/i)
  })

  it("records NEX G18 benches as observed measurements, not estimates", () => {
    const body = docs.find((d) => d.slug === "g18-ollama-hermes")?.body ?? ""
    expect(body).toMatch(/11:10/)
    expect(body).toMatch(/11:14 PT/)
    expect(body).toMatch(/61\.40/)
    expect(body).toMatch(/qwen3\.8:27b/)
    expect(body).toMatch(/Hermes Agent v0\.23\.5/)
    expect(body).toMatch(/0\.40\.19/)
    expect(body).toMatch(/OBSERVED/)
  })

  it("builds a searchable nav grouped by section", () => {
    const nav = buildHubDocNav(docs)
    const titles = nav.map((s) => s.title)
    expect(titles).toContain("Getting Started")
    expect(titles).toContain("Local AI")
    expect(nav[0]?.title).toBe("Getting Started")
    const allText = nav.flatMap((s) => s.items).map((i) => i.text).join(" ")
    expect(allText.toLowerCase()).toContain("ollama")
  })

  it("does not embed secret-like values", () => {
    const joined = docs.map((d) => d.body).join("\n")
    expect(joined).not.toMatch(/sk-[A-Za-z0-9]{10,}/)
    expect(joined).not.toMatch(/gsk_[A-Za-z0-9]{10,}/)
    expect(joined).not.toMatch(/xai-[A-Za-z0-9]{10,}/)
    expect(joined).not.toMatch(/AKIA[0-9A-Z]{8,}/)
    expect(joined).not.toMatch(/-----BEGIN /)
  })
})
