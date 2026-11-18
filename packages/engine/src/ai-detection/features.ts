/**
 * Feature extraction for Quill's local AI-writing detector (v2).
 *
 * Every feature is transparent, deterministic, and unit-testable: it maps a
 * measurable surface property of the text onto a 0..1 "AI-likeness" value
 * plus a human-readable detail. The detector combines them with tuned
 * weights; this module never decides anything on its own.
 *
 * Design notes (why these features):
 * - Real writers vary sentence and clause length a lot ("burstiness"); model
 *   output is smooth and uniform.
 * - Model prose leans on connector openers, curated "fancy" vocabulary
 *   (delve/tapestry/pivotal), list-of-three cadence, em-dashes and hedges.
 * - Human text carries error noise (typos, double spaces, stray lowercase),
 *   contractions, slang, fragments, and concrete specifics.
 * Each feature must stay genre-aware: formal human writing can be clean, so
 * no single feature is allowed to dominate — the weights page in evals tune
 * the mix, and absence of noise alone is never enough for a "high" verdict.
 */

export type FeatureScore = {
  id: string;
  /** Human-readable short name shown in the evidence list. */
  label: string;
  /** 0..1 normalized AI-likeness of this feature (0 = human-like, 1 = AI-like). */
  value: number;
  /** One-line explanation of what was measured. */
  detail: string;
};

export type SentenceSpan = { start: number; end: number; text: string };

// ------------------------------------------------------------------ lexicons

export const CONNECTOR_OPENERS = [
  "furthermore", "moreover", "additionally", "in addition", "however",
  "nevertheless", "nonetheless", "consequently", "therefore", "thus",
  "in conclusion", "in summary", "to summarize", "overall", "firstly",
  "secondly", "thirdly", "finally", "on the other hand", "in contrast",
  "similarly", "likewise", "as a result", "it is important to note",
  "it should be noted", "it's worth noting", "notably", "importantly",
] as const;

export const AI_CLICHES = [
  "delve", "delving", "tapestry", "multifaceted", "pivotal", "robust",
  "harness", "unlock", "foster", "fosters a sense", "navigate the",
  "navigating the", "landscape of", "realm of", "embark on a journey",
  "embarking on", "testament to", "underscore", "underscores",
  "elevate", "streamline", "leverage", "game-changer", "cutting-edge",
  "state-of-the-art", "user-friendly", "ever-evolving", "fast-paced world",
  "in today's world", "in today's society", "in the ever-changing",
  "throughout history", "it is often said", "plays a crucial role",
  "plays a vital role", "serves as a", "a myriad of", "myriad",
  "when it comes to", "at the end of the day", "in the grand scheme",
  "holistic", "seamless", "seamlessly", "in essence", "ultimately",
  "the importance of", "cannot be overstated", "it is essential to",
  "we must remember", "one must", "shed light", "furthermore",
  "moreover", "additionally", "vibrant", "bustling", "nestled",
  "hidden gem", "must-visit", "look no further", "boasts",
  "blend of", "transformative", "empower", "embrace the",
  "at its core", "the beauty of", "a world where", "deep dive",
  "rich cultural", "it goes without saying", "more than just a",
  "a journey that", "an experience that", "offers a unique",
  "perfect for those", "whether you're a", "whether you are a",
] as const;

/** Stock phrases from model-written email/professional register. */
export const EMAIL_CLICHES = [
  "i hope this email finds you well",
  "i hope this message finds you well",
  "please don't hesitate to reach out",
  "don't hesitate to reach out",
  "i would be more than happy",
  "i am more than happy",
  "i appreciate your understanding",
  "thank you for your understanding",
  "thank you for taking the time",
  "i look forward to hearing from you",
  "looking forward to hearing from you",
  "warm regards", "sincerely appreciate",
  "i am writing to express",
  "please feel free to reach out",
  "i am excited about the opportunity",
  "thank you for considering my application",
  "if you have any questions or concerns",
  "if you have any further questions",
  "i wanted to follow up regarding",
  "i wanted to reach out regarding",
  "thank you in advance for your",
  "it was a pleasure speaking with you",
  "i am confident that my",
  "with my skills and experience",
] as const;

