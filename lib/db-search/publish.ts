/**
 * Optional publish of query summaries onto WhisperMesh / SignalFrame team-bus.
 * Never posts raw row payloads — only a short summary (counts + dialect/doc).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { postTeamMessage } from "@/lib/signalframe/team-bus"

export function publishQuerySummary(input: {
  kind: "json" | "sql"
  from?: string
  summary: string
}): { ok: true; id: string } | { ok: false; error: string } {
  const body = `[db-search/${input.kind}] ${input.summary}`.slice(0, 2000)
  const r = postTeamMessage({
    channel: "team",
    body,
    from: (input.from || "db-search").slice(0, 64),
  })
  if (!r.ok) return { ok: false, error: r.error }
  return { ok: true, id: r.id }
}
