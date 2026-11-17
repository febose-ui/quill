/**
 * Pure aggregation of a check result into a serialisable insights payload.
 *
 * This is the extension-side adapter that wires the merged, offline core
 * modules together for the background's INSIGHTS_REQUEST path. It runs the
 * canonical `goalAdherence` and passes it to `buildInsights` as an override so
 * the payload uses one authoritative adherence value. It also attaches the
 * local, explainable AI-written signal from `detectAiWriting`.
 *
 * Everything here is deterministic and local: no model, no AI SDK and no
 * network access of any kind.
 */
import type {
  AiWritingResult,
  InsightsPayload,
  Issue,
  ScoreSet,
  TextStats,
  WritingGoals,
} from '@quill/core';
import { textStats } from '@quill/core/analytics';
import { scoreWriting } from '@quill/core/scoring';
import { detectTone } from '@quill/core/tone';
import { detectAiWriting } from '@quill/core/ai-detection';
import { goalAdherence } from '@quill/core/goals';
import { buildInsights } from '@quill/core/insights';

/** Shared wording so the local signal is never mistaken for proof of authorship. */
const AI_WRITING_DISCLAIMER = 'Heuristic only — not proof of AI authorship.';

/** A safe, finite, low/empty AI-written signal used before any text is checked. */
function emptyAiWriting(): AiWritingResult {
  return {
    label: 'low',
    likelihood: 0,
    evidence: [],
    summary: 'No text to analyse yet.',
    disclaimer: AI_WRITING_DISCLAIMER,
  };
}

/** Inputs required to compute an insights payload from an already-run check. */
export interface InsightsComputationInput {
  text: string;
  issues: Issue[];
  goals: WritingGoals;
}

/** A safe, finite payload used when a computation fails or returns bad data. */
export function emptyInsights(): InsightsPayload {
  const scores: ScoreSet = { clarity: 0, engagement: 0, delivery: 0, overall: 0 };
  const stats: TextStats = {
    words: 0,
    characters: 0,
    sentences: 0,
    paragraphs: 0,
    readingMinutes: 0,
  };
  return {
    scores,
    tone: { label: 'neutral', confidence: 0, evidence: [] },
    stats,
    categoryCounts: {},
    goalAdherence: 0,
    issueCount: 0,
    aiWriting: emptyAiWriting(),
  };
}

/** True only when every numeric field of the payload is a finite number. */
export function isFiniteInsights(insights: InsightsPayload): boolean {
  return (
    Number.isFinite(insights.scores?.clarity) &&
    Number.isFinite(insights.scores?.engagement) &&
    Number.isFinite(insights.scores?.delivery) &&
    Number.isFinite(insights.scores?.overall) &&
    Number.isFinite(insights.tone?.confidence) &&
    Number.isFinite(insights.stats?.words) &&
    Number.isFinite(insights.stats?.characters) &&
    Number.isFinite(insights.stats?.sentences) &&
    Number.isFinite(insights.stats?.paragraphs) &&
    Number.isFinite(insights.stats?.readingMinutes) &&
    Number.isFinite(insights.goalAdherence) &&
    Number.isFinite(insights.issueCount)
  );
}

/**
 * Compute the full insights payload with the real offline core modules.
 *
 * The issues are supplied by the caller (the background runs the real engine
 * check with the active locale and personal dictionary), while `goals` tunes
 * the canonical adherence score.
 */
export function computeInsights({
  text,
  issues,
  goals,
}: InsightsComputationInput): InsightsPayload {
  const safeText = typeof text === 'string' ? text : '';
  const safeIssues = Array.isArray(issues) ? issues : [];
  const stats = textStats(safeText);
  const scores = scoreWriting({ text: safeText, issues: safeIssues, stats });
  const tone = detectTone(safeText);
  const adherence = goalAdherence(safeIssues, goals);
  const insights = buildInsights({
    text: safeText,
    issues: safeIssues,
    scores,
    tone,
    stats,
    goals,
    goalAdherence: adherence,
  });
  const result = isFiniteInsights(insights) ? insights : emptyInsights();
  return { ...result, aiWriting: detectAiWriting(safeText) };
}
