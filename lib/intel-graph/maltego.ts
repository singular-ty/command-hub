/**
 * Maltego TRX interop: parse MaltegoTransformRequestMessage XML and build
 * MaltegoTransformResponseMessage / ExceptionMessage XML for our local transforms.
 * Minimal, dependency-free parser for the TRX wire format. It never processes DTDs or
 * external entities (no XXE): a DOCTYPE is rejected outright, only the 5 XML entities decode.
 * Maltego Desktop is Maltego Technologies' product and needs its own license; the native
 * Singular/ty intel graph does not need Maltego at all.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { IntelNodeType } from "./model"
import type { TransformEntity } from "./transforms"

export const MALTEGO_TO_INTEL: Record<string, IntelNodeType> = {
  "maltego.Domain": "domain",
  "maltego.DNSName": "domain",
  "maltego.MXRecord": "domain",
  "maltego.NSRecord": "domain",
  "maltego.Website": "domain",
  "maltego.IPv4Address": "ip",
  "maltego.IPv6Address": "ip",
  "maltego.EmailAddress": "email",
  "maltego.Person": "person",
  "maltego.Alias": "username",
  "maltego.PhoneNumber": "phone",
  "maltego.URL": "url",
  "maltego.Organization": "organization",
  "maltego.Company": "organization",
  "maltego.Location": "location",
  "maltego.Document": "document",
  "maltego.Phrase": "note",
}

export function intelToMaltego(type: IntelNodeType, value: string): string {
  switch (type) {
    case "domain":
      return "maltego.Domain"
    case "ip":
      return value.includes(":") ? "maltego.IPv6Address" : "maltego.IPv4Address"
    case "email":
      return "maltego.EmailAddress"
    case "person":
      return "maltego.Person"
    case "username":
      return "maltego.Alias"
    case "phone":
      return "maltego.PhoneNumber"
    case "url":
      return "maltego.URL"
    case "organization":
      return "maltego.Organization"
    case "location":
      return "maltego.Location"
    case "document":
      return "maltego.Document"
    default:
      return "maltego.Phrase"
  }
}

export function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")
}
function xmlUnescape(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
}
function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`))
  return m ? xmlUnescape(m[2] ?? m[3] ?? "") : null
}

export interface TrxRequest {
  entityType: string
  value: string
  fields: Record<string, string>
  transformFields: Record<string, string>
  softLimit: number | null
}

export function parseTrxRequest(xml: string): TrxRequest {
  if (xml.length > 1_000_000) throw new Error("request_too_large")
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("doctype_not_allowed")
  const req = xml.match(/<MaltegoTransformRequestMessage\b[\s\S]*?<\/MaltegoTransformRequestMessage>/)
  if (!req) throw new Error("not_a_trx_request")
  const body = req[0]
  const ent = body.match(/<Entity\b([^>]*)>([\s\S]*?)<\/Entity>/)
  if (!ent) throw new Error("no_entity")
  const entityType = attr(ent[1], "Type") || "maltego.Phrase"
  const v = ent[2].match(/<Value>([\s\S]*?)<\/Value>/)
  const value = v ? xmlUnescape(v[1]).trim() : ""
  const fields: Record<string, string> = {}
  const af = ent[2].match(/<AdditionalFields>([\s\S]*?)<\/AdditionalFields>/)
  if (af) for (const f of af[1].matchAll(/<Field\b([^>]*)>([\s\S]*?)<\/Field>/g)) {
    const n = attr(f[1], "Name")
    if (n) fields[n] = xmlUnescape(f[2])
  }
  const transformFields: Record<string, string> = {}
  const tf = body.match(/<TransformFields>([\s\S]*?)<\/TransformFields>/)
  if (tf) for (const f of tf[1].matchAll(/<Field\b([^>]*)>([\s\S]*?)<\/Field>/g)) {
    const n = attr(f[1], "Name")
    if (n) transformFields[n] = xmlUnescape(f[2])
  }
  const lim = body.match(/<Limits\b([^>]*)\/?>/)
  const soft = lim ? Number(attr(lim[1], "SoftLimit")) : NaN
  return { entityType, value, fields, transformFields, softLimit: Number.isFinite(soft) && soft > 0 ? soft : null }
}

export function buildTrxResponse(entities: TransformEntity[], messages: string[] = []): string {
  const ents = entities
    .map((e) => {
      const fields = Object.entries({ ...(e.props || {}), "sd.link": e.link, "sd.type": e.type })
        .map(([k, v]) => `<Field Name="${xmlEscape(k)}" DisplayName="${xmlEscape(k)}" MatchingRule="loose">${xmlEscape(String(v))}</Field>`)
        .join("")
      return `<Entity Type="${intelToMaltego(e.type, e.value)}"><Value>${xmlEscape(e.value)}</Value><Weight>100</Weight><AdditionalFields>${fields}</AdditionalFields></Entity>`
    })
    .join("")
  const ui = messages.map((m) => `<UIMessage MessageType="Inform">${xmlEscape(m)}</UIMessage>`).join("")
  return `<MaltegoMessage><MaltegoTransformResponseMessage><Entities>${ents}</Entities><UIMessages>${ui}</UIMessages></MaltegoTransformResponseMessage></MaltegoMessage>`
}

export function buildTrxException(message: string): string {
  return `<MaltegoMessage><MaltegoTransformExceptionMessage><Exceptions><Exception>${xmlEscape(message)}</Exception></Exceptions></MaltegoTransformExceptionMessage></MaltegoMessage>`
}
