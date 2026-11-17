/**
 * Incremental re-check support: compute exactly which paragraphs of a document
 * are new or changed since the previous check of that document.
 *
 * The diff is made on paragraph *content* hashes rather than positional
 * indexes, so inserting/deleting/reordering paragraphs does not cause
 * unchanged paragraphs to be re-checked. This module is pure apart from the
 * bounded per-document snapshot tracker; the engine commits a new snapshot
 * only after a check succeeds and was not cancelled/stale.
 */
import { sha256 } from "./hash.js";
import type { TextParagraph } from "./text.js";

export type ParagraphDiff = {
  /** Paragraphs whose content was not present in the previous snapshot. */
  changed: TextParagraph[];
  /** Content hashes of `next`, in order; store these as the new baseline. */
  hashes: string[];
  /** Number of paragraphs in `next`. */
  total: number;
  /** Number of paragraphs reused from the previous snapshot. */
  reusedCount: number;
};

export function hashParagraph(text: string): string {
  return sha256(text);
}

/**
 * Diff a previous set of paragraph hashes against a new paragraph list.
 *
 * Uses a multiset (count per hash) so that moved or duplicated paragraphs are
 * treated as reused when a matching prior occurrence exists.
 */
export function diffParagraphs(
  prevHashes: readonly string[],
  next: readonly TextParagraph[],
): ParagraphDiff {
  const remaining = new Map<string, number>();
  for (const h of prevHashes) {
    remaining.set(h, (remaining.get(h) ?? 0) + 1);
  }

  const hashes: string[] = [];
  const changed: TextParagraph[] = [];
  for (const p of next) {
    const h = hashParagraph(p.text);
    hashes.push(h);
    const left = remaining.get(h) ?? 0;
    if (left > 0) {
      remaining.set(h, left - 1);
    } else {
      changed.push(p);
    }
  }

  return {
    changed,
    hashes,
    total: next.length,
    reusedCount: next.length - changed.length,
  };
}

type Snapshot = { hashes: string[] };

/**
 * Bounded, per-document snapshot store. `diff` never mutates state; callers
 * `commit` the resulting hashes only once a check is known to be valid, which
 * keeps cancelled/stale checks from poisoning the incremental baseline.
 */
export class IncrementalTracker {
  private readonly snapshots = new Map<string, Snapshot>();

  constructor(private readonly maxDocs = 128) {}

  has(documentId: string): boolean {
    return this.snapshots.has(documentId);
  }

  diff(
    documentId: string,
    paragraphs: readonly TextParagraph[],
  ): ParagraphDiff {
    const prev = this.snapshots.get(documentId);
    return diffParagraphs(prev?.hashes ?? [], paragraphs);
  }

  commit(
    documentId: string,
    diffOrHashes: ParagraphDiff | readonly string[],
  ): void {
    const hashes: readonly string[] =
      "hashes" in diffOrHashes ? diffOrHashes.hashes : diffOrHashes;
    if (this.snapshots.has(documentId)) this.snapshots.delete(documentId);
    this.snapshots.set(documentId, { hashes: [...hashes] });
    while (this.snapshots.size > this.maxDocs) {
      const oldest = this.snapshots.keys().next().value;
      if (oldest === undefined) break;
      this.snapshots.delete(oldest);
    }
  }

  reset(documentId?: string): void {
    if (documentId === undefined) this.snapshots.clear();
    else this.snapshots.delete(documentId);
  }

  get size(): number {
    return this.snapshots.size;
  }
}
