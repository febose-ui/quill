// Pure text-offset logic for applying AI output to a field: finding where the
// originally selected text sits now, and planning "insert below" / reply inserts.
import type { FieldKind, Offsets } from "../adapters/types";

/** Planned edit: replace [start,end) of the current field text with `text`. */
export type Edit = { start: number; end: number; text: string };

const norm = (s: string) => s.replace(/ /g, " ");

/**
 * Where `original` (selected at `oldStart` when the field text was `oldLength`
 * long) sits in `now`. Exact position first; otherwise the occurrence nearest to
 * the old position, as long as it is plausibly the same text (within the length
 * change plus a little slack). Null when it is gone.
 */
export function relocate(now: string, original: string, oldStart: number, oldLength: number): Offsets | null {
  if (!original) return null;
  const text = norm(now);
  const want = norm(original);
  const len = want.length;
  if (text.slice(oldStart, oldStart + len) === want) return { start: oldStart, end: oldStart + len };
  const slack = Math.abs(now.length - oldLength) + 80;
  let best = -1;
  let bestD = Infinity;
  for (let i = text.indexOf(want); i !== -1; i = text.indexOf(want, i + 1)) {
    const d = Math.abs(i - oldStart);
    if (d < bestD) { best = i; bestD = d; }
  }
  if (best < 0 || bestD > slack) return null;
  return { start: best, end: best + len };
}

/** Keep the selection's own leading/trailing whitespace around the model output. */
export function fitToSelection(original: string, result: string): string {
  const lead = /^\s*/.exec(original)?.[0] ?? "";
  const trail = /\s*$/.exec(original)?.[0] ?? "";
  const core = result.trim();
  if (!core) return original;
  return lead + core + trail;
}

/** Single-line fields can't hold newlines. */
export function flattenForInput(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").trim();
}

/**
 * "Insert below": put the result on a new line after the last line of the
 * selection (multi-line fields), or after the selection with a space (<input>).
 */
export function planInsertBelow(kind: FieldKind, text: string, sel: Offsets, result: string): Edit {
  const core = result.trim();
  if (kind === "input") {
    const at = sel.end;
    const lead = at > 0 && /\s/.test(text.charAt(at - 1)) ? "" : " ";
    return { start: at, end: at, text: lead + flattenForInput(core) };
  }
  let at = sel.end;
  if (at > sel.start && text.charAt(at - 1) === "\n") at -= 1;
  else {
    const nl = text.indexOf("\n", at);
    at = nl === -1 ? text.length : nl;
  }
  return { start: at, end: at, text: "\n" + core };
}

/** Reply insert: fill an empty field, otherwise insert at the caret (or at the end). */
export function planReplyInsert(kind: FieldKind, text: string, caret: Offsets | null, result: string): Edit {
  const core = kind === "input" ? flattenForInput(result) : result.trim();
  if (!text.trim()) return { start: 0, end: text.length, text: core };
  const at = caret && caret.start <= text.length && caret.end <= text.length ? caret : { start: text.length, end: text.length };
  let insert = core;
  if (kind === "input") {
    if (at.start > 0 && !/\s/.test(text.charAt(at.start - 1))) insert = " " + insert;
  } else if (at.start === text.length && at.start > 0 && text.charAt(at.start - 1) !== "\n") {
    insert = "\n" + insert;
  }
  return { start: at.start, end: at.end, text: insert };
}

/** Selections worth offering a rewrite for: at least 2 non-space characters. */
export function isRewritable(selected: string): boolean {
  return selected.replace(/\s+/g, "").length >= 2;
}
