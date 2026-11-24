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
  "/file-browser": "Static catalog of hub source files (not a live directory). Use /file-explorer for the real host filesystem.",
  "/terminal-dashboard": "Local-only demo terminal (help/status/version) and planned plugins that are NOT BUILT. Use /terminal for a real shell.",
  "/intelligence/recruit": "No candidate database is connected (not built); searches return nothing.",
  "/intelligence/recruitment": "No candidate database is connected (not built); searches return nothing.",
  "/intelligence/secure": "No secure-messaging transport exists (not built); drafts stay in this browser and nothing is sent.",
  "/intelligence/signal": "Waveform/FFT are synthesized from the dial settings, not a receiver feed. Use /intelligence/sigint for real RTL-SDR spectrum.",
  "/sacred-hall": "Glyph power/resonance values are design constants (HYPOTHESIS), not measurements.",
  "/hub": "Mesh roster is a stub (no live peers) and the harmonic monitor has no measured source; threat-intel and IRONMIRROR panels are live.",
}

/** Routes verified real in the 2026-11-24 audit. Must never re-enter SIMULATED_ROUTES. */
export const VERIFIED_REAL_ROUTES: readonly string[] = [
  "/beastwagon",
  "/command-prompt",
  "/linux-terminal",
  "/windows-terminal",
  "/file-explorer",
  "/conscious-terminal",
  "/terminal",
  "/intelligence/cctv",
  "/intelligence/erd",
  "/intelligence/osint",
  "/intelligence/messages",
  "/intelligence/sigint",
  "/intelligence/vault-streams",
  "/legacy-modules",
  "/system-config",
  "/obsidian-vault",
  "/markdown-editor",
  "/visualizations",
  "/network-security",
  "/threat-analysis",
  "/reports",
  "/self-healing",
  "/phone-suite",
  "/offsec/android-lab",
  "/ai-autonomy-tests",
  "/",
]

export function simulatedReason(pathname: string | null | undefined): string | null {
  if (!pathname) return null
  return SIMULATED_ROUTES[pathname] ?? null
}
