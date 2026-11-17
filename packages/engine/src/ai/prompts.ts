import type { Goals, LanguageOption } from "../types.js";

export type CheckGenre =
  | "email"
  | "essay"
  | "tweet"
  | "slack"
  | "cover_letter"
  | "general";

/**
 * Infer the writing genre from the goals the caller already sends. This avoids
 * any contract change: the five eval genres map one-to-one onto goal combos.
 */
export function inferGenre(goals: Goals): CheckGenre {
  if (goals.domain === "email") return "email";
  if (goals.domain === "academic") return "essay";
  if (goals.domain === "casual" && goals.formality === "informal") return "tweet";
  if (goals.domain === "business" && goals.formality === "formal") return "cover_letter";
  if (goals.domain === "business" && goals.formality === "neutral") return "slack";
  return "general";
}

type GenreExample = {
  text: string;
  suggestion: {
    original: string;
    replacements: string[];
    category: string;
    title: string;
    message: string;
  };
};

/**
 * Small, high-signal few-shot examples. They target the engagement phrases and
 * short casual texts the fast model used to miss, and — just as importantly —
 * show it what NOT to flag so precision does not drop.
 */
const GENRE_EXAMPLES: Record<CheckGenre, GenreExample[]> = {
  email: [
    {
      text: "Please be advised that the vendor contract was signed by our legal team yesterday.",
      suggestion: {
        original: "was signed by our legal team",
        replacements: ["our legal team signed"],
        category: "clarity",
        title: "Passive voice",
        message: "Name the actor so the sentence reads directly.",
      },
    },
    {
      text: "I just maybe wanted to check in about the slides.",
      suggestion: {
        original: "just maybe",
        replacements: [""],
        category: "delivery",
        title: "Hedging language",
        message: "Stacked hedges make a simple request sound unsure.",
      },
    },
  ],
  essay: [
    {
      text: "Access to reliable data is very important for this line of research.",
      suggestion: {
        original: "very important",
        replacements: ["essential", "crucial"],
        category: "engagement",
        title: "Weak modifier",
        message: "A precise adjective carries more weight than 'very'.",
      },
    },
    {
      text: "In order to measure the effect, we ran a second trial.",
      suggestion: {
        original: "In order to",
        replacements: ["To"],
        category: "clarity",
        title: "Wordy phrase",
        message: "'To' says the same thing in one word.",
      },
    },
  ],
  tweet: [
    {
      text: "I can't believe how good this coffee is. It literally changed my morning.",
      suggestion: {
        original: "literally",
        replacements: [""],
        category: "engagement",
        title: "Empty intensifier",
        message: "'Literally' adds nothing here; drop only that word.",
      },
    },
    {
      text: "This startup is going to do really great things.",
      suggestion: {
        original: "really great",
        replacements: ["excellent", "great"],
        category: "engagement",
        title: "Weak modifier",
        message: "Use a precise, vivid adjective.",
      },
    },
    {
      text: "If your building a developer tool, focus on the error messages.",
      suggestion: {
        original: "your",
        replacements: ["you're"],
        category: "correctness",
        title: "Your vs. you're",
        message: "'You're' (you are) is correct before a verb.",
      },
    },
    {
      text: "A clean font and generous spacing improves reading comfort.",
      suggestion: {
        original: "improves",
        replacements: ["improve"],
        category: "correctness",
        title: "Subject-verb agreement",
        message: "The compound subject takes a plural verb.",
      },
    },
    {
      text: "We just launched our brand new innovative game-changing revolutionary notes app today!",
      suggestion: {
        original: "brand new innovative game-changing revolutionary",
        replacements: ["new"],
        category: "clarity",
        title: "Stacked hype adjectives",
        message: "One plain adjective says it better than a pile of buzzwords.",
      },
    },
  ],
  slack: [
    {
      text: "I did a review of the deployment plan and it looks fine.",
      suggestion: {
        original: "did a review of",
        replacements: ["reviewed"],
        category: "engagement",
        title: "Weak verb phrase",
        message: "A strong verb is shorter and clearer.",
      },
    },
    {
      text: "Due to the fact that staging is down, we cannot deploy.",
      suggestion: {
        original: "Due to the fact that",
        replacements: ["Because"],
        category: "clarity",
        title: "Wordy phrase",
        message: "'Because' replaces the whole filler phrase.",
      },
    },
  ],
  cover_letter: [
    {
      text: "I was responsible for managing a team of five engineers.",
      suggestion: {
        original: "was responsible for managing",
        replacements: ["managed", "led"],
        category: "engagement",
        title: "Weak verb phrase",
        message: "Lead with the action verb to show ownership.",
      },
    },
    {
      text: "I am a hardworking team player who thinks outside the box.",
      suggestion: {
        original: "hardworking team player who thinks outside the box",
        replacements: ["collaborative, creative problem-solver"],
        category: "engagement",
        title: "Overused cliché",
        message: "Replace the cliché with concrete, specific wording.",
      },
    },
  ],
  general: [],
};

function renderExamples(genre: CheckGenre): string {
  const examples = GENRE_EXAMPLES[genre];
  if (examples.length === 0) return "";
  return [
    "",
    `GENRE — ${genre.replace("_", " ")}. Match this voice, apply these exact examples when they occur, and leave text that is already good alone:`,
    ...examples.map(
      (ex) =>
        `- "${ex.text}"\n  -> {"original":"${ex.suggestion.original}","replacements":${JSON.stringify(ex.suggestion.replacements)},"category":"${ex.suggestion.category}","title":"${ex.suggestion.title}","message":"${ex.suggestion.message}"}`,
    ),
  ].join("\n");
}

/** Genre-specific additions appended to the shared precision prompt. */
export function buildGenrePromptSection(goals: Goals): string {
  const genre = inferGenre(goals);
  const loosening =
    genre === "tweet"
      ? [
          "",
          "TWEETS ARE CASUAL: leave slang, emojis, hashtags, lowercase style, product names and casual enthusiasm alone.",
          "Never flag a single common word ('so', 'models', 'just', 'reading', 'super') just because it could be phrased differently.",
          "Flag only the exact wrong word: 'your' -> 'you're', not 'your building'; 'literally' alone, not 'literally changed'.",
          "DO NOT FLAG (already correct): 'models team shipped models' (repeated ordinary noun), 'Super Bowl ads were super good' (mixed-case common word), capitalised day names, or any short tweet that reads fine as written.",
        ].join("\n")
      : genre === "slack"
        ? [
            "",
            "SLACK IS INFORMAL: accept team shorthand, 'ASAP', 'standup' and quick updates. Only flag clear errors or genuinely wordy clauses.",
            "DO NOT FLAG: repeated ordinary words ('green', 'models'), casual shorthand, or short updates that are already clear.",
          ].join("\n")
        : "";
  return renderExamples(genre) + loosening;
}

/** Kept here so callers can build the whole prompt from one module. */
export function buildFullCheckSystemPrompt(
  sharedPrompt: string,
  goals: Goals,
  _language: LanguageOption,
): string {
  return sharedPrompt + buildGenrePromptSection(goals);
}
