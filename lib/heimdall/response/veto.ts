/**
 * Veto / protected-process list (sensor architecture §6.1). Never auto-contained (Tier A); an
 * apparent vetoed offender stays alert-only and escalates a Tier B request.
 * Includes the hub itself, Ollama, the Heimdall sensor family, and OS-critical processes.
 */
import path from "path"

const WIN_PROC = ["system", "smss.exe", "csrss.exe", "wininit.exe", "services.exe", "lsass.exe", "winlogon.exe", "svchost.exe", "dwm.exe", "msmpeng.exe", "nissrv.exe", "sense.exe", "sysmon.exe", "sysmon64.exe", "sysmondrv", "heimdall-sensor.exe", "heimdall-watchdog.exe", "heimdall-contain.exe", "ollama.exe", "ollama app.exe"]
const LINUX_PROC = ["systemd", "init", "kthreadd", "systemd-journald", "systemd-logind", "systemd-udevd", "dbus-daemon", "sshd", "ollama", "heimdall-sensor", "heimdall-watchdog", "heimdall-contain", "containerd", "dockerd"]
export const PROTECTED_PROCESS_NAMES = new Set([...WIN_PROC, ...LINUX_PROC])

const WIN_PATH_PREFIXES = ["c:\\windows\\", "c:\\program files\\windows defender", "c:\\programdata\\microsoft\\windows defender", "c:\\program files\\heimdall", "c:\\programdata\\heimdall"]
const LINUX_PATH_PREFIXES = ["/bin/", "/sbin/", "/usr/bin/", "/usr/sbin/", "/usr/lib/", "/usr/libexec/", "/lib/", "/lib64/", "/boot/", "/etc/", "/proc/", "/sys/", "/dev/", "/opt/heimdall/"]

function extraProtectedPaths(): string[] {
  const own = [process.cwd(), path.dirname(process.execPath)]
  const env = (process.env.HEIMDALL_PROTECTED_PATHS ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  return [...own, ...env].map((p) => p.replace(/[\\/]+$/, "") + path.sep)
}

export function baseName(p: string): string {
  return p.split(/[\\/]/).pop()!.toLowerCase()
}

export function isProtectedPid(pid: number | undefined): boolean {
  if (pid === undefined) return false
  return pid <= 4 || pid === process.pid || pid === process.ppid
}

export function isProtectedImage(image: string | undefined): boolean {
  if (!image) return false
  if (PROTECTED_PROCESS_NAMES.has(baseName(image))) return true
  return isProtectedPath(image)
}

export function isProtectedPath(p: string | undefined): boolean {
  if (!p) return false
  const low = p.toLowerCase()
  if (WIN_PATH_PREFIXES.some((x) => low.startsWith(x))) return true
  const norm = p.startsWith("/") ? path.posix.normalize(p) : p
  if (LINUX_PATH_PREFIXES.some((x) => norm.startsWith(x))) return true
  return extraProtectedPaths().some((x) => (norm + path.sep).startsWith(x))
}
