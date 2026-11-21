/**
 * Kepler Intelligence Engine public surface (server-side).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export * from "./types"
export { ingestDataset, detectFormat } from "./ingest"
export { extractRules, normalizePatent } from "./extract-rules"
export { extractWithLocalModel, chooseTextModel, parseLlmEntities } from "./extract-llm"
export { canonicalKey, entityId, mergeMentions } from "./normalize"
export { buildRelationships, heimdallCorrelate } from "./relationships"
export { geocodeName, loadGazetteer, isCountry } from "./geocode"
export { buildEntityGraph } from "./pipeline"
export { graphToKeplerDatasets, echoPulseToKeplerDataset, EDGE_STYLE } from "./kepler-format"
export { saveGraph, listGraphs, loadGraph, setKeplerDataDirForTests } from "./store"
export { handOffForAnalysis, runEntityAnalysisJob, analysisPrompt } from "./handoff"
