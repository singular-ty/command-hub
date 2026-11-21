#!/usr/bin/env node
/**
 * Maltego Desktop "local transform" bridge for the Singular/ty Command Hub.
 * Maltego runs:  node maltego-local-transform.mjs <transformId> <entityValue> [k=v#k2=v2]
 * This posts a TRX request to the hub's /api/intel-graph/trx/<transformId> and prints the
 * MaltegoMessage XML Maltego expects on stdout.
 * Env: HUB_URL (default http://127.0.0.1:3000), HUB_API_TOKEN (required),
 *      MALTEGO_ENTITY_TYPE (optional, e.g. maltego.Domain; default: inferred by the hub).
 * Maltego Desktop is a Maltego Technologies product and requires its own license.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const exception = (m) =>
  `<MaltegoMessage><MaltegoTransformExceptionMessage><Exceptions><Exception>${esc(m)}</Exception></Exceptions></MaltegoTransformExceptionMessage></MaltegoMessage>`

const [transform, value, props = ""] = process.argv.slice(2)
const base = (process.env.HUB_URL || "http://127.0.0.1:3000").replace(/\/$/, "")
const token = process.env.HUB_API_TOKEN || ""
if (!transform || !value) {
  process.stdout.write(exception("usage: maltego-local-transform.mjs <transformId> <entityValue>"))
  process.exit(0)
}
if (!token) {
  process.stdout.write(exception("HUB_API_TOKEN is not set for the Maltego local transform"))
  process.exit(0)
}
const fields = props
  .split("#")
  .map((kv) => kv.split("="))
  .filter(([k, v]) => k && v !== undefined)
  .map(([k, v]) => `<Field Name="${esc(k)}">${esc(v)}</Field>`)
  .join("")
const type = process.env.MALTEGO_ENTITY_TYPE || "maltego.Phrase"
const body = `<MaltegoMessage><MaltegoTransformRequestMessage><Entities><Entity Type="${esc(type)}"><Value>${esc(value)}</Value><AdditionalFields>${fields}</AdditionalFields></Entity></Entities><Limits SoftLimit="200" HardLimit="1000"/></MaltegoTransformRequestMessage></MaltegoMessage>`
try {
  const res = await fetch(`${base}/api/intel-graph/trx/${encodeURIComponent(transform)}`, {
    method: "POST",
    headers: { "content-type": "text/xml", authorization: `Bearer ${token}` },
    body,
    signal: AbortSignal.timeout(60_000),
  })
  process.stdout.write(await res.text())
} catch (e) {
  process.stdout.write(exception(`hub unreachable at ${base}: ${e.message}`))
}
