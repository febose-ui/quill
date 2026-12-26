import type { PatternRule } from './pattern-rule.js';

/**
 * Agreement, word-choice and verb-pattern mistakes that LanguageTool leaves
 * alone (tuning: evals/tuning/usage.ts). Each rule matches a closed list of
 * words in a position where the correct reading is not possible, and most only
 * look at the start of a sentence, where the subject is certain. The match is
 * the wrong word itself wherever that is enough to fix it.
 */
const START = String.raw`(?:^|[.!?]\s+|\n\s*)`;
const FAMILY =
  'mother|father|mum|mom|dad|brother|sister|son|daughter|wife|husband|uncle|aunt|cousin|grandmother|grandfather';
const PERSON = 'man|woman|person|boy|girl|student|teacher|doctor|driver|lady|guy';
const PEOPLE =
  'people|students|children|visitors|employees|customers|users|players|participants|tourists|workers|patients';
const TIME =
  '(?:last|yesterday|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|christmas|(?:19|20)\\d\\d)';

const SINGULAR: Record<string, string> = { are: 'is', were: 'was', have: 'has', do: 'does' };
const PLURAL: Record<string, string> = {
  is: 'are',
  was: 'were',
  has: 'have',
  lives: 'live',
  works: 'work',
  goes: 'go',
  likes: 'like',
  wants: 'want',
};
const PAST: Record<string, string> = {
  go: 'went',
  goes: 'went',
  see: 'saw',
  sees: 'saw',
  buy: 'bought',
  buys: 'bought',
  eat: 'ate',
  eats: 'ate',
  write: 'wrote',
  writes: 'wrote',
  meet: 'met',
  meets: 'met',
  take: 'took',
  takes: 'took',
  come: 'came',
  comes: 'came',
  visit: 'visited',
  visits: 'visited',
  travel: 'travelled',
  travels: 'travelled',
  forget: 'forgot',
  forgets: 'forgot',
  lose: 'lost',
  loses: 'lost',
};
const PARTICIPLE: Record<string, string> = {
  seen: 'saw',
  met: 'met',
  bought: 'bought',
  visited: 'visited',
  finished: 'finished',
  gone: 'went',
  eaten: 'ate',
  written: 'wrote',
  received: 'received',
  watched: 'watched',
  lost: 'lost',
  started: 'started',
  moved: 'moved',
};
const REPORTING =
  'said|added|replied|asked|recalled|explained|admitted|claimed|believed|insisted|noted|remarked|whispered|shouted|supposed|guessed|suggested|argued|promised|warned|reported|announced|agreed|confessed|answered|repeated|continued|remembered|realised|realized|noticed|decided|hoped|wondered|imagined|assumed|feared';
/** A finite verb of a plain statement; "have to say" and "was told" are asides. */
const STATEMENT_VERB = String.raw`(?!(?:${REPORTING})\b|(?:have|had|has) to\b|(?:was|were|am|is|are) (?:told|sure|afraid|sorry|certain|informed)\b)(?:am|is|are|was|were|has|have|had|could|could not|couldn't|did not|didn't|went|got|left|came|made|took|bought|saw|ran|ate|won|lost|sat|slept|spent|gave|found|met|[a-z]{3,}ed)`;
const SUBJECT: Record<string, string> = {
  me: 'I',
  him: 'he',
  her: 'she',
  us: 'we',
  them: 'they',
  you: 'you',
};

/** Verbs that often follow a preposition by mistake, with their -ing forms. */
const GERUND: Record<string, string> = {
  help: 'helping',
  send: 'sending',
  call: 'calling',
  invite: 'inviting',
  give: 'giving',
  tell: 'telling',
  come: 'coming',
  let: 'letting',
  teach: 'teaching',
  visit: 'visiting',
  join: 'joining',
  leave: 'leaving',
  go: 'going',
  start: 'starting',
  eat: 'eating',
  sleep: 'sleeping',
  buy: 'buying',
  sign: 'signing',
  be: 'being',
  do: 'doing',
  get: 'getting',
  make: 'making',
  take: 'taking',
  find: 'finding',
  see: 'seeing',
  pay: 'paying',
  move: 'moving',
  pass: 'passing',
  change: 'changing',
  wait: 'waiting',
  drive: 'driving',
  work: 'working',
  study: 'studying',
  finish: 'finishing',
  win: 'winning',
  travel: 'travelling',
  learn: 'learning',
  sell: 'selling',
  open: 'opening',
  lie: 'lying',
  say: 'saying',
  read: 'reading',
};
const COUNTRY =
  'France|Spain|Italy|Germany|Portugal|England|Brazil|China|India|Japan|Greece|Poland|Mexico|Canada|Ireland|Scotland|Africa|Europe|Asia';
const TIME_UNIT = 'minute|hour|day|week|month|year';

const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
/** "an" before a vowel sound: "an honest man", "an engineer", but "a university". */
const articleFor = (phrase: string) =>
  /^(?:[aeio]|u(?!ni|se|r)|honest|honou?r|hour|heir)/i.test(phrase) ? 'an' : 'a';
const one = (table: Record<string, string>) => (match: string) => [table[match.toLowerCase()]!];
const alternatives = (table: Record<string, string>) => Object.keys(table).join('|');

