// "Fix all" as one undoable batch: the edits it made, and the edits that take it back.

/** How long "Undo all" is offered after a batch. */
export const UNDO_ALL_MS = 20_000;

/** One applied fix: [start,end) held `original` before the batch. */
export type BatchEdit = { start: number; end: number; original: string; replacement: string };

/**
 * Edits that restore the text from before a batch. `edits` are non-overlapping
 * and in pre-batch offsets; the result is in post-batch offsets, ordered last
 * to first so applying one never moves the next.
 */
export function invertEdits(edits: readonly BatchEdit[]): BatchEdit[] {
  let shift = 0;
  const out = [...edits].sort((a, b) => a.start - b.start).map((e) => {
    const start = e.start + shift;
    shift += e.replacement.length - (e.end - e.start);
    return { start, end: start + e.replacement.length, original: e.replacement, replacement: e.original };
  });
  return out.reverse();
}

/** Where a caret at `offset` belongs once `edits` (non-overlapping, offsets before any of them) are made. */
export function movedBy(offset: number, edits: readonly BatchEdit[]): number {
  let shift = 0;
  for (const e of edits) {
    if (e.end <= offset) shift += e.replacement.length - (e.end - e.start);
    else if (e.start < offset) shift += e.start + e.replacement.length - offset;
  }
  return offset + shift;
}
