import type {
  Category,
  InsightsPayload,
  Issue,
  ScoreSet,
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
   * verbatim (clamped); otherwise the standalone fallback below is computed so
   * this module remains usable without sibling imports.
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

/**
 * Derive a 0-100 adherence score from the issues found and the active goals.
 *
 * This is a deterministic heuristic that depends only on shared contract
 * types: more issues per word lower adherence, and stricter formality /
 * audience / intent goals make each issue weigh a little more. It stays local
 * so the insights module remains standalone (no sibling imports, no model, no
 * network).
 */
function computeGoalAdherence(issues: Issue[], stats: TextStats, goals: WritingGoals): number {
  const count = issues.length;
  if (count === 0) {
    return 100;
  }

  const wordCount =
    stats !== undefined && Number.isFinite(stats.words) && stats.words > 0 ? stats.words : 0;
  // With no usable word count, assume a short ten-word document so a single
  // issue still produces a meaningful (but finite) penalty.
  const issuesPerHundredWords = wordCount > 0 ? (count / wordCount) * 100 : count * 10;

  let weight = 1;
  if (goals?.formality === 'formal') {
    weight += 0.25;
  }
  if (goals?.audience === 'business' || goals?.audience === 'academic') {
    weight += 0.15;
  }
  if (goals?.intent === 'persuade' || goals?.intent === 'convince') {
    weight += 0.1;
  }

  return clampPercent(100 - issuesPerHundredWords * 2 * weight);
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
        : computeGoalAdherence(issues, input.stats, input.goals),
    issueCount: issues.length,
  };
}
