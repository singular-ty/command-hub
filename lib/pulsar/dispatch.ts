/**
 * Hand a due Pulsar run to the compute-fabric job queue.
 * The job stays queued. Pulsar does not mark it complete and does not invent a model result.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import { submitFabricJob } from "@/lib/compute-fabric/jobs"
import type { DispatchInput, DispatchResult } from "./types"

export async function dispatchFabricJob(input: DispatchInput): Promise<DispatchResult> {
  try {
    const job = submitFabricJob(
      {
        type: input.schedule.work.type,
        capability: input.schedule.work.capability,
        privacy: input.schedule.work.privacy,
        modelPreference: input.schedule.work.modelPreference ?? undefined,
        inputs: input.schedule.work.inputs.map((item) => ({ ...item })),
        createdAt: input.enqueuedAt,
      },
      input.env,
    )
    return { fabricJobId: job.id, error: job.status === "queued" ? null : `fabric_status_${job.status}` }
  } catch (e) {
    return { fabricJobId: null, error: e instanceof Error ? e.message : String(e) }
  }
}
