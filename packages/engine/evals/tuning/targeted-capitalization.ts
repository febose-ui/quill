import { mk, type V2Item } from "../heldout-v2/types.js";

/**
 * Independent TUNING set for unambiguous proper-noun capitalisation.
 * None of these sentences appear in the held-out v2 set; they were written
 * from general knowledge. Only a CLOSED list of unambiguous proper nouns is
 * used, and every rule requires a narrow context preposition so generic
 * lowercase words are never flagged. Rules may be developed against this file
 * only.
 *
 * Deliberately EXCLUDED from the lists because they have a valid lowercase,
 * non-proper-noun meaning: march (verb/noun), may (modal), august (adjective),
 * china (porcelain), turkey (bird), jordan / georgia (names & places).
 */

export const TUNING_CAPITALIZATION: V2Item[] = [
  // Months (unambiguous set with a context preposition)
  mk("tcap-01", "essay", "en-US", "The summit takes place in [[january|January]] next year.", "capitalization"),
  mk("tcap-02", "email", "en-GB", "The final report is due in [[november|November]].", "capitalization"),
  mk("tcap-03", "essay", "en-US", "The festival starts in [[september|September]].", "capitalization"),
  // Cities
  mk("tcap-04", "email", "en-US", "We moved to [[london|London]] last spring.", "capitalization"),
  mk("tcap-05", "technical", "en-GB", "Our team will travel to [[tokyo|Tokyo]] in April.", "capitalization"),
  // Countries
  mk("tcap-06", "essay", "en-US", "She has lived in [[france|France]] for years.", "capitalization"),
  mk("tcap-07", "email", "en-GB", "They import the parts from [[japan|Japan]].", "capitalization"),
  // Company name
  mk("tcap-08", "technical", "en-US", "He accepted a job at [[microsoft|Microsoft]].", "capitalization"),
];

/** Clean near-misses: none of these may be flagged after a fix. */
export const TUNING_CAPITALIZATION_CLEAN: V2Item[] = [
  "We will march in the parade next week.",
  "May I borrow your notes before the exam?",
  "The august visitor was greeted warmly.",
  "She collected fine china from the market.",
  "We had turkey for dinner with our neighbours.",
  "The meeting has been moved to January.",
  "She visited London last spring with her sister.",
  "He still works at Microsoft in the city.",
  "Let's meet in the morning before the rush.",
  "Travel to the coast takes about an hour.",
  "The package arrived from abroad late yesterday.",
  "We walked around the lake before dinner.",
  "The duke's march through the city was peaceful.",
  "Please be there by Friday afternoon.",
  "The team flew to Berlin in October for the conference.",
  "The schedule for this month is already crowded with meetings.",
].map((text, index) => mk(`tcapc-${String(index + 1).padStart(2, "0")}`, "essay", "en-US", text));

export const TUNING_CAPITALIZATION_SET: V2Item[] = [
  ...TUNING_CAPITALIZATION,
  ...TUNING_CAPITALIZATION_CLEAN,
];
