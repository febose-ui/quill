import { mk, type V2Item } from "../heldout-v2/types.js";

/**
 * Independent TUNING set for run-on/fragment recall (2026-11-18). None of
 * these sentences are copied from held-out data; they are authored from
 * general knowledge of the student patterns the existing rules do not cover:
 *
 *  A. comma splices with conjunctive adverbs that lack the trailing comma and
 *     are NOT therefore/moreover (consequently, nevertheless, nonetheless) -
 *     the existing rules only cover ", however," (trailing comma) and
 *     therefore/moreover. "hence", "thus", "instead" and "otherwise" are
 *     deliberately excluded: each has a valid non-splice reading ("hence the
 *     delay", "thus far", "instead of", "otherwise interesting").
 *  B. comma splices with a NOUN subject before the comma ("The bus was
 *     late, we missed the class.") - COPULAR_COMMA_SPLICE only matches
 *     pronoun subjects;
 *  C. sentence fragments that are subordinate clauses standing alone
 *     ("Although the results were clear.") in formal prose.
 *
 * The clean near-misses include the valid constructions a naive pattern would
 * wrongly flag: "thus far", "however + adjective", "instead of", "otherwise"
 * as "in other respects", short valid casual fragments, and questions.
 */
export const TUNING_RUNON2: V2Item[] = [
  mk(
    "tr2-01",
    "essay",
    "en-US",
    "The trial was cancelled, [[consequently the|consequently; the]] team paused the project.",
    "runon_fragment",
  ),
  mk(
    "tr2-02",
    "essay",
    "en-GB",
    "Funding was cut, [[nevertheless the|nevertheless; the]] study continued for one more term.",
    "runon_fragment",
  ),
  mk(
    "tr2-04",
    "essay",
    "en-US",
    "The samples were small, [[nonetheless the|nonetheless; the]] findings were consistent.",
    "runon_fragment",
  ),
  mk(
    "tr2-05",
    "essay",
    "en-GB",
    "The bus was late[[,|;]] we missed the first class.",
    "runon_fragment",
  ),
  mk(
    "tr2-06",
    "essay",
    "en-US",
    "The results were clear[[,|;]] the committee approved the proposal.",
    "runon_fragment",
  ),
  mk(
    "tr2-07",
    "essay",
    "en-US",
    "The lecture was late[[,|;]] the students missed their connection.",
    "runon_fragment",
  ),
  mk(
    "tr2-08",
    "essay",
    "en-GB",
    "[[Although the survey was completed.|Although the survey was completed, the response rate stayed low.]]",
    "runon_fragment",
  ),
  mk(
    "tr2-09",
    "essay",
    "en-US",
    "[[While the results were encouraging.|While the results were encouraging, the sample was too small.]]",
    "runon_fragment",
  ),
];

/** Clean near-misses: none of these may be flagged after a fix. */
export const TUNING_RUNON2_CLEAN: V2Item[] = [
  "The trial was cancelled; consequently, the team paused the project.",
  "Consequently, the team paused the project after the trial was cancelled.",
  "The trial was cancelled. Consequently, the team paused the project.",
  "The bridge was closed, hence the delay.",
  "The deadline moved, hence the short review window.",
  "The work is unfinished and, thus far, the survey supports the early view.",
  "However hard the test seems, keep working through every section.",
  "He walked slowly, instead of running to catch the bus.",
  "The task is hard, otherwise the students would not need help.",
  "Because the bus was late, we missed the first class.",
  "The bus was late, so we missed the first class.",
  "The bus was late; we missed the first class.",
  "The bus was late, but the teacher let us in.",
  "Although the results were clear, the committee delayed the decision.",
  "Although the survey was completed, the response rate stayed low.",
  "While the results were encouraging, the sample was too small to publish.",
  "The survey was completed after the deadline. The results were surprising.",
  "When the lecture ran late, the students missed their connection.",
  "Ready when you are!",
  "Is the bus late?",
  "Gonna make tea, back in ten.",
  "The meeting was long, with three agenda items discussed in detail.",
].map((text, index) =>
  mk(`tr2c-${String(index + 1).padStart(2, "0")}`, "essay", "en-US", text),
);

export const TUNING_RUNON2_SET: V2Item[] = [
  ...TUNING_RUNON2,
  ...TUNING_RUNON2_CLEAN,
];
