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
  {
    text: "We watched the match at the Estádio Nacional.",
    original: "Estádio",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "Studio",
  },
  {
    text: "The path follows the Praia da Rocha cliffs.",
    original: "da",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "the",
  },
  {
    text: "Her thesis cites Sørensen-Dahl twice.",
    original: "Sørensen-Dahl",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
  },
  {
    text: "They sailed past Setúbal at dawn.",
    original: "Setúbal",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "Setup",
  },
  {
    text: "The painting hung beside a Vincent van der Berg sketch.",
    original: "van",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "can",
  },
  {
    text: "Set orderCount to zero before the loop.",
    original: "orderCount",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "order Count",
  },
  {
    text: "The ensuite needs a new tap.",
    original: "ensuite",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
  },
  {
    text: "She plays sudoku on the train.",
    original: "sudoku",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "Sudoku",
  },
  {
    text: "I read it as an ebook.",
    original: "ebook",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "e-book",
  },
  {
    text: "The food was ok.",
    original: "ok",
    message: "In American English, this is written differently.",
    issueType: "locale-violation",
    category: "AMERICAN_ENGLISH",
    replacement: "OK",
  },
  {
    text: "Add 2 tbsp of soy sauce.",
    original: "tbsp",
    message: "Possible agreement error.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "tbsps",
  },
  {
    text: "Add a tsp of salt.",
    original: "tsp",
    message: "Possible spelling mistake found.",
    issueType: "misspelling",
    category: "TYPOS",
    replacement: "TSP",
  },
];
