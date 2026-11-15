/**
 * NEX — public barrel.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export { HOLD } from "./types"
export type {
  NexMessage,
  NexRequest,
  NexContext,
  NexContextSource,
  NexToolResult,
  NexModelClient,
  NexModelRequest,
  NexModelResult,
  NexTurn,
} from "./types"
export { pickNexRouteClass } from "./route-class"
export { assembleNexContext } from "./context"
export { runNexTool, gateTool, isDestructiveTool, isRegisteredTool, NEX_TOOLS, DESTRUCTIVE_TOOLS } from "./tools"
export { createOllamaModelClient } from "./model-client"
export { runNexTurn } from "./loop"
export { listNexTurns, appendNexTurn, nexDataDir, nexTranscriptPath } from "./store"
