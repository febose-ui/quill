import { mk, type V2Category, type V2Item } from "../heldout-v2/types.js";

/**
 * Independent TUNING set for the usage rules (2026-12-26). Everyday learner
 * mistakes that rules + LanguageTool missed in a probe of the running engine.
 * No held-out sentence was read or copied. Each clean item is a valid sentence
 * that a careless version of one of the rules would flag.
 */
const bad = (id: string, text: string, category: V2Category): V2Item =>
  mk(`tu-${id}`, "essay", "en-GB", text, category);
const clean = (id: string, text: string): V2Item => mk(`tu-clean-${id}`, "essay", "en-GB", text);

export const TUNING_USAGE: V2Item[] = [
  bad("01", "One of my cousins [[are|is]] moving abroad.", "grammar_agreement"),
  bad("02", "It was late. One of the old windows [[were|was]] open.", "grammar_agreement"),
  bad("03", "Everybody [[have|has]] to sign the form.", "grammar_agreement"),
  bad("04", "Somebody [[are|is]] waiting in the library.", "grammar_agreement"),
  bad("05", "The news [[are|is]] encouraging.", "grammar_agreement"),
  bad("06", "Our uncle and aunt [[works|work]] at the port.", "grammar_agreement"),
  bad("07", "Last summer we [[visit|visited]] three islands.", "tense"),
  bad("08", "Yesterday, he [[loses|lost]] his keys.", "tense"),
  bad("09", "When we got home, she [[is|was]] cooking dinner.", "tense"),
  bad("10", "They [[are|have been]] living here since 2015.", "tense"),
  bad("11", "I think [[your|you're]] a great cook.", "homophones"),
  bad("12", "[[Whose|Who's]] going to the concert on Friday?", "homophones"),
  bad("13", "The woman [[which|who]] lives upstairs is a nurse.", "word_choice"),
  bad("14", "A large [[amount|number]] of students failed the test.", "word_choice"),
  bad("15", "My tutor gave me [[many advices|much advice]].", "word_choice"),
  bad("16", "That film [[made us to |made us ]]laugh.", "grammar_agreement"),
  bad("17", "The dentist [[suggested him to |suggested that he ]]change his diet.", "grammar_agreement"),
  bad("18", "Could you [[explain |explain to ]]me how it works?", "grammar_agreement"),
  bad("19", "She [[told|said]] that she was busy.", "word_choice"),
  bad("20", "We arrived [[to|at]] the station before noon.", "word_choice"),
  bad("21", "He is really good [[in|at]] chess.", "word_choice"),
  bad("22", "Your cousin speaks French [[good|well]].", "word_choice"),
  bad("23", "[[Me and my sister|My sister and I]] went to the beach.", "grammar_agreement"),
];

export const TUNING_USAGE_CLEAN: V2Item[] = [
  clean("01", "He is one of the players who are leaving."),
  clean("02", "One of the rooms has a balcony."),
  clean("03", "Everyone have a seat, please."),
  clean("04", "Does everyone have to sign the form?"),
  clean("05", "The people in the news are often famous."),
  clean("06", "My brother and sister live near the port."),
  clean("07", "Her friend and colleague is retiring."),
  clean("08", "Last summer we put the boat in storage."),
  clean("09", "When I arrived, they were eating."),
  clean("10", "She is working late since the office moved."),
  clean("11", "Your a cappella group sounded lovely."),
  clean("12", "Whose coming of age does the novel describe?"),
  clean("13", "The photo of the woman which was stolen has been found."),
  clean("14", "The amount of water in the tank is falling."),
  clean("15", "The bank issues credit advices to its clients."),
  clean("16", "The cake she made him to celebrate was delicious."),
  clean("17", "We suggested him to the committee."),
  clean("18", "He could not explain me away so easily."),
  clean("19", "She told that story to everyone."),
  clean("20", "They arrived to a warm welcome."),
  clean("21", "He is good in a crisis."),
  clean("22", "The one who plays tennis is a good student."),
  clean("23", "He took a photo of me and my sister."),
  clean("24", "He was told that he was late."),
  clean("25", "They arrived to find the station closed."),
  clean("26", "You made it to the hotel in time."),
  clean("27", "Yesterday he put on his coat and left."),
  clean("28", "Is this your, or the school's, umbrella?"),
];
