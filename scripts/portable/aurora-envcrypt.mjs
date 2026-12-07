/**
 * AURORA PORTABLE: encrypted env container (docs/AURORA_PORTABLE.md).
 *
 * config/env.enc is JSON: scrypt (N=2^17, r=8, p=1) derives a 256-bit key from the operator's passphrase,
 * AES-256-GCM seals the KEY=VALUE text (AAD = format tag). Node's built-in crypto only: the portable Node
 * runtime (checksum-verified at build time) is the only binary involved. Plaintext never touches disk:
 * the launcher decrypts into its own memory and hands values to the hub and Ollama as process env.
 *
 * Pure functions, no I/O, so tests can cover them (tests/aurora-portable-envcrypt.test.ts).
 */
import crypto from "node:crypto"

export const FORMAT = "aurora-env-v1"
export const DEFAULT_KDF = Object.freeze({ N: 2 ** 17, r: 8, p: 1 })
export const MIN_PASSPHRASE = 12

/** @param {string} passphrase @param {Buffer} salt @param {{ N: number, r: number, p: number }} params */
function kdf(passphrase, salt, params) {
  const N = params.N, r = params.r, p = params.p
  return crypto.scryptSync(String(passphrase).normalize("NFKC"), salt, 32, { N, r, p, maxmem: 256 * N * r + 64 * 1024 * 1024 })
}

/**
 * @param {string} plaintext
 * @param {string} passphrase
 * @param {{ N: number, r: number, p: number }} [kdfParams]
 * @returns {string} JSON container
 */
export function encryptEnv(plaintext, passphrase, kdfParams = DEFAULT_KDF) {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE) {
    throw new Error(`passphrase must be at least ${MIN_PASSPHRASE} characters`)
  }
  const salt = crypto.randomBytes(16)
  const iv = crypto.randomBytes(12)
  const key = kdf(passphrase, salt, kdfParams)
  try {
    const c = crypto.createCipheriv("aes-256-gcm", key, iv)
    c.setAAD(Buffer.from(FORMAT))
    const ct = Buffer.concat([c.update(String(plaintext), "utf8"), c.final()])
    return JSON.stringify(
      {
        format: FORMAT,
        kdf: "scrypt",
        N: kdfParams.N,
        r: kdfParams.r,
        p: kdfParams.p,
        cipher: "aes-256-gcm",
        salt: salt.toString("base64"),
        iv: iv.toString("base64"),
        tag: c.getAuthTag().toString("base64"),
        ct: ct.toString("base64"),
        createdAt: new Date().toISOString(),
      },
      null,
      1,
    )
  } finally {
    key.fill(0)
  }
}

/**
 * @param {string | Record<string, any>} container
 * @param {string} passphrase
 * @returns {string} plaintext; throws Error("wrong passphrase or damaged env.enc") on auth failure */
export function decryptEnv(container, passphrase) {
  let j
  try {
    j = typeof container === "string" ? JSON.parse(container) : container
  } catch {
    throw new Error("env.enc is not valid JSON")
  }
  if (!j || j.format !== FORMAT || j.kdf !== "scrypt" || j.cipher !== "aes-256-gcm") throw new Error("env.enc has an unknown format")
  for (const k of ["N", "r", "p"]) {
    if (!Number.isInteger(j[k]) || j[k] < 1) throw new Error("env.enc has bad KDF parameters")
  }
  if (j.N < 2 ** 14 || j.N > 2 ** 20) throw new Error("env.enc KDF cost out of range")
  const key = kdf(passphrase, Buffer.from(j.salt, "base64"), j)
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(j.iv, "base64"))
    d.setAAD(Buffer.from(FORMAT))
    d.setAuthTag(Buffer.from(j.tag, "base64"))
    return Buffer.concat([d.update(Buffer.from(j.ct, "base64")), d.final()]).toString("utf8")
  } catch {
    throw new Error("wrong passphrase or damaged env.enc")
  } finally {
    key.fill(0)
  }
}

/**
 * KEY=VALUE parser with the same rules as scripts/hub-start.sh: never eval'd, `export ` prefix allowed,
 * one level of matching quotes stripped, comments and empty values skipped.
 * @returns {Record<string,string>}
 */
export function parseEnv(text) {
  const out = {}
  for (const raw of String(text).split(/\r?\n/)) {
    let line = raw.trim()
    if (!line || line.startsWith("#")) continue
    if (line.startsWith("export ")) line = line.slice(7).trim()
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    let val = line.slice(eq + 1).trim()
    const m = /^"(.*)"$/.exec(val) || /^'(.*)'$/.exec(val)
    if (m) val = m[1]
    if (!val) continue
    out[key] = val
  }
  return out
}

export function serializeEnv(obj) {
  return Object.keys(obj)
    .sort()
    .map((k) => `${k}=${obj[k]}`)
    .join("\n") + "\n"
}

/** Burned / never-portable keys (owner rule: Shodan, ThinkPad BIOS/NVMe, SIGBOOT keys are excluded). */
export const BURNED_KEY_PATTERNS = [/^SHODAN_/i, /SIGBOOT/i, /BIOS/i, /NVME/i]

/** Env names whose values are host filesystem locations. The launcher re-points these at the USB. */
export const PATH_KEY = /(_DIR|_ROOT|_PATH|_FILE|_HOME|_JAR|_CMD|_STORE|_VAULT|_ADAPTER|_PYTHON|_TRAINER)$/
export function isHostPathValue(v) {
  return /^(\/|~\/|~$|[A-Za-z]:[\\/]|\\\\)/.test(String(v || "").trim())
}

/**
 * Drop burned keys (always) and host-path keys (when stripHostPaths). Returns kept env + dropped names only.
 * @param {Record<string,string>} env
 * @param {{ extraExclude?: RegExp[], stripHostPaths?: boolean }} [opts]
 */
export function filterEnv(env, opts = {}) {
  const kept = {}
  const dropped = { burned: [], hostPath: [], excluded: [] }
  const extra = opts.extraExclude || []
  for (const [k, v] of Object.entries(env)) {
    if (BURNED_KEY_PATTERNS.some((re) => re.test(k))) dropped.burned.push(k)
    else if (extra.some((re) => re.test(k))) dropped.excluded.push(k)
    else if (opts.stripHostPaths && PATH_KEY.test(k) && isHostPathValue(v)) dropped.hostPath.push(k)
    else kept[k] = v
  }
  return { kept, dropped }
}

/** Fresh distinct hub tokens for keys that are missing (never overwrites a present value). */
export const TOKEN_KEYS = ["HUB_API_TOKEN", "HUB_MINT_TOKEN", "HUB_APPROVER_TOKEN", "COMMANDER_TOKEN_SECRET", "AURORA_HUB_KEY"]
export function addMissingTokens(env) {
  const out = { ...env }
  const added = []
  for (const k of TOKEN_KEYS) {
    if (!out[k]) {
      out[k] = crypto.randomBytes(32).toString("hex")
      added.push(k)
    }
  }
  return { env: out, added }
}

/** The three hub scopes must be distinct (hub rule). Returns the names of colliding keys. */
export function tokenCollisions(env) {
  const scoped = ["HUB_API_TOKEN", "HUB_MINT_TOKEN", "HUB_APPROVER_TOKEN"].filter((k) => env[k])
  const bad = []
  for (let i = 0; i < scoped.length; i++)
    for (let j = i + 1; j < scoped.length; j++) if (env[scoped[i]] === env[scoped[j]]) bad.push(`${scoped[i]}=${scoped[j]}`)
  return bad
}
