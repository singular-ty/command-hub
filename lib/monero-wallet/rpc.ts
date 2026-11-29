/**
 * monero-wallet-rpc client (localhost only) — JSON-RPC 2.0 over HTTP with RFC 2617 digest auth
 * (monero-wallet-rpc --rpc-login user:pass). Methods used: get_version, get_balance, get_address,
 * create_address, transfer. Docs: https://docs.getmonero.org/rpc-library/wallet-rpc/
 *
 * Env: MONERO_WALLET_RPC_URL (default http://127.0.0.1:18088/json_rpc — must be loopback or
 * host.docker.internal), MONERO_WALLET_RPC_USER, MONERO_WALLET_RPC_PASSWORD.
 * The wallet file, seed and password never touch the hub; only the RPC login does.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"

export interface WalletEnv {
  [k: string]: string | undefined
}
export interface WalletHooks {
  env?: WalletEnv
  fetchImpl?: typeof fetch
  timeoutMs?: number
  cwd?: string
  now?: () => number
}

export const PICONERO = BigInt(1000000000000)

export function wallUrl(h?: WalletHooks): string | null {
  const env = h?.env ?? process.env
  const raw = env.MONERO_WALLET_RPC_URL?.trim()
  if (!raw) return null
  return raw
}

export function isLoopbackUrl(u: string): boolean {
  try {
    const host = new URL(u).hostname.replace(/^\[|\]$/g, "").toLowerCase()
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host.startsWith("127.") || host === "host.docker.internal"
  } catch {
    return false
  }
}

/** XMR decimal string → piconero BigInt (12 decimals, no float rounding). */
export function xmrToAtomic(xmr: string): bigint {
  const s = xmr.trim()
  if (!/^\d+(\.\d{1,12})?$/.test(s)) throw new Error("amount must be a decimal XMR value with at most 12 decimals")
  const [i, f = ""] = s.split(".")
  return BigInt(i) * PICONERO + BigInt((f + "000000000000").slice(0, 12))
}

export function atomicToXmr(a: bigint | number | string): string {
  const v = BigInt(a)
  const i = v / PICONERO
  const f = (v % PICONERO).toString().padStart(12, "0").replace(/0+$/, "")
  return f ? `${i}.${f}` : `${i}`
}

const B58 = /^[1-9A-HJ-NP-Za-km-z]+$/
/** Mainnet standard (4…, 95), subaddress (8…, 95), integrated (4…, 106). Structural check only. */
export function validateXmrAddress(a: string): { ok: boolean; kind?: "standard" | "subaddress" | "integrated"; reason?: string } {
  const s = a.trim()
  if (!B58.test(s)) return { ok: false, reason: "not base58" }
  if (s.length === 95 && s[0] === "4") return { ok: true, kind: "standard" }
  if (s.length === 95 && s[0] === "8") return { ok: true, kind: "subaddress" }
  if (s.length === 106 && s[0] === "4") return { ok: true, kind: "integrated" }
  return { ok: false, reason: "not a mainnet Monero address (expect 95 chars starting 4/8, or 106 starting 4)" }
}

function md5(s: string) {
  return crypto.createHash("md5").update(s).digest("hex")
}

export function parseDigestChallenge(h: string): Record<string, string> {
  const out: Record<string, string> = {}
  const body = h.replace(/^Digest\s+/i, "")
  const re = /(\w+)=(?:"([^"]*)"|([^,\s]*))/g
  let m: RegExpExecArray | null
  while ((m = re.exec(body))) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? ""
  return out
}

/** Build an Authorization: Digest header (qop=auth, MD5) — RFC 2617 §3.2.2. */
export function digestHeader(opts: { user: string; pass: string; method: string; uri: string; challenge: Record<string, string>; cnonce?: string; nc?: string }): string {
  const { user, pass, method, uri, challenge } = opts
  const realm = challenge.realm ?? ""
  const nonce = challenge.nonce ?? ""
  const nc = opts.nc ?? "00000001"
  const cnonce = opts.cnonce ?? crypto.randomBytes(8).toString("hex")
  const ha1 = md5(`${user}:${realm}:${pass}`)
  const ha2 = md5(`${method}:${uri}`)
  const qop = (challenge.qop ?? "").split(",").map((x) => x.trim()).includes("auth") ? "auth" : ""
  const response = qop ? md5(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : md5(`${ha1}:${nonce}:${ha2}`)
  const parts = [`username="${user}"`, `realm="${realm}"`, `nonce="${nonce}"`, `uri="${uri}"`, `response="${response}"`, `algorithm=MD5`]
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`)
  if (challenge.opaque) parts.push(`opaque="${challenge.opaque}"`)
  return `Digest ${parts.join(", ")}`
}

export interface RpcResult<T> {
  ok: boolean
  status: "complete" | "not_configured" | "refused" | "error"
  result?: T
  error?: string
}

export async function walletRpc<T>(method: string, params: Record<string, unknown> = {}, h?: WalletHooks): Promise<RpcResult<T>> {
  const url = wallUrl(h)
  if (!url) return { ok: false, status: "not_configured", error: "not_configured: set MONERO_WALLET_RPC_URL (+ MONERO_WALLET_RPC_USER / _PASSWORD) to a local monero-wallet-rpc" }
  if (!isLoopbackUrl(url)) return { ok: false, status: "refused", error: "refused: MONERO_WALLET_RPC_URL must be loopback (127.0.0.1/localhost/host.docker.internal) — never a remote wallet" }
  const env = h?.env ?? process.env
  const user = env.MONERO_WALLET_RPC_USER?.trim() || ""
  const pass = env.MONERO_WALLET_RPC_PASSWORD ?? ""
  const f = h?.fetchImpl ?? fetch
  const body = JSON.stringify({ jsonrpc: "2.0", id: "0", method, params })
  const uri = new URL(url).pathname || "/json_rpc"
  const doFetch = async (auth?: string) => {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), h?.timeoutMs ?? 30_000)
    try {
      return await f(url, { method: "POST", headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) }, body, signal: ctrl.signal })
    } finally {
      clearTimeout(t)
    }
  }
  try {
    let res = await doFetch()
    if (res.status === 401) {
      const ch = res.headers.get("www-authenticate") || ""
      if (!/^Digest/i.test(ch)) return { ok: false, status: "error", error: "wallet RPC asked for auth but not Digest" }
      if (!user) return { ok: false, status: "error", error: "wallet RPC requires login: set MONERO_WALLET_RPC_USER / _PASSWORD" }
      await res.text().catch(() => "")
      res = await doFetch(digestHeader({ user, pass, method: "POST", uri, challenge: parseDigestChallenge(ch) }))
    }
    if (!res.ok) return { ok: false, status: "error", error: `HTTP ${res.status}` }
    const j = (await res.json()) as { result?: T; error?: { code: number; message: string } }
    if (j.error) return { ok: false, status: "error", error: `${j.error.code}: ${j.error.message}` }
    return { ok: true, status: "complete", result: j.result }
  } catch (e) {
    const err = e as Error
    return { ok: false, status: "error", error: err.name === "AbortError" ? "timeout" : err.message }
  }
}
