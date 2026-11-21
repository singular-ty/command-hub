/**
 * TEST HELPER — a real loopback HTTP server speaking the OpenAI chat-completions
 * wire format. Used to exercise real HTTP adapters end to end (actual TCP,
 * headers, JSON) without a vendor key. It is NOT a vendor model: tests that use
 * it assert transport and gating, never answer quality.
 */
import http from "node:http"
import type { AddressInfo } from "node:net"

export interface SeenRequest {
  url: string
  method: string
  headers: http.IncomingHttpHeaders
  body: Record<string, unknown>
}

export async function startLocalChatServer(reply: (req: SeenRequest) => { status?: number; json: unknown }) {
  const seen: SeenRequest[] = []
  const server = http.createServer((req, res) => {
    let raw = ""
    req.on("data", (c) => (raw += c))
    req.on("end", () => {
      let body: Record<string, unknown> = {}
      try {
        body = raw ? JSON.parse(raw) : {}
      } catch {
        body = {}
      }
      const rec: SeenRequest = { url: req.url || "", method: req.method || "", headers: req.headers, body }
      seen.push(rec)
      const out = reply(rec)
      res.writeHead(out.status ?? 200, { "content-type": "application/json" })
      res.end(JSON.stringify(out.json))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port
  return {
    base: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
