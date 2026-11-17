import { mk, type V2Item } from './types.js';

/**
 * Frozen held-out v2 set B. Each item contains exactly one labelled mistake.
 */
export const MISTAKES_B: V2Item[] = [
  // spelling (6)
  mk("hm-b-01", "email", "en-GB", "I [[recieved|received]] your email this morning and will reply soon.", "spelling"),
  mk("hm-b-02", "essay", "en-GB", "The book [[wich|which]] I borrowed was absolutely fascinating.", "spelling"),
  mk("hm-b-03", "technical", "en-GB", "Please [[seperate|separate]] the files into two folders before uploading.", "spelling"),
  mk("hm-b-04", "chat", "en-US", "Several problems [[occured|occurred]] during the installation of the update.", "spelling"),
  mk("hm-b-05", "essay", "en-US", "The results are [[definately|definitely]] reliable after repeated testing.", "spelling"),
  mk("hm-b-06", "email", "en-US", "The hotel can [[accomodate|accommodate]] up to two hundred guests.", "spelling"),

  // grammar_agreement (6)
  mk("hm-b-07", "email", "en-US", "She [[don't|doesn't]] enjoy attending the weekly team meetings.", "grammar_agreement"),
  mk("hm-b-08", "essay", "en-GB", "The list of requirements [[are|is]] longer than we expected.", "grammar_agreement"),
  mk("hm-b-09", "essay", "en-US", "Each of the participants [[have|has]] already signed the form.", "grammar_agreement"),
  mk("hm-b-10", "technical", "en-GB", "There [[is|are]] several problems with the new design.", "grammar_agreement"),
  mk("hm-b-11", "essay", "en-US", "The number of reported cases [[have|has]] doubled this year.", "grammar_agreement"),
  mk("hm-b-12", "email", "en-GB", "Everyone who applied [[were|was]] invited to interview.", "grammar_agreement"),

  // tense (5)
  mk("hm-b-13", "chat", "en-GB", "Yesterday I [[go|went]] to the natural history museum with my sister.", "tense"),
  mk("hm-b-14", "essay", "en-US", "By the time we arrived, the film [[started|had started]].", "tense"),
  mk("hm-b-15", "email", "en-GB", "She [[work|has worked]] at the hospital since 2019.", "tense"),
  mk("hm-b-16", "chat", "en-US", "I [[am knowing|have known]] her for more than ten years.", "tense"),
  mk("hm-b-17", "email", "en-GB", "The train [[will leave|left]] at 8:15 yesterday morning.", "tense"),

  // punctuation (6)
  mk("hm-b-18", "essay", "en-US", "[[However|However,]] the results were not statistically significant.", "punctuation"),
  mk("hm-b-19", "chat", "en-GB", "I have visited Paris[[;|,]] Rome and Vienna over the past decade.", "punctuation"),
  mk("hm-b-20", "technical", "en-US", "The instructions were simple[[,|:]] mix the flour with water.", "punctuation"),
  mk("hm-b-21", "email", "en-US", "I often wonder where the backup file was saved[[?]].", "punctuation"),
  mk("hm-b-22", "chat", "en-GB", "She was tired[[,|;]] she went home early.", "runon_fragment"),
  mk("hm-b-23", "email", "en-GB", "The train leaves at [[8;30|8:30]] every morning.", "punctuation"),

  // apostrophes (5)
  mk("hm-b-24", "essay", "en-GB", "The [[childrens|children's]] toys were scattered across the floor.", "apostrophes"),
  mk("hm-b-25", "essay", "en-US", "The [[students|students']] books were left in the classroom.", "apostrophes"),
  mk("hm-b-26", "chat", "en-GB", "It's a lovely day today, [[isnt|isn't]] it?", "apostrophes"),
  mk("hm-b-27", "email", "en-US", "[[Dont|Don't]] forget to bring your passport to the airport.", "apostrophes"),
  mk("hm-b-28", "chat", "en-US", "The [[dog's|dogs]] are barking loudly outside in the garden.", "apostrophes"),

  // homophones (6)
  mk("hm-b-29", "chat", "en-US", "[[Your|You're]] going to love this new café around the corner.", "homophones"),
  mk("hm-b-30", "email", "en-GB", "They left [[there|their]] bags by the door.", "homophones"),
  mk("hm-b-31", "chat", "en-US", "The cat licked [[it's|its]] paws clean after dinner.", "homophones"),
  mk("hm-b-32", "essay", "en-US", "The new policy will [[effect|affect]] every employee in the department.", "homophones"),
  mk("hm-b-33", "technical", "en-GB", "The [[affect|effect]] of the drug was immediate and pronounced.", "homophones"),
  mk("hm-b-34", "chat", "en-GB", "[[Its|It's]] been raining continuously since early this morning.", "homophones"),

  // articles (5)
  mk("hm-b-35", "essay", "en-GB", "She is [[a|an]] excellent architect with over ten years' experience.", "articles"),
  mk("hm-b-36", "essay", "en-GB", "He studied at [[an|a]] university in Scotland.", "articles"),
  mk("hm-b-37", "essay", "en-US", "[[A|The]] Pacific Ocean is the largest ocean on Earth.", "articles"),
  mk("hm-b-38", "email", "en-US", "I need [[a|an]] hour to finish the report.", "articles"),
  mk("hm-b-39", "technical", "en-GB", "This is [[an|a]] useful piece of equipment for the laboratory.", "articles"),

  // word_choice (5)
  mk("hm-b-40", "email", "en-US", "I would like to [[complement|compliment]] the chef on the meal.", "word_choice"),
  mk("hm-b-41", "chat", "en-GB", "The lecture was [[bored|boring]] and everyone started yawning.", "word_choice"),
  mk("hm-b-42", "email", "en-US", "Please [[lie|lay]] the documents on my desk when you're done.", "word_choice"),
  mk("hm-b-43", "email", "en-GB", "I can't decide [[weather|whether]] to accept the job offer.", "word_choice"),
  mk("hm-b-44", "technical", "en-US", "The new software is [[capable|compatible]] with older systems.", "word_choice"),

  // runon_fragment (5)
  mk("hm-b-45", "essay", "en-GB", "[[Because the weather was bad.|Because the weather was bad,]] we cancelled the picnic.", "runon_fragment"),
  mk("hm-b-46", "essay", "en-US", "The results were promising[[,]] however, more research is needed.", "runon_fragment"),
  mk("hm-b-47", "essay", "en-GB", "[[Despite the heavy rain.|Despite the heavy rain,]] the match continued.", "runon_fragment"),
  mk("hm-b-48", "chat", "en-US", "She loved the course[[,]] she enrolled immediately afterwards.", "runon_fragment"),
  mk("hm-b-49", "chat", "en-US", "I finished my homework[[ I|. I]] went to bed.", "runon_fragment"),

  // capitalization (5)
  mk("hm-b-50", "chat", "en-GB", "I visited [[london|London]] last summer with my family.", "capitalization"),
  mk("hm-b-51", "technical", "en-US", "She works for [[microsoft|Microsoft]] in Seattle as an engineer.", "capitalization"),
  mk("hm-b-52", "chat", "en-GB", "We celebrate [[christmas|Christmas]] with our relatives every December.", "capitalization"),
  mk("hm-b-53", "essay", "en-GB", "He studied at [[oxford|Oxford]] University before moving to Canada.", "capitalization"),
  mk("hm-b-54", "essay", "en-US", "[[the|The]] results were published in a leading journal.", "capitalization"),

  // clarity_wordiness (6)
  mk("hm-b-55", "essay", "en-US", "The [[end result|result]] of the experiment was disappointing.", "clarity_wordiness"),
  mk("hm-b-56", "technical", "en-GB", "We [[repeat again|repeat]] the experiment to confirm the findings.", "clarity_wordiness"),
  mk("hm-b-57", "email", "en-US", "She arrived at [[8 a.m. in the morning|8 a.m.]] yesterday for the interview.", "clarity_wordiness"),
  mk("hm-b-58", "essay", "en-US", "[[Due to the fact that|Because]] it rained, the match was cancelled.", "clarity_wordiness"),
  mk("hm-b-59", "email", "en-GB", "The [[future plans|plans]] for the project are ambitious.", "clarity_wordiness"),
  mk("hm-b-60", "technical", "en-US", "We must [[continue on|continue]] with the trial next week.", "clarity_wordiness"),
];
