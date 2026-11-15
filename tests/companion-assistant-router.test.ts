import { describe, expect, it } from "vitest"
import { routeMessage } from "@/lib/companion-assistant/router"

describe("companion intent routing", () => {
  it.each([
    ["/learn on", "learn"],
    ["learn mode off", "learn"],
    ["/learn voice on", "learn"],
    ["/forget", "learn"],
    ["forget me", "learn"],
    ["/predict", "predict"],
    ["help", "help"],
    ["/health", "command"],
    ["run fabric", "command"],
    ["nex vault quarterly plan", "command"],
    ["what is SignalFrame?", "explain"],
    ["explain the compute fabric", "explain"],
    ["tell me about Ghostlight Vault", "explain"],
    ["how does NEX work", "explain"],
    ["good morning, what should I focus on today", "chat"],
  ])("%s → %s", (text, intent) => {
    expect(routeMessage(text).intent).toBe(intent)
  })

  it("maps console verbs to NEX tools", () => {
    expect(routeMessage("/health").command).toMatchObject({ tool: "heimdall_health", known: true })
    expect(routeMessage("/nodes").command?.tool).toBe("fabric_snapshot")
    expect(routeMessage("/adapters").command?.tool).toBe("list_adapters")
    expect(routeMessage("/vault quarterly plan").command).toMatchObject({ tool: "vault_search", args: { query: "quarterly plan" } })
    expect(routeMessage("/purge").command?.tool).toBe("purge_context")
  })

  it("passes unknown verbs through to the NEX gate unchanged (sanitized)", () => {
    const r = routeMessage("/delete-all; rm -rf /")
    expect(r.intent).toBe("command")
    expect(r.command).toMatchObject({ tool: "delete-all", known: false })
  })

  it("on the console channel, plain lines are commands but questions are not", () => {
    expect(routeMessage("health", "console").intent).toBe("command")
    expect(routeMessage("what is nex?", "console").intent).toBe("explain")
    expect(routeMessage("why is the vault offline?", "console").intent).toBe("chat")
  })

  it("on chat, a plain sentence never becomes a command", () => {
    expect(routeMessage("restart everything please").intent).toBe("chat")
  })

  it("extracts the explain subject and a stable sequence key", () => {
    const r = routeMessage("What does the SigPod module do?")
    expect(r.subject).toBe("SigPod")
    expect(r.key).toBe("explain:sigpod")
    expect(routeMessage("/health").key).toBe("command:heimdall_health")
    expect(routeMessage("hello").key).toBe("chat")
  })

  it("parses learn sub-commands", () => {
    expect(routeMessage("/learn voice off").learn).toEqual({ op: "voice", value: false })
    expect(routeMessage("/learn text on").learn).toEqual({ op: "text", value: true })
    expect(routeMessage("/learn").learn).toEqual({ op: "status" })
  })
})
