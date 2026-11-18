/** Fresh tuning controls for the LT adapter; no frozen examples. */
export const LT_PRECISION_CONTROLS = [
  {
    text: "We call `cacheFoo` twice.",
    original: "cacheFoo",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
  },
  {
    text: "Use `boundedRetry` in this branch.",
    original: "boundedRetry",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
  },
  {
    text: "ngl, the new sketch looks neat.",
    original: "ngl",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
  },
  {
    text: "Attach the repro to the ticket.",
    original: "repro",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
  },
  {
    text: "We are gonna leave after breakfast.",
    original: "gonna",
    message: "The word gonna is informal.",
    issueType: "style",
  },
  {
    text: "The gathering was low key today.",
    original: "low key",
    message: "This word is normally spelled with a hyphen.",
    issueType: "misspelling",
    replacement: "low-key",
  },
  {
    text: "I made tea and we ate pie.",
    original: " and",
    message:
      "Use a comma before and (unless they are closely connected and short).",
    issueType: "typographical",
  },
  {
    text: "I support Benfica in the league this year.",
    original: "Benfica",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    replacement: "Benefice",
  },
];
