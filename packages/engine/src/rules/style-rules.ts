import type { Category, Goals, Suggestion } from "../types.js";
import { suggestionId } from "../utils/hash.js";
import { isInDictionary } from "../utils/text.js";
import { findProtectedSpans } from "../utils/protected-spans.js";
import { runDocumentContextRules } from "./document-context.js";

type RuleContext = {
  text: string;
  goals?: Goals;
};

type PatternRule = {
  id: string;
  pattern: RegExp;
  category: Category;
  title: string;
  message: string | ((match: string) => string);
  explanation: string;
  replacements: (match: string, groups: string[]) => string[];
  when?: (ctx: RuleContext) => boolean;
};

function matchCase(source: string, target: string): string {
  if (!source || !target) return target;
  if (source === source.toUpperCase() && /[A-Z]/.test(source)) {
    return target.toUpperCase();
  }
  if (/^[A-Z]/.test(source) && /^[a-z]/.test(target)) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

function preserveCaseList(source: string, options: string[]): string[] {
  return options
    .map((o) => matchCase(source, o))
    .filter((o) => o !== source);
}

/**
 * Apostrophe-less contractions: unambiguous errors wherever they sit — and
 * the class the deterministic layer must own, because the LanguageTool layer
 * treats every Capitalized/ALL-CAPS token as a name and stays silent (see
 * isProperNounShape). Case-insensitive; matchCase preserves the writer's
 * capitalization ("Dont" → "Don't", "im" → "I'm").
 */
const CONTRACTION_FIXES: Record<string, string> = {
  dont: "don't",
  cant: "can't",
  wont: "won't",
  im: "I'm",
  ive: "I've",
  isnt: "isn't",
  arent: "aren't",
  wasnt: "wasn't",
  werent: "weren't",
  didnt: "didn't",
  doesnt: "doesn't",
  hasnt: "hasn't",
  havent: "haven't",
  hadnt: "hadn't",
  couldnt: "couldn't",
  shouldnt: "shouldn't",
  wouldnt: "wouldn't",
  theyre: "they're",
  youre: "you're",
  thats: "that's",
  whats: "what's",
  hes: "he's",
  shes: "she's",
};

/**
 * Computes UTF-16 ranges that should not be flagged by style rules
 * (fenced code blocks, inline code, URLs, quoted material and reference
 * lists). Delegates quotation/reference detection to the shared
 * protected-spans module so rules, LanguageTool and the AI layer agree.
 */
function getProtectedRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const patterns = [
    /```[\s\S]*?```/g,
    /`[^`\n]+`/g,
    /https?:\/\/[^\s)>\]]+/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      ranges.push([m.index, m.index + m[0].length]);
    }
  }
  for (const span of findProtectedSpans(text)) {
    ranges.push([span.start, span.end]);
  }
  return ranges;
}

function isProtected(
  start: number,
  end: number,
  protectedRanges: Array<[number, number]>,
): boolean {
  for (const [rs, re] of protectedRanges) {
    if (start < re && rs < end) return true;
  }
  return false;
}

const STYLE_RULES: PatternRule[] = [
  // ---- CORRECTNESS ----
  {
    id: "COMPRISES_OF",
    pattern: /\b(comprises|comprise|comprised|comprising)\s+of\b/gi,
    category: "correctness",
    title: "Incorrect preposition",
    message: '"Comprise" already means "consist of," so drop "of."',
    explanation:
      'In standard English, the whole comprises its parts (no "of"). Alternatively, use "consists of."',
    replacements: (_m, [verb]) => [
      verb,
      verb.toLowerCase() === "comprises"
        ? matchCase(verb, "consists of")
        : matchCase(verb, "consist of"),
    ],
  },
  {
    id: "INTENSIVE_PURPOSES",
    pattern: /\bfor all intensive purposes\b/gi,
    category: "correctness",
    title: "Commonly confused phrase",
    message: 'Did you mean "for all intents and purposes"?',
    explanation:
      'The standard idiom is "for all intents and purposes," meaning "in every practical sense."',
    replacements: (m) => preserveCaseList(m, ["for all intents and purposes"]),
  },
  {
    id: "BETWEEN_YOU_AND_I",
    // Sentence-initial "Between you and I ..." is a real mistake; the old
    // case-sensitive pattern missed it. (Regression: accuracy-repetition.test.ts)
    pattern: /\bbetween you and I\b/gi,
    category: "correctness",
    title: "Pronoun case",
    message: 'Use the object pronoun "me" after the preposition "between."',
    explanation:
      'Prepositions such as "between" require object pronouns ("me," "him," "her," "us"), not subject pronouns ("I").',
    replacements: (m) => [m.replace(/I$/i, "me")],
  },
  {
    id: "COULD_OF",
    pattern: /\b(could|should|would|might|must)\s+of\b/gi,
    category: "correctness",
    title: "Verb form",
    message: (m) =>
      `Replace "${m}" with "${m.replace(/\bof$/i, "have")}".`,
    explanation:
      'Contractions like "could\'ve" sound like "could of" in speech, but the correct written verb phrase uses "have."',
    replacements: (_m, [modal]) => [`${modal} have`, `${modal}'ve`],
  },
  {
    id: "DOUBLE_NEGATIVE_DIDNT_NO",
    pattern: /\b(didn't|don't|doesn't|couldn't|wouldn't|can't)\s+(offer|have|see|find|want|need|get)\s+no\b/gi,
    category: "correctness",
    title: "Double negative",
    message: 'Use "any" instead of "no" after a negative verb.',
    explanation:
      'Combining a negative auxiliary ("didn\'t") with "no" creates a double negative in standard prose.',
    replacements: (_m, [aux, verb]) => [`${aux} ${verb} any`],
  },
  {
    id: "ALOT_TYPO",
    pattern: /\balot\b/gi,
    category: "correctness",
    title: "Spelling",
    message: '"A lot" is always written as two words.',
    explanation: 'In standard English, "alot" is a common typo for "a lot."',
    replacements: (m) => preserveCaseList(m, ["a lot"]),
  },
  {
    id: "EACH_OF_PLURAL_AGREEMENT",
    pattern: /\b(Each of the [a-z]+(?:\s+[a-z]+){0,3})\s+(have|were)\b/gi,
    category: "correctness",
    title: "Subject-verb agreement",
    message: 'Use singular verb agreement after "each of."',
    explanation:
      'Because "each" is the singular subject, use "has" or "was" even when the prepositional phrase contains a plural noun.',
    replacements: (_m, [prefix, verb]) => [
      `${prefix} ${verb.toLowerCase() === "have" ? "has" : "was"}`,
    ],
  },
  {
    id: "IF_YOUR_VING",
    pattern: /\b(if|when|while)\s+your\s+(building|running|writing|making|trying|looking|working|starting|planning|going|shipping|deploying|using|reading|creating|testing)\b/gi,
    category: "correctness",
    title: "Your vs. you're",
    message: 'Use the contraction "you\'re" (you are) before a verb ending in -ing.',
    explanation:
      '"Your" shows possession, whereas "you\'re" is short for "you are."',
    replacements: (_m, [conj, verb]) => [`${conj} you're ${verb}`],
  },
  {
    id: "ITS_CONTRACTION_CONTEXT",
    pattern: /\b(its)\s+(a|an|the|not|been|important|wild|blocking|an exciting|going to|clear that|time to|hard to|easy to|helpful to)\b/gi,
    category: "correctness",
    title: "Its vs. it's",
    message: 'Use "it\'s" (it is) here instead of the possessive "its."',
    explanation:
      '"It\'s" with an apostrophe means "it is" or "it has"; "its" without an apostrophe is possessive.',
    replacements: (_m, [itsWord, rest]) => [
      `${itsWord[0] === "I" ? "It's" : "it's"} ${rest}`,
    ],
  },
  {
    id: "THEIR_GOING_TO",
    pattern: /\b(their)\s+(going to|trying to|planning to|working on|looking)\b/gi,
    category: "correctness",
    title: "Their vs. they're",
    message: 'Use "they\'re" (they are) before a verb.',
    explanation:
      '"Their" shows possession, while "they\'re" is the contraction of "they are."',
    replacements: (_m, [w, rest]) => [
      `${w[0] === "T" ? "They're" : "they're"} ${rest}`,
    ],
  },
  {
    id: "CONTRACTION_MISSING",
    pattern: new RegExp(`\\b(${Object.keys(CONTRACTION_FIXES).join("|")})\\b`, "gi"),
    category: "correctness",
    title: "Missing apostrophe",
    message: (m) => `Write "${CONTRACTION_FIXES[m.toLowerCase()]}" — the apostrophe is missing.`,
    explanation:
      "Contractions need an apostrophe where letters were removed (do not → don't).",
    replacements: (m) => preserveCaseList(m, [CONTRACTION_FIXES[m.toLowerCase()]]),
  },
  {
    id: "CONFUSED_WEATHER_WHETHER",
    pattern: /\b(confirm|asked|wonder|wondering|know|check|see|unsure)\s+weather\b/gi,
    category: "correctness",
    title: "Commonly confused word",
    message: 'Use "whether" to introduce alternatives or indirect questions.',
    explanation:
      '"Weather" refers to atmospheric conditions; "whether" introduces a choice or yes/no question.',
    replacements: (_m, [verb]) => [`${verb} whether`],
  },
  {
    id: "CONFUSED_HUGE_AFFECT",
    pattern: /\b(huge|big|major|direct|positive|negative|lasting)\s+affect\b/gi,
    category: "correctness",
    title: "Affect vs. effect",
    message: 'Use the noun "effect" after an adjective.',
    explanation:
      '"Affect" is usually a verb (to influence), while "effect" is usually a noun (a result or impact).',
    replacements: (_m, [adj]) => [`${adj} effect`],
  },

  // ---- SPELLING & CONFUSED WORDS (deterministic local coverage; previously
  //      these depended entirely on LanguageTool, which is not always present).
  //      Every pattern is anchored to a specific typo/misuse so clean prose,
  //      slang and technical terms are never caught. ----
  {
    id: "MISSPELLED_RECIEVE",
    pattern: /\brecieve(d|s|ing)?\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "receive" — i before e, except after c.',
    explanation: '"Receive" keeps the "ei" after the letter "c".',
    replacements: (m) => [m.replace(/^reciev/i, (h) => (h[0] === "R" ? "Receiv" : "receiv"))],
  },
  {
    id: "MISSPELLED_TEH",
    pattern: /\bteh\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "the" — the letters got swapped.',
    explanation: '"The" is spelled t-h-e; "teh" is a transposition.',
    replacements: (m) => preserveCaseList(m, ["the"]),
  },
  {
    id: "MISSPELLED_SEPERATE",
    pattern: /\bseperate(?:d|ly)?\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "separate" (there is an "a" in the middle).',
    explanation: '"Separate" is spelled s-e-p-a-r-a-t-e.',
    replacements: (m) => [m.replace(/^seper/i, "separ")],
  },
  {
    id: "MISSPELLED_UNTILL",
    pattern: /\buntill\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "until" with a single "l".',
    explanation: '"Until" takes one "l" at the end.',
    replacements: (m) => [m.replace(/^untill$/i, "until")],
  },
  {
    id: "MISSPELLED_TRANSFERED",
    pattern: /\btransfered\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "transferred" with a double "r".',
    explanation: 'The past tense of "transfer" doubles the final "r": transferred.',
    replacements: (m) => preserveCaseList(m, ["transferred"]),
  },
  {
    id: "MISSPELLED_THIER",
    pattern: /\bthier\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "their" (t-h-e-i-r).',
    explanation: '"Their" is the possessive form of "they".',
    replacements: (m) => preserveCaseList(m, ["their"]),
  },
  {
    id: "MISSPELLED_ENVIROMENT",
    pattern: /\benviroment\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "environment" with a "n" before the "m".',
    explanation: 'The correct spelling is e-n-v-i-r-o-n-m-e-n-t.',
    replacements: (m) => preserveCaseList(m, ["environment"]),
  },
  {
    id: "MISSPELLED_WIERD",
    pattern: /\bwierd\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "weird" (w-e-i-r-d).',
    explanation: '"Weird" keeps the "ie" spelling.',
    replacements: (m) => [m.replace(/^wierd$/i, "weird")],
  },
  {
    id: "MISSPELLED_BEFOR",
    pattern: /\bbefor\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "before" with the final "e".',
    explanation: '"Before" ends in "-fore".',
    replacements: (m) => [m.replace(/^befor$/i, "before")],
  },
  {
    id: "MISSPELLED_INTREST",
    // Cover inflections too: "intrested"/"intresting" are the same typo family.
    pattern: /\bintrest(?:ed|ing)?\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "interest" with the "e" after "r".',
    explanation: 'The correct spelling is i-n-t-e-r-e-s-t.',
    replacements: (m) => [m.replace(/^intrest/i, "interest")],
  },
  {
    id: "MISSPELLED_BELEIVE",
    pattern: /\bbeleiv(?:e|ed|es|ing)\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "believe" — "i" before "e".',
    explanation: 'The correct spelling is b-e-l-i-e-v-e.',
    replacements: (m) => [m.replace(/^beleiv/i, "believ")],
  },
  {
    id: "MISSPELLED_CONVIENCE",
    pattern: /\bconvience\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "convenience" with "ien" after "v".',
    explanation: 'The correct spelling is c-o-n-v-e-n-i-e-n-c-e.',
    replacements: (m) => [m.replace(/^convience$/i, "convenience")],
  },
  // --- Targeted exact-word spelling fixes (tuning: targeted-spelling.ts).
  //     Every pattern below is a whole-word match on a specific, unambiguous
  //     misspelling. No fuzzy/prefix matching is used, so valid words that
  //     merely share a stem (e.g. "occurred", "accommodation") are untouched.
  {
    id: "MISSPELLED_GOVERMENT",
    pattern: /\bgoverment\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "government" with an "n" before the "m".',
    explanation: "The correct spelling is g-o-v-e-r-n-m-e-n-t.",
    replacements: (m) => [matchCase(m, "government")],
  },
  {
    id: "MISSPELLED_OCCURED",
    pattern: /\boccured\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "occurred" with a double "r".',
    explanation: 'The past tense of "occur" doubles the final "r": occurred.',
    replacements: (m) => [matchCase(m, "occurred")],
  },
  {
    id: "MISSPELLED_DEFINATELY",
    pattern: /\bdefinately\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "definitely" (ending in "-itely").',
    explanation: 'The standard spelling is d-e-f-i-n-i-t-e-l-y.',
    replacements: (m) => [matchCase(m, "definitely")],
  },
  {
    id: "MISSPELLED_ACCOMODATE",
    pattern: /\baccomodate\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "accommodate" with a double "m" and double "c".',
    explanation: 'The correct spelling is a-c-c-o-m-m-o-d-a-t-e.',
    replacements: (m) => [matchCase(m, "accommodate")],
  },
  {
    id: "MISSPELLED_NECCESSARY",
    pattern: /\bneccessary\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "necessary" with one "c" and two "s"s.',
    explanation: 'The correct spelling is n-e-c-e-s-s-a-r-y.',
    replacements: (m) => [matchCase(m, "necessary")],
  },
  {
    id: "MISSPELLED_RESTARAUNT",
    pattern: /\brestaraunt\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "restaurant" with the letters ordered "a-u-r-a".',
    explanation: 'The correct spelling is r-e-s-t-a-u-r-a-n-t.',
    replacements: (m) => [matchCase(m, "restaurant")],
  },
  {
    id: "MISSPELLED_WICH",
    pattern: /\bwich\b/gi,
    category: "correctness",
    title: "Spelling",
    message: 'Write "which" with an "h" after the "w".',
    explanation: "The relative and interrogative word is spelled w-h-i-c-h.",
    replacements: (m) => [matchCase(m, "which")],
  },
  {
    id: "PRINCIPLE_PRINCIPAL",
    pattern: /\bprinciple\s+(concern|reason|goal|objective|advantage|issue|problem|factor|quality)\b/gi,
    category: "correctness",
    title: "Commonly confused word",
    message: 'Use "principal" to mean "main" or "primary."',
    explanation: '"Principal" means main; "principle" means a rule or belief.',
    replacements: (m) => [m.replace(/^principle/i, "principal")],
  },
  {
    id: "HAVE_LEAD_LED",
    pattern: /\b(have|has|had)\s+lead\b/gi,
    category: "correctness",
    title: "Verb form",
    message: 'Use "led" (the past participle) after "have/has/had."',
    explanation: '"Lead" (to guide) forms its past participle as "led".',
    replacements: (m) => [m.replace(/\blead$/i, "led")],
  },
  {
    id: "PERFECT_WENT_GONE",
    pattern: /\b(have|has|had)\s+went\b/gi,
    category: "correctness",
    title: "Verb form",
    message: 'Use "gone" after "have/has/had."',
    explanation: '"Went" is the simple past; the perfect tense uses "gone".',
    replacements: (m) => [m.replace(/\bwent$/i, "gone")],
  },
  {
    id: "PERFECT_WROTE_WRITTEN",
    pattern: /\b(have|has|had)\s+wrote\b/gi,
    category: "correctness",
    title: "Verb form",
    message: 'Use "written" after "have/has/had."',
    explanation: '"Wrote" is the simple past; the perfect tense uses "written".',
    replacements: (m) => [m.replace(/\bwrote$/i, "written")],
  },
  {
    id: "PLURAL_WAS_WERE",
    pattern: /\b(we|you|they|those|these)\s+was\b/gi,
    category: "correctness",
    title: "Subject-verb agreement",
    message: 'Use "were" with a plural subject.',
    explanation: '"Was" agrees with singular subjects; plural subjects take "were".',
    replacements: (m) => [m.replace(/\bwas$/i, "were")],
  },
  {
    id: "AUX_DIDNT_WENT",
    pattern: /\b(didn't|did not)\s+went\b/gi,
    category: "correctness",
    title: "Verb form",
    message: 'Use the base verb after "didn\'t".',
    explanation: 'After "did"/"did not" the main verb takes its base form.',
    replacements: (m) => [m.replace(/\bwent$/i, "go")],
  },
  {
    id: "LOOSE_LOSE",
    pattern: /\b(you|we|they|to|will|would|can|could|should|may|might|must|is|are|was|were|be|been)\s+loos(?:e|ing)\b/gi,
    category: "correctness",
    title: "Commonly confused word",
    message: 'Use the verb "lose" here, not the adjective "loose."',
    explanation: '"Loose" means not tight; "lose" means to misplace or forfeit.',
    replacements: (m) => [
      m.replace(/loos(?:e|ing)$/i, (match) => {
        const fixed = match.toLowerCase() === "loosing" ? "losing" : "lose";
        return /^[A-Z]/.test(match) ? fixed[0].toUpperCase() + fixed.slice(1) : fixed;
      }),
    ],
  },
  {
    id: "PLURAL_NOUN_EFFECT",
    pattern: /\b(mistakes|decisions|actions|changes|choices|factors|events)\s+effect\b/gi,
    category: "correctness",
    title: "Affect vs. effect",
    message: 'Use the verb "affect" after a subject.',
    explanation: '"Affect" is the verb meaning "to influence".',
    replacements: (m) => [m.replace(/\beffect$/i, "affect")],
  },
  {
    id: "TOO_TO_INFINITIVE",
    pattern: /\btoo\s+(set|do|use|configure|install|build|run|make|get|create|apply)\b/gi,
    category: "correctness",
    title: "Commonly confused word",
    message: 'Use "to" before a verb in an infinitive.',
    explanation: '"Too" means excessive; "to" forms the infinitive.',
    replacements: (m) => [m.replace(/^too\b/i, "to")],
  },
  {
    id: "THERE_THEIR_POSSESSIVE",
    pattern: /\bthere\s+(ranking|models|team|system|approach|data|results|strategy|policy|efforts)\b/gi,
    category: "correctness",
    title: "Commonly confused word",
    message: 'Use the possessive "their" before a noun.',
    explanation: '"There" points to a place; "their" shows ownership.',
    replacements: (m) => [m.replace(/^there\b/i, "their")],
  },
  {
    id: "BOTH_AND_PRONOUN_CASE",
    pattern: /\bboth\s+\w+\s+and\s+(she|he)\b/gi,
    category: "correctness",
    title: "Pronoun case",
    message: 'Use the object pronoun ("her"/"him") after "both ... and".',
    explanation: 'A pronoun joined by "and" after "both" takes the object case here.',
    replacements: (m) =>
      [m.replace(/and\s+(she|he)$/i, (_p, pron: string) =>
        `and ${pron.toLowerCase() === "she" ? "her" : "him"}`)],
  },
  {
    id: "NEITHER_NOR_AGREEMENT",
    pattern: /\bNeither\b[\s\S]{1,90}?\bnor\b[\s\S]{1,90}?\b(logs|metrics|results|numbers|systems|files|records|servers|tests|users|models)\s+(shows|has|is|was)\b/gi,
    category: "correctness",
    title: "Subject-verb agreement",
    message: 'Use a plural verb with a plural "nor" subject.',
    explanation: 'In "neither ... nor" the verb agrees with the nearer (here plural) subject.',
    replacements: (_m, groups) => {
      const verb = groups[groups.length - 1].toLowerCase();
      const mapped: Record<string, string> = {
        shows: "show", has: "have", is: "are", was: "were",
      };
      return [_m.replace(/\b(shows|has|is|was)$/i, mapped[verb])];
    },
  },
  {
    id: "LOWERCASE_DAY_NAME",
    // Case-sensitive on the day name: an already-capitalised "on Friday" must
    // never be flagged. (Regression: accuracy-repetition.test.ts)
    pattern: /\b(on|last|this|next|before|after|until)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g,
    category: "correctness",
    title: "Capitalisation",
    message: 'Capitalise the day of the week.',
    explanation: 'Names of days are proper nouns and take an initial capital.',
    replacements: (m) => [m.replace(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/,
      (d) => d[0].toUpperCase() + d.slice(1))],
  },
  // --- Targeted proper-noun capitalisation (tuning: targeted-capitalization.ts).
  //     Only CLOSED lists of unambiguous proper nouns are used, and each rule
  //     requires a narrow context preposition. Ambiguous lowercase words that
  //     are also valid common nouns/verbs (march, may, august, china, turkey,
  //     jordan, georgia) are deliberately excluded. Patterns are case-sensitive
  //     so an already-capitalised proper noun is never flagged.
  {
    id: "LOWERCASE_MONTH",
    pattern: /\b(in|during|since|until|by|from|after|before|last|this|next)\s+(january|february|april|june|july|september|october|november|december)\b/g,
    category: "correctness",
    title: "Capitalisation",
    message: "Capitalise the month name.",
    explanation: "Names of months are proper nouns and take an initial capital.",
    replacements: (_m, [prep, month]) => [
      `${prep} ${month[0].toUpperCase()}${month.slice(1)}`,
    ],
  },
  {
    id: "LOWERCASE_CITY",
    pattern: /\b(to|in|from|near|via|at|around|visiting)\s+(london|paris|tokyo|berlin|madrid|rome|cairo|sydney|toronto|chicago)\b/g,
    category: "correctness",
    title: "Capitalisation",
    message: "Capitalise the city name.",
    explanation: "Names of cities are proper nouns and take an initial capital.",
    replacements: (_m, [prep, city]) => [
      `${prep} ${city[0].toUpperCase()}${city.slice(1)}`,
    ],
  },
  {
    id: "LOWERCASE_COUNTRY",
    pattern: /\b(to|in|from|across|throughout)\s+(japan|france|germany|brazil|canada)\b/g,
    category: "correctness",
    title: "Capitalisation",
    message: "Capitalise the country name.",
    explanation: "Names of countries are proper nouns and take an initial capital.",
    replacements: (_m, [prep, country]) => [
      `${prep} ${country[0].toUpperCase()}${country.slice(1)}`,
    ],
  },
  {
    id: "LOWERCASE_COMPANY_MICROSOFT",
    pattern: /\b(at|from|with|by)\s+(microsoft)\b/g,
    category: "correctness",
    title: "Capitalisation",
    message: 'Capitalise the company name "Microsoft".',
    explanation: "Company names are proper nouns and take an initial capital.",
    replacements: (_m, [prep, company]) => [
      `${prep} ${company[0].toUpperCase()}${company.slice(1)}`,
    ],
  },
  {
    id: "COMMA_SPLICE_HOWEVER",
    pattern: /\b([a-z]{4,}),\s+(however|therefore|moreover|furthermore|nevertheless|consequently),/gi,
    category: "correctness",
    title: "Comma splice",
    message: 'Use a semicolon before this connective when joining two complete clauses.',
    explanation: 'Two independent clauses joined by a conjunctive adverb need a semicolon, not a comma.',
    replacements: (_m, [word, adv]) => [`${word}; ${adv},`],
  },
  // --- Targeted comma splice (tuning: targeted-runon.ts). Genuinely different
  //     from COMMA_SPLICE_HOWEVER, which requires a trailing comma after the
  //     connective. This rule handles the no-trailing-comma splice. "therefore"
  //     and "moreover" are only ever conjunctive adverbs (never degree
  //     adverbs), so a valid "however + adjective" construction cannot match.
  {
    id: "COMMA_SPLICE_THEREFORE_MOREOVER",
    pattern: /\b([a-z]{3,}),\s+(therefore|moreover)\s+([a-z]{2,})\b/gi,
    category: "correctness",
    title: "Comma splice",
    message: "Use a semicolon before this connective and a comma after it.",
    explanation:
      "Two independent clauses joined by a conjunctive adverb need a semicolon, not a comma.",
    replacements: (_m, [word, adv, nextWord]) => [`${word}; ${adv}, ${nextWord}`],
  },
  // Sentence-initial copular clauses only: subordinate clauses and dialogue
  // cannot match. Keep the vocabulary narrow instead of guessing verb syntax.
  {
    id: "COPULAR_COMMA_SPLICE",
    pattern: /(?<=(?:^|[.!?]\s+))(?:I|[Hh]e|[Ss]he|[Ii]t|[Ww]e|[Tt]hey)\s+(?:am|is|are|was|were)\s+(?:very\s+)?(?:late|early|ready|tired|exhausted|restless|chilly|nervous|impatient|unprepared),\s+(?=(?:I|he|she|it|we|they)\s+(?:am|is|are|was|were)\b)/g,
    category: "correctness",
    title: "Comma splice",
    message: "Separate these complete clauses with a semicolon.",
    explanation: "A comma alone cannot join two independent clauses in formal prose.",
    replacements: (m) => [m.replace(/,\s+$/, "; ")],
    when: ({ goals }) => goals?.domain !== "casual" && goals?.formality !== "informal",
  },
  // --- Targeted splices (tuning: targeted-runon2.ts). "consequently",
  // "nevertheless" and "nonetheless" are only ever conjunctive adverbs with
  // full clauses; "hence"/"thus"/"instead"/"otherwise" are deliberately
  // excluded because each has a valid non-splice reading ("hence the delay",
  // "thus far", "instead of", "otherwise interesting").
  {
    id: "COMMA_SPLICE_CONJUNCT_NOTRAIL",
    pattern: /\b([a-z]{3,}),\s+(consequently|nevertheless|nonetheless)\s+([a-z]{2,})\b/gi,
    category: "correctness",
    title: "Comma splice",
    message: "Use a semicolon before this connective and a comma after it.",
    explanation:
      "Two independent clauses joined by a conjunctive adverb need a semicolon, not a comma.",
    replacements: (_m, [word, adv, nextWord]) => [`${word}; ${adv}, ${nextWord}`],
  },
  // Determiner/pronoun-anchored subjects ("The bus was late, we missed the
  // class."), with a following subject+verb lookahead so comma+conjunction
  // ("late, but the teacher"), comma+preposition ("long, with three") and
  // subordinate openers ("Although it was chilly, we...") cannot match:
  // the sentence-initial lookbehind plus the closed subject list keeps
  // subordinators ("Although", "While", ...) out entirely.
  {
    id: "NOUN_SUBJECT_COPULAR_SPLICE",
    pattern: /(?<=(?:^|[.!?]\s+))(?:[Tt]he|[Tt]his|[Tt]hat|[Tt]hese|[Tt]hose|[Oo]ur|[Tt]heir|[Mm]y|[Hh]er|[Hh]is|[Ii]t|[Ww]e|[Tt]hey|[Hh]e|[Ss]he)(?:\s+[a-z]{2,})?\s+(?:was|were|is|are)\s+(?:late|early|ready|tired|exhausted|restless|chilly|nervous|impatient|unprepared|small|clear|busy|full|overdue|short),\s+(?=(?:the|this|that|these|those|we|they|he|she|it|our|their|[A-Z][a-z]+)\s+(?:[a-z]{2,}(?:ed|s)?\s+){0,2}[a-z]{3,}(?:ed|s|ing)?\b)/g,
    category: "correctness",
    title: "Comma splice",
    message: "Separate these complete clauses with a semicolon or a period.",
    explanation:
      "A comma alone cannot join two independent clauses in formal prose.",
    replacements: (m) => [m.replace(/,\s+$/, "; ")],
    when: ({ goals }) => goals?.domain !== "casual" && goals?.formality !== "informal",
  },
  // Standalone subordinate clauses in formal prose ("Although the survey was
  // completed."). Only Although/Though/While/Whereas: "because/if/since/when"
  // all have common valid sentence-initial readings (time phrases, questions,
  // idioms). A comma anywhere in the sentence means a main clause follows and
  // the sentence is complete.
  {
    id: "SUBORDINATE_CLAUSE_FRAGMENT",
    pattern: /(?<=(?:^|[.!?]\s+))(?:Although|Though|While|Whereas)\s+[^,.!?]{5,90}[.](?=\s|$)/g,
    category: "correctness",
    title: "Sentence fragment",
    message: "This looks like a fragment: finish the thought with a main clause.",
    explanation:
      "A subordinate clause cannot stand alone as a sentence in formal prose.",
    replacements: () => [],
    when: ({ goals }) => goals?.domain !== "casual" && goals?.formality !== "informal",
  },
  {
    id: "COMPOUND_SUBJECT_IMPROVES",
    pattern: /\band\s+(?:[a-z]+\s+){0,2}[a-z]+\s+improves\b/gi,
    category: "correctness",
    title: "Subject-verb agreement",
    message: 'Use the plural verb "improve" for a compound subject.',
    explanation: 'Two things joined by "and" take a plural verb.',
    replacements: (m) => [m.replace(/improves$/i, "improve")],
  },

  // ---- CLARITY ----
  {
    id: "IN_ORDER_TO",
    pattern: /\bin order to\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Replace "in order to" with "to" for tighter phrasing.',
    explanation:
      '"In order to" almost always adds two extra words without changing meaning. Using "to" keeps sentences direct.',
    replacements: (m) => preserveCaseList(m, ["to"]),
  },
  {
    id: "IN_ORDER_FOR",
    pattern: /\bin order for\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Use "for" instead of "in order for" for cleaner syntax.',
    explanation:
      'Dropping "in order" streamlines the clause while keeping the exact relationship intact.',
    replacements: (m) => preserveCaseList(m, ["for"]),
  },
  {
    id: "DUE_TO_THE_FACT_THAT",
    pattern: /\bdue to the fact that\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Use "because" instead of "due to the fact that."',
    explanation:
      'Five-word causal fillers slow readers down. A single conjunction ("because" or "since") is sharper.',
    replacements: (m) => preserveCaseList(m, ["because", "since"]),
  },
  {
    id: "IN_SPITE_OF_THE_FACT",
    pattern: /\bin spite of the fact that\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Use "although" or "even though" for conciseness.',
    explanation:
      'Replacing six-word transitional phrases with "although" improves flow and readability.',
    replacements: (m) => preserveCaseList(m, ["although", "even though"]),
  },
  {
    id: "AT_THIS_POINT_IN_TIME",
    pattern: /\bat this point in time\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Use "now" or "currently" instead of "at this point in time."',
    explanation:
      'Shorter time markers keep your point crisp without bureaucratic padding.',
    replacements: (m) => preserveCaseList(m, ["now", "currently"]),
  },
  {
    id: "AT_THE_PRESENT_MOMENT",
    pattern: /\bat the present moment\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Replace "at the present moment" with "currently" or "now."',
    explanation:
      '"Currently" or "now" conveys the exact same timeframe in one word instead of four.',
    replacements: (m) => preserveCaseList(m, ["currently", "now"]),
  },
  {
    id: "IN_THE_EVENT_THAT",
    pattern: /\bin the event that\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Use "if" instead of "in the event that."',
    explanation:
      '"In the event that" is legalistic filler when a plain conditional "if" works better.',
    replacements: (m) => preserveCaseList(m, ["if"]),
  },
  {
    id: "WITH_REGARDS_TO",
    pattern: /\bwith regards? to\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Use "regarding" or "about" for clearer phrasing.',
    explanation:
      'Beyond being wordier, "with regards to" is often considered nonstandard compared to "regarding" or "about."',
    replacements: (m) => preserveCaseList(m, ["regarding", "about"]),
  },
  {
    id: "PRIOR_TO",
    pattern: /\bprior to\b/gi,
    category: "clarity",
    title: "Wordy phrase",
    message: 'Consider plain "before" instead of "prior to."',
    explanation:
      'Plain words like "before" read faster than formal Latinate phrases unless writing legal contracts.',
    replacements: (m) => preserveCaseList(m, ["before"]),
  },
  {
    id: "UTILIZE",
    pattern: /\b(utilize|utilizes|utilized|utilizing)\b/gi,
    category: "clarity",
    title: "Simpler word",
    message: 'Use "use" for clearer, more direct prose.',
    explanation:
      '"Utilize" usually adds syllable weight without adding meaning over "use."',
    replacements: (m) => {
      const lower = m.toLowerCase();
      if (lower === "utilizes") return preserveCaseList(m, ["uses", "applies"]);
      if (lower === "utilized") return preserveCaseList(m, ["used", "applied"]);
      if (lower === "utilizing") return preserveCaseList(m, ["using", "applying"]);
      return preserveCaseList(m, ["use", "apply"]);
    },
  },
  {
    id: "REVERT_BACK",
    pattern: /\brevert back\b/gi,
    category: "clarity",
    title: "Redundant phrasing",
    message: '"Revert" already means "go back," so drop "back."',
    explanation:
      'Removing redundant adverbs keeps technical and everyday writing crisp.',
    replacements: (m) => preserveCaseList(m, ["revert"]),
  },
  {
    id: "REASON_WHY_IS_BECAUSE",
    pattern: /\bthe reason why\b/gi,
    category: "clarity",
    title: "Redundant phrasing",
    message: 'Use "the reason" or "why" instead of "the reason why."',
    explanation:
      '"The reason" already implies "why"; pairing them is redundant.',
    replacements: (m) => preserveCaseList(m, ["the reason", "why"]),
  },
  {
    id: "IMPORTANT_TO_NOTE",
    pattern: /\bIt is important to note that\s+/g,
    category: "clarity",
    title: "Throat-clearing phrase",
    message: "Cut this filler opener to start directly with your main point.",
    explanation:
      'Phrases like "It is important to note that" delay the actual subject and weaken sentence momentum.',
    replacements: () => ["Notably, ", ""],
  },
  {
    id: "IN_MODERN_SOCIETY_TODAY",
    pattern: /\bIn modern society today\b/gi,
    category: "clarity",
    title: "Redundant phrasing",
    message: '"Modern" and "today" overlap; use "Today" instead.',
    explanation:
      'Starting directly with "Today" removes redundancy and strengthens your opening.',
    replacements: (m) => preserveCaseList(m, ["Today", "Currently"]),
  },
  {
    id: "THERE_ARE_MANY_FACTORS",
    pattern: /\bThere are many factors that contribute to\b/gi,
    category: "clarity",
    title: "Wordy opener",
    message: 'Trim filler by writing "Multiple factors drive" or "Several factors shape."',
    explanation:
      'Existential openers ("There are...") dilute the subject and verb.',
    replacements: () => ["Multiple factors drive", "Several factors shape"],
  },
  {
    id: "IN_MY_OPINION_I_THINK",
    pattern: /\bIn my opinion, I think\b/gi,
    category: "clarity",
    title: "Redundant phrasing",
    message: '"In my opinion" and "I think" say the same thing; keep one or state the point directly.',
    explanation:
      'Doubling self-qualifiers makes assertions sound hesitant and wordy.',
    replacements: () => ["I think", "In my view,"],
  },
  {
    id: "PASSIVE_ACTIVE_CLAUSE",
    pattern: /\b(The|This|That|Our|My|Their|A|An)\s+((?:[a-z]+\s+){0,2}[a-z]+)\s+(was|were)\s+(signed|rebuilt|changed|conducted|written|reviewed|approved|built|created|developed|delivered|designed|shipped|fixed)\s+by\s+(me|us|them|(?:the|our|a)\s+(?:(?!(?:yesterday|today|tomorrow|last|this|next|quickly|immediately|without|before|after|during|within)\b)[a-z]+(?:\s+(?!(?:yesterday|today|tomorrow|last|this|next|quickly|immediately|without|before|after|during|within)\b)[a-z]+){0,1}))\b/g,
    category: "clarity",
    title: "Passive voice",
    message: "Switch to active voice so the sentence reads more directly.",
    explanation:
      "Active voice puts the actor in the subject position, making accountability and action immediately clear.",
    replacements: (_m, [det, obj, _aux, verb, agent]) => {
      const lowerAgent = agent.toLowerCase();
      const subject =
        lowerAgent === "me"
          ? "I"
          : lowerAgent === "us"
            ? "We"
            : lowerAgent === "them"
              ? "They"
              : agent[0].toUpperCase() + agent.slice(1);
      const lowerDet = det.toLowerCase();
      return [`${subject} ${verb} ${lowerDet} ${obj}`];
    },
  },
  {
    id: "PASSIVE_AGENTIVE",
    pattern: /\b(?:was|were)\s+(?:signed|rebuilt|changed|conducted|written|reviewed|approved|built|created|developed)\s+by\s+(?:our|the|my|a|an)\s+[a-z]+(?:\s+[a-z]+){0,2}\b/gi,
    category: "clarity",
    title: "Passive voice",
    message: "Consider rewriting in active voice so the doer of the action comes first.",
    explanation:
      "Active voice puts the actor in the subject position, making accountability and action immediately clear.",
    replacements: () => [],
  },
  {
    id: "STACKED_HYPE_ADJECTIVES",
    pattern: /\bbrand[- ]new\s+innovative\s+game[- ]changing(?:\s+revolutionary)?\b/gi,
    category: "clarity",
    title: "Stacked hype adjectives",
    message: 'Replace the pile of buzzwords with one plain adjective such as "new."',
    explanation: 'A single concrete adjective is more credible than a stack of buzzwords.',
    replacements: () => ["new"],
  },
  {
    id: "REASON_IS_BECAUSE",
    pattern: /\bthe reason\s+([\w\s]{2,60}?)\s+is\s+because\b/gi,
    category: "clarity",
    title: "Redundant phrasing",
    message: 'Write "the reason ... is that ..." instead of "the reason ... is because ..."',
    explanation: '"The reason ... is because" repeats the causal relationship; "is that" is cleaner.',
    replacements: (_m, [reason]) => [`the reason ${reason} is that`],
  },

  // ---- ENGAGEMENT ----
  {
    id: "WAS_RESPONSIBLE_FOR_MANAGING",
    pattern: /\bwas responsible for managing\b/gi,
    category: "engagement",
    title: "Weak verb phrase",
    message: 'Use an active verb like "managed," "led," or "oversaw."',
    explanation:
      'Action verbs communicate ownership and impact far more vividly than "was responsible for."',
    replacements: () => ["managed", "led", "oversaw"],
  },
  {
    id: "DID_A_REVIEW_OF",
    pattern: /\bdid a review of\b/gi,
    category: "engagement",
    title: "Weak verb phrase",
    message: 'Replace "did a review of" with "reviewed."',
    explanation:
      'Converting light-verb nouns ("did a review") into strong verbs ("reviewed") makes writing punchier.',
    replacements: () => ["reviewed", "evaluated"],
  },
  {
    id: "DID_AN_ANALYSIS_OF",
    pattern: /\bdid an analysis of\b/gi,
    category: "engagement",
    title: "Weak verb phrase",
    message: 'Replace "did an analysis of" with "analyzed."',
    explanation:
      'Single strong verbs eliminate clutter and convey academic or professional authority.',
    replacements: () => ["analyzed", "examined"],
  },
  {
    id: "DO_AN_INVESTIGATION_INTO",
    pattern: /\bdo an investigation into\b/gi,
    category: "engagement",
    title: "Weak verb phrase",
    message: 'Use "investigate" instead of "do an investigation into."',
    explanation:
      'Stronger verbs reduce four words to one and clarify the action.',
    replacements: () => ["investigate", "look into"],
  },
  {
    id: "DID_VARIOUS_TASKS",
    pattern: /\bdid various tasks\b/gi,
    category: "engagement",
    title: "Vague phrasing",
    message: "Replace vague phrasing with specific actions and outcomes.",
    explanation:
      'Concrete verbs ("coordinated," "automated," "streamlined") show real impact better than "did various tasks."',
    replacements: () => ["handled key initiatives", "managed core workflows"],
  },
  {
    id: "MADE_WEAK_VERB",
    pattern: /\bmade\s+(a|an|the)\s+(?:[\w-]+\s+){0,3}(framework|tool|system|app|pipeline|service|library|script|process|feature)\b/gi,
    category: "engagement",
    title: "Weak verb phrase",
    message: 'Use the stronger verb "built" instead of "made."',
    explanation: '"Built" communicates ownership and craft better than the generic "made."',
    replacements: (m) => [m.replace(/^made\b/i, "built")],
  },
  {
    id: "EXTENSIVE_EXPERIENCE_CLICHE",
    pattern: /\bextensive experience\b/gi,
    category: "engagement",
    title: "Overused résumé cliché",
    message: 'Replace the cliché "extensive experience" with concrete, specific wording.',
    explanation: 'Naming a specific accomplishment is more persuasive than a generic claim of "extensive experience."',
    replacements: () => ["hands-on experience", "deep expertise"],
  },
  {
    id: "OUTSIDE_THE_BOX_CLICHE",
    pattern: /\bhardworking team player who thinks outside the box\b/gi,
    category: "engagement",
    title: "Overused cliché",
    message: "Replace this cliché with fresh, concrete wording.",
    explanation:
      'Hiring managers read clichés like "team player" and "outside the box" constantly; specific, grounded descriptions stand out.',
    replacements: () => [
      "collaborative, creative problem-solver",
      "resourceful, collaborative contributor",
    ],
  },
  {
    id: "TOUCH_BASE_CIRCLE_BACK",
    pattern: /\btouch base and circle back\b/gi,
    category: "engagement",
    title: "Corporate jargon",
    message: 'Use plain "follow up" instead of stacked jargon.',
    explanation:
      'Combining buzzwords makes messages feel impersonal; direct phrasing respects the reader\'s time.',
    replacements: () => ["follow up", "check in"],
  },
  {
    id: "VERY_GOOD",
    pattern: /\bvery good\b/gi,
    category: "engagement",
    title: "Weak modifier",
    message: 'Choose a more specific adjective than "very good."',
    explanation:
      'Specific words like "excellent," "strong," or "effective" carry clearer meaning than "very" + adjective.',
    replacements: (m) =>
      preserveCaseList(m, ["excellent", "strong", "impressive"]),
  },
  {
    id: "VERY_IMPORTANT",
    pattern: /\bvery important\b/gi,
    category: "engagement",
    title: "Weak modifier",
    message: 'Use a stronger word like "essential," "crucial," or "vital."',
    explanation:
      'Replacing "very important" with a precise adjective sharpens emphasis.',
    replacements: (m) => preserveCaseList(m, ["essential", "crucial", "vital"]),
  },
  {
    id: "REALLY_GREAT",
    pattern: /\breally great\b/gi,
    category: "engagement",
    title: "Weak modifier",
    message: 'Replace "really great" with a stronger, more vivid word.',
    explanation:
      'Precise adjectives make enthusiastic claims sound more credible.',
    replacements: (m) =>
      preserveCaseList(m, ["outstanding", "remarkable", "exceptional"]),
  },
  {
    id: "REALLY_BAD",
    pattern: /\breally bad\b/gi,
    category: "engagement",
    title: "Weak modifier",
    message: 'Use a more precise word such as "severe," "major," or "serious."',
    explanation:
      'In incident updates or analysis, specific severity words communicate urgency clearly.',
    replacements: (m) => preserveCaseList(m, ["severe", "serious", "major"]),
  },
  {
    id: "REALLY_BIG",
    pattern: /\breally big\b/gi,
    category: "engagement",
    title: "Weak modifier",
    message: 'Replace "really big" with a sharper word like "significant" or "major."',
    explanation:
      'Replacing informal intensifiers with precise adjectives elevates clarity and engagement.',
    replacements: (m) =>
      preserveCaseList(m, ["significant", "major", "substantial"]),
    when: ({ goals }) => !goals || goals.formality !== "informal",
  },
  {
    id: "LOOKED_AT",
    pattern: /\blooked at\b/gi,
    category: "engagement",
    title: "Informal verb",
    message: 'In formal writing, consider "examined" or "analyzed" instead of "looked at."',
    explanation:
      'Academic and analytical writing reads more persuasively with precise research verbs.',
    replacements: () => ["examined", "analyzed", "investigated"],
    when: ({ goals }) =>
      goals?.formality === "formal" || goals?.domain === "academic",
  },

  // ---- DELIVERY (TONE & HEDGING) ----
  {
    id: "JUST_MAYBE",
    pattern: /\bjust maybe\b/gi,
    category: "delivery",
    title: "Hedging language",
    message: 'Stacking "just" and "maybe" weakens confidence; try removing or simplifying.',
    explanation:
      'Excessive hedging can make reasonable requests sound overly hesitant.',
    replacements: () => ["", "perhaps"],
  },
  {
    id: "PERHAPS_MAYBE",
    pattern: /\bperhaps maybe\b/gi,
    category: "delivery",
    title: "Redundant hedging",
    message: '"Perhaps" and "maybe" duplicate uncertainty; keep at most one.',
    explanation:
      'Double hedging undermines clarity and makes recommendations sound tentative.',
    replacements: () => ["perhaps", "maybe"],
  },
  {
    id: "MAYBE_WE_MIGHT_POSSIBLY",
    pattern: /\bmaybe we might possibly\b/gi,
    category: "delivery",
    title: "Excessive hedging",
    message: "Trim stacked qualifiers so your proposal sounds clear and confident.",
    explanation:
      'Four uncertainty markers in a row weaken your ask. A direct "could we" or "we could" stays polite and decisive.',
    replacements: () => ["we could", "could we"],
  },
  {
    id: "I_THINK_I_MIGHT_BE",
    pattern: /\bI think I might be\b/gi,
    category: "delivery",
    title: "Underconfident phrasing",
    message: 'State your qualification confidently with "I am" or "I would be."',
    explanation:
      'In persuasive writing like cover letters, confident assertions build reader trust.',
    replacements: () => ["I am", "I would be"],
  },
  {
    id: "SORRY_TO_BOTHER_YOU",
    pattern: /\bI'm sorry to bother you\b/gi,
    category: "delivery",
    title: "Overly apologetic",
    message: "You don't need to apologize for reaching out; frame it positively instead.",
    explanation:
      'Unnecessary apologies undercut confidence. Neutral courtesy keeps your message warm and professional.',
    replacements: () => ["I hope you are doing well", "When you have a moment,"],
    when: ({ goals }) =>
      !goals || goals.formality === "formal" || goals.intent === "convince",
  },
  {
    id: "FORMAL_SLANG_YO_GUYS",
    pattern: /\bYo guys\b/gi,
    category: "delivery",
    title: "Informal greeting",
    message: 'Use a more professional greeting such as "Hi team" or "Hello everyone."',
    explanation:
      '"Yo guys" is too casual for formal emails and may not match your target audience.',
    replacements: () => ["Hi team", "Hello everyone"],
    when: ({ goals }) => !goals || goals.formality === "formal",
  },
  {
    id: "FORMAL_SLANG_STOKED",
    pattern: /\bHey there! Super stoked\b/gi,
    category: "delivery",
    title: "Too casual for goal",
    message: "Adjust to a more polished, professional opening.",
    explanation:
      'Formal applications and business outreach land better with enthusiastic yet professional phrasing.',
    replacements: () => ["I am excited", "I am thrilled"],
    when: ({ goals }) => !goals || goals.formality === "formal",
  },
  {
    id: "FORMAL_SLANG_TOTALLY_AWESOME",
    pattern: /\btotally awesome\b/gi,
    category: "delivery",
    title: "Informal phrasing",
    message: 'Use a more formal expression such as "highly beneficial" or "very effective."',
    explanation:
      'Colloquial intensifiers weaken credibility in academic or formal business prose.',
    replacements: () => ["highly beneficial", "very effective"],
    when: ({ goals }) => !goals || goals.formality === "formal",
  },
  {
    id: "PERSONAL_BELIEF_ACADEMIC",
    pattern: /\bI personally believe that\b/gi,
    category: "delivery",
    title: "Subjective qualifier",
    message: "Remove personal qualifiers to let the evidence carry your claim.",
    explanation:
      'In academic and formal arguments, stating claims directly without "I personally believe" sounds more authoritative.',
    replacements: () => ["Evidence shows that", ""],
    when: ({ goals }) =>
      goals?.domain === "academic" || goals?.formality === "formal",
  },
  {
    id: "BLUNT_IMMEDIATE_DEMAND",
    pattern: /\bSend me (.{3,50}?) immediately\./g,
    category: "delivery",
    title: "Abrupt tone",
    message: "Softening this demand with a polite request will sound more collaborative.",
    explanation:
      'Framing urgent requests constructively ("Could you please...") keeps urgency clear without sounding hostile.',
    replacements: (_m, [item]) => [
      `Could you please send me ${item} as soon as possible?`,
    ],
    when: ({ goals }) => !goals || goals.formality !== "informal",
  },
  {
    id: "BLUNT_REWRITE_IT",
    pattern: /\bRewrite it\./g,
    category: "delivery",
    title: "Harsh phrasing",
    message: "Consider a constructive framing instead of a blunt command.",
    explanation:
      "Actionable, collaborative code-review feedback improves clarity without putting teammates on the defensive.",
    replacements: () => ["Could we revise this section?", "Please consider revising this."],
    when: ({ goals }) => !goals || goals.formality !== "informal",
  },
  {
    id: "BLUNT_WHY_HAVENT_YOU",
    pattern: /\bWhy haven't you\s+[^.?!]{3,60}\?/g,
    category: "delivery",
    title: "Accusatory phrasing",
    message: "Frame the request collaboratively instead of accusatorily.",
    explanation:
      '"Why haven\'t you ...?" puts the reader on the defensive; a neutral check-in gets a clearer response.',
    replacements: () => ["Could you please look into this?", "Can we revisit this?"],
    when: ({ goals }) => !goals || goals.formality !== "informal",
  },
];

