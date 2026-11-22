/**
 * OS / browser hook-point scaffolding (osec5). REAL where data exists: read-only
 * detection of locally installed instrumentation (fixed `which` list + fs facts).
 * The hub installs NO hooks — hub-side hook points are explicit WIP. Commands are
 * copy-only text for the operator's own authorized terminal; nothing is executed.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import fs from "fs"
import os from "os"
import path from "path"
import { execFile } from "child_process"

export type HookLayer = "os" | "browser"
export type HookStatus = "available" | "not_installed" | "wip" | "reference"

export interface HookEnvironment {
  bins: Record<string, string | null>
  kernelBtf: boolean
  playwrightBrowsers: string[]
}

export interface HookPoint {
  id: string
  layer: HookLayer
  title: string
  status: HookStatus
  evidence: string[]
  use: string
  command?: string
  legal: string
}

export const HOOK_BINS = [
  "bpftrace", "bpftool", "auditctl", "strace", "ltrace", "frida", "osqueryi",
  "google-chrome", "chromium", "chromium-browser", "firefox", "beef-xss",
] as const

function found(env: HookEnvironment, names: string[]): string[] {
  return names.filter((n) => env.bins[n])
}

/** Pure: catalogue + detection → honest status per hook point. */
export function resolveHooks(env: HookEnvironment): HookPoint[] {
  const ebpf = found(env, ["bpftrace", "bpftool"])
  const audit = found(env, ["auditctl"])
  const sys = found(env, ["strace", "ltrace"])
  const frida = found(env, ["frida"])
  const osq = found(env, ["osqueryi"])
  const browsers = found(env, ["google-chrome", "chromium", "chromium-browser"])
  const firefox = found(env, ["firefox"])
  const beef = found(env, ["beef-xss"])
  const st = (xs: string[]): HookStatus => (xs.length ? "available" : "not_installed")
  const det = (xs: string[]) => (xs.length ? [`detected: ${xs.join(", ")}`] : ["no binary found on PATH"])

  return [
    {
      id: "ebpf-trace",
      layer: "os",
      title: "eBPF tracing (bpftrace / bpftool)",
      status: st(ebpf),
      evidence: [...det(ebpf), env.kernelBtf ? "kernel BTF present (/sys/kernel/btf/vmlinux) — CO-RE capable" : "kernel BTF not found"],
      use: "Defensive syscall / network observability on this host.",
      command: "sudo bpftrace -e 'tracepoint:syscalls:sys_enter_openat { printf(\"%s %s\\n\", comm, str(args->filename)); }'",
      legal: "Your own hosts only.",
    },
    {
      id: "auditd",
      layer: "os",
      title: "Linux audit (auditd)",
      status: st(audit),
      evidence: det(audit),
      use: "Kernel audit rules for file / exec / privilege events.",
      command: "sudo auditctl -w /etc/passwd -p wa -k passwd_watch",
      legal: "Your own hosts only.",
    },
    {
      id: "syscall-trace",
      layer: "os",
      title: "Process tracing (strace / ltrace)",
      status: st(sys),
      evidence: det(sys),
      use: "Trace syscalls / library calls of processes you own.",
      command: "strace -f -e trace=network -p <your-pid>",
      legal: "Processes you own or are authorized to debug.",
    },
    {
      id: "frida",
      layer: "os",
      title: "Frida dynamic instrumentation",
      status: st(frida),
      evidence: det(frida),
      use: "Authorized app testing (also brokered by the RE Workbench).",
      command: "frida -U -n <your-app> -l script.js",
      legal: "Apps/devices you own or are authorized to test. Dynamic RE is staged-ladder gated in the RE Workbench.",
    },
    {
      id: "osquery",
      layer: "os",
      title: "osquery (host state as SQL)",
      status: st(osq),
      evidence: det(osq),
      use: "Query processes, sockets, persistence on this host.",
      command: "osqueryi \"SELECT pid, name, path FROM processes LIMIT 20;\"",
      legal: "Your own hosts only.",
    },
    {
      id: "hub-os-hook",
      layer: "os",
      title: "Hub-installed OS hook",
      status: "wip",
      evidence: ["not implemented — the hub installs no kernel or userland hooks"],
      use: "Placeholder for a future, opt-in hub sensor. Not functional.",
      legal: "Will ship only as an opt-in defensive sensor on operator-owned hosts.",
    },
    {
      id: "own-browser-cdp",
      layer: "browser",
      title: "Your browser via Chrome DevTools Protocol",
      status: st(browsers),
      evidence: det(browsers),
      use: "Drive your own Chromium session over CDP (loopback only).",
      command: "google-chrome --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 --user-data-dir=\"$(mktemp -d)\"",
      legal: "Your own browser and profile only.",
    },
    {
      id: "playwright",
      layer: "browser",
      title: "Playwright browsers (hub e2e)",
      status: env.playwrightBrowsers.length ? "available" : "not_installed",
      evidence: env.playwrightBrowsers.length ? [`installed: ${env.playwrightBrowsers.join(", ")}`] : ["no Playwright browser cache found"],
      use: "Automated testing of your own web apps (the hub's e2e suite uses it).",
      command: "npx playwright test",
      legal: "Your own apps or in-scope targets.",
    },
    {
      id: "firefox",
      layer: "browser",
      title: "Firefox (remote agent / WebDriver BiDi)",
      status: st(firefox),
      evidence: det(firefox),
      use: "Drive your own Firefox via WebDriver BiDi.",
      command: "firefox --remote-debugging-port=9223",
      legal: "Your own browser and profile only.",
    },
    {
      id: "beef",
      layer: "browser",
      title: "BeEF browser exploitation framework",
      status: "reference",
      evidence: beef.length ? ["operator-installed beef-xss detected — the hub does not drive it"] : ["not bundled by the hub"],
      use: "Reference only. Authorized engagements with written scope, run from your own infrastructure.",
      legal: "Hooking browsers you are not authorized to test is unauthorized access (18 U.S.C. § 1030). Not bundled.",
    },
    {
      id: "hub-browser-extension",
      layer: "browser",
      title: "Hub companion browser extension",
      status: "wip",
      evidence: ["not implemented"],
      use: "Placeholder for a future opt-in extension (capture-to-engagement). Not functional.",
      legal: "Would run only in the operator's own browser.",
    },
  ]
}

