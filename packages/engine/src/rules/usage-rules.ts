import type { PatternRule } from "./style-rules.js";

/**
 * Agreement, word-choice and verb-pattern mistakes that LanguageTool leaves
 * alone (tuning: evals/tuning/usage.ts). Each rule matches a closed list of
 * words in a position where the correct reading is not possible, and most only
 * look at the start of a sentence, where the subject is certain. The match is
 * the wrong word itself wherever that is enough to fix it.
 */
const START = String.raw`(?:^|[.!?]\s+|\n\s*)`;
const FAMILY =
  "mother|father|mum|mom|dad|brother|sister|son|daughter|wife|husband|uncle|aunt|cousin|grandmother|grandfather";
const PERSON = "man|woman|person|boy|girl|student|teacher|doctor|driver|lady|guy";
const PEOPLE =
  "people|students|children|visitors|employees|customers|users|players|participants|tourists|workers|patients";
const TIME =
  "(?:last|yesterday|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|christmas|(?:19|20)\\d\\d)";

const SINGULAR: Record<string, string> = { are: "is", were: "was", have: "has", do: "does" };
const PLURAL: Record<string, string> = {
  is: "are", was: "were", has: "have", lives: "live", works: "work", goes: "go", likes: "like", wants: "want",
};
const PAST: Record<string, string> = {
  go: "went", goes: "went", see: "saw", sees: "saw", buy: "bought", buys: "bought", eat: "ate", eats: "ate",
  write: "wrote", writes: "wrote", meet: "met", meets: "met", take: "took", takes: "took", come: "came",
  comes: "came", visit: "visited", visits: "visited", travel: "travelled", travels: "travelled",
  forget: "forgot", forgets: "forgot", lose: "lost", loses: "lost",
};
const SUBJECT: Record<string, string> = { me: "I", him: "he", her: "she", us: "we", them: "they" };

const cap = (word: string) => word[0].toUpperCase() + word.slice(1);
const one = (table: Record<string, string>) => (match: string) => [table[match.toLowerCase()]];
const alternatives = (table: Record<string, string>) => Object.keys(table).join("|");

