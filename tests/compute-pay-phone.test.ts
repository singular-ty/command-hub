/**
 * Compute · Pay · Phone (G18, 2026-11-29): pod spend cap + tunnel-only policy, Monero wallet RPC
 * (digest auth, caps, human approval), phone consent/TCPA guard. Real code paths, temp ledgers,
 * a loopback node:http peer for the digest handshake. Live network checks are opt-in (LIVE_NET=1).
 */
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { PROVIDERS, checkCreate, readPodGate } from "@/lib/pod-providers"
import { recordClose, recordCreate, expiredEntries, committedUsd, loadLedger } from "@/lib/pod-providers/spend-cap"
import { assertTunnelOnly, TunnelPolicyError } from "@/lib/pod-providers/tunnel"
import { runpodCreateBody } from "@/lib/pod-providers/runpod"
import { vastCreateBody, vastProvider } from "@/lib/pod-providers/vast"
import { akashSdl, akashProvider, pickBid, usdHourToUactPerBlock, uactPerBlockToUsdHour, parseGpuPrices } from "@/lib/pod-providers/akash"
import { atomicToXmr, digestHeader, isLoopbackUrl, parseDigestChallenge, validateXmrAddress, walletRpc, xmrToAtomic } from "@/lib/monero-wallet/rpc"
import { approvePayment, capCheck, loadPayments, rejectPayment, requestPayment } from "@/lib/monero-wallet/payments"
import { checkOutbound, handleInbound, recordConsent, withDisclosure, normalizeNumber, loadConsent } from "@/lib/phone-privacy/consent"
import { sendSms, jidToNumber } from "@/lib/phone-privacy/jmp"
import { silentLinkStatus } from "@/lib/phone-privacy/silentlink"

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cpp-"))
}
const SSH_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBk2c0b8lYqv1z2Xw8o3n4m5p6q7r8s9t0u1v2w3x4y5 hub@g18"
// structurally valid mainnet-shaped address (95 chars, starts with 4, base58 alphabet)
const ADDR = "4" + "A".repeat(94)

describe("pod spend gate + hard cap", () => {
  it("blocks without allow file, without phrase, without budget, and when expired", () => {
    const dir = tmp()
    const env = { SPEND_GATE_FILE: path.join(dir, "allow"), POD_LEDGER_FILE: path.join(dir, "ledger.json") }
    expect(readPodGate({ env }).approved).toBe(false)
    fs.writeFileSync(env.SPEND_GATE_FILE, "budget_usd=5\n")
    expect(readPodGate({ env }).reason).toMatch(/i-approve-spend/)
    fs.writeFileSync(env.SPEND_GATE_FILE, "i-approve-spend\n")
    expect(readPodGate({ env }).reason).toMatch(/budget_usd/)
    fs.writeFileSync(env.SPEND_GATE_FILE, "i-approve-spend\nbudget_usd=5\nexpires=2020-01-01\n")
    expect(readPodGate({ env }).reason).toMatch(/expired/)
  })

  it("reserves price × hours, enforces min(budget, POD_SPEND_CAP_USD), settles actual on close, finds expired", () => {
    const dir = tmp()
    const t0 = Date.parse("2026-11-29T16:00:00Z")
    let now = t0
    const env = { SPEND_GATE_FILE: path.join(dir, "allow"), POD_LEDGER_FILE: path.join(dir, "ledger.json"), POD_SPEND_CAP_USD: "3" }
    const h = { env, now: () => now }
    fs.writeFileSync(env.SPEND_GATE_FILE, "i-approve-spend\nbudget_usd=5\nexpires=2027-01-01\n")
    expect(readPodGate(h).capUsd).toBe(3)
    expect(checkCreate(0.5, 4, h)).toMatchObject({ allowed: true, reserveUsd: 2 })
    recordCreate({ provider: "vast", podId: "111", label: "t", usdPerHour: 0.5, maxHours: 4 }, h)
    expect(committedUsd(loadLedger(h))).toBe(2)
    const d = checkCreate(0.5, 3, h)
    expect(d.allowed).toBe(false)
    expect(d.reason).toMatch(/hard cap/)
    expect(checkCreate(0.5, 100, h).reason).toMatch(/maxHours/)
    expect(checkCreate(0, 1, h).allowed).toBe(false)
    now = t0 + 30 * 60_000
    const closed = recordClose("vast", "111", h)
    expect(closed?.actualUsd).toBe(0.25)
    expect(committedUsd(loadLedger(h))).toBe(0.25)
    recordCreate({ provider: "runpod", podId: "p2", label: "t", usdPerHour: 0.2, maxHours: 1 }, h)
    expect(expiredEntries(h)).toHaveLength(0)
    now += 61 * 60_000
    expect(expiredEntries(h).map((e) => e.podId)).toEqual(["p2"])
  })
})

