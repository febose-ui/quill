import { mk, type V2Item } from "../heldout-v2/types.js";

/**
 * Independent TUNING set for high-confidence, exact-word spelling mistakes.
 * None of these sentences appear in the held-out v2 set; they were written
 * from general knowledge of common English misspellings. Every pattern is an
 * exact whole-word match so no valid word can be caught by a fuzzy prefix.
 * Rules may be developed against this file only.
 */

export const TUNING_SPELLING: V2Item[] = [
  mk("tsp-01", "essay", "en-US", "The [[goverment|government]] office opens at nine.", "spelling"),
  mk("tsp-02", "email", "en-GB", "The storm [[occured|occurred]] without any warning.", "spelling"),
  mk("tsp-03", "chat", "en-US", "She was [[definately|definitely]] late again.", "spelling"),
  mk("tsp-04", "essay", "en-US", "We need to [[accomodate|accommodate]] twelve guests.", "spelling"),
  mk("tsp-05", "email", "en-GB", "Is a visa [[neccessary|necessary]] for that trip?", "spelling"),
  mk("tsp-06", "chat", "en-US", "They booked a table at the [[restaraunt|restaurant]].", "spelling"),
  mk("tsp-07", "essay", "en-US", "I don't know [[wich|which]] option to pick.", "spelling"),
  // Capitalised variant proves case preservation on a sentence-initial typo.
  mk("tsp-08", "email", "en-US", "[[Goverment|Government]] funding was announced today.", "spelling"),
  // Inflected/adjectival neighbours that share a stem but are spelled correctly.
  mk("tsp-09", "technical", "en-US", "The system will [[recieve|receive]] the update overnight.", "spelling"),
];

/** Clean near-misses: none of these may be flagged after a fix. */
export const TUNING_SPELLING_CLEAN: V2Item[] = [
  "The government office opens at nine.",
  "The storm occurred without any warning.",
  "She was definitely on time for once.",
  "We can accommodate eight people in the hall.",
  "Is a passport necessary for that trip?",
  "They booked a table at the restaurant near the park.",
  "I know which option to pick.",
  "Accommodation was arranged for the guests.",
  "The government's new policy was debated at length.",
  "Occurrences of the error were rare that year.",
  "Which route should we take to the coast?",
  "The necessary forms are on the front desk.",
  "The committee will receive the report on Monday.",
  "A definite answer arrived before the meeting.",
  "The restaurant has been open for many years.",
].map((text, index) => mk(`tspc-${String(index + 1).padStart(2, "0")}`, "essay", "en-US", text));

export const TUNING_SPELLING_SET: V2Item[] = [...TUNING_SPELLING, ...TUNING_SPELLING_CLEAN];
