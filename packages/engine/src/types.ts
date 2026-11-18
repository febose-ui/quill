// Type-only import from the local AI-detection module. That module does not
// import this file, so this introduces no import cycle.
import type { AiWritingResult } from "./ai-detection/index.js";

export type Category = "correctness" | "clarity" | "engagement" | "delivery";

export type Goals = {
  audience: "general" | "knowledgeable" | "expert";
  formality: "informal" | "neutral" | "formal";
  domain: "general" | "academic" | "business" | "email" | "casual" | "creative";
  intent: "inform" | "describe" | "convince" | "tell-story";
};

export type Suggestion = {
  id: string;
  start: number;
  end: number;
  original: string;
  replacements: string[];
  category: Category;
  title: string;
  message: string;
  explanation?: string;
  source: "rules" | "ai";
};

export type Tone = {
  label: string;
  emoji: string;
  confidence: number;
};

export type Quality = "fast" | "best" | "think";

export type LanguageOption = "en-US" | "en-GB" | "auto";

export type RewriteMode =
  | "improve"
  | "shorten"
  | "expand"
  | "formal"
  | "casual"
  | "confident"
  | "friendly"
  | "simplify"
  | "custom";

/** Optional client hint: character range currently visible in the editor. */
export type VisibleRange = { start: number; end: number };

export type CheckFastRequest = {
  text: string;
  language?: LanguageOption;
  dictionary?: string[];
  visibleRange?: VisibleRange;
  /**
   * Optional stable id for the editor document. Lets the engine re-check only
   * changed paragraphs and cancel superseded checks for the same document.
   * Additive: clients that omit it keep the existing behaviour.
   */
  documentId?: string;
};

export type CheckFastResponse = {
  suggestions: Suggestion[];
  /** Additive optional local AI-writing signal; older clients ignore it. */
  aiWriting?: AiWritingResult;
};

export type CheckRequest = {
  text: string;
  language?: LanguageOption;
  goals?: Goals;
  dictionary?: string[];
  /** Optional stable document id; see CheckFastRequest. */
  documentId?: string;
};

export type CheckStats = {
  words: number;
  readingTimeSec: number;
  readability: number;
  /** Additive optional (2026-11-18): average sentence length in words. */
  avgSentenceWords?: number;
  /**
   * Additive optional (2026-11-18): a school-grade band derived from the
   * Flesch Reading Ease score, e.g. "Grade 7" or "College".
   */
  gradeBand?: string;
};

export type CheckResponse = {
  suggestions: Suggestion[];
  score: number;
  tone: Tone[];
  counts: Record<Category, number>;
  stats: CheckStats;
  /** Additive optional local AI-writing signal; older clients ignore it. */
  aiWriting?: AiWritingResult;
};

export type RewriteRequest = {
  text: string;
  mode: RewriteMode;
  instruction?: string;
  goals?: Goals;
  quality?: Quality;
};

export type ReplyRequest = {
  context: string;
  intent: string;
  goals?: Goals;
  quality?: Quality;
};

export type ExplainRequest = {
  text: string;
  suggestion: Suggestion;
};

export type ExplainResponse = {
  explanation: string;
  /** Additive optional (2026-11-18): one short sentence on why it is wrong. */
  why?: string;
  /** Additive optional (2026-11-18): deterministic before/after example. */
  example?: string;
};

export type StatsEventType = "accepted" | "dismissed" | "rewrite";

/**
 * Optional feedback details let Quill learn which *specific* suggestions to
 * stop making. All fields are optional: the frozen contract works unchanged.
 */
export type FeedbackDetails = {
  fingerprint?: string;
  original?: string;
  title?: string;
  category?: Category;
  /** Immediately stop showing this pattern ("Never show this again"). */
  mute?: boolean;
};

export type StatsEventRequest = {
  type: StatsEventType;
  category?: Category;
} & FeedbackDetails;

export type StatsWeeklyResponse = {
  words: number;
  accepted: number;
  byCategory: Record<Category, number>;
  streakDays: number;
};

export type HealthResponse = {
  ok: true;
  version: string;
  rules: boolean;
  ai: boolean;
};

export const CATEGORIES: readonly Category[] = [
  "correctness",
  "clarity",
  "engagement",
  "delivery",
] as const;

export const REWRITE_MODES: readonly RewriteMode[] = [
  "improve",
  "shorten",
  "expand",
  "formal",
  "casual",
  "confident",
  "friendly",
  "simplify",
  "custom",
] as const;

export const QUALITIES: readonly Quality[] = ["fast", "best", "think"] as const;

export const DEFAULT_GOALS: Goals = {
  audience: "general",
  formality: "neutral",
  domain: "general",
  intent: "inform",
};
