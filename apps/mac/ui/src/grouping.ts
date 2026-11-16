/**
 * Pure helpers for turning a flat list of issues into ordered, labelled groups.
 * Kept separate from the component so it can be unit tested without a DOM.
 */
import type { Category, Issue } from '@quill/core';
import type { IssueGroup } from './types';

/** Stable display order for the six issue categories in the contract. */
export const CATEGORY_ORDER: readonly Category[] = [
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

/** Return the display label for a category. */
export function categoryLabel(category: Category): string {
  return CATEGORY_LABELS[category];
}

/**
 * Group issues by category, preserving the input order within each group and
 * emitting groups in {@link CATEGORY_ORDER}. Unknown categories are ignored so
 * the panel never throws on data from a newer engine.
 */
export function groupIssuesByCategory(issues: readonly Issue[]): IssueGroup[] {
  const groups: IssueGroup[] = [];

  for (const category of CATEGORY_ORDER) {
    const matching = issues.filter((issue) => issue.category === category);
    if (matching.length > 0) {
      groups.push({ category, label: CATEGORY_LABELS[category], issues: matching });
    }
  }

  return groups;
}
