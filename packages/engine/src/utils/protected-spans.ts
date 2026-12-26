/**
 * Protected spans: text regions Quill must never "correct".
 *
 * Students quote sources, cite references and mention words as words; fixing
 * material inside those regions silently corrupts cited text. This module
 * computes the UTF-16 spans to leave alone:
 *
 *  - paired double quotations, straight ("…") and curly (“…”);
 *  - paired single quotations with boundary quotes ('…' and ‘…’), so
 *    apostrophes inside words (don't, won't) never open a span;
 *  - reference-list sections (References / Works Cited / Bibliography /
 *    Citations / Sources heading followed by contiguous entry lines);
 *  - lines written in another language.
 *
 * Pairing is per-line for straight quotes (a stray quote never disables
 * checking for the rest of the document). Curly quotes may span lines.
 * A reference section ends at the first empty line.
 */

import { isForeignLine } from "./foreign-text.js";

export interface ProtectedSpan {
  start: number;
  end: number;
  reason: "quotation" | "reference" | "foreign";
}

const QUOTE_PATTERNS: RegExp[] = [
  // Straight double quotes on one line.
  /"[^"\n]{2,}"/g,
  // Curly double quotes (block quotes may span lines).
  /“[^”]{2,}”/g,
  // Straight single quotes, opened and closed at a boundary so word-internal
  // apostrophes can never pair.
  /(?:^|[\s([{"—–\-])'([^'\n]{2,})'(?=$|[\s,.;:!?)\]}"’”])/g,
  // Curly single quotes.
  /‘[^’]{2,}’/g,
];

const REFERENCE_HEADING =
  /^[ \t]*(references|works cited|work cited|bibliography|citations|sources)[ \t]*:?[ \t]*$/i;

/**
 * Collect all protected spans. Overlaps are fine for callers that test
 * containment; spans are returned sorted by start.
 */
export function findProtectedSpans(text: string): readonly ProtectedSpan[] {
  // LanguageTool results ask once per match, always about the same paragraph.
  if (lastResult?.text !== text) lastResult = { text, spans: computeSpans(text) };
  return lastResult.spans;
}

let lastResult: { text: string; spans: ProtectedSpan[] } | undefined;

function computeSpans(text: string): ProtectedSpan[] {
  const spans: ProtectedSpan[] = [];

  for (const re of QUOTE_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      spans.push({ start: m.index, end: m.index + m[0].length, reason: "quotation" });
    }
  }

  // Reference-list sections: heading line, then every contiguous non-empty
  // line after it (entries and their wrapped continuations).
  const lines = text.split(/(?<=\n)/);
  let offset = 0;
  let inRefs = false;
  for (const line of lines) {
    const lineEnd = offset + line.length;
    const body = line.replace(/\r?\n$/, "");
    if (inRefs) {
      if (body.trim().length === 0) {
        inRefs = false;
      } else {
        spans.push({ start: offset, end: lineEnd, reason: "reference" });
      }
    } else if (REFERENCE_HEADING.test(body)) {
      inRefs = true;
      spans.push({ start: offset, end: lineEnd, reason: "reference" });
    } else if (isForeignLine(body)) {
      spans.push({ start: offset, end: lineEnd, reason: "foreign" });
    }
    offset = lineEnd;
  }

  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  return spans;
}

/** True when [start, end) overlaps any protected span. */
export function intersectsProtected(
  start: number,
  end: number,
  spans: readonly ProtectedSpan[],
): boolean {
  for (const s of spans) {
    if (start < s.end && s.start < end) return true;
  }
  return false;
}

/**
 * Filter a suggestion list down to the ones Quill is allowed to raise.
 * Accepts anything with numeric integer `start`/`end` (the engine's
 * Suggestion shape); other objects pass through untouched so the helper
 * stays reusable for LT matches and AI output alike.
 */
export function dropProtected<T extends { start?: unknown; end?: unknown }>(
  items: readonly T[],
  spans: readonly ProtectedSpan[],
): T[] {
  return items.filter((item) => {
    const start = item.start;
    const end = item.end;
    if (typeof start !== "number" || typeof end !== "number") return true;
    if (!Number.isInteger(start) || !Number.isInteger(end)) return true;
    return !intersectsProtected(start, end, spans);
  });
}
