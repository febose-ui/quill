import { DEFAULT_GOALS, CATEGORIES } from "../types.js";
import type {
  Category,
  Goals,
  LanguageOption,
  Suggestion,
  Tone,
} from "../types.js";
import { sha256, suggestionId } from "../utils/hash.js";
import {
  isInDictionary,
  resolveExactOffset,
  splitParagraphs,
} from "../utils/text.js";
import { completeChat } from "./client.js";

export type AiAnalysisResult = {
  suggestions: Suggestion[];
  tone: Tone[];
  model: string;
  fellBack: boolean;
};

type RawAiSuggestion = {
  p?: number;
  start?: number;
  end?: number;
  original?: string;
  replacements?: unknown;
  category?: string;
  title?: string;
  message?: string;
  explanation?: string;
};

type RawAiTone = {
  label?: string;
  emoji?: string;
  confidence?: number;
};

type RawAiPayload = {
  suggestions?: RawAiSuggestion[];
  tone?: RawAiTone[];
};

const TONE_FALLBACK_EMOJI: Record<string, string> = {
  confident: "💪",
  friendly: "😊",
  formal: "🎩",
  casual: "💬",
  direct: "🎯",
  empathetic: "🤝",
  persuasive: "✨",
  informative: "📘",
  urgent: "⚡",
  polite: "🙏",
  neutral: "📝",
  enthusiastic: "🌟",
  concerned: "😟",
  analytical: "🔍",
  assertive: "📢",
  optimistic: "☀️",
  apologetic: "🙇",
};

function normalizeToneEmoji(label: string, emoji?: string): string {
  if (typeof emoji === "string" && emoji.trim().length > 0 && emoji.trim().length <= 8) {
    return emoji.trim();
  }
  const lower = label.toLowerCase();
  for (const [k, v] of Object.entries(TONE_FALLBACK_EMOJI)) {
    if (lower.includes(k)) return v;
  }
  return "💬";
}

function extractJsonObject(raw: string): RawAiPayload | null {
  let cleaned = raw.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
  }

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  const candidate = cleaned.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(candidate) as RawAiPayload;
  } catch {
    return null;
  }
}

export function inferHeuristicTone(text: string): Tone[] {
  const lower = text.toLowerCase();
  const hasExclamation = text.includes("!");
  const hasPleaseThanks = /\b(please|thank you|thanks|appreciate|grateful)\b/i.test(lower);
  const hasFormal = /\b(regarding|therefore|however|furthermore|sincerely|hereby|pursuant)\b/i.test(lower);
  const hasHedging = /\b(just|maybe|kind of|sort of|i think|perhaps|sorry)\b/i.test(lower);

  const tones: Tone[] = [];
  if (hasPleaseThanks) {
    tones.push({ label: "Friendly", emoji: "😊", confidence: 0.72 });
  }
  if (hasFormal) {
    tones.push({ label: "Formal", emoji: "🎩", confidence: 0.74 });
  }
  if (hasExclamation) {
    tones.push({ label: "Enthusiastic", emoji: "🌟", confidence: 0.65 });
  }
  if (hasHedging && !hasFormal) {
    tones.push({ label: "Tentative", emoji: "🤔", confidence: 0.62 });
  }
  if (tones.length === 0) {
    tones.push({ label: "Informative", emoji: "📘", confidence: 0.68 });
  }
  return tones.slice(0, 3);
}

const aiCache = new Map<string, { suggestions: Suggestion[]; tone: Tone[] }>();
const AI_CACHE_MAX = 250;

function getAiCache(key: string) {
  const hit = aiCache.get(key);
  if (!hit) return undefined;
  aiCache.delete(key);
  aiCache.set(key, hit);
  return hit;
}

function setAiCache(
  key: string,
  value: { suggestions: Suggestion[]; tone: Tone[] },
) {
  if (aiCache.has(key)) aiCache.delete(key);
  aiCache.set(key, value);
  if (aiCache.size > AI_CACHE_MAX) {
    const oldest = aiCache.keys().next().value;
    if (oldest !== undefined) aiCache.delete(oldest);
  }
}

export function clearAiCache(): void {
  aiCache.clear();
}

