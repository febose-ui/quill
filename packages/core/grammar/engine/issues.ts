/**
 * Pure helpers for ordering and reconciling `Issue` values.
 *
 * Every function in this module is deterministic and returns a new array; none
 * of them mutate the arrays or the issue objects passed in.
 */
import type { Issue, Severity } from '@quill/core';

/** Higher number means the issue should win an overlap (error wins over info). */
const SEVERITY_PRIORITY: Record<Severity, number> = {
  error: 4,
  warning: 3,
  suggestion: 2,
  info: 1,
};

function priority(severity: Severity): number {
  return SEVERITY_PRIORITY[severity] ?? 0;
}

/**
 * A stable identity for an issue. Control characters are used as separators so
 * the key cannot be forged by ordinary prose in the issue's text fields.
 */
function identityKey(issue: Issue): string {
  const replacements = issue.replacements
    .map((replacement) => `${replacement.value}\u0001${replacement.label ?? ''}`)
    .join('\u0002');
  return [
    issue.ruleId,
    issue.category,
    issue.severity,
    String(issue.start),
    String(issue.end),
    issue.original,
    issue.title,
    issue.message,
    replacements,
  ].join('\u0000');
}

/**
 * Compare two issues by "quality": the one that should be kept when they
 * conflict comes first. Severity decides, then the longer match, then stable
 * identity so the result never depends on input order.
 */
function compareBest(a: Issue, b: Issue): number {
  const priorityDelta = priority(b.severity) - priority(a.severity);
  if (priorityDelta !== 0) return priorityDelta;

  const lengthDelta = b.end - b.start - (a.end - a.start);
  if (lengthDelta !== 0) return lengthDelta;

  if (a.start !== b.start) return a.start - b.start;

  const keyA = identityKey(a);
  const keyB = identityKey(b);
  return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
}

/** Half-open ranges [start, end) overlap only when they share a real character. */
function overlaps(a: Issue, b: Issue): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Sort issues by start (ascending), with deterministic tie-breaks. */
export function sortIssues(issues: Issue[]): Issue[] {
  return [...issues].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.end !== b.end) return a.end - b.end;
    return compareBest(a, b);
  });
}

/** Remove exact duplicate issues, keeping the first occurrence. */
export function dedupeIssues(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  const result: Issue[] = [];
  for (const issue of issues) {
    const key = identityKey(issue);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(issue);
  }
  return result;
}

/**
 * Resolve overlapping issues deterministically: in every conflicting region
 * keep the highest-priority issue (severity first, then the longer match) and
 * drop the ones it covers. Touching ranges that merely share a boundary are
 * not considered a conflict.
 */
export function resolveOverlaps(issues: Issue[]): Issue[] {
  const candidates = [...issues].sort(compareBest);
  const chosen: Issue[] = [];
  for (const issue of candidates) {
    if (chosen.some((kept) => overlaps(kept, issue))) continue;
    chosen.push(issue);
  }
  return chosen;
}
