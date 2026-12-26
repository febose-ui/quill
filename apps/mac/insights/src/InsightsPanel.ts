/**
 * Quill insights panel for the macOS menu-bar app.
 *
 * A pure Preact component written with the `h()` hyperscript API (rather than
 * JSX) so it compiles under the scaffold's root TypeScript config, which does
 * not enable the JSX transform. It renders an `InsightsPayload`: score dials
 * (clarity / engagement / delivery / overall), the detected tone, basic
 * analytics, issue counts, an explicit empty state, optional actionable issue
 * rows, and an AI slot that always shows the literal text "AI not connected".
 *
 * The component performs no checking, holds no state and makes no network
 * calls — the host shell owns all actions.
 */
import { h } from 'preact';
import type { Category, Issue, Replacement, ScoreSet } from '@quill/core';
import type { InsightsPanelProps } from './types';

/** The literal, untranslated status shown wherever an AI feature would go. */
export const AI_NOT_CONNECTED = 'AI not connected';

type ScoreMetric = keyof ScoreSet;

/** Display order and label for each score dial. */
const SCORE_METRICS: ReadonlyArray<{ metric: ScoreMetric; label: string }> = [
  { metric: 'clarity', label: 'Clarity' },
  { metric: 'engagement', label: 'Engagement' },
  { metric: 'delivery', label: 'Delivery' },
  { metric: 'overall', label: 'Overall' },
];

/** Stable display order for the six issue categories in the contract. */
const CATEGORY_ORDER: readonly Category[] = [
  'spelling',
  'grammar',
  'style',
  'punctuation',
  'capitalization',
  'readability',
];

/** Human-friendly heading for each category. */
const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  spelling: 'Spelling',
  grammar: 'Grammar',
  style: 'Style',
  punctuation: 'Punctuation',
  capitalization: 'Capitalization',
  readability: 'Readability',
};

/** Clamp a value into 0-100 and round it, guarding against non-finite input. */
function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Format a statistic for display, guarding against non-finite input. */
function formatStat(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(value * 10) / 10);
}

/** Capitalise the first letter of a label for display. */
function capitalise(value: string): string {
  return value.length === 0 ? value : value.charAt(0).toUpperCase() + value.slice(1);
}

/** Render one score as an accessible circular dial with a numeric value. */
function ScoreDial({
  metric,
  label,
  value,
}: {
  metric: ScoreMetric;
  label: string;
  value: number;
}) {
  const score = clampScore(value);
  return h(
    'div',
    {
      class: 'score-dial',
      'data-metric': metric,
      role: 'meter',
      'aria-label': `${label} score`,
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(score),
      style: {
        background: `radial-gradient(closest-side, #fff 86%, transparent 87%), conic-gradient(#0ea5e9 ${score}%, #e5e7eb ${score}% 100%)`,
      },
    },
    h('span', { class: 'score-value' }, String(score)),
    h('span', { class: 'score-label' }, label),
  );
}

/** Render a single named statistic as a description-list row. */
function Stat({
  name,
  label,
  value,
  suffix,
}: {
  name: string;
  label: string;
  value: number;
  suffix?: string;
}) {
  return h(
    'div',
    { class: 'stat', 'data-stat': name },
    h('dt', { class: 'stat-label' }, label),
    h('dd', { class: 'stat-value' }, `${formatStat(value)}${suffix ?? ''}`),
  );
}

/** Render an actionable issue with its Apply and Ignore buttons. */
function IssueRow({
  issue,
  onApply,
  onIgnore,
}: {
  issue: Issue;
  onApply: (issue: Issue, replacement: Replacement) => void;
  onIgnore: (issue: Issue) => void;
}) {
  const fixes = issue.replacements.map((replacement) =>
    h(
      'button',
      {
        key: replacement.value,
        type: 'button',
        class: 'apply-button',
        onClick: () => onApply(issue, replacement),
      },
      replacement.value === '' ? 'Remove' : `Apply: ${replacement.label ?? replacement.value}`,
    ),
  );

  return h(
    'li',
    { class: 'insight-issue', 'data-rule-id': issue.ruleId, 'data-category': issue.category },
    h('strong', { class: 'issue-title' }, issue.title),
    h('span', { class: 'issue-message' }, issue.message),
    h(
      'div',
      { class: 'issue-actions' },
      ...fixes,
      h(
        'button',
        { type: 'button', class: 'ignore-button', onClick: () => onIgnore(issue) },
        'Ignore',
      ),
    ),
  );
}