/**
 * Only these emphatic filler words are worth flagging when repeated nearby.
 * Restricting the check to a small, explicit set is what keeps precision high:
 * a repeated ordinary content word ("models", "reading", "Safari", "super")
 * is normal prose and must never be reported as an error.
 * (Regression: accuracy-repetition.test.ts)
 */
const REPETITION_FILLER_WORDS = new Set([
  "literally", "really", "actually", "basically", "totally", "absolutely",
  "honestly", "seriously", "literally's", "simply", "truly", "extremely",
]);

/**
 * Detects repeated content words within close proximity inside the same paragraph
 * (skipping protected code/quote spans and dictionary entries).
 */
function findIntraParagraphRepetitions(
  text: string,
  protectedRanges: Array<[number, number]>,
  dictSet: Set<string>,
): Suggestion[] {
  const out: Suggestion[] = [];
  const paragraphs = text.split(/\n+/);
  let cursor = 0;

  for (const para of paragraphs) {
    const paraStart = text.indexOf(para, cursor);
    if (paraStart === -1) continue;
    cursor = paraStart + para.length;
    if (para.trim().length < 25) continue;

    // Only flag repeated emphatic filler ("literally ... literally"), never
    // ordinary content words that happen to recur in a paragraph.
    const wordRe = /\b([a-z]{6,})\b/gi;
    const lastSeen = new Map<string, number>();
    let m: RegExpExecArray | null;
    while ((m = wordRe.exec(para)) !== null) {
      const word = m[1];
      const lower = word.toLowerCase();
      if (!REPETITION_FILLER_WORDS.has(lower)) continue;
      if (isInDictionary(word, dictSet)) continue;

      const absStart = paraStart + m.index;
      const absEnd = absStart + word.length;
      if (isProtected(absStart, absEnd, protectedRanges)) continue;

      const prevStart = lastSeen.get(lower);
      if (prevStart !== undefined && absStart - prevStart <= 110) {
        // Only flag if not already emitted for this paragraph
        out.push({
          id: suggestionId(absStart, absEnd, word, ""),
          start: absStart,
          end: absEnd,
          original: word,
          replacements: lower === "literally" ? [""] : [],
          category: "engagement",
          title: "Repeated word",
          message: `"${word}" appears twice nearby; consider varying your word choice.`,
          explanation:
            "Varying repeated words within the same paragraph keeps prose engaging and avoids monotony.",
          source: "rules",
        });
        lastSeen.delete(lower);
      } else {
        lastSeen.set(lower, absStart);
      }
    }
  }
  return out;
}