export function buildCheckSystemPrompt(
  goals: Goals,
  language: LanguageOption,
): string {
  return [
    "You are Quill, a precision writing assistant.",
    "Analyze the user's numbered paragraphs [P0], [P1], ... and return ONLY valid JSON (no markdown fences, no prose).",
    "",
    `Writing goals: audience=${goals.audience}, formality=${goals.formality}, domain=${goals.domain}, intent=${goals.intent}, language=${language}.`,
    "",
    "Focus on issues rules checkers miss:",
    '- "clarity": wordy phrases, passive voice where active is clearer, tangled syntax, vague phrasing',
    '- "engagement": weak/overused verbs, repetitive wording, bland phrasing',
    '- "delivery": tone mismatch against the writing goals, hedging ("just", "maybe", "I think"), overly blunt or overly apologetic phrasing, politeness',
    '- "correctness": context-sensitive word errors (e.g. affect/effect, form/from, there/their/they\'re, missing words) only when clearly wrong',
    "",
    "CRITICAL RULES:",
    "1. Copy `original` verbatim (exact substring, case-sensitive) from paragraph [P<p>]. Never paraphrase `original`.",
    "2. Keep spans focused on the specific phrase/clause that needs changing (not entire paragraphs unless needed). Never suggest changing `original` to the exact same string.",
    "3. Only flag genuine, high-value improvements (max 12 suggestions). If the text is already strong for the goals, return fewer or [].",
    "4. Always include 1-3 top tones in `tone`.",
    "",
    "Output schema:",
    "{",
    '  "suggestions": [',
    "    {",
    '      "p": 0,',
    '      "original": "exact substring from paragraph p",',
    '      "replacements": ["best replacement"],',
    '      "category": "clarity" | "engagement" | "delivery" | "correctness",',
    '      "title": "2-4 word title",',
    '      "message": "One concise sentence for the hover card.",',
    '      "explanation": "Optional 1-2 sentence deeper reason."',
    "    }",
    "  ],",
    '  "tone": [',
    '    { "label": "Confident", "emoji": "💪", "confidence": 0.85 }',
    "  ]",
    "}",
  ].join("\n");
}

