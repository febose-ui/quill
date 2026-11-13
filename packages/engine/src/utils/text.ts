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
  };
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
      const found = slice.indexOf(original, searchFrom);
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
  const firstIdx = text.indexOf(original);
  if (firstIdx === -1) {
    return null;
  }
  const secondIdx = text.indexOf(original, firstIdx + 1);
  if (secondIdx !== -1) {
    // Ambiguous without valid hintStart
    return null;
  }
  return { start: firstIdx, end: firstIdx + original.length };
}
