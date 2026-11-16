/**
 * Pure planning helpers for Google Docs mode. No DOM, no messaging, no network:
 * given text and issues, decide what a side panel shows and how a fix would be
 * applied through Docs' own Find and input frame.
 */
import type { Category, Issue, Severity } from '@quill/core';
import { DOCS_LIMITS } from './selectors';

/** Start offsets of `needle` in `text`, case-insensitive and non-overlapping. */
export function findAllCI(text: string, needle: string): number[] {
  if (!needle) return [];
  const out: number[] = [];
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  if (lowerText.length === text.length && lowerNeedle.length === needle.length) {
    let at = lowerText.indexOf(lowerNeedle);
    while (at !== -1) {
      out.push(at);
      at = lowerText.indexOf(lowerNeedle, at + needle.length);
    }
    return out;
  }
  // Lower-casing changed a length (e.g. "İ"): compare slices so offsets stay in `text`.
  for (let at = 0; at + needle.length <= text.length;) {
    if (text.slice(at, at + needle.length).toLowerCase() === lowerNeedle) {
      out.push(at);
      at += needle.length;
    } else {
      at += 1;
    }
  }
  return out;
}

export interface QueryWindow {
  query: string;
  qs: number;
  qe: number;
}

/**
 * Successive search windows around [start, end): the range itself, then grown
 * one word at a time, never across a line break. These are candidate strings
 * for Docs' Find box when the bare original is not unique.
 */
export function queryWindows(
  text: string,
  start: number,
  end: number,
  maxLen: number = DOCS_LIMITS.maxQueryChars,
): QueryWindow[] {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  const lastBreak = text.lastIndexOf('\n', from - 1) + 1;
  const nextBreak = text.indexOf('\n', to);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  let qs = from;
  let qe = to;

  const isSpace = (character: string | undefined): boolean =>
    character !== undefined && /\s/.test(character);
  const growLeft = (): void => {
    while (qs > lastBreak && isSpace(text[qs - 1])) qs -= 1;
    while (qs > lastBreak && !isSpace(text[qs - 1])) qs -= 1;
  };
  const growRight = (): void => {
    while (qe < lineEnd && isSpace(text[qe])) qe += 1;
    while (qe < lineEnd && !isSpace(text[qe])) qe += 1;
  };
  if (!text.slice(qs, qe).trim()) {
    growLeft();
    growRight();
  }

  const windows: QueryWindow[] = [];
  let growRightNext = true;
  for (;;) {
    const query = text.slice(qs, qe);
    if (query.length > maxLen) return windows;
    if (query.trim()) windows.push({ query, qs, qe });
    const canGrowLeft = qs > lastBreak;
    const canGrowRight = qe < lineEnd;
    if (!canGrowLeft && !canGrowRight) return windows;
    if ((growRightNext && canGrowRight) || !canGrowLeft) growRight();
    else growLeft();
    growRightNext = !growRightNext;
  }
}

export interface SelectionPlan {
  /** Search the original and step "next" to the right occurrence of `total`. */
  occurrence: { query: string; index: number; total: number } | null;
  /** Unique windows around the issue, smallest first; the fix replaces the whole window. */
  contexts: QueryWindow[];
}

/** How to make Docs' Find select [start, end) of `text`. */
export function planSelection(
  text: string,
  start: number,
  end: number,
  maxContexts: number = DOCS_LIMITS.maxContexts,
): SelectionPlan {
  const original = text.slice(start, end);
  let occurrence: SelectionPlan['occurrence'] = null;
  if (original.trim() && !original.includes('\n')) {
    const all = findAllCI(text, original);
    const index = all.indexOf(start);
    if (index >= 0) occurrence = { query: original, index, total: all.length };
  }
  const windows = queryWindows(text, start, end);
  const firstUnique = windows.findIndex((window) => findAllCI(text, window.query).length === 1);
  return {
    occurrence,
    contexts: firstUnique < 0 ? [] : windows.slice(firstUnique, firstUnique + maxContexts),
  };
}

/** Parse Docs' match counter ("2 of 5", "2/5", localised "2 de 5"). */
export function parseFindCount(
  label: string | null | undefined,
): { current: number; total: number } | null {
  if (!label) return null;
  const match = /(\d+)\D+?(\d+)/.exec(label.trim());
  if (!match) return null;
  return { current: Number(match[1]), total: Number(match[2]) };
}

export interface LocatedText {
  start: number;
  end: number;
  original: string;
}

/**
 * Re-anchor a suggestion against newer text. Offsets cannot be trusted after
 * edits, so score every occurrence of the original by surviving context and
 * distance from the expected position.
 */
