/**
 * Companion Core — the ONE model transport seam. Every runtime model call goes through the ModelAdapter returned here.
 * Today the default is the local OllamaAdapter (model/ollama.ts — the only file in lib/companion-core that talks to a
 * model server). KNOWN RISK: that is a direct Ollama call outside the compute-fabric policy (same class as
 * lib/companion-ai/stream.ts and lib/harmonic/gateway.ts on main), so a Cerberus freeze does not stop it yet.
 * EchoNexus repoints this seam at the compute fabric (fail-closed, lib/policy-engine) after Heimdall's branch merges:
 *   registerModelTransport(() => new FabricAdapter(...))
 * A test (tests/companion-core.test.ts "single model transport") fails if another companion-core file calls a model API.
 */
import type { ModelAdapter } from "./adapter"
import { OllamaAdapter } from "./ollama"

let factory: (() => ModelAdapter) | null = null

/** Server-side wiring only (compute fabric). Not exposed as a tool; the model cannot call this. */
export function registerModelTransport(f: (() => ModelAdapter) | null) {
  factory = f
}

export function resolveModelAdapter(): ModelAdapter {
  return factory ? factory() : new OllamaAdapter()
}

export function modelTransportId(): string {
  return factory ? "registered" : "direct-ollama (known risk: bypasses compute-fabric policy until EchoNexus repoints this seam)"
}
