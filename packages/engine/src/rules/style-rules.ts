import type { Category, Goals, Suggestion } from "../types.js";
import { suggestionId } from "../utils/hash.js";
import { isInDictionary } from "../utils/text.js";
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
 * Computes UTF-16 ranges that should not be flagged by style rules
 * (fenced code blocks, inline code, URLs, and quoted dialogue).
 */
function getProtectedRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const patterns = [
    /```[\s\S]*?```/g,
    /`[^`\n]+`/g,
    /https?:\/\/[^\s)>\]]+/g,
    /"[^"\n]{2,}"/g,
    /“[^”\n]{2,}”/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      ranges.push([m.index, m.index + m[0].length]);
    }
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
    pattern: /\bbetween you and I\b/g,
    category: "correctness",
    title: "Pronoun case",
    message: 'Use the object pronoun "me" after the preposition "between."',
    explanation:
      'Prepositions such as "between" require object pronouns ("me," "him," "her," "us"), not subject pronouns ("I").',
    replacements: (m) => [m.replace(/I$/, "me")],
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
    pattern: /\b(if|when|while)\s+your\s+(building|running|writing|making|trying|looking|working|starting|planning|going|shipping|deploying)\b/gi,
    category: "correctness",
    title: "Your vs. you're",
    message: 'Use the contraction "you\'re" (you are) before a verb ending in -ing.',
    explanation:
      '"Your" shows possession, whereas "you\'re" is short for "you are."',
    replacements: (_m, [conj, verb]) => [`${conj} you're ${verb}`],
  },
  {
    id: "ITS_CONTRACTION_CONTEXT",
    pattern: /\b(its)\s+(important|wild|blocking|an exciting|going to|clear that|time to|hard to|easy to|helpful to)\b/gi,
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
];

const REPETITION_STOPWORDS = new Set([
  "about", "after", "again", "against", "almost", "already", "always", "among",
  "another", "around", "because", "before", "being", "between", "could", "every",
  "first", "found", "great", "having", "however", "important", "large", "later",
  "local", "might", "never", "other", "people", "place", "point", "quite",
  "right", "should", "since", "small", "something", "still", "their", "there",
  "these", "thing", "think", "those", "though", "three", "through", "today",
  "under", "until", "using", "water", "where", "which", "while", "world",
  "would", "years", "really", "actually", "literally", "software", "teams",
  "system", "systems", "design", "writing", "users", "product", "experience",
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

    // Look for repeated emphatic adverbs or words like "literally ... literally"
    const wordRe = /\b([a-z]{6,})\b/gi;
    const lastSeen = new Map<string, number>();
    let m: RegExpExecArray | null;
    while ((m = wordRe.exec(para)) !== null) {
      const word = m[1];
      const lower = word.toLowerCase();
      if (REPETITION_STOPWORDS.has(lower) && lower !== "literally") {
        // Skip common words except classic repeated filler like "literally"
        continue;
      }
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
