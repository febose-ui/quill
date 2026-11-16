import type { Issue, WritingGoals } from '@quill/core';
import { dispositionFor, relaxationByCategory } from './policy';

/**
 * Return a goal-adjusted copy of `issues`.
 *
 * Issues are filtered out or down-ranked (lower severity) according to the
 * selected formality, audience, domain, intent and tone. Correctness issues
 * (spelling and grammar) are never weakened.
 *
 * The input array and its issue objects are never mutated: a fresh array of
 * fresh issue objects is always returned, preserving the original relative
 * order of the issues that survive.
 */
export function applyGoals(issues: Issue[], goals: WritingGoals): Issue[] {
  const relaxation = relaxationByCategory(goals);
  const adjusted: Issue[] = [];

  for (const issue of issues) {
    const disposition = dispositionFor(issue, relaxation);
    if (!disposition.include) {
      continue;
    }
    // Always clone so callers can safely mutate the result without affecting
    // the input, even when nothing about this particular issue changed.
    adjusted.push(
      disposition.severity === issue.severity
        ? { ...issue }
        : { ...issue, severity: disposition.severity },
    );
  }

  return adjusted;
}
