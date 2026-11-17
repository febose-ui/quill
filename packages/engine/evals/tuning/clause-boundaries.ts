/** Fresh clause-boundary tuning cases; never derived from heldout-v2. */
export const SPLICES = [
  "It was chilly, we were unprepared.",
  "She is exhausted, he is restless.",
  "They were impatient, I was nervous.",
  "We are ready, it is late.",
];
export const CLEAN_BOUNDARIES = [
  "Although it was chilly, we were unprepared.",
  "If she is exhausted, he is restless.",
  "It was chilly; we were unprepared.",
  "She is exhausted, but he is restless.",
  "It was chilly, windy and wet.",
  '"It was chilly, we were unprepared," she wrote.',
  "Because I said so.",
  "Ready when you are!",
  "He asked whether she is exhausted, he is unsure.",
  "As it was chilly, we were unprepared.",
];

/** Prompt examples authored here, separately from frozen validation data. */
export const PROMPT_BOUNDARIES = [
  {
    text: "Although the measurements were repeated.",
    register: "essay",
    issue:
      "dependent-clause fragment; request a main clause without inventing facts",
  },
  { text: "Ready when you are!", register: "chat", issue: null },
  { text: "gonna make tea, back in ten", register: "chat", issue: null },
  { text: "Your doing fine", register: "chat", issue: "Your -> You’re" },
];
