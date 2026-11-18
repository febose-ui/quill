// Types mirrored 1:1 from docs/CONTRACT.md (frozen). Do not add fields that the
// engine is expected to send; optional client-side extras live in messages.ts.

export type Category = "correctness" | "clarity" | "engagement" | "delivery";
export const CATEGORIES: readonly Category[] = ["correctness", "clarity", "engagement", "delivery"] as const;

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

export type Tone = { label: string; emoji: string; confidence: number };
export type Quality = "fast" | "best" | "think";
export type Language = "en-US" | "en-GB" | "auto";

export type RewriteMode =
  | "improve" | "shorten" | "expand" | "formal" | "casual"
  | "confident" | "friendly" | "simplify" | "custom";
export const REWRITE_MODES: readonly RewriteMode[] = [
  "improve", "shorten", "expand", "formal", "casual", "confident", "friendly", "simplify", "custom",
] as const;

export type HealthResponse = { ok: true; version: string; rules: boolean; ai: boolean };

/**
 * Optional engine hint: the character range currently visible in the editor.
 * The engine checks paragraphs overlapping it first so visible underlines land
 * sooner. Additive/optional — the frozen API works without it.
 */
export type VisibleRange = { start: number; end: number };
export type CheckFastRequest = { text: string; language?: Language; dictionary?: string[]; visibleRange?: VisibleRange };
export type CheckFastResponse = { suggestions: Suggestion[] };

export type CheckRequest = { text: string; language?: Language; goals?: Goals; dictionary?: string[] };
export type CheckStats = {
  words: number;
  readingTimeSec: number;
  readability: number;
  /** Additive optional (engine 2026-11-18). */
  avgSentenceWords?: number;
  /** Additive optional (engine 2026-11-18), e.g. "Grade 7" or "College". */
  gradeBand?: string;
};
export type CheckResponse = {
  suggestions: Suggestion[];
  score: number;
  tone: Tone[];
  counts: Record<Category, number>;
  stats: CheckStats;
};

export type RewriteRequest = {
  text: string; mode: RewriteMode; instruction?: string; goals?: Goals; quality?: Quality;
};
export type ReplyRequest = { context: string; intent: string; goals?: Goals; quality?: Quality };
export type ExplainRequest = { text: string; suggestion: Suggestion };
/** `why` and `example` are additive optional fields (engine 2026-11-18). */
export type ExplainResponse = {
  explanation: string;
  /** One short sentence on why the span is wrong. */
  why?: string;
  /** Deterministic before → after example of the containing sentence. */
  example?: string;
};
export type StatsEventRequest = {
  type: "accepted" | "dismissed" | "rewrite";
  category?: Category;
  /** Optional learning fields so the engine can stop repeating rejected suggestions. */
  fingerprint?: string;
  original?: string;
  title?: string;
  mute?: boolean;
};
export type StatsWeeklyResponse = {
  words: number; accepted: number; byCategory: Record<Category, number>; streakDays: number;
};

/** One SSE `data:` payload from /rewrite or /reply. */
export type StreamEvent = { delta: string } | { done: true } | { error: string };

export const DEFAULT_ENGINE_URL = "http://127.0.0.1:8730";
