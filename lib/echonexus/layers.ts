/**
 * EchoNexus Prime 42 — the 12 recovered layers (t1350u) mapped onto what Command Hub actually runs.
 * Static status comes from the 2026-11-29 gap map (docs/ECHONEXUS_PRIME42.md); live probes refine it at request
 * time (Ollama up, vault reachable, trained packs verified, engines found). Labels: RUNNABLE / PARTIAL / UI-ONLY /
 * MISSING / PLANNED. A probe can only lower a RUNNABLE claim to PARTIAL when its dependency is down — it never
 * upgrades anything on its own.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
export type LayerStatus = "RUNNABLE" | "PARTIAL" | "UI-ONLY" | "MISSING" | "PLANNED"
export interface LayerPart { name: string; status: LayerStatus; paths: string[]; note?: string }
export interface Layer { n: number; id: string; name: string; role: string; status: LayerStatus; parts: LayerPart[]; live?: Array<{ check: string; ok: boolean; detail: string }> }

export const LAYERS: Layer[] = [
  {
    n: 1, id: "echonexus", name: "EchoNexus Prime 42", role: "Cognitive orchestration (umbrella)", status: "RUNNABLE",
    parts: [
      { name: "12-layer status + registries API", status: "RUNNABLE", paths: ["lib/echonexus/layers.ts", "app/api/echonexus/route.ts", "app/echonexus/page.tsx"] },
      { name: "Inter-AI daisy chain (plan→reason→verify→synthesize→archive)", status: "RUNNABLE", paths: ["lib/echonexus/chain.ts"] },
      { name: "Brain hemispheres / constellations / sigma lane", status: "RUNNABLE", paths: ["lib/brain-hemisphere", "lib/constellation", "lib/sigma-lane"] },
      { name: "NEX day-to-day assistant loop", status: "RUNNABLE", paths: ["lib/nex", "app/api/nex/route.ts", "app/nex"] },
      { name: "Pulsar scheduler", status: "RUNNABLE", paths: ["lib/pulsar", "app/api/pulsar/route.ts", "docs/PULSAR.md"], note: "cron, interval, and one-shot; missed runs coalesce to the latest due instant; in-flight no-overlap; bridge crossings use checkBridge (default deny). Dispatch enqueues a compute-fabric job and does not mark it complete. The process loop starts only when PULSAR_AUTOSTART=1." },
    ],
  },
  {
    n: 2, id: "blackframe", name: "BlackFrame", role: "Infrastructure and OS", status: "PARTIAL",
    parts: [
      { name: "Docker compose hub on G18 (:3100) + overflow + vault + searxng + open-webui", status: "RUNNABLE", paths: ["docker-compose.yml", "docker-compose.override.yml"] },
      { name: "Native Tauri shell + rootless console tier", status: "PARTIAL", paths: ["src-tauri"] },
      { name: "Node registry (G18 active, older rigs retired)", status: "RUNNABLE", paths: ["config/echonexus/NODE_REGISTRY.yaml"] },
      { name: "EndeavourOS multi-node unification", status: "PLANNED", paths: [], note: "single active node (G18); retired rigs documented only" },
    ],
  },
  {
    n: 3, id: "heimdall", name: "Heimdall", role: "Inference gateway / router / watchdog", status: "RUNNABLE",
    parts: [
      { name: "Unified router (capability · privacy · resources · role · cost · fallback)", status: "RUNNABLE", paths: ["lib/echonexus/heimdall.ts"] },
      { name: "GhostRelay local-first route classes", status: "RUNNABLE", paths: ["lib/ghostrelay", "app/api/ghostrelay/route.ts"] },
      { name: "Harmonic gateway (glyph compile, spiral memory, anti-drift)", status: "RUNNABLE", paths: ["lib/harmonic/gateway.ts", "app/api/harmonic/route.ts"] },
      { name: "GB-80 overflow ladder (local → tunnel → paid, spend-gated)", status: "RUNNABLE", paths: ["lib/overflow-ladder", "app/api/overflow/route.ts"] },
      { name: "Heimdall health watchdog", status: "RUNNABLE", paths: ["lib/heimdall-health", "app/api/heimdall/health/route.ts"] },
      { name: "Runtimes: Ollama", status: "RUNNABLE", paths: ["lib/llm/core.mjs"] },
      { name: "Runtimes: LM Studio / llama.cpp / LocalAI / vLLM", status: "PLANNED", paths: [], note: "reachable as openai-compatible adapter in GhostRelay when an endpoint is configured; none installed on G18" },
    ],
  },
  {
    n: 4, id: "commandhub", name: "CommandHub", role: "Operator interface", status: "RUNNABLE",
    parts: [{ name: "Next.js hub, modules, marketplace, add-ins", status: "RUNNABLE", paths: ["app", "modules", "lib/modules", "app/marketplace"] }],
  },
  {
    n: 5, id: "signalframe", name: "SignalFrame / NEX", role: "Multi-model collaboration", status: "RUNNABLE",
    parts: [
      { name: "Seats, SEND path, persistence (IndexedDB), presence, SHA-256", status: "RUNNABLE", paths: ["lib/signalframe", "hooks/useSignalFrame.ts", "lib/s3v3n-panel/seats.ts", "app/signalframe"] },
      { name: "Simulated lib/signalframe-bridge.ts stub", status: "RUNNABLE", paths: [], note: "removed earlier; no simulated relay remains on main (checked 2026-11-29)" },
      { name: "GlyphSnap capture → train → identify", status: "RUNNABLE", paths: ["lib/glyphsnap", "app/api/glyphsnap/route.ts", "app/glyphsnap"] },
    ],
  },
  {
    n: 6, id: "whispermesh", name: "WhisperMesh", role: "Inter-node / inter-AI transport", status: "RUNNABLE",
    parts: [
      { name: "SSE + BroadcastChannel + RelayDaemon transports", status: "RUNNABLE", paths: ["lib/signalframe/transports"] },
      { name: "Inter-AI envelope (sha256 sealed, parent-linked)", status: "RUNNABLE", paths: ["lib/echonexus/whispermesh-envelope.ts"] },
      { name: "Cross-machine mesh between hubs", status: "PARTIAL", paths: ["lib/hive", "app/api/hive"], note: "pod/hive invite path exists; no second live node attached" },
    ],
  },
  {
    n: 7, id: "sigil2vec", name: "SIGIL2VEC", role: "Symbolic embeddings", status: "RUNNABLE",
    parts: [
      { name: "Text embedding index", status: "RUNNABLE", paths: ["lib/sigil2vec/store.ts", "app/api/sigil2vec/route.ts"] },
      { name: "Glyph-node compiler + 7×7 lattice (harmonic)", status: "RUNNABLE", paths: ["lib/harmonic/compiler.ts", "lib/harmonic/lattice.ts"] },
      { name: "Glyph entity registry (id, glyph, tags, relationships, refs, version, sha256)", status: "RUNNABLE", paths: ["lib/echonexus/sigil-registry.ts"] },
      { name: "Image path: GlyphSnap raster → trained 128-D glyph embedding head", status: "PARTIAL", paths: ["lib/glyphsnap/raster.ts", "lib/glyphsnap/identify.ts"], note: "capture + raster run in the hub; identify/train need python + engines, which the hub container lacks — runs host-side on G18" },
    ],
  },
  {
    n: 8, id: "symtrain", name: "Σ3D-SYMTRAIN", role: "Experimental symbolic training", status: "PARTIAL",
    parts: [
      { name: "Teacher→student lesson bus, strain modes", status: "RUNNABLE", paths: ["lib/train", "app/api/symtrain/route.ts", "app/symtrain"] },
      { name: "Real trainer (numpy CPU) + CUDA trainer (torch, RTX 5080)", status: "RUNNABLE", paths: ["singular-ty-engines: symtrain/python/train_real.py, train_cuda.py"], note: "runs host-side on G18 (~/unsloth-env torch cu128); packs registered into compute-fabric" },
      { name: "Trained-pack registry (sha256 verified, dryRun:false)", status: "RUNNABLE", paths: ["lib/compute-fabric/trained-packs.ts"] },
      { name: "Omniverse / Isaac Sim 3D environment", status: "PLANNED", paths: [], note: "not installable on this laptop node (Omniverse Kit/Isaac Sim need a supported workstation driver + RTX desktop install); adapter reports unavailable" },
    ],
  },
  {
    n: 9, id: "sigma-c2l", name: "ΣC²-L", role: "Constraint and drift research", status: "RUNNABLE",
    parts: [
      { name: "Anti-drift monitor (claims/secrets/constraints) + return-to-self", status: "RUNNABLE", paths: ["lib/constellation/antidrift.ts", "lib/harmonic/gateway.ts"] },
      { name: "Baseline drift (mahalanobis + embedding)", status: "RUNNABLE", paths: ["lib/harmonic/baseline.ts", "lib/drift/analyzer.ts"] },
      { name: "ΣC³-L / Σ0–VANTAS / DREAMLATTICE", status: "PLANNED", paths: [], note: "research concepts; no code" },
    ],
  },
  {
    n: 10, id: "sigpod", name: "SigPod / RunPod", role: "Distributed GPU compute", status: "PARTIAL",
    parts: [
      { name: "SigPod console (nodes, models, routes, jobs, artifacts, trained packs)", status: "RUNNABLE", paths: ["app/sigpod", "app/api/sigpod/route.ts", "lib/compute-fabric"] },
      { name: "Worker roles REASON/CODE/VISION/AUDIO/IMAGE/TRAIN/EMBED", status: "RUNNABLE", paths: ["config/echonexus/MODEL_REGISTRY.yaml", "lib/echonexus/registry.ts"] },
      { name: "Pod lifecycle (Runpod/Vast/Akash) behind spend cap, tunnel-only", status: "PARTIAL", paths: ["lib/pod-providers", "app/api/pods/route.ts"], note: "built to API docs; not run live (no operator keys)" },
      { name: "Multi-key pool from operator-supplied keys", status: "PARTIAL", paths: ["lib/pod-providers"], note: "no burner accounts / no free-tier farming, by design" },
    ],
  },
  {
    n: 11, id: "ghostroot", name: "GhostRoot / VaultSync / MirrorNet", role: "Persistent knowledge", status: "RUNNABLE",
    parts: [
      { name: "Unified search: Ghostlight Vault + Obsidian + SIGIL2VEC + spiral memory + sigils", status: "RUNNABLE", paths: ["lib/echonexus/ghostroot.ts"] },
      { name: "Ghostlight Vault MCP connector", status: "RUNNABLE", paths: ["lib/vault/client.ts", "app/api/vault", "app/api/ghostlight/search/route.ts"] },
      { name: "Obsidian-compatible vault", status: "RUNNABLE", paths: ["lib/live/obsidian.ts", "app/obsidian-vault"] },
      { name: "MirrorNet multi-node replication", status: "PLANNED", paths: [], note: "single active node" },
    ],
  },
  {
    n: 12, id: "bridges", name: "MCP / GhostRelay bridges", role: "Permission-controlled bridges", status: "RUNNABLE",
    parts: [
      { name: "Default-deny policy (YAML) + approvals + hash-chained audit", status: "RUNNABLE", paths: ["config/echonexus/MCP_POLICY.yaml", "lib/echonexus/bridge-policy.ts"] },
      { name: "Hub API auth fail-closed", status: "RUNNABLE", paths: ["lib/security/api-auth.ts"] },
      { name: "Standalone MCP server exposing these bridges to outside agents", status: "PLANNED", paths: [], note: "policy engine is the contract; companion (GB-84) and phone (GB-86) call checkBridge() in-process" },
    ],
  },
]

export const MOBILE: Layer = {
  n: 13, id: "aether-lite", name: "Aether-Lite (mobile)", role: "GrapheneOS / Termux field node", status: "PLANNED",
  parts: [
    { name: "Phone Suite / Android Lab over adb", status: "RUNNABLE", paths: ["lib/phonesuite", "lib/graphene", "app/phone-suite"] },
    { name: "WRAITH OS Kotlin hemispheres bridge", status: "PARTIAL", paths: ["lib/mobile/graphene-bridge.ts"] },
    { name: "Aether-Lite client (Sentinel/Dialog/Agent/Ghost/GhostRelay/SRCpy-Link/WhisperMesh client)", status: "PLANNED", paths: [], note: "no on-device client built; Termux kit lives in singular-ty-engines termux_engine" },
  ],
}

export function applyLive(layers: Layer[], probes: { ollamaUp: boolean; vaultUp: boolean; trainedPacksVerified: number; enginesFound: boolean }): Layer[] {
  return layers.map((l) => {
    const live: NonNullable<Layer["live"]> = []
    let status = l.status
    const lower = () => {
      if (status === "RUNNABLE") status = "PARTIAL"
    }
    if (l.id === "heimdall" || l.id === "echonexus") {
      live.push({ check: "ollama", ok: probes.ollamaUp, detail: probes.ollamaUp ? "local Ollama answering" : "local Ollama not reachable" })
      if (!probes.ollamaUp) lower()
    }
    if (l.id === "ghostroot") {
      live.push({ check: "ghostlight-vault", ok: probes.vaultUp, detail: probes.vaultUp ? "vault health ok" : "vault unreachable (other sources still searchable)" })
      if (!probes.vaultUp) lower()
    }
    if (l.id === "symtrain" || l.id === "sigil2vec") {
      live.push({ check: "trained-packs", ok: probes.trainedPacksVerified > 0, detail: `${probes.trainedPacksVerified} verified pack(s) in compute-fabric` })
      live.push({ check: "engines-in-container", ok: probes.enginesFound, detail: probes.enginesFound ? "engines + python found" : "hub container has no engines/python; train host-side on G18" })
    }
    return { ...l, status, live }
  })
}
