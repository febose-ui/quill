// Pure text helpers for Google Docs mode: normalising text read from Docs,
// counting occurrences the way Docs' Find counts them, building Find queries
// that pin down one occurrence, and re-locating suggestions after edits.
// No DOM access here (unit-tested in test/unit/gdocs-text.test.ts).

// Character classes built from code points (keeps invisible characters out of the source).
const cls = (...codes: number[]) => new RegExp("[" + String.fromCharCode(...codes) + "]", "g");
const LINE_BREAKS = cls(0x0b, 0x2028, 0x2029);
const NBSP = cls(0xa0, 0x202f);
const ZERO_WIDTH = cls(0x200b, 0x200c, 0x200d, 0x2060, 0xfeff);

/**
 * Normalise text from any Docs source into the form sent to the engine:
 * no BOM, "\n" line endings (export uses CRLF; Docs' soft line break is
 * U+000B), non-breaking spaces as spaces (the HTML renderer uses them for
 * every space), zero-width characters removed (Docs pads runs with U+200C),
 * no trailing whitespace.
 */
export function normalizeDocText(raw: string): string {
  return raw
    .replace(LINE_BREAKS, "\n")
    .replace(/\r\n?/g, "\n")
    .replace(NBSP, " ")
    .replace(ZERO_WIDTH, "")
    .replace(/\s+$/, "");
}

/**
 * Start offsets of `needle` in `text`, case-insensitive and non-overlapping,
 * scanning left to right (how a document Find counts matches).
 */
export function findAllCI(text: string, needle: string): number[] {
  if (!needle) return [];
  const out: number[] = [];
  const lt = text.toLowerCase();
  const ln = needle.toLowerCase();
  if (lt.length === text.length && ln.length === needle.length) {
    let i = lt.indexOf(ln);
    while (i !== -1) { out.push(i); i = lt.indexOf(ln, i + needle.length); }
    return out;
  }
  // Lower-casing changed lengths (e.g. "İ"): compare slice by slice so offsets stay in `text`.
  for (let i = 0; i + needle.length <= text.length;) {
    if (text.slice(i, i + needle.length).toLowerCase() === ln) { out.push(i); i += needle.length; } else i++;
  }
  return out;
}

/** Index (0-based) of the match starting at `pos` among findAllCI(text, needle), or -1. */
export function occurrenceIndex(text: string, needle: string, pos: number): number {
  return findAllCI(text, needle).indexOf(pos);
}

const isSpace = (c: string) => /\s/.test(c);

function lineBounds(text: string, start: number, end: number): [number, number] {
  const ls = text.lastIndexOf("\n", start - 1) + 1;
  const nl = text.indexOf("\n", end);
  return [ls, nl === -1 ? text.length : nl];
}

type Window = { query: string; qs: number; qe: number };

/**
 * Successive search windows around [start, end): the range itself (or, when it
 * is empty / whitespace-only, the words on either side), then grown one word at
 * a time alternating right and left, never across a line break, up to `maxLen`.
 */
export function queryWindows(text: string, start: number, end: number, maxLen = 90): Window[] {
  const [ls, le] = lineBounds(text, start, end);
  let qs = start, qe = end;
  const growL = () => { while (qs > ls && isSpace(text[qs - 1]!)) qs--; while (qs > ls && !isSpace(text[qs - 1]!)) qs--; };
  const growR = () => { while (qe < le && isSpace(text[qe]!)) qe++; while (qe < le && !isSpace(text[qe]!)) qe++; };
  if (!text.slice(qs, qe).trim()) { growL(); growR(); }
  const out: Window[] = [];
  let right = true;
  for (;;) {
    const q = text.slice(qs, qe);
    if (q.length > maxLen) return out;
    if (q.trim()) out.push({ query: q, qs, qe });
    const canL = qs > ls, canR = qe < le;
    if (!canL && !canR) return out;
    if ((right && canR) || !canL) growR(); else growL();
    right = !right;
  }
}

/**
 * Smallest window around [start, end) whose text occurs exactly once in
 * `text` (case-insensitive). null when none up to `maxLen` exists.
 */
export function uniqueQuery(text: string, start: number, end: number, maxLen = 90): Window | null {
  return queryWindows(text, start, end, maxLen).find((w) => findAllCI(text, w.query).length === 1) ?? null;
}

export type SelectionPlan = {
  /** Search the original itself, then step "next" to match `index` of `total`. */
  occurrence: { query: string; index: number; total: number } | null;
  /**
   * Windows unique in `text`, smallest first; the fix replaces the whole window.
   * Later (wider) ones are for when `text` is only part of the document and
   * Docs still finds more than one match.
   */
  contexts: Window[];
};

/** How to make Docs' Find select [start, end) of `text`. */
export function planSelection(text: string, start: number, end: number, maxContexts = 6): SelectionPlan {
  const original = text.slice(start, end);
  let occurrence: SelectionPlan["occurrence"] = null;
  if (original.trim() && !original.includes("\n")) {
    const all = findAllCI(text, original);
    const index = all.indexOf(start);
    if (index >= 0) occurrence = { query: original, index, total: all.length };
  }
  const windows = queryWindows(text, start, end);
  const first = windows.findIndex((w) => findAllCI(text, w.query).length === 1);
  return { occurrence, contexts: first < 0 ? [] : windows.slice(first, first + maxContexts) };
}

