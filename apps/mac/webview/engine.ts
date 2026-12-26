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
  Issue,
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
import { analyzeReadability } from '@quill/core/readability';
import { DEFAULT_GOALS } from '@quill/extension/shared/messages';
import type { ReadabilitySummary } from '../ui/src/index';

/** Serializable payload returned by a local check (the two panels' snapshot). */
export interface CheckPayload {
  result: CheckResult;
  insights: InsightsPayload;
  /** `null` when there is too little text for the scores to mean anything. */
  readability: ReadabilitySummary | null;
}

/** Below this the Flesch formulas swing wildly on a single word. */
const MIN_WORDS_FOR_READABILITY = 10;

/** Locale used for the Mac app's offline spell checking. */
export const MAC_LOCALE: Locale = 'en-GB';

/** An empty personal dictionary. */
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

const DICTIONARY_KEY = 'quill.mac.dictionary';

function loadWords(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(DICTIONARY_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((word) => typeof word === 'string') : [];
  } catch {
    return [];
  }
}

/** The user's words, in the order they were added. Kept on this Mac only. */
let savedWords = loadWords();

function saveWords(words: string[]): void {
  savedWords = words;
  try {
    localStorage.setItem(DICTIONARY_KEY, JSON.stringify(words));
  } catch {
    // Storage can be unavailable; the words still count until Quill quits.
  }
}

/** The user's dictionary. A word also covers its lower-case form. */
const userDictionary: PersonalDictionary = {
  has: (word) => savedWords.some((saved) => saved === word || saved.toLowerCase() === word),
  add: (word) => addToPersonalDictionary(word),
  remove: (word) => removeFromPersonalDictionary(word),
  words: () => [...savedWords],
};

/** Remember a user-approved word for all future local checks. */
export function addToPersonalDictionary(word: string): void {
  if (typeof word !== 'string') return;
  const trimmed = word.trim();
  if (trimmed.length === 0 || savedWords.includes(trimmed)) return;
  saveWords([...savedWords, trimmed]);
}

/** Forget a word, so it is checked again. */
export function removeFromPersonalDictionary(word: string): void {
  saveWords(savedWords.filter((saved) => saved !== word));
}

/** The words the user has added, oldest first. */
export function personalWords(): string[] {
  return [...savedWords];
}

/** Suggestions dismissed with Ignore, until Quill quits. */
const ignored = new Set<string>();

function ignoreKey(issue: Issue): string {
  return `${issue.ruleId}\n${issue.original}`;
}

/** Stop showing this suggestion for this text. */
export function ignoreIssue(issue: Issue): void {
  ignored.add(ignoreKey(issue));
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
  dictionary: PersonalDictionary = userDictionary,
): CheckPayload {
  const safeText = typeof text === 'string' ? text : '';

  const found = checkText(safeText, MAC_LOCALE, dictionary).filter(
    (issue) => !ignored.has(ignoreKey(issue)),
  );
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

  let readability: ReadabilitySummary | null = null;
  if (stats.words >= MIN_WORDS_FOR_READABILITY) {
    const { fleschReadingEase, fleschKincaidGrade, level } = analyzeReadability(safeText);
    const label = level.replace('-', ' ');
    readability = {
      fleschReadingEase,
      fleschKincaidGrade,
      label: label.charAt(0).toUpperCase() + label.slice(1),
    };
  }

  // Record only newly written words for the local analytics session log, then
  // remember this snapshot so the next incremental check can compute a delta.
  recordWords(wordsToRecord(safeText, stats.words));
  lastCheckedText = safeText;
  lastWordCount = stats.words;

  return { result: { text: safeText, issues }, insights, readability };
}
