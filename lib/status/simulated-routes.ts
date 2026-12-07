// Routes whose main panel is still NOT wired to a real backend (unbuilt, static catalog, or a
// local-only toy). A banner is shown on these routes so nobody mistakes them for live data.
//
// Re-audited 2026-11-24 (America/New_York) against the live code. Routes that were made real
// in PR #12 / PR #16 and later sweeps were REMOVED from this list — they no longer wear a
// banner: /beastwagon (/api/live/beastwagon), /command-prompt + /linux-terminal (/api/lab/shell),
// /windows-terminal (/api/live/shell), /file-explorer (/api/live/fs), /conscious-terminal
// (/api/llm/chat + /api/live/sys), /terminal (/api/live/shell|recon|sys), /intelligence/cctv
// (/api/cctv/*), /intelligence/erd (/api/erd), /intelligence/osint (/api/live/recon),
// /intelligence/messages (/api/live/messages), /intelligence/sigint (/api/sigint/spectrum →
// rtl_power), /intelligence/vault-streams (/api/live/db), /legacy-modules (/api/modules/legacy),
// /system-config (/api/brain/runtime + /api/llm/status), /obsidian-vault + /markdown-editor
// (/api/live/vault), /visualizations (/api/live/topology|sys + cached data packs),
// /network-security (/api/live/net + firewall logs), /threat-analysis (/api/security/ids/status),
// /reports (/api/live/reports), /self-healing (static notice that the theater was removed).
//
// tests/anti-mock-tripwire.test.ts and scripts/integrity/anti-mock-tripwire.mjs (Rule B) fail
// if any verified-real route above is put back on this list.
export const SIMULATED_ROUTES: Record<string, string> = {
  "/dev/files?tab=browser": "Static catalog of hub source files (not a live directory). Use the File Explorer tab (/dev/files?tab=explorer) for the real host filesystem.",
  "/dev/files": "Static catalog of hub source files (not a live directory). Use the File Explorer tab (/dev/files?tab=explorer) for the real host filesystem.",
  "/dev/terminal?tab=dashboard": "Local-only demo terminal (help/status/version) and planned plugins that are NOT BUILT. Use the Terminal tab (/dev/terminal) for a real shell.",
  "/intel/recruitment?tab=recruit": "No candidate database is connected (not built); searches return nothing.",
  "/intel/recruitment?tab=recruitment": "No candidate database is connected (not built); searches return nothing.",
  "/intel/recruitment": "No candidate database is connected (not built); searches return nothing.",
  "/intel/comms?tab=secure": "No secure-messaging transport exists (not built); drafts stay in this browser and nothing is sent.",
  "/intel/signals?tab=signal": "Waveform/FFT are synthesized from the dial settings, not a receiver feed. Use the SIGINT tab (/intel/signals) for real RTL-SDR spectrum.",
  "/signal/sacred-hall": "Glyph power/resonance values are design constants (HYPOTHESIS), not measurements.",
  "/overview?tab=singularity": "Mesh roster is a stub (no live peers) and the harmonic monitor has no measured source; threat-intel and IRONMIRROR panels are live.",
}

/** Routes verified real in the 2026-11-24 audit. Must never re-enter SIMULATED_ROUTES. */
export const VERIFIED_REAL_ROUTES: readonly string[] = [
  "/signal/beastwagon",
  "/dev/terminal?tab=prompt",
  "/dev/terminal?tab=linux",
  "/dev/terminal?tab=windows",
  "/dev/files?tab=explorer",
  "/dev/terminal?tab=conscious",
  "/dev/terminal?tab=terminal", "/dev/terminal",
  "/intel/cctv",
  "/intel/map?tab=erd",
  "/intel/osint?tab=osint", "/intel/osint",
  "/intel/comms?tab=messages", "/intel/comms",
  "/intel/signals?tab=sigint", "/intel/signals",
  "/vault/streams",
  "/dev/legacy-modules",
  "/settings/system",
  "/vault/obsidian",
  "/dev/editors?tab=markdown", "/dev/editors",
  "/overview/visualizations",
  "/ops/security?tab=network", "/ops/security",
  "/ops/security?tab=threats",
  "/ops/reports",
  "/ops/security?tab=healing",
  "/ops/devices?tab=phone", "/ops/devices",
  "/offsec/android-lab",
  "/dev/tests?tab=autonomy",
  "/",
]

/** AURORA BLACK: consolidated pages key their tabs as "<route>?tab=<id>"; the bare route means the default tab. */
export function simulatedReason(pathname: string | null | undefined, tab?: string | null): string | null {
  if (!pathname) return null
  if (tab) return SIMULATED_ROUTES[`${pathname}?tab=${tab}`] ?? null
  return SIMULATED_ROUTES[pathname] ?? null
}
