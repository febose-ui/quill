/**
 * @quill/core/goals — deterministic, offline writing-goal tuning.
 *
 * Public API:
 *   applyGoals(issues, goals)     filter / down-rank issues for the goals
 *   goalAdherence(issues, goals)  goal-adjusted adherence score (0-100)
 *   describeGoals(goals)          human-readable goal summary
 */
export { applyGoals } from './applyGoals';
export { goalAdherence } from './goalAdherence';
export { describeGoals } from './describeGoals';
