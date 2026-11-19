/** Fresh tuning controls for the LT adapter; no frozen examples. */
export type LtPrecisionControl = {
  text: string;
  original: string;
  message: string;
  issueType: string;
  /** LT rule category id (e.g. "TYPOS" for Hunspell guesses). */
  category?: string;
  replacement?: string;
};

export const LT_PRECISION_CONTROLS: LtPrecisionControl[] = [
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
    category: "TYPOS",
    replacement: "Benefice",
  },
  {
    text: "Benfica won the league this year.",
    original: "Benfica",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "Benefice",
  },
  {
    text: "WE SUPPORT BENFICA AND THE TEAM.",
    original: "BENFICA",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "BENEFICE",
  },
  {
    text: "We met at the cafe and read the menu.",
    original: "cafe",
    message: "Possible spelling mistake found.",
    issueType: "typographical",
    replacement: "café",
  },
  {
    text: "The entree menu looked good tonight.",
    original: "entree",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    replacement: "entrée",
  },
  {
    text: "We deploy with npm and yarn daily.",
    original: "npm",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
  },
  {
    text: "The ticket costs 5 pounds at the door.",
    original: "5 pounds",
    message: "Consider converting the unit.",
    issueType: "style",
    replacement: "5 pounds (2.27 kg)",
  },
  {
    text: "I wanna go home after the movie.",
    original: "wanna",
    message: "The word wanna is informal.",
    issueType: "style",
  },
];
