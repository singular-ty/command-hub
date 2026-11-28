/**
 * Contain executors — the real OS actions behind the sensor-response lane.
 *   Linux (box-tested): suspend/resume = SIGSTOP/SIGCONT after /proc identity check (pid reuse
 *     guard); quarantine = copy into a 0700 store as 0400 + clear the original's execute bits
 *     (original stays in place); isolation = nft table `heimdall_isolate` (drop all except
 *     loopback, DHCP, established, witness + management hosts) — needs root/CAP_NET_ADMIN.
 *   Windows: PowerShell / icacls / NetFirewall equivalents — NOT tested on the Linux box
 *     (see docs/progress/TEST_MATRIX.md).
 * Tier B (Commander-gated, irreversible): kill = SIGKILL / Stop-Process; delete = unlink.
 * The command runner is injectable so tests can capture argv instead of touching the box
 * firewall; production uses execFile (argv only, no shell).
 */
import { execFile } from "child_process"
import crypto from "crypto"
import fs from "fs"
import path from "path"

export type Runner = (cmd: string, args: string[], input?: string) => Promise<{ code: number; stdout: string; stderr: string }>

export const execRunner: Runner = (cmd, args, input) =>
  new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout: 20_000, windowsHide: true }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === "number" ? ((err as any).code as number) : 1) : 0
      resolve({ code, stdout: String(stdout), stderr: String(stderr || (err ? err.message : "")) })
    })
    if (input !== undefined) child.stdin?.end(input)
  })

export interface ProcessTarget {
  pid: number
  start_time?: string
  image?: string
}

export interface IsolationSpec {
  witnessHost: string | null
  witnessPort: number
  managementHosts: string[]
}

export interface ContainExecutor {
  platform: string
  suspend(t: ProcessTarget): Promise<void>
  resume(t: ProcessTarget): Promise<void>
  quarantine(filePath: string, storeDir: string, expectSha256?: string): Promise<{ copy: string; sha256: string; originalMode: number }>
  restore(filePath: string, originalMode: number): Promise<void>
  isolate(spec: IsolationSpec): Promise<void>
  liftIsolation(): Promise<void>
  kill(t: ProcessTarget): Promise<void>
  deleteFile(filePath: string): Promise<void>
}

function sha256File(p: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex")
}

/** /proc/<pid>/stat field 22 (starttime, clock ticks since boot). */
export function linuxStartTime(pid: number): string | null {
  try {
    const s = fs.readFileSync(`/proc/${pid}/stat`, "utf8")
    const rest = s.slice(s.lastIndexOf(")") + 2).split(" ")
    return rest[19] ?? null
  } catch {
    return null
  }
}

function verifyLinuxIdentity(t: ProcessTarget): void {
  if (!Number.isInteger(t.pid) || t.pid <= 1) throw new Error("bad_pid")
  const st = linuxStartTime(t.pid)
  if (st == null) throw new Error("process_not_found")
  if (t.start_time && t.start_time !== st) throw new Error("pid_reused_start_time_mismatch")
  if (t.image) {
    let exe = ""
    try {
      exe = fs.readlinkSync(`/proc/${t.pid}/exe`)
    } catch {
      throw new Error("process_image_unreadable")
    }
    if (path.resolve(exe) !== path.resolve(t.image)) throw new Error("pid_image_mismatch")
  }
}

function safeRegularFile(p: string): fs.Stats {
  if (!path.isAbsolute(p)) throw new Error("path_not_absolute")
  const st = fs.lstatSync(p)
  if (st.isSymbolicLink()) throw new Error("symlink_refused")
  if (!st.isFile()) throw new Error("not_regular_file")
  return st
}

export function nftIsolationRuleset(spec: IsolationSpec): string {
  const allowed = [spec.witnessHost, ...spec.managementHosts].filter((h): h is string => !!h && /^\d{1,3}(\.\d{1,3}){3}$/.test(h))
  const outAllow = allowed.map((h) => (h === spec.witnessHost ? `    ip daddr ${h} tcp dport ${spec.witnessPort} accept` : `    ip daddr ${h} accept`))
  const inAllow = allowed.map((h) => `    ip saddr ${h} accept`)
  return [
    "table inet heimdall_isolate {",
    "  chain output {",
    "    type filter hook output priority -10; policy drop;",
    '    oif "lo" accept',
    "    ct state established,related accept",
    "    udp sport 68 udp dport 67 accept",
    ...outAllow,
    "  }",
    "  chain input {",
    "    type filter hook input priority -10; policy drop;",
    '    iif "lo" accept',
    "    ct state established,related accept",
    "    udp sport 67 udp dport 68 accept",
    ...inAllow,
    "  }",
    "}",
    "",
  ].join("\n")
}

