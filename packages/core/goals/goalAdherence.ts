import type { Issue, WritingGoals } from '@quill/core';
import { applyGoals } from './applyGoals';
import { severityWeight } from './policy';

/**
 * How closely the writing adheres to the selected goals, as a number 0-100.
 *
 * Adherence starts at 100 and loses points for every issue that is still
 * relevant after goals are applied, weighted by severity. Because goal-
 * irrelevant issues are filtered or down-ranked first, the same text scores
 * higher under goals that tolerate its style and lower under strict goals.
 */
export function goalAdherence(issues: Issue[], goals: WritingGoals): number {
  const relevant = applyGoals(issues, goals);
  let penalty = 0;
  for (const issue of relevant) {
    penalty += severityWeight(issue.severity);
  }

  const score = 100 - penalty;
  if (!Number.isFinite(score)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}
