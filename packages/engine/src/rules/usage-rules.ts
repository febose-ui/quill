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
const PARTICIPLE: Record<string, string> = {
  seen: "saw", met: "met", bought: "bought", visited: "visited", finished: "finished", gone: "went", eaten: "ate",
  written: "wrote", received: "received", watched: "watched", lost: "lost", started: "started", moved: "moved",
};
const REPORTING =
  "said|added|replied|asked|recalled|explained|admitted|claimed|believed|insisted|noted|remarked|whispered|shouted|supposed|guessed|suggested|argued|promised|warned|reported|announced|agreed|confessed|answered|repeated|continued|remembered|realised|realized|noticed|decided|hoped|wondered|imagined|assumed|feared";
/** A finite verb of a plain statement; "have to say" and "was told" are asides. */
const STATEMENT_VERB = String.raw`(?!(?:${REPORTING})\b|(?:have|had|has) to\b|(?:was|were|am|is|are) (?:told|sure|afraid|sorry|certain|informed)\b)(?:am|is|are|was|were|has|have|had|could|could not|couldn't|did not|didn't|went|got|left|came|made|took|bought|saw|ran|ate|won|lost|sat|slept|spent|gave|found|met|[a-z]{3,}ed)`;
const SUBJECT: Record<string, string> = { me: "I", him: "he", her: "she", us: "we", them: "they", you: "you" };

/** Verbs that often follow a preposition by mistake, with their -ing forms. */
const GERUND: Record<string, string> = {
  help: "helping", send: "sending", call: "calling", invite: "inviting", give: "giving", tell: "telling",
  come: "coming", let: "letting", teach: "teaching", visit: "visiting", join: "joining", leave: "leaving",
  go: "going", start: "starting", eat: "eating", sleep: "sleeping", buy: "buying", sign: "signing",
};
const COUNTRY = "France|Spain|Italy|Germany|Portugal|England|Brazil|China|India|Japan|Greece|Poland|Mexico|Canada|Ireland|Scotland|Africa|Europe|Asia";
const TIME_UNIT = "minute|hour|day|week|month|year";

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
    pattern: /\b(suggest(?:s|ed)?) (me|him|her|us|them|you) to (?=(?:go|try|read|take|see|visit|use|buy|apply|study|talk|speak|wait|change|start|stop|do|get|look|make)\b)/gi,
    category: "correctness",
    title: "Verb pattern",
    message: '"Suggest" is followed by "that" and a subject.',
    explanation: 'English says "she suggested that I go," not "she suggested me to go."',
    replacements: (_match, [verb, person]) => [`${verb} that ${SUBJECT[person.toLowerCase()]} `],
  },
  {
    id: "EXPLAIN_ME",
    pattern: /(?<=\bexplain(?:ed|s)? )(?:me|us)(?= (?:this|the|how|why|what)\b)/gi,
    category: "correctness",
    title: "Verb pattern",
    message: 'Add "to" before the person after "explain."',
    explanation: 'You explain something to someone: "can you explain this to me?"',
    replacements: (match) => [`to ${match}`],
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
  {
    id: "PERFECT_FINISHED_TIME",
    pattern: new RegExp(
      String.raw`(?<=\b(?:I|he|she|we|they) )(?:have|has) (${alternatives(PARTICIPLE)})(?= (?:(?!since|over|in|until|by|for|from|of|during|than|the)[a-z]+ ){1,4}(?:yesterday(?!'s)|last (?:night|week|month|year))\b)`,
      "gi",
    ),
    category: "correctness",
    title: "Verb tense",
    message: "Use the simple past with a finished time.",
    explanation: 'The present perfect cannot go with "yesterday" or "last year": "I saw her yesterday."',
    replacements: (_match, [participle]) => [PARTICIPLE[participle.toLowerCase()]],
  },
  {
    id: "IS_VING_YESTERDAY",
    pattern: /(?<=\b(?:I|he|she|it|we|they) )(?:am|is|are)(?= [a-z]+ing (?:[a-z]+ ){0,3}yesterday(?!'s)\b)/gi,
    category: "correctness",
    title: "Verb tense",
    message: 'Use the past tense with "yesterday."',
    explanation: '"Yesterday" is a finished time, so the verb is in the past.',
    replacements: (match) => [match.toLowerCase() === "are" ? "were" : "was"],
  },
  {
    id: "AGE_WITH_HAVE",
    pattern: new RegExp(String.raw`(?<=${START}(?:I|He|She) )(have|has) (1\d|[2-9]\d) years(?=\.| and\b)`, "g"),
    category: "correctness",
    title: "Age",
    message: 'Use "be" for age.',
    explanation: 'English says "I am 25 years old," not "I have 25 years."',
    replacements: (_match, [verb, age]) => [`${verb === "have" ? "am" : "is"} ${age} years old`],
  },
  {
    id: "DO_A_DECISION",
    pattern: /\b(do|does|did|doing|done)(?= (?:a|an) (?:big |small |final |difficult |quick |special )?(?:decision|effort|mistake|suggestion|complaint|phone call)\b)/gi,
    category: "correctness",
    title: "Do vs. make",
    message: 'Use "make" with this noun.',
    explanation: "You make a decision, an effort, a mistake, a suggestion or a phone call.",
    replacements: (match) => {
      const verb = { do: "make", does: "makes", did: "made", doing: "making", done: "made" }[match.toLowerCase()]!;
      return [/^[A-Z]/.test(match) ? cap(verb) : verb];
    },
  },
  {
    id: "MAKE_HOMEWORK",
    // "It made my homework easier" is fine, so the phrase has to end there.
    pattern: /\b(makes?|made|making)(?= (?:my|your|his|her|our|their) homework(?:[.,!?;]| (?:yesterday|every|last night|before|after|on)\b))/g,
    category: "correctness",
    title: "Do vs. make",
    message: 'Use "do" with "homework."',
    explanation: 'You do homework; you do not "make" it.',
    replacements: (match) => [{ make: "do", makes: "does", made: "did", making: "doing" }[match]!],
  },
  {
    id: "PASS_A_GOOD_TIME",
    pattern: /\bpass(ed)?(?= an? (?:very |really )?(?:good|great|nice|wonderful|amazing) time\b)/g,
    category: "correctness",
    title: "Have vs. pass",
    message: 'You "have" a good time.',
    explanation: 'Time passes, but people have a good time: "we had a great time."',
    replacements: (_match, [past]) => [past ? "had" : "have"],
  },
  {
    id: "HOW_IT_WORKS_QUESTION",
    pattern: new RegExp(String.raw`(?<=${START})How (it|this|that|he|she) (work|look|feel|sound|happen|start|end|know)s\?`, "g"),
    category: "correctness",
    title: "Question form",
    message: 'A question needs "does."',
    explanation: '"How it works" is a title; the question is "How does it work?"',
    replacements: (_match, [subject, verb]) => [`How does ${subject} ${verb}?`],
  },
  {
    id: "WHAT_MEANS",
    pattern: new RegExp(String.raw`(?<=${START})What means (it|(?:this|that|the)(?: [a-z]+)?)\?`, "g"),
    category: "correctness",
    title: "Question form",
    message: 'Ask "What does … mean?"',
    explanation: 'A question about an object needs "does," and "mean" goes at the end.',
    replacements: (_match, [subject]) => [`What does ${subject} mean?`],
  },
  {
    id: "POLICE_PEOPLE_SINGULAR_VERB",
    pattern: new RegExp(String.raw`(?<=${START}(?:The police|People) )(?:is|was|has)\b`, "g"),
    category: "correctness",
    title: "Subject-verb agreement",
    message: "This noun takes a plural verb.",
    explanation: '"Police" and "people" are plural in English: "the police are here."',
    replacements: one(PLURAL),
  },
  {
    id: "LONG_HAIRS",
    pattern: /(?<=\b(?:I have|he has|she has|I had|he had|she had) (?:very |really )?(?:long|short|dark|fair|blonde?|brown|black|red|curly|straight) )hairs(?=[.,!?;]| and\b)/gi,
    category: "correctness",
    title: "Uncountable noun",
    message: 'Use "hair" for all the hair on a head.',
    explanation: '"Hairs" means single strands; a person has long hair.',
    replacements: () => ["hair"],
  },
  {
    id: "BORROW_ME",
    pattern: /\bborrow(?= (?:me|us) (?:an?|the|your|some|that|this)\b)/g,
    category: "correctness",
    title: "Borrow vs. lend",
    message: 'Use "lend" when someone gives you something for a while.',
    explanation: "You borrow from someone; they lend to you.",
    replacements: () => ["lend"],
  },
  {
    id: "ASKED_WHERE_WAS",
    pattern: /(?<=\b(?:asked|told) (?:me|him|her|us|them) where )(was|were|is|are) ((?:the|my|your|his|her|our|their) [a-z]+)(?=[.,])/g,
    category: "correctness",
    title: "Indirect question",
    message: "Put the subject before the verb in an indirect question.",
    explanation: 'Direct: "Where is the station?" Indirect: "He asked me where the station was."',
    replacements: (_match, [verb, subject]) => [`${subject} ${verb}`],
  },
  {
    // The whole sentence is a question word, an auxiliary, a pronoun and the rest.
    id: "QUESTION_FULL_STOP",
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Where|When|Why|How|What|Who) (?:are|is|was|were|do|does|did|can|could|will|would|should|have|has) (?:you|he|she|we|they|I|it) [^.!?,;:\n"“”]{2,70})\.(?=\s|$)`,
      "g",
    ),
    category: "correctness",
    title: "Question mark",
    message: "End a question with a question mark.",
    explanation: "The verb comes before the subject here, so this is a direct question.",
    replacements: () => ["?"],
  },
  {
    id: "DISCUSS_ABOUT",
    pattern: /(?<=\bdiscuss(?:ed|es|ing)? )about (?=(?:the|this|these|those|it|my|our|their|his|her|your)\b)/g,
    category: "correctness",
    title: "Extra preposition",
    message: '"Discuss" does not need "about."',
    explanation: 'You discuss something, or you talk about it: "we discussed the plan."',
    replacements: () => [""],
  },
  {
    id: "MARRIED_WITH",
    pattern: /(?<=\b(?:am|is|are|was|were|got|getting) married )with(?= (?:him|her|an? (?:doctor|teacher|nurse|lawyer|engineer|dentist|lecturer|musician|footballer|foreigner|man|woman|cousin))\b)/g,
    category: "correctness",
    title: "Preposition",
    message: 'Say "married to" a person.',
    explanation: '"Married to" names the husband or wife; "married with children" says what the family has.',
    replacements: () => ["to"],
  },
  {
    id: "INTERESTED_ON",
    pattern: /(?<=\binterested )on(?= (?:music|sports?|art|history|science|politics|fashion|football|cooking|learning|working|studying|buying|joining|this|your)\b)/g,
    category: "correctness",
    title: "Preposition",
    message: 'Say "interested in."',
    explanation: '"Interested" is followed by "in."',
    replacements: () => ["in"],
  },
  {
    id: "HAVE_YEARS_OLD",
    pattern: new RegExp(String.raw`(?<=\b(I|[Hh]e|[Ss]he|[Tt]hey|[Ww]e|(?:[Mm]y|[Hh]is|[Hh]er) (?:${FAMILY})) )(?:have|has)(?= \d{1,3} years old\b)`, "g"),
    category: "correctness",
    title: "Age",
    message: 'Use "be" to give an age.',
    explanation: 'In English you are an age: "she is 20 years old."',
    replacements: (match, [subject]) => [match === "has" ? "is" : subject === "I" ? "am" : "are"],
  },
  {
    id: "THERE_IS_MANY",
    pattern: new RegExp(String.raw`(?<=${START}There )(?:is|was)(?= (?:many|several|a few) (?:[a-z]+s|people|children)\b)`, "g"),
    category: "correctness",
    title: "Subject-verb agreement",
    message: "Use a plural verb before a plural noun.",
    explanation: 'After "there," the verb agrees with the noun that follows: "there are many people."',
    replacements: one(PLURAL),
  },
  {
    id: "ONE_OF_SINGULAR_NOUN",
    pattern: new RegExp(
      String.raw`(?<=\b[Oo]ne of (?:my|his|her|our|their|your) (?:best |old |closest )?)(?:friend|colleague|classmate|neighbour|neighbor|teacher|student|brother|sister|cousin|uncle|aunt)(?= (?:is|was|has|had|lives|works|told|said|came|went)\b)`,
      "g",
    ),
    category: "correctness",
    title: "Plural noun",
    message: '"One of" needs a plural noun.',
    explanation: 'The phrase picks one out of a group, so the group is plural: "one of my friends."',
    replacements: (match) => [`${match}s`],
  },
  {
    id: "ARRIVED_TO",
    pattern: /(?<=\barriv(?:ed|es|ing) )to(?= ((?:the|my|our|his|her|their) (?:airport|station|hotel|office|school|hospital|party|meeting|beach|house)|(?:London|Paris|Lisbon|Porto|Madrid|Barcelona|Rome|Berlin|New York|England|Portugal|Spain|France|Italy|Germany))\b(?!['’]))/g,
    category: "correctness",
    title: "Preposition",
    message: 'Use "at" or "in" after "arrive."',
    explanation: 'You arrive at a building or an event, and in a town or a country.',
    replacements: (_match, [place]) => [/^[A-Z]/.test(place) ? "in" : "at"],
  },
  {
    id: "ALTHOUGH_BUT",
    pattern: new RegExp(String.raw`(?<=${START}(?:Although|Even though) [^.!?,;:\n]{3,80}, )but (?=(?:I|he|she|we|they|it|you|the)\b)`, "g"),
    category: "correctness",
    title: "Extra conjunction",
    message: 'Leave out "but" after "although."',
    explanation: '"Although" already joins the two parts of the sentence.',
    replacements: () => [""],
  },
  {
    id: "WHEN_WILL",
    pattern: new RegExp(
      String.raw`(?<=${START}(?:When|As soon as|After|Before) (?:I|you|we|they) )will (?=(?:arrive|finish|get|come|go|see|leave|return|have|know|graduate|start|reach|grow)\b[^.!?,;:\n]{0,60}, (?:I|you|we|they|he|she|it)(?:['’]ll| will)\b)`,
      "g",
    ),
    category: "correctness",
    title: "Tense",
    message: 'Use the present tense after "when" for the future.',
    explanation: 'Only the main part of the sentence takes "will": "When I arrive, I will call."',
    replacements: () => [""],
  },
  {
    id: "HISSELF",
    pattern: /\b(?:hisself|theirselves|theirself)\b/gi,
    category: "correctness",
    title: "Reflexive pronoun",
    message: "This is not the standard form.",
    explanation: 'The standard forms are "himself" and "themselves."',
    replacements: (match) => {
      const word = match.toLowerCase() === "hisself" ? "himself" : "themselves";
      return [/^[A-Z]/.test(match) ? cap(word) : word];
    },
  },
  {
    id: "LETS_GO",
    pattern: new RegExp(String.raw`(?<=${START})Lets(?= (?:go|see|start|try|meet|talk|get|take|do|eat|play|begin|move|keep|look|make|not)\b)`, "g"),
    category: "correctness",
    title: "Missing apostrophe",
    message: 'Write "Let\'s" for "let us."',
    explanation: '"Lets" means "allows"; a suggestion starts with "Let\'s."',
    replacements: () => ["Let's"],
  },
  {
    id: "YOUR_RIGHT_ABOUT",
    pattern: /\b([Yy])our(?= (?:right|wrong|mistaken) about\b)/g,
    category: "correctness",
    title: "Your vs. you're",
    message: 'Write "you\'re" for "you are."',
    explanation: '"Your" shows possession; "you\'re" is short for "you are."',
    replacements: (_match, [y]) => [`${y}ou're`],
  },
  {
    // Singular verbs only; the pronoun rule above handles "me and my sister went."
    id: "ME_AND_MY_GOES",
    pattern: new RegExp(
      String.raw`(?<=${START})Me and my ([a-z]+) (${alternatives(PLURAL)})\b`,
      "g",
    ),
    category: "correctness",
    title: "Subject pronoun",
    message: 'Use "I" for the subject, and a plural verb for two people.',
    explanation: 'Two people are the subject, and "me" is for the object: "My friend and I go to school."',
    replacements: (_match, [who, verb]) => [`My ${who} and I ${PLURAL[verb]}`],
  },
  {
    id: "WE_ARE_FIVE",
    pattern: new RegExp(
      String.raw`(?<=${START})We are (two|three|four|five|six|seven|eight|nine|ten)(?= in (?:my|our|the) (?:family|house|class|team|group|flat|room)\b)`,
      "g",
    ),
    category: "correctness",
    title: "Counting people",
    message: 'Use "there are ... of us" to say how many people there are.',
    explanation: 'English says "there are five of us in my family," not "we are five."',
    replacements: (_match, [count]) => [`There are ${count} of us`],
  },
  {
    // "I asked who was I to judge" is an idiom, so "who" is left out.
    id: "ASKED_WHERE_ARE_YOU",
    pattern: /(?<=\b(?:asked|wondered)(?: (?:me|you|him|her|us|them))? (?:where|why|when|how) )(am|is|are|was|were) (I|you|he|she|we|they)\b(?=[^.!?,;:\n"“”]{0,60}\.(?:\s|$))/g,
    category: "correctness",
    title: "Reported question",
    message: "Put the subject before the verb in a reported question.",
    explanation: 'A question inside a statement keeps the normal word order: "she asked where you were."',
    replacements: (_match, [verb, subject]) => [`${subject} ${verb}`],
  },
  {
    id: "MISSPELT_QUIZZES_PUBLICLY",
    pattern: /\b(?:quizes|publically)\b/gi,
    category: "correctness",
    title: "Spelling",
    message: "This word is misspelled.",
    explanation: 'The standard spellings are "quizzes" and "publicly."',
    replacements: (match) => {
      const word = match.toLowerCase() === "quizes" ? "quizzes" : "publicly";
      return [/^[A-Z]/.test(match) ? cap(word) : word];
    },
  },
  {
    id: "FASTLY",
    pattern: /\bfastly\b/g,
    category: "correctness",
    title: "Word form",
    message: 'The adverb of "fast" is also "fast."',
    explanation: '"Fast" does not take "-ly": "he drives fast."',
    replacements: () => ["fast"],
  },
  {
    id: "YEARS_OLD_CHILD",
    pattern: /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3}) years old(?= (?:child|kid|boy|girl|man|woman|son|daughter|brother|sister|student|dog|cat|car|house|building)\b)/gi,
    category: "correctness",
    title: "Compound adjective",
    message: 'Before a noun, write the age with hyphens and without the "s."',
    explanation: '"She is five years old," but "a five-year-old child."',
    replacements: (_match, [age]) => [`${age}-year-old`],
  },
  {
    id: "MINUTES_WALK",
    pattern: new RegExp(String.raw`(?<=\b(?:a|the|this|that|my|our) )(one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|\d{1,3}) (${TIME_UNIT})s(?= (?:walk|drive|flight|ride|break|delay|wait|trip|journey|meeting|course|contract)\b)`, "g"),
    category: "correctness",
    title: "Compound adjective",
    message: 'Before a noun, write the length with a hyphen and without the "s."',
    explanation: '"It takes ten minutes," but "a ten-minute walk."',
    replacements: (_match, [count, unit]) => [`${count}-${unit}`],
  },
  {
    id: "AFRAID_FROM",
    pattern: /(?<=\b(?:afraid|scared|frightened) )from(?= (?:the|a|an|my|your|his|her|our|their|me|you|him|us|them|dogs|spiders|heights|flying|losing|being|making)\b)/g,
    category: "correctness",
    title: "Preposition",
    message: 'People are afraid "of" something.',
    explanation: '"Afraid," "scared" and "frightened" take "of."',
    replacements: () => ["of"],
  },
  {
    id: "ITS_RAINING",
    pattern: new RegExp(String.raw`(?<=${START})Its(?= (?:raining|snowing|freezing|pouring|windy|sunny|cloudy)(?:[.,!?]| (?:again|outside|today|now|and|so|in|here)\b))`, "g"),
    category: "correctness",
    title: "Its vs. it's",
    message: 'Use "it\'s" (it is) here.',
    explanation: '"Its" shows possession, as in "the dog wagged its tail."',
    replacements: () => ["It's"],
  },
  {
    id: "WENT_THEIR",
    pattern: /(?<=\b(?:go|goes|going|went|been|live|lived|lives|stay|stayed) )their(?=[.!?](?:\s|$)| (?:yesterday|today|tomorrow|tonight|last|next|every|again|together|by|for|on|since)\b)/g,
    category: "correctness",
    title: "Their vs. there",
    message: 'Use "there" for a place.',
    explanation: '"Their" shows possession and needs a noun after it.',
    replacements: () => ["there"],
  },
  {
    id: "YOUR_WELCOME",
    pattern: new RegExp(String.raw`(?<=${START})Your(?= welcome(?:[.!,]|$))`, "g"),
    category: "correctness",
    title: "Your vs. you're",
    message: 'Use "you\'re" (you are) here.',
    explanation: 'The reply to thanks is "you are welcome."',
    replacements: () => ["You're"],
  },
  {
    id: "PAST_THE_EXAM",
    pattern: /(?<=\b(?:I|he|she|we|they|you|He|She|We|They|You) )past(?= (?:the|my|his|her|our|their|all) (?:exams?|tests?|course|interview)\b)/g,
    category: "correctness",
    title: "Past vs. passed",
    message: 'The verb is "passed."',
    explanation: '"Past" is a time or a direction: "the past," "walk past the shop."',
    replacements: () => ["passed"],
  },
  {
    id: "HELLO_HOW_ARE_YOU",
    pattern: new RegExp(String.raw`(?<=${START})(?:Hello|Hi|Hey|Good morning|Good afternoon|Good evening)(?= how are (?:you|things)\b)`, "g"),
    category: "correctness",
    title: "Missing comma",
    message: 'Put a comma after the greeting.',
    explanation: 'A greeting is set off from the question that follows it.',
    replacements: (match) => [`${match},`],
  },
  {
    id: "THESE_BOOK_IS",
    pattern: new RegExp(String.raw`(?<=${START})(These|Those)(?= (?:book|car|house|idea|word|picture|phone|problem|question|table|room|computer|letter|story|song|movie|film|city|shop|person|child|man|woman) (?:is|was|has)\b)`, "g"),
    category: "correctness",
    title: "Singular and plural",
    message: 'Use "this" or "that" with one thing.',
    explanation: '"These" and "those" are for more than one.',
    replacements: (match) => [match === "These" ? "This" : "That"],
  },
  {
    id: "A_GOOD_ADVISE",
    pattern: /(?<=\b(?:a good|good|some|any|your|my|his|her|their|the best|for|more|much) )advise(?=[.,!?]|$| (?:about|on|from|to|for|was|is)\b)/g,
    category: "correctness",
    title: "Advise vs. advice",
    message: 'The noun is "advice."',
    explanation: '"Advise" is the verb: "I advise you to wait." You give someone advice.',
    replacements: () => ["advice"],
  },
  {
    id: "PLEASE_ADVICE",
    pattern: /(?<=\b(?:[Pp]lease|to|can you|could you|will|would|I) )advice(?= (?:me|us|him|her|them|you)\b)/g,
    category: "correctness",
    title: "Advise vs. advice",
    message: 'The verb is "advise."',
    explanation: '"Advice" is the noun: you give someone advice, or you advise them.',
    replacements: () => ["advise"],
  },
  {
    id: "GO_TO_HOME",
    pattern: /(?<=\b(?:go|goes|going|went|come|came|coming|get|got|return|returned) )to home(?=[.,!?](?:\s|$)|$| (?:now|early|late|after|before|because|and|by|at)\b)/g,
    category: "correctness",
    title: "Extra word",
    message: '"Home" takes no "to" after a verb of movement.',
    explanation: '"I am going home," but "I am going to school."',
    replacements: () => ["home"],
  },
  {
    id: "LISTEN_MUSIC",
    pattern: /\b[Ll]isten(?:s|ed|ing)?(?= (?:music|the radio|this song|that song|podcasts|him|her|me|us|them)\b)/g,
    category: "correctness",
    title: "Missing preposition",
    message: 'You listen "to" something.',
    explanation: '"Listen" needs "to" before the thing you hear.',
    replacements: (match) => [`${match} to`],
  },
  {
    id: "ASKED_TO_ME",
    pattern: /(?<=\b(?:ask|asks|asked) )to (me|him|her|us|them)(?= (?:a|an|the|some|if|whether|why|where|how)\b)/g,
    category: "correctness",
    title: "Extra word",
    message: 'You ask someone, without "to."',
    explanation: '"He asked me a question," but "he said it to me."',
    replacements: (_match, [who]) => [who],
  },
  {
    id: "WAITING_YOU",
    pattern: /(?<=\bwait(?:ing|ed)? )(you|him|her|them|me|us)(?=(?:[.!?](?:\s|$)|$| (?:at|here|there|outside|since|in the|to)\b))/g,
    category: "correctness",
    title: "Missing preposition",
    message: 'You wait "for" someone.',
    explanation: '"Wait" needs "for" before the person or thing.',
    replacements: (who) => [`for ${who}`],
  },
  {
    id: "CAN_I_TO",
    pattern: new RegExp(String.raw`(?<=${START}(?:Can|Could|May|Should|Must|Will) (?:I|you|he|she|we|they) )to ([a-z]+)\b`, "g"),
    category: "correctness",
    title: "Extra word",
    message: 'A verb after "can" or "should" takes no "to."',
    explanation: '"Can I go?" and "I want to go" are right; "can I to go" mixes them.',
    replacements: (_match, [verb]) => [verb],
  },
  {
    id: "THANKS_FOR_HELP_ME",
    pattern: new RegExp(String.raw`(?<=\b(?:[Tt]hanks|[Tt]hank you)(?: (?:so|very) much| a lot)? for )(${alternatives(GERUND)})(?= (?:me|us|him|her|them)\b)`, "g"),
    category: "correctness",
    title: "Verb form",
    message: 'Use the "-ing" form after "for."',
    explanation: 'A verb after a preposition takes "-ing": "thank you for helping me."',
    replacements: one(GERUND),
  },
  {
    id: "BEFORE_TO_LEAVE",
    pattern: new RegExp(String.raw`\b([Bb]efore|[Aa]fter|[Ww]ithout|[Ii]nstead of) to (${alternatives(GERUND)})\b(?! (?:and|or) )`, "g"),
    category: "correctness",
    title: "Verb form",
    message: 'Use the "-ing" form after this word.',
    explanation: '"Before leaving, call me" or "before you leave, call me."',
    replacements: (_match, [word, verb]) => [`${word} ${GERUND[verb]}`],
  },
  {
    id: "THE_FRANCE",
    pattern: new RegExp(String.raw`(?<=\b(?:visit|visited|visiting|in|to|from|leave|left) )the (${COUNTRY})(?=[.,!?](?:\s|$)|$| (?:last|next|this|every|when|because|with|for) )`, "g"),
    category: "correctness",
    title: "Extra article",
    message: 'Most country names take no "the."',
    explanation: '"I visited France," but "the United States" and "the Netherlands."',
    replacements: (_match, [country]) => [country],
  },
  {
    id: "I_AM_STUDENT",
    pattern: new RegExp(String.raw`(?<=\b(?:I am|I'm|He is|he is|He's|She is|she is|She's) )(student|teacher|doctor|nurse|engineer|lawyer|waiter|waitress|driver)(?=[.!?](?:\s|$)|$| (?:at|in|from) (?:the|a|an|my|this|[A-Z]))`, "g"),
    category: "correctness",
    title: "Missing article",
    message: 'A job takes "a" or "an."',
    explanation: '"She is a teacher," but "they are teachers."',
    replacements: (match) => [`${/^[aeiou]/.test(match) ? "an" : "a"} ${match}`],
  },
  {
    id: "WHY_YOU_ARE",
    pattern: new RegExp(String.raw`(?<=${START})(Why|Where) (you|we|they|he|she|it) (are|is|was|were)(?=(?: [a-z]+){0,5}\?)`, "g"),
    category: "correctness",
    title: "Question word order",
    message: 'Put the verb before the subject in a question.',
    explanation: '"Why are you here?" is the question; "I know why you are here" is a statement.',
    replacements: (_match, [word, subject, verb]) => [`${word} ${verb} ${subject}`],
  },
  {
    id: "WHAT_YOU_WANT",
    pattern: new RegExp(String.raw`(?<=${START})What(?= (?:you|they|we) (?:want|need|think|mean|like|prefer)\?)`, "g"),
    category: "correctness",
    title: "Missing word",
    message: 'A question needs "do."',
    explanation: '"What do you want?" is the question; "I know what you want" is a statement.',
    replacements: () => ["What do"],
  },
  {
    id: "IS_DEPEND_ON",
    pattern: /\b(is|are) depend(?= (?:on|of)\b)/g,
    category: "correctness",
    title: "Verb form",
    message: '"Depend" is a verb and needs no "is."',
    explanation: '"It depends on you" or "it is dependent on you."',
    replacements: (_match, [verb]) => [verb === "is" ? "depends" : "depend"],
  },
  {
    // "I was tired, I went to bed early." Two short statements, each with its
    // own pronoun and verb, and nothing else separated by commas. Reporting
    // clauses ("..., he said") and asides ("..., I admit") are not splices.
    id: "PRONOUN_COMMA_SPLICE",
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They|It) ${STATEMENT_VERB} [^.!?,;:\n"“]{3,80}),(?= (?:I|he|she|we|they|it) (?:(?:also|then|just|never|always) )?${STATEMENT_VERB} [^.!?,;:\n]{2,80}\.(?:\s|$))`,
      "g",
    ),
    category: "correctness",
    title: "Comma splice",
    message: "Join these two sentences with a semicolon, or use a full stop.",
    explanation: "Each half is a complete sentence, and a comma alone cannot join them.",
    replacements: () => [";", ", and", ", so"],
    when: ({ goals }) => goals?.domain !== "casual" && goals?.formality !== "informal",
  },
];
