/**
 * Pure helpers for personal-dictionary import/export.
 *
 * The dictionary is plain text: one word per line. Import also accepts commas
 * and whitespace so pasted lists and exported files both work. Everything is
 * local — no network, no cloud sync.
 */
import { normalizeWord } from './store';

/** Guard against absurd pasted files; a real personal dictionary is small. */
export const MAX_IMPORT_WORDS = 5000;
/** Ignore accidental very long tokens (paragraphs pasted into the box). */
export const MAX_WORD_LENGTH = 64;

/**
 * Parse a dictionary file/paste into canonical words, preserving first-seen
 * order and dropping blanks, duplicates and oversized tokens.
 */
export function parseDictionaryText(raw: string): string[] {
  const tokens = raw.split(/[\r\n,;\t ]+/);
  const words: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const word = normalizeWord(token);
    if (word === '' || word.length > MAX_WORD_LENGTH || seen.has(word)) continue;
    seen.add(word);
    words.push(word);
    if (words.length >= MAX_IMPORT_WORDS) break;
  }
  return words;
}

/** Merge imported words into an existing dictionary without duplicates. */
export function mergeDictionaryWords(
  existing: readonly string[],
  incoming: readonly string[],
): string[] {
  const merged = [...existing];
  const seen = new Set(existing.map((word) => normalizeWord(word)));
  for (const word of incoming) {
    const canonical = normalizeWord(word);
    if (canonical === '' || seen.has(canonical)) continue;
    seen.add(canonical);
    merged.push(canonical);
  }
  return merged;
}

/** Stable, human-friendly export format: sorted, one word per line. */
export function serializeDictionary(words: readonly string[]): string {
  const unique = [...new Set(words.map((word) => normalizeWord(word)).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );
  return unique.length === 0 ? '' : `${unique.join('\n')}\n`;
}
