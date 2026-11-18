/** Diagnostic: per-item feature values on the tuning split, to design bands. */
import { buildDataset, splitOf } from "./harness.js";
import {
  AI_DIRECTION_FEATURES,
  HUMAN_DIRECTION_FEATURES,
  buildFeatureContext,
} from "../../src/ai-detection/features.js";

const dataset = buildDataset().filter((d) => splitOf(d.id) === "tuning");

const agg: Record<
  string,
  { ai: number[]; human: number[]; firesAi: number; firesHuman: number }
> = {};
for (const f of [...AI_DIRECTION_FEATURES, ...HUMAN_DIRECTION_FEATURES]) {
  // @ts-expect-error index by function name
  agg[f.name] = { ai: [], human: [], firesAi: 0, firesHuman: 0 };
}

for (const item of dataset) {
  const ctx = buildFeatureContext(item.text);
  if (ctx.wordCount < 30) continue;
  for (const f of AI_DIRECTION_FEATURES) {
    const s = f(ctx);
    const a = agg[f.name]!;
    (item.ai ? a.ai : a.human).push(s?.value ?? 0);
    if (s && s.value > 0.05) item.ai ? a.firesAi++ : a.firesHuman++;
  }
  for (const f of HUMAN_DIRECTION_FEATURES) {
    const s = f(ctx);
    const a = agg[f.name]!;
    (item.ai ? a.ai : a.human).push(s?.value ?? 0);
    if (s && s.value > 0.05) item.ai ? a.firesAi++ : a.firesHuman++;
  }
}

const stats = (xs: number[]) => {
  if (!xs.length) return "n/a";
  const sorted = [...xs].sort((a, b) => a - b);
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const med = sorted[Math.floor(sorted.length / 2)];
  const p75 = sorted[Math.floor(sorted.length * 0.75)];
  return `mean ${mean.toFixed(2)} med ${med.toFixed(2)} p75 ${p75.toFixed(2)}`;
};

console.log("feature".padEnd(24), "AI items".padEnd(8), "fires%", "  |AI", "  |HUMAN");
for (const [name, a] of Object.entries(agg)) {
  const aiN = a.ai.length || 1;
  const huN = a.human.length || 1;
  console.log(
    name.padEnd(24),
    String(a.firesAi).padEnd(8),
    `${Math.round((a.firesAi / aiN) * 100)}%/${Math.round((a.firesHuman / huN) * 100)}%`,
    stats(a.ai),
    "|",
    stats(a.human),
  );
}

// New candidate feature probes on the same split.
console.log("\n--- candidate probes ---");
const semis = (t: string) => (t.match(/;/g) ?? []).length;
const colons = (t: string) => (t.match(/:/g) ?? []).length;
const emails = (t: string) =>
  (t.match(/\b(please don't hesitate|don't hesitate to reach out|i hope this (email|message) finds you well|warm regards|best regards|i would be more than happy|thank you for (your|taking the) (consideration|time)|i appreciate your (understanding|patience)|looking forward to hearing from you)\b/gi) ?? []).length;
const contrast = (t: string) =>
  (t.match(/\b(isn'?t|aren'?t|not) just about\b/gi) ?? []).length +
  (t.match(/\bit'?s not (a|an|just a)\b/gi) ?? []).length +
  (t.match(/\bwhether (you'?re|it'?s|you are)\b/gi) ?? []).length +
  (t.match(/\bthink of it as\b/gi) ?? []).length +
  (t.match(/\bthat'?s where\b/gi) ?? []).length;
const shortSents = (t: string) => {
  const sents = t.split(/[.!?]+/).map((s) => (s.match(/[\p{L}\p{N}']+/gu) ?? []).length).filter((n) => n > 0);
  return sents.filter((n) => n <= 5).length / Math.max(1, sents.length);
};
const proTip = (t: string) =>
  (t.match(/\b(pro tip|here'?s the thing|the key (is|takeaway)|the result\?|so why wait|your future self|the bottom line|in a world|remember:)\b/gi) ?? []).length;
const twoWordPunch = (t: string) =>
  (t.match(/(?:^|[.!?]\s+)[\p{Lu}\p{L}]{2,8}\.\s+[A-Z]/gu) ?? []).length;

for (const [name, fn] of [
  ["semicolons/100w", (t: string) => (semis(t) / Math.max(1, t.split(/\s+/).length)) * 100],
  ["colons/100w", (t: string) => (colons(t) / Math.max(1, t.split(/\s+/).length)) * 100],
  ["email-cliches", (t: string) => emails(t)],
  ["contrast-frames", (t: string) => contrast(t)],
  ["short-sentence-rate", (t: string) => shortSents(t)],
  ["punch-lexicon", (t: string) => proTip(t)],
] as const) {
  const ai: number[] = [];
  const human: number[] = [];
  for (const item of dataset) {
    const v = fn(item.text);
    (item.ai ? ai : human).push(v);
  }
  console.log(
    name.padEnd(24),
    `AI>0: ${ai.filter((v) => v > 0).length}/${ai.length}`,
    `HU>0: ${human.filter((v) => v > 0).length}/${human.length}`,
    stats(ai),
    "|",
    stats(human),
  );
}
