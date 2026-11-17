/**
 * Pure "smarter side panel" helpers.
 *
 * Everything here is deterministic and local: it only reshapes data the panel
 * already has (issues, scores, goals). No model, no network, no DOM.
 */
import type { Category, Issue, ScoreSet, Severity } from '@quill/core';

/** Lower number = more important. Used to surface the fixes that matter first. */
const SEVERITY_RANK: Record<Severity, number> = {
  error: 0,
  warning: 1,
  suggestion: 2,
  info: 3,
};

/** Within a severity, spelling/grammar outrank stylistic preferences. */
const CATEGORY_RANK: Record<Category, number> = {
  spelling: 0,
  grammar: 1,
  punctuation: 2,
  capitalization: 3,
  style: 4,
  readability: 5,
};

/** Numeric priority for one issue; ties are broken by position then stability. */
export function issuePriority(issue: Issue): number {
  const fixable = issue.replacements.length > 0 ? 0 : 4;
  return SEVERITY_RANK[issue.severity] * 100 + CATEGORY_RANK[issue.category] * 10 + fixable;
}

/**
 * Stable, severity-first ordering of issues. The original array is not mutated
 * and the relative order of equal-priority issues is preserved.
 */
export function prioritizeIssues(issues: readonly Issue[]): Issue[] {
  return issues
    .map((issue, index) => ({ issue, index, priority: issuePriority(issue) }))
    .sort((a, b) => a.priority - b.priority || a.issue.start - b.issue.start || a.index - b.index)
    .map((entry) => entry.issue);
}

/** Plain-language explanation of why a category of issue is worth fixing. */
const CATEGORY_WHY: Record<Category, string> = {
  spelling: 'Correct spelling builds credibility and keeps readers on your message.',
  grammar: 'Clean grammar prevents misreadings and makes your point land clearly.',
  style: 'Simpler phrasing is faster to read and easier to act on.',
  punctuation: 'Punctuation guides rhythm and meaning; small fixes avoid confusion.',
  capitalization: 'Consistent capitalization makes your writing look polished and professional.',
  readability: 'Breaking up dense text helps more readers understand and respond.',
};

/** More specific rationales for the most common rules; falls back to category. */
const RULE_WHY: Record<string, string> = {
  'repeated-word': 'A repeated word is almost always a slip; removing it tightens the sentence.',
  'spell-misspelling': 'A misspelling distracts readers and can weaken your credibility.',
  'long-sentence': 'Long sentences are harder to follow; splitting them improves clarity.',
};

/** Short "why it matters" line for an issue card. Never empty. */
export function whyItMatters(issue: Issue): string {
  return RULE_WHY[issue.ruleId] ?? CATEGORY_WHY[issue.category];
}

/** Human-friendly band for a 0-100 score. Non-finite values are treated as poor. */
export type ScoreBand = 'excellent' | 'good' | 'fair' | 'poor';

export function scoreBand(score: number): ScoreBand {
  if (!Number.isFinite(score)) return 'poor';
  if (score >= 85) return 'excellent';
  if (score >= 70) return 'good';
  if (score >= 50) return 'fair';
  return 'poor';
}

const BAND_LABEL: Record<ScoreBand, string> = {
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
  poor: 'Needs work',
};

/** Label shown beside a score dial. */
export function scoreLabel(score: number): string {
  return BAND_LABEL[scoreBand(score)];
}

/** One-line position label for issue navigation, e.g. "2 of 5". */
export function formatIssuePosition(index: number, total: number): string {
  if (total <= 0) return '0 of 0';
  const safeIndex = Math.max(0, Math.min(total - 1, Math.trunc(index)));
  return `${safeIndex + 1} of ${total}`;
}

/** At-a-glance verdict derived from the issue list and the overall score. */
export interface WritingSummary {
  headline: string;
  detail: string;
  band: ScoreBand;
  topIssue: Issue | null;
}

export function buildSummary(issues: readonly Issue[], scores: ScoreSet | null): WritingSummary {
  const ordered = prioritizeIssues(issues);
  const topIssue = ordered[0] ?? null;
  const overall = scores?.overall;
  const band = overall === undefined ? 'poor' : scoreBand(overall);
  const count = issues.length;

  if (count === 0) {
    return {
      headline: overall === undefined ? 'Waiting for text' : 'Looking good',
      detail:
        overall === undefined
          ? 'Focus an editor or type here to see writing insights.'
          : 'No issues found in this text. Nice work.',
      band,
      topIssue: null,
    };
  }

  const detail = topIssue
    ? `Top priority: ${topIssue.title.toLowerCase()} — ${whyItMatters(topIssue)}`
    : '';
  return {
    headline: `${count} ${count === 1 ? 'issue' : 'issues'} to review`,
    detail,
    band,
    topIssue,
  };
}
