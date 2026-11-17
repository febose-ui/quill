import { mk, type V2Item } from "../heldout-v2/types.js";

/**
 * Independent TUNING set for a NARROW comma-splice phenomenon: two complete
 * clauses joined by a comma plus the conjunctive adverbs "therefore" /
 * "moreover" with NO trailing comma after the adverb. The existing
 * COMMA_SPLICE_HOWEVER rule only covers the "..., however, ..." form (with a
 * trailing comma), so these are genuinely different. "therefore" and
 * "moreover" can never act as degree adverbs, so the pattern is safe.
 * None of these sentences appear in the held-out v2 set.
 */

export const TUNING_RUNON: V2Item[] = [
  mk(
    "trun-01",
    "essay",
    "en-US",
    "The sample was [[small, therefore the|small; therefore, the]] results are tentative.",
    "runon_fragment",
  ),
  mk(
    "trun-02",
    "essay",
    "en-GB",
    "The evidence was [[limited, moreover the|limited; moreover, the]] trend was clear.",
    "runon_fragment",
  ),
  mk(
    "trun-03",
    "email",
    "en-US",
    "The road was [[blocked, therefore we|blocked; therefore, we]] took a different route.",
    "runon_fragment",
  ),
];

/** Clean near-misses: none of these may be flagged after a fix. */
export const TUNING_RUNON_CLEAN: V2Item[] = [
  "The sample was small; therefore, the results are tentative.",
  "The sample was small. Therefore, the results are tentative.",
  "Therefore, the results are tentative.",
  "The results were clear, so the team moved on.",
  "Because the sample was small, the results are tentative.",
  "The results were clear. However, the team continued.",
  "We therefore adjusted the method after the review.",
  "The route was blocked, but the driver found another way.",
  "The evidence was limited, yet the conclusion held.",
  "Moreover, the second trial confirmed the first result.",
].map((text, index) => mk(`trunc-${String(index + 1).padStart(2, "0")}`, "essay", "en-US", text));

export const TUNING_RUNON_SET: V2Item[] = [...TUNING_RUNON, ...TUNING_RUNON_CLEAN];