export const USAGE_RULES: PatternRule[] = [
  {
    id: "ONE_OF_PLURAL_VERB",
    pattern: new RegExp(
      String.raw`(?<=${START}One of (?:my|his|her|our|their|your|the|these|those) (?:[a-z]+ )?[a-z]+s )(?:are|were|have)\b`,
      "g",
    ),
    category: "correctness",
    title: "Subject-verb agreement",
    message: 'The subject is "one," so the verb is singular.',
    explanation: 'In "one of my friends," the verb agrees with "one," not with "friends."',
    replacements: one(SINGULAR),
  },
  {
    id: "EVERYONE_PLURAL_VERB",
    // "Everyone have a seat" is a command, so "have" needs a following phrase
    // that a command would not use.
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Everyone|Everybody|Someone|Somebody|Nobody|No one) )(?:are|have(?= (?:to|been|already|got|a different|different|their own|the right)\b))\b`,
      "g",
    ),
    category: "correctness",
    title: "Subject-verb agreement",
    message: "This pronoun takes a singular verb.",
    explanation: '"Everyone," "somebody" and "nobody" refer to people one at a time, so the verb is singular.',
    replacements: one(SINGULAR),
  },
  {
    id: "NEWS_PLURAL_VERB",
    pattern: new RegExp(String.raw`(?<=${START}The news )(?:are|were|have)\b`, "g"),
    category: "correctness",
    title: "Subject-verb agreement",
    message: '"News" is singular in English.',
    explanation: 'Although it ends in "s," "news" takes a singular verb: "the news is good."',
    replacements: one(SINGULAR),
  },
  {
    id: "FAMILY_PAIR_SINGULAR_VERB",
    pattern: new RegExp(
      String.raw`(?<=${START}(?:My|His|Her|Our|Their|Your) (?:${FAMILY}) and (?:my |his |her |our |their |your )?(?:${FAMILY}) )(?:${alternatives(PLURAL)})\b`,
      "g",
    ),
    category: "correctness",
    title: "Subject-verb agreement",
    message: "Two people take a plural verb.",
    explanation: 'A subject joined by "and" is plural: "my brother and sister live here."',
    replacements: one(PLURAL),
  },
  {
    id: "PAST_TIME_PRESENT_VERB",
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Yesterday|Last (?:night|week|weekend|month|year|summer|winter)),? (?:I|he|she|we|they) )(?:${alternatives(PAST)})\b`,
      "g",
    ),
    category: "correctness",
    title: "Verb tense",
    message: "Use the past tense for a finished time.",
    explanation: 'Phrases such as "yesterday" and "last year" name a finished time, so the verb is in the past.',
    replacements: one(PAST),
  },
  {
    id: "WHEN_PAST_IS_VING",
    pattern: new RegExp(
      String.raw`(?<=${START}When (?:I|we|he|she|they) (?:arrived|came in|came back|got home|got there|walked in|called),? (?:he|she|it|they) )(?:is|are)(?= [a-z]+ing\b)`,
      "g",
    ),
    category: "correctness",
    title: "Verb tense",
    message: "Match the past tense of the first clause.",
    explanation: "Something already in progress at a past moment takes the past continuous.",
    replacements: (match) => [match === "is" ? "was" : "were"],
  },
  {
    id: "IS_VING_SINCE",
    pattern: new RegExp(
      String.raw`(?<=\b(?:he|she|it|we|they) )(?:is|are)(?= (?:working|living|studying|waiting|teaching|learning|playing|raining)(?: [a-z]+){0,3} since ${TIME}\b)`,
      "gi",
    ),
    category: "correctness",
    title: "Verb tense",
    message: 'Use the present perfect with "since."',
    explanation: 'An action that began in the past and continues now takes "has been" or "have been."',
    replacements: (match) => [match.toLowerCase() === "is" ? "has been" : "have been"],
  },
  {
    id: "YOUR_ARTICLE",
    pattern: /\byour(?= (?:the|an?) (?!cappella)[a-z]{3,})/gi,
    category: "correctness",
    title: "Your vs. you're",
    message: 'Use "you\'re" (you are) here.',
    explanation: '"Your" shows possession and cannot come before "a," "an" or "the."',
    replacements: (match) => [match[0] === "Y" ? "You're" : "you're"],
  },
  {
    id: "WHOSE_COMING",
    pattern: new RegExp(
      String.raw`(?<=${START})Whose(?= (?:coming|going) (?:to|with|tonight|tomorrow|home|over)\b[^.!?\n]*\?)`,
      "g",
    ),
    category: "correctness",
    title: "Whose vs. who's",
    message: 'Use "who\'s" (who is) here.',
    explanation: '"Whose" asks who owns something; "who\'s" is short for "who is."',
    replacements: () => ["Who's"],
  },
  {
    id: "PERSON_WHICH",
    pattern: new RegExp(
      String.raw`(?<=${START}(?:The|A) (?:${PERSON}) )which(?= (?:is|was|has|had|lives|works|called|helped|came|said|told|wants)\b)`,
      "g",
    ),
    category: "correctness",
    title: "Who vs. which",
    message: 'Use "who" for people.',
    explanation: '"Which" refers to things; people take "who" or "that."',
    replacements: () => ["who", "that"],
  },
  {
    id: "AMOUNT_OF_PEOPLE",
    pattern: new RegExp(String.raw`\bamounts?(?= of (?:${PEOPLE})\b)`, "gi"),
    category: "correctness",
    title: "Amount vs. number",
    message: 'Use "number" for people you can count.',
    explanation: '"Amount" goes with things measured as a mass; "number" goes with things you can count.',
    replacements: (match) => {
      const word = /s$/i.test(match) ? "numbers" : "number";
      return [match[0] === "A" ? cap(word) : word];
    },
  },
  {
    id: "UNCOUNTABLE_ADVICES",
    pattern: /\b(many|some|several|these|good) (advices|homeworks|furnitures)\b/gi,
    category: "correctness",
    title: "Uncountable noun",
    message: "This noun has no plural in English.",
    explanation: 'Words such as "advice," "homework" and "furniture" stay singular: "some advice," "a lot of homework."',
    replacements: (_match, [quantity, noun]) => {
      const singular: Record<string, string> = { many: "much", several: "some", these: "this" };
      const word = singular[quantity.toLowerCase()] ?? quantity.toLowerCase();
      return [`${/^[A-Z]/.test(quantity) ? cap(word) : word} ${noun.slice(0, -1)}`];
    },
  },
  {
    id: "MADE_ME_TO",
    pattern: /\b((?:makes?|made) (?:me|him|us|them)) to (?=(?:cry|laugh|smile|feel|think|wait|believe|understand|realise|realize)\b)/gi,
    category: "correctness",
    title: "Verb pattern",
    message: 'Drop "to" after "make" and a person.',
    explanation: '"Make someone do something" takes the plain verb: "she made me laugh."',
    replacements: (_match, [start]) => [`${start} `],
  },
  {
    id: "SUGGEST_ME_TO",
    pattern: /\b(suggest(?:s|ed)?) (me|him|us|them) to (?=(?:go|try|read|take|see|visit|use|buy|apply|study|talk|speak|wait|change|start|stop|do|get|look|make)\b)/gi,
    category: "correctness",
    title: "Verb pattern",
    message: '"Suggest" is followed by "that" and a subject.',
    explanation: 'English says "she suggested that I go," not "she suggested me to go."',
    replacements: (_match, [verb, person]) => [`${verb} that ${SUBJECT[person.toLowerCase()]} `],
  },
  {
    id: "EXPLAIN_ME",
    pattern: /\bexplain(ed|s)? (?=(?:me|us) (?:this|the|how|why|what)\b)/gi,
    category: "correctness",
    title: "Verb pattern",
    message: 'Add "to" before the person after "explain."',
    explanation: 'You explain something to someone: "can you explain this to me?"',
    replacements: (match) => [`${match}to `],
  },
  {
    id: "TOLD_THAT",
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They) )told(?= that (?:I|he|she|we|they|it) (?:was|were|is|are|had|has|have|would|will|could)\b)`,
      "g",
    ),
    category: "correctness",
    title: "Say vs. tell",
    message: 'Use "said" when you do not name the listener.',
    explanation: '"Tell" needs a listener ("he told me that…"); "say" does not ("he said that…").',
    replacements: () => ["said"],
  },
  {
    id: "ARRIVED_TO_PLACE",
    pattern: /(?<=\barriv(?:e|es|ed|ing) )to(?= (?:the|my|our|his|her|their) (?:airport|station|hotel|school|office|hospital|restaurant|university|meeting)\b)/gi,
    category: "correctness",
    title: "Preposition",
    message: 'Use "at" with "arrive" and a place.',
    explanation: 'You arrive at a building or an event, and in a city or country.',
    replacements: () => ["at"],
  },
  {
    id: "GOOD_IN_SKILL",
    pattern: /(?<=\b(?:I am|I'm|(?:he|she) is|(?:he|she)'s|(?:we|they|you) are|(?:I|he|she) was) (?:very |really |so |not )?(?:good|bad) )in(?= (?:maths|mathematics|chess|sports|football|tennis|singing|dancing|drawing|swimming|cooking)\b)/gi,
    category: "correctness",
    title: "Preposition",
    message: 'Use "at" with a skill.',
    explanation: 'You are good or bad "at" an activity.',
    replacements: () => ["at"],
  },
  {
    id: "PLAY_GOOD",
    pattern: /(?<=\b(?:plays?|played|speaks?|spoke) (?:football|tennis|chess|basketball|guitar|piano|English|French|Spanish|Portuguese|German) (?:very |really |so )?)good(?=[.,!?;])/gi,
    category: "correctness",
    title: "Adjective vs. adverb",
    message: 'Use the adverb "well" to describe how someone does something.',
    explanation: '"Good" describes a thing or person; "well" describes an action.',
    replacements: () => ["well"],
  },
  {
    id: "ME_AND_HIM_SUBJECT",
    pattern: new RegExp(
      String.raw`(?<=${START})Me and (him|her|them|my [a-z]+)(?= (?:went|go|are|were|have|had|like|want|play|played|saw|got|live|work)\b)`,
      "g",
    ),
    category: "correctness",
    title: "Pronoun case",
    message: 'Use "I," and put the other person first.',
    explanation: 'The subject of a verb takes "I," "he," "she" and "they."',
    replacements: (_match, [other]) => [`${cap(SUBJECT[other] ?? other)} and I`],
  },
];
