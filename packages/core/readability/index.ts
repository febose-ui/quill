/**
 * @quill/core/readability — offline, deterministic readability analysis.
 *
 * Public API (per SPEC §5):
 *   sentenceStats, fleschReadingEase, fleschKincaidGrade, analyzeReadability
 * plus the result types used by callers.
 */

export { sentenceStats } from './stats';
export type { SentenceStats, SentenceSpan } from './stats';
export { fleschReadingEase, fleschKincaidGrade, readabilityLevel } from './scores';
export type { ReadabilityLevel } from './scores';
export { analyzeReadability } from './analyze';
export type { ReadabilityResult } from './analyze';
