/**
 * Local AI stack health: status classification and live probes.
 * An unreachable target is offline. Nothing here invents online.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, describe, expect, it } from "vitest"
import http from "node:http"
import type { AddressInfo } from "node:net"
import fs from "node:fs"
import path from "node:path"
import { classifyHttpProbe, classifyTcpProbe, overallStatus } from "@/lib/stack-health/classify"
import { collectStackHealth, stackHealthDefaults } from "@/lib/stack-health/probe"

const ROOT = path.resolve(__dirname, "..")

function listen(handler: http.RequestListener): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer(handler)
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as AddressInfo).port
      resolve({ server, port })
    })
  })
}

async function close(server: http.Server): Promise<void> {
  server.closeAllConnections?.()
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
}

describe("stack health classification", () => {
  const degradedMs = 1500

  it("marks a transport failure or timeout offline", () => {
    expect(classifyHttpProbe({ httpStatus: null, latencyMs: 12, error: "network", partial: false, degradedMs })).toBe("offline")
    expect(classifyHttpProbe({ httpStatus: null, latencyMs: 2000, error: "timeout", partial: false, degradedMs })).toBe("offline")
    expect(classifyTcpProbe({ ok: false, latencyMs: 5, error: "network", degradedMs })).toBe("offline")
    expect(classifyTcpProbe({ ok: false, latencyMs: 2000, error: "timeout", degradedMs })).toBe("offline")
  })

  it("marks a fast 2xx online and a slow 2xx degraded", () => {
    expect(classifyHttpProbe({ httpStatus: 200, latencyMs: 40, error: null, partial: false, degradedMs })).toBe("online")
    expect(classifyHttpProbe({ httpStatus: 200, latencyMs: 1500, error: null, partial: false, degradedMs })).toBe("degraded")
    expect(classifyTcpProbe({ ok: true, latencyMs: 4, error: null, degradedMs })).toBe("online")
    expect(classifyTcpProbe({ ok: true, latencyMs: 1500, error: null, degradedMs })).toBe("degraded")
  })

  it("marks a reachable but failing response degraded, including an empty success", () => {
    expect(classifyHttpProbe({ httpStatus: 500, latencyMs: 20, error: null, partial: false, degradedMs })).toBe("degraded")
    expect(classifyHttpProbe({ httpStatus: 404, latencyMs: 20, error: null, partial: false, degradedMs })).toBe("degraded")
    expect(classifyHttpProbe({ httpStatus: 200, latencyMs: 20, error: null, partial: true, degradedMs })).toBe("degraded")
  })

  it("treats an auth gate (401/403) as online when it answers quickly", () => {
    expect(classifyHttpProbe({ httpStatus: 401, latencyMs: 15, error: null, partial: false, degradedMs })).toBe("online")
    expect(classifyHttpProbe({ httpStatus: 403, latencyMs: 15, error: null, partial: false, degradedMs })).toBe("online")
    expect(classifyHttpProbe({ httpStatus: 401, latencyMs: 1800, error: null, partial: false, degradedMs })).toBe("degraded")
  })

  it("rolls services up without calling a partial outage online", () => {
    expect(overallStatus({ ollama: "online", hub: "online", companionChat: "online", whisper: "online" })).toBe("online")
    expect(overallStatus({ ollama: "offline", hub: "offline", companionChat: "offline", whisper: "offline" })).toBe("offline")
    expect(overallStatus({ ollama: "online", hub: "offline", companionChat: "online", whisper: "online" })).toBe("offline")
    expect(overallStatus({ ollama: "offline", hub: "online", companionChat: "online", whisper: "online" })).toBe("degraded")
    expect(overallStatus({ ollama: "degraded", hub: "online", companionChat: "online", whisper: "online" })).toBe("degraded")
  })
})

describe("stack health defaults", () => {
  it("probes Ollama on host.docker.internal:11434 unless host and port are set", () => {
    const d = stackHealthDefaults({})
    expect(d.ollamaUrl).toBe("http://host.docker.internal:11434/api/tags")
    expect(d.hubHost).toBe("127.0.0.1")
    expect(d.hubPort).toBe(3100)
    expect(d.companionUrl).toBe("http://127.0.0.1:3100/api/companion/assistant")
    expect(d.whisperUrl).toBe("http://172.18.0.1:9310/health")
    expect(d.degradedMs).toBe(1500)
    expect(d.timeoutMs).toBe(2000)
  })

  it("honors host, port, and explicit URL overrides", () => {
    const d = stackHealthDefaults({
      STACK_HEALTH_OLLAMA_HOST: "127.0.0.1",
      STACK_HEALTH_OLLAMA_PORT: "11435",
      STACK_HEALTH_HUB_PORT: "3000",
      STACK_HEALTH_WHISPER_URL: "http://127.0.0.1:9310/health",
      STACK_HEALTH_DEGRADED_MS: "50",
      PHONE_STT_URL: "http://10.0.0.8:9310",
    })
    expect(d.ollamaUrl).toBe("http://127.0.0.1:11435/api/tags")
    expect(d.hubPort).toBe(3000)
    expect(d.companionUrl).toBe("http://127.0.0.1:3000/api/companion/assistant")
    expect(d.whisperUrl).toBe("http://127.0.0.1:9310/health")
    expect(d.degradedMs).toBe(50)
    const fromPhone = stackHealthDefaults({ PHONE_STT_URL: "http://127.0.0.1:9310/" })
    expect(fromPhone.whisperUrl).toBe("http://127.0.0.1:9310/health")
  })
})

describe("stack health live probes", () => {
  const servers: http.Server[] = []
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((s) => close(s)))
  })

  it("reports online only for targets that answered, and offline for a closed port", async () => {
    const { server, port } = await listen((req, res) => {
      if (req.url === "/api/tags") {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify({ models: [{ name: "qwen2.5:0.5b" }] }))
        return
      }
      if (req.url === "/api/companion/assistant") {
        res.writeHead(401, { "content-type": "application/json" })
        res.end(JSON.stringify({ ok: false, error: "unauthorized" }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    servers.push(server)

    const closed = await listen((_req, res) => {
      res.writeHead(200)
      res.end("nope")
    })
    const closedPort = closed.port
    await close(closed.server)

    const report = await collectStackHealth({
      STACK_HEALTH_OLLAMA_URL: `http://127.0.0.1:${port}`,
      STACK_HEALTH_HUB_HOST: "127.0.0.1",
      STACK_HEALTH_HUB_PORT: String(port),
      STACK_HEALTH_COMPANION_URL: `http://127.0.0.1:${port}/api/companion/assistant`,
      STACK_HEALTH_WHISPER_URL: `http://127.0.0.1:${closedPort}/health`,
      STACK_HEALTH_DEGRADED_MS: "1500",
      STACK_HEALTH_TIMEOUT_MS: "800",
    })

    expect(report.services.ollama.status).toBe("online")
    expect(report.services.ollama.latencyMs).toBeGreaterThanOrEqual(0)
    expect(report.services.hub.status).toBe("online")
    expect(report.services.companionChat.status).toBe("online")
    expect(report.services.companionChat.detail).toMatch(/401/)
    expect(report.services.whisper.status).toBe("offline")
    expect(report.overall).toBe("degraded")
    expect(report.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(report.services.whisper.checkedAt).toBe(report.checkedAt)
    expect(JSON.stringify(report)).not.toMatch(/Bearer|sk-|token/i)
  })

  it("marks Ollama degraded when it answers with no models, and when it is slow", async () => {
    const empty = await listen((req, res) => {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ models: [] }))
    })
    servers.push(empty.server)
    const emptyReport = await collectStackHealth({
      STACK_HEALTH_OLLAMA_URL: `http://127.0.0.1:${empty.port}`,
      STACK_HEALTH_HUB_HOST: "127.0.0.1",
      STACK_HEALTH_HUB_PORT: String(empty.port),
      STACK_HEALTH_COMPANION_URL: `http://127.0.0.1:${empty.port}/missing`,
      STACK_HEALTH_WHISPER_URL: `http://127.0.0.1:${empty.port}/health`,
      STACK_HEALTH_TIMEOUT_MS: "800",
    })
    expect(emptyReport.services.ollama.status).toBe("degraded")
    expect(emptyReport.services.ollama.detail).toMatch(/no models/i)

    const slow = await listen((_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify({ models: [{ name: "m" }] }))
      }, 120)
    })
    servers.push(slow.server)
    const slowReport = await collectStackHealth({
      STACK_HEALTH_OLLAMA_URL: `http://127.0.0.1:${slow.port}`,
      STACK_HEALTH_HUB_HOST: "127.0.0.1",
      STACK_HEALTH_HUB_PORT: String(slow.port),
      STACK_HEALTH_COMPANION_URL: `http://127.0.0.1:${slow.port}/api/companion/assistant`,
      STACK_HEALTH_WHISPER_URL: `http://127.0.0.1:${slow.port}/health`,
      STACK_HEALTH_DEGRADED_MS: "50",
      STACK_HEALTH_TIMEOUT_MS: "800",
    })
    expect(slowReport.services.ollama.status).toBe("degraded")
    expect(slowReport.services.ollama.detail).toMatch(/slow/i)
  })

  it("marks a hung HTTP target offline on timeout, never online", async () => {
    const hung = await listen(() => {
      /* accept and never answer */
    })
    servers.push(hung.server)
    const report = await collectStackHealth({
      STACK_HEALTH_OLLAMA_URL: `http://127.0.0.1:${hung.port}`,
      STACK_HEALTH_HUB_HOST: "127.0.0.1",
      STACK_HEALTH_HUB_PORT: "1",
      STACK_HEALTH_COMPANION_URL: `http://127.0.0.1:${hung.port}/api/companion/assistant`,
      STACK_HEALTH_WHISPER_URL: `http://127.0.0.1:1/health`,
      STACK_HEALTH_TIMEOUT_MS: "200",
    })
    expect(report.services.ollama.status).toBe("offline")
    expect(report.services.companionChat.status).toBe("offline")
    expect(report.services.whisper.status).toBe("offline")
    expect(report.overall).not.toBe("online")
  })
})

describe("stack health wiring", () => {
  it("publishes GET /api/health as a public route and restarts the hub container with a capped on-failure policy", () => {
    const route = fs.readFileSync(path.join(ROOT, "app/api/health/route.ts"), "utf8")
    expect(route).toMatch(/@public-route/)
    expect(route).not.toMatch(/requireHubAuth/)
    const compose = fs.readFileSync(path.join(ROOT, "docker-compose.yml"), "utf8")
    expect(compose).toMatch(/restart:\s*on-failure:5/)
    expect(compose).toMatch(/host\.docker\.internal:host-gateway/)
    expect(compose).toMatch(/\/api\/health/)
    const docker = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8")
    expect(docker).toMatch(/\/api\/health/)
  })
})
