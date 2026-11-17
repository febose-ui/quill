/** User-facing combined pipeline clean-pass on the existing 44 hard negatives. */
import fs from "node:fs";
import { CLEAN_NEGATIVE_CONTROLS } from "./dataset.js";
import { analyzeWithAI } from "../src/ai/analyzer.js";
import { runStyleRules } from "../src/rules/style-rules.js";
import { mergeAndRankSuggestions } from "../src/engine/merge.js";
import { withLocalLanguageTool } from "./heldout-v2/lt.js";
import { retryUpstream } from "./heldout-v2/retry.js";
const stats = { failures: 0, retries: 0 };
const flaggedItems: unknown[] = [];
let flagged = 0,
  errors = 0;
await withLocalLanguageTool(async (check) => {
  for (const item of CLEAN_NEGATIVE_CONTROLS) {
    try {
      const [lt, ai] = await Promise.all([
        check(item.text, item.language),
        retryUpstream(
          () =>
            analyzeWithAI({
              text: item.text,
              goals: item.goals,
              language: item.language,
              modelOverride: "claude-haiku-5-5",
              skipCache: true,
            }),
          stats,
        ),
      ]);
      const suggestions = mergeAndRankSuggestions(
        [...runStyleRules({ text: item.text, goals: item.goals }), ...lt],
        ai.suggestions,
      );
      if (suggestions.length) {
        flagged++;
        flaggedItems.push({ id: item.id, suggestions });
      }
    } catch {
      errors++;
    }
  }
});
const result = {
  config: "rules + local LanguageTool + claude-haiku-5-5 (register goals)",
  flaggedItems,
  count: CLEAN_NEGATIVE_CONTROLS.length,
  flagged,
  errors,
  cleanPassPct:
    (100 * (CLEAN_NEGATIVE_CONTROLS.length - flagged - errors)) /
    CLEAN_NEGATIVE_CONTROLS.length,
  ...stats,
};
console.log(result);
fs.writeFileSync(
  "../../docs/engine/evals-history/continuation-combined-hard-negatives.json",
  JSON.stringify(result, null, 2),
);
