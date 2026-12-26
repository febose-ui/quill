import { DEFAULT_GOALS, CATEGORIES } from "../types.js";
import type {
  Category,
  Goals,
  LanguageOption,
  Suggestion,
  Tone,
} from "../types.js";
import { sha256, suggestionId } from "../utils/hash.js";
import { dropProtected, findProtectedSpans } from "../utils/protected-spans.js";
import {
  countWords,
  isInDictionary,
  resolveExactOffset,
  splitParagraphs,
} from "../utils/text.js";
import { completeChat } from "./client.js";
import { buildGenrePromptSection } from "./prompts.js";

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

/** Every complete `{...}` directly inside the array that opens at `from`. */
function completeObjects(text: string, from: number): string[] {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = from; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === "\\") i++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{" && depth++ === 0) start = i;
    else if (char === "}" && --depth === 0) objects.push(text.slice(start, i + 1));
    else if (char === "]" && depth === 0) break;
  }
  return objects;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Read the model's reply. A reply cut off by the token limit, or with one
 * malformed entry, still yields the suggestions that arrived whole.
 */
export function parseAiPayload(raw: string): RawAiPayload | null {
  const first = raw.indexOf("{");
  if (first === -1) return null;
  const whole = parseJson(raw.slice(first, raw.lastIndexOf("}") + 1));
  if (whole && typeof whole === "object") {
    const { suggestions, tone } = whole as RawAiPayload;
    return {
      suggestions: Array.isArray(suggestions) ? suggestions : [],
      tone: Array.isArray(tone) ? tone : [],
    };
  }

  const list = /"suggestions"\s*:\s*\[/.exec(raw);
  if (!list) return null;
  const suggestions = completeObjects(raw, list.index + list[0].length)
    .map(parseJson)
    .filter((entry): entry is RawAiSuggestion => entry !== undefined);
  return { suggestions, tone: [] };
}

export function inferHeuristicTone(text: string): Tone[] {
  const lower = text.toLowerCase();
  const hasExclamation = text.includes("!");
  const hasPleaseThanks = /\b(please|thank you|thanks|appreciate|grateful|happy to)\b/i.test(lower);
  const hasFormal = /\b(regarding|therefore|however|furthermore|sincerely|hereby|pursuant)\b/i.test(lower);
  const hasHedging = /\b(just|maybe|kind of|sort of|i think|perhaps)\b/i.test(lower);
  const hasApologetic = /\b(sorry|apologize|apologise|unfortunately)\b/i.test(lower);
  const hasUrgentDirect = /\b(immediately|asap|urgent|critical|blocked|blocking)\b/i.test(lower);
  const hasAnalytical = /\b(data|evidence|analysis|metrics|latency|benchmark|suggests|indicates)\b/i.test(lower);
  const hasConfident = /\b(confident|committed|delivered|achieved|scaled|proven|will)\b/i.test(lower);

  const tones: Tone[] = [];
  if (hasPleaseThanks) {
    tones.push({ label: "Friendly", emoji: "😊", confidence: 0.74 });
  }
  if (hasFormal) {
    tones.push({ label: "Formal", emoji: "🎩", confidence: 0.76 });
  }
  if (hasAnalytical) {
    tones.push({ label: "Analytical", emoji: "🔍", confidence: 0.72 });
  }
  if (hasConfident && !hasHedging) {
    tones.push({ label: "Confident", emoji: "💪", confidence: 0.73 });
  }
  if (hasUrgentDirect) {
    tones.push({ label: "Direct", emoji: "🎯", confidence: 0.71 });
  }
  if (hasApologetic) {
    tones.push({ label: "Apologetic", emoji: "🙇", confidence: 0.68 });
  }
  if (hasExclamation && tones.length < 3) {
    tones.push({ label: "Enthusiastic", emoji: "🌟", confidence: 0.65 });
  }
  if (hasHedging && !hasFormal && tones.length < 2) {
    tones.push({ label: "Tentative", emoji: "🤔", confidence: 0.62 });
  }
  if (tones.length === 0) {
    tones.push({ label: "Informative", emoji: "📘", confidence: 0.68 });
  }
  return tones.slice(0, 3);
}

const aiCache = new Map<string, { suggestions: Suggestion[]; tone: Tone[] }>();
const AI_CACHE_MAX = 250;

/**
 * Drop AI suggestions that fall inside quoted material, reference lists or
 * mentioned-as-word tokens. Exported so the composition is directly testable.
 */
/**
 * The its/it's class is owned deterministically (ITS_CONTRACTION_CONTEXT,
 * precision-first curated contexts). The model layer misjudges possessive
 * "Its legs were strong" as a contraction error often enough that its
 * suggestions in this class are dropped wholesale.
 */
export function isItsItSSuggestion(original: string, replacements: string[]): boolean {
  if (!/^(?:its|it's)$/i.test(original)) return false;
  const other = original.toLowerCase() === "its" ? "it's" : "its";
  return replacements.every((r) => r.toLowerCase() === other);
}

export function filterProtectedAiSuggestions(
  suggestions: Suggestion[],
  text: string,
): Suggestion[] {
  return dropProtected(suggestions, findProtectedSpans(text));
}

/** Convenience for tests/diagnostics: the protected spans of a text. */
export function filterSuggestionsInProtectedSpans(text: string) {
  return findProtectedSpans(text);
}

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

/**
 * True when putting `replacement` in place would write a neighbouring word
 * twice: "your" -> "you're building" in "Is this your building?".
 */
function doublesNeighbour(
  text: string,
  { start, end }: { start: number; end: number },
  replacement: string,
): boolean {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? [];
  const next = words(replacement);
  if (next.length < 2) return false;
  const original = words(text.slice(start, end));
  const before = /([\p{L}\p{N}'’]+)\s+$/u.exec(text.slice(Math.max(0, start - 60), start))?.[1];
  const after = /^\s+([\p{L}\p{N}'’]+)/u.exec(text.slice(end, end + 60))?.[1];
  return (
    (next[0] === before?.toLowerCase() && original[0] !== next[0]) ||
    (next.at(-1) === after?.toLowerCase() && original.at(-1) !== next.at(-1))
  );
}

export function buildCheckSystemPrompt(
  goals: Goals,
  language: LanguageOption,
): string {
  return [
    "You are Quill, a high-precision writing assistant.",
    "Analyze the numbered paragraphs [P0], [P1], ... and return ONLY valid JSON (no markdown fences, no commentary).",
    "",
    `Goals: audience=${goals.audience}, formality=${goals.formality}, domain=${goals.domain}, intent=${goals.intent}, language=${language}.`,
    "",
    "Categories to check (only flag clear, high-value issues):",
    '- "clarity": bloated filler ("in order to"->"to", "due to the fact that"->"because", "at this point in time"->"now", "in the event that"->"if", "with regards to"->"about", "prior to"->"before", "utilize"->"use"), redundant phrasing ("revert back", "The reason why ... is because"), or awkward passive voice.',
    '- "engagement": weak verb phrases ("did a review of"->"reviewed", "do an investigation into"->"investigate", "was responsible for managing"->"managed", "did various tasks", "looked at"->"examined", "made"->"built"), vague intensifiers ("very good", "very important", "really great", "really bad"), repetitive words, or clichés ("think outside the box", "touch base and circle back").',
    '- "delivery": excessive hedging ("just maybe", "maybe we might possibly", "I think I might be", "I\'m sorry to bother you"), hostile/blunt demands ("Rewrite it.", "Send me ... immediately.", "Why haven\'t you..."), or stark register mismatch ("Yo guys", "Super stoked", "totally awesome" when formality=formal).',
    '- "correctness": context-dependent errors (affect/effect, their/there/they\'re, weather/whether, its/it\'s, your/you\'re, loose/lose, principle/principal, subject-verb agreement, comma splices).',
    "",
    "PRECISION RULES:",
    "1. If a text is already clear, grammatical, and appropriate for the goals, return \"suggestions\": []. Never invent nitpicks on clean prose.",
    "2. Respect the requested language variant: if language=en-GB, accept British spellings (apologise, colour, organise); if language=en-US, accept American spellings.",
    "3. Do NOT flag normal greetings or sign-offs (e.g. \"Hi team,\", \"Hello Elena,\", \"Dear Mr. Patel,\") unless genuinely unprofessional for the goal.",
    "4. Copy `original` verbatim (exact case-sensitive substring) from paragraph [P<p>]. Keep spans tight (only the phrase to change).",
    "5. Max 6 high-confidence suggestions. Return `tone`: []; tone is computed locally.",
    "6. Copy the SMALLEST possible `original` span: only the single word or short phrase to change. Never flag a whole clause, an entire sentence, or surrounding words that are already correct (e.g. flag 'your' not 'your building'; 'literally' not 'literally changed').",
    "7. Never flag: proper nouns, names, product/brand terms, technical or domain jargon (e.g. qubits, decohere, baseload, mutex), emojis, hashtags, URLs, code, or deliberately casual style. If a short text is already correct, return \"suggestions\": [].",
    "8. Be conservative: only flag a change you are certain improves the text. When unsure, return \"suggestions\": []. A false alarm is worse than a missed stylistic tweak.",
    "9. Never flag a single ordinary word just because a different word could also work. Do NOT flag common words such as 'so', 'just', 'models', 'reading', 'super', 'really' (when used correctly), capitalized day names, or common words repeated in normal prose. A repeated ordinary noun or a word capitalised only because it starts a sentence is NOT an error.",
    "10. Do NOT flag slang, lowercase styling, emojis or casual enthusiasm in tweets and Slack messages unless there is an unambiguous error (a clear typo, wrong word or broken grammar). Leave already-correct casual text alone.",
    "11. When a sentence already contains a clear mistake, return ONLY that clear mistake. Do not add optional stylistic rewrites of otherwise fine phrases (e.g. leave 'possibly', 'made some improvements to', 'makes the argument that' alone unless they are the actual error). Each extra optional flag is a false positive.",
    "",
    'Boundary examples from independent tuning: "It was chilly, we were unprepared." -> original "chilly, we", replacement "chilly; we", correctness. In formal prose, "Although the measurements were repeated." is a dependent-clause fragment: flag it and request a main clause without inventing facts. "Ready when you are!" and "gonna make tea, back in ten" are valid casual fragments; leave them alone. For a boundary error, the smallest repair span may include words on both sides of the boundary. Never change a verb\'s tense without time evidence in the text itself: bare simple present such as "I receive the letter." or "I receive your email." is correct as written; flag tense only when the sentence contains its own past-time marker or a real inconsistency (e.g. "Yesterday I receive your email.", "She has wrote three reports this week.").',
    "JSON schema:",
    '{"suggestions":[{"p":0,"original":"exact substring","replacements":["better"],"category":"clarity|engagement|delivery|correctness","title":"2-4 words","message":"One short sentence."}],"tone":[]}',
    buildGenrePromptSection(goals),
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
  totalTimeoutMs?: number;
}): Promise<AiAnalysisResult> {
  const text = params.text;
  const language = params.language ?? "auto";
  const goals = { ...DEFAULT_GOALS, ...params.goals };
  const dictSet = new Set(
    (params.dictionary ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean),
  );

  if (text.trim().length < 8 || countWords(text) < 3) {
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
    // Half a sentence reads as a fragment, so stop at the last whole one.
    const chunk =
      p.text.length <= charBudget
        ? p.text
        : (/^.*[.!?](?=\s)/su.exec(p.text.slice(0, charBudget))?.[0] ?? "");
    if (!chunk) break;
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
    maxTokens: params.modelOverride?.includes("xhigh") ? 4096 : 1000,
    // The check is not a keystroke path: wait for the primary model's first
    // token (the 2s interactive /rewrite deadline caused silent fallback to
    // the weaker model on any warm-up hiccup — the measured run-to-run
    // recall variance), and leave the fallback room inside the total budget.
    ttftTimeoutMs: params.modelOverride ? 12_000 : 4_000,
    totalTimeoutMs: params.totalTimeoutMs ?? (params.modelOverride ? 35_000 : 12_000),
    keepPartial: true,
    signal: params.signal,
  });

  const parsed = parseAiPayload(completion.text);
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

    const span = resolved;
    const replacements = Array.isArray(raw.replacements)
      ? raw.replacements
          .filter((r): r is string => typeof r === "string" && r.length > 0)
          .filter((r) => r !== raw.original)
          .filter((r) => !doublesNeighbour(text, span, r))
          .slice(0, 4)
      : [];

    const offered = Array.isArray(raw.replacements) && raw.replacements.length > 0;
    if (replacements.length === 0 && (offered || !raw.message)) {
      continue;
    }

    // The its/it's class is deterministic-only (precision-first); the model
    // layer is dropped here (see isItsItSSuggestion).
    if (isItsItSSuggestion(raw.original, replacements)) continue;
    // The subjunctive ("If I were you…") is correct English; the model layer
    // misreads it as an agreement error.
    if (
      /^were$/i.test(raw.original) &&
      /(?:^|[.!?\n]\s*|,\s*)if\s+(?:i|he|she|it|we|they)\s+$/i.test(
        text.slice(Math.max(0, resolved.start - 16), resolved.start),
      )
    ) {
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

  // Quoted material, reference lists and mentioned-as-word tokens are copied
  // text: never correct them, even if a model suggests it.
  const allowedSuggestions = filterProtectedAiSuggestions(validSuggestions, text);

  if (!params.skipCache && !completion.timedOut) {
    setAiCache(cacheKey, { suggestions: allowedSuggestions, tone: finalTones });
  }

  return {
    suggestions: allowedSuggestions.filter(
      (s) => !isInDictionary(s.original, dictSet),
    ),
    tone: finalTones,
    model: completion.model,
    fellBack: completion.fellBack,
  };
}
