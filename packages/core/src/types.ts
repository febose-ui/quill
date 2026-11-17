/**
 * Shared contract types for Quill.
 *
 * This file is OWNED BY THE LEAD ENGINEER. Do not edit it.
 * Every package imports these types so components written by different agents
 * interlock without importing each other's in-progress code.
 */

/** Dictionary variants supported by the offline spell checker. */
export type Locale = 'en-GB' | 'en-US';

/** How strongly an issue should be surfaced to the user. */
export type Severity = 'error' | 'warning' | 'suggestion' | 'info';

/** Broad classification used to group and filter issues in the UI. */
export type Category =
  'spelling' | 'grammar' | 'style' | 'punctuation' | 'capitalization' | 'readability';

/** A single accept-able alternative for an issue. */
export interface Replacement {
  /** The exact replacement text to insert. */
  value: string;
  /** Optional human-friendly label shown in a suggestion card. */
  label?: string;
}

/**
 * One problem found in a piece of text.
 * Offsets are absolute (0-based, inclusive start / exclusive end) into
 * `CheckContext.text`.
 */
export interface Issue {
  /** Stable identifier of the rule that produced the issue, e.g. "repeated-word". */
  ruleId: string;
  category: Category;
  severity: Severity;
  /** Short summary, e.g. "Repeated word". */
  title: string;
  /** Explanation shown in a suggestion card. */
  message: string;
  start: number;
  end: number;
  /** Exact source text covered by [start, end). */
  original: string;
  /** Zero or more fixes; empty means the issue is informational only. */
  replacements: Replacement[];
}

/** A simple, serialisable personal word list. */
export interface PersonalDictionary {
  has(word: string): boolean;
  add(word: string): void;
  remove(word: string): void;
  words(): string[];
}

/** Everything a checker needs to analyse one piece of text. */
export interface CheckContext {
  text: string;
  locale: Locale;
  personalDictionary: PersonalDictionary;
  /** Feature flags / per-rule tuning. Checkers must ignore unknown keys. */
  options?: Record<string, unknown>;
}

/** The normal output of any checker or of the whole engine. */
export interface CheckResult {
  text: string;
  issues: Issue[];
}

/** Declarative rule used by the grammar/style rule engine. */
export interface Rule {
  id: string;
  category: Category;
  severity: Severity;
  /** Short human-readable name. */
  title: string;
  /** Longer description of what the rule catches. */
  description: string;
  /** Analyse text and return the issues this rule finds. */
  check(context: CheckContext): Issue[];
}

/** Grammarly-style performance scores, all 0-100. */
export interface ScoreSet {
  clarity: number;
  engagement: number;
  delivery: number;
  overall: number;
}

/** A locally-detected tone label (heuristic, never model-generated). */
export interface ToneResult {
  label: 'formal' | 'friendly' | 'confident' | 'hesitant' | 'neutral';
  confidence: number;
  evidence: string[];
}

/** Basic document statistics used by the analytics panel. */
export interface TextStats {
  words: number;
  characters: number;
  sentences: number;
  paragraphs: number;
  readingMinutes: number;
}

/** User-selectable writing goals that tune which rules fire and how strictly. */
export interface WritingGoals {
  formality: 'casual' | 'neutral' | 'formal';
  audience: 'general' | 'business' | 'academic' | 'technical';
  domain: 'general' | 'academic' | 'business' | 'creative' | 'technical';
  intent: 'inform' | 'persuade' | 'tellStory' | 'describe' | 'convince';
  tone: 'general' | 'knowledgeable' | 'confident' | 'friendly';
  dailyWordGoal: number;
}

/** One day's locally recorded word count. */
export interface DailyWords {
  date: string;
  words: number;
}

/** Persisted writing activity summary. */
export interface AnalyticsSummary {
  weekly: DailyWords[];
  streak: number;
  todayWords: number;
}

/** Serializable aggregate shown in the insights / side panel. */
export interface InsightsPayload {
  scores: ScoreSet;
  tone: ToneResult;
  stats: TextStats;
  categoryCounts: Partial<Record<Category, number>>;
  goalAdherence: number;
  issueCount: number;
  /** Optional persisted analytics, supplied by the background when available. */
  analytics?: AnalyticsSummary;
  /** Optional local, explainable AI-written signal (never proof of authorship). */
  aiWriting?: AiWritingResult;
}

/**
 * Local, explainable signal about how "AI-written" a passage reads.
 * This is a surface-level heuristic, never a claim of authorship.
 */
export type AiWritingLabel = 'low' | 'medium' | 'high';

export interface AiWritingEvidence {
  /** Stable id, e.g. "uniform-sentence-length". */
  id: string;
  /** Short human-readable name. */
  label: string;
  /** One sentence describing what was observed. */
  detail: string;
  /** -1..1; positive nudges the likelihood up, negative down. */
  weight: number;
}

export interface AiWritingResult {
  label: AiWritingLabel;
  /** 0..1, always finite. */
  likelihood: number;
  evidence: AiWritingEvidence[];
  summary: string;
  disclaimer: string;
}

/** A debounced checker with incremental / cached behaviour. */
export interface Checker {
  /** Schedule a check; the newest request wins. */
  request(text: string, onResult: (result: CheckResult) => void): void;
  /** Force an immediate check and return the result. */
  flush(text: string): CheckResult;
  /** Drop all cached state. */
  clear(): void;
}
