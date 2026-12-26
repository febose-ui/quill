/**
 * Deterministic text statistics for the Flesch family of readability formulas.
 *
 * Everything in this module is pure, local string processing. There are no
 * models, dictionaries loaded over the network, or side effects.
 */

/** Sentence, word and syllable counts for a piece of text. */
export interface SentenceStats {
  /** Number of sentences (at least 1 whenever the text contains a word). */
  sentences: number;
  /** Number of words (alphabetic tokens). */
  words: number;
  /** Total syllables across every word. */
  syllables: number;
}

/** A sentence located inside the original text. Offsets are absolute. */
export interface SentenceSpan {
  /** Exact substring of the source text for this sentence. */
  text: string;
  /** Absolute, 0-based, inclusive start offset. */
  start: number;
  /** Absolute, 0-based, exclusive end offset. */
  end: number;
}

/**
 * Words ending in one of these tokens do not end a sentence when followed by
 * a dot (e.g. "Mr. Smith"). Kept intentionally small and common.
 */
const ABBREVIATIONS: ReadonlySet<string> = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'cf',
  'fig',
  'no',
  'inc',
  'ltd',
  'co',
  'dept',
  'approx',
  'est',
  'min',
  'max',
  'hr',
  'hrs',
  'sec',
  'secs',
  'ft',
  'in',
  'eg',
  'ie',
  'am',
  'pm',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  // Compact forms of dotted abbreviations/initialisms ("U.S.A." -> "usa").
  'usa',
  'uk',
  'phd',
]);

/** True for a dotted initialism such as "U.S.A" or "U.K" (no trailing dot). */
function isDottedInitialism(token: string): boolean {
  const parts = token.split('.');
  return parts.length > 1 && parts.every((part) => /^[A-Za-z]$/.test(part));
}

