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
  | "summarize"
  | "humanize"
  | "academic"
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
  /**
   * Additive optional (2026-11-18): per-category performance scores, 0-99,
   * Grammarly-style (Correctness / Clarity / Engagement / Delivery).
   */
  categoryScores?: Record<Category, number>;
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
  /** Additive (2026-11-19): the writing-voice instruction, applied to drafted replies. */
  instruction?: string;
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

// ------------------------------------------------------------------ AI scan

/** POST /ai-scan: fuse the local heuristic with a model judge (deep scan). */
export type AiScanRequest = {
  text: string;
};

export type AiScanModelVerdict = {
  /** The judge's own 0..1 likelihood. */
  likelihood: number;
  /** The judge's stated reasons, shown verbatim. */
  reasons: string[];
  /** Sanctioned model id that produced the verdict. */
  model: string;
};

export type AiScanResponse = {
  /** Fused verdict (heuristic + judge). */
  verdict: AiWritingResult;
  /** The raw local heuristic, for comparison. */
  local: AiWritingResult;
  /** Present when the model judge ran. */
  model?: AiScanModelVerdict;
  /** True when the engine's AI is unavailable (verdict == local). */
  offline?: boolean;
};

// ------------------------------------------------------------------ originality

/** /originality: index a document (opt-in) and report shared passages. */
export type OriginalityRequest = {
  text: string;
  /** How the writer refers to this document in match reports. */
  title?: string;
};

export type OriginalityPassage = {
  start: number;
  end: number;
  text: string;
  words: number;
};

export type OriginalityMatch = {
  docId: number;
  title: string;
  words: number;
  scannedAt: number;
  matchedWords: number;
  /** matchedWords / words of the scanned document, 0..1. */
  overlap: number;
  passages: OriginalityPassage[];
};

export type OriginalityResponse = {
  documentId: number;
  title: string;
  words: number;
  matches: OriginalityMatch[];
  summary: string;
};

// ------------------------------------------------------------------ citation

export type CitationStyle = "apa" | "mla" | "chicago" | "harvard";
export type CitationSource = "web" | "book" | "journal";

export type CitationFields = {
  authors?: string;
  title?: string;
  /** Web: site name. Book: publisher. Journal: journal name. */
  container?: string;
  year?: string;
  url?: string;
  /** Web: when the writer read it, "2026-11-18" or free text. */
  accessed?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  edition?: string;
};

export type CitationRequest = {
  source: CitationSource;
  fields: CitationFields;
  /** Default: all three styles. */
  styles?: CitationStyle[];
};

export type CitationResult = {
  style: CitationStyle;
  /** Ready-to-paste bibliography entry. */
  bibliography: string;
  /** Ready-to-paste in-text/parenthetical form. */
  inText: string;
};

export type CitationResponse = {
  citations: CitationResult[];
  /** Non-fatal notes, e.g. "No authors given". */
  notes: string[];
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
  "summarize",
  "humanize",
  "academic",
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