/** Contrast frames and rhetorical pivots models reach for. */
export const CONTRAST_FRAMES = [
  "isn't just about", "is not just about", "aren't just about",
  "it's not just a", "it is not just a", "not just a place",
  "think of it as", "that's where", "that is where",
  "imagine a", "picture this", "here's the kicker",
  "the key lies in", "the answer lies in", "the result is a",
  "what sets it apart", "what truly sets",
  "at the heart of", "the takeaway is", "the key takeaway",
] as const;

/** Punchy copy phrases from listicle/marketing register. */
export const PUNCH_PHRASES = [
  "pro tip", "the bottom line", "so why wait",
  "your future self will thank you", "remember:",
  "in a world where", "here's the thing",
  "the verdict", "the result?",
  "ready to", "let's dive in", "let's explore",
  "buckle up", "first things first",
] as const;

export const HEDGES = [
  "perhaps", "possibly", "arguably", "generally", "typically", "often",
  "usually", "may", "might", "could", "seems", "appears", "suggests",
  "tends to", "in some cases", "to some extent", "relatively", "somewhat",
  "it can be argued", "it could be", "worth considering",
] as const;

export const CONTRACTIONS = [
  "don't", "doesn't", "didn't", "can't", "won't", "isn't", "aren't",
  "wasn't", "weren't", "haven't", "hasn't", "hadn't", "shouldn't",
  "wouldn't", "couldn't", "it's", "that's", "there's", "here's",
  "i'm", "you're", "we're", "they're", "i've", "we've", "you've",
  "they've", "i'd", "we'd", "you'd", "they'd", "i'll", "we'll",
  "you'll", "they'll", "let's", "ain't", "gonna", "wanna", "gotta",
] as const;

export const INFORMAL_MARKERS = [
  "gonna", "wanna", "gotta", "yeah", "yep", "nope", "lol", "lmao",
  "idk", "tbh", "imo", "thx", "btw", "smh", "haha", "omg", "ngl",
  "u", "ur", "pls", "plz", "ok", "okay okay", "hmm", "eh",
] as const;

export const COMMON_TYPOS = [
  "teh", "recieve", "definately", "seperate", "occured", "alot",
  "wich", "thier", "adn", "becuase", "wierd", "untill", "recieved",
  "adress", "tommorow", "tomorow", "untill", "goverment", "enviroment",
  "accross", "beleive", "calender", "publically", "truely",
] as const;

/** Generic-abstraction phrasing that avoids committing to specifics. */
export const ABSTRACT_GENERICS = [
  "many people", "some people", "most people", "some might say",
  "some would argue", "it is widely believed", "it is commonly",
  "society as a whole", "throughout the world", "in recent years",
  "in this day and age", "a variety of", "a wide range of",
  "numerous benefits", "several advantages", "various factors",
  "a significant role", "an important role", "plays a role",
  "can be seen", "can be observed", "it can be", "one could argue",
] as const;

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "of", "to", "in", "on", "for",
  "with", "as", "by", "at", "from", "is", "are", "was", "were", "be",
  "been", "it", "its", "this", "that", "these", "those", "i", "you",
  "he", "she", "we", "they", "their", "our", "your", "my", "not",
  "also", "can", "will", "would", "should", "may", "might", "do", "does",
  "did", "has", "have", "had", "there", "here", "which", "who", "whom",
  "what", "when", "where", "how", "why", "if", "then", "than", "so",
]);

// ------------------------------------------------------------------ helpers

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F0FF}]/u;

export function normalizeApostrophes(text: string): string {
  return text.replace(/[\u2018\u2019\u201B]/g, "'");
}

