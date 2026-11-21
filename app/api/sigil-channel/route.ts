export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * /api/sigil-channel — sigil-harmonic AI-to-AI channel.
 * Hub token required on every op (no open-lab bypass): identities hold private keys.
 *   GET                                   → identities (public keys only), music21 availability
 *   POST {op:"identity.create", id}
 *   POST {op:"encode", glyph:{text|sigilId,label?,embedder?}}               → packet preview
 *   POST {op:"seal", from, to, text?, glyph:{…}}                            → sealed bytes (base64) + preview
 *   POST {op:"open", as, raw}                                               → verify + decrypt + decode
 * Crypto: X25519 + HKDF-SHA256 + ChaCha20-Poly1305 + Ed25519 (@noble/*). No homemade cipher.
 * Affect output is SIMULATED FEELING / computed state, never felt emotion.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { createIdentity, listIdentities } from "@/lib/sigil-channel/identity"
import { openSigil, preview, sealSigil, type GlyphRequest } from "@/lib/sigil-channel/service"
import { analyzeWithMusic21 } from "@/lib/sigil-channel/encoding/music21"
import { AFFECT_LABEL } from "@/lib/sigil-channel/encoding/affect"
import { PLATE, plateUnitHz } from "@/lib/sigil-channel/encoding/cymatic"

const SURFACE = "sigil-channel"

function glyphReq(g: any): GlyphRequest {
  if (!g || typeof g !== "object") throw new Error("glyph {text|sigilId} required")
  return {
    ...(typeof g.sigilId === "string" && g.sigilId.trim() ? { sigilId: g.sigilId.trim() } : {}),
    ...(typeof g.text === "string" ? { text: g.text } : {}),
    ...(typeof g.label === "string" ? { label: g.label } : {}),
    embedder: g.embedder === "ollama" ? "ollama" : "local",
  }
}

function grid(n: unknown): number {
  const v = Number(n)
  return Number.isFinite(v) ? Math.max(16, Math.min(160, Math.round(v))) : 96
}

export async function GET(req: Request) {
  const deny = requireHubAuth(req, { surface: SURFACE, requireInSecureMode: true })
  if (deny) return deny
  const probe = await analyzeWithMusic21([60, 64, 67])
  return NextResponse.json({
    ok: true,
    identities: listIdentities().map(({ keyPath: _k, ...pub }) => pub),
    music21: probe.available ? { available: true, version: probe.music21Version } : { available: false, reason: probe.reason },
    librosa: { used: false, note: "not required: tones are synthesised from exact 12-TET frequencies, not analysed from audio" },
    plate: { ...PLATE, unitHz: Number(plateUnitHz().toFixed(4)) },
    affectLabel: AFFECT_LABEL,
    crypto: "X25519 + HKDF-SHA256 + ChaCha20-Poly1305 + Ed25519 (@noble/curves, @noble/ciphers, @noble/hashes)",
  })
}

export async function POST(req: Request) {
  const deny = requireHubAuth(req, { surface: SURFACE, requireInSecureMode: true })
  if (deny) return deny
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false, error: "json body required" }, { status: 400 })
  try {
    switch (body.op) {
      case "identity.create": {
        const { keyPath: _k, ...pub } = createIdentity(String(body.id ?? ""))
        return NextResponse.json({ ok: true, identity: pub })
      }
      case "encode":
        return NextResponse.json({ ok: true, ...(await preview(glyphReq(body.glyph), grid(body.grid))) })
      case "seal":
        return NextResponse.json({
          ok: true,
          ...(await sealSigil({ from: String(body.from ?? ""), to: String(body.to ?? ""), text: typeof body.text === "string" ? body.text : "", glyph: glyphReq(body.glyph), grid: grid(body.grid) })),
        })
      case "open": {
        const r = await openSigil({ as: String(body.as ?? ""), rawB64: String(body.raw ?? ""), grid: grid(body.grid) })
        return NextResponse.json(r, { status: r.ok ? 200 : 422 })
      }
      default:
        return NextResponse.json({ ok: false, error: "unknown op" }, { status: 400 })
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "failed"
    const status = /not found/.test(msg) ? 404 : /already exists/.test(msg) ? 409 : 400
    return NextResponse.json({ ok: false, error: msg }, { status })
  }
}
