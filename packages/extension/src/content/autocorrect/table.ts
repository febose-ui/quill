// Auto-correct: the Grammarly-style typing fix. A small, curated table of
// unambiguous misspellings is applied the moment the word completes (the
// boundary keystroke after it), through the same undo-preserving adapter
// pipeline as every other Quill edit. Deterministic rules only — never AI
// guesses, never proper nouns, never anything debatable.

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

export type AutoCorrectHit = {
  /** Span of the typed token (boundary character excluded). */
  start: number;
  end: number;
  replacement: string;
};

const JUST_COMPLETED_WORD = /([A-Za-z']+)\s$/;

/**
 * Did the writer just finish a word that is an unambiguous typo? The text
 * before the caret must end with the word plus one just-typed boundary
 * character; only then does the fix apply. Capitalization is preserved
 * ("Teh" -> "The"); intentional all-caps is never touched.
 */
export function matchAutoCorrect(head: string): AutoCorrectHit | null {
  const m = JUST_COMPLETED_WORD.exec(head);
  if (!m) return null;
  const word = m[1];
  if (word.length > 24) return null;
  // All-caps of two letters or more reads as deliberate (acronym, emphasis).
  if (/^[A-Z]{2,}$/.test(word)) return null;
  const fix = AUTO_CORRECT_TABLE.get(word.toLowerCase());
  if (!fix) return null;
  const replacement = /^[A-Z]/.test(word) ? fix[0].toUpperCase() + fix.slice(1) : fix;
  // An already-correct capitalization ("I") is not an edit.
  if (replacement === word) return null;
  return { start: m.index, end: m.index + word.length, replacement };
}