export function relocate(
  oldText: string,
  newText: string,
  span: LocatedText,
  width = 24,
): { start: number; end: number } | null {
  if (oldText === newText) {
    return newText.slice(span.start, span.end) === span.original
      ? { start: span.start, end: span.end }
      : null;
  }
  if (!span.original) {
    let prefix = 0;
    while (
      prefix < oldText.length &&
      prefix < newText.length &&
      oldText[prefix] === newText[prefix]
    )
      prefix += 1;
    if (span.start <= prefix) return { start: span.start, end: span.start };
    let suffix = 0;
    while (
      suffix < oldText.length &&
      suffix < newText.length &&
      oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
    ) {
      suffix += 1;
    }
    if (span.start >= oldText.length - suffix) {
      const position = span.start + (newText.length - oldText.length);
      return { start: position, end: position };
    }
    return null;
  }

  const left = oldText.slice(Math.max(0, span.start - width), span.start);
  const right = oldText.slice(span.end, span.end + width);
  let prefix = 0;
  while (prefix < oldText.length && prefix < newText.length && oldText[prefix] === newText[prefix])
    prefix += 1;
  const expected =
    span.start < prefix ? span.start : span.start + (newText.length - oldText.length);

  let best: { start: number; score: number; distance: number } | null = null;
  for (
    let at = newText.indexOf(span.original);
    at !== -1;
    at = newText.indexOf(span.original, at + 1)
  ) {
    const leftScore = suffixMatch(left, newText.slice(Math.max(0, at - width), at));
    const rightScore = prefixMatch(
      right,
      newText.slice(at + span.original.length, at + span.original.length + width),
    );
    const score = leftScore + rightScore;
    const distance = Math.abs(at - expected);
    if (!best || score > best.score || (score === best.score && distance < best.distance)) {
      best = { start: at, score, distance };
    }
  }
  if (!best) return null;
  if (best.score === 0 && newText.indexOf(span.original) !== newText.lastIndexOf(span.original))
    return null;
  return { start: best.start, end: best.start + span.original.length };
}

function suffixMatch(a: string, b: string): number {
  let count = 0;
  while (
    count < a.length &&
    count < b.length &&
    a[a.length - 1 - count] === b[b.length - 1 - count]
  )
    count += 1;
  return count;
}

function prefixMatch(a: string, b: string): number {
  let count = 0;
  while (count < a.length && count < b.length && a[count] === b[count]) count += 1;
  return count;
}

/** Cut very long documents at a word boundary before `max` characters. */
export function truncateForCheck(
  text: string,
  max: number = DOCS_LIMITS.maxCheckChars,
): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const space = text.lastIndexOf(' ', max);
  const newline = text.lastIndexOf('\n', max);
  const cut = Math.max(space, newline);
  return { text: text.slice(0, cut > max * 0.8 ? cut : max), truncated: true };
}

/** One issue as the side panel renders it: a context snippet, never a canvas squiggle. */
export interface GdocsIssueView {
  key: string;
  ruleId: string;
  category: Category;
  severity: Severity;
  title: string;
  message: string;
  start: number;
  end: number;
  original: string;
  before: string;
  after: string;
  replacement: string | null;
}

/**
 * Map checker issues to panel rows. Issues with invalid offsets or a mismatched
 * `original` are dropped: the contract says `original === text.slice(start, end)`.
 */
export function buildIssueViews(text: string, issues: readonly Issue[]): GdocsIssueView[] {
  const rows: GdocsIssueView[] = [];
  for (const issue of issues) {
    if (issue.start < 0 || issue.end < issue.start || issue.end > text.length) continue;
    if (text.slice(issue.start, issue.end) !== issue.original) continue;
    const beforeStart = Math.max(0, issue.start - DOCS_LIMITS.maxContextChars);
    const afterEnd = Math.min(text.length, issue.end + DOCS_LIMITS.maxContextChars);
    rows.push({
      key: `${issue.ruleId}:${issue.start}:${issue.end}:${issue.original}`,
      ruleId: issue.ruleId,
      category: issue.category,
      severity: issue.severity,
      title: issue.title,
      message: issue.message,
      start: issue.start,
      end: issue.end,
      original: issue.original,
      before: text.slice(beforeStart, issue.start),
      after: text.slice(issue.end, afterEnd),
      replacement: issue.replacements[0]?.value ?? null,
    });
  }
  return rows;
}

/** Everything needed to apply one fix through Docs' Find + own input handling. */
export interface FixPlan {
  /** String to put in Docs' Find box. */
  query: string;
  queryStart: number;
  queryEnd: number;
  /** When the bare original was ambiguous: step to this "n of N" match. */
  occurrence: { index: number; total: number } | null;
  /** Full text to paste over the selected query, preserving its surroundings. */
  replacementText: string;
  /** True when the query is unique in the checked text and no stepping is needed. */
  unique: boolean;
}

/**
 * Plan a fix. Prefer a unique window around the issue (safe even if the word
 * occurs many times); fall back to occurrence stepping only when no unique
 * window exists. Nothing is applied here - the lead wires the key/paste steps.
 */
export function buildFixPlan(
  text: string,
  start: number,
  end: number,
  replacement: string,
): FixPlan | null {
  const windows = queryWindows(text, start, end);
  const unique = windows.find((window) => findAllCI(text, window.query).length === 1);
  if (unique) {
    return {
      query: unique.query,
      queryStart: unique.qs,
      queryEnd: unique.qe,
      occurrence: null,
      replacementText: text.slice(unique.qs, start) + replacement + text.slice(end, unique.qe),
      unique: true,
    };
  }
  const original = text.slice(start, end);
  if (!original.trim() || original.includes('\n')) return null;
  const all = findAllCI(text, original);
  const index = all.indexOf(start);
  if (index < 0) return null;
  return {
    query: original,
    queryStart: start,
    queryEnd: end,
    occurrence: { index, total: all.length },
    replacementText: replacement,
    unique: false,
  };
}
