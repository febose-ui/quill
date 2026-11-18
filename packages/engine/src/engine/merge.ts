import { CATEGORIES, type Category, type Suggestion } from "../types.js";

const CATEGORY_PRIORITY: Record<Category, number> = {
  correctness: 4,
  clarity: 3,
  delivery: 2,
  engagement: 1,
};

function spansOverlap(a: Suggestion, b: Suggestion): boolean {
  return a.start < b.end && b.start < a.end;
}

function scoreSuggestionPriority(s: Suggestion): number {
  let score = CATEGORY_PRIORITY[s.category] * 10;
  // Deterministic rules beat AI on exact correctness/grammar overlaps
  if (s.source === "rules" && s.category === "correctness") {
    score += 15;
  } else if (s.source === "ai" && s.category !== "correctness") {
    score += 5;
  }
  if (s.replacements.length > 0) {
    score += 2;
  }
  return score;
}

/**
 * Merges rule-based and AI-based suggestions, deduplicating identical or
 * overlapping spans in favor of higher-priority suggestions, then ranks by
 * position in document (`start`, then `end`).
 */
export function mergeAndRankSuggestions(
  rulesSuggestions: Suggestion[],
  aiSuggestions: Suggestion[],
): Suggestion[] {
  const combined = [...rulesSuggestions, ...aiSuggestions];
  if (combined.length === 0) return [];

  // Sort highest priority first to pick winners on overlaps
  const prioritized = [...combined].sort((a, b) => {
    const pDiff = scoreSuggestionPriority(b) - scoreSuggestionPriority(a);
    if (pDiff !== 0) return pDiff;
    // Prefer tighter spans if same priority
    const lenDiff = a.end - a.start - (b.end - b.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const accepted: Suggestion[] = [];
  for (const candidate of prioritized) {
    const conflict = accepted.find((existing) => {
      if (!spansOverlap(existing, candidate)) return false;
      // Same exact span: always dedupe (and merge extra unique replacements/explanation)
      if (
        existing.start === candidate.start &&
        existing.end === candidate.end
      ) {
        return true;
      }
      // Significant overlap (>= 50% of shorter span): dedupe so underlines don't collide
      const overlapLen =
        Math.min(existing.end, candidate.end) -
        Math.max(existing.start, candidate.start);
      const minLen = Math.min(
        existing.end - existing.start,
        candidate.end - candidate.start,
      );
      return minLen > 0 && overlapLen / minLen >= 0.5;
    });

    if (!conflict) {
      accepted.push({ ...candidate });
    } else if (
      conflict.start === candidate.start &&
      conflict.end === candidate.end
    ) {
      // Enrich the winning suggestion with any extra unique replacements or explanation
      const mergedReps = Array.from(
        new Set([...conflict.replacements, ...candidate.replacements]),
      ).slice(0, 4);
      conflict.replacements = mergedReps;
      if (!conflict.explanation && candidate.explanation) {
        conflict.explanation = candidate.explanation;
      }
    }
  }

  // Sort for presentation in document order
  return accepted.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.end !== b.end) return a.end - b.end;
    return CATEGORY_PRIORITY[b.category] - CATEGORY_PRIORITY[a.category];
  });
}

export function countByCategory(
  suggestions: Suggestion[],
): Record<Category, number> {
  const counts: Record<Category, number> = {
    correctness: 0,
    clarity: 0,
    engagement: 0,
    delivery: 0,
  };
  for (const s of suggestions) {
    counts[s.category]++;
  }
  return counts;
}

export function computeOverallScore(
  suggestions: Suggestion[],
  wordCount: number,
): number {
  if (wordCount <= 0) return 100;
  if (suggestions.length === 0) return 99;

  const weights: Record<Category, number> = {
    correctness: 5.0,
    clarity: 3.0,
    delivery: 2.5,
    engagement: 2.0,
  };

  let weightedPenalty = 0;
  for (const s of suggestions) {
    weightedPenalty += weights[s.category];
  }

  // Smooth diminishing penalty calibrated like Grammarly:
  // a 15-word email with 1 typo + 1 clarity note scores ~83, not 41.
  const effectiveWords = Math.max(60, wordCount);
  const densityRatio = weightedPenalty / effectiveWords;
  const rawScore = 100 * Math.exp(-1.45 * densityRatio);

  return Math.round(Math.max(20, Math.min(99, rawScore)));
}

/**
 * Per-category performance scores, 0-99, Grammarly-style dials for
 * Correctness / Clarity / Engagement / Delivery. A category with no issues
 * reports 99 (not 100) — "nothing found", matching computeOverallScore.
 * Categories with issues fall off with issue density, each scaled by the
 * same weight the overall score gives that category, so the dials move in
 * step with the headline number.
 */
export function computeCategoryScores(
  suggestions: Suggestion[],
  wordCount: number,
): Record<Category, number> {
  const weights: Record<Category, number> = {
    correctness: 5.0,
    clarity: 3.0,
    delivery: 2.5,
    engagement: 2.0,
  };
  const effectiveWords = Math.max(60, wordCount);
  const scores = {} as Record<Category, number>;
  for (const category of CATEGORIES) {
    let penalty = 0;
    for (const s of suggestions) {
      if (s.category === category) penalty += weights[category];
    }
    if (wordCount <= 0) {
      scores[category] = 100;
    } else if (penalty === 0) {
      scores[category] = 99;
    } else {
      const density = penalty / effectiveWords;
      const raw = 100 * Math.exp(-1.45 * density);
      scores[category] = Math.round(Math.max(30, Math.min(99, raw)));
    }
  }
  return scores;
}