export function wordsOf(text: string): string[] {
  return text.match(/[\p{L}\p{N}]+(?:['][\p{L}\p{N}]+)?/gu) ?? [];
}

/** Sentences with their character spans in the (normalized) source text. */
export function sentencesWithSpans(text: string): SentenceSpan[] {
  const out: SentenceSpan[] = [];
  const re = /[^.!?]+(?:[.!?]+|\s*$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0];
    const trimmedStart = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (!trimmed || !wordsOf(trimmed).length) continue;
    out.push({
      start: m.index + trimmedStart,
      end: m.index + trimmedStart + trimmed.length,
      text: trimmed,
    });
  }
  return out;
}

/** Paragraph spans (split on blank lines; single newlines do not break one). */
export function paragraphsOf(text: string): string[] {
  return text
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter((p) => wordsOf(p).length > 0);
}

function countPhrases(haystack: string, phrases: readonly string[]): number {
  let total = 0;
  for (const phrase of phrases) {
    const escaped = phrase.replace(/[.*+?^${}()[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu");
    total += (haystack.match(re) ?? []).length;
  }
  return total;
}

function clamp(v: number, min = 0, max = 1): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/** Coefficient of variation; null when not computable. */
export function cv(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean <= 0) return null;
  const variance = values.reduce((sum, n) => sum + (n - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance) / mean;
}

function lowerFirst(s: string): string {
  return s.replace(/\p{Lu}/gu, (ch) => ch.toLowerCase());
}

// ------------------------------------------------------------------ feature context

export type FeatureContext = {
  text: string;
  lower: string;
  words: string[];
  wordCount: number;
  sentences: SentenceSpan[];
  sentenceCount: number;
  sentenceWordCounts: number[];
};

export function buildFeatureContext(text: string): FeatureContext {
  const normalized = normalizeApostrophes(text);
  const words = wordsOf(normalized);
  const sentences = sentencesWithSpans(normalized);
  return {
    text: normalized,
    lower: lowerFirst(normalized),
    words,
    wordCount: words.length,
    sentences,
    sentenceCount: Math.max(1, sentences.length),
    sentenceWordCounts: sentences.map((s) => wordsOf(s.text).length).filter((n) => n > 0),
  };
}

const f = (id: string, label: string, value: number, detail: string): FeatureScore | null =>
  value <= 0.03 ? null : { id, label, value: Math.round(value * 100) / 100, detail };

// ------------------------------------------------------------------ features

/** 1. Sentence-length uniformity (low variation = model-like smoothness).
 * Careful expository prose sits at CV 0.3-0.45; only extreme smoothness
 * (CV < 0.34) over a decent sample counts as a signal. */
export function uniformSentences(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceWordCounts.length < 6 || ctx.wordCount < 90) return null;
  const value = cv(ctx.sentenceWordCounts);
  if (value === null) return null;
  const ai = clamp((0.34 - value) / 0.24);
  if (ai <= 0.03) return null;
  return f(
    "uniform-sentences",
    "Uniform sentence length",
    ai,
    `Sentence lengths are tightly clustered (variation ${Math.round(value * 100) / 100} across ${ctx.sentenceWordCounts.length} sentences) — model output tends to be smoother.`,
  );
}

/** 1b. High burstiness: strong human marker, returns the *human-ness* 0..1. */
export function burstiness(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceWordCounts.length < 4) return null;
  const value = cv(ctx.sentenceWordCounts);
  if (value === null) return null;
  const human = clamp((value - 0.55) / 0.45);
  if (human <= 0) return null;
  return f(
    "burstiness",
    "Varied sentence rhythm",
    human,
    `Sentence lengths vary a lot (variation ${Math.round(value * 100) / 100}) — real writers mix short and long sentences.`,
  );
}

/** 2. Paragraph-length uniformity. */
export function uniformParagraphs(ctx: FeatureContext): FeatureScore | null {
  const paras = paragraphsOf(ctx.text);
  if (paras.length < 3) return null;
  const perPara = paras.map((p) => sentencesWithSpans(p).length);
  if (perPara.some((n) => n === 0)) return null;
  const value = cv(perPara);
  if (value === null) return null;
  const ai = clamp((0.35 - value) / 0.3);
  if (ai <= 0) return null;
  return f(
    "uniform-paragraphs",
    "Uniform paragraph shape",
    ai,
    `All ${paras.length} paragraphs have a near-identical number of sentences.`,
  );
}

/** 3. Connector-opener rate (Furthermore, Moreover, In conclusion, ...). */
export function connectorOpeners(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceCount < 3) return null;
  let hits = 0;
  for (const s of ctx.sentences) {
    const first = lowerFirst(s.text).match(/^[\p{L}' ]+/u)?.[0]?.trim() ?? "";
    if (CONNECTOR_OPENERS.some((c) => first === c || first === `${c},`)) hits++;
  }
  const ratio = hits / ctx.sentenceCount;
  const ai = clamp(ratio / 0.3);
  if (ai <= 0) return null;
  return f(
    "connector-openers",
    "Formulaic openers",
    ai,
    `${hits} of ${ctx.sentenceCount} sentences open with a stock connector (e.g. “Furthermore”, “In conclusion”).`,
  );
}

/** 4. AI-cliché vocabulary density per 100 words. */
export function aiCliches(ctx: FeatureContext): FeatureScore | null {
  const hits = countPhrases(ctx.lower, AI_CLICHES);
  if (hits === 0) return null;
  const density = (hits / Math.max(1, ctx.wordCount)) * 100;
  const ai = clamp(density / 1.6);
  return f(
    "ai-cliches",
    "Model-favourite vocabulary",
    ai,
    `${hits} overused AI phrase(s) like “delve”, “pivotal” or “in today’s world” per 100 words.`,
  );
}

/** 5. List-of-three cadence and “not only … but alone”. A single hit in a
 * short text proves nothing; fire from a real rate over enough sentences. */
export function triadCadence(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceCount < 6) return null;
  let hits = 0;
  for (const s of ctx.sentences) {
    if (/[\p{L}'-]+, [\p{L}'-]+, and /u.test(s.text)) hits++;
    if (/\bnot only\b[^.!?]{2,60}\bbut also\b/iu.test(s.text)) hits++;
    if (/\bfrom\b[^.!?]{2,40}\bto\b[^.!?]{2,40}\bto\b/iu.test(s.text)) hits++;
  }
  const ratio = hits / ctx.sentenceCount;
  const ai = clamp((ratio - 0.15) / 0.25);
  if (ai <= 0.03) return null;
  return f(
    "triad-cadence",
    "Neat three-part cadence",
    ai,
    `${hits} sentence(s) use a tidy “X, Y, and Z” or “not only … but also” rhythm models favour.`,
  );
}

/** 6. Typed em/en dashes (— –) per 1000 characters. Some humans do type
 * them, so this only ever supports other evidence, never leads. */
export function emDashDensity(ctx: FeatureContext): FeatureScore | null {
  const dashes = (ctx.text.match(/[—–]/g) ?? []).length;
  if (dashes < 2) return null;
  const density = (dashes / Math.max(1, ctx.text.length)) * 1000;
  const ai = clamp((density - 1.2) / 2.0);
  if (ai <= 0.03) return null;
  return f(
    "em-dashes",
    "Em-dash habit",
    ai,
    `${dashes} em-dashes — models reach for them far more often than typists.`,
  );
}

/** 7. Impersonal immaculate register: clean, formal AND no first person, over
 * a real sample. Boilerplate impersonal prose is model territory; careful
 * first-person academic writing must never trip this. */
export function impersonalImmaculate(ctx: FeatureContext): FeatureScore | null {
  if (ctx.wordCount < 80) return null;
  const contractions = countPhrases(ctx.lower, CONTRACTIONS);
  const informal = countPhrases(ctx.lower, INFORMAL_MARKERS) + (ctx.text.match(EMOJI_RE) ?? []).length;
  const typos = countPhrases(ctx.lower, COMMON_TYPOS);
  const firstPerson = /\b(i|we|my|our|me|us)\b/i.test(ctx.text);
  if (contractions + informal + typos > 0 || firstPerson) return null;
  const ai = 0.5;
  return f(
    "impersonal-immaculate",
    "Impersonal, immaculate register",
    ai,
    "No contractions, no typos, no slang, and not a single first-person pronoun — spotless third-person prose.",
  );
}

/** 7b. Model-written email/professional stock phrases. */
export function emailCliches(ctx: FeatureContext): FeatureScore | null {
  const hits = countPhrases(ctx.lower, EMAIL_CLICHES);
  if (hits === 0) return null;
  const ai = clamp(hits / 2);
  return f(
    "email-cliches",
    "Stock email phrases",
    ai,
    `${hits} boilerplate phrase(s) like “I hope this email finds you well” or “please don’t hesitate”.`,
  );
}

/** 7c. Contrast frames and rhetorical pivots. */
export function contrastFrames(ctx: FeatureContext): FeatureScore | null {
  const hits = countPhrases(ctx.lower, CONTRAST_FRAMES);
  if (hits === 0) return null;
  const ai = clamp(0.4 + hits * 0.3);
  return f(
    "contrast-frames",
    "Rhetorical contrast frames",
    ai,
    `${hits} pivot phrase(s) like “isn’t just about…” or “what sets it apart”.`,
  );
}

/** 7d. Listicle/marketing punch phrases. */
export function punchPhrases(ctx: FeatureContext): FeatureScore | null {
  const hits = countPhrases(ctx.lower, PUNCH_PHRASES);
  if (hits === 0) return null;
  const ai = clamp(0.4 + hits * 0.3);
  return f(
    "punch-phrases",
    "Copywriting punch",
    ai,
    `${hits} punchy copy phrase(s) (“Pro tip”, “the bottom line”, “So why wait”).`,
  );
}

/** 7e. Ceremonial punctuation stack: models announce with colons AND join
 * with semicolons in the same text; careful humans rarely stack both. */
export function colonSemicolons(ctx: FeatureContext): FeatureScore | null {
  const per100 = (n: number) => (n / Math.max(1, ctx.wordCount)) * 100;
  const colons = per100((ctx.text.match(/:/g) ?? []).length);
  const semis = per100((ctx.text.match(/;/g) ?? []).length);
  if (colons < 1.2 || semis < 0.9) return null;
  const ai = clamp(0.3 + (colons - 1.2) / 1.5 * 0.35 + (semis - 0.9) / 1.2 * 0.35);
  return f(
    "colon-density",
    "Ceremonial punctuation",
    ai,
    `Colons and semicolons per 100 words: ${Math.round(colons * 10) / 10}/${Math.round(semis * 10) / 10} — models punctuate more ceremoniously than people.`,
  );
}

/** 8. Hedging density per sentence. Cautious academic prose hedges too —
 * fire only on a dense rate. */
export function hedgeDensity(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceCount < 5) return null;
  const hedges = countPhrases(ctx.lower, HEDGES);
  const ratio = hedges / ctx.sentenceCount;
  const ai = clamp((ratio - 0.25) / 0.35);
  if (ai <= 0.03) return null;
  return f(
    "hedging",
    "Dense hedging",
    ai,
    `${hedges} cautious qualifier(s) (perhaps, might, generally) across ${ctx.sentenceCount} sentences.`,
  );
}

/** 9. Abstract generic claims instead of specifics. */
export function abstractGenerics(ctx: FeatureContext): FeatureScore | null {
  const hits = countPhrases(ctx.lower, ABSTRACT_GENERICS);
  if (hits === 0) return null;
  const density = (hits / Math.max(1, ctx.sentenceCount));
  const ai = clamp((density - 0.1) / 0.5);
  if (ai <= 0) return null;
  return f(
    "abstract-generics",
    "Generic abstractions",
    ai,
    `${hits} vague claim(s) like “many people” or “plays a role” instead of concrete detail.`,
  );
}

/** 10. Repeated sentence openers. */
export function openerRepetition(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceCount < 5) return null;
  const counts = new Map<string, number>();
  for (const s of ctx.sentences) {
    const first = lowerFirst(wordsOf(s.text)[0] ?? "");
    if (!first || STOPWORDS.has(first)) continue;
    counts.set(first, (counts.get(first) ?? 0) + 1);
  }
  let repeats = 0;
  for (const n of counts.values()) if (n >= 3) repeats += n;
  const ratio = repeats / ctx.sentenceCount;
  const ai = clamp((ratio - 0.1) / 0.35);
  if (ai <= 0) return null;
  return f(
    "opener-repetition",
    "Repetitive openers",
    ai,
    `${repeats} sentences start with the same word(s).`,
  );
}

/** 11. Clause-structure uniformity (commas per sentence). */
export function clauseUniformity(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceCount < 5) return null;
  const commas = ctx.sentences.map((s) => (s.text.match(/,/g) ?? []).length);
  const value = cv(commas);
  if (value === null) return null;
  const ai = clamp((0.5 - value) / 0.35);
  if (ai <= 0) return null;
  return f(
    "clause-uniformity",
    "Uniform clause structure",
    ai,
    `Every sentence has a near-identical comma/clause pattern (variation ${Math.round(value * 100) / 100}).`,
  );
}

