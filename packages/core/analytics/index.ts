/**
 * Writing analytics for Quill: document statistics, daily goal progress and
 * local word-count tracking. No models, no network, no persistent storage.
 */
export { textStats, goalProgress } from './stats';
export { recordWords, weeklyStats, currentStreak, exportWordLog, hydrateWordLog } from './storage';