describe("tunnel-only pod specs", () => {
  it("refuses any port other than 22/tcp", () => {
    expect(() => assertTunnelOnly(["22/tcp"])).not.toThrow()
    expect(() => assertTunnelOnly(["11434/http"])).toThrow(TunnelPolicyError)
    expect(() => assertTunnelOnly(["22/tcp", "8888/http"])).toThrow(/tunnel-only/)
  })
  it("Runpod body: Community Cloud, SSH only, Ollama on loopback", () => {
    const b = runpodCreateBody({ offerId: "NVIDIA GeForce RTX 4090", usdPerHour: 0.34, maxHours: 1 }, {})
    expect(b.cloud).toBe("COMMUNITY")
    expect(b.ports).toEqual(["22/tcp"])
    expect(b.startSsh).toBe(true)
    expect(b.env.OLLAMA_HOST).toBe("127.0.0.1:11434")
  })
  it("Vast body: ssh runtype, no -p port mappings", () => {
    const b = vastCreateBody({}, {})
    expect(b.runtype).toBe("ssh")
    expect(Object.keys(b.env).some((k) => k.startsWith("-p"))).toBe(false)
  })
  it("Akash SDL: exactly one exposed port (22), pricing ceiling, key-only SSH; refuses without a key", () => {
    const sdl = akashSdl({ offerId: "rtx4090", usdPerHour: 0.6, maxHours: 2, sshPublicKey: SSH_KEY }, {})
    expect(sdl.match(/- port: /g)).toHaveLength(1)
    expect(sdl).toContain("- port: 22")
    expect(sdl).toContain("PasswordAuthentication no")
    expect(sdl).toContain(`amount: ${usdHourToUactPerBlock(0.6, {})}`)
    expect(sdl).not.toMatch(/11434\s*\n\s*as:/)
    expect(() => akashSdl({ offerId: "h100", usdPerHour: 2, maxHours: 1 }, {})).toThrow(/SSH public key/)
    expect(uactPerBlockToUsdHour(usdHourToUactPerBlock(2.5, {}), {})).toBeCloseTo(2.5, 2)
  })
  it("Akash bid picker takes the cheapest open bid at or under the ceiling", () => {
    const mk = (p: string, amt: string, state = "open") => ({ bid: { id: { dseq: "1", gseq: 1, oseq: 1, provider: p }, price: { denom: "uact", amount: amt }, state } })
    expect(pickBid([mk("a", "900"), mk("b", "700"), mk("c", "500", "closed"), mk("d", "2000")], 1000)?.bid?.id?.provider).toBe("b")
    expect(pickBid([mk("d", "2000")], 1000)).toBeNull()
    expect(parseGpuPrices({ models: [{ vendor: "nvidia", model: "h100", ram: "80Gi", price: { avg: 2.78 } }, { model: "rtx4090", price: { avg: 0.34 } }] }).map((o) => o.offerId)).toEqual(["rtx4090", "h100"])
  })
})

describe("providers stay not_configured without keys (no network)", () => {
  for (const p of Object.values(PROVIDERS)) {
    it(`${p.id}: status + create`, async () => {
      const s = await p.status({ env: {} })
      expect(s.state).toBe("not_configured")
      expect(s.keyPresent).toBe(false)
      const c = await p.create({ offerId: "x", usdPerHour: 1, maxHours: 1 }, { env: {} })
      expect(c.status).toBe("not_configured")
      expect(JSON.stringify(s)).not.toMatch(/Bearer|x-api-key:/)
    })
  }
})

