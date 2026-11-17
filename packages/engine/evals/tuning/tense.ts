import { mk, type V2Item } from "../heldout-v2/types.js";

/** Independently authored tense errors; none are copied from held-out data. */
export const TUNING_TENSE: V2Item[] = [
  mk("ht-01", "chat", "en-US", "I [[have went|have gone]] to that museum before.", "tense"),
  mk("ht-02", "email", "en-GB", "She [[has wrote|has written]] three reports this week.", "tense"),
  mk("ht-03", "chat", "en-US", "They [[was waiting|were waiting]] outside the station.", "tense"),
  mk("ht-04", "essay", "en-GB", "By the time we arrived, the film [[start|had started]].", "tense"),
  mk("ht-05", "email", "en-US", "He [[didn't went|didn't go]] to the meeting yesterday.", "tense"),
];

export const TUNING_TENSE_CLEAN: V2Item[] = [
  "I have gone to that museum twice already.",
  "She has written three reports since Monday.",
  "They were waiting outside when the bus arrived.",
  "The film had started before we reached the cinema.",
  "He didn't go to the meeting because he was ill.",
  "We have been waiting for the results since last week.",
  "By the time the train left, we had finished our coffee.",
  "She was reading a book while the children played outside.",
].map((text, index) => mk(`htc-${String(index + 1).padStart(2, "0")}`, "email", "en-US", text));