export function linuxExecutor(run: Runner = execRunner): ContainExecutor {
  return {
    platform: "linux",
    async suspend(t) {
      verifyLinuxIdentity(t)
      process.kill(t.pid, "SIGSTOP")
    },
    async resume(t) {
      verifyLinuxIdentity(t)
      process.kill(t.pid, "SIGCONT")
    },
    async quarantine(filePath, storeDir, expectSha256) {
      const st = safeRegularFile(filePath)
      const sha = sha256File(filePath)
      if (expectSha256 && expectSha256.toLowerCase() !== sha) throw new Error("artifact_hash_mismatch")
      fs.mkdirSync(storeDir, { recursive: true, mode: 0o700 })
      const copy = path.join(storeDir, `${sha}.quarantine`)
      fs.copyFileSync(filePath, copy, fs.constants.COPYFILE_EXCL)
      fs.chmodSync(copy, 0o400)
      if (sha256File(copy) !== sha) throw new Error("quarantine_copy_mismatch")
      const originalMode = st.mode & 0o7777
      fs.chmodSync(filePath, originalMode & ~0o111 & ~0o6000) // deny-execute; strip setuid/setgid
      return { copy, sha256: sha, originalMode }
    },
    async restore(filePath, originalMode) {
      safeRegularFile(filePath)
      fs.chmodSync(filePath, originalMode & 0o7777)
    },
    async isolate(spec) {
      const r = await run("nft", ["-f", "-"], nftIsolationRuleset(spec))
      if (r.code !== 0) throw new Error(`nft_failed: ${r.stderr.slice(0, 200)}`)
    },
    async liftIsolation() {
      const r = await run("nft", ["delete", "table", "inet", "heimdall_isolate"])
      if (r.code !== 0 && !/No such file|does not exist/i.test(r.stderr)) throw new Error(`nft_lift_failed: ${r.stderr.slice(0, 200)}`)
    },
    async kill(t) {
      verifyLinuxIdentity(t)
      process.kill(t.pid, "SIGKILL")
    },
    async deleteFile(filePath) {
      safeRegularFile(filePath)
      fs.unlinkSync(filePath)
    },
  }
}

const PS = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command"]
const SUSPEND_PS = (pid: number, fn: "NtSuspendProcess" | "NtResumeProcess") =>
  `$ErrorActionPreference='Stop';Add-Type -Namespace H -Name N -MemberDefinition '[DllImport("ntdll.dll")] public static extern int ${fn}(System.IntPtr h);';$p=Get-Process -Id ${pid};if([H.N]::${fn}($p.Handle) -ne 0){throw '${fn} failed'}`
const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`

/** Windows executor — real commands, untested on the Linux box (TEST_MATRIX: UNTESTED). */
export function windowsExecutor(run: Runner = execRunner): ContainExecutor {
  const ps = async (script: string) => {
    const r = await run("powershell.exe", [...PS, script])
    if (r.code !== 0) throw new Error(`powershell_failed: ${r.stderr.slice(0, 200)}`)
    return r
  }
  const identity = async (t: ProcessTarget) => {
    if (!Number.isInteger(t.pid) || t.pid <= 4) throw new Error("bad_pid")
    const r = await ps(`(Get-Process -Id ${t.pid}).StartTime.ToUniversalTime().ToString('o') + '|' + (Get-Process -Id ${t.pid}).Path`)
    const [start, img] = r.stdout.trim().split("|")
    if (t.start_time && Math.abs(Date.parse(start) - Date.parse(t.start_time)) > 1000) throw new Error("pid_reused_start_time_mismatch")
    if (t.image && img && img.toLowerCase() !== t.image.toLowerCase()) throw new Error("pid_image_mismatch")
  }
  return {
    platform: "win32",
    async suspend(t) {
      await identity(t)
      await ps(SUSPEND_PS(t.pid, "NtSuspendProcess"))
    },
    async resume(t) {
      await identity(t)
      await ps(SUSPEND_PS(t.pid, "NtResumeProcess"))
    },
    async quarantine(filePath, storeDir, expectSha256) {
      const st = safeRegularFile(filePath)
      const sha = sha256File(filePath)
      if (expectSha256 && expectSha256.toLowerCase() !== sha) throw new Error("artifact_hash_mismatch")
      fs.mkdirSync(storeDir, { recursive: true })
      const copy = path.join(storeDir, `${sha}.quarantine`)
      fs.copyFileSync(filePath, copy, fs.constants.COPYFILE_EXCL)
      await ps(`icacls ${psQuote(copy)} /inheritance:r /grant:r '*S-1-5-18:(R)' '*S-1-5-32-544:(R)'`)
      await ps(`icacls ${psQuote(filePath)} /deny '*S-1-1-0:(X)'`)
      return { copy, sha256: sha, originalMode: st.mode & 0o7777 }
    },
    async restore(filePath) {
      await ps(`icacls ${psQuote(filePath)} /remove:d '*S-1-1-0'`)
    },
    async isolate(spec) {
      // Windows Firewall: block rules beat allow rules, so isolation flips the profile default
      // outbound action to Block and adds allow rules (DHCP, loopback is implicit, witness, mgmt).
      const allow = [spec.witnessHost, ...spec.managementHosts].filter(Boolean).map((h) => psQuote(h as string)).join(",")
      await ps(
        [
          "$ErrorActionPreference='Stop'",
          "New-NetFirewallRule -Group 'Heimdall-TierA-Isolation' -DisplayName 'Heimdall isolate DHCP' -Direction Outbound -Protocol UDP -LocalPort 68 -RemotePort 67 -Action Allow | Out-Null",
          allow ? `New-NetFirewallRule -Group 'Heimdall-TierA-Isolation' -DisplayName 'Heimdall isolate witness/mgmt' -Direction Outbound -RemoteAddress @(${allow}) -Action Allow | Out-Null` : "",
          "Set-NetFirewallProfile -All -DefaultInboundAction Block -DefaultOutboundAction Block",
        ].filter(Boolean).join(";"),
      )
    },
    async liftIsolation() {
      // Restores the Windows defaults (outbound Allow, inbound Block) and removes the rule group.
      await ps("Set-NetFirewallProfile -All -DefaultInboundAction Block -DefaultOutboundAction Allow;Get-NetFirewallRule -Group 'Heimdall-TierA-Isolation' -ErrorAction SilentlyContinue | Remove-NetFirewallRule")
    },
    async kill(t) {
      await identity(t)
      await ps(`Stop-Process -Id ${t.pid} -Force`)
    },
    async deleteFile(filePath) {
      safeRegularFile(filePath)
      fs.unlinkSync(filePath)
    },
  }
}

export function defaultExecutor(): ContainExecutor {
  return process.platform === "win32" ? windowsExecutor() : linuxExecutor()
}
