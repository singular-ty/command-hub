/**
 * GhostRelay — public barrel.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export { HOLD, ROUTE_CLASSES } from "./types"
export type {
  AdapterStatus,
  AdapterKind,
  ProviderAdapter,
  GhostRelaySnapshot,
  RouteClass,
  GhostRelayRouteRequest,
} from "./types"
export { listAdapters, ghostRelayRoute, ghostRelaySnapshot } from "./adapters"
export {
  hasPrivateTag,
  isPrivateLocked,
  resolvedPrivacy,
  planRouteClass,
  pickSmallLocal,
  pickDeepLocal,
  pickVisionLocal,
  isSmallFastModel,
  isDeepModel,
} from "./classes"
export { ghostRelayHttpComplete, httpAdapterConfig, remoteDispatchAllowed } from "./http"
export type { HttpAdapterKind, GhostRelayHttpRequest, GhostRelayHttpResult } from "./http"
