/**
 * Security batch 2026-11-27: the hub binds loopback by default everywhere it is launched,
 * and scripts read third-party credentials from env only.
 */
import { describe, expect, it } from "vitest"
import fs from "fs"
import path from "path"

const ROOT = path.resolve(__dirname, "..")
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("loopback binding", () => {
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> }
  it("npm run dev and npm start bind 127.0.0.1 unless HUB_HOST overrides", () => {
    expect(pkg.scripts.dev).toMatch(/-H \$\{HUB_HOST:-127\.0\.0\.1\}/)
    expect(pkg.scripts.start).toMatch(/-H \$\{HUB_HOST:-127\.0\.0\.1\}/)
    for (const [k, v] of Object.entries(pkg.scripts)) expect(v, k).not.toMatch(/0\.0\.0\.0/)
  })
  it("docker-compose publishes 3100 on loopback only, with SECURE_MODE", () => {
    const y = read("docker-compose.yml")
    expect(y).toMatch(/- "127\.0\.0\.1:3100:3100"/)
    expect(y).not.toMatch(/- "3100:3100"/)
    expect(y).toMatch(/SECURE_MODE=1/)
  })
  it("hub-start.sh defaults HUB_HOST to 127.0.0.1", () => {
    expect(read("scripts/hub-start.sh")).toMatch(/HOST="\$\{HUB_HOST:-127\.0\.0\.1\}"/)
  })
})

describe("no hardcoded Upstash credentials", () => {
  it("scan-ghostlight-redis reads URL + token from env with no literal fallback", () => {
    const s = read("scripts/scan-ghostlight-redis.ts")
    expect(s).not.toMatch(/upstash\.io/)
    expect(s).not.toMatch(/G_KV_REST_API_TOKEN\s*\|\|\s*["']/)
    expect(s).toMatch(/process\.env\.G_KV_REST_API_TOKEN/)
  })
})
