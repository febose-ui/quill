/** Probe the judge on specific corpus items (manual debugging). */
import { AI_CORPUS } from "./corpus-ai.js";
import { HUMAN_CORPUS } from "./corpus-human.js";
import { deepScanAiWriting } from "../../src/ai-detection/index.js";

const ids = process.argv.slice(2);
for (const id of ids) {
  const item = AI_CORPUS.find((a) => a.id === id) ?? HUMAN_CORPUS.find((h) => h.id === id);
  if (!item) continue;
  const r = await deepScanAiWriting(item.text);
  console.log(`\n== ${id}`);
  console.log("   model:", r.model?.likelihood ?? "(offline)", "| offline:", !!r.offline);
  for (const reason of r.model?.reasons ?? []) console.log("   -", reason);
  console.log("   local:", r.local.likelihood, "fused:", r.verdict.likelihood, `(${r.verdict.label})`);
}
