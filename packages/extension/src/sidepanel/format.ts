// Pure helpers for the side panel (formatting, grouping, counting).
import type { Category, Suggestion } from "../shared/contract";
import { CATEGORIES } from "../shared/contract";
import { sortSuggestions } from "../shared/categories";

/** "< 1 min" under a minute, otherwise m:ss. */
export function formatReadingTime(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec < 60) return "< 1 min";
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Plain-language label for a Flesch reading-ease style 0–100 readability score. */
export function readabilityLabel(score: number): string {
  if (score >= 90) return "Very easy";
  if (score >= 80) return "Easy";
  if (score >= 70) return "Fairly easy";
  if (score >= 60) return "Plain English";
  if (score >= 50) return "Fairly difficult";
  if (score >= 30) return "Difficult";
  return "Very difficult";
}

/** Who can read text at this readability, for the tooltip/helper line. */
export function readabilityHint(score: number): string {
  if (score >= 80) return "Understood by most readers at a glance.";
  if (score >= 60) return "Easy for most adults to follow.";
  if (score >= 30) return "Shorter sentences and simpler words would help.";
  return "Hard going; consider splitting long sentences.";
}

export function countCharacters(text: string): number {
  return Array.from(text).length;
}

const HAS_WORD = /[\p{L}\p{N}]/u;

export function countSentences(text: string): number {
  if (!HAS_WORD.test(text)) return 0;
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Seg) {
    let n = 0;
    for (const s of new Seg("en", { granularity: "sentence" }).segment(text)) if (HAS_WORD.test(s.segment)) n++;
    return n;
  }
  return text.split(/(?<=[.!?…])\s+|\n+/).filter((s) => HAS_WORD.test(s)).length;
}

export function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

export type SuggestionGroup = { category: Category; items: Suggestion[] };

/** Suggestions grouped by category in the canonical order (sortSuggestions), empty groups dropped. */
export function groupSuggestions(list: Suggestion[]): SuggestionGroup[] {
  const sorted = sortSuggestions(list);
  return CATEGORIES.map((category) => ({ category, items: sorted.filter((s) => s.category === category) })).filter((g) => g.items.length);
}

export function countByCategory(list: Pick<Suggestion, "category">[]): Record<Category, number> {
  const c: Record<Category, number> = { correctness: 0, clarity: 0, engagement: 0, delivery: 0 };
  for (const s of list) c[s.category]++;
  return c;
}

/** "Add to dictionary" makes sense for a single flagged word only (spelling). */
export function isSingleWord(s: Pick<Suggestion, "category" | "original">): boolean {
  return s.category === "correctness" && /^[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*$/u.test(s.original.trim());
}

/** Fixable = has at least one replacement (an empty string replacement means "remove"). */
export function isFixable(s: Pick<Suggestion, "replacements">): boolean {
  return s.replacements.length > 0;
}

export function truncate(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

/** Short collapsed-card preview: original → replacement ("Remove" for an empty replacement). */
export function previewOf(s: Pick<Suggestion, "original" | "replacements">): { from: string; to: string | null; remove: boolean } {
  const first = s.replacements[0];
  return {
    from: truncate(s.original, 26) || "␣",
    to: first === undefined ? null : first === "" ? "Remove" : truncate(first, 26),
    remove: first === "",
  };
}

/** Visible representation of a replacement chip (whitespace-only replacements get a label). */
export function replacementLabel(r: string): string {
  if (r === "") return "Remove";
  if (!r.trim()) return r.includes("\n") ? "Line break" : "Space";
  return r;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}
