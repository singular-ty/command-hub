/**
 * Command Hub — native console tier, UI-side client.
 *
 * Copyright 2026 Singular/ty Defense Solutions, LLC (Christian Wilford / s3v3n)
 * SPDX-License-Identifier: Apache-2.0
 *
 * The same hub UI runs in two hosts:
 *   - the Tauri native shell (src-tauri/), which exposes ONE IPC command,
 *     `console_bridge`, backed by the rootless bubblewrap sandbox; and
 *   - a plain browser (connect-in client), which has NO execution capability.
 *
 * This module never pretends: in a browser `nativeConsoleAvailable()` is false
 * and every call returns `{ result: "unavailable" }`. Request/response shapes
 * mirror `console_broker::BridgeRequest` / `BridgeResponse` in Rust.
 * Not yet wired into any page.
 */

export type ConsoleProfile = "bash" | "sh" | "zsh" | "python"

export type BridgeRequest =
  | { op: "capabilities" }
  | {
      op: "exec"
      /** 1-64 chars of [a-z0-9-]; names the per-session workdir. */
      session: string
      profile: ConsoleProfile
      /** Max 64 KiB. Runs inside the sandbox, never on the host. */
      script: string
      /** Default false: sandbox has no network. */
      network?: boolean
      /** Default false: true = RAM-only tmpfs workdir. */
      ephemeral?: boolean
    }

export interface ExecOutput {
  exit_code: number | null
  stdout: string
  stderr: string
  stdout_truncated: boolean
  stderr_truncated: boolean
  timed_out: boolean
  elapsed_ms: number
  sandbox: string
}

export interface NativeCapabilities {
  bwrap: string | null
  rootless_sandbox: boolean
  interpreters: [ConsoleProfile, boolean][]
  kvm: string
  vm_tier_enabled: boolean
}

export type BridgeResponse =
  | ({ result: "capabilities" } & NativeCapabilities)
  | ({ result: "exec" } & ExecOutput)
  | { result: "error"; message: string }
  | { result: "unavailable"; reason: string }

type TauriInternals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> }

function tauri(): TauriInternals | null {
  if (typeof window === "undefined") return null
  const t = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__
  return t && typeof t.invoke === "function" ? t : null
}

/** True only inside the native shell. Browsers always get false. */
export function nativeConsoleAvailable(): boolean {
  return tauri() !== null
}

export async function consoleBridge(request: BridgeRequest): Promise<BridgeResponse> {
  const t = tauri()
  if (!t) {
    return { result: "unavailable", reason: "BROWSER CLIENT — native console tier requires the Command Hub desktop app" }
  }
  try {
    return (await t.invoke("console_bridge", { request })) as BridgeResponse
  } catch (e) {
    return { result: "error", message: e instanceof Error ? e.message : String(e) }
  }
}
