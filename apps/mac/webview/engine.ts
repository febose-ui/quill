/**
 * The webview's single, local checking engine.
 *
 * SPEC section 2 requires every check to be deterministic TypeScript. This
 * module is the ONLY place the Mac webview analyses text: it assembles the
 * merged, offline `@quill/core` modules (engine, analytics, scoring, tone,
 * goals and insights) and produces both the issue list and the serialisable
 * insights payload the two panels render. Nothing here talks to Rust over IPC,
 * and there is no model, AI call or network access of any kind.
 */
import type {
  CheckResult,
  DailyWords,
  InsightsPayload,
  Locale,
  PersonalDictionary,
  WritingGoals,
} from '@quill/core';
import { checkText } from '@quill/core/engine';
import {
  exportWordLog,
  goalProgress,
  recordWords,
  textStats,
} from '@quill/core/analytics';
import { scoreWriting } from '@quill/core/scoring';
import { detectTone } from '@quill/core/tone';
import { applyGoals, goalAdherence } from '@quill/core/goals';
import { buildInsights } from '@quill/core/insights';
import { DEFAULT_GOALS } from '@quill/extension/shared/messages';

/** Serializable payload returned by a local check (the two panels' snapshot). */
export interface CheckPayload {
  result: CheckResult;
  insights: InsightsPayload;
}

/** Locale used for the Mac app's offline spell checking. */
export const MAC_LOCALE: Locale = 'en-GB';

/** An empty personal dictionary. The webview has no persisted word list yet. */
export function createPersonalDictionary(): PersonalDictionary {
  const words = new Set<string>();
  return {
    has: (word) => words.has(word),
    add: (word) => {
      words.add(word);
    },
    remove: (word) => {
      words.delete(word);
    },
    words: () => [...words],
  };
}

/** Fraction (0-100) of the daily word goal reached by `text`, computed locally. */
export function wordGoalProgress(text: string, goals: WritingGoals = DEFAULT_GOALS): number {
  return goalProgress(textStats(text), goals);
}

/** A copy of the locally recorded word log, ready for host-side persistence. */
export function getWordLog(): DailyWords[] {
  return exportWordLog();
}

/**
 * Run one complete local check.
 *
 * The issue list comes from `@quill/core/engine` and is tuned for the active
 * goals with `applyGoals`. Scores, tone, stats and the canonical goal
 * adherence are computed with the matching core modules and aggregated by
 * `buildInsights`, which receives the authoritative `goalAdherence` override.
 */
export function localCheck(text: string, goals: WritingGoals = DEFAULT_GOALS): CheckPayload {
  const safeText = typeof text === 'string' ? text : '';

  const found = checkText(safeText, MAC_LOCALE, createPersonalDictionary());
  const issues = applyGoals(found, goals);

  const stats = textStats(safeText);
  const scores = scoreWriting({ text: safeText, issues: found, stats });
  const tone = detectTone(safeText);
  // `goalAdherence` is canonical: it applies the goals itself, so it is always
  // computed from the raw engine issues and passed to buildInsights verbatim.
  const adherence = goalAdherence(found, goals);

  const insights = buildInsights({
    text: safeText,
    issues,
    scores,
    tone,
    stats,
    goals,
    goalAdherence: adherence,
  });

  // Record the writing activity for the local analytics session log.
  recordWords(stats.words);

  return { result: { text: safeText, issues }, insights };
}
