// Auto-correct: the Grammarly-style typing fix. Applied the moment the
// trigger completes (the boundary keystroke after it), through the same
// undo-preserving adapter pipeline as every other Quill edit. Deterministic
// rules only — never AI guesses, never proper nouns, never anything
// debatable. Grammarly-parity scope: common typos, sentence-start
// capitalization, and double-space collapse.

/**
 * High-confidence typo fixes. Invariant for every entry: in English prose the
 * key is ALWAYS a misspelling and the value is ALWAYS what was meant — no
 * entry may be a valid word or a name, and the deterministic engine rules
 * flag every one of these too, so the panel still underlines them when
 * auto-correct is switched off.
 */
export const AUTO_CORRECT_TABLE: ReadonlyMap<string, string> = new Map<string, string>([
  ["teh", "the"],
  ["recieve", "receive"],
  ["adress", "address"],
  ["definately", "definitely"],
  ["seperate", "separate"],
  ["occured", "occurred"],
  ["beleive", "believe"],
  ["untill", "until"],
  ["enviroment", "environment"],
  ["goverment", "government"],
  ["wierd", "weird"],
  ["wich", "which"],
  ["intrest", "interest"],
  ["convience", "convenience"],
  ["accomodation", "accommodation"],
  ["neccessary", "necessary"],
  ["restaraunt", "restaurant"],
  ["thier", "their"],
  ["greatful", "grateful"],
  ["sucessful", "successful"],
  ["publically", "publicly"],
  ["tommorow", "tomorrow"],
  ["calender", "calendar"],
  ["buisness", "business"],
  ["alot", "a lot"],
  ["i", "I"],
]);

/**
 * Words that are never valid lowercase at the start of a sentence — the
 * curated sentence-starter list. Curated (not "any word") so lowercase-brand
 * words (iPhone, eBay) and unknown words are never capitalized by force.
 */
export const SENTENCE_STARTERS: ReadonlySet<string> = new Set([
  "the", "we", "it", "this", "that", "he", "she", "they", "you", "my", "our",
  "his", "her", "their", "in", "on", "at", "when", "if", "but", "and", "so",
  "then", "after", "before", "there", "here", "what", "why", "how", "do",
  "does", "did", "can", "could", "will", "would", "should", "is", "are",
  "was", "were", "have", "has", "had", "please", "thank", "thanks", "hi",
  "hello", "dear", "from", "with", "for", "as", "of", "not", "no", "now",
  "just", "also", "both", "each", "all", "some", "any", "let",
]);

/**
 * A period after one of these stems does not end a sentence ("e.g. the",
 * "vs. the", "etc. the") — the next word is mid-sentence and stays lowercase.
 */
const ABBREV_BEFORE_ENDER = new Set([
  "e", "g", "i", "etc", "vs", "dr", "mr", "mrs", "ms", "st", "jr", "sr",
  "approx", "fig", "inc", "ltd", "co", "dept", "min", "max",
]);

export type AutoCorrectHit = {
  /** Span to replace (boundary character excluded). */
  start: number;
  end: number;
  replacement: string;
  /** Why: a curated typo fix, a sentence-start capitalization, or a space collapse. */
  kind: "typo" | "case" | "space";
};

const JUST_COMPLETED_WORD = /([A-Za-z']+)\s$/;

/** Does `wordStart` sit at the start of a sentence in `head`? */
function atSentenceStart(head: string, wordStart: number): boolean {
  let i = wordStart - 1;
  while (i >= 0 && (head[i] === " " || head[i] === "\t")) i--;
  // Start of the text (or right after a paragraph break) starts a sentence.
  if (i < 0) return true;
  const ender = head[i]!;
  if (!/[.!?…\n]/.test(ender)) return false;
  // "2. the item" — a digit before the period is a numbered list, a new sentence.
  if (ender === "." && i > 0 && /[0-9]/.test(head[i - 1]!)) return true;
  // A period after an abbreviation stem does not end a sentence.
  if (ender === ".") {
    let j = i - 1;
    while (j >= 0 && /[A-Za-z]/.test(head[j]!)) j--;
    const before = head.slice(j + 1, i);
    if (before.length <= 1 || ABBREV_BEFORE_ENDER.has(before.toLowerCase())) return false;
  }
  return true;
}

/**
 * Did the writer just finish a word that needs an unambiguous fix — a curated
 * typo, or a curated sentence-starter typed lowercase at a sentence start?
 * The text before the caret must end with the word plus one just-typed
 * boundary character; only then does the fix apply. Capitalization is
 * preserved ("Teh" -> "The"); intentional all-caps is never touched.
 */
export function matchAutoCorrect(head: string): AutoCorrectHit | null {
  const m = JUST_COMPLETED_WORD.exec(head);
  if (!m) return null;
  const word = m[1];
  if (word.length > 24) return null;
  // All-caps of two letters or more reads as deliberate (acronym, emphasis).
  if (/^[A-Z]{2,}$/.test(word)) return null;
  const lower = word.toLowerCase();
  const fix = AUTO_CORRECT_TABLE.get(lower);
  if (fix) {
    const replacement = /^[A-Z]/.test(word) ? fix[0].toUpperCase() + fix.slice(1) : fix;
    // An already-correct capitalization ("I") is not an edit.
    if (replacement !== word) return { start: m.index, end: m.index + word.length, replacement, kind: "typo" };
    return null;
  }
  // Sentence-start capitalization: a curated starter typed lowercase at the
  // start of a sentence. Only the first letter changes, so the abbreviation
  // and list guards in atSentenceStart keep precision high.
  if (/^[a-z]/.test(word) && SENTENCE_STARTERS.has(lower) && atSentenceStart(head, m.index)) {
    return { start: m.index, end: m.index + word.length, replacement: word[0].toUpperCase() + word.slice(1), kind: "case" };
  }
  return null;
}

/**
 * Did the writer just type a second consecutive space? Collapsed immediately
 * (Grammarly autocorrect parity). Newline-adjacent and leading indentation
 * spaces are deliberate and never touched.
 */
export function matchDoubleSpace(head: string): AutoCorrectHit | null {
  const n = head.length;
  if (n < 2 || head[n - 1] !== " " || head[n - 2] !== " ") return null;
  // Indentation (start of text or right after a newline) is intentional.
  const before = n === 2 ? "" : head[n - 3]!;
  if (before === "" || before === "\n") return null;
  return { start: n - 2, end: n, replacement: " ", kind: "space" };
}
