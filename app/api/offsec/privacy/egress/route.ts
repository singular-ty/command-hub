export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { evaluateEgressReadiness, getEgressConfig } from "@/lib/privacy/egress"
import { probeVpn } from "@/lib/privacy/vpn-probe"

/**
 * Privacy egress gate status (osec3). Auth-gated: it runs fixed read-only CLI
 * probes (`protonvpn-cli status`, `wg show interfaces`) and reveals VPN server /
 * country. Takes NO client input. Never returns proxy URLs, credentials, or the
 * VPN exit IP. "connected" only appears when a CLI positively reports it.
 */
export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "offsec:privacy-egress", requireInSecureMode: true })
  if (denied) return denied

  const cfg = getEgressConfig()
  const vpn = await probeVpn()
  const readiness = evaluateEgressReadiness(cfg, cfg.mode === "vpn" && !cfg.proxyActive ? vpn : null)

  return NextResponse.json({
    ok: true,
    mode: cfg.mode,
    httpProxyConfigured: Boolean(cfg.httpProxy),
    proxyActive: cfg.proxyActive,
    readiness: {
      ready: readiness.ready,
      route: readiness.route,
      reason: readiness.reason,
      failClosed: readiness.failClosed,
      legacyDirectFallback: readiness.legacyDirectFallback,
    },
    vpn,
    note: "Read-only probe. VPN login happens in the Proton CLI/app — the hub stores no VPN credentials.",
    lattice_sync: false,
  })
}
