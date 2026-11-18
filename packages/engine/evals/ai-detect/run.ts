/** Report AI-detection quality on the tuning and frozen splits separately. */
import { buildDataset, measure, splitOf } from "./harness.js";

const dataset = buildDataset();
const tuning = dataset.filter((d) => splitOf(d.id) === "tuning");
const frozen = dataset.filter((d) => splitOf(d.id) === "frozen");

const report = (name: string, items: typeof dataset) => {
  const m = measure(items);
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  console.log(`\n=== ${name} (${m.items} items: ${m.aiItems} AI / ${m.humanItems} human) ===`);
  console.log(`accuracy ${pct(m.accuracy)}  AUC ${m.auc.toFixed(3)}`);
  console.log(`recall@0.5 ${pct(m.recall)}  FPR@0.5 ${pct(m.fpr)}`);
  console.log(`recall@0.4 ${pct(m.recallMedium)}  FPR@0.4 ${pct(m.fprMedium)}`);
  console.log(`recall@0.7 ${pct(m.recallHigh)}  FPR@0.7 ${pct(m.fprHigh)}`);
  if (m.short) {
    console.log(
      `short (<=120 words): ${m.short.items} items, accuracy ${pct(m.short.accuracy)}, recall ${pct(m.short.recall)}, FPR ${pct(m.short.fpr)}`,
    );
  }
  if (m.flaggedHuman.length) {
    console.log("flagged human items:");
    for (const f of m.flaggedHuman) console.log(`  - ${f.id} (${f.genre}) p=${f.likelihood}`);
  }
  if (m.missedAi.length) {
    console.log("missed AI items:");
    for (const x of m.missedAi.slice(0, 12)) console.log(`  - ${x.id} (${x.model}) p=${x.likelihood}`);
  }
};

report("TUNING", tuning);
report("FROZEN", frozen);
