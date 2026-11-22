import { describe, it, expect } from "vitest"
import { readFileSync } from "fs"
import path from "path"
import {
  INITIAL_RUNTIME_STATE,
  qualityFromRtt,
  stateFromRelay,
  resetRuntimeState,
} from "@/lib/signalframe/runtime-state"
import { normalizeLoadedState } from "@/lib/signalframe/normalize"
import { frameTemplates, createFrameFromTemplate } from "@/lib/frame-templates"

const root = path.resolve(__dirname, "../..")
const src = (p: string) => readFileSync(path.join(root, p), "utf8")

describe("signalframe truth-only runtime state", () => {
  it("initial state is unknown/unknown", () => {
    expect(INITIAL_RUNTIME_STATE).toEqual({ syncState: "unknown", connectionQuality: "unknown" })
  })

  it("frames created from every template start UNKNOWN, not synced/excellent", () => {
    for (const t of frameTemplates) {
      const f = createFrameFromTemplate(t)
      expect(f.metadata?.syncState).toBe("unknown")
      expect(f.metadata?.connectionQuality).toBe("unknown")
    }
  })

  it("useSignalFrame createFrame has no optimistic hard-coded defaults", () => {
    const hook = src("hooks/useSignalFrame.ts")
    expect(hook).not.toMatch(/connectionQuality:\s*"excellent"/)
    expect(hook).not.toMatch(/syncState:\s*"synced"\s*,\s*\n\s*mirrorStatus/)
    // createFrame applies INITIAL_RUNTIME_STATE after template metadata
    expect(hook).toMatch(/\.\.\.frameData\.metadata,[\s\S]{0,120}\.\.\.INITIAL_RUNTIME_STATE/)
  })

  it("reloaded frames do not re-display a previous session's sync/quality", () => {
    const state = normalizeLoadedState({
      frames: [{ id: "f", messages: [], metadata: { syncState: "synced", connectionQuality: "excellent", sourcePingCount: 4 } }],
    })
    expect(state.frames[0].metadata.syncState).toBe("unknown")
    expect(state.frames[0].metadata.connectionQuality).toBe("unknown")
    expect(state.frames[0].metadata.sourcePingCount).toBe(4)
  })

  it("resetRuntimeState keeps other metadata", () => {
    expect(resetRuntimeState({ syncState: "synced", mirrorStatus: "mirrored" } as never)).toMatchObject({
      syncState: "unknown",
      connectionQuality: "unknown",
      mirrorStatus: "mirrored",
    })
  })

  describe("transitions only from transport evidence", () => {
    it("network error → offline, quality unknown (nothing measured)", () => {
      expect(stateFromRelay({ kind: "network-error" })).toEqual({ syncState: "offline", connectionQuality: "unknown" })
    })
    it("bus !ok → error", () => {
      expect(stateFromRelay({ kind: "response", ok: false, rttMs: 40 }).syncState).toBe("error")
    })
    it("bus ok → synced with quality from measured RTT", () => {
      expect(stateFromRelay({ kind: "response", ok: true, rttMs: 40 })).toEqual({ syncState: "synced", connectionQuality: "excellent" })
      expect(stateFromRelay({ kind: "response", ok: true, rttMs: 300 }).connectionQuality).toBe("good")
      expect(stateFromRelay({ kind: "response", ok: true, rttMs: 1000 }).connectionQuality).toBe("poor")
      expect(stateFromRelay({ kind: "response", ok: true, rttMs: 5000 }).connectionQuality).toBe("critical")
    })
    it("bus ok without an RTT measurement → quality unknown", () => {
      expect(stateFromRelay({ kind: "response", ok: true, rttMs: null }).connectionQuality).toBe("unknown")
    })
    it("qualityFromRtt rejects invalid measurements", () => {
      expect(qualityFromRtt(undefined)).toBe("unknown")
      expect(qualityFromRtt(Number.NaN)).toBe("unknown")
      expect(qualityFromRtt(-1)).toBe("unknown")
    })
  })

  it("bootstrap never claims 'WhisperMesh online' without a successful bus read", () => {
    const hook = src("hooks/useSignalFrame.ts")
    expect(hook).not.toMatch(/WhisperMesh online/)
  })
})
