import type { Goals } from "../src/types.js";
import type { EvalItem } from "./dataset.js";

/**
 * Held-out evaluation set — deliberately NOT used while writing the local
 * rules. It tests generalisation to new sentences and, importantly, includes
 * realistic mistakes the current rules miss and near-miss clean prose that
 * could expose over-fitted patterns.
 *
 * Run with: pnpm --filter engine test (tests/heldout.test.ts)
 */
const GOALS: Goals = {
  audience: "knowledgeable",
  formality: "neutral",
  domain: "business",
  intent: "inform",
};

function item(id: string, text: string, targets: string[]): EvalItem {
  return {
    id,
    genre: "slack",
    language: "en-US",
    goals: GOALS,
    text,
    expectedFixes: targets.map((target) => ({ target })),
  };
}

/** Mistakes embedded in fresh sentences; some are known current-rule misses. */
export const HELDOUT_MISTAKES: EvalItem[] = [
  item("ho-01", "We recieved the report late on Tuesday.", ["recieved"]),
  item("ho-02", "Please send the seperate invoice tomorrow.", ["seperate"]),
  item("ho-03", "Revert the change untill the tests pass.", ["untill"]),
  item("ho-04", "That was thier final answer.", ["thier"]),
  item("ho-05", "A wierd error appeared in production.", ["wierd"]),
  item("ho-06", "Call me befor the standup.", ["befor"]),
  item("ho-07", "We transfered the files yesterday.", ["transfered"]),
  item("ho-08", "This is a convience store.", ["convience"]),
  item("ho-09", "The enviroment variable is missing.", ["enviroment"]),
  item("ho-10", "I am intrested in the result.", ["intrested"]),
  item("ho-11", "I cant beleive the numbers.", ["beleive"]),
  item("ho-12", "The team has lead the effort before.", ["has lead"]),
  item("ho-13", "Between you and I, the deploy went badly.", ["Between you and I"]),
  item("ho-14", "We must use the principle reason for the delay.", ["principle reason"]),
  item("ho-15", "Meet me on friday for coffee.", ["on friday"]),
  item(
    "ho-16",
    "Neither the logs nor the metrics shows the fault.",
    ["Neither the logs nor the metrics shows"],
  ),
  item("ho-17", "The design and code improves each release.", ["and code improves"]),
  item("ho-18", "It is too set up the tool.", ["too set"]),
  item("ho-19", "Your using the wrong account.", ["Your using"]),
  item("ho-20", "We are loosing customers.", ["loosing"]),
];

/** Clean prose with near-miss phrasings that a rule tuned to the eval corpus might flag. */
export const HELDOUT_CLEAN: EvalItem[] = [
  "Their results were consistent with the model.",
  "There were several results in the spreadsheet.",
  "Between you and me, the deploy went badly.",
  "She has led the team before.",
  "Meet me on Friday for coffee.",
  "Neither the logs nor the metrics show the fault.",
  "The design and code improve each release.",
  "It is too soon to set up the tool.",
  "The environment variable is missing.",
  "I am interested in the result.",
  "I can believe the numbers.",
  "We are losing customers.",
  "Please send the separate report.",
  "Call me before the meeting.",
  "The transfer occurred yesterday.",
  "This is a convenient store.",
].map((text, index) => item(`hc-${String(index + 1).padStart(2, "0")}`, text, []));

export const HELDOUT_DATASET: EvalItem[] = [...HELDOUT_MISTAKES, ...HELDOUT_CLEAN];