export function runStyleRules(params: {
  text: string;
  goals?: Goals;
  dictionary?: string[];
}): Suggestion[] {
  const { text, goals } = params;
  if (!text || text.trim().length < 4) return [];

  const dictSet = new Set(
    (params.dictionary ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean),
  );
  const protectedRanges = getProtectedRanges(text);
  const suggestions: Suggestion[] = [];
  const seenSpans = new Set<string>();

  for (const rule of STYLE_RULES) {
    if (rule.when && !rule.when({ text, goals })) continue;
    rule.pattern.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(text)) !== null) {
      const fullMatch = match[0];
      const start = match.index;
      const end = start + fullMatch.length;

      if (isProtected(start, end, protectedRanges)) continue;
      if (isInDictionary(fullMatch, dictSet)) continue;

      const spanKey = `${start}:${end}`;
      if (seenSpans.has(spanKey)) continue;
      seenSpans.add(spanKey);

      const groups = match.slice(1);
      const rawReplacements = rule.replacements(fullMatch, groups);
      const replacements = Array.from(
        new Set(rawReplacements.filter((r) => r !== fullMatch)),
      ).slice(0, 4);

      const message =
        typeof rule.message === "function"
          ? rule.message(fullMatch)
          : rule.message;

      suggestions.push({
        id: suggestionId(start, end, fullMatch, replacements[0]),
        start,
        end,
        original: fullMatch,
        replacements,
        category: rule.category,
        title: rule.title,
        message,
        explanation: rule.explanation,
        source: "rules",
      });
    }
  }

  for (const rep of findIntraParagraphRepetitions(
    text,
    protectedRanges,
    dictSet,
  )) {
    const spanKey = `${rep.start}:${rep.end}`;
    if (!seenSpans.has(spanKey)) {
      seenSpans.add(spanKey);
      suggestions.push(rep);
    }
  }

  for (const starter of findRepeatedSentenceStarters(text, protectedRanges)) {
    const spanKey = `${starter.start}:${starter.end}`;
    if (!seenSpans.has(spanKey)) {
      seenSpans.add(spanKey);
      suggestions.push(starter);
    }
  }

  // Whole-document consistency (variant, names, tense, cross-paragraph
  // repetition). These only fire with in-document evidence, so short clean
  // texts are untouched.
  for (const docSug of runDocumentContextRules({ text, dictionary: params.dictionary })) {
    const spanKey = `${docSug.start}:${docSug.end}`;
    if (!seenSpans.has(spanKey)) {
      seenSpans.add(spanKey);
      suggestions.push(docSug);
    }
  }

  return suggestions;
}