describe("Monero wallet RPC", () => {
  it("converts XMR ↔ piconero exactly and validates address shapes", () => {
    expect(xmrToAtomic("1.5").toString()).toBe("1500000000000")
    expect(xmrToAtomic("0.000000000001").toString()).toBe("1")
    expect(atomicToXmr(BigInt(1500000000000))).toBe("1.5")
    expect(() => xmrToAtomic("1e3")).toThrow()
    expect(validateXmrAddress(ADDR)).toMatchObject({ ok: true, kind: "standard" })
    expect(validateXmrAddress("8" + "B".repeat(94)).kind).toBe("subaddress")
    expect(validateXmrAddress("bc1qxyz").ok).toBe(false)
    expect(validateXmrAddress("4" + "0".repeat(94)).ok).toBe(false)
  })

  it("digest header matches the RFC 2617 §3.5 example", () => {
    const ch = parseDigestChallenge('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"')
    const hdr = digestHeader({ user: "Mufasa", pass: "Circle Of Life", method: "GET", uri: "/dir/index.html", challenge: ch, cnonce: "0a4f113b", nc: "00000001" })
    expect(hdr).toContain('response="6629fae49393a05397450978507c4ef1"')
  })

  it("refuses non-loopback wallets and reports not_configured", async () => {
    expect(isLoopbackUrl("http://127.0.0.1:18088/json_rpc")).toBe(true)
    expect(isLoopbackUrl("http://10.0.0.5:18088/json_rpc")).toBe(false)
    expect((await walletRpc("get_version", {}, { env: {} })).status).toBe("not_configured")
    expect((await walletRpc("get_version", {}, { env: { MONERO_WALLET_RPC_URL: "http://wallet.example.com:18088/json_rpc" } })).status).toBe("refused")
  })

  it("completes a digest handshake + JSON-RPC call against a loopback HTTP peer", async () => {
    const srv = http.createServer((req, res) => {
      const auth = req.headers.authorization || ""
      if (!auth.startsWith("Digest ")) {
        res.writeHead(401, { "WWW-Authenticate": 'Digest qop="auth",algorithm=MD5,realm="monero-rpc",nonce="abc123",stale=false' })
        return res.end()
      }
      const p = parseDigestChallenge(auth)
      const expected = digestHeader({ user: "hub", pass: "s3cret", method: "POST", uri: "/json_rpc", challenge: { realm: "monero-rpc", nonce: "abc123", qop: "auth" }, cnonce: p.cnonce, nc: p.nc })
      if (!expected.includes(`response="${p.response}"`)) {
        res.writeHead(401)
        return res.end()
      }
      let body = ""
      req.on("data", (d) => (body += d))
      req.on("end", () => {
        const j = JSON.parse(body)
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ id: j.id, jsonrpc: "2.0", result: { method_seen: j.method } }))
      })
    })
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()))
    const port = (srv.address() as { port: number }).port
    try {
      const env = { MONERO_WALLET_RPC_URL: `http://127.0.0.1:${port}/json_rpc`, MONERO_WALLET_RPC_USER: "hub", MONERO_WALLET_RPC_PASSWORD: "s3cret" }
      const ok = await walletRpc<{ method_seen: string }>("get_balance", {}, { env })
      expect(ok).toMatchObject({ ok: true, result: { method_seen: "get_balance" } })
      const bad = await walletRpc("get_balance", {}, { env: { ...env, MONERO_WALLET_RPC_PASSWORD: "wrong" } })
      expect(bad.ok).toBe(false)
    } finally {
      srv.close()
    }
  })
})

describe("Monero payments: caps + human approval", () => {
  it("sending is disabled by default", () => {
    const dir = tmp()
    const r = requestPayment({ address: ADDR, amountXmr: "0.1", vendor: "Mullvad" }, { env: { XMR_PAYMENTS_FILE: path.join(dir, "p.json") } })
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/disabled/)
  })
  it("per-payment + daily caps, typed confirmation, failure recorded when the wallet is not configured", async () => {
    const dir = tmp()
    const env = { XMR_PAYMENTS_FILE: path.join(dir, "p.json"), XMR_SEND_CAP_PER_TX: "0.5", XMR_SEND_CAP_DAILY: "0.6" }
    const h = { env }
    expect(requestPayment({ address: ADDR, amountXmr: "0.7", vendor: "x" }, h).error).toMatch(/per-payment cap/)
    const r = requestPayment({ address: ADDR, amountXmr: "0.25", vendor: "Silent.link", memo: "eSIM top-up" }, h)
    expect(r.ok).toBe(true)
    const id = r.payment!.id
    expect((await approvePayment(id, { amountXmr: "0.2", addressTail: ADDR.slice(-6) }, h)).error).toMatch(/amount does not match/)
    expect((await approvePayment(id, { amountXmr: "0.25", addressTail: "zzzzzz" }, h)).error).toMatch(/tail does not match/)
    const res = await approvePayment(id, { amountXmr: "0.25", addressTail: ADDR.slice(-6) }, h)
    expect(res.ok).toBe(false)
    expect(res.payment?.state).toBe("failed")
    expect(res.error).toMatch(/not_configured/)
    // record a payment already sent today and check the daily cap
    const list = loadPayments(h)
    list.push({ ...list[0], id: "sent-1", state: "sent", decidedAt: new Date().toISOString(), amountAtomic: xmrToAtomic("0.5").toString() })
    fs.writeFileSync(env.XMR_PAYMENTS_FILE, JSON.stringify(list))
    expect(capCheck(xmrToAtomic("0.2"), h).reason).toMatch(/daily cap/)
    const r2 = requestPayment({ address: ADDR, amountXmr: "0.05", vendor: "x" }, h)
    expect(rejectPayment(r2.payment!.id, h).ok).toBe(true)
  })
})

