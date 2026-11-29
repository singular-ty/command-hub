/**
 * iKy install-by-default: compose overlay, install/launch scripts, container-host allowlist,
 * install-mode reporting and console helpers. No network; no real iKy contacted here
 * (the live run is recorded in docs/progress — see docs/IKY_INTEGRATION.md).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync, spawnSync } from "node:child_process"
import { describe, expect, it } from "vitest"
import { IKY_MODULES, IKY_UPSTREAM_COMMIT } from "@/lib/offsec/iky/catalog"
import { ikyBaseUrl, isAllowedContainerHost } from "@/lib/offsec/iky/client"
import { ikyInstallInfo } from "@/lib/offsec/iky/install"
import { ikyBackendState, ladderView, moduleState } from "@/components/offsec/iky-console"

const ROOT = path.resolve(__dirname, "..")
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("docker-compose.iky.yml overlay", () => {
  const y = read("docker-compose.iky.yml")
  it("publishes iKy API and Redis on loopback only", () => {
    expect(y).toMatch(/- "127\.0\.0\.1:5000:5000"/)
    expect(y).toMatch(/- "127\.0\.0\.1:56379:6379"/)
    expect(y).not.toMatch(/^\s*- "(5000|56379):/m)
    expect(y).not.toMatch(/0\.0\.0\.0/)
  })
  it("is additive: does not redefine the hub's ports, env_file or OLLAMA settings", () => {
    const code = y.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n")
    const hub = code.slice(code.indexOf("\n  hub:"), code.indexOf("\n  iky-backend:\n"))
    expect(hub).not.toMatch(/ports:|env_file|OLLAMA|\.env\.local/)
    expect(hub).toMatch(/IKY_API_URL=\$\{IKY_API_URL:-http:\/\/iky-backend:5000\}/)
  })
  it("builds from the operator's out-of-tree checkout (no vendored iKy) and keeps keys in iKy's store", () => {
    expect(y).toMatch(/context: \$\{IKY_SRC_DIR:\?/)
    expect(y).toMatch(/backend\/factories\/apikeys\.json:\/app\/factories\/apikeys\.json/)
    expect(y).toMatch(/redis:7-alpine@sha256:[0-9a-f]{64}/)
  })
  it("the base compose file is untouched by the overlay design", () => {
    expect(read("docker-compose.yml")).not.toMatch(/iky/i)
  })
})

describe("pinned upstream commit is consistent everywhere", () => {
  for (const f of ["scripts/iky/install-iky.sh", "scripts/iky/iky-native.sh"]) {
    it(f, () => expect(read(f)).toContain(`IKY_PIN="${IKY_UPSTREAM_COMMIT}"`))
  }
  it("no iKy source is vendored into the hub tree", () => {
    const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n")
    expect(tracked.filter((f) => /(^|\/)(celery_worker\.py|module_registry\.py|apikeys(_default)?\.json)$/.test(f))).toEqual([])
  })
})

describe("launch scripts", () => {
  it("hub-start.sh starts iKy by default with a --no-iky / HUB_WITH_IKY=0 opt-out, never fatal", () => {
    const s = read("scripts/hub-start.sh")
    expect(s).toMatch(/--no-iky\) WITH_IKY=0/)
    expect(s).toMatch(/WITH_IKY="\$\{HUB_WITH_IKY:-1\}"/)
    expect(s).toMatch(/iky-native\.sh" start; then :; else/)
    expect(s).toMatch(/export IKY_OSINT_ENABLED="\$\{IKY_OSINT_ENABLED:-0\}"/)
  })
  it("hub-up.sh uses the overlay by default and drops it with --no-iky", () => {
    const s = read("scripts/hub-up.sh")
    expect(s).toMatch(/FILES\+=\(-f docker-compose\.iky\.yml\)/)
    expect(s).toMatch(/--no-iky\) WITH_IKY=0/)
    expect(s).not.toMatch(/\.env\.local\s*>|OLLAMA_BASE_URL=/)
  })
  it("scripts parse (bash -n)", () => {
    for (const f of ["scripts/hub-up.sh", "scripts/iky/install-iky.sh", "scripts/iky/iky-native.sh", "scripts/hub-start.sh"]) {
      expect(spawnSync("bash", ["-n", path.join(ROOT, f)]).status, f).toBe(0)
    }
  })
  it("install-iky.sh refuses a checkout inside the hub repo", () => {
    const r = spawnSync("bash", [path.join(ROOT, "scripts/iky/install-iky.sh"), "--dir", path.join(ROOT, ".iky")], { encoding: "utf8" })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/refusing --dir inside the hub repo/)
  })
  it("install-iky.sh --check reports a missing install without network or changes", () => {
    const d = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "iky-chk-")), "iky")
    const r = spawnSync("bash", [path.join(ROOT, "scripts/iky/install-iky.sh"), "--check", "--dir", d], { encoding: "utf8" })
    expect(r.status).toBe(0)
    expect(r.stderr).toMatch(/not installed/)
    expect(fs.existsSync(d)).toBe(false)
  })
  it("iky-native.sh start refuses honestly when not installed", () => {
    const r = spawnSync("bash", [path.join(ROOT, "scripts/iky/iky-native.sh"), "start"], {
      encoding: "utf8",
      env: { ...process.env, IKY_SRC_DIR: path.join(os.tmpdir(), "no-such-iky"), IKY_STATE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "iky-st-")) },
    })
    expect(r.status).toBe(3)
    expect(r.stderr).toMatch(/no iKy venv/)
  })
})

describe("container-host allowlist", () => {
  it("accepts the compose service and Docker Desktop host alias", () => {
    expect(ikyBaseUrl({ IKY_API_URL: "http://iky-backend:5000" })).toEqual({ ok: true, url: "http://iky-backend:5000" })
    expect(ikyBaseUrl({ IKY_API_URL: "http://host.docker.internal:5000" }).ok).toBe(true)
  })
  it("still refuses public and arbitrary hosts", () => {
    expect(ikyBaseUrl({ IKY_API_URL: "http://iky.example.com" }).ok).toBe(false)
    expect(ikyBaseUrl({ IKY_API_URL: "http://other-svc:5000" }).ok).toBe(false)
    expect(ikyBaseUrl({ IKY_API_URL: "http://8.8.8.8:5000" }).ok).toBe(false)
  })
  it("IKY_API_HOST_ALLOW adds single-label names only", () => {
    expect(isAllowedContainerHost("other-svc", { IKY_API_HOST_ALLOW: "other-svc" })).toBe(true)
    expect(isAllowedContainerHost("evil.example.com", { IKY_API_HOST_ALLOW: "evil.example.com" })).toBe(false)
  })
})

describe("install info + console helpers", () => {
  it("derives the install mode from IKY_API_URL only", () => {
    expect(ikyInstallInfo({ IKY_API_URL: "http://iky-backend:5000" }).mode).toBe("compose-overlay")
    expect(ikyInstallInfo({ IKY_API_URL: "http://127.0.0.1:5000" }).mode).toBe("native-loopback")
    expect(ikyInstallInfo({}).mode).toBe("unset-default")
    expect(ikyInstallInfo({ IKY_API_URL: "http://192.168.1.20:5000" }).mode).toBe("lan")
    expect(ikyInstallInfo({}).pinnedCommit).toBe(IKY_UPSTREAM_COMMIT)
  })
  it("backend state never claims running without a running status", () => {
    expect(ikyBackendState(null)).toBe("checking")
    expect(ikyBackendState({ ok: false, error: "unauthorized" })).toBe("hub-auth")
    expect(ikyBackendState({ ok: true, iky: { running: false, url: null, reason: "bad url", startSteps: [] } })).toBe("not-configured")
    expect(ikyBackendState({ ok: true, iky: { running: false, url: "http://127.0.0.1:5000", reason: "down", startSteps: [] } })).toBe("not-running")
    expect(ikyBackendState({ ok: true, iky: { running: true, url: "http://iky-backend:5000", modules: ["github"], keyFieldsSet: [] } })).toBe("running")
  })
  it("ladder strip mirrors the server's stages", () => {
    const scope = { id: "scope-1", active: true, authorizedTargets: ["testuser12345"] }
    const ok = ladderView({ stage1Enabled: true, scope, selector: "testuser12345", attestation: "authorized under scope scope-1" })
    expect(ok.map((r) => r.ok)).toEqual([true, true, true])
    const bad = ladderView({ stage1Enabled: false, scope, selector: "someoneelse", attestation: "" })
    expect(bad.map((r) => r.ok)).toEqual([false, false, false])
  })
  it("module board marks upstream-broken and unknown honestly", () => {
    const gitlab = IKY_MODULES.find((m) => m.id === "gitlab")!
    const github = IKY_MODULES.find((m) => m.id === "github")!
    expect(moduleState(gitlab, undefined)).toBe("upstream-broken")
    expect(moduleState(github, undefined)).toBe("unknown")
    expect(moduleState(github, { running: true, url: "x", modules: ["github"], keyFieldsSet: null })).toBe("served")
    expect(moduleState(github, { running: true, url: "x", modules: [], keyFieldsSet: null })).toBe("not-served")
  })
})
