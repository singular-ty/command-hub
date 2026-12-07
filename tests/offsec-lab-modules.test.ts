/**
 * osec4 — honest WIP lab invariants. Hard-limit capabilities stay non-functional
 * shells with no runnable binaries; every link to a "real module" resolves to an
 * existing hub page; every advertised binary is actually probed; nothing in the
 * catalogue can execute. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect } from "vitest"
import fs from "fs"
import path from "path"
import { LAB_MODULES, labBins } from "@/lib/offsec/wip-modules"
import { allBins } from "@/lib/offsec/arsenal"
import { hardwareBins } from "@/lib/offsec/hardware"

const byId = new Map(LAB_MODULES.map((m) => [m.id, m]))
const HARD_LIMIT = ["spoofer", "cell-intercept", "sip-diptrunk", "driver-hooks", "leaked-toolkits"]

describe("osec4 coverage", () => {
  it("covers every backlog item exactly once", () => {
    for (const id of [
      "spoofer", "sip-diptrunk", "lora", "phreaking", "kali-adb", "virtualization",
      "forensics", "driver-hooks", "reverse-engineering", "leaked-toolkits",
    ]) {
      expect(byId.has(id), id).toBe(true)
    }
    expect(byId.size).toBe(LAB_MODULES.length)
  })
})

describe("hard limits never become functional", () => {
  it.each(HARD_LIMIT)("%s is a WIP shell with no binaries and a legal limit", (id) => {
    const m = byId.get(id)!
    expect(m.kind).toBe("wip")
    expect(m.bins ?? []).toEqual([])
    expect(m.legalLimit, id).toBeTruthy()
    expect(m.summary).toMatch(/WORK IN PROGRESS|REFERENCE ONLY/)
  })
  it("IMEI and interception shells name the hard line", () => {
    expect(byId.get("spoofer")!.legalLimit).toMatch(/HARD LIMIT/)
    expect(byId.get("spoofer")!.legalLimit).toMatch(/1029/)
    expect(byId.get("cell-intercept")!.legalLimit).toMatch(/2511/)
  })
  it("leaked toolkits are reference-only and package nothing", () => {
    const m = byId.get("leaked-toolkits")!
    expect(m.referenceOnly).toBe(true)
    expect(m.legalLimit).toMatch(/no packaged Shadow Brokers exploits or Kon-Boot/i)
  })
  it("every WIP module is honestly labelled", () => {
    for (const m of LAB_MODULES.filter((x) => x.kind === "wip")) {
      expect(m.summary, m.id).toMatch(/WORK IN PROGRESS|REFERENCE ONLY|SAFE placeholder/)
    }
  })
  it("the catalogue cannot execute anything", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "lib/offsec/wip-modules.ts"), "utf8")
    expect(src).not.toMatch(/child_process|execFile|spawn\(|\beval\(|require\(/)
    expect(src).not.toMatch(/^import /m)
  })
})

describe("links instead of duplicates", () => {
  it("every internal route points to an existing hub page", () => {
    const routed = LAB_MODULES.filter((m) => m.route)
    expect(routed.length).toBeGreaterThanOrEqual(8)
    for (const m of routed) {
      expect(m.route, m.id).toMatch(/^\/[a-z0-9/-]+$/)
      const routeMap = JSON.parse(fs.readFileSync(path.join(process.cwd(), "config/aurora/route-map.json"), "utf8")) as { redirects: { source: string; destination: string }[] }
      const dest = (routeMap.redirects.find((r) => r.source === m.route)?.destination || m.route!).split(/[?#]/)[0]
      const page = path.join(process.cwd(), "app", dest.replace(/^\//, ""), "page.tsx")
      expect(fs.existsSync(page), `${m.id} → ${m.route} → ${dest}`).toBe(true)
    }
  })
  it("external links are https", () => {
    for (const m of LAB_MODULES) if (m.link) expect(m.link, m.id).toMatch(/^https:\/\//)
  })
})

describe("presence probe covers every advertised binary", () => {
  it("labBins ⊆ /api/offsec/tools probe list (no false 'not detected')", () => {
    const probed = new Set([...allBins(), ...hardwareBins(), ...labBins()])
    for (const b of labBins()) expect(probed.has(b), b).toBe(true)
    const route = fs.readFileSync(path.join(process.cwd(), "app/api/offsec/tools/route.ts"), "utf8")
    expect(route).toMatch(/\.\.\.labBins\(\)/)
  })
  it("binaries are safe `which` names", () => {
    for (const b of labBins()) expect(b).toMatch(/^[a-zA-Z0-9._-]+$/)
  })
})

describe("honeypot-dpi card", () => {
  it("is honest, ladder-gated, defensive, and points at real code + docs", () => {
    const m = byId.get("honeypot-dpi")!
    expect(m.kind).toBe("local")
    expect(m.summary).toMatch(/BUILT \+ TESTED/)
    expect(m.summary).toMatch(/OFF by default/)
    expect(m.legalLimit).toMatch(/no hack-back/i)
    expect(m.legalLimit).toMatch(/1030/)
    expect(m.detail.join(" ")).toMatch(/DESIGNED, not built/)
    for (const f of ["scripts/offsec-lab/lab.py", "scripts/offsec-lab/honeypot.py", "scripts/offsec-lab/dpi.py",
                     "scripts/offsec-lab/evidence.py", "docs/offsec/HONEYPOT_DPI.md"]) {
      expect(fs.existsSync(path.join(process.cwd(), f)), f).toBe(true)
    }
  })
})
