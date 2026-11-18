/**
 * Public entry point for the local AI-writing heuristic.
 *
 * The result type is defined in ./detector.ts (local to this module, not in
 * the engine's shared types.ts) and re-exported here. types.ts imports the
 * type from this module; this module never imports types.ts, so no cycle is
 * introduced.
 */
export { detectAiWriting, AI_WRITING_DISCLAIMER } from "./detector.js";
export { deepScanAiWriting } from "./deep.js";
export type { AiWritingResult, AiWritingEvidence, AiWritingSentence } from "./detector.js";
export type { AiScanResponse } from "./deep.js";
