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

// ---------------------------------------------------------------- AI writing

/**
 * Local heuristic signal that text looks machine-written. The engine computes
 * it on every check; the panel surfaces it as a premium "AI writing check".
 * Always shown with its disclaimer — it is evidence, not proof.
 */
export type AiWritingEvidence = {
  id: string;
  label: string;
  detail: string;
  /** Signed contribution to the score (positive = more AI-like). */
  weight: number;
};

/** One sentence contributing strongly to the overall signal (additive, v2). */
export type AiWritingSentence = { start: number; end: number; text: string; score: number; note: string };

export type AiWritingResult = {
  label: "low" | "medium" | "high";
  /** Calibrated heuristic probability in [0, 1]. Not proof of authorship. */
  likelihood: number;
  evidence: AiWritingEvidence[];
  summary: string;
  disclaimer: string;
  /** Additive (engine v2): the sentences contributing most to the signal. */
  sentences?: AiWritingSentence[];
  /** Additive (engine v2): how much text the verdict rests on. */
  confidence?: "low" | "medium" | "high";
};

// ---------------------------------------------------------------- AI deep scan

/** POST /ai-scan: fuse the local heuristic with a model judge. */
export type AiScanRequest = { text: string };

export type AiScanModelVerdict = {
  likelihood: number;
  reasons: string[];
  model: string;
};

export type AiScanResponse = {
  verdict: AiWritingResult;
  local: AiWritingResult;
  model?: AiScanModelVerdict;
  offline?: boolean;
};

// ---------------------------------------------------------------- originality

/** /originality: opt-in scan that indexes a document and reports shared passages. */
export type OriginalityRequest = { text: string; title?: string };

export type OriginalityPassage = { start: number; end: number; text: string; words: number };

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

// ---------------------------------------------------------------- citation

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

export type CitationResult = { style: CitationStyle; bibliography: string; inText: string };

export type CitationResponse = { citations: CitationResult[]; notes: string[] };

export type RewriteMode =
  | "improve" | "shorten" | "expand" | "summarize" | "humanize" | "academic" | "formal" | "casual"
  | "confident" | "friendly" | "simplify" | "custom";
export const REWRITE_MODES: readonly RewriteMode[] = [
  "improve", "shorten", "expand", "summarize", "humanize", "academic", "formal", "casual", "confident", "friendly", "simplify", "custom",
] as const;

export type HealthResponse = { ok: true; version: string; rules: boolean; ai: boolean };

/**
 * Optional engine hint: the character range currently visible in the editor.
 * The engine checks paragraphs overlapping it first so visible underlines land
 * sooner. Additive/optional — the frozen API works without it.
 */
export type VisibleRange = { start: number; end: number };
export type CheckFastRequest = { text: string; language?: Language; dictionary?: string[]; visibleRange?: VisibleRange };
export type CheckFastResponse = { suggestions: Suggestion[]; aiWriting?: AiWritingResult };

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
  /** Additive optional (engine 2026-11-18). */
  aiWriting?: AiWritingResult;
  /** Additive optional (engine 2026-11-18): Grammarly-style per-category dials, 0-99. */
  categoryScores?: Record<Category, number>;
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