export const USAGE_RULES: PatternRule[] = [
  {
    id: 'ONE_OF_PLURAL_VERB',
    pattern: new RegExp(
      String.raw`(?<=${START}One of (?:my|his|her|our|their|your|the|these|those) (?:[a-z]+ )?[a-z]+s )(?:are|were|have)\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: 'The subject is "one," so the verb is singular.',
    explanation: 'In "one of my friends," the verb agrees with "one," not with "friends."',
    replacements: one(SINGULAR),
  },
  {
    id: 'EVERYONE_PLURAL_VERB',
    // "Everyone have a seat" is a command, so "have" needs a following phrase
    // that a command would not use.
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Everyone|Everybody|Someone|Somebody|Nobody|No one) )(?:are(?! (?:you|we|they)\b)|have(?= (?:to|been|already|got|a different|different|their own|the right)\b))\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: 'This pronoun takes a singular verb.',
    explanation:
      '"Everyone," "somebody" and "nobody" refer to people one at a time, so the verb is singular.',
    replacements: one(SINGULAR),
  },
  {
    id: 'NEWS_PLURAL_VERB',
    pattern: new RegExp(String.raw`(?<=${START}The news )(?:are|were|have)\b`, 'g'),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: '"News" is singular in English.',
    explanation: 'Although it ends in "s," "news" takes a singular verb: "the news is good."',
    replacements: one(SINGULAR),
  },
  {
    id: 'FAMILY_PAIR_SINGULAR_VERB',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:My|His|Her|Our|Their|Your) (?:${FAMILY}) and (?:my |his |her |our |their |your )?(?:${FAMILY}) )(?:${alternatives(PLURAL)})\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: 'Two people take a plural verb.',
    explanation: 'A subject joined by "and" is plural: "my brother and sister live here."',
    replacements: one(PLURAL),
  },
  {
    id: 'PAST_TIME_PRESENT_VERB',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Yesterday|Last (?:night|week|weekend|month|year|summer|winter)),? (?:I|he|she|we|they) )(?:${alternatives(PAST)})\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb tense',
    message: 'Use the past tense for a finished time.',
    explanation:
      'Phrases such as "yesterday" and "last year" name a finished time, so the verb is in the past.',
    replacements: one(PAST),
  },
  {
    id: 'WHEN_PAST_IS_VING',
    pattern: new RegExp(
      String.raw`(?<=${START}When (?:I|we|he|she|they) (?:arrived|came in|came back|got home|got there|walked in|called),? (?:he|she|it|they) )(?:is|are)(?= [a-z]+ing\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb tense',
    message: 'Match the past tense of the first clause.',
    explanation: 'Something already in progress at a past moment takes the past continuous.',
    replacements: (match) => [match === 'is' ? 'was' : 'were'],
  },
  {
    id: 'IS_VING_SINCE',
    pattern: new RegExp(
      String.raw`(?<=\b(?:he|she|it|we|they) )(?:is|are)(?= (?:working|living|studying|waiting|teaching|learning|playing|raining)(?: [a-z]+){0,3} since ${TIME}\b)`,
      'gi',
    ),
    category: 'correctness',
    title: 'Verb tense',
    message: 'Use the present perfect with "since."',
    explanation:
      'An action that began in the past and continues now takes "has been" or "have been."',
    replacements: (match) => [match.toLowerCase() === 'is' ? 'has been' : 'have been'],
  },
  {
    id: 'YOUR_ARTICLE',
    pattern: /\byour(?= (?:the|an?) (?!cappella)[a-z]{3,})/gi,
    category: 'correctness',
    title: "Your vs. you're",
    message: 'Use "you\'re" (you are) here.',
    explanation: '"Your" shows possession and cannot come before "a," "an" or "the."',
    replacements: (match) => [match[0] === 'Y' ? "You're" : "you're"],
  },
  {
    id: 'WHOSE_COMING',
    pattern: new RegExp(
      String.raw`(?<=${START})Whose(?= (?:coming|going) (?:to|with|tonight|tomorrow|home|over)\b[^.!?\n]*\?)`,
      'g',
    ),
    category: 'correctness',
    title: "Whose vs. who's",
    message: 'Use "who\'s" (who is) here.',
    explanation: '"Whose" asks who owns something; "who\'s" is short for "who is."',
    replacements: () => ["Who's"],
  },
  {
    id: 'PERSON_WHICH',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:The|A) (?:${PERSON}) )which(?= (?:is|was|has|had|lives|works|called|helped|came|said|told|wants)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Who vs. which',
    message: 'Use "who" for people.',
    explanation: '"Which" refers to things; people take "who" or "that."',
    replacements: () => ['who', 'that'],
  },
  {
    id: 'AMOUNT_OF_PEOPLE',
    pattern: new RegExp(
      String.raw`\bamounts?(?= of (?:${PEOPLE})\b(?! (?:skills?|power|management)\b))`,
      'gi',
    ),
    category: 'correctness',
    title: 'Amount vs. number',
    message: 'Use "number" for people you can count.',
    explanation:
      '"Amount" goes with things measured as a mass; "number" goes with things you can count.',
    replacements: (match) => {
      const word = /s$/i.test(match) ? 'numbers' : 'number';
      return [match[0] === 'A' ? cap(word) : word];
    },
  },
  {
    id: 'UNCOUNTABLE_ADVICES',
    pattern: /\b(many|some|several|these|good) (advices|homeworks|furnitures)\b/gi,
    category: 'correctness',
    title: 'Uncountable noun',
    message: 'This noun has no plural in English.',
    explanation:
      'Words such as "advice," "homework" and "furniture" stay singular: "some advice," "a lot of homework."',
    replacements: (_match, [quantity, noun]) => {
      const singular: Record<string, string> = { many: 'a lot of', several: 'some', these: 'this' };
      const word = singular[quantity.toLowerCase()] ?? quantity.toLowerCase();
      return [`${/^[A-Z]/.test(quantity) ? cap(word) : word} ${noun.slice(0, -1)}`];
    },
  },
  {
    id: 'MADE_ME_TO',
    pattern:
      /\b((?:makes?|made) (?:me|him|us|them)) to (?=(?:cry|laugh|smile|feel|think|wait|believe|understand|realise|realize)\b)/gi,
    category: 'correctness',
    title: 'Verb pattern',
    message: 'Drop "to" after "make" and a person.',
    explanation: '"Make someone do something" takes the plain verb: "she made me laugh."',
    replacements: (_match, [start]) => [`${start} `],
  },
  {
    id: 'SUGGEST_ME_TO',
    pattern:
      /\b(suggest(?:s|ed)?) (me|him|her|us|them|you) to (?=(?:go|come|leave|stay|try|read|take|see|visit|use|buy|apply|study|talk|speak|wait|change|start|stop|do|get|look|make|eat|drink|walk|drive|work|meet|call|tell|say|wear|clean|help|play|learn|write|send|bring|pay|join|sit|stand|sleep|rest|finish|open|close)\b)/gi,
    category: 'correctness',
    title: 'Verb pattern',
    message: '"Suggest" is followed by "that" and a subject.',
    explanation: 'English says "she suggested that I go," not "she suggested me to go."',
    replacements: (_match, [verb, person]) => [`${verb} that ${SUBJECT[person.toLowerCase()]} `],
  },
  {
    id: 'EXPLAIN_ME',
    pattern: /(?<=\bexplain(?:ed|s)? )(?:me|us)(?= (?:this|the|how|why|what)\b)/gi,
    category: 'correctness',
    title: 'Verb pattern',
    message: 'Add "to" before the person after "explain."',
    explanation: 'You explain something to someone: "can you explain this to me?"',
    replacements: (match) => [`to ${match}`],
  },
  {
    id: 'TOLD_THAT',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They) )told(?= that (?:I|he|she|we|they|it) (?:was|were|is|are|had|has|have|would|will|could)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Say vs. tell',
    message: 'Use "said" when you do not name the listener.',
    explanation: '"Tell" needs a listener ("he told me that…"); "say" does not ("he said that…").',
    replacements: () => ['said'],
  },
  {
    id: 'ARRIVED_TO_PLACE',
    pattern:
      /(?<=\barriv(?:e|es|ed|ing) )to(?= (?:the|my|our|his|her|their) (?:airport|station|hotel|school|office|hospital|restaurant|university|meeting)\b)/gi,
    category: 'correctness',
    title: 'Preposition',
    message: 'Use "at" with "arrive" and a place.',
    explanation: 'You arrive at a building or an event, and in a city or country.',
    replacements: () => ['at'],
  },
  {
    id: 'GOOD_IN_SKILL',
    pattern:
      /(?<=\b(?:I am|I'm|(?:he|she) is|(?:he|she)'s|(?:we|they|you) are|(?:I|he|she) was) (?:very |really |so |not )?(?:good|bad) )in(?= (?:maths?|mathematics|arithmetic|science|history|physics|chemistry|biology|geography|English|French|Spanish|German|Portuguese|computing|programming|spelling|reading|writing|chess|sports|football|tennis|singing|dancing|drawing|swimming|cooking)\b)/gi,
    category: 'correctness',
    title: 'Preposition',
    message: 'Use "at" with a skill.',
    explanation: 'You are good or bad "at" an activity.',
    replacements: () => ['at'],
  },
  {
    id: 'PLAY_GOOD',
    pattern:
      /(?<=\b(?:plays?|played|speaks?|spoke) (?:football|tennis|chess|basketball|guitar|piano|English|French|Spanish|Portuguese|German) (?:very |really |so )?)good(?=[.,!?;])/gi,
    category: 'correctness',
    title: 'Adjective vs. adverb',
    message: 'Use the adverb "well" to describe how someone does something.',
    explanation: '"Good" describes a thing or person; "well" describes an action.',
    replacements: () => ['well'],
  },
  {
    id: 'ME_AND_HIM_SUBJECT',
    pattern: new RegExp(
      String.raw`(?<=${START})Me and (him|her|them|my [a-z]+)(?= (?:went|go|are|were|have|had|like|want|play|played|saw|got|live|work)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Pronoun case',
    message: 'Use "I," and put the other person first.',
    explanation: 'The subject of a verb takes "I," "he," "she" and "they."',
    replacements: (_match, [other]) => [`${cap(SUBJECT[other] ?? other)} and I`],
  },
  {
    id: 'PERFECT_FINISHED_TIME',
    pattern: new RegExp(
      String.raw`(?<=\b(?:I|he|she|we|they) )(?:have|has) (${alternatives(PARTICIPLE)})(?= (?:(?!since|over|in|until|by|for|from|of|during|than|the)[a-z]+ ){1,4}(?:yesterday(?!'s)|last (?:night|week|month|year))\b)`,
      'gi',
    ),
    category: 'correctness',
    title: 'Verb tense',
    message: 'Use the simple past with a finished time.',
    explanation:
      'The present perfect cannot go with "yesterday" or "last year": "I saw her yesterday."',
    replacements: (_match, [participle]) => [PARTICIPLE[participle.toLowerCase()]!],
  },
  {
    id: 'IS_VING_YESTERDAY',
    pattern:
      /(?<=\b(?:I|he|she|it|we|they) )(?:am|is|are)(?= [a-z]+ing (?:[a-z]+ ){0,3}yesterday(?!'s)\b)/gi,
    category: 'correctness',
    title: 'Verb tense',
    message: 'Use the past tense with "yesterday."',
    explanation: '"Yesterday" is a finished time, so the verb is in the past.',
    replacements: (match) => [match.toLowerCase() === 'are' ? 'were' : 'was'],
  },
  {
    id: 'AGE_WITH_HAVE',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She) )(have|has) (1\d|[2-9]\d) years(?=\.| and\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Age',
    message: 'Use "be" for age.',
    explanation: 'English says "I am 25 years old," not "I have 25 years."',
    replacements: (_match, [verb, age]) => [`${verb === 'have' ? 'am' : 'is'} ${age} years old`],
  },
  {
    id: 'DO_A_DECISION',
    pattern:
      /\b(do|does|did|doing|done)(?= (?:a|an) (?:big |small |final |difficult |quick |special )?(?:decision|effort|mistake|suggestion|complaint|phone call)\b)/gi,
    category: 'correctness',
    title: 'Do vs. make',
    message: 'Use "make" with this noun.',
    explanation: 'You make a decision, an effort, a mistake, a suggestion or a phone call.',
    replacements: (match) => {
      const verb = { do: 'make', does: 'makes', did: 'made', doing: 'making', done: 'made' }[
        match.toLowerCase()
      ]!;
      return [/^[A-Z]/.test(match) ? cap(verb) : verb];
    },
  },
  {
    id: 'MAKE_HOMEWORK',
    // "It made my homework easier" is fine, so the phrase has to end there.
    pattern:
      /\b(makes?|made|making)(?= (?:my|your|his|her|our|their) homework(?:[.,!?;]| (?:yesterday|every|last night|before|after|on)\b))/g,
    category: 'correctness',
    title: 'Do vs. make',
    message: 'Use "do" with "homework."',
    explanation: 'You do homework; you do not "make" it.',
    replacements: (match) => [{ make: 'do', makes: 'does', made: 'did', making: 'doing' }[match]!],
  },
  {
    id: 'PASS_A_GOOD_TIME',
    pattern:
      /\bpass(ed)?(?= an? (?:very |really )?(?:good|great|nice|wonderful|amazing) time\b(?! trial))/g,
    category: 'correctness',
    title: 'Have vs. pass',
    message: 'You "have" a good time.',
    explanation: 'Time passes, but people have a good time: "we had a great time."',
    replacements: (_match, [past]) => [past ? 'had' : 'have'],
  },
  {
    id: 'HOW_IT_WORKS_QUESTION',
    pattern: new RegExp(
      String.raw`(?<=${START})How (it|this|that|he|she) (work|look|feel|sound|happen|start|end|know)s\?`,
      'g',
    ),
    category: 'correctness',
    title: 'Question form',
    message: 'A question needs "does."',
    explanation: '"How it works" is a title; the question is "How does it work?"',
    replacements: (_match, [subject, verb]) => [`How does ${subject} ${verb}?`],
  },
  {
    id: 'WHAT_MEANS',
    pattern: new RegExp(
      String.raw`(?<=${START})What means (it|(?:this|that|the)(?: [a-z]+)?)\?`,
      'g',
    ),
    category: 'correctness',
    title: 'Question form',
    message: 'Ask "What does … mean?"',
    explanation: 'A question about an object needs "does," and "mean" goes at the end.',
    replacements: (_match, [subject]) => [`What does ${subject} mean?`],
  },
  {
    id: 'POLICE_PEOPLE_SINGULAR_VERB',
    pattern: new RegExp(String.raw`(?<=${START}(?:The police|People) )(?:is|was|has)\b`, 'g'),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: 'This noun takes a plural verb.',
    explanation: '"Police" and "people" are plural in English: "the police are here."',
    replacements: one(PLURAL),
  },
  {
    id: 'LONG_HAIRS',
    pattern:
      /(?<=\b(?:I have|he has|she has|I had|he had|she had) (?:very |really )?(?:long|short|dark|fair|blonde?|brown|black|red|curly|straight) )hairs(?=[.,!?;]| and\b)/gi,
    category: 'correctness',
    title: 'Uncountable noun',
    message: 'Use "hair" for all the hair on a head.',
    explanation: '"Hairs" means single strands; a person has long hair.',
    replacements: () => ['hair'],
  },
  {
    id: 'BORROW_ME',
    pattern: /\bborrow(?= (?:me|us) (?:an?|the|your|some|that|this)\b)/g,
    category: 'correctness',
    title: 'Borrow vs. lend',
    message: 'Use "lend" when someone gives you something for a while.',
    explanation: 'You borrow from someone; they lend to you.',
    replacements: () => ['lend'],
  },
  {
    id: 'ASKED_WHERE_WAS',
    pattern:
      /(?<=\b(?:asked|told) (?:me|him|her|us|them) where )(was|were|is|are) ((?:the|my|your|his|her|our|their) [a-z]+)(?=[.,])/g,
    category: 'correctness',
    title: 'Indirect question',
    message: 'Put the subject before the verb in an indirect question.',
    explanation: 'Direct: "Where is the station?" Indirect: "He asked me where the station was."',
    replacements: (_match, [verb, subject]) => [`${subject} ${verb}`],
  },
  {
    // The whole sentence is a question word, an auxiliary, a pronoun and the rest.
    id: 'QUESTION_FULL_STOP',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Where|When|Why|How|What|Who) (?:are|is|was|were|do|does|did|can|could|will|would|should|have|has) (?:you|he|she|we|they|I|it) [^.!?,;:\n"“”]{2,70})\.(?=\s|$)`,
      'g',
    ),
    category: 'correctness',
    title: 'Question mark',
    message: 'End a question with a question mark.',
    explanation: 'The verb comes before the subject here, so this is a direct question.',
    replacements: () => ['?'],
  },
  {
    id: 'DISCUSS_ABOUT',
    pattern:
      /(?<=\bdiscuss(?:ed|es|ing)? )about (?=(?:the|this|these|those|it|my|our|their|his|her|your)\b)/g,
    category: 'correctness',
    title: 'Extra preposition',
    message: '"Discuss" does not need "about."',
    explanation: 'You discuss something, or you talk about it: "we discussed the plan."',
    replacements: () => [''],
  },
  {
    id: 'MARRIED_WITH',
    pattern:
      /(?<=\b(?:am|is|are|was|were|got|getting) married )with(?= (?:him|her|an? (?:doctor|teacher|nurse|lawyer|engineer|dentist|lecturer|musician|footballer|foreigner|man|woman|cousin))\b)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'Say "married to" a person.',
    explanation:
      '"Married to" names the husband or wife; "married with children" says what the family has.',
    replacements: () => ['to'],
  },
  {
    id: 'INTERESTED_ON',
    pattern:
      /(?<=\binterested )on(?= (?:music|sports?|art|history|science|politics|fashion|football|cooking|learning|working|studying|buying|joining|this|your)\b)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'Say "interested in."',
    explanation: '"Interested" is followed by "in."',
    replacements: () => ['in'],
  },
  {
    id: 'HAVE_YEARS_OLD',
    pattern: new RegExp(
      String.raw`(?<=\b(I|[Hh]e|[Ss]he|[Tt]hey|[Ww]e|(?:[Mm]y|[Hh]is|[Hh]er) (?:${FAMILY})) )(?:have|has)(?= \d{1,3} years old\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Age',
    message: 'Use "be" to give an age.',
    explanation: 'In English you are an age: "she is 20 years old."',
    replacements: (match, [subject]) => [match === 'has' ? 'is' : subject === 'I' ? 'am' : 'are'],
  },
  {
    id: 'THERE_IS_MANY',
    // "There is several shops", "There's five people waiting"; not "many a", not amounts of time or money.
    pattern: new RegExp(
      String.raw`(?<=${START})(?:There is|There was|There['’]s)(?= (?:many(?! a\b)|several|a few|(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|\d+) (?!(?:dollars|euros|pounds|cents|minutes|hours|seconds|days|weeks|months|years|miles|kilometres|kilograms)\b)(?:[a-z]+s|people|children|men|women)\b))`,
      'g',
    ),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: 'Use a plural verb before a plural noun.',
    explanation:
      'After "there," the verb agrees with the noun that follows: "there are many people."',
    replacements: (match) => [match === 'There was' ? 'There were' : 'There are'],
  },
  {
    id: 'ONE_OF_SINGULAR_NOUN',
    pattern: new RegExp(
      String.raw`(?<=\b[Oo]ne of (?:my|his|her|our|their|your) (?:best |old |closest )?)(?:friend|colleague|classmate|neighbour|neighbor|teacher|student|brother|sister|cousin|uncle|aunt)(?= (?:is|was|has|had|lives|works|told|said|came|went)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Plural noun',
    message: '"One of" needs a plural noun.',
    explanation:
      'The phrase picks one out of a group, so the group is plural: "one of my friends."',
    replacements: (match) => [`${match}s`],
  },
  {
    id: 'ARRIVED_TO',
    pattern:
      /(?<=\barriv(?:ed|es|ing) )to(?= ((?:the|my|our|his|her|their) (?:airport|station|hotel|office|school|hospital|party|meeting|beach|house)|(?:London|Paris|Lisbon|Porto|Madrid|Barcelona|Rome|Berlin|New York|England|Portugal|Spain|France|Italy|Germany))\b(?!['’]))/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'Use "at" or "in" after "arrive."',
    explanation: 'You arrive at a building or an event, and in a town or a country.',
    replacements: (_match, [place]) => [/^[A-Z]/.test(place) ? 'in' : 'at'],
  },
  {
    id: 'ALTHOUGH_BUT',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Although|Even though) [^.!?,;:\n]{3,80}, )but (?=(?:I|he|she|we|they|it|you|the)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Extra conjunction',
    message: 'Leave out "but" after "although."',
    explanation: '"Although" already joins the two parts of the sentence.',
    replacements: () => [''],
  },
  {
    id: 'WHEN_WILL',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:When|As soon as|After|Before) (?:I|you|we|they) )will (?=(?:arrive|finish|get|come|go|see|leave|return|have|know|graduate|start|reach|grow)\b[^.!?,;:\n]{0,60}, (?:I|you|we|they|he|she|it)(?:['’]ll| will)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Tense',
    message: 'Use the present tense after "when" for the future.',
    explanation: 'Only the main part of the sentence takes "will": "When I arrive, I will call."',
    replacements: () => [''],
  },
  {
    id: 'HISSELF',
    pattern: /\b(?:hisself|theirselves|theirself)\b/gi,
    category: 'correctness',
    title: 'Reflexive pronoun',
    message: 'This is not the standard form.',
    explanation: 'The standard forms are "himself" and "themselves."',
    replacements: (match) => {
      const word = match.toLowerCase() === 'hisself' ? 'himself' : 'themselves';
      return [/^[A-Z]/.test(match) ? cap(word) : word];
    },
  },
  {
    id: 'LETS_GO',
    pattern: new RegExp(
      String.raw`(?<=${START})Lets(?= (?:go|see|start|try|meet|talk|get|take|do|eat|play|begin|move|keep|look|make|not)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing apostrophe',
    message: 'Write "Let\'s" for "let us."',
    explanation: '"Lets" means "allows"; a suggestion starts with "Let\'s."',
    replacements: () => ["Let's"],
  },
  {
    id: 'YOUR_RIGHT_ABOUT',
    pattern: /\b([Yy])our(?= (?:right|wrong|mistaken) about\b)/g,
    category: 'correctness',
    title: "Your vs. you're",
    message: 'Write "you\'re" for "you are."',
    explanation: '"Your" shows possession; "you\'re" is short for "you are."',
    replacements: (_match, [y]) => [`${y}ou're`],
  },
  {
    // Singular verbs only; the pronoun rule above handles "me and my sister went."
    id: 'ME_AND_MY_GOES',
    pattern: new RegExp(
      String.raw`(?<=${START})Me and my ([a-z]+) (${alternatives(PLURAL)})\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Subject pronoun',
    message: 'Use "I" for the subject, and a plural verb for two people.',
    explanation:
      'Two people are the subject, and "me" is for the object: "My friend and I go to school."',
    replacements: (_match, [who, verb]) => [`My ${who} and I ${PLURAL[verb]}`],
  },
  {
    id: 'WE_ARE_FIVE',
    pattern: new RegExp(
      String.raw`(?<=${START})We are (two|three|four|five|six|seven|eight|nine|ten)(?= in (?:my|our|the) (?:family|house|class|team|group|flat|room)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Counting people',
    message: 'Use "there are ... of us" to say how many people there are.',
    explanation: 'English says "there are five of us in my family," not "we are five."',
    replacements: (_match, [count]) => [`There are ${count} of us`],
  },
  {
    // "I asked who was I to judge" is an idiom, so "who" is left out.
    id: 'ASKED_WHERE_ARE_YOU',
    pattern:
      /(?<=\b(?:asked|wondered)(?: (?:me|you|him|her|us|them))? (?:where|why|when|how) )(am|is|are|was|were) (I|you|he|she|we|they)\b(?=[^.!?,;:\n"“”]{0,60}\.(?:\s|$))/g,
    category: 'correctness',
    title: 'Reported question',
    message: 'Put the subject before the verb in a reported question.',
    explanation:
      'A question inside a statement keeps the normal word order: "she asked where you were."',
    replacements: (_match, [verb, subject]) => [`${subject} ${verb}`],
  },
  {
    id: 'MISSPELT_QUIZZES_PUBLICLY',
    pattern: /\b(?:quizes|publically)\b/gi,
    category: 'correctness',
    title: 'Spelling',
    message: 'This word is misspelled.',
    explanation: 'The standard spellings are "quizzes" and "publicly."',
    replacements: (match) => {
      const word = match.toLowerCase() === 'quizes' ? 'quizzes' : 'publicly';
      return [/^[A-Z]/.test(match) ? cap(word) : word];
    },
  },
  {
    id: 'FASTLY',
    pattern: /\bfastly\b/g,
    category: 'correctness',
    title: 'Word form',
    message: 'The adverb of "fast" is also "fast."',
    explanation: '"Fast" does not take "-ly": "he drives fast."',
    replacements: () => ['fast'],
  },
  {
    id: 'YEARS_OLD_CHILD',
    pattern:
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3}) years old(?= (?:child|kid|boy|girl|man|woman|son|daughter|brother|sister|student|dog|cat|car|house|building)\b)/gi,
    category: 'correctness',
    title: 'Compound adjective',
    message: 'Before a noun, write the age with hyphens and without the "s."',
    explanation: '"She is five years old," but "a five-year-old child."',
    replacements: (_match, [age]) => [`${age}-year-old`],
  },
  {
    id: 'MINUTES_WALK',
    pattern: new RegExp(
      String.raw`(?<=\b(?:a|the|this|that|my|our) )(one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|\d{1,3}) (${TIME_UNIT})s(?= (?:walk|drive|flight|ride|break|delay|wait|trip|journey|meeting|course|contract)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Compound adjective',
    message: 'Before a noun, write the length with a hyphen and without the "s."',
    explanation: '"It takes ten minutes," but "a ten-minute walk."',
    replacements: (_match, [count, unit]) => [`${count}-${unit}`],
  },
  {
    id: 'AFRAID_FROM',
    pattern:
      /(?<=\b(?:afraid|scared|frightened) )from(?= (?:the|a|an|my|your|his|her|our|their|me|you|him|us|them|dogs|spiders|heights|flying|losing|being|making)\b)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'People are afraid "of" something.',
    explanation: '"Afraid," "scared" and "frightened" take "of."',
    replacements: () => ['of'],
  },
  {
    id: 'ITS_RAINING',
    pattern: new RegExp(
      String.raw`(?<=${START})Its(?= (?:raining|snowing|freezing|pouring|windy|sunny|cloudy)(?:[.,!?]| (?:again|outside|today|now|and|so|in|here)\b))`,
      'g',
    ),
    category: 'correctness',
    title: "Its vs. it's",
    message: 'Use "it\'s" (it is) here.',
    explanation: '"Its" shows possession, as in "the dog wagged its tail."',
    replacements: () => ["It's"],
  },
  {
    id: 'WENT_THEIR',
    pattern:
      /(?<=\b(?:go|goes|going|went|been|live|lived|lives|stay|stayed|get|got|getting|on the way) )their(?=[.!?](?:\s|$)| (?:yesterday|today|tomorrow|tonight|last|next|every|again|together|by|for|on|since)\b)/g,
    category: 'correctness',
    title: 'Their vs. there',
    message: 'Use "there" for a place.',
    explanation: '"Their" shows possession and needs a noun after it.',
    replacements: () => ['there'],
  },
  {
    id: 'YOUR_WELCOME',
    pattern: new RegExp(String.raw`(?<=${START})Your(?= welcome(?:[.!,]|$))`, 'g'),
    category: 'correctness',
    title: "Your vs. you're",
    message: 'Use "you\'re" (you are) here.',
    explanation: 'The reply to thanks is "you are welcome."',
    replacements: () => ["You're"],
  },
  {
    id: 'PAST_THE_EXAM',
    pattern:
      /(?<=\b(?:I|he|she|we|they|you|He|She|We|They|You) )past(?= (?:the|my|his|her|our|their|all) (?:exams?|tests?|course|interview)\b)/g,
    category: 'correctness',
    title: 'Past vs. passed',
    message: 'The verb is "passed."',
    explanation: '"Past" is a time or a direction: "the past," "walk past the shop."',
    replacements: () => ['passed'],
  },
  {
    id: 'HELLO_HOW_ARE_YOU',
    pattern: new RegExp(
      String.raw`(?<=${START})(?:Hello|Hi|Hey|Good morning|Good afternoon|Good evening)(?= how are (?:you|things)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing comma',
    message: 'Put a comma after the greeting.',
    explanation: 'A greeting is set off from the question that follows it.',
    replacements: (match) => [`${match},`],
  },
  {
    id: 'THESE_BOOK_IS',
    pattern: new RegExp(
      String.raw`(?<=${START})(These|Those)(?= (?:book|car|house|idea|word|picture|phone|problem|question|table|room|computer|letter|story|song|movie|film|city|shop|person|child|man|woman) (?:is|was|has)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Singular and plural',
    message: 'Use "this" or "that" with one thing.',
    explanation: '"These" and "those" are for more than one.',
    replacements: (match) => [match === 'These' ? 'This' : 'That'],
  },
  {
    id: 'A_GOOD_ADVISE',
    pattern:
      /(?<=\b(?:a good|good|some|any|your|my|his|her|their|the best|for|more|much) )advise(?=[.,!?]|$| (?:about|on|from|to|for|was|is)\b)/g,
    category: 'correctness',
    title: 'Advise vs. advice',
    message: 'The noun is "advice."',
    explanation: '"Advise" is the verb: "I advise you to wait." You give someone advice.',
    replacements: () => ['advice'],
  },
  {
    id: 'PLEASE_ADVICE',
    pattern:
      /(?<=\b(?:[Pp]lease|to|can you|could you|will|would|I) )advice(?= (?:me|us|him|her|them|you)\b)/g,
    category: 'correctness',
    title: 'Advise vs. advice',
    message: 'The verb is "advise."',
    explanation: '"Advice" is the noun: you give someone advice, or you advise them.',
    replacements: () => ['advise'],
  },
  {
    id: 'GO_TO_HOME',
    pattern:
      /(?<=\b(?:go|goes|going|went|come|came|coming|get|got|return|returned) )to home(?=[.,!?](?:\s|$)|$| (?:now|early|late|after|before|because|and|by|at)\b)/g,
    category: 'correctness',
    title: 'Extra word',
    message: '"Home" takes no "to" after a verb of movement.',
    explanation: '"I am going home," but "I am going to school."',
    replacements: () => ['home'],
  },
  {
    id: 'LISTEN_MUSIC',
    pattern:
      /\b[Ll]isten(?:s|ed|ing)?(?= (?:music|the radio|this song|that song|podcasts|him|her|me|us|them)\b)/g,
    category: 'correctness',
    title: 'Missing preposition',
    message: 'You listen "to" something.',
    explanation: '"Listen" needs "to" before the thing you hear.',
    replacements: (match) => [`${match} to`],
  },
  {
    id: 'ASKED_TO_ME',
    pattern:
      /(?<=\b(?:ask|asks|asked) )to (me|him|her|us|them)(?= (?:a|an|the|some|if|whether|why|where|how)\b)/g,
    category: 'correctness',
    title: 'Extra word',
    message: 'You ask someone, without "to."',
    explanation: '"He asked me a question," but "he said it to me."',
    replacements: (_match, [who]) => [who],
  },
  {
    id: 'WAITING_YOU',
    pattern:
      /(?<=\bwait(?:ing|ed)? )(you|him|her|them|me|us)(?=(?:[.!?](?:\s|$)|$| (?:at|here|there|outside|since|in the|to)\b))/g,
    category: 'correctness',
    title: 'Missing preposition',
    message: 'You wait "for" someone.',
    explanation: '"Wait" needs "for" before the person or thing.',
    replacements: (who) => [`for ${who}`],
  },
  {
    id: 'CAN_I_TO',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Can|Could|May|Should|Must|Will) (?:I|you|he|she|we|they) )to (?!(?:some|a|an|any|the|this|that)\b)([a-z]+)\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Extra word',
    message: 'A verb after "can" or "should" takes no "to."',
    explanation: '"Can I go?" and "I want to go" are right; "can I to go" mixes them.',
    replacements: (_match, [verb]) => [verb],
  },
  {
    id: 'THANKS_FOR_HELP_ME',
    pattern: new RegExp(
      String.raw`(?<=\b(?:[Tt]hanks|[Tt]hank you)(?: (?:so|very) much| a lot)? for )(${alternatives(GERUND)})(?= (?:me|us|him|her|them)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb form',
    message: 'Use the "-ing" form after "for."',
    explanation: 'A verb after a preposition takes "-ing": "thank you for helping me."',
    replacements: one(GERUND),
  },
  {
    id: 'BEFORE_TO_LEAVE',
    pattern: new RegExp(
      String.raw`\b([Bb]efore|[Aa]fter|[Ww]ithout|[Ii]nstead of) to (${alternatives(GERUND)})\b(?! (?:and|or) )`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb form',
    message: 'Use the "-ing" form after this word.',
    explanation: '"Before leaving, call me" or "before you leave, call me."',
    replacements: (_match, [word, verb]) => [`${word} ${GERUND[verb]}`],
  },
  {
    id: 'THE_FRANCE',
    pattern: new RegExp(
      String.raw`(?<=\b(?:visit|visited|visiting|in|to|from|leave|left) )the (${COUNTRY})(?=[.,!?](?:\s|$)|$| (?:last|next|this|every|when|because|with|for) )`,
      'g',
    ),
    category: 'correctness',
    title: 'Extra article',
    message: 'Most country names take no "the."',
    explanation: '"I visited France," but "the United States" and "the Netherlands."',
    replacements: (_match, [country]) => [country],
  },
  {
    id: 'I_AM_STUDENT',
    pattern: new RegExp(
      String.raw`(?<=\b(?:I am|I'm|He is|he is|He's|She is|she is|She's) )(student|teacher|doctor|nurse|engineer|lawyer|waiter|waitress|driver)(?=[.!?](?:\s|$)|$| (?:at|in|from) (?:the|a|an|my|this|[A-Z]))`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing article',
    message: 'A job takes "a" or "an."',
    explanation: '"She is a teacher," but "they are teachers."',
    replacements: (match) => [`${/^[aeiou]/.test(match) ? 'an' : 'a'} ${match}`],
  },
  {
    id: 'PROFESSION_MISSING_ARTICLE',
    // "My father is engineer", "He wants to be a teacher", "She is very good student".
    // Needs the end of the clause after the noun, so "student body" and "student union" stay clean.
    pattern: new RegExp(
      String.raw`(?<=\b(?:is|am|are|was|were|be) )((?:(?:very|really|so|quite|good|great|excellent|hardworking|hard-working|kind|experienced|qualified|famous|successful|young|new|honest|clever|now|still) ){0,2})((?:engineer|teacher|doctor|nurse|lawyer|student|dentist|architect|pilot|chef|waiter|waitress|farmer|writer|actor|actress|artist|singer|driver|mechanic|electrician|plumber|firefighter|professor|scientist|programmer|developer|designer|manager|secretary|receptionist|librarian|pharmacist|accountant|soldier|banker|economist|journalist|photographer|musician|vet|policeman|officer))(?! of the year\b)(?=[.,!?;:](?:\s|$)|$| (?:at|in|from|for|of|to|with|who|whose|which|that|and|but|or|so|because|if|when|while|as|now|here|there)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing article',
    message: 'A job or role takes "a" or "an."',
    explanation: '"She is a teacher," but "they are teachers."',
    replacements: (match) => [`${articleFor(match)} ${match}`],
  },
  {
    id: 'PERSON_MISSING_ARTICLE',
    // "He is honest man", "She is very kind woman".
    pattern: new RegExp(
      String.raw`(?<=\b(?:is|am|are|was|were|be) )((?:(?:very|really|so|quite|truly|honest|good|kind|nice|clever|brave|funny|smart|young|old|tall|short|friendly|hardworking|polite|lucky|great) ){1,3})(man|woman|boy|girl|person)(?! of the year\b)(?=[.,!?;:](?:\s|$)|$| (?:at|in|from|for|of|to|with|who|whose|which|that|and|but|or|so|because|if|when|while|as|now|here|there)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing article',
    message: 'A person described this way takes "a" or "an."',
    explanation: '"He is an honest man," "She is a kind person."',
    replacements: (match) => [`${articleFor(match)} ${match}`],
  },
  {
    id: 'WHY_YOU_ARE',
    pattern: new RegExp(
      String.raw`(?<=${START})(Why|Where) (you|we|they|he|she|it) (are|is|was|were)(?=(?: [a-z]+){0,5}\?)`,
      'g',
    ),
    category: 'correctness',
    title: 'Question word order',
    message: 'Put the verb before the subject in a question.',
    explanation: '"Why are you here?" is the question; "I know why you are here" is a statement.',
    replacements: (_match, [word, subject, verb]) => [`${word} ${verb} ${subject}`],
  },
  {
    id: 'WHAT_YOU_WANT',
    pattern: new RegExp(
      String.raw`(?<=${START})What(?= (?:you|they|we) (?:want|need|think|mean|like|prefer)\?)`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing word',
    message: 'A question needs "do."',
    explanation: '"What do you want?" is the question; "I know what you want" is a statement.',
    replacements: () => ['What do'],
  },
  {
    id: 'IS_DEPEND_ON',
    pattern: /\b(is|are) depend(?= (?:on|of)\b)/g,
    category: 'correctness',
    title: 'Verb form',
    message: '"Depend" is a verb and needs no "is."',
    explanation: '"It depends on you" or "it is dependent on you."',
    replacements: (_match, [verb]) => [verb === 'is' ? 'depends' : 'depend'],
  },
  {
    id: 'IS_VING_SINCE_YEARS',
    pattern: new RegExp(
      String.raw`(?<=\b(?:I|he|she|it|we|they|He|She|It|We|They) )(?:am|is|are)(?= (?:working|living|studying|waiting|teaching|learning|playing|married)(?: [a-z]+){0,3} since (?:two|three|four|five|six|seven|eight|nine|ten|many|several|\d{1,3}) (?:${TIME_UNIT})s\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb tense',
    message: 'Use the present perfect for something that still continues.',
    explanation: '"I have been living here for two years" began in the past and continues now.',
    replacements: (match) => [match === 'is' ? 'has been' : 'have been'],
  },
  {
    id: 'SINCE_TWO_YEARS',
    pattern: new RegExp(
      String.raw`\bsince(?= (?:two|three|four|five|six|seven|eight|nine|ten|many|several|\d{1,3}) (?:${TIME_UNIT})s(?:[.,!?](?:\s|$)|$| (?:but|and|now|because|so)\b))`,
      'g',
    ),
    category: 'correctness',
    title: 'Since vs. for',
    message: 'Use "for" with a length of time.',
    explanation:
      '"Since" goes with a starting point ("since 2015"), "for" with a length ("for two years").',
    replacements: () => ['for'],
  },
  {
    id: 'FURNITURE_ARE',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:The|This|My|Your|His|Her|Our|Their) (?:furniture|information|advice|equipment|luggage|homework|knowledge|traffic|software) )(?:are|were|have)\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: 'This noun is singular in English.',
    explanation:
      'Words such as "furniture" and "information" have no plural and take a singular verb.',
    replacements: one(SINGULAR),
  },
  {
    id: 'HIM_AND_ME_SUBJECT',
    pattern: new RegExp(
      String.raw`(?<=${START})(Him|Her|Them) and (?:me|I)(?= (?:went|go|are|were|have|had|like|want|play|played|saw|got|live|work)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Pronoun case',
    message: 'Use subject pronouns here.',
    explanation: 'The subject of a verb takes "I," "he," "she" and "they."',
    replacements: (_match, [other]) => [`${cap(SUBJECT[other.toLowerCase()]!)} and I`],
  },
  {
    id: 'ME_AND_HIM_WAS',
    pattern: new RegExp(String.raw`(?<=${START})Me and (him|her|them|my [a-z]+) was\b`, 'g'),
    category: 'correctness',
    title: 'Subject pronoun',
    message: 'Use "I" for the subject, and a plural verb for two people.',
    explanation:
      'Two people are the subject, and "me" is for the object: "My friend and I were late."',
    replacements: (_match, [other]) => [`${cap(SUBJECT[other] ?? other)} and I were`],
  },
  {
    id: 'PEOPLES_THINKS',
    pattern: new RegExp(
      String.raw`\bpeoples (thinks|says|likes|wants|believes|goes|is|was|has|does)\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Singular and plural',
    message: '"People" is already plural.',
    explanation: '"People think" needs no "-s" on either word.',
    replacements: (_match, [verb]) => [
      `people ${PLURAL[verb] ?? (verb === 'does' ? 'do' : verb.slice(0, -1))}`,
    ],
  },
  {
    id: 'ITS_TOO_LATE',
    pattern: new RegExp(
      String.raw`(?:(?<=\b(?:that|because|but|think|thinks|know|if|and|so) )its|(?<=${START})Its)(?: (to)|(?= (?:too|very|so) ))(?=(?: (?:too|very|so))? (?:late|early|hot|cold|expensive|difficult|hard|easy|big|small|far|good|bad|important)(?:[.,!?](?:\s|$)|$| (?:for|to|that|now|here|outside|today|in|but)\b))`,
      'g',
    ),
    category: 'correctness',
    title: "Its vs. it's",
    message: 'Use "it\'s" (it is) here.',
    explanation: '"Its" shows possession, as in "the dog wagged its tail."',
    replacements: (match, [to]) => [`${match[0]}t's${to ? ' too' : ''}`],
  },
  {
    id: 'YOURE_EXAM',
    pattern: new RegExp(
      String.raw`\b([Yy])ou['’]re(?= (?:exams?|homework|phone|car|house|name|email|parents|brother|sister|computer|password|address|bag|keys)(?:[.,!?](?:\s|$)|$| (?:is|are|was|and|on|at|before|after)\b))`,
      'g',
    ),
    category: 'correctness',
    title: "Your vs. you're",
    message: 'Use "your" to show possession.',
    explanation: '"You\'re" means "you are."',
    replacements: (_match, [y]) => [`${y}our`],
  },
  {
    id: 'BECAUSE_IT_WERE',
    pattern: new RegExp(
      String.raw`(?<=\b(?:because|but) (?:it|he|she|the (?:shop|bus|train|car|weather|door|road|room|food|film|house|dog|cat|water|phone|teacher|boss)) )were(?= (?:very|too|so|late|full|closed|broken|tired|ill|sick|raining|cold|hot|expensive|not)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: 'One person or thing takes "was."',
    explanation: '"He was" and "they were" are the past forms of "to be."',
    replacements: () => ['was'],
  },
  {
    id: 'BORN_AT',
    pattern: /(?<=\bborn )at(?= (?:19|20)\d\d\b)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'Years take "in": "born in 1990."',
    replacements: () => ['in'],
  },
  {
    id: 'ON_THE_MORNING',
    pattern:
      /(?<=\b(?:meet|met|arrived?|leave|left|start|started|work|study|wake up|get up|woke up) )on(?= the (?:morning|afternoon|evening)(?:[.,!?]|$| and\b| but\b))/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'Parts of the day take "in": "in the morning."',
    replacements: () => ['in'],
  },
  {
    id: 'GOOD_ON_SKILL',
    pattern:
      /(?<=\b(?:good|bad|great|terrible) )on(?= (?:cooking|maths?|drawing|singing|dancing|sports?|football|languages|English|swimming|writing)\b)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'You are good "at" something.',
    replacements: () => ['at'],
  },
  {
    id: 'AGREE_TO_YOU',
    pattern: /(?<=\bagree )to(?= (?:me|him|her|us|them|you)(?:[.,!?]|$))/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'You agree "with" a person and "to" a plan.',
    replacements: () => ['with'],
  },
  {
    id: 'ANGRY_ON',
    pattern: /(?<=\b(?:angry|upset|annoyed) )on(?= (?:me|him|her|us|them|you)\b)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'You are angry "with" someone.',
    replacements: () => ['with'],
  },
  {
    id: 'CONSISTS_IN',
    pattern:
      /(?<=\bconsist(?:s|ed)? )in(?= (?:\d+|two|three|four|five|six|seven|eight|nine|ten|many|several)\b)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'Something consists "of" its parts.',
    replacements: () => ['of'],
  },
  {
    id: 'RESPONSIBLE_OF',
    pattern: /(?<=\bresponsible )of\b/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'You are responsible "for" something.',
    replacements: () => ['for'],
  },
  {
    id: 'INSIST_TO',
    pattern: new RegExp(
      String.raw`\b([Ii]nsist(?:s|ed)?|[Ss]ucceed(?:s|ed)?|(?<=\b(?:am|is|are|was|were) )thinking) to (${alternatives(GERUND)})\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb form',
    message: '"Insist on," "succeed in" and "think of" are followed by the "-ing" form.',
    replacements: (_match, [verb, next]) => [
      `${verb} ${/^i/i.test(verb) ? 'on' : /^s/i.test(verb) ? 'in' : 'of'} ${GERUND[next]}`,
    ],
  },
  {
    id: 'CAPABLE_TO',
    pattern: new RegExp(
      String.raw`(?<=\b(?:capable|incapable) )to (${alternatives(GERUND)})\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb form',
    message: '"Capable" takes "of" and the "-ing" form; "able" takes "to."',
    replacements: (_match, [verb]) => [`of ${GERUND[verb]}`],
  },
  {
    id: 'PREVENT_TO',
    pattern: new RegExp(
      String.raw`(?<=\b[Pp]revent(?:s|ed)? (?:me|him|her|us|them|you) )to (${alternatives(GERUND)})\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb form',
    message: 'You prevent someone "from doing" something.',
    replacements: (_match, [verb]) => [`from ${GERUND[verb]}`],
  },
  {
    id: 'APOLOGIZE_FOR_BE',
    pattern: new RegExp(
      String.raw`(?<=\b(?:apologi[sz]ed?|sorry|bored of|tired of|instead of|interested in|good at) (?:for )?)(be|do|get|make|take|find|see|pay|wait|go|eat|buy|learn|say|give|tell|come)(?= (?:late|rude|there|here|so)\b|[.!?](?:\s|$))`,
      'g',
    ),
    category: 'correctness',
    title: 'Verb form',
    message: 'A verb after a preposition takes the "-ing" form.',
    replacements: one(GERUND),
  },
  {
    id: 'ACCUSE_FOR',
    pattern: /(?<=\baccused? (?:me|him|her|us|them|you) )for(?= [a-z]+ing\b)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'You accuse someone "of" something.',
    replacements: () => ['of'],
  },
  {
    id: 'PREFER_THAN',
    pattern: /(?<=\bprefer(?:s|red)? [a-z]+ )than(?= [a-z]+(?:[.,!?]|$))/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'You prefer one thing "to" another.',
    replacements: () => ['to'],
  },
  {
    id: 'SIMILAR_THAN',
    pattern: /(?<=\bsimilar )than\b/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'Something is similar "to" something else.',
    replacements: () => ['to'],
  },
  {
    id: 'THE_BOTH',
    pattern: new RegExp(String.raw`(?<=${START})The both(?= [a-z]+s\b)`, 'g'),
    category: 'correctness',
    title: 'Extra word',
    message: '"Both" takes no "the" before it.',
    replacements: () => ['Both'],
  },
  {
    id: 'NO_ANY',
    pattern: /\bno any(?= [a-z])/g,
    category: 'correctness',
    title: 'Double negative',
    message: 'Use "no" or "not any," not the two together.',
    replacements: () => ['no'],
  },
  {
    id: 'AM_HERE_SINCE',
    pattern: new RegExp(
      String.raw`(?<=\b(?:I|he|she|we|they|He|She|We|They) )(am|is|are)(?= here since ${TIME}\b)`,
      'gi',
    ),
    category: 'correctness',
    title: 'Verb tense',
    message: 'Use the present perfect for something that began in the past and still continues.',
    replacements: (match) => [match === 'is' ? 'has been' : 'have been'],
  },
  {
    id: 'HOUSE_WHO',
    pattern:
      /(?<=\b[Tt]he (?:house|car|book|film|movie|phone|table|problem|idea|song|game) )who(?= (?:I|you|we|they|he|she|is|was|has)\b)/g,
    category: 'correctness',
    title: 'Relative pronoun',
    message: '"Who" is for people; things take "that" or "which."',
    replacements: () => ['that'],
  },
  {
    id: 'PEOPLE_WHICH',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:The|A|My|Some|Many) (?:people|man|men|woman|women|person|boys?|girls?|students?|teachers?|friends?) )which(?= (?:came|is|are|was|were|has|have|lives?|works?|called|wants?)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Relative pronoun',
    message: '"Which" is for things; people take "who."',
    replacements: () => ['who'],
  },
  {
    id: 'SO_GOOD_FILM',
    pattern:
      /(?<!\bnot )\bso (good|bad|nice|beautiful|big|long|difficult|interesting) (film|movie|book|day|idea|game|city|car|house|place|person|song|story)(?=[.!](?:\s|$)|$)/g,
    category: 'correctness',
    title: 'So vs. such',
    message: '"So" goes before an adjective alone, "such a" before an adjective and a noun.',
    replacements: (_match, [adjective, noun]) => [
      `such ${/^[aeiou]/.test(adjective) ? 'an' : 'a'} ${adjective} ${noun}`,
    ],
  },
  {
    id: 'SUCH_BEAUTIFUL',
    pattern:
      /(?<=\b(?:am|is|are|was|were) )such(?= (?:beautiful|good|nice|happy|tired|bad|big|small|smart|kind|funny)(?:[.!](?:\s|$)|$))/g,
    category: 'correctness',
    title: 'So vs. such',
    message: '"So" goes before an adjective alone, "such a" before an adjective and a noun.',
    replacements: () => ['so'],
  },
  {
    id: 'ENOUGH_OLD',
    pattern:
      /(?<=\b(?:am|is|are|was|were|not) )enough (old|big|good|tall|strong|rich|fast|smart|young|long|warm)(?=[.,!?](?:\s|$)|$| (?:to|for)\b)/g,
    category: 'correctness',
    title: 'Word order',
    message: '"Enough" comes after an adjective: "old enough."',
    replacements: (_match, [adjective]) => [`${adjective} enough`],
  },
  {
    id: 'I_VERY_LIKE',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|We|They|You) )very(?= (?:like|love|want|enjoy|hope|appreciate)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Word choice',
    message: '"Very" goes with adjectives; before a verb, use "really."',
    replacements: () => ['really'],
  },
  {
    id: 'LIKE_VERY_MUCH_X',
    pattern:
      /\b((?:like|love|enjoy)[sd]?) very much (?!indeed\b|too\b|now\b|today\b|also\b|still\b)([a-z]+)(?=[.!](?:\s|$)|$)/g,
    category: 'correctness',
    title: 'Word order',
    message: '"Very much" goes after the thing you like.',
    replacements: (_match, [verb, thing]) => [`${verb} ${thing} very much`],
  },
  {
    id: 'SPEAKS_WELL_ENGLISH',
    pattern:
      /\b(speaks?|spoke) well (English|French|Spanish|German|Italian|Portuguese|Chinese|Japanese)\b/g,
    category: 'correctness',
    title: 'Word order',
    message: '"Well" goes after the language.',
    replacements: (_match, [verb, language]) => [`${verb} ${language} well`],
  },
  {
    id: 'KNOW_WHERE_IS',
    pattern: new RegExp(
      String.raw`(?<=\b(?:[Dd]on't know|[Dd]oesn't know|[Dd]o you know|[Cc]an you tell me|[Cc]ould you tell me|wonder|asked me) )(?:(where|how old|what time) (is|are|was|were) ((?:my|his|her|its|the|your|their) [a-z]+|he|she|it|they|we)|(what) (is|was) ((?:my|his|her|its|your|their) name))(?=[.?!](?:\s|$))`,
      'g',
    ),
    category: 'correctness',
    title: 'Question word order',
    message:
      'A question inside another sentence keeps the normal word order: "do you know where it is?"',
    replacements: (_match, [word, verb, subject, what, be, name]) => [
      word ? `${word} ${subject} ${verb}` : `${what} ${name} ${be}`,
    ],
  },
  {
    id: 'GIVE_ME_ITS',
    pattern:
      /(?<=\b(?:[Gg]ive|gave|[Tt]ell|told|show|showed|send|sent) (?:me|him|her|us|them|you) )it['’]s(?= (?:address|name|price|number|size|colou?r|location)\b)/g,
    category: 'correctness',
    title: "Its vs. it's",
    message: '"It\'s" means "it is"; "its" shows possession.',
    replacements: () => ['its'],
  },
  {
    id: 'THERE_HOUSE',
    pattern: new RegExp(
      String.raw`(?<=${START})There(?= (?:house|car|dog|cat|children|parents|school|teacher|son|daughter) (?:is|are|was|were|has|have)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Their vs. there',
    message: '"Their" shows possession; "there" is a place.',
    replacements: () => ['Their'],
  },
  {
    id: 'WERE_ARE_YOU',
    pattern: new RegExp(
      String.raw`(?<=${START})Were(?= (?:are (?:you|we|they)|is (?:he|she|it|my|the))\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Were vs. where',
    message: '"Where" asks about a place; "were" is the past of "are."',
    replacements: () => ['Where'],
  },
  {
    id: 'I_NO_THE_ANSWER',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|We|They) )(?:no|now)(?= (?:the|that|him|her|them|how|what|why|where)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Know vs. no',
    message: '"Know" is the verb: "I know the answer."',
    replacements: () => ['know'],
  },
  {
    id: 'ME_TO',
    pattern: new RegExp(String.raw`(?<=${START})Me to(?=[.!](?:\s|$)|$)`, 'g'),
    category: 'correctness',
    title: 'To vs. too',
    message: '"Too" means "also."',
    replacements: () => ['Me too'],
  },
  {
    id: 'SHE_THROUGH',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:He|She|They|I|We) )through(?= (?:the|a|it|his|her|my|away)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Threw vs. through',
    message: '"Threw" is the past of "throw."',
    replacements: () => ['threw'],
  },
  {
    id: 'WHOSE_THERE',
    pattern: new RegExp(String.raw`(?<=${START})Whose(?= there\?)`, 'g'),
    category: 'correctness',
    title: "Whose vs. who's",
    message: '"Who\'s" means "who is."',
    replacements: () => ["Who's"],
  },
  {
    id: 'EXCEPTED_OFFER',
    pattern:
      /(?<=\b(?:I|he|she|we|they|He|She|We|They) )excepted(?= (?:the|his|her|their|my|an?|your) (?:offer|invitation|job|gift|apology|proposal)\b)/g,
    category: 'correctness',
    title: 'Accept vs. except',
    message: '"Accept" means to take what is offered; "except" means "not including."',
    replacements: () => ['accepted'],
  },
  {
    id: 'EVERYONE_ACCEPT',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Everyone|Everybody) )accept(?= (?:[A-Z][a-z]+|me|for)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Accept vs. except',
    message: '"Except" means "not including."',
    replacements: () => ['except'],
  },
  {
    id: 'BARE_IN_MIND',
    pattern: /\b([Bb])are(?= (?:it |that |this )?in mind\b)/g,
    category: 'correctness',
    title: 'Bare vs. bear',
    message: 'You "bear" something in mind; "bare" means uncovered.',
    replacements: (_match, [b]) => [`${b}ear`],
  },
  {
    id: 'SINGED_A_SONG',
    pattern: /\bsinged(?= (?:a|an|the|his|her|my|this|that|our)(?: [a-z]+)? songs?\b)/g,
    category: 'correctness',
    title: 'Irregular verb',
    message: 'The past of "sing" is "sang."',
    replacements: () => ['sang'],
  },
  {
    id: 'MY_FOOTS',
    pattern: /(?<=\b(?:[Mm]y|[Hh]is|[Hh]er|[Yy]our|two|both) )foots\b/g,
    category: 'correctness',
    title: 'Irregular plural',
    message: 'The plural of "foot" is "feet."',
    replacements: () => ['feet'],
  },
  {
    id: 'PAIR_OF_SCISSOR',
    pattern:
      /(?<=\bpairs? of )(scissor|trouser|jean|pyjama)(?=[.,!?](?:\s|$)|$| (?:and|on|in|is)\b)/g,
    category: 'correctness',
    title: 'Always plural',
    message: 'Things that come as a pair are plural: "scissors," "jeans."',
    replacements: (match) => [`${match}s`],
  },
  {
    id: 'LUGGAGES',
    pattern: /\b(?:(two|three|four|five|six|\d+) )?luggages\b/g,
    category: 'correctness',
    title: 'Uncountable noun',
    message: '"Luggage" has no plural; count "bags" or "pieces of luggage."',
    replacements: (_match, [count]) => [count ? `${count} pieces of luggage` : 'luggage'],
  },
  {
    id: 'THE_WHETHER',
    pattern: /(?<=\b[Tt]he )whether(?= (?:is|was|will|today|forecast|in|here|has|outside)\b)/g,
    category: 'correctness',
    title: 'Weather vs. whether',
    message: '"Weather" is sun and rain; "whether" means "if."',
    replacements: () => ['weather'],
  },
  {
    id: 'MOST_OF_PEOPLE',
    pattern: /\b(?:[Tt]he )?([Mm])ost of people\b(?!['’])/g,
    category: 'correctness',
    title: 'Extra word',
    message: 'Say "most people," or "most of the people" for a particular group.',
    replacements: (match) => [/^[TM]/.test(match) ? 'Most people' : 'most people'],
  },
  {
    id: 'HE_PAST_THE_BALL',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They|You) )past(?= (?:the|a|his|her|my|their|our|me|him|them|it|us)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Past vs. passed',
    message: 'The verb is "passed."',
    replacements: () => ['passed'],
  },
  {
    id: 'ON_ACCIDENT',
    pattern: /(?<=\b(?:it|that|this|them|him|her|me|happened) )on accident(?=[.,!?]|$)/g,
    category: 'correctness',
    title: 'Preposition',
    message: 'Say "by accident," though "on purpose."',
    replacements: () => ['by accident'],
  },
  {
    id: 'NEITHER_OF_ARE',
    pattern: new RegExp(
      String.raw`(?<=${START}Neither of (?:them|us|you|(?:the|my|his|her|our|their|these|those) [a-z]+s) )(?:are|were|have)\b`,
      'g',
    ),
    category: 'correctness',
    title: 'Subject-verb agreement',
    message: '"Neither" means "not one," so in careful writing the verb is singular.',
    replacements: one(SINGULAR),
  },
  {
    id: 'IRREGARDLESS',
    pattern: /\b([Ii])rregardless\b/g,
    category: 'correctness',
    title: 'Nonstandard word',
    message: 'The standard word is "regardless."',
    replacements: (_match, [i]) => [i === 'I' ? 'Regardless' : 'regardless'],
  },
  {
    id: 'NEED_TO_LAY_DOWN',
    pattern:
      /(?<=\b(?:need|needs|needed|want|wants|wanted|going|have|had|like) to )lay(?= down (?:for a (?:bit|while|moment|minute|nap|rest|few)|on (?:the|my|his|her) (?:bed|sofa|couch|floor|grass|ground))\b)/g,
    category: 'correctness',
    title: 'Lay vs. lie',
    message: 'You "lie" down yourself; you "lay" something else down.',
    replacements: () => ['lie'],
  },
  {
    id: 'HE_LAID_ON_THE_SOFA',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They) )laid(?= (?:on|in) (?:the|my|his|her|our|their) (?:sofa|couch|bed|floor|grass|sand|sun|beach|bath)\b(?:[.!?]| all | for | and ))`,
      'g',
    ),
    category: 'correctness',
    title: 'Lay vs. laid',
    message: 'The past of "lie" is "lay"; "laid" needs an object, as in "laid the table."',
    replacements: () => ['lay'],
  },
  {
    id: 'LEARN_YOU_HOW',
    pattern:
      /(?<=(?:['’]ll|\bwill|\bto|\bcan|\bcould) )learn(?= (?:you|him|her|them|me|us) (?:how to|a lesson)\b)/g,
    category: 'correctness',
    title: 'Learn vs. teach',
    message: 'You "teach" someone else; you "learn" yourself.',
    replacements: () => ['teach'],
  },
  {
    id: 'SUPPOSE_TO_BE',
    pattern: new RegExp(String.raw`(?<=${START})Suppose(?= to (?:be|have|rain|snow|go)\b)`, 'g'),
    category: 'correctness',
    title: 'Suppose vs. supposed',
    message: 'The phrase is "supposed to."',
    replacements: () => ['Supposed'],
  },
  {
    id: 'IS_BIAS_AGAINST',
    pattern:
      /(?<=\b(?:[Hh]e|[Ss]he|[Tt]hey|[Ww]e|[Yy]ou|I) (?:is|are|was|were|am) (?:(?:very|so|not|clearly|obviously) )?)bias(?= (?:against|towards?|in favou?r)\b)/g,
    category: 'correctness',
    title: 'Bias vs. biased',
    message: '"Bias" is the noun; a person is "biased."',
    replacements: () => ['biased'],
  },
  {
    id: 'BREAK_FLUID',
    pattern:
      /(?<=\b(?:[Mm]y|[Tt]he|[Yy]our|needs?|new|more|car|of) )break(?= (?:fluid|pads?|pedals?|discs?)\b)/g,
    category: 'correctness',
    title: 'Break vs. brake',
    message: '"Brakes" stop a car; a "break" is a pause or a crack.',
    replacements: () => ['brake'],
  },
  {
    id: 'BRAKE_THROUGH',
    pattern: /(?<=\b(?:a|new|major|big|real|great) )brake[ -]?through(s?)\b/g,
    category: 'correctness',
    title: 'Break vs. brake',
    message: 'A sudden advance is a "breakthrough."',
    replacements: (_match, [s]) => [`breakthrough${s}`],
  },
  {
    id: 'DEEP_BREATHE',
    pattern:
      /(?<=\b(?:[Tt]ake|[Tt]akes|[Tt]ook|[Tt]aking) (?:a |my |your |his |her )(?:(?:deep|big|long|slow) )?)breathe(?=[.,!?]|$| (?:and|before|of|in|then)\b)/g,
    category: 'correctness',
    title: 'Breath vs. breathe',
    message: '"Breath" is the noun; "breathe" is the verb.',
    replacements: () => ['breath'],
  },
  {
    id: 'SIGHT_YOUR_SOURCES',
    pattern:
      /(?<!\b(?:first|of|in|on|by|at|the|a|this|that) )\b([Ss])ight(?=(?: all)? (?:your|the|my|his|her|their|our) (?:sources|references)\b)/g,
    category: 'correctness',
    title: 'Sight vs. cite',
    message: 'To name a source is to "cite" it.',
    replacements: (_match, [s]) => [s === 'S' ? 'Cite' : 'cite'],
  },
  {
    id: 'BOARD_WITH',
    pattern:
      /(?<=\b(?:(?:I|[Hh]e|[Ss]he|[Ww]e|[Tt]hey|[Yy]ou)['’](?:m|s|re)|I am|[Hh]e is|[Ss]he is|[Ww]e are|[Tt]hey are|(?:I|[Hh]e|[Ss]he) was) (?:(?:so|very|really|a bit) )?)board(?= (?:with|of)\b)/g,
    category: 'correctness',
    title: 'Board vs. bored',
    message: 'Someone with nothing to do is "bored."',
    replacements: () => ['bored'],
  },
  {
    id: 'THREW_THE_WINDOW',
    pattern:
      /(?<=\b(?:threw|went|walked|came|ran|climbed|looked|drove|fell|jumped|go|walk|look|run|drive)(?: (?:it|them|him|her|me|right|straight))? )threw(?= (?:the|a|my|his|her|our|their) (?:window|doors?|park|woods|forest|tunnel|gates?|town|city|streets?)\b(?! (?:open|shut|wide|away|down)\b))/g,
    category: 'correctness',
    title: 'Threw vs. through',
    message: '"Threw" is the past of "throw"; the preposition is "through."',
    replacements: () => ['through'],
  },
  {
    id: 'DO_YOU_NO',
    pattern:
      /(?<=\b(?:(?:[Dd]o|[Dd]id) (?:you|they|we)|(?:[Dd]o|[Dd]id|[Dd]oes)n['’]t) )no(?= (?:the|what|how|who|where|why|when|if|him|her|them|my|your)\b)/g,
    category: 'correctness',
    title: 'Know vs. no',
    message: '"Know" is the verb: "Do you know the answer?"',
    replacements: () => ['know'],
  },
  {
    id: 'BARE_WITH_ME',
    pattern: /(?<!\b(?:laid|lay|stripped) )\b([Bb])are(?= with (?:me|us)\b)/g,
    category: 'correctness',
    title: 'Bare vs. bear',
    message: 'To be patient with someone is to "bear" with them.',
    replacements: (_match, [b]) => [`${b}ear`],
  },
  {
    id: 'THE_HOLE_TEAM',
    pattern:
      /(?<=\b(?:[Tt]he|[Mm]y|[Oo]ur|[Aa]|[Hh]is|[Hh]er|[Tt]his|[Tt]heir) )hole(?= (?:team|family|day(?! by\b)|week|weekend|night|time|thing|class|school|world|year|country|town)\b)/g,
    category: 'correctness',
    title: 'Hole vs. whole',
    message: '"Whole" means "all of"; a "hole" is a gap.',
    replacements: () => ['whole'],
  },
  {
    id: 'DESERT_PLEASE',
    pattern: /\bdesert(?=,? please\b)/g,
    category: 'correctness',
    title: 'Desert vs. dessert',
    message: 'The sweet course is "dessert," with two s\'s.',
    replacements: () => ['dessert'],
  },
  {
    id: 'DYING_HIS_HAIR',
    pattern:
      /\b([Dd])ying(?= (?:his|her|my|your|their|our) (?:own )?(?:hair|beard|eyebrows|shoes|dress|clothes)\b)/g,
    category: 'correctness',
    title: 'Dying vs. dyeing',
    message: 'To colour something is to "dye" it, so the -ing form is "dyeing."',
    replacements: (_match, [d]) => [`${d}yeing`],
  },
  {
    id: 'POURED_OVER_DOCUMENTS',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They)(?: (?:had|have))? )poured(?= over (?:the|his|her|my|our|their|these|those) (?:documents|maps?|books?|papers|data|reports?|notes|contract|details|figures|manuscript|files)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Pour vs. pore',
    message: 'To study something closely is to "pore" over it.',
    replacements: () => ['pored'],
  },
  {
    id: 'THERE_GOING_HOME',
    pattern: new RegExp(
      String.raw`(?<=${START})There(?= going (?:home|on|out|back|away|to (?!be\b)[a-z]+)\b)`,
      'g',
    ),
    category: 'correctness',
    title: "There vs. they're",
    message: '"They\'re" is short for "they are."',
    replacements: () => ["They're"],
  },
  {
    id: 'WERE_IS_THE',
    pattern: new RegExp(String.raw`(?<=${START})We['’]re(?= is\b)`, 'g'),
    category: 'correctness',
    title: "We're vs. where",
    message: '"We\'re" is short for "we are"; the question word is "where."',
    replacements: () => ['Where'],
  },
  {
    id: 'HE_LEAD_LAST_YEAR',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They|You) )lead(?= (?![^.!?]*\b(?:that|which|who|since|after|from|than|I|he|she|we|they|you|it)\b)[^.!?,;:\n]{2,60}\b(?:last (?:year|month|week|night|season)|yesterday|ago|in (?:19|20)\d\d)[.!?,])`,
      'g',
    ),
    category: 'correctness',
    title: 'Lead vs. led',
    message: 'The past of "lead" is "led."',
    replacements: () => ['led'],
  },
  {
    id: 'SINGS_BEAUTIFUL',
    pattern:
      /(?<=\b(?:sings?|sang|dances?|danced|speaks|spoke|writes|wrote) )(?:beautiful|perfect)(?=[.!?]|$)/g,
    category: 'correctness',
    title: 'Adjective or adverb',
    message: 'An adverb says how someone does something.',
    replacements: (match) => [`${match}ly`],
  },
  {
    id: 'DID_GOOD_ON_TEST',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They|You) did (?:(?:really|very|so|pretty) )?)good(?= (?:on|in|at) (?:the|my|his|her|their|our|your) (?:[a-z]+ )?(?:test|exam|interview|quiz|match|game|race)s?\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Good vs. well',
    message: '"Well" is the adverb: "She did well."',
    replacements: () => ['well'],
  },
  {
    id: 'AINT_GOT_NO',
    pattern: /(?<=\b[Aa]in['’]t got )no(?= (?!matter\b|longer\b|one\b|doubt\b)[a-z]+)/g,
    category: 'correctness',
    title: 'Double negative',
    message: 'Two negatives cancel out; say "any."',
    replacements: () => ['any'],
  },
  {
    id: 'WOMENS_TEAM',
    pattern: /\b([Ww]omen|[Cc]hildren|[Mm]en)s(?= (?!(?:rea|sana)\b)[a-z]+)/g,
    category: 'correctness',
    title: 'Missing apostrophe',
    message: "This plural already lacks an -s, so the possessive ends in 's.",
    replacements: (_match, [noun]) => [`${noun}'s`],
  },
  {
    id: 'MY_MUMS_CAR',
    // "My friends phone every day": a noun that is also a verb needs its own verb after it.
    pattern: new RegExp(
      String.raw`(?<=\b(?:[Mm]y|[Yy]our|[Hh]is|[Hh]er|[Oo]ur|[Tt]heir) )(${FAMILY}|friend|boss|neighbour|neighbor)s(?= (?:(?:car|house|birthday|job|kitchen|office|wedding|laptop|computer|cooking|advice)\b|(?:phone|name|bag|room|dog|cat|garden|flat|coat|voice) (?:is|was|has)\b))`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing apostrophe',
    message: 'Show who it belongs to with an apostrophe.',
    explanation: "Use 's for one person and s' for more than one.",
    replacements: (_match, [noun]) => [`${noun}'s`, `${noun}s'`],
  },
  {
    id: 'TODAYS_WEATHER',
    pattern: new RegExp(String.raw`(?<=${START})(Today|Yesterday|Tomorrow)s(?= [a-z]+)`, 'g'),
    category: 'correctness',
    title: 'Missing apostrophe',
    message: "Something that belongs to a day takes 's.",
    replacements: (_match, [day]) => [`${day}'s`],
  },
  {
    id: 'THE_SMITHS_ARE',
    pattern: new RegExp(
      String.raw`(?<=${START}The )([A-Z][a-z]+[a-rt-z])['’]s(?= (?:are|were|have) (?:coming|going|moving|moved|visiting|here|away|arrived|invited|our|out)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Plural with an apostrophe',
    message: 'A family name takes a plain -s in the plural.',
    replacements: (_match, [name]) => [`${name}s`],
  },
  {
    id: 'YES_I_AGREE',
    pattern: new RegExp(
      String.raw`(?<=${START})(?:Yes|No)(?= (?:I(?! in\b)|he|she|we|they|you|it|I['’]m|it['’]s|that['’]s) [a-z]+)`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing comma',
    message: 'Put a comma after an opening "yes" or "no."',
    replacements: (match) => [`${match},`],
    when: ({ goals }) => goals?.domain !== 'casual' && goals?.formality !== 'informal',
  },
  {
    id: 'DEAR_TOM_I',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Dear|Hi|Hello) )([A-Z][a-z]+)(?= (?:I|I['’]m|We|Thank you|Thanks) [a-z]+)`,
      'g',
    ),
    category: 'correctness',
    title: 'Missing comma',
    message: 'Put a comma after the greeting.',
    replacements: (match) => [`${match},`],
  },
  {
    id: 'WHAT_TIME_QUESTION',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:What time|What day|How much|How many [a-z]+|How long|How far|How often|How old) (?:are|is|was|were|do|does|did|can|could|will|would|should|have|has) (?:you|he|she|we|they|I|it|this|that|the|your|my|his|her|our|their)\b[^.!?,;:\n"“”]{0,70})\.(?=\s|$)`,
      'g',
    ),
    category: 'correctness',
    title: 'Question mark',
    message: 'End a question with a question mark.',
    replacements: () => ['?'],
  },
  {
    id: 'ASKED_WHERE_HE_WAS',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They) asked (?:(?:me|him|her|us|them) )?(?:where|what|why|when|how|who|if|whether) (?:I|he|she|we|they|it) [^.!?,;:\n"“”]{2,60})\?(?=\s|$)`,
      'g',
    ),
    category: 'correctness',
    title: 'Reported question',
    message: 'This sentence reports a question, so it ends with a full stop.',
    replacements: () => ['.'],
  },
  {
    id: 'BUT_COMMA_IT',
    pattern:
      /(?<=[a-z]) (but|so), (?=(?:it|he|she|we|they|I) (?:am|is|are|was|were|has|have|had|did|didn['’]t|can|can['’]t|could|couldn['’]t|will|would|went|took|got|came|left|made|saw|bought|stayed|decided)\b[^,.!?;:\n]*[.!?])/g,
    category: 'correctness',
    title: 'Comma in the wrong place',
    message: 'The comma goes before "but" or "so," not after it.',
    replacements: (_match, [word]) => [`, ${word} `],
  },
  {
    id: 'SAID_THAT_COMMA',
    pattern:
      /(?<=\b(?:said|says|think|thought|know|knew|believe|believed|hope|hoped) that),(?= (?:it|he|she|we|they|I|you) (?!(?:know|knew|see|suppose|think|thought|guess|mean|believe|say|says|said|added|replied|told|asked|admit|admitted)\b)[a-z]+\b[^,.!?;:\n]*[.!?])/g,
    category: 'correctness',
    title: 'Extra comma',
    message: 'No comma follows "that" here.',
    replacements: () => [''],
  },
  {
    id: 'HOWEVER_WITHOUT_COMMA',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They|It) [^.!?,;:\n"“]{3,80}), however (?=(?:I|he|she|we|they|it) (?:am|is|are|was|were|has|have|had|do|did|can|could|will|would|think|prefer|like|don['’]t|didn['’]t|can['’]t|couldn['’]t)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Comma splice',
    message: 'Use a semicolon before this connective and a comma after it.',
    replacements: () => ['; however, '],
  },
  {
    id: 'THANKS_FOR_HELP_I',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:Thank you|Thanks)(?: (?:so|very) much)? for (?:your|all your) )([a-z]+)(?= I (?:hope|look forward|really appreciate it|appreciate it)\b)`,
      'g',
    ),
    category: 'correctness',
    title: 'Run-on sentence',
    message: 'Two sentences are running together; end the first one.',
    replacements: (match) => [`${match}.`],
  },
  {
    // "I was tired, I went to bed early." Two short statements, each with its
    // own pronoun and verb, and nothing else separated by commas. Reporting
    // clauses ("..., he said") and asides ("..., I admit") are not splices.
    id: 'PRONOUN_COMMA_SPLICE',
    pattern: new RegExp(
      String.raw`(?<=${START}(?:I|He|She|We|They|It) ${STATEMENT_VERB} [^.!?,;:\n"“]{3,80}),(?= (?:I|he|she|we|they|it) (?:(?:also|then|just|never|always) )?${STATEMENT_VERB} [^.!?,;:\n]{2,80}\.(?:\s|$))`,
      'g',
    ),
    category: 'correctness',
    title: 'Comma splice',
    message: 'Join these two sentences with a semicolon, or use a full stop.',
    explanation: 'Each half is a complete sentence, and a comma alone cannot join them.',
    replacements: () => [';', ', and', ', so'],
    when: ({ goals }) => goals?.domain !== 'casual' && goals?.formality !== 'informal',
  },
];
