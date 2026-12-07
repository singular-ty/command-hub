import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"

const root = path.resolve(__dirname, "..")
const P = (...p: string[]) => path.join(root, "phone", ...p)
const read = (...p: string[]) => fs.readFileSync(P(...p), "utf8")
const all = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : [path.join(d, e.name)]))

describe("AURORA phone launcher", () => {
  it("SSH door is key-only, LAN/Tailscale-only, forwards only AURORA ports", () => {
    const s = read("laptop", "aurora-sshd.sh")
    for (const k of ["PasswordAuthentication no", "KbdInteractiveAuthentication no", "PermitRootLogin no", "AllowTcpForwarding local", "GatewayPorts no", "sk-ssh-ed25519@openssh.com"]) expect(s).toContain(k)
    expect(s).toMatch(/AllowUsers \$USER@192\.168\.0\.0\/16 .*\$USER@100\.64\.0\.0\/10/)
    expect(s).toMatch(/PermitOpen 127\.0\.0\.1:3300/)
    expect(s).not.toMatch(/PermitOpen[^\n]*:3100|PermitOpen[^\n]*:3200|PermitOpen[^\n]*:8000/)
  })
  it("share server refuses non-private addresses", () => {
    const r = spawnSync(process.execPath, [P("termux", "aurora-share-server.mjs"), "--file", P("README-START-HERE.md"), "--host", "8.8.8.8"], { encoding: "utf8" })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/refusing/)
  })
  it("menu has the four modes", () => {
    const m = read("termux", "AURORA")
    for (const k of ["Run here", "Deploy to laptop", "Share nearby", "Remote in"]) expect(m).toContain(k)
  })
  it("no secrets or private keys in phone/", () => {
    for (const f of all(P())) {
      if (f.endsWith(".png")) continue
      const s = fs.readFileSync(f, "utf8")
      expect(s, f).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY/)
      expect(s, f).not.toMatch(/\b(xai|sk|gsk|pplx)-[A-Za-z0-9]{20,}/)
      expect(s, f).not.toMatch(/HUB_API_TOKEN=\S{8,}/)
    }
  })
  it("README covers every step and contains no password", () => {
    const r = read("README-START-HERE.md")
    for (const k of ["Termux:Widget", "Mode 1", "Mode 2", "Mode 3", "Mode 4", "Pair another", "Tailscale", "YubiKey", "If something fails"]) expect(r).toContain(k)
    expect(read("README-START-HERE.txt")).toBe(r)
    expect(r).not.toMatch(/password is [^\s`]{6,}/i)
  })
  it("public tunnels are never used", () => {
    for (const f of all(P())) {
      if (f.endsWith(".png") || /README|OPEN-ME/.test(f)) continue
      expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/ngrok|cloudflared|localtunnel|serveo|tailscale funnel/i)
    }
  })
})