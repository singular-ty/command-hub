/**
 * JMP.chat SMS over XMPP (no HTTP API exists): a text to +15551234567 is an XMPP <message> to
 * "+15551234567@cheogram.com" from the JID that owns the JMP number. Inbound texts arrive as
 * messages from "+1…@cheogram.com"; STOP-like replies revoke consent immediately.
 * Env: JMP_XMPP_JID, JMP_XMPP_PASSWORD, optional JMP_XMPP_SERVICE (xmpps://host:5223 or xmpp://host:5222).
 * Voice: JMP's SIP account (outbound) / forward-to-SIP-URI (inbound) — the hub has no SIP user agent yet (PLANNED).
 * Every send passes the consent/TCPA guard and carries the automated-sender disclosure.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { checkOutbound, handleInbound, noteOutbound, withDisclosure, type MsgKind, type PhoneHooks } from "./consent"

export interface JmpHooks extends PhoneHooks {
  /** test seam for the XMPP library loader (defaults to dynamic import of @xmpp/client) */
  loadXmpp?: () => Promise<XmppLib>
  timeoutMs?: number
}

interface XmppEl {
  is(name: string): boolean
  attrs: Record<string, string>
  getChildText(name: string): string | null
}
interface XmppClient {
  on(ev: "stanza", fn: (s: XmppEl) => void): void
  on(ev: "error", fn: (e: Error) => void): void
  start(): Promise<unknown>
  stop(): Promise<unknown>
  send(el: unknown): Promise<unknown>
}
export interface XmppLib {
  client(opts: Record<string, string>): XmppClient
  xml(name: string, attrs?: Record<string, string>, ...children: unknown[]): unknown
}

export function jmpConfig(h?: PhoneHooks): { jid: string; password: string; service: string; domain: string; username: string } | null {
  const env = h?.env ?? process.env
  const jid = env.JMP_XMPP_JID?.trim()
  const password = env.JMP_XMPP_PASSWORD ?? ""
  if (!jid || !password || !/^[^@\s]+@[^@\s/]+$/.test(jid)) return null
  const [username, domain] = jid.split("@")
  const service = env.JMP_XMPP_SERVICE?.trim() || `xmpp://${domain}:5222`
  return { jid, password, service, domain, username }
}

export function numberToJid(e164: string): string {
  return `${e164}@cheogram.com`
}
export function jidToNumber(jid: string): string | null {
  const m = jid.match(/^(\+\d{8,15})@cheogram\.com/i)
  return m ? m[1] : null
}

function inboxFile(h?: PhoneHooks) {
  const env = h?.env ?? process.env
  return env.PHONE_INBOX_FILE?.trim() || path.join(h?.cwd ?? process.cwd(), "local-data", "phone-inbox.json")
}
export function loadInbox(h?: PhoneHooks): Array<{ from: string; body: string; at: string; stop: boolean }> {
  try {
    const j = JSON.parse(fs.readFileSync(inboxFile(h), "utf8"))
    return Array.isArray(j) ? j : []
  } catch {
    return []
  }
}
function appendInbox(from: string, body: string, stop: boolean, h?: PhoneHooks) {
  const list = loadInbox(h)
  list.push({ from, body: body.slice(0, 1600), at: new Date(h?.now ? h.now() : Date.now()).toISOString(), stop })
  const p = inboxFile(h)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(list.slice(-500), null, 2), { mode: 0o600 })
}

async function loadLib(h?: JmpHooks): Promise<XmppLib> {
  if (h?.loadXmpp) return h.loadXmpp()
  const mod = (await import("@xmpp/client")) as unknown as XmppLib & { default?: XmppLib }
  return typeof (mod as Partial<XmppLib>).client === "function" ? mod : (mod.default as XmppLib)
}

async function withSession<T>(h: JmpHooks | undefined, listenMs: number, fn: (c: XmppClient, lib: XmppLib) => Promise<T>): Promise<{ ok: boolean; result?: T; error?: string; received: number }> {
  const cfg = jmpConfig(h)
  if (!cfg) return { ok: false, error: "not_configured: set JMP_XMPP_JID + JMP_XMPP_PASSWORD (the XMPP account that owns your JMP number)", received: 0 }
  let lib: XmppLib
  try {
    lib = await loadLib(h)
  } catch (e) {
    return { ok: false, error: `XMPP library unavailable: ${(e as Error).message}`, received: 0 }
  }
  const c = lib.client({ service: cfg.service, domain: cfg.domain, username: cfg.username, password: cfg.password, resource: "command-hub" })
  let received = 0
  c.on("error", () => {})
  c.on("stanza", (s) => {
    if (!s.is("message")) return
    const from = jidToNumber(s.attrs.from || "")
    const body = s.getChildText("body")
    if (!from || !body) return
    received++
    const stop = handleInbound(from, body, h)
    appendInbox(from, body, stop, h)
  })
  const timer = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), h?.timeoutMs ?? 25_000))
  try {
    await Promise.race([c.start(), timer])
    await c.send(lib.xml("presence"))
    const result = await fn(c, lib)
    if (listenMs > 0) await new Promise((r) => setTimeout(r, listenMs))
    return { ok: true, result, received }
  } catch (e) {
    return { ok: false, error: (e as Error).message, received }
  } finally {
    await c.stop().catch(() => {})
  }
}

export async function sendSms(input: { to: string; body: string; kind: MsgKind }, h?: JmpHooks) {
  const d = checkOutbound({ to: input.to, kind: input.kind, channel: "sms" }, h)
  if (!d.allowed || !d.number) return { ok: false, status: "blocked" as const, reasons: d.reasons }
  if (!jmpConfig(h)) return { ok: false, status: "not_configured" as const, reasons: ["set JMP_XMPP_JID + JMP_XMPP_PASSWORD"] }
  const text = withDisclosure(input.body.slice(0, 1200), h)
  const number = d.number
  const r = await withSession(h, 1500, async (c, lib) => {
    await c.send(lib.xml("message", { type: "chat", to: numberToJid(number) }, lib.xml("body", {}, text)))
    return true
  })
  if (r.ok) noteOutbound(number, "sms", h)
  return { ok: r.ok, status: r.ok ? ("sent" as const) : ("error" as const), reasons: r.error ? [r.error] : [], text, received: r.received }
}

/** Connect briefly to collect inbound texts (offline messages are delivered on login). */
export async function pollInbox(h?: JmpHooks, listenMs = 4000) {
  const r = await withSession(h, listenMs, async () => true)
  return { ok: r.ok, error: r.error, received: r.received, inbox: loadInbox(h).slice(-50) }
}
