/**
 * AI-detection eval: labeled dataset, deterministic tuning/frozen splits,
 * and metrics. AI items come from corpus-ai.ts (local-model generated);
 * human items are hand-authored (corpus-human.ts) plus the engine's existing
 * 44 clean negative controls. Nothing here calls a model — the detector under
 * test is fully deterministic, so the frozen split is a reproducible gate.
 */
import { AI_CORPUS, type AiItem } from "./corpus-ai.js";
import { HUMAN_CORPUS, type HumanItem } from "./corpus-human.js";
import { CLEAN_NEGATIVE_CONTROLS } from "../dataset.js";
import { detectAiWriting } from "../../src/ai-detection/index.js";

export type DetectItem = {
  id: string;
  genre: string;
  /** True label: was the text machine-generated? */
  ai: boolean;
  text: string;
};

export function buildDataset(): DetectItem[] {
  const items: DetectItem[] = AI_CORPUS.map((a: AiItem) => ({
    id: a.id,
    genre: a.genre,
    ai: true,
    text: a.text,
  }));
  items.push(
    ...HUMAN_CORPUS.map((h: HumanItem) => ({ id: h.id, genre: h.genre, ai: false, text: h.text })),
  );
  // The engine's clean negative controls are real human-style short texts;
  // the detector must stay quiet on them (they also guard against wild
  // verdicts on short inputs).
  items.push(
    ...CLEAN_NEGATIVE_CONTROLS.map((c) => ({
      id: `neg-${c.id}`,
      genre: `control:${c.genre}`,
      ai: false,
      text: c.text,
    })),
  );
  return items;
}

/** Stable split: tuning 60% / frozen 40%, deterministic by id hash. */
export function splitOf(id: string): "tuning" | "frozen" {
  let h = 5381;
  for (const ch of id) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return (h % 10) < 6 ? "tuning" : "frozen";
}

export type Metrics = {
  items: number;
  aiItems: number;
  humanItems: number;
  /** Fraction correctly classified at the 0.5 decision threshold. */
  accuracy: number;
  /** AI items caught at the threshold (AI >= 0.5 counts as flagged). */
  recall: number;
  /** Human items wrongly flagged at >= 0.5. */
  fpr: number;
  /** AI items reaching the "medium" band (>= 0.4). */
  recallMedium: number;
  /** Human items reaching the "medium" band. */
  fprMedium: number;
  /** AI items reaching the "high" band (>= 0.7). */
  recallHigh: number;
  /** Human items reaching the "high" band. */
  fprHigh: number;
  /** Rank-based AUC over all scored items. */
  auc: number;
  /** Same, restricted to items of at most `maxWords` words. */
  short?: { items: number; accuracy: number; recall: number; fpr: number };
  flaggedHuman: Array<{ id: string; likelihood: number; genre: string }>;
  missedAi: Array<{ id: string; likelihood: number; genre: string; model: string }>;
};

function wordCount(text: string): number {
  return (text.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length;
}

function aucOf(rows: Array<{ ai: boolean; p: number }>): number {
  const ai = rows.filter((r) => r.ai).map((r) => r.p);
  const human = rows.filter((r) => !r.ai).map((r) => r.p);
  if (!ai.length || !human.length) return 0.5;
  let wins = 0;
  for (const a of ai) for (const h of human) wins += a > h ? 1 : a === h ? 0.5 : 0;
  return wins / (ai.length * human.length);
}

export function measure(items: DetectItem[]): Metrics {
  const scored = items.map((item) => {
    const r = detectAiWriting(item.text);
    return { item, p: r.likelihood, words: wordCount(item.text) };
  });
  const ai = scored.filter((s) => s.item.ai);
  const human = scored.filter((s) => !s.item.ai);
  const flagged = (list: typeof scored, threshold: number) =>
    list.filter((s) => s.p >= threshold).length / Math.max(1, list.length);

  const short = scored.filter((s) => s.words <= 120);
  const shortAi = short.filter((s) => s.item.ai);
  const shortHuman = short.filter((s) => !s.item.ai);

  return {
    items: scored.length,
    aiItems: ai.length,
    humanItems: human.length,
    accuracy: scored.filter((s) => (s.p >= 0.5) === s.item.ai).length / Math.max(1, scored.length),
    recall: flagged(ai, 0.5),
    fpr: flagged(human, 0.5),
    recallMedium: flagged(ai, 0.4),
    fprMedium: flagged(human, 0.4),
    recallHigh: flagged(ai, 0.7),
    fprHigh: flagged(human, 0.7),
    auc: aucOf(scored.map((s) => ({ ai: s.item.ai, p: s.p }))),
    short:
      short.length > 0
        ? {
            items: short.length,
            accuracy: short.filter((s) => (s.p >= 0.5) === s.item.ai).length / short.length,
            recall: shortAi.filter((s) => s.p >= 0.5).length / Math.max(1, shortAi.length),
            fpr: shortHuman.filter((s) => s.p >= 0.5).length / Math.max(1, shortHuman.length),
          }
        : undefined,
    flaggedHuman: human
      .filter((s) => s.p >= 0.4)
      .sort((a, b) => b.p - a.p)
      .map((s) => ({ id: s.item.id, likelihood: s.p, genre: s.item.genre })),
    missedAi: ai
      .filter((s) => s.p < 0.5)
      .sort((a, b) => a.p - b.p)
      .map((s) => ({
        id: s.item.id,
        likelihood: s.p,
        genre: s.item.genre,
        model: s.item.id.split("-").pop() ?? "?",
      })),
  };
}
