/**
 * Size-bounded LanguageTool request planning.
 *
 * LanguageTool is configured with `maxTextLength=200000` and rejects larger
 * texts with HTTP 400. Paragraphs (or joined batches) above the request cap
 * used to fail the whole check. These helpers split work into requests that
 * stay below the cap, cutting oversized paragraphs at sentence boundaries so
 * offsets always map back exactly. The cap sits well under LanguageTool's
 * own limit: near-cap picky analyses carry the largest transient heap cost
 * (observed OOM at -Xmx512m after back-to-back ~190k requests), so a huge
 * paste checks as several lighter requests instead. Huge single tokens are
 * passed through unchanged — LanguageTool handles them in linear time (a
 * 200k-character word checks in ~3 s) — while huge content-less runs are its
 * one slow case, which the sentence-boundary cuts and request cap keep
 * bounded.
 */

import type { TextParagraph } from "./text.js";

/** Per-request cap, comfortably under LanguageTool's own 200 000 limit. */
export const MAX_LT_REQUEST_CHARS = 100_000;

export type LtUnit = {
  /** The owning paragraph's index (maps results back into the document). */
  paraIndex: number;
  /** The owning paragraph's original, unmasked text. */
  paraText: string;
  /** The text of this unit (whole paragraph or a sentence-aligned chunk). */
  text: string;
  /** Offset of the unit's text inside the owning paragraph. */
  offsetInPara: number;
  /** True when the unit covers the paragraph exactly (eligible for caching). */
  isWholePara: boolean;
};

export type LtRequest = {
  /** Unit texts joined with "\n\n", ready for one LanguageTool call. */
  text: string;
  /** Each unit's span within `text` (UTF-16 offsets, separators excluded). */
  units: Array<LtUnit & { relStart: number; relEnd: number }>;
};

export type OversizedChunk = {
  text: string;
  start: number;
};

const SENTENCE_ENDER = /[.!?…]+["'”’)\]]*(?=\s)/g;

/**
 * Splits one oversized paragraph into sentence-aligned chunks of at most
 * `max` characters. Cuts prefer the last sentence ender inside the window,
 * then the last whitespace, and fall back to a hard cut only for text with no
 * break at all (e.g. one enormous token). Concatenating `chunk.text` in order
 * reproduces the input exactly, so paragraph-relative offsets stay valid.
 */
export function splitOversizedParagraph(
  text: string,
  max = MAX_LT_REQUEST_CHARS,
): OversizedChunk[] {
  const chunks: OversizedChunk[] = [];
  let pos = 0;
  while (pos < text.length) {
    const remaining = text.length - pos;
    if (remaining <= max) {
      chunks.push({ text: text.slice(pos), start: pos });
      break;
    }
    const window = text.slice(pos, pos + max);
    let cut = -1;
    SENTENCE_ENDER.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = SENTENCE_ENDER.exec(window)) !== null) {
      cut = m.index + m[0].length;
    }
    if (cut < max * 0.25) {
      const ws = window.lastIndexOf(" ");
      if (ws >= max * 0.25) cut = ws + 1;
    }
    if (cut < 1) cut = max;
    chunks.push({ text: text.slice(pos, pos + cut), start: pos });
    pos += cut;
  }
  return chunks;
}

/**
 * Packs paragraphs into LanguageTool requests whose joined text (including
 * the "\n\n" separators) never exceeds `max`. Oversized paragraphs become
 * several sentence-aligned units; everything else stays a single whole-
 * paragraph unit, so normal documents produce exactly the same requests as
 * before.
 */
export function buildLtRequests(
  paragraphs: TextParagraph[],
  max = MAX_LT_REQUEST_CHARS,
): LtRequest[] {
  const units: LtUnit[] = [];
  for (const p of paragraphs) {
    if (p.text.length <= max) {
      units.push({
        paraIndex: p.index,
        paraText: p.text,
        text: p.text,
        offsetInPara: 0,
        isWholePara: true,
      });
    } else {
      for (const c of splitOversizedParagraph(p.text, max)) {
        units.push({
          paraIndex: p.index,
          paraText: p.text,
          text: c.text,
          offsetInPara: c.start,
          isWholePara: false,
        });
      }
    }
  }

  const sep = "\n\n";
  const requests: LtRequest[] = [];
  let current: LtRequest | null = null;
  for (const u of units) {
    const projected = (current ? current.text.length + sep.length : 0) + u.text.length;
    if (!current || projected > max) {
      current = { text: "", units: [] };
      requests.push(current);
    }
    if (current.text.length > 0) current.text += sep;
    const relStart = current.text.length;
    current.text += u.text;
    current.units.push({ ...u, relStart, relEnd: current.text.length });
  }
  return requests;
}
