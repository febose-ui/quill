import type {
  Category,
  InsightsPayload,
  Issue,
  ScoreSet,
  Severity,
  TextStats,
  ToneResult,
  WritingGoals,
} from '@quill/core';

/**
 * Everything needed to build a serialisable {@link InsightsPayload}.
 *
 * All fields come from the shared contract in `@quill/core`; this module is a
 * pure aggregator and never imports a sibling Wave 2 subpath.
 */
export interface InsightsInput {
  text: string;
  issues: Issue[];
  scores: ScoreSet;
  tone: ToneResult;
  stats: TextStats;
  goals: WritingGoals;
  /**
   * Canonical adherence from `@quill/core/goals`. When supplied, it is used
   * verbatim (clamped); otherwise the local re-implementation of that same
   * formula below is used so this module remains usable without sibling
   * imports.
   */
  goalAdherence?: number;
}

/** Clamp to a finite value in [0, 100], mapping non-finite input to 0. */
function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

/** Severity ladder, weakest first (mirrors `@quill/core/goals`). */
const ADHERENCE_SEVERITY_LADDER: readonly Severity[] = ['info', 'suggestion', 'warning', 'error'];

/** Adherence penalty per severity (mirrors `@quill/core/goals`). */
const ADHERENCE_SEVERITY_WEIGHT: Readonly<Record<Severity, number>> = Object.assign(
  Object.create(null),
  { info: 1, suggestion: 3, warning: 6, error: 10 },
);

function adherenceSeverityWeight(severity: Severity): number {
  return Object.hasOwn(ADHERENCE_SEVERITY_WEIGHT, severity)
    ? (ADHERENCE_SEVERITY_WEIGHT[severity] ?? 0)
    : 0;
}

function adherenceDowngrade(severity: Severity, steps: number): Severity {
  const index = ADHERENCE_SEVERITY_LADDER.indexOf(severity);
  const safeIndex = index === -1 ? 0 : index;
  return ADHERENCE_SEVERITY_LADDER[Math.max(0, safeIndex - steps)] ?? 'info';
}

type AdherenceRelaxation = Record<Category, number>;

/** Per-category relaxation points (mirrors `relaxationByCategory` in goals). */
function adherenceRelaxation(goals: WritingGoals | undefined): AdherenceRelaxation {
  const relaxation: AdherenceRelaxation = Object.assign(Object.create(null), {
    spelling: 0,
    grammar: 0,
    style: 0,
    punctuation: 0,
    capitalization: 0,
    readability: 0,
  });

  if (goals?.formality === 'casual') {
    relaxation.style += 2;
    relaxation.readability += 1;
  }
  if (
    goals?.audience === 'academic' ||
    goals?.audience === 'business' ||
    goals?.audience === 'technical'
  ) {
    relaxation.readability += 1;
  }
  if (goals?.domain === 'creative') {
    relaxation.style += 2;
    relaxation.punctuation += 1;
    relaxation.capitalization += 1;
    relaxation.readability += 1;
  } else if (
    goals?.domain === 'academic' ||
    goals?.domain === 'business' ||
    goals?.domain === 'technical'
  ) {
    relaxation.readability += 1;
  }
  if (goals?.intent === 'tellStory') {
    relaxation.style += 1;
    relaxation.readability += 1;
  } else if (goals?.intent === 'describe') {
    relaxation.style += 1;
  }
  if (goals?.tone === 'friendly') {
    relaxation.style += 1;
  }

  return relaxation;
}

/**
 * Local re-implementation of the canonical `goalAdherence(issues, goals)`
 * formula from `@quill/core/goals`. It lives here (rather than being imported)
 * so this module stays standalone, but it is numerically identical: start at
 * 100 and subtract the severity weight of every issue that survives goal
 * relaxation, then round and clamp to [0, 100].
 */
function computeGoalAdherence(issues: Issue[], goals: WritingGoals): number {
  const relaxation = adherenceRelaxation(goals);
  let penalty = 0;
  for (const issue of issues) {
    const points = relaxation[issue.category] ?? 0;
    if (points >= 2) {
      continue;
    }
    const severity = points <= 0 ? issue.severity : adherenceDowngrade(issue.severity, 1);
    penalty += adherenceSeverityWeight(severity);
  }

  const score = 100 - penalty;
  if (!Number.isFinite(score)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Aggregate check results and computed metrics into a single serialisable
 * {@link InsightsPayload}.
 *
 * Pure: it never mutates its input, and `scores`, `tone` and `stats` are passed
 * straight through by reference. `issueCount` is always `issues.length` and
 * every issue is counted exactly once in `categoryCounts`, so the counts sum
 * to `issueCount` even for an unexpected category value.
 */
export function buildInsights(input: InsightsInput): InsightsPayload {
  const issues = Array.isArray(input.issues) ? input.issues : [];

  // A null-prototype object cannot be polluted by an unexpected category key,
  // so the per-category counts always sum exactly to `issueCount`.
  const categoryCounts = Object.create(null) as Partial<Record<Category, number>>;
  for (const issue of issues) {
    const category = issue.category;
    categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
  }

  return {
    scores: input.scores,
    tone: input.tone,
    stats: input.stats,
    categoryCounts,
    goalAdherence:
      input.goalAdherence !== undefined
        ? clampPercent(input.goalAdherence)
        : computeGoalAdherence(issues, input.goals),
    issueCount: issues.length,
  };
}
