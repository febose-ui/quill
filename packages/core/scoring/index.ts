/**
 * @quill/core/scoring — explainable, offline writing scores (SPEC §9.3).
 *
 * Public API:
 *   scoreWriting(input): ScoreSet
 * plus ScoringInput and a few helpers used to build/inspect the scores.
 */

export { scoreWriting, scoreSignals, clampScore, wordChoiceScore } from './scoreWriting';
export { tokenizeWords, splitSentencesForStats } from './scoreWriting';
export type { ScoringInput, ScoreSignals } from './scoreWriting';
