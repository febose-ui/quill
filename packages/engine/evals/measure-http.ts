/** Serial, cold-text HTTP /check evaluation on frozen v2. No tuning. */
import fs from "node:fs";
import { HELDOUT_V2 } from "./heldout-v2/index.js";
import { scoreItems } from "./heldout-v2/harness.js";
import type { Suggestion } from "../src/types.js";
const result = await scoreItems(
  HELDOUT_V2,
  async (item) => {
    const res = await fetch("http://127.0.0.1:8730/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: item.text, language: item.language }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return ((await res.json()) as { suggestions: Suggestion[] }).suggestions;
  },
  "http-check",
  "configured fast route (Haiku with existing fallback)",
);
console.log({
  overall: result.overall,
  cleanFlags: result.falseFlagRatePct,
  p95Ms: result.p95Ms,
  errors: result.errors,
});
fs.writeFileSync(
  "../../docs/engine/evals-history/continuation-http.json",
  JSON.stringify(
    {
      ...result,
      note: "Freshly restarted service, default goals. HTTP error count cannot reveal AI errors swallowed by existing server degradation or identify fallback use.",
    },
    null,
    2,
  ),
);