export async function analyzeWithAI(params: {
  text: string;
  language?: LanguageOption;
  goals?: Goals;
  dictionary?: string[];
  signal?: AbortSignal;
  modelOverride?: string;
  skipCache?: boolean;
}): Promise<AiAnalysisResult> {
  const text = params.text;
  const language = params.language ?? "auto";
  const goals = { ...DEFAULT_GOALS, ...params.goals };
  const dictSet = new Set(
    (params.dictionary ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean),
  );

  if (text.trim().length < 8) {
    return {
      suggestions: [],
      tone: inferHeuristicTone(text),
      model: "none",
      fellBack: false,
    };
  }

  const cacheKey = sha256(
    `${language}:${JSON.stringify(goals)}:${params.modelOverride ?? "fast"}:${text}`,
  );
  if (!params.skipCache) {
    const cached = getAiCache(cacheKey);
    if (cached) {
      return {
        suggestions: cached.suggestions.filter(
          (s) => !isInDictionary(s.original, dictSet),
        ),
        tone: cached.tone,
        model: "cache",
        fellBack: false,
      };
    }
  }

  const paragraphs = splitParagraphs(text);
  if (paragraphs.length === 0) {
    return {
      suggestions: [],
      tone: inferHeuristicTone(text),
      model: "none",
      fellBack: false,
    };
  }

  // Cap prompt size for latency; prioritize up to first 14,000 chars of paragraphs
  const numberedLines: string[] = [];
  let charBudget = 14_000;
  for (const p of paragraphs) {
    if (charBudget <= 0) break;
    const chunk = p.text.slice(0, charBudget);
    numberedLines.push(`[P${p.index}] ${chunk}`);
    charBudget -= chunk.length;
  }

  const systemPrompt = buildCheckSystemPrompt(goals, language);
  const userPrompt = `Analyze this text:\n\n${numberedLines.join("\n\n")}`;

  const completion = await completeChat({
    quality: "fast",
    modelOverride: params.modelOverride,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.15,
    maxTokens: 1600,
    totalTimeoutMs: params.modelOverride ? 25_000 : 3800,
    signal: params.signal,
  });

  const parsed = extractJsonObject(completion.text);
  if (!parsed) {
    return {
      suggestions: [],
      tone: inferHeuristicTone(text),
      model: completion.model,
      fellBack: completion.fellBack,
    };
  }

  const validSuggestions: Suggestion[] = [];
  const seenSpans = new Set<string>();

  for (const raw of parsed.suggestions ?? []) {
    if (!raw || typeof raw.original !== "string" || raw.original.length === 0) {
      continue;
    }

    const category: Category = (CATEGORIES as readonly string[]).includes(
      raw.category ?? "",
    )
      ? (raw.category as Category)
      : "clarity";

    let resolved: { start: number; end: number } | null = null;

    // 1. Try explicit paragraph index `p` first (immune to emoji offset drift across prior paragraphs)
    if (
      typeof raw.p === "number" &&
      Number.isInteger(raw.p) &&
      raw.p >= 0 &&
      raw.p < paragraphs.length
    ) {
      const para = paragraphs[raw.p];
      const hintInPara =
        typeof raw.start === "number"
          ? raw.start >= para.start
            ? raw.start - para.start
            : raw.start
          : undefined;
      const inPara = resolveExactOffset(para.text, raw.original, hintInPara);
      if (inPara) {
        resolved = {
          start: para.start + inPara.start,
          end: para.start + inPara.end,
        };
      }
    }

    // 2. Fallback to resolving against full text
    if (!resolved) {
      resolved = resolveExactOffset(text, raw.original, raw.start, raw.end);
    }

    // Drop anything that does not match exact text slice
    if (
      !resolved ||
      text.slice(resolved.start, resolved.end) !== raw.original
    ) {
      continue;
    }

    const replacements = Array.isArray(raw.replacements)
      ? raw.replacements
          .filter((r): r is string => typeof r === "string" && r.length > 0)
          .filter((r) => r !== raw.original)
          .slice(0, 4)
      : [];

    if (replacements.length === 0 && !raw.message) {
      continue;
    }

    const spanKey = `${resolved.start}:${resolved.end}:${category}`;
    if (seenSpans.has(spanKey)) continue;
    seenSpans.add(spanKey);

    const title =
      typeof raw.title === "string" && raw.title.trim().length > 0
        ? raw.title.trim().slice(0, 60)
        : category === "clarity"
          ? "Clarity"
          : category === "engagement"
            ? "Word choice"
            : category === "delivery"
              ? "Tone & delivery"
              : "Grammar";

    const message =
      typeof raw.message === "string" && raw.message.trim().length > 0
        ? raw.message.trim()
        : `Consider revising "${raw.original}".`;

    const explanation =
      typeof raw.explanation === "string" && raw.explanation.trim().length > 0
        ? raw.explanation.trim()
        : undefined;

    validSuggestions.push({
      id: suggestionId(
        resolved.start,
        resolved.end,
        raw.original,
        replacements[0],
      ),
      start: resolved.start,
      end: resolved.end,
      original: raw.original,
      replacements,
      category,
      title,
      message,
      ...(explanation ? { explanation } : {}),
      source: "ai",
    });
  }

  const validTones: Tone[] = [];
  for (const t of parsed.tone ?? []) {
    if (!t || typeof t.label !== "string" || t.label.trim().length === 0) {
      continue;
    }
    const label = t.label.trim().slice(0, 30);
    const rawConf = typeof t.confidence === "number" ? t.confidence : 0.7;
    const confidence = Math.round(Math.max(0, Math.min(1, rawConf)) * 100) / 100;
    validTones.push({
      label,
      emoji: normalizeToneEmoji(label, t.emoji),
      confidence,
    });
  }

  const finalTones =
    validTones.length > 0 ? validTones.slice(0, 3) : inferHeuristicTone(text);

  if (!params.skipCache) {
    setAiCache(cacheKey, { suggestions: validSuggestions, tone: finalTones });
  }

  return {
    suggestions: validSuggestions.filter(
      (s) => !isInDictionary(s.original, dictSet),
    ),
    tone: finalTones,
    model: completion.model,
    fellBack: completion.fellBack,
  };
}
