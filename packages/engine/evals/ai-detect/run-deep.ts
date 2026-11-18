/**
 * Deep-scan evaluation: run the frozen split (and optionally tuning) through
 * deepScanAiWriting with the live model judge and report fused-verdict
 * quality. Model-dependent (not CI): run manually, record in docs.
 *
 *   npx tsx evals/ai-detect/run-deep.ts [--tuning]
 */
import { buildDataset, splitOf } from "./harness.js";
import { deepScanAiWriting } from "../../src/ai-detection/index.js";

const useTuning = process.argv.includes("--tuning");
const items = buildDataset().filter((d) => splitOf(d.id) === (useTuning ? "tuning" : "frozen"));

let tp = 0, fp = 0, tn = 0, fn = 0;
let mediumAi = 0, mediumHuman = 0;
const flaggedHuman: string[] = [];
const missedAi: string[] = [];
const modelMisses: string[] = [];
let n = 0;

for (const item of items) {
  const r = await deepScanAiWriting(item.text);
  n++;
  const p = r.verdict.likelihood;
  const modelP = r.model?.likelihood;
  if (item.ai) {
    if (p >= 0.5) tp++;
    else {
      fn++;
      missedAi.push(`${item.id} fused=${p.toFixed(2)} model=${modelP ?? "offline"}`);
    }
    if (p >= 0.4) mediumAi++;
    if (modelP !== undefined && modelP < 0.4) modelMisses.push(`${item.id} model=${modelP.toFixed(2)}`);
  } else {
    if (p >= 0.5) {
      fp++;
      flaggedHuman.push(`${item.id} fused=${p.toFixed(2)} model=${modelP ?? "offline"}`);
    } else tn++;
    if (p >= 0.4) mediumHuman++;
  }
  process.stdout.write(`\r[${n}/${items.length}] tp${tp} fp${fp} fn${fn} tn${tn}`);
}

const aiTotal = tp + fn;
const humanTotal = fp + tn;
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
console.log(`\n\n=== DEEP SCAN (${useTuning ? "tuning" : "frozen"}) ${items.length} items ===`);
console.log(`accuracy ${pct((tp + tn) / items.length)}`);
console.log(`recall ${pct(tp / Math.max(1, aiTotal))}  FPR ${pct(fp / Math.max(1, humanTotal))}`);
console.log(`recall@0.4 ${pct(mediumAi / Math.max(1, aiTotal))}  FPR@0.4 ${pct(mediumHuman / Math.max(1, humanTotal))}`);
if (flaggedHuman.length) {
  console.log("flagged human:");
  for (const f of flaggedHuman) console.log(`  - ${f}`);
}
if (missedAi.length) {
  console.log("missed AI:");
  for (const f of missedAi) console.log(`  - ${f}`);
}
if (modelMisses.length) {
  console.log(`model-judge misses (model < 0.4 on AI items): ${modelMisses.length}`);
  for (const f of modelMisses.slice(0, 8)) console.log(`  - ${f}`);
}
