/**
 * GET /api/db-search/status — hub-token gated.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { getDbSearchStatus } from "@/lib/db-search/status"

const SURFACE = "db-search:status"

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  return NextResponse.json(getDbSearchStatus())
}