export interface DetectDeps {
  which?: (bin: string) => Promise<string | null>
  exists?: (p: string) => boolean
  readdir?: (p: string) => string[]
  home?: string
}

const defaultWhich = (bin: string) =>
  new Promise<string | null>((resolve) => {
    if (!/^[a-zA-Z0-9._-]+$/.test(bin)) return resolve(null)
    execFile("which", [bin], { timeout: 2500 }, (err, stdout) => resolve(err ? null : String(stdout).trim().split("\n")[0] || null))
  })

/** Read-only detection. No client input; fixed binary list; never throws. */
export async function detectHookEnvironment(deps: DetectDeps = {}): Promise<HookEnvironment> {
  const which = deps.which ?? defaultWhich
  const exists = deps.exists ?? ((p: string) => fs.existsSync(p))
  const readdir = deps.readdir ?? ((p: string) => fs.readdirSync(p))
  const home = deps.home ?? os.homedir()
  const entries = await Promise.all(HOOK_BINS.map(async (b) => [b, await which(b)] as const))
  const bins: Record<string, string | null> = {}
  for (const [b, p] of entries) bins[b] = p
  const pwDir = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(home, ".cache", "ms-playwright")
  let playwrightBrowsers: string[] = []
  try {
    playwrightBrowsers = readdir(pwDir).filter((n) => /^(chromium|firefox|webkit)[a-z_]*-\d+$/.test(n)).sort()
  } catch {
    playwrightBrowsers = []
  }
  return { bins, kernelBtf: exists("/sys/kernel/btf/vmlinux"), playwrightBrowsers }
}
