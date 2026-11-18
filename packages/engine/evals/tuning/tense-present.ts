import { mk, type V2Item } from "../heldout-v2/types.js";

/**
 * Independently authored tense-clean tuning items (2026-11-18).
 *
 * Found via a real student flow: short, context-free simple-present sentences
 * like "I receive the letter." were flagged by the AI path as needing past
 * tense ("received"), even though bare simple present is correct English with
 * no in-text time marker. These items exercise that phenomenon; none are
 * copied from held-out data.
 */
export const TUNING_TENSE_PRESENT_POSITIVES: V2Item[] = [
  // Real tense errors: the past-time evidence is IN the sentence.
  mk("htp-01", "email", "en-US", "Yesterday I [[receive|received]] your email about the invoice.", "tense"),
  mk("htp-02", "email", "en-GB", "Last week she [[send|sent]] the draft to the whole team.", "tense"),
  mk("htp-03", "chat", "en-US", "We [[receive|received]] the package two days ago.", "tense"),
];

export const TUNING_TENSE_PRESENT_CLEAN: V2Item[] = [
  // Bare simple present, no time marker: correct as written, must stay clean.
  "I receive the letter.",
  "I receive your email.",
  "I receive it.",
  "She sends the report every Friday.",
  "They walk to school together.",
  "The library opens at nine.",
  "He reads the newspaper each morning.",
  "We receive the goods.",
  "I receive the letter and reply the same day.",
  "The committee reviews every application carefully.",
].map((text, index) =>
  mk(`tpc-${String(index + 1).padStart(2, "0")}`, "email", "en-US", text),
);
