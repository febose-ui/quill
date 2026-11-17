import type { Category, Issue, Severity, WritingGoals } from '@quill/core';

/**
 * Severity ladder, weakest first. Downgrading an issue moves it one rung
 * towards `info`; it never increases severity.
 */
const SEVERITY_LADDER: readonly Severity[] = ['info', 'suggestion', 'warning', 'error'];

/**
 * Relative cost of an issue when computing goal adherence. The null prototype
 * keeps inherited keys such as `toString` from being treated as severities.
 */
const SEVERITY_WEIGHT: Readonly<Record<Severity, number>> = Object.assign(Object.create(null), {
  info: 1,
  suggestion: 3,
  warning: 6,
  error: 10,
});

/**
 * Relaxation points accumulated for each issue category.
 *
 * Correctness categories (`spelling`, `grammar`) always stay at zero: no
 * writing goal ever weakens a real correctness check. Presentation categories
 * accumulate points from the goal dimensions; two or more points remove an
 * issue entirely, one point lowers its severity by a single step.
 */
export type RelaxationByCategory = Record<Category, number>;

/** Compute the per-category relaxation points implied by a set of goals. */
export function relaxationByCategory(goals: WritingGoals): RelaxationByCategory {
  const relaxation: RelaxationByCategory = Object.assign(Object.create(null), {
    spelling: 0,
    grammar: 0,
    style: 0,
    punctuation: 0,
    capitalization: 0,
    readability: 0,
  });

  // Formality: casual prose tolerates loose style; neutral/formal do not.
  if (goals.formality === 'casual') {
    relaxation.style += 2;
    relaxation.readability += 1;
  }

  // Audience: specialist readers expect denser prose, so readability nudges
  // matter less. Correctness rules stay strict for every audience.
  if (
    goals.audience === 'academic' ||
    goals.audience === 'business' ||
    goals.audience === 'technical'
  ) {
    relaxation.readability += 1;
  }

  // Domain: creative writing deliberately bends stylistic and mechanical
  // conventions. Other non-general domains simply tolerate denser prose.
  if (goals.domain === 'creative') {
    relaxation.style += 2;
    relaxation.punctuation += 1;
    relaxation.capitalization += 1;
    relaxation.readability += 1;
  } else if (
    goals.domain === 'academic' ||
    goals.domain === 'business' ||
    goals.domain === 'technical'
  ) {
    relaxation.readability += 1;
  }

  // Intent: narrative and descriptive writing allows more stylistic latitude
  // than direct informing or persuasion.
  if (goals.intent === 'tellStory') {
    relaxation.style += 1;
    relaxation.readability += 1;
  } else if (goals.intent === 'describe') {
    relaxation.style += 1;
  }

  // Tone: a friendly voice permits a looser style than the other tones.
  if (goals.tone === 'friendly') {
    relaxation.style += 1;
  }

  return relaxation;
}

/** Lower a severity by `steps` rungs, clamping at `info`. */
export function downgradeSeverity(severity: Severity, steps: number): Severity {
  const index = SEVERITY_LADDER.indexOf(severity);
  const safeIndex = index === -1 ? 0 : index;
  const target = Math.max(0, safeIndex - steps);
  return SEVERITY_LADDER[target] ?? 'info';
}

export interface IssueDisposition {
  /** Whether the issue should appear in the goal-adjusted output. */
  include: boolean;
  /** The severity the issue should carry in the goal-adjusted output. */
  severity: Severity;
}

/** Decide how a single issue is affected by the computed relaxation. */
export function dispositionFor(issue: Issue, relaxation: RelaxationByCategory): IssueDisposition {
  const points = relaxation[issue.category] ?? 0;
  if (points <= 0) {
    return { include: true, severity: issue.severity };
  }
  if (points >= 2) {
    return { include: false, severity: issue.severity };
  }
  return { include: true, severity: downgradeSeverity(issue.severity, 1) };
}

export function severityWeight(severity: Severity): number {
  return Object.hasOwn(SEVERITY_WEIGHT, severity) ? (SEVERITY_WEIGHT[severity] ?? 0) : 0;
}
