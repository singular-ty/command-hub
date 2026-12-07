export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse, type NextRequest } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { getSkillMode, listSkills, setSkillMode, skillTriggers, type SkillMode } from "@/lib/hub-skills/registry"

/** GET — list skill packs with mode + provenance (hub token). ?test=<text> reports trigger matches. */
export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: "hub-skills" })
  if (denied) return denied
  const test = request.nextUrl.searchParams.get("test")
  return NextResponse.json({
    ok: true,
    defaultMode: "off",
    skills: listSkills().map((s) => ({
      id: s.id,
      name: s.name,
      aliases: s.aliases,
      packDir: s.packDir,
      description: s.description,
      mode: getSkillMode(s.id),
      provenance: s.provenance,
      bodyChars: s.body.length,
      triggerCases: s.triggerCases.length,
      ...(test != null ? { triggersOnTest: skillTriggers(s.id, test) } : {}),
    })),
  })
}

/** POST {id, mode: off|auto|always} (hub token). */
export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: "hub-skills" })
  if (denied) return denied
  const body = await request.json().catch(() => ({}))
  const r = setSkillMode(String(body.id || ""), String(body.mode || "off") as SkillMode)
  return NextResponse.json(r, { status: r.ok ? 200 : 400 })
}