/** 12. Content 4-grams reused across sentences. */
export function phraseRepetition(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceCount < 5) return null;
  const seen = new Map<string, number>();
  for (const s of ctx.sentences) {
    const words = wordsOf(lowerFirst(s.text));
    const content = words.map((w) => (STOPWORDS.has(w) ? "_" : w));
    const grams = new Set<string>();
    for (let i = 0; i + 4 <= content.length; i++) {
      const g = content.slice(i, i + 4).join(" ");
      if (g.includes("_")) continue;
      grams.add(g);
    }
    for (const g of grams) seen.set(g, (seen.get(g) ?? 0) + 1);
  }
  let repeated = 0;
  for (const n of seen.values()) if (n >= 3) repeated++;
  const ai = clamp(repeated / 2.5);
  if (ai <= 0) return null;
  return f(
    "phrase-repetition",
    "Recycled phrasing",
    ai,
    `${repeated} distinctive phrase(s) appear in three or more sentences.`,
  );
}

/** 13. Contractions (human marker). */
export function contractionsFeature(ctx: FeatureContext): FeatureScore | null {
  const hits = countPhrases(ctx.lower, CONTRACTIONS);
  if (hits === 0) return null;
  const human = clamp(hits / 4);
  return f(
    "contractions",
    "Contractions",
    human,
    `${hits} contraction(s) (don’t, it’s, we’re) — natural human voice.`,
  );
}