/**
 * Render the aggregated insights for a piece of writing. When issues and both
 * callbacks are supplied, actionable rows are shown beneath the counts;
 * otherwise the panel is a read-only summary.
 */
export function InsightsPanel({
  insights,
  issues,
  hasText = true,
  onApply,
  onIgnore,
}: InsightsPanelProps) {
  const { scores, tone, stats, categoryCounts, goalAdherence, issueCount } = insights;
  const hasIssues = issueCount > 0 || (issues?.length ?? 0) > 0;

  const scoresSection = h(
    'section',
    { class: 'scores', 'aria-label': 'Writing scores' },
    h('h2', { class: 'section-title' }, 'Scores'),
    h(
      'div',
      { class: 'score-dials' },
      ...SCORE_METRICS.map(({ metric, label }) =>
        h(ScoreDial, { key: metric, metric, label, value: scores[metric] }),
      ),
    ),
  );

  const toneSection = h(
    'section',
    { class: 'tone', 'aria-label': 'Tone' },
    h('h2', { class: 'section-title' }, 'Tone'),
    h(
      'p',
      { class: 'tone-result', 'data-tone': tone.label },
      h('strong', { class: 'tone-label' }, capitalise(tone.label)),
      h('span', { class: 'tone-confidence' }, `${clampScore(tone.confidence * 100)}% confidence`),
    ),
    tone.evidence.length > 0
      ? h(
          'ul',
          { class: 'tone-evidence' },
          ...tone.evidence.map((word, index) => h('li', { key: `${word}:${index}` }, word)),
        )
      : null,
  );

  const analyticsSection = h(
    'section',
    { class: 'analytics', 'aria-label': 'Analytics' },
    h('h2', { class: 'section-title' }, 'Analytics'),
    h(
      'dl',
      { class: 'analytics-stats' },
      h(Stat, { name: 'words', label: 'Words', value: stats.words }),
      h(Stat, { name: 'characters', label: 'Characters', value: stats.characters }),
      h(Stat, { name: 'sentences', label: 'Sentences', value: stats.sentences }),
      h(Stat, { name: 'paragraphs', label: 'Paragraphs', value: stats.paragraphs }),
      h(Stat, {
        name: 'reading-minutes',
        label: 'Reading time',
        value: stats.readingMinutes,
        suffix: ' min read',
      }),
    ),
  );

  const categoryRows = CATEGORY_ORDER.filter((category) => (categoryCounts[category] ?? 0) > 0).map(
    (category) =>
      h(
        'li',
        { key: category, class: 'category-count', 'data-category': category },
        h('span', { class: 'category-label' }, CATEGORY_LABELS[category]),
        h('span', { class: 'category-value' }, String(categoryCounts[category] ?? 0)),
      ),
  );

  const issueRows =
    issues && issues.length > 0 && onApply && onIgnore
      ? h(
          'ul',
          { class: 'insight-issues' },
          ...issues.map((issue) =>
            h(IssueRow, {
              key: `${issue.ruleId}:${issue.start}`,
              issue,
              onApply,
              onIgnore,
            }),
          ),
        )
      : null;

  const issueContent = hasIssues
    ? h(
        'div',
        { class: 'issue-summary' },
        h('p', { class: 'issue-total' }, `${issueCount} ${issueCount === 1 ? 'issue' : 'issues'}`),
        h('p', { class: 'goal-adherence' }, `${clampScore(goalAdherence)}% goal adherence`),
        categoryRows.length > 0 ? h('ul', { class: 'category-counts' }, ...categoryRows) : null,
        issueRows,
      )
    : h(
        'p',
        { class: 'empty-state' },
        hasText ? 'No issues found. Your writing looks good!' : 'No issues found yet.',
      );

  const aiSlot = h(
    'section',
    { class: 'ai-slot', 'aria-label': 'AI insights' },
    h('h2', { class: 'section-title' }, 'AI rewrite'),
    h('p', { class: 'ai-status' }, AI_NOT_CONNECTED),
  );

  return h(
    'div',
    { class: 'quill-insights-panel' },
    h(
      'header',
      { class: 'panel-header' },
      h('h1', { class: 'panel-title' }, 'Quill Insights'),
      h('span', { class: 'issue-count' }, `${issueCount} ${issueCount === 1 ? 'issue' : 'issues'}`),
    ),
    scoresSection,
    toneSection,
    analyticsSection,
    h('section', { class: 'issues', 'aria-label': 'Issue summary' }, issueContent),
    aiSlot,
  );
}
