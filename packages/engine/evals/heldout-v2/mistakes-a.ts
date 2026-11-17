import type { V2Item } from './types.js';
import { mk } from './types.js';

export const MISTAKES_A: V2Item[] = [
  // spelling (6)
  mk("hm-a-001", "essay", "en-GB", "The [[goverment|government]] has announced extra funding for rural schools in the north.", "spelling"),
  mk("hm-a-002", "email", "en-US", "Please [[recieve|receive]] the updated schedule before Friday afternoon.", "spelling"),
  mk("hm-a-003", "essay", "en-GB", "Floods [[occured|occurred]] in the valley after three days of heavy rain.", "spelling"),
  mk("hm-a-004", "chat", "en-US", "That [[restaraunt|restaurant]] has the best pizza in town.", "spelling"),
  mk("hm-a-005", "technical", "en-US", "The [[seperate|separate]] modules communicate through a shared message queue.", "spelling"),
  mk("hm-a-006", "essay", "en-GB", "The [[neccessary|necessary]] reforms were introduced to improve public transport.", "spelling"),

  // grammar_agreement (5)
  mk("hm-a-007", "essay", "en-GB", "The results [[suggests|suggest]] that the hypothesis should be rejected.", "grammar_agreement"),
  mk("hm-a-008", "email", "en-US", "A number of issues [[needs|need]] to be addressed before launch.", "grammar_agreement"),
  mk("hm-a-009", "technical", "en-US", "Each of the servers [[have|has]] its own configuration file.", "grammar_agreement"),
  mk("hm-a-010", "chat", "en-US", "There [[is|are]] too many people in the queue already.", "grammar_agreement"),
  mk("hm-a-011", "essay", "en-US", "One of the main problems [[are|is]] the lack of reliable data.", "grammar_agreement"),

  // tense (5)
  mk("hm-a-012", "essay", "en-GB", "Yesterday, the committee [[meets|met]] to discuss the proposed budget cuts.", "tense"),
  mk("hm-a-013", "email", "en-US", "I [[am waiting|have been waiting]] for your reply since Monday morning.", "tense"),
  mk("hm-a-014", "essay", "en-GB", "The Industrial Revolution [[transform|transformed]] British society in the nineteenth century.", "tense"),
  mk("hm-a-015", "chat", "en-US", "I [[didn't saw|didn't see]] him at the party last night.", "tense"),
  mk("hm-a-016", "technical", "en-US", "The old API [[doesn't support|didn't support]] streaming when it was first released.", "tense"),

  // punctuation (6)
  mk("hm-a-017", "email", "en-US", "Hi [[Mark|Mark,]] thanks for getting back to me so quickly.", "punctuation"),
  mk("hm-a-018", "essay", "en-GB", "The results were inconclusive[[,|;]] however, the trend was still clear.", "punctuation"),
  mk("hm-a-019", "chat", "en-US", "Have you finished the report[[.|?]] before the meeting starts at three?", "punctuation"),
  mk("hm-a-020", "essay", "en-GB", "The theory has three main weaknesses[[;|:]] limited data, weak methodology and unclear assumptions.", "punctuation"),
  mk("hm-a-021", "email", "en-US", "Please send me the following[[,|:]] the draft, the budget and the timeline.", "punctuation"),
  mk("hm-a-022", "essay", "en-GB", "It was a cold, rainy day[[.|,]] and we decided to stay inside.", "punctuation"),

  // apostrophes (5)
  mk("hm-a-023", "email", "en-US", "I borrowed my [[friends|friend's]] car for the weekend.", "apostrophes"),
  mk("hm-a-024", "email", "en-US", "I [[dont|don't]] have time to discuss this today.", "apostrophes"),
  mk("hm-a-025", "email", "en-US", "We visited my [[parents|parents']] house over the weekend.", "apostrophes"),
  mk("hm-a-026", "essay", "en-GB", "The [[companys|company's]] policy on remote work changed significantly last year.", "apostrophes"),
  mk("hm-a-027", "essay", "en-GB", "The [[boys|boys']] bikes were left outside the school.", "apostrophes"),

  // homophones (6)
  mk("hm-a-028", "email", "en-US", "[[Your|You're]] going to love the new design we shipped.", "homophones"),
  mk("hm-a-029", "essay", "en-GB", "The policy did not [[effect|affect]] the results in any meaningful way.", "homophones"),
  mk("hm-a-030", "chat", "en-US", "[[There|Their]] new house is much bigger than the old one.", "homophones"),
  mk("hm-a-031", "essay", "en-GB", "The company changed [[it's|its]] logo at the end of the year.", "homophones"),
  mk("hm-a-032", "essay", "en-GB", "The [[affect|effect]] of the new policy was immediate and widely welcomed.", "homophones"),
  mk("hm-a-033", "email", "en-US", "Please update [[you're|your]] contact details before the deadline.", "homophones"),

  // articles (5)
  mk("hm-a-034", "essay", "en-GB", "She is [[a|an]] expert in renewable energy systems.", "articles"),
  mk("hm-a-035", "email", "en-US", "I'll send you [[a|an]] updated version this afternoon.", "articles"),
  mk("hm-a-036", "essay", "en-GB", "She is [[a|an]] honest person.", "articles"),
  mk("hm-a-037", "chat", "en-US", "I'll be there in [[a|an]] hour or so.", "articles"),
  mk("hm-a-038", "technical", "en-US", "This is [[a|the]] most efficient algorithm we have tested.", "articles"),

  // word_choice (6)
  mk("hm-a-039", "essay", "en-GB", "There are [[less|fewer]] students enrolled this year than last.", "word_choice"),
  mk("hm-a-040", "chat", "en-US", "He [[laid|lay]] down for a nap after lunch.", "word_choice"),
  mk("hm-a-041", "essay", "en-US", "The results [[infer|imply]] that the treatment was effective.", "word_choice"),
  mk("hm-a-042", "chat", "en-US", "I'm completely [[disinterested|uninterested]] in that topic, to be honest.", "word_choice"),
  mk("hm-a-043", "technical", "en-US", "We need to [[insure|ensure]] the data is backed up before the migration.", "word_choice"),
  mk("hm-a-044", "essay", "en-GB", "The new system is [[more superior|superior]] to the old one.", "word_choice"),

  // runon_fragment (5)
  mk("hm-a-045", "essay", "en-GB", "The results were clear[[,|;]] the hypothesis was rejected.", "runon_fragment"),
  mk("hm-a-046", "email", "en-US", "Thanks for your email[[,|.]] I'll get back to you tomorrow.", "runon_fragment"),
  mk("hm-a-047", "essay", "en-US", "[[Because the data was limited.|The data was limited.]] The conclusions should be treated with caution.", "runon_fragment"),
  mk("hm-a-048", "chat", "en-US", "I was tired[[.|,]] so I went home early.", "runon_fragment"),
  mk("hm-a-049", "technical", "en-US", "The server crashed[[,|;]] however, the data was recovered.", "runon_fragment"),

  // capitalization (5)
  mk("hm-a-050", "email", "en-GB", "I'll be travelling to [[london|London]] next week for a conference.", "capitalization"),
  mk("hm-a-051", "essay", "en-GB", "The [[industrial revolution|Industrial Revolution]] transformed British society in the nineteenth century.", "capitalization"),
  mk("hm-a-052", "chat", "en-US", "[[hey|Hey]], are you coming to the meeting later?", "capitalization"),
  mk("hm-a-053", "essay", "en-US", "The study was funded by the [[national science foundation|National Science Foundation]].", "capitalization"),
  mk("hm-a-054", "technical", "en-US", "We use [[python|Python]] for all our data-processing scripts.", "capitalization"),

  // clarity_wordiness (6)
  mk("hm-a-055", "email", "en-US", "Please [[return back|return]] the completed form by Friday afternoon.", "clarity_wordiness"),
  mk("hm-a-056", "essay", "en-GB", "This is a [[very unique|unique]] feature of the species.", "clarity_wordiness"),
  mk("hm-a-057", "technical", "en-US", "The system was [[completely finished|finished]] ahead of schedule.", "clarity_wordiness"),
  mk("hm-a-058", "essay", "en-US", "We trained harder [[in order to|to]] win the match.", "clarity_wordiness"),
  mk("hm-a-059", "essay", "en-US", "There are [[a large number of|many]] students who disagree.", "clarity_wordiness"),
  mk("hm-a-060", "email", "en-US", "[[At this point in time|Now]], we need to make a decision.", "clarity_wordiness"),
];
