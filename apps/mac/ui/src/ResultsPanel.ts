/**
 * Quill results panel for the macOS menu-bar app.
 *
 * A pure Preact component written with the `h()` hyperscript API (rather than
 * JSX) so it compiles under the scaffold's root TypeScript config, which does
 * not enable the JSX transform. It renders the issues produced by the offline,
 * rule-based checker, a small readability summary, and an explicit AI slot that
 * always shows the literal text "AI not connected". It performs no checking,
 * holds no state and makes no network calls — the host shell owns all actions.
 */
import { h } from 'preact';
import type { Issue, Replacement } from '@quill/core';
import { groupIssuesByCategory } from './grouping';
import type { ReadabilitySummary, ResultsPanelProps } from './types';

/** The literal, untranslated status shown wherever an AI feature would go. */
export const AI_NOT_CONNECTED = 'AI not connected';

/** Render a single issue, including its fix buttons and ignore action. */
function IssueRow({
  issue,
  onApply,
  onIgnore,
  onAddToDictionary,
}: {
  issue: Issue;
  onApply: (issue: Issue, replacement: Replacement) => void;
  onIgnore: (issue: Issue) => void;
  onAddToDictionary?: (word: string) => void;
}) {
  const fixButtons = issue.replacements.map((replacement) =>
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

  const addToDictionaryButton =
    onAddToDictionary && issue.category === 'spelling' && issue.original.length > 0
      ? [
          h(
            'button',
            {
              key: 'add-dictionary',
              type: 'button',
              class: 'add-dictionary-button',
              onClick: () => onAddToDictionary(issue.original),
            },
            'Add to dictionary',
          ),
        ]
      : [];

  return h(
    'li',
    { class: 'issue', 'data-rule-id': issue.ruleId, 'data-severity': issue.severity },
    h(
      'div',
      { class: 'issue-heading' },
      h('span', { class: 'severity-badge' }, issue.severity),
      h('strong', { class: 'issue-title' }, issue.title),
    ),
    h('p', { class: 'issue-message' }, issue.message),
    issue.original.length > 0
      ? h('p', { class: 'issue-original' }, `\u201c${issue.original}\u201d`)
      : null,
    h(
      'div',
      { class: 'issue-actions' },
      ...fixButtons,
      h(
        'button',
        { key: 'ignore', type: 'button', class: 'ignore-button', onClick: () => onIgnore(issue) },
        'Ignore',
      ),
      ...addToDictionaryButton,
    ),
  );
}

/** Render the readability section, or a placeholder when no data was supplied. */
function ReadabilitySection({ readability }: { readability?: ReadabilitySummary | null }) {
  const ease = readability?.fleschReadingEase;
  const grade = readability?.fleschKincaidGrade;
  const hasNumbers = typeof ease === 'number' || typeof grade === 'number';

  const stats = hasNumbers
    ? h(
        'dl',
        { class: 'readability-stats' },
        typeof ease === 'number'
          ? h(
              'div',
              { class: 'stat' },
              h('dt', null, 'Flesch Reading Ease'),
              h('dd', null, ease.toFixed(1)),
            )
          : null,
        typeof grade === 'number'
          ? h(
              'div',
              { class: 'stat' },
              h('dt', null, 'Flesch-Kincaid Grade'),
              h('dd', null, grade.toFixed(1)),
            )
          : null,
        readability?.label ? h('div', { class: 'stat-label' }, readability.label) : null,
      )
    : h('p', { class: 'readability-empty' }, 'Not enough text to score');

  return h(
    'section',
    { class: 'readability', 'aria-label': 'Readability' },
    h('h2', { class: 'section-title' }, 'Readability'),
    stats,
  );
}

/**
 * Render all found issues grouped by category, the readability summary and the
 * AI-not-connected slot. When there are no issues an explicit empty state is
 * shown in place of the groups.
 */
export function ResultsPanel({
  issues,
  readability,
  hasText = true,
  onApply,
  onIgnore,
  onAddToDictionary,
}: ResultsPanelProps) {
  const groups = groupIssuesByCategory(issues);

  const issueContent =
    groups.length === 0
      ? h(
          'p',
          { class: 'empty-state', role: 'status' },
          hasText
            ? 'No issues found. Your writing looks good!'
            : 'No issues found yet. Type above, or select text in any app and press Cmd+Shift+.',
        )
      : h(
          'div',
          { class: 'issue-groups' },
          ...groups.map((group) =>
            h(
              'section',
              { key: group.category, class: 'issue-group', 'data-category': group.category },
              h(
                'h2',
                { class: 'category-title' },
                group.label,
                ' ',
                h('span', { class: 'category-count' }, `(${group.issues.length})`),
              ),
              h(
                'ul',
                { class: 'issue-list' },
                ...group.issues.map((issue) =>
                  h(IssueRow, {
                    key: `${group.category}:${issue.ruleId}:${issue.start}`,
                    issue,
                    onApply,
                    onIgnore,
                    onAddToDictionary,
                  }),
                ),
              ),
            ),
          ),
        );

  return h(
    'div',
    { class: 'quill-results-panel' },
    h(
      'header',
      { class: 'panel-header' },
      h('h1', { class: 'panel-title' }, 'Quill'),
      h(
        'span',
        { class: 'issue-count' },
        `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`,
      ),
    ),
    h(ReadabilitySection, { readability }),
    h('section', { class: 'issues', 'aria-label': 'Issues' }, issueContent),
    h(
      'section',
      { class: 'ai-slot', 'aria-label': 'AI features' },
      h('h2', { class: 'section-title' }, 'AI rewrite'),
      h('p', { class: 'ai-status' }, AI_NOT_CONNECTED),
    ),
  );
}
