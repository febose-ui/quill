import { expect, it } from "vitest";
import { runDocumentContextRules } from "../src/rules/document-context.js";

/** Correct texts of several paragraphs, which single-sentence controls never exercise. */
const TEXTS: Record<string, string> = {
  cover: [
    "Dear Ms Okafor,",
    "",
    "I am applying for the post of junior editor, which I saw on your website. I have spent the past three years at a small travel magazine, where I edit features and manage the letters page.",
    "",
    "In my current role I work with about twenty freelance writers. I agree deadlines with them, check their facts and help them to find the shape of a story. Last year I also led our move to a new publishing system. It cut the time between final copy and print from six days to four.",
    "",
    "I admire the way your magazine gives long stories the space they need. I would love to help with that work, and I would bring patience, a good ear and a very sharp pencil.",
    "",
    "Thank you for your time. I look forward to hearing from you.",
    "",
    "Yours sincerely,",
    "Daniel Reyes",
  ].join("\n"),
  email: [
    "Hi Priya,",
    "",
    "Thanks for sending the contract over. I read it last night and it looks good. I have two small questions before we sign.",
    "",
    "Clause 4 says that either party can end the contract with 30 days' notice. Is that calendar days or working days? We agreed on working days when we spoke in November.",
    "",
    "Clause 9 mentions a licence fee. We license the software to other clients without one, so I was surprised to see it here. Could you check with your legal team?",
    "",
    "If both points are settled by Thursday, I can sign the contract on Friday.",
    "",
    "Best wishes,",
    "Tom",
  ].join("\n"),
  essay: [
    "In \"The Lottery\", Jackson presents a village that seems ordinary. The children gather stones while their parents chat about planting and taxes. The story was published in 1948, and many readers cancelled their subscriptions to the magazine.",
    "",
    "Jackson never explains why the villagers hold the lottery. Old Man Warner insists that there has always been one, and nobody asks who began it. That silence is the point: the villagers obey a rule because it is old.",
    "",
    "When Tessie is chosen, she protests that the draw was not fair. She did not object before her own name came up. Jackson suggests that cruelty is easiest to accept when it falls on someone else.",
  ].join("\n"),
  fiction: [
    "The train was late. Nora sat on the bench and counted the pigeons. There were eleven, then twelve, then none at all, because a boy had run through them with his arms out.",
    "",
    "\"Is this seat taken?\" The woman did not wait for an answer. She put her suitcase down, took off her gloves and looked at the clock. \"They told me nine. It's always nine, and it's never nine.\"",
    "",
    "Nora laughed. She hadn't meant to. She had promised herself that she would be sad all day, properly sad, and here she was laughing at a stranger's joke about trains.",
    "",
    "\"Where are you going?\" asked the woman.",
    "",
    "\"Home,\" said Nora. \"I think.\"",
  ].join("\n"),
  howto: [
    "Before you repot a plant, water it well. The roots will slide out more easily, and the plant will cope better with the move.",
    "",
    "Choose a pot that is slightly larger than the old one. If the pot is too big, the soil stays wet and the roots can rot. Put a layer of fresh soil in the bottom.",
    "",
    "Lift the plant out gently and loosen the roots with your fingers. I once pulled a fern out by its leaves, and it never recovered. Set the plant in the new pot, fill the gaps with soil and water it again.",
  ].join("\n"),
  news: [
    "Ferry services between the islands will stop for two weeks in February while the harbour wall is repaired. The council said that the work could not wait until summer.",
    "",
    "\"We know this is hard for people who commute,\" said Maria Lopes, who runs the harbour. \"But the wall was damaged in the November storms, and another big storm could bring it down.\"",
    "",
    "A replacement bus will run every hour from the northern port. Passengers with monthly tickets can use the bus for free, and day visitors will pay the usual fare.",
    "",
    "Shop owners are worried. Several said that February is already their quietest month. The council has promised to meet them next week.",
  ].join("\n"),
  notes: [
    "Meeting notes, 12 March",
    "",
    "Present: Ana, Joe, Wei",
    "",
    "- Joe has fixed the login bug. Release planned for Tuesday.",
    "- Wei will write the survey and send it to 200 customers.",
    "- Budget: £4,000 left. Ana to ask Finance about next quarter.",
    "",
    "Next meeting: 19 March, 10:00, Room 2",
  ].join("\n"),
  report: [
    "The library opened in 1962 and was renovated in 2018. It serves about 40,000 residents and lends more than 300,000 items a year. Visitors told us that they value the quiet study rooms most of all.",
    "",
    "We surveyed 512 visitors in March. Most of them live within two miles of the library, and nearly half come at least once a week. Few knew that the library lends tools as well as books.",
    "",
    "We recommend three changes. First, the library should open on Sunday afternoons. Second, the study rooms should be bookable online. Third, the tool collection should be moved to the ground floor, where visitors will see it.",
  ].join("\n"),
  story: [
    "My grandmother kept bees. Every spring she walked down to the hives with her smoker and her old straw hat, and she talked to them as if they were neighbours. She said that bees know when a family is unhappy.",
    "",
    "I still have the hat. It hangs by my back door, and I think of her whenever I see it. Last week my daughter asked whose it was, so I told her the story.",
    "",
    "\"Do bees really listen?\" she asked. I said that I don't know, but that her great-grandmother was sure of it. Bees are clever animals, after all.",
  ].join("\n"),
};

it.each(Object.entries(TEXTS))("finds nothing inconsistent in a correct %s", (_name, text) => {
  expect(runDocumentContextRules({ text })).toEqual([]);
});
