/**
 * How this hub expects to reach iKy — derived ONLY from IKY_API_URL (no probing, no guessing).
 * The live up/down answer is ikyStatus(); this just tells the operator which install path the
 * URL corresponds to, so the not-running panel can show the right start command.
 *
 * iKy (GPL-3.0) © Kennedy Bro (kennbroorg) and contributors — https://github.com/kennbroorg/iKy
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { IKY_UPSTREAM_COMMIT } from "./catalog"

export type IkyInstallMode = "compose-overlay" | "docker-host" | "native-loopback" | "lan" | "unset-default"

export interface IkyInstallInfo {
  mode: IkyInstallMode
  /** IKY_API_URL as configured, or null when unset (client then uses http://127.0.0.1:5000). */
  configuredUrl: string | null
  pinnedCommit: string
  startCommand: string
  checkCommand: string
}

export function ikyInstallInfo(env: Record<string, string | undefined> = process.env): IkyInstallInfo {
  const raw = (env.IKY_API_URL || "").trim()
  let host = ""
  try {
    host = raw ? new URL(raw).hostname.toLowerCase() : ""
  } catch {
    host = ""
  }
  const base = { configuredUrl: raw || null, pinnedCommit: IKY_UPSTREAM_COMMIT }
  if (host === "iky-backend") {
    return {
      ...base,
      mode: "compose-overlay",
      startCommand: "scripts/hub-up.sh   (docker compose -f docker-compose.yml -f docker-compose.iky.yml up -d --build)",
      checkCommand: "docker compose -f docker-compose.yml -f docker-compose.iky.yml ps iky-backend iky-redis",
    }
  }
  if (host === "host.docker.internal") {
    return {
      ...base,
      mode: "docker-host",
      startCommand: "on the Docker host: scripts/iky/iky-native.sh start (bind 127.0.0.1:5000 is NOT reachable from a container; prefer scripts/hub-up.sh)",
      checkCommand: "scripts/iky/iky-native.sh status",
    }
  }
  if (!raw || host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]") {
    return {
      ...base,
      mode: raw ? "native-loopback" : "unset-default",
      startCommand: "scripts/iky/install-iky.sh --native && scripts/iky/iky-native.sh start   (scripts/hub-start.sh starts it unless --no-iky)",
      checkCommand: "scripts/iky/iky-native.sh status",
    }
  }
  return {
    ...base,
    mode: "lan",
    startCommand: `start iKy on the host behind ${raw} (iKy README: just build && just up)`,
    checkCommand: `curl -s ${raw.replace(/\/+$/, "")}/tasklist`,
  }
}
