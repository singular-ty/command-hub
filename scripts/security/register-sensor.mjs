#!/usr/bin/env node
/**
 * Register / revoke a Heimdall sensor in the hub registry (owner tool, run on the hub host).
 *   node scripts/security/register-sensor.mjs add <sensor_id> --hmac           → prints the new secret ONCE to stdout
 *   node scripts/security/register-sensor.mjs add <sensor_id> --ecdsa <pub.pem>
 *   node scripts/security/register-sensor.mjs revoke <sensor_id>
 *   node scripts/security/register-sensor.mjs list
 * Registry: HEIMDALL_SENSOR_REGISTRY or local-data/heimdall/sensors.json (0600).
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

const file = process.env.HEIMDALL_SENSOR_REGISTRY?.trim() || path.join(process.cwd(), "local-data", "heimdall", "sensors.json")
const read = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")).sensors ?? [] } catch { return [] } }
const write = (s) => { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.writeFileSync(file, JSON.stringify({ sensors: s }, null, 2) + "\n", { mode: 0o600 }) }
const [cmd, id, flag, arg] = process.argv.slice(2)
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
const list = read()
if (cmd === "list") {
  for (const s of list) console.log(`${s.sensor_id}\t${s.alg}\t${s.revoked ? "REVOKED" : "active"}\t${s.registered_at ?? ""}`)
} else if (cmd === "add" && id && ID_RE.test(id)) {
  if (list.some((s) => s.sensor_id === id)) { console.error("sensor already registered (revoke first)"); process.exit(2) }
  if (flag === "--hmac") {
    const secret = crypto.randomBytes(32).toString("hex")
    list.push({ sensor_id: id, alg: "hmac-sha256", secret_hex: secret, registered_at: new Date().toISOString() })
    write(list)
    process.stdout.write(secret + "\n")
  } else if (flag === "--ecdsa" && arg) {
    const pem = fs.readFileSync(arg, "utf8")
    crypto.createPublicKey(pem)
    list.push({ sensor_id: id, alg: "ecdsa-p256-sha256", public_key_pem: pem, registered_at: new Date().toISOString() })
    write(list)
    console.error("registered")
  } else { console.error("need --hmac or --ecdsa <pub.pem>"); process.exit(2) }
} else if (cmd === "revoke" && id) {
  const s = list.find((x) => x.sensor_id === id)
  if (!s) { console.error("unknown sensor"); process.exit(2) }
  s.revoked = true; s.revoked_at = new Date().toISOString(); write(list); console.error("revoked")
} else { console.error("usage: add <id> --hmac | add <id> --ecdsa <pub.pem> | revoke <id> | list"); process.exit(2) }