/** Unicode-aware word tokens, allowing internal apostrophes (BUGS... 6). */
const WORD_PATTERN = /[\p{L}]+(?:['’][\p{L}]+)*/gu;

/** Vowels used by the syllable heuristic (including a non-initial `y`). */
const VOWELS: ReadonlySet<string> = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

/** Common contractions whose syllable count the generic heuristic misses. */
const CONTRACTIONS: Readonly<Record<string, number>> = {
  "can't": 2,
  cannot: 2,
  "don't": 2,
  "won't": 2,
  "isn't": 2,
  "aren't": 2,
  "wasn't": 2,
  "weren't": 2,
  "hasn't": 2,
  "haven't": 2,
  "hadn't": 2,
  "doesn't": 2,
  "didn't": 2,
  "couldn't": 2,
  "wouldn't": 2,
  "shouldn't": 2,
  "it's": 2,
  "that's": 2,
  "there's": 2,
  "here's": 2,
  "what's": 2,
  "let's": 2,
  "he's": 2,
  "she's": 2,
  "you're": 2,
  "we're": 2,
  "they're": 2,
  "i'm": 2,
  "i've": 2,
  "i'd": 2,
  "i'll": 2,
  "you've": 2,
  "we've": 2,
  "they've": 2,
  "we'd": 2,
  "they'd": 2,
  "you'd": 2,
};

/**
 * Hand-corrected syllable counts for frequent words where the vowel-group
 * heuristic is unreliable. This keeps the Flesch scores close to the values a
 * human reader would assign without pulling in a dictionary or model.
 */
const SYLLABLE_EXCEPTIONS: Readonly<Record<string, number>> = {
  australian: 4,
  business: 2,
  every: 2,
  everyone: 3,
  everything: 3,
  everybody: 4,
  actually: 4,
  usually: 4,
  material: 4,
  materials: 4,
  potential: 4,
  potentially: 5,
  create: 2,
  created: 3,
  creates: 2,
  creating: 3,
  creation: 3,
  coffee: 2,
  committee: 3,
  employee: 3,
  employees: 3,
  cafe: 2,
  cafes: 2,
  naive: 2,
  naively: 3,
  degree: 2,
  agree: 2,
  agreed: 2,
  agreement: 3,
  area: 3,
  idea: 3,
  family: 3,
  interesting: 3,
  different: 3,
  important: 3,
  remember: 3,
  several: 3,
  interest: 3,
  library: 3,
  general: 3,
  natural: 3,
  national: 3,
  personal: 3,
  original: 4,
  similar: 3,
  popular: 3,
  regular: 3,
  particular: 4,
  particularly: 5,
};

/**
 * Words whose accented spelling is pronounced differently from the same letters
 * in English ("café" has two syllables, "cafe" in the heuristic one). Keyed by
 * the accented, lower-cased spelling.
 */
const ACCENTED_SYLLABLES: Readonly<Record<string, number>> = {
  café: 2,
  cafés: 2,
  naïve: 2,
  naïvely: 3,
  résumé: 3,
  résumés: 3,
  fiancé: 3,
  fiancée: 3,
  fiancés: 3,
  fiancées: 3,
  cliché: 2,
  clichés: 2,
  protégé: 3,
  protégée: 3,
  protégés: 3,
  exposé: 3,
  exposés: 3,
  attaché: 3,
  attachée: 3,
  flambé: 2,
};

function isVowel(letter: string | undefined): boolean {
  return letter !== undefined && VOWELS.has(letter);
}

/** Append a sentence span, trimming surrounding whitespace. */
function appendSpan(spans: SentenceSpan[], text: string, rawStart: number, rawEnd: number): void {
  let start = rawStart;
  let end = rawEnd;
  while (start < end && /\s/.test(text.charAt(start))) start++;
  while (end > start && /\s/.test(text.charAt(end - 1))) end--;
  if (start < end) {
    spans.push({ text: text.slice(start, end), start, end });
  }
}

/**
 * Split text into sentences, keeping absolute offsets into `text`.
 *
 * A dot is treated as a terminator only when it is not part of an
 * abbreviation, an initial, a decimal number, or a word such as "e.g.". This
 * prevents common abbreviations from producing bogus one-word sentences.
 */
export function splitSentences(text: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  const length = text.length;
  let start = 0;
  let index = 0;

  while (index < length) {
    const character = text.charAt(index);
    if (character === '.' || character === '!' || character === '?') {
      let after = index + 1;
      while (
        after < length &&
        (text.charAt(after) === '.' || text.charAt(after) === '!' || text.charAt(after) === '?')
      ) {
        after++;
      }

      let isBoundary = character !== '.';
      if (character === '.') {
        // The word (or dotted abbreviation) immediately before this dot.
        // Only the last word matters; scanning all of the text made long documents slow.
        const before = text.slice(Math.max(0, index - 40), index);
        const match = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(before);
        const token = (match?.[1] ?? '').toLowerCase();
        const compact = token.replace(/\./g, '');
        const previous = index > 0 ? text.charAt(index - 1) : '';
        const next = after < length ? text.charAt(after) : '';

        const isInitial = token.length === 1;
        const isAbbreviation =
          isDottedInitialism(token) || ABBREVIATIONS.has(token) || ABBREVIATIONS.has(compact);
        const isDecimal = /\d/.test(previous) && /\d/.test(next);
        const followedByLower = /[a-z]/.test(next);
        isBoundary = !isInitial && !isAbbreviation && !isDecimal && !followedByLower;
      }

      // A real boundary is followed by whitespace (or the end of the text).
      const nextCharacter = after < length ? text.charAt(after) : '';
      if (nextCharacter !== '' && !/\s/.test(nextCharacter)) {
        isBoundary = false;
      }

      if (isBoundary) {
        appendSpan(spans, text, start, after);
        start = after;
      }
      index = after;
      continue;
    }
    index++;
  }

  // Final sentence, or the whole text when there was no terminator.
  appendSpan(spans, text, start, length);
  return spans;
}

/** Extract the alphabetic word tokens from a piece of text. */
export function extractWords(text: string): string[] {
  const words: string[] = [];
  for (const match of text.matchAll(WORD_PATTERN)) {
    const word = match[0];
    if (word !== undefined && word !== '') words.push(word);
  }
  return words;
}

/**
 * Estimate the number of syllables in a single word using a deterministic
 * vowel-group heuristic with a small set of hand-corrected common words.
 */
export function countSyllables(word: string): number {
  if (word === '') return 0;

  const lower = word.toLowerCase();
  const contraction = CONTRACTIONS[lower];
  if (contraction !== undefined) return contraction;

  const accented = ACCENTED_SYLLABLES[lower.normalize('NFC')];
  if (accented !== undefined) return accented;

  // Read the letters without their accents so "piñata" and "déjà" are counted
  // like "pinata" and "deja" instead of losing their accented vowels.
  const plain = lower.normalize('NFD').replace(/\p{M}+/gu, '');
  const exception = SYLLABLE_EXCEPTIONS[plain];
  if (exception !== undefined) return exception;

  const letters = plain.replace(/[^a-z]/g, '');
  // A non-Latin word has no a-z letters to run the vowel heuristic on, but it
  // is still a word: give it one syllable so it is counted, not dropped.
  if (letters === '') return /\p{L}/u.test(word) ? 1 : 0;

  let groups = 0;
  let previousWasVowel = false;
  for (const letter of letters) {
    const vowel = isVowel(letter);
    if (vowel && !previousWasVowel) groups++;
    previousWasVowel = vowel;
  }

  // A silent trailing "e" does not add a syllable ("make", "hope", "use").
  // A consonant-only suffix such as "-s" or "-ed" can follow that silent "e"
  // ("makes", "hopes", "used"); the "e" is still silent, so it must not be
  // counted there either. Locate the candidate "e" at the end of the word,
  // optionally followed by a single "s" or "d" suffix letter.
  const last = letters.charAt(letters.length - 1);
  const beforeLast = letters.charAt(letters.length - 2);
  let eIndex = -1;
  if (last === 'e') {
    eIndex = letters.length - 1;
  } else if ((last === 's' || last === 'd') && beforeLast === 'e') {
    eIndex = letters.length - 2;
  }

  if (eIndex > 0 && groups > 1) {
    const beforeE = letters.charAt(eIndex - 1);
    // After a sibilant the "e" is pronounced ("boxes", "buses", "watches",
    // "wishes"), so it must not be removed even with an -s suffix.
    const charBeforeThat = letters.charAt(eIndex - 2);
    const pronouncedEs =
      (last === 's' || last === 'd') &&
      (beforeE === 'x' ||
        beforeE === 'z' ||
        (beforeE === 'h' && (charBeforeThat === 'c' || charBeforeThat === 's')));
    // Keep the final "e" in "-le" words ("table", "little") and in "-ee"
    // words ("coffee", "degree").
    if (beforeE !== 'e' && beforeE !== 'l' && !pronouncedEs) {
      groups--;
    }
  }

  return Math.max(1, groups);
}

/** Compute sentence, word and syllable counts for `text`. */
export function sentenceStats(text: string): SentenceStats {
  const words = extractWords(text);
  let syllables = 0;
  for (const word of words) syllables += countSyllables(word);

  const sentences = splitSentences(text).length;
  return {
    sentences: sentences > 0 ? sentences : words.length > 0 ? 1 : 0,
    words: words.length,
    syllables,
  };
}
