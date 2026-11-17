/**
 * Pure helpers for turning checker issues into decoration ranges.
 *
 * This module is deliberately free of DOM access and of any engine / model
 * imports so it can be unit tested in isolation and reused by the overlay.
 */
import type { Issue } from '@quill/core';

/** An absolute, 0-based, inclusive-start / exclusive-end character range. */
export interface DecorationRange {
  start: number;
  end: number;
}

/** One underline candidate: the source issue and its clamped character range. */
export interface Decoration {
  issue: Issue;
  range: DecorationRange;
}

/** The complete, deterministic plan for one piece of text. */
export interface DecorationPlan {
  text: string;
  decorations: Decoration[];
}

/**
 * Convert an Issue's absolute offsets into a normalised {@link DecorationRange}.
 * Offsets are floored, negative starts are clamped to zero, and the end is
 * never allowed to fall before the start. No text or DOM is consulted.
 */
export function issueToRange(issue: Issue): DecorationRange {
  const rawStart = Number.isFinite(issue.start) ? Math.floor(issue.start) : 0;
  const rawEnd = Number.isFinite(issue.end) ? Math.floor(issue.end) : rawStart;
  const start = Math.max(0, rawStart);
  const end = Math.max(start, rawEnd);
  return { start, end };
}

/**
 * Build a decoration plan for `text` from `issues`.
 * Ranges are clamped to the text length, zero-length ranges are dropped, and
 * duplicates (same range + rule id) are removed. The result is sorted by
 * start, then end, so overlays are drawn in a stable order.
 */
export function buildDecorationPlan(text: string, issues: readonly Issue[]): DecorationPlan {
  const length = text.length;
  const seen = new Set<string>();
  const decorations: Decoration[] = [];

  for (const issue of issues) {
    const { start: rawStart, end: rawEnd } = issueToRange(issue);
    const start = Math.min(length, rawStart);
    const end = Math.min(length, Math.max(start, rawEnd));
    if (end <= start) continue;

    const key = `${start}:${end}:${issue.ruleId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    decorations.push({ issue, range: { start, end } });
  }

  decorations.sort((a, b) => a.range.start - b.range.start || a.range.end - b.range.end);
  return { text, decorations };
}
