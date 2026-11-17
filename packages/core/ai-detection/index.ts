/**
 * @quill/core/ai-detection — offline, deterministic AI-written-text signal.
 *
 * Public API:
 *   detectAiWriting(text): AiWritingResult
 *
 * Surface-feature heuristic only. No model, no SDK, no network, no telemetry.
 * The result is always explainable through the returned evidence and is never
 * a claim about authorship.
 */

export {
  AI_WRITING_DISCLAIMER,
  classifyLikelihood,
  clamp01,
  clampWeight,
  collectAiWritingEvidence,
  computeLikelihood,
  detectAiWriting,
  findPhraseMatches,
  splitSentences,
  tokenizeWords,
} from './detector';