/** Parse Docs' match counter ("2 of 5", "2/5", "0 of 0", localised "2 de 5"). */
export function parseFindCount(label: string | null | undefined): { current: number; total: number } | null {
  if (!label) return null;
  const m = /(\d+)\D+?(\d+)/.exec(label.trim());
  if (!m) return null;
  return { current: Number(m[1]), total: Number(m[2]) };
}

/** Stable key for "the user dismissed this suggestion here" that survives edits elsewhere. */
export function contextKey(text: string, start: number, end: number, width = 12): string {
  return `${text.slice(start, end)}\u0000${text.slice(Math.max(0, start - width), start)}\u0000${text.slice(end, end + width)}`;
}

function commonSuffixLen(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}
function commonPrefixLen(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/**
 * Find where a suggestion made against `oldText` now lives in `newText`.
 * Offsets can't be trusted across reads (the user typed, export lags, a
 * different strategy produced slightly different text), so it is re-located by
 * its own text: every exact occurrence of `original` in `newText` is scored by
 * how much surrounding context still matches, ties broken by distance from the
 * expected position. null when the original text is gone.
 */
export function relocate(oldText: string, newText: string, s: { start: number; end: number; original: string }, width = 24): { start: number; end: number } | null {
  if (oldText === newText) return newText.slice(s.start, s.end) === s.original ? { start: s.start, end: s.end } : null;
  if (!s.original) {
    // Zero-length suggestion: map the position through the edit.
    const pre = commonPrefixLen(oldText, newText);
    if (s.start <= pre) return { start: s.start, end: s.start };
    const suf = commonSuffixLen(oldText, newText);
    if (s.start >= oldText.length - suf) { const p = s.start + newText.length - oldText.length; return { start: p, end: p }; }
    return null;
  }
  const left = oldText.slice(Math.max(0, s.start - width), s.start);
  const right = oldText.slice(s.end, s.end + width);
  // Expected position: shift by the length change if the edit happened before it.
  const pre = commonPrefixLen(oldText, newText);
  const expected = s.start < pre ? s.start : s.start + (newText.length - oldText.length);
  let best: { start: number; score: number; dist: number } | null = null;
  for (let i = newText.indexOf(s.original); i !== -1; i = newText.indexOf(s.original, i + 1)) {
    const l = commonSuffixLen(left, newText.slice(Math.max(0, i - width), i));
    const r = commonPrefixLen(right, newText.slice(i + s.original.length, i + s.original.length + width));
    const score = l + r;
    const dist = Math.abs(i - expected);
    if (!best || score > best.score || (score === best.score && dist < best.dist)) best = { start: i, score, dist };
  }
  if (!best) return null;
  // With no surviving context at all, only accept an unambiguous match.
  if (best.score === 0 && newText.indexOf(s.original) !== newText.lastIndexOf(s.original)) return null;
  return { start: best.start, end: best.start + s.original.length };
}

/**
 * Did replacing [qs, qe) of `before` with `insertion` happen in `after`?
 * Exact when nothing else changed; otherwise requires the insertion to appear
 * between the untouched neighbouring text.
 */
export function verifyReplacement(before: string, after: string, qs: number, qe: number, insertion: string, width = 20): boolean {
  if (after === before.slice(0, qs) + insertion + before.slice(qe)) return true;
  if (after === before && before.slice(qs, qe) !== insertion) return false;
  const left = before.slice(Math.max(0, qs - width), qs);
  const right = before.slice(qe, qe + width);
  const needle = left + insertion + right;
  const old = left + before.slice(qs, qe) + right;
  const count = (hay: string, n: string) => (n ? hay.split(n).length - 1 : 0);
  return count(after, needle) > count(before, needle) && count(after, old) < count(before, old);
}

/** Cut very long documents at a word boundary before `max` characters. */
export function truncateForCheck(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const cut = text.lastIndexOf(" ", max);
  const nl = text.lastIndexOf("\n", max);
  const at = Math.max(cut, nl);
  return { text: text.slice(0, at > max * 0.8 ? at : max), truncated: true };
}

/** Document id and path prefix from a Docs URL path (handles /u/<n>/ multi-account paths). */
export function docIdFromPath(pathname: string): { id: string; prefix: string } | null {
  const m = /^(\/document(?:\/u\/\d+)?)\/d\/([A-Za-z0-9_-]+)/.exec(pathname);
  return m ? { prefix: m[1]!, id: m[2]! } : null;
}

/** "My doc - Google Docs" -> "My doc". */
export function docTitle(title: string): string {
  return title.replace(/\s+[-–—]\s+Google (Docs|Dokumente|Documentos|Documents)\s*$/i, "").trim() || "Untitled document";
}
