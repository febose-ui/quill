/**
 * Pure helpers for merging issues from several injected checkers into one list.
 * These functions never mutate their inputs or the {@link Issue} objects.
 */
import type { Issue, Severity } from '@quill/core';

/** More severe issues sort first when two issues share a start offset. */
const SEVERITY_RANK: Record<Severity, number> = {
  error: 0,
  warning: 1,
  suggestion: 2,
  info: 3,
};

/**
 * Stable identity of an issue for deduplication: ruleId + start + end + original.
 * A NUL separator avoids collisions between concatenated field values.
 */
export function issueIdentity(issue: Issue): string {
  return `${issue.ruleId}\u0000${issue.start}\u0000${issue.end}\u0000${issue.original}`;
}

/**
 * Merge issue lists from any number of sources.
 *
 * - Duplicates (same ruleId, start, end and original) are removed; the first
 *   occurrence wins.
 * - Results are sorted by `start` ascending, then by severity
 *   (`error` > `warning` > `suggestion` > `info`). Ties keep insertion order.
 * - Neither the source arrays nor the issues themselves are modified.
 */
export function combineIssues(...sources: ReadonlyArray<ReadonlyArray<Issue>>): Issue[] {
  const seen = new Set<string>();
  const combined: Issue[] = [];

  for (const issues of sources) {
    for (const issue of issues) {
      const key = issueIdentity(issue);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      combined.push(issue);
    }
  }

  return combined.sort((a, b) => {
    if (a.start !== b.start) {
      return a.start - b.start;
    }
    return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  });
}
