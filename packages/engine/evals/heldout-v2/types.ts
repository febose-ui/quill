/**
 * Frozen held-out v2 item format.
 *
 * Items are authored with a marker syntax so the offsets are exact and
 * reviewable: [[wrong|right]] expands to `right`? No — it expands to `wrong`
 * in the visible text while recording `right` as the expected fix and the
 * precise [start, end) offsets of `wrong`.
 *
 * Example: mk("x", "email", "en-US", "I [[recieved|receive]] it.", "spelling")
 */
export type V2Category =
  | "spelling"
  | "grammar_agreement"
  | "tense"
  | "punctuation"
  | "apostrophes"
  | "homophones"
  | "articles"
  | "word_choice"
  | "runon_fragment"
  | "capitalization"
  | "clarity_wordiness";

export type V2Register = "essay" | "email" | "chat" | "technical";

export interface V2Error {
  start: number;
  end: number;
  wrong: string;
  fix: string;
  category: V2Category;
}

export interface V2Item {
  id: string;
  register: V2Register;
  language: "en-US" | "en-GB";
  /** Text with all markers expanded (this is what the engine receives). */
  text: string;
  errors: V2Error[];
  clean: boolean;
  /** First error's category, for clean items undefined. */
  category?: V2Category;
}

const MARKER = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;

export function mk(
  id: string,
  register: V2Register,
  language: "en-US" | "en-GB",
  marked: string,
  category?: V2Category,
): V2Item {
  const errors: V2Error[] = [];
  let text = "";
  let last = 0;
  let match: RegExpExecArray | null;
  MARKER.lastIndex = 0;
  while ((match = MARKER.exec(marked)) !== null) {
    text += marked.slice(last, match.index);
    const start = text.length;
    text += match[1];
    errors.push({
      start,
      end: text.length,
      wrong: match[1],
      fix: match[2],
      category: category ?? "spelling",
    });
    last = MARKER.lastIndex;
  }
  text += marked.slice(last);
  return {
    id,
    register,
    language,
    text,
    errors,
    clean: errors.length === 0,
    ...(errors[0] ? { category: errors[0].category } : {}),
  };
}