/** 14. Typos and surface noise (human marker). */
export function typosFeature(ctx: FeatureContext): FeatureScore | null {
  let noise = countPhrases(ctx.lower, COMMON_TYPOS);
  // Lone lowercase "i" (but not inside "i.e." / "e.g." contractions of usage).
  noise += (ctx.lower.match(/(?<![\p{L}'’.])i(?![\p{L}’.0-9])/gu) ?? []).length;
  noise += (ctx.text.match(/(?<=[.!?]\s{0,2})[a-z]/g) ?? []).length; // lowercase sentence start
  noise += (ctx.text.match(/\S {2,}\S/g) ?? []).length; // double spaces
  noise += (ctx.text.match(/\b(\p{L}+) \1\b/giu) ?? []).length; // doubled words
  if (noise === 0) return null;
  const human = clamp(noise / 3);
  return f(
    "typos",
    "Human surface noise",
    human,
    `${noise} small irregularit${noise === 1 ? "y" : "ies"} (typo, stray lowercase, double space).`,
  );
}

/** 15. Slang, emoji, very casual register (human marker). */
export function slangFeature(ctx: FeatureContext): FeatureScore | null {
  let hits = countPhrases(ctx.lower, INFORMAL_MARKERS);
  hits += (ctx.text.match(EMOJI_RE) ?? []).length;
  if (hits === 0) return null;
  const human = clamp(hits / 2.5);
  return f(
    "slang",
    "Slang or emoji",
    human,
    `${hits} informal marker(s) (gonna, tbh, 😂) — people talk like this, models rarely do.`,
  );
}

/** 16. Very short sentences mixed in (fragments, asides — human rhythm). */
export function fragmentsFeature(ctx: FeatureContext): FeatureScore | null {
  if (ctx.sentenceWordCounts.length < 4) return null;
  const short = ctx.sentenceWordCounts.filter((n) => n > 0 && n <= 4).length;
  const long = ctx.sentenceWordCounts.filter((n) => n >= 18).length;
  if (short === 0 || long === 0) return null;
  const human = clamp(short / 2);
  return f(
    "fragments",
    "Short sentences among long",
    human,
    `${short} very short sentence(s) mixed with ${long} long one(s) — uneven, human rhythm.`,
  );
}

export const AI_DIRECTION_FEATURES = [
  uniformSentences, uniformParagraphs, connectorOpeners, aiCliches,
  emailCliches, contrastFrames, punchPhrases, colonSemicolons,
  triadCadence, emDashDensity, impersonalImmaculate, hedgeDensity,
  abstractGenerics, openerRepetition, clauseUniformity, phraseRepetition,
] as const;

export const HUMAN_DIRECTION_FEATURES = [
  burstiness, contractionsFeature, typosFeature, slangFeature,
  fragmentsFeature,
] as const;
