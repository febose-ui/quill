import type { ToneResult } from '@quill/core';
import { TONE_LEXICONS, TONE_PRIORITY, type EvidencedTone } from './wordlists';

/** Weight of a single matched word versus a matched multi-word phrase. */
const WORD_WEIGHT = 1;
const PHRASE_WEIGHT = 2;

/** Caps so punctuation alone cannot overwhelm genuine lexical evidence. */
const PUNCTUATION_CAP = 2;

interface ToneSignal {
  score: number;
  evidence: string[];
  /** Index of the earliest match in the text (used as a deterministic tie-break). */
  firstIndex: number;
}

/** Escape every character that has a special meaning in a regular expression. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build a case-insensitive, whole-token matcher for a lexicon term.
 * Whitespace inside phrases is flexible so line breaks / multiple spaces still
 * match, while the returned match is always a verbatim slice of the input.
 */
function buildTermRegex(term: string): RegExp {
  const body = term.trim().split(/\s+/).map(escapeRegExp).join('\\s+');
  return new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, 'gi');
}

/** Count occurrences of a literal substring in text. */
function countOccurrences(text: string, needle: string): number {
  let count = 0;
  let from = 0;
  while (true) {
    const index = text.indexOf(needle, from);
    if (index === -1) break;
    count += 1;
    from = index + needle.length;
  }
  return count;
}

/** Match every lexicon term against the text, collecting scores and evidence. */
function matchTerms(text: string, terms: readonly string[]): ToneSignal {
  let score = 0;
  let firstIndex = Number.POSITIVE_INFINITY;
  const evidence: string[] = [];

  for (const term of terms) {
    const regex = buildTermRegex(term);
    const weight = term.includes(' ') ? PHRASE_WEIGHT : WORD_WEIGHT;
    for (const match of text.matchAll(regex)) {
      score += weight;
      evidence.push(match[0]);
      const index = match.index;
      if (index !== undefined && index < firstIndex) firstIndex = index;
    }
  }

  return { score, evidence, firstIndex };
}

/** Fold punctuation-only evidence into the relevant tone signals. */
function applyPunctuation(text: string, signals: Record<EvidencedTone, ToneSignal>): void {
  const addPunctuation = (tone: EvidencedTone, token: string, count: number): void => {
    if (count <= 0) return;
    signals[tone].score += Math.min(count, PUNCTUATION_CAP);
    signals[tone].evidence.push(token);
    const index = text.indexOf(token);
    if (index !== -1 && index < signals[tone].firstIndex) {
      signals[tone].firstIndex = index;
    }
  };

  // Exclamation marks are a friendly, upbeat signal.
  addPunctuation('friendly', '!', countOccurrences(text, '!'));
  // Questions and trailing ellipses read as tentative / uncertain.
  addPunctuation('hesitant', '?', countOccurrences(text, '?'));
  addPunctuation('hesitant', '...', countOccurrences(text, '...'));
  // Semicolons are a marker of formal, considered prose.
  addPunctuation('formal', ';', countOccurrences(text, ';'));
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Detect the dominant tone of a piece of text using only local word lists and
 * punctuation heuristics. This is deterministic and never model-generated.
 *
 * - Empty / whitespace-only text is `neutral` with zero confidence.
 * - With no lexical or punctuation evidence the result is `neutral` (0).
 * - Otherwise the highest-scoring tone wins; confidence blends how dominant
 *   the winner is over the runner-up with the raw volume of evidence, and is
 *   always clamped to [0, 1].
 */
export function detectTone(text: string): ToneResult {
  if (!text || text.trim().length === 0) {
    return { label: 'neutral', confidence: 0, evidence: [] };
  }

  const signals: Record<EvidencedTone, ToneSignal> = {
    formal: matchTerms(text, TONE_LEXICONS.formal),
    friendly: matchTerms(text, TONE_LEXICONS.friendly),
    confident: matchTerms(text, TONE_LEXICONS.confident),
    hesitant: matchTerms(text, TONE_LEXICONS.hesitant),
  };

  applyPunctuation(text, signals);

  const ranked = (Object.keys(signals) as EvidencedTone[]).sort((a, b) => {
    const byScore = signals[b].score - signals[a].score;
    if (byScore !== 0) return byScore;
    const byFirstIndex = signals[a].firstIndex - signals[b].firstIndex;
    if (byFirstIndex !== 0) return byFirstIndex;
    return TONE_PRIORITY.indexOf(a) - TONE_PRIORITY.indexOf(b);
  });

  const winner = ranked[0] as EvidencedTone;
  const topScore = signals[winner].score;
  if (topScore <= 0) {
    return { label: 'neutral', confidence: 0, evidence: [] };
  }

  const runnerUpScore = signals[ranked[1] as EvidencedTone].score;
  const dominance = topScore > 0 ? (topScore - runnerUpScore) / topScore : 0;
  const volume = Math.min(1, topScore / 3);
  const confidence = clamp01(0.25 + 0.45 * dominance + 0.3 * volume);

  // Evidence is the verbatim text that was actually matched, de-duplicated and
  // in the order it was found. Every entry appears in the input as-is.
  const evidence = Array.from(new Set(signals[winner].evidence));

  return { label: winner, confidence, evidence };
}
