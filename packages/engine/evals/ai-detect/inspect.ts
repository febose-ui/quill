/** Dump the firing features for specific corpus items (debug helper). */
import { HUMAN_CORPUS } from "./corpus-human.js";
import { AI_CORPUS } from "./corpus-ai.js";
import { scoreParts } from "../../src/ai-detection/detector.js";

const wanted = process.argv.slice(2);
for (const id of wanted) {
  const item =
    HUMAN_CORPUS.find((h) => h.id === id) ??
    AI_CORPUS.find((a) => a.id === id);
  if (!item) {
    console.log(`?? ${id} not found`);
    continue;
  }
  const parts = scoreParts(item.text);
  console.log(`== ${id}  net=${parts ? parts.net.toFixed(2) : "short"}`);
  for (const s of parts?.ai ?? []) console.log(`   + ${s.id} ${s.value} | ${s.detail.slice(0, 80)}`);
  for (const s of parts?.human ?? []) console.log(`   - ${s.id} ${s.value}`);
}
