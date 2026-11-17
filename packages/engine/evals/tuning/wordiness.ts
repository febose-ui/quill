import { mk, type V2Item } from "../heldout-v2/types.js";

/**
 * Independent TUNING set for wordiness. None of these sentences appear in the
 * held-out v2 set; they were written from general knowledge of redundancy.
 * Rules may be developed against this file only.
 */
export const TUNING_WORDINESS: V2Item[] = [
  mk("tw-01", "essay", "en-US", "[[Each and every|Every]] student must submit the form.", "clarity_wordiness"),
  mk("tw-02", "essay", "en-GB", "The [[past history|history]] of the region is complex.", "clarity_wordiness"),
  mk("tw-03", "email", "en-US", "These are the [[basic fundamentals|fundamentals]] of the method.", "clarity_wordiness"),
  mk("tw-04", "technical", "en-US", "It is [[absolutely essential|essential]] to back up the database.", "clarity_wordiness"),
  mk("tw-05", "essay", "en-GB", "The [[close proximity|proximity]] of the two sites helped trade.", "clarity_wordiness"),
  mk("tw-06", "email", "en-US", "In [[my personal opinion|my opinion]], the plan will fail.", "clarity_wordiness"),
  mk("tw-07", "essay", "en-GB", "[[First and foremost|First]], we need reliable data.", "clarity_wordiness"),
  mk("tw-08", "email", "en-US", "We should [[make a decision|decide]] before the deadline.", "clarity_wordiness"),
  mk("tw-09", "technical", "en-GB", "The tool has [[the ability to|can]] export the results.", "clarity_wordiness"),
  mk("tw-10", "essay", "en-US", "[[Subsequent to|After]] the trial, the data was reviewed.", "clarity_wordiness"),
  mk("tw-11", "email", "en-US", "Please [[make an inquiry|ask]] about the missing invoice.", "clarity_wordiness"),
  mk("tw-12", "essay", "en-GB", "The report gives a [[comprehensive overview|summary]] of the project.", "clarity_wordiness"),
  mk("tw-13", "technical", "en-US", "We need to [[conduct a test of|test]] the new parser.", "clarity_wordiness"),
  mk("tw-14", "chat", "en-US", "Let me [[give you a call|call you]] after lunch.", "clarity_wordiness"),
  mk("tw-15", "essay", "en-US", "The [[final outcome|outcome]] was widely predicted.", "clarity_wordiness"),
];

/** Clean near-misses: none of these may be flagged after a fix. */
export const TUNING_CLEAN: V2Item[] = [
  "Each participant received a copy of the questionnaire.",
  "The history of the region is well documented.",
  "Students learn the fundamentals of programming in the first term.",
  "Essential equipment was delivered before the experiment began.",
  "The proximity of the stations made the journey shorter.",
  "My opinion has not changed since the earlier discussion.",
  "First, we need to check the assumptions behind the model.",
  "The committee will decide after reviewing all the evidence.",
  "The system can export results in several formats.",
  "After the trial, the research team reviewed the data carefully.",
  "Please ask the supplier about the missing invoice.",
  "The summary was circulated to everyone on the mailing list.",
  "We will test the new parser with the existing fixtures.",
  "I will call you after lunch once the meeting has finished.",
  "The outcome of the election was closer than expected.",
].map((text, index) => mk(`tc-${String(index + 1).padStart(2, "0")}`, "essay", "en-US", text));

export const TUNING_SET: V2Item[] = [...TUNING_WORDINESS, ...TUNING_CLEAN];