describe("phone consent / TCPA guard", () => {
  const LA_NOON = Date.parse("2026-11-29T20:00:00Z") // 12:00 PST
  const LA_LATE = Date.parse("2026-11-30T06:30:00Z") // 22:30 PST
  it("requires consent, written consent for marketing, calling hours, honors STOP", () => {
    const dir = tmp()
    let now = LA_NOON
    const h = { env: { PHONE_CONSENT_FILE: path.join(dir, "c.json") }, now: () => now }
    expect(normalizeNumber("(415) 555-0100")).toBe("+14155550100")
    expect(checkOutbound({ to: "+14155550100", kind: "informational", channel: "sms" }, h).reasons).toContain("no consent on record for this number")
    expect(recordConsent({ number: "+14155550100", kinds: ["marketing"], written: false, method: "verbal on call", timezone: "America/Los_Angeles" }, h).error).toMatch(/WRITTEN/)
    expect(recordConsent({ number: "+14155550100", kinds: ["informational"], written: false, method: "texted START", timezone: "Mars/Base" }, h).error).toMatch(/timezone/)
    expect(recordConsent({ number: "+14155550100", kinds: ["informational"], written: false, method: "texted START to opt in", timezone: "America/Los_Angeles" }, h).ok).toBe(true)
    expect(checkOutbound({ to: "+14155550100", kind: "informational", channel: "sms" }, h).allowed).toBe(true)
    expect(checkOutbound({ to: "+14155550100", kind: "marketing", channel: "sms" }, h).allowed).toBe(false)
    now = LA_LATE
    expect(checkOutbound({ to: "+14155550100", kind: "informational", channel: "voice" }, h).reasons.join()).toMatch(/08:00–21:00/)
    now = LA_NOON
    expect(handleInbound("+14155550100", "STOP", h)).toBe(true)
    expect(checkOutbound({ to: "+14155550100", kind: "informational", channel: "sms" }, h).reasons.join()).toMatch(/opted out/)
    expect(loadConsent(h).consents[0].revokedAt).toBeTruthy()
  })
  it("adds the automated-sender disclosure and opt-out line once", () => {
    const t = withDisclosure("Your pod finished.", { env: { PHONE_SENDER_NAME: "S3v3n" } })
    expect(t).toBe("[Automated message from S3v3n's assistant] Your pod finished. Reply STOP to opt out.")
    expect(withDisclosure(t, { env: { PHONE_SENDER_NAME: "S3v3n" } })).toBe(t)
  })
  it("JMP send is blocked without consent and not_configured without XMPP creds; Silent.link not_configured", async () => {
    const dir = tmp()
    const h = { env: { PHONE_CONSENT_FILE: path.join(dir, "c.json") }, now: () => LA_NOON }
    expect((await sendSms({ to: "+14155550100", body: "hi", kind: "informational" }, h)).status).toBe("blocked")
    recordConsent({ number: "+14155550100", kinds: ["informational"], written: true, method: "signed web form", timezone: "America/Los_Angeles" }, h)
    expect((await sendSms({ to: "+14155550100", body: "hi", kind: "informational" }, h)).status).toBe("not_configured")
    expect(jidToNumber("+14155550100@cheogram.com/x")).toBe("+14155550100")
    expect((await silentLinkStatus({ env: {} })).state).toBe("not_configured")
  })
})

const LIVE = process.env.LIVE_NET === "1"
describe.skipIf(!LIVE)("live public market reads (LIVE_NET=1)", () => {
  it("Vast.ai offers (public search, no key)", async () => {
    const r = await vastProvider.offers({ gpu: "RTX 4090", limit: 5 }, { env: {} })
    expect(r.ok).toBe(true)
    expect(r.data!.length).toBeGreaterThan(0)
    expect(r.data![0].usdPerHour).toBeGreaterThan(0)
  }, 30_000)
  it("Akash GPU price feed (public, no key)", async () => {
    const r = await akashProvider.offers({}, { env: {} })
    expect(r.ok, r.error).toBe(true)
    expect(r.data!.length).toBeGreaterThan(0)
  }, 30_000)
})
