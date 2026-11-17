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
import { exportWordLog, goalProgress, recordWords, textStats } from '@quill/core/analytics';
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

/**
 * The webview's session dictionary. It lives for the lifetime of the page so
 * "Add to dictionary" survives subsequent checks (a fresh dictionary on every
 * check would silently discard the addition).
 */
const sessionDictionary = createPersonalDictionary();

/** Remember a user-approved word for all future local checks this session. */
export function addToPersonalDictionary(word: string): void {
  if (typeof word !== 'string') return;
  const trimmed = word.trim();
  if (trimmed.length === 0) return;
  sessionDictionary.add(trimmed);
  // The spelling rule also probes lower-case / capitalised variants of the
  // token it is checking, so storing both forms makes the addition robust.
  sessionDictionary.add(trimmed.toLowerCase());
}

/**
 * Word-log tracking state. The analytics `recordWords` API *accumulates*, so
 * logging the full document word count on every keystroke inflates the daily
 * total quadratically. Track the previously checked text/count and log only
 * the delta when the document grows.
 */
let lastCheckedText: string | null = null;
let lastWordCount = 0;

/** How many words a new check should add to the daily log. */
function wordsToRecord(text: string, words: number): number {
  if (lastCheckedText === null) return words; // first check of a new document
  if (text === lastCheckedText) return 0; // re-checking the same text: no new words
  if (words > lastWordCount && text.startsWith(lastCheckedText)) {
    return words - lastWordCount; // incremental typing: record only new words
  }
  return words; // a different/new document: record its full count once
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
export function localCheck(
  text: string,
  goals: WritingGoals = DEFAULT_GOALS,
  dictionary: PersonalDictionary = sessionDictionary,
): CheckPayload {
  const safeText = typeof text === 'string' ? text : '';

  const found = checkText(safeText, MAC_LOCALE, dictionary);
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

  // Record only newly written words for the local analytics session log, then
  // remember this snapshot so the next incremental check can compute a delta.
  recordWords(wordsToRecord(safeText, stats.words));
  lastCheckedText = safeText;
  lastWordCount = stats.words;

  return { result: { text: safeText, issues }, insights };
}
