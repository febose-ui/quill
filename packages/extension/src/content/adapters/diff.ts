import type { Suggestion } from "../../shared/contract";

export type TextDiff = { start: number; oldEnd: number; newEnd: number };

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/** Smallest single edit (common prefix/suffix) that turns `a` into `b`; null if equal. */
export function diffText(a: string, b: string): TextDiff | null {
  if (a === b) return null;
  let start = 0;
  const min = Math.min(a.length, b.length);
  while (start < min && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  // Never start inside a surrogate pair (emoji sharing a high surrogate, e.g. 😁 vs 😂).
  if (start > 0 && isHigh(a.charCodeAt(start - 1)) && (isLow(a.charCodeAt(start)) || isLow(b.charCodeAt(start)))) start--;
  let ea = a.length, eb = b.length;
  while (ea > start && eb > start && a.charCodeAt(ea - 1) === b.charCodeAt(eb - 1)) { ea--; eb--; }
  // ...nor end inside one.
  if (ea < a.length && isLow(a.charCodeAt(ea)) && (isHigh(a.charCodeAt(ea - 1)) || isHigh(b.charCodeAt(eb - 1)))) { ea++; eb++; }
  return { start, oldEnd: ea, newEnd: eb };
}

/**
 * Move suggestions so they keep pointing at the same words after an edit.
 * Suggestions that touch the edited span are dropped (they are stale); the next
 * check brings fresh ones.
 */
export function shiftSuggestions<T extends Pick<Suggestion, "start" | "end" | "original">>(
  list: T[], d: TextDiff, newText: string,
): T[] {
  const delta = d.newEnd - d.oldEnd;
  const out: T[] = [];
  for (const s of list) {
    if (s.end <= d.start) {
      // Entirely before the edit. Typing directly after a word changes it, so an
      // edit that starts exactly at s.end with a word character invalidates it.
      if (s.end === d.start && /\w/.test(newText.charAt(d.start)) && d.newEnd > d.start) continue;
      out.push(s);
    } else if (s.start >= d.oldEnd) {
      if (s.start === d.oldEnd && d.newEnd > d.start && /\w/.test(newText.charAt(d.newEnd - 1))) continue;
      out.push({ ...s, start: s.start + delta, end: s.end + delta });
    }
  }
  // Defensive: keep only those whose text still matches.
  return out.filter((s) => newText.slice(s.start, s.end) === s.original);
}

/** Keep suggestions whose `original` still matches the current text. */
export function validSuggestions<T extends Pick<Suggestion, "start" | "end" | "original">>(list: T[], text: string): T[] {
  return list.filter((s) => s.start >= 0 && s.end <= text.length && s.start <= s.end && text.slice(s.start, s.end) === s.original);
}
