/**
 * Choose a GhostRelay route class for a NEX turn.
 * Operator-supplied routeClass always wins. Otherwise: images → vision;
 * PRIVATE tags stay private; explicit "gpu"/"gpu-heavy" language → gpu-heavy;
 * otherwise FAST (small local). DEEP only when the operator asks for it.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { RouteClass } from "@/lib/ghostrelay"
import { ROUTE_CLASSES, hasPrivateTag } from "@/lib/ghostrelay"
import type { NexRequest } from "./types"

export function pickNexRouteClass(req: NexRequest): RouteClass {
  if (req.routeClass && ROUTE_CLASSES.includes(req.routeClass)) return req.routeClass
  if (req.images && req.images.length > 0) return "vision"
  if (hasPrivateTag(req.contextTags)) return "private"
  const text = (req.text || "").toLowerCase()
  if (/\bgpu-heavy\b|\bgpu heavy\b/.test(text)) return "gpu-heavy"
  if (/\bdeep\b/.test(text) && /\b(model|reason|mixtral|analysis)\b/.test(text)) return "deep"
  if (req.privacy === "local-only" || req.privacy == null) return "private"
  return "fast"
}
