import type { Category, Suggestion } from "./contract";

export const CATEGORY_META: Record<Category, { label: string; color: string; soft: string; blurb: string }> = {
  correctness: { label: "Correctness", color: "#e5484d", soft: "rgba(229,72,77,.14)", blurb: "Spelling, grammar and punctuation" },
  clarity: { label: "Clarity", color: "#3e7bfa", soft: "rgba(62,123,250,.14)", blurb: "Concise, easy-to-follow sentences" },
  engagement: { label: "Engagement", color: "#1f9d6b", soft: "rgba(31,157,107,.14)", blurb: "Vivid, varied word choice" },
  delivery: { label: "Delivery", color: "#8e4ec6", soft: "rgba(142,78,198,.14)", blurb: "Tone, formality and confidence" },
};

const ORDER: Record<Category, number> = { correctness: 0, clarity: 1, engagement: 2, delivery: 3 };

/** Most severe category present, or null when there are no suggestions. */
export function worstCategory(s: Pick<Suggestion, "category">[]): Category | null {
  let best: Category | null = null;
  for (const x of s) if (best === null || ORDER[x.category] < ORDER[best]) best = x.category;
  return best;
}

export function sortSuggestions<T extends Pick<Suggestion, "category" | "start">>(s: T[]): T[] {
  return [...s].sort((a, b) => ORDER[a.category] - ORDER[b.category] || a.start - b.start);
}

/** Colour for an overall 0-100 score. */
export function scoreColor(score: number | null): string {
  if (score === null) return "#8b8d98";
  if (score >= 85) return "#1f9d6b";
  if (score >= 65) return "#e0a100";
  return "#e5484d";
}