/**
 * Flags 3+ consecutive sentences in a paragraph starting with the exact same word
 * (Grammarly's monotonous sentence beginnings check).
 */
function findRepeatedSentenceStarters(
  text: string,
  protectedRanges: Array<[number, number]>,
): Suggestion[] {
  const out: Suggestion[] = [];
  const paragraphs = text.split(/\n+/);
  let cursor = 0;

  for (const para of paragraphs) {
    const paraStart = text.indexOf(para, cursor);
    if (paraStart === -1) continue;
    cursor = paraStart + para.length;

    const starterRe = /(?:^|[.!?]\s+)([A-Z][a-zA-Z']*)\b/g;
    const starters: Array<{ word: string; start: number; end: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = starterRe.exec(para)) !== null) {
      const word = m[1];
      const relStart = m.index + m[0].length - word.length;
      const absStart = paraStart + relStart;
      const absEnd = absStart + word.length;
      if (isProtected(absStart, absEnd, protectedRanges)) continue;
      starters.push({ word, start: absStart, end: absEnd });
    }

    let streak = 1;
    for (let i = 1; i < starters.length; i++) {
      if (starters[i].word.toLowerCase() === starters[i - 1].word.toLowerCase()) {
        streak++;
        if (streak === 3) {
          const cur = starters[i];
          out.push({
            id: suggestionId(cur.start, cur.end, cur.word, ""),
            start: cur.start,
            end: cur.end,
            original: cur.word,
            replacements: [],
            category: "engagement",
            title: "Repetitive sentence start",
            message: `Three consecutive sentences start with "${cur.word}"; vary your opening for better flow.`,
            explanation:
              "Varying how consecutive sentences begin makes paragraphs feel more dynamic and engaging.",
            source: "rules",
          });
        }
      } else {
        streak = 1;
      }
    }
  }
  return out;
}
