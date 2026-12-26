import type { CheckStats } from "../types.js";

export type TextParagraph = {
  index: number;
  text: string;
  start: number;
  end: number;
};

/**
 * Splits text into non-empty paragraphs while preserving exact UTF-16 code-unit
 * start and end offsets in the original text.
 */
export function splitParagraphs(text: string): TextParagraph[] {
  const paragraphs: TextParagraph[] = [];
  const re = /[^\r\n]+(?:\r?\n[^\r\n]+)*/g;
  // Split on blank lines (\n\s*\n) or single newlines? Single-newline blocks are
  // safer for chat/email/code and make incremental editing faster.
  const lineBlockRe = /[^\r\n]+/g;
  void re;

  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = lineBlockRe.exec(text)) !== null) {
    const chunk = match[0];
    if (chunk.trim().length === 0) {
      continue;
    }
    paragraphs.push({
      index,
      text: chunk,
      start: match.index,
      end: match.index + chunk.length,
    });
    index++;
  }
  return paragraphs;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const matches = trimmed.match(/[\p{L}\p{N}]+(?:['’'-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

export function countSentences(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const parts = trimmed
    .split(/[.!?]+(?:\s|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && /[\p{L}\p{N}]/u.test(s));
  return Math.max(1, parts.length);
}

export function countSyllablesInWord(rawWord: string): number {
  const word = rawWord.toLowerCase().replace(/[^a-z]/g, "");
  if (!word) return 0;
  if (word.length <= 3) return 1;

  let cleaned = word
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "");
  if (!cleaned) cleaned = word;

  const groups = cleaned.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function computeStats(text: string): CheckStats {
  const words = countWords(text);
  if (words === 0) {
    return { words: 0, readingTimeSec: 0, readability: 100 };
  }

  const readingTimeSec = Math.max(1, Math.ceil((words / 225) * 60));
  const sentences = countSentences(text);

  const wordTokens =
    text.match(/[\p{L}\p{N}]+(?:['’'-][\p{L}\p{N}]+)*/gu) ?? [];
  let totalSyllables = 0;
  for (const token of wordTokens) {
    totalSyllables += countSyllablesInWord(token);
  }

  const avgWordsPerSentence = words / sentences;
  const avgSyllablesPerWord = totalSyllables / words;
  const rawFlesch =
    206.835 - 1.015 * avgWordsPerSentence - 84.6 * avgSyllablesPerWord;
  const readability = Math.round(Math.max(0, Math.min(100, rawFlesch)));

  return {
    words,
    readingTimeSec,
    readability,
    // Additive optional stats (2026-11-18); older clients ignore them.
    avgSentenceWords: Math.round(avgWordsPerSentence * 10) / 10,
    gradeBand: fleschGradeBand(readability),
  };
}

/**
 * School-grade band from a Flesch Reading Ease score (the standard published
 * interpretation of the score). Deterministic, local, display-only.
 */
export function fleschGradeBand(readability: number): string {
  if (readability >= 90) return "Grade 5";
  if (readability >= 80) return "Grade 6";
  if (readability >= 70) return "Grade 7";
  if (readability >= 60) return "Grades 8-9";
  if (readability >= 50) return "Grades 10-12";
  if (readability >= 30) return "College";
  return "College graduate";
}

/**
 * Checks whether an original flagged span matches a user's personal dictionary.
 */
export function isInDictionary(
  original: string,
  dictionarySet: Set<string>,
): boolean {
  if (dictionarySet.size === 0) return false;
  const trimmed = original.trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (dictionarySet.has(lower)) return true;

  // Handle possessives like "Quill's" when "Quill" is in dictionary
  const strippedPossessive = lower.replace(/['’]s$/, "");
  if (strippedPossessive !== lower && dictionarySet.has(strippedPossessive)) {
    return true;
  }

  return false;
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

/** Like `indexOf`, but never matches part of a longer word ("form" in "information"). */
function indexOfWhole(text: string, part: string, from = 0): number {
  for (let at = text.indexOf(part, from); at !== -1; at = text.indexOf(part, at + 1)) {
    const end = at + part.length;
    const startsInside = WORD_CHAR.test(text[at - 1] ?? "") && WORD_CHAR.test(part[0]);
    const endsInside = WORD_CHAR.test(text[end] ?? "") && WORD_CHAR.test(part[part.length - 1]);
    if (!startsInside && !endsInside) return at;
  }
  return -1;
}

/**
 * Validates and, if slightly shifted, repairs UTF-16 character offsets against `text`.
 * Returns exact `{ start, end }` if `text.slice(start, end) === original`, or null.
 */
export function resolveExactOffset(
  text: string,
  original: string,
  hintStart?: number,
  hintEnd?: number,
): { start: number; end: number } | null {
  if (!original || original.length === 0) {
    return null;
  }

  if (
    typeof hintStart === "number" &&
    typeof hintEnd === "number" &&
    Number.isInteger(hintStart) &&
    Number.isInteger(hintEnd) &&
    hintStart >= 0 &&
    hintEnd > hintStart &&
    hintEnd <= text.length &&
    text.slice(hintStart, hintEnd) === original
  ) {
    return { start: hintStart, end: hintEnd };
  }

  // If hintStart is provided, search around it first
  if (typeof hintStart === "number" && Number.isFinite(hintStart)) {
    const clampedHint = Math.max(0, Math.min(text.length, Math.round(hintStart)));
    const windowStart = Math.max(0, clampedHint - 120);
    const windowEnd = Math.min(text.length, clampedHint + original.length + 120);
    const slice = text.slice(windowStart, windowEnd);

    // Find closest match in window to clampedHint
    let bestIdx = -1;
    let bestDist = Infinity;
    let searchFrom = 0;
    while (searchFrom <= slice.length) {
      const found = indexOfWhole(slice, original, searchFrom);
      if (found === -1) break;
      const absStart = windowStart + found;
      const dist = Math.abs(absStart - clampedHint);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = absStart;
      }
      searchFrom = found + 1;
    }
    if (bestIdx !== -1) {
      return { start: bestIdx, end: bestIdx + original.length };
    }
  }

  // Otherwise only accept if `original` occurs uniquely in `text`
  const firstIdx = indexOfWhole(text, original);
  if (firstIdx === -1) {
    return null;
  }
  const secondIdx = indexOfWhole(text, original, firstIdx + 1);
  if (secondIdx !== -1) {
    // Ambiguous without valid hintStart
    return null;
  }
  return { start: firstIdx, end: firstIdx + original.length };
}

/**
 * Deterministic "why + example" pair for the explain card (additive optional
 * fields on ExplainResponse). `why` is the suggestion's own one-line message;
 * `example` is a before/after of the sentence containing the flagged span with
 * the first replacement applied. No model, no network.
 */
export function buildExplainExtras(
  text: string,
  suggestion: {
    start: number;
    end: number;
    original: string;
    replacements: string[];
    message: string;
  },
): { why: string; example?: string } {
  const why = suggestion.message.trim();
  const first = suggestion.replacements[0];
  const offsetsValid =
    Number.isInteger(suggestion.start) &&
    Number.isInteger(suggestion.end) &&
    suggestion.start >= 0 &&
    suggestion.end > suggestion.start &&
    suggestion.end <= text.length &&
    text.slice(suggestion.start, suggestion.end) === suggestion.original;
  if (!first || !offsetsValid) {
    return { why };
  }

  // Sentence containing the span: nearest [.?!] boundaries (or text edges),
  // trimmed of surrounding whitespace. Newlines end the "sentence" too so a
  // list item or a chat line stays atomic.
  let sentStart = 0;
  for (let i = suggestion.start - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === "." || ch === "!" || ch === "?" || ch === "\n") {
      sentStart = i + 1;
      break;
    }
  }
  let sentEnd = text.length;
  for (let i = suggestion.end; i < text.length; i++) {
    const ch = text[i];
    if (ch === "." || ch === "!" || ch === "?" || ch === "\n") {
      sentEnd = i + 1;
      break;
    }
  }
  const before = text.slice(sentStart, sentEnd).trim();
  if (!before || before.length > 200) return { why };

  const prefix = text.slice(sentStart, suggestion.start).replace(/^\s+/, "");
  const after = text.slice(suggestion.end, sentEnd).replace(/\s+$/, "");
  let fixed = prefix + first + after;
  // Cosmetic guard: a bare-word replacement meeting a following word needs a
  // space, mirroring how the suggestion would be applied in the text.
  if (prefix && !/\s$/.test(first) && /^\S/.test(after)) fixed = prefix + first + " " + after;
  if (fixed === before) return { why };
  return {
    why,
    example: `${before} → ${fixed}`,
  };
}

