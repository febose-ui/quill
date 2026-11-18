/**
 * Hand-authored human-written corpus for the AI-detection eval.
 *
 * Every item below was written by a person, deliberately spanning the cases
 * where AI detectors (including GPTZero) are known to misfire:
 * - careful formal/academic prose with no typos or contractions,
 * - humans who happen to use em-dashes,
 * - non-native English with slightly off grammar,
 * - uneven personal writing with fragments, digressions and specifics.
 *
 * These are committed data, never regenerated. Length is kept in the 60-230
 * word band (plus a few short items) because that is where a detector earns
 * or loses its trust.
 */

export type HumanItem = {
  id: string;
  genre: string;
  text: string;
};

export const HUMAN_CORPUS: HumanItem[] = [
  // ---- careful human academic/reflective writing (no typos, no contractions) ----
  {
    id: "hum-academic-01",
    genre: "academic",
    text: "I keep coming back to the question of whether the study was ever really about attention at all. The researchers framed it as an attention experiment, certainly. But the task rewarded patience more than vigilance, and the participants who scored highest were the ones who reported treating it like a meditation exercise rather than a test. That strikes me as a design problem more than a finding. If you set out to measure one thing and your instrument rewards another, the honest conclusion is not that attention spans are shrinking but that your measure was wrong. I doubt the authors would agree with this reading, and the peer review record suggests nobody raised it at the time.",
  },
  {
    id: "hum-academic-02",
    genre: "academic",
    text: "The archive tells two different stories, and the discrepancy is the interesting part. Ledger entries from March describe a single shipment of forty barrels. The customs declaration filed six weeks later lists three shipments of roughly thirteen barrels each, arriving on different days. Either the clerk made an error, or somebody split the cargo deliberately, presumably to stay under a threshold that would have triggered inspection. There is no direct evidence for the second reading. But the same splitting pattern shows up again in the autumn, twice, and coincidence of that kind wears thin after the third repetition. Historians of the period have noted similar behaviour at other ports, though never with this much documentation.",
  },
  {
    id: "hum-academic-03",
    genre: "academic",
    text: "What the survey actually measured was recall, not preference. The wording of question four asked respondents to name the brand they had seen most recently, which is not the same thing as the brand they preferred. When we re-ran the survey with the wording corrected, the gap between the two leading brands collapsed from eleven points to two. Two points is within the margin of error. This matters because the original result was quoted in three subsequent papers and one industry report, none of which flagged the wording problem. I am not sure what the responsible fix is at this point, but the least we can do is note it.",
  },
  {
    id: "hum-academic-04",
    genre: "academic",
    text: "Second language acquisition research has argued for decades about whether age matters. The strong version of the hypothesis says it does, decisively. The weak version says age affects rate but not ultimate attainment. My own view, having taught adults for nine years, is that the interesting variable is not age at all but obligation. The students who improved were the ones who had to use the language daily for reasons they could not defer. Age correlated with obligation in our particular sample, because the younger learners were living with host families and the older ones were commuting to class twice a week. Remove that confound and I suspect the age effect shrinks considerably.",
  },
  {
    id: "hum-academic-05",
    genre: "essay-review",
    text: "The book has two serious flaws and I want to name them before praising it, because the praise is easier to dismiss. First, the author relies on a sample of interviews that skews heavily toward people who answered her requests, which is exactly the population most sympathetic to her thesis. Second, the middle chapter contradicts the final one; in chapter four she argues that the trend is structural, and in chapter six she attributes it to individual choices made freely. Both cannot be true in the way she wants them to be true. And yet the interviews themselves are extraordinary, careful, generous, and often very funny, and they alone justify the book.",
  },
  {
    id: "hum-academic-06",
    genre: "academic",
    text: "Our measurements disagree with the simulation, and I have not been able to resolve the disagreement. The model predicts a plateau after roughly four hundred iterations. Our data instead shows a slow decline that continues past two thousand, with no sign of flattening. Three obvious explanations come to mind. The simulation may not have been run long enough to see the decline. The physical system may include a friction term the model omits. Or the thermocouple may be drifting, which has happened before in this apparatus, although never this consistently across two independent sensors. We plan to test the third possibility first because it is the cheapest.",
  },
  {
    id: "hum-academic-07",
    genre: "essay-personal",
    text: "I have mixed feelings about teaching intro courses, and I have taught them every autumn since 2014. The mixed part is this: the students who need the course least are the ones who enjoy it most, and the ones who need it most sit in the back with their laptops open to something else. Over the years I have tried seating charts, cold calling, small groups, no laptops, mandatory laptops. Nothing moved the distribution much. What did move it, a little, was moving the hardest week from week seven to week three, when they still have energy. Small structural changes beat charisma, is what I would tell a new instructor, though nobody believes me.",
  },
  {
    id: "hum-academic-08",
    genre: "essay-argument",
    text: "The claim that the city council ignored public input does not survive contact with the meeting minutes. Input was taken, at length, over five sessions. What the council did was decide, afterwards, in a direction most of the input opposed. Those are different failures. The first would be procedural and serious. The second is ordinary governance, disagreeing with the majority of speakers at a hearing because the speakers at a hearing are not the same population as the residents of the district. I think the decision was wrong on the merits. I also think describing it as ignored input makes the criticism easier to dismiss.",
  },

  // ---- human writing that uses em-dashes (negative control for the dash feature) ----
  {
    id: "hum-emdash-01",
    genre: "blog-personal",
    text: "We finally repainted the hallway — took us two weekends, one ruined brush, and a fight about whether the trim counted as part of the hallway (it does not, apparently). The old color was this greige that the previous owners clearly loved, because there were three cans of it in the garage. I don't judge, we all have our colors. The new one is darker than I expected — the swatch lied, swatches always lie — but at night with the lamp on it looks exactly like the pub we drank at on our honeymoon, so it stays. Molly says it's too dark. Molly also said that about the kitchen, then took photos of the kitchen for her instagram, so.",
  },
  {
    id: "hum-emdash-02",
    genre: "email-work",
    text: "Quick update before Friday — the auditor asked for the 2022 reconciliation file, not 2023 like we thought, so the good news is most of that work is already done (Marisol has it). The bad news is that I can't find the September ledger page. It might be in the archived folder, it might genuinely be gone — the scan from that month had an error we never chased down. If it's the latter we'll need to rebuild it from bank statements, which is a day of work, not a week. I'd rather know now than on Thursday. Can someone with archive access take a look this morning?",
  },
  {
    id: "hum-emdash-03",
    genre: "forum",
    text: "Tried the recipe last night. Flavor was great — the lemon really does something — but the timing is off. 12 minutes at that temp left the middle basically raw, and I even used the convection setting like the comments said. Second tray went 16 minutes and was much closer, still slightly under in the center. I'm at 1500 ft elevation so maybe that's it? My oven also runs hot — I know, I know, get an oven thermometer, it's on the list. Anyway: flavor 10/10, would make again, just bake longer than it says.",
  },

  // ---- non-native English (human, slightly off) ----
  {
    id: "hum-nonnative-01",
    genre: "review",
    text: "I am visiting my cousin in Manchester since two weeks and this cafe I found near the library. The coffee is very strong, more strong than what I am used in Lisbon, but the man who works there explained to me this is the style here. The cakes I did not try because they finished already at 4 o'clock, which is strange no? Who is finishing the cakes at 4. Anyway the place is warm and they let me sit long time with my book, so I am coming back tomorrow probably. For the price, one coffee and a water, it was not cheap but not crazy.",
  },
  {
    id: "hum-nonnative-02",
    genre: "email",
    text: "Hello Professor Allen, I write to you because I have the question about the deadline of the report. In the syllabus it says week 10, but in the lecture you mentioned maybe you extend because many students have the exam of statistics in the same week. I am sorry to ask again because I was absent in the last class, I had the appointment in the hospital, I can show the paper if is needed. If the deadline stays the same week, it is no problem for me, I only want to be sure for planning my time. Thank you very much for your patience. Best regards, Kenan",
  },
  {
    id: "hum-nonnative-03",
    genre: "forum",
    text: "I have this problem with my laptop since I did the update. When I open the browser, the fan begins to make noise like an airplane, and the computer becomes hot even I am doing nothing heavy. Before the update this was not happening never. I cleaned the dust already, I checked in the task manager and nothing is using the CPU big. My brother says is maybe the new version of the antivirus that is scanning all the time. Has somebody had this same issue after update? I am not so good with computers so please explain like for beginner, thank you in advance friends.",
  },
  {
    id: "hum-nonnative-04",
    genre: "chat-message",
    text: "hey sorry for late reply!! the exam was honestly so hard, the part 3 with the proofs I did not finish. how was yours? also about saturday, i asked my mother and she says is fine but i need to come back before 10 because sunday morning we go to my aunt. is ok for you if i leave around 9:30? also let me know about the film you said, my brother wants to come too if is allowed. bye!",
  },

  // ---- forum / reddit style ----
  {
    id: "hum-forum-01",
    genre: "forum",
    text: "OP here, update because a few people asked. I did end up talking to the neighbor about the fence. Went okay honestly, way better than I expected. Turns out he thought the fence line was two feet further over than it actually is, and he'd been mowing what he thought was his strip for like six years. Once we looked at the plat survey together it was obvious and he was actually embarrassed about it lol. So no drama, we're splitting the repair cost, and he offered to pay for the posts since he's the one who hit it with the tractor. To everyone saying lawyers: the tractor man is 74 and brings us tomatoes, I was never going to lawyer him.",
  },
  {
    id: "hum-forum-02",
    genre: "forum",
    text: "So I've been running this exact setup for about 8 months now and here's my honest take. The mouse is fine. It's a mouse. People in this sub talk about it like it changed their blood chemistry. Pros: battery lasts forever, clicks feel crisp, the shape works if you have medium-ish hands. Cons: the scroll wheel developed a slight rattle around month 4, the software is bloated garbage that I killed from startup, and the price is absurd for what it is. If yours breaks, buy the cheap one and a pizza, you'll be equally accurate. My rank hasn't moved a single point since switching. It's a mouse.",
  },
  {
    id: "hum-forum-03",
    genre: "forum",
    text: "Throwaway because she knows my main. My (34F) husband (36M) has started saying 'per my last email' to me. At home. In person. It started as a joke after his job went back to mostly remote, and it was genuinely funny the first couple times. But now it's every disagreement. I asked him to take the bins out and he said, direct quote, 'per our previous discussion, the bins fall under your remit this week.' I laughed. It's been three weeks. He has a spreadsheet. The worst part is it's a GOOD spreadsheet, the bins have genuinely never been more evenly distributed in our marriage. I don't even know what to ask here. Is this a bit now? Am I in the bit forever?",
  },
  {
    id: "hum-forum-04",
    genre: "forum",
    text: "Unpopular opinion apparently: the movie is mid and you all liked the marketing. There I said it. The first 40 minutes are genuinely great, I'll give it that, the atmosphere is doing something interesting. Then it remembers it has a plot and introduces the exact twist everyone predicted in the thread, except slower. The soundtrack does that thing where it's just a piano note every 11 seconds so you think something is happening. And the ending is a setup for a sequel nobody asked for. 6/10. The theater was full of people my dad's age saying 'that was incredible' on the way out and I felt like I watched a different film tbh.",
  },
  {
    id: "hum-forum-05",
    genre: "forum",
    text: "update: it was the cat. For anyone who finds this thread later with the same mystery smell: CHECK UNDER THE SOFA PROPERLY. Not with your phone flashlight at an angle while standing, actually get on the floor. The little gremlin had been pushing food under there for god knows how long, some of it had turned into a kind of paste. Vet says he's fine, apparently some cats just do this, hoarding behavior, especially the ones weaned too early. So $0 spent, sofa pulled out, floor scrubbed twice, one very indignant cat who watched the whole operation from the stairs. Thanks to everyone who suggested checking the vents first, it genuinely never occurred to me it could be food related.",
  },

  // ---- work emails with voice ----
  {
    id: "hum-email-01",
    genre: "email-work",
    text: "Team, bad news and a plan. The venue double-booked us for the 14th. I found out because the coordinator emailed my personal account, which, whatever, at least someone emailed. Plan B: the community center on Alder is free that weekend, it's cheaper, and the room is bigger — the only real catch is no alcohol allowed on the premises. I know that changes the vibe for the evening portion. Two options: move everything to the community center and make it a family-friendly afternoon event, or keep the date and find a third venue for just the evening. I need a headcount-based answer by Thursday because both places want deposits. Reply all, don't make me chase you individually. You know who you are.",
  },
  {
    id: "hum-email-02",
    genre: "email-work",
    text: "Hi both, I've attached the deck with my comments in the margins — skip slide 6, it's a placeholder I never finished. The headline numbers are solid, we can defend every one of them, but the projection on slide 9 assumes the Q3 churn actually goes back down, and honestly I don't believe it will. Don't tell finance I said that. If we get asked about churn in the meeting I think we should be candid rather than optimistic; last time the optimistic version came back to bite us in the renewal. Also, whoever reordered the slides, thank you, the narrative reads much better now. Meeting at 3, I'll be five minutes late as usual.",
  },
  {
    id: "hum-email-03",
    genre: "email-formal",
    text: "Dear Mr. and Mrs. Alvarez, Thank you for your patience while we investigated the claim. I want to explain the outcome directly rather than in the summary letter, because the summary letter is not written in plain language and you deserve the plain version. The adjuster found that the water damage began before your policy's start date, which means the insurer cannot pay for the repair of the pipe itself. However, the damage to the flooring occurred after the start date, and that portion of the claim is approved in full. I recognize this is a complicated distinction when the cause is one burst pipe. I have included both the decision letter and a diagram of the timeline, and I am happy to walk through it by phone at your convenience. Sincerely, Rachel Osei, Claims Department",
  },
  {
    id: "hum-email-04",
    genre: "email-work",
    text: "forgot to reply to this yesterday sorry!! monday works for me, any time after 11. i have the dentist at 9 so i'll be grumpy but i'll be there. also should we invite dana or keep it small? i genuinely can't decide. last time the four of us worked well because nobody talked over each other, but dana has the vendor contacts we'd need for the next bit. your call. also bring the charger you promised, i have the adapter still. see you monday, R",
  },
  {
    id: "hum-email-05",
    genre: "email-work",
    text: "Hi Sam, The report is done except for the appendix, which is waiting on the regional numbers — they said Friday, they have said Friday for three consecutive Fridays, so I would plan around having it Wednesday. Everything else is in the shared folder, including the charts you asked for. A heads-up on the charts: the 2024 spike is real but it is a reporting artifact, not a demand increase. I put a note in the file but people never read the notes, so I am putting it here too, in an email, where it cannot be ignored. The 2024 spike is a reporting artifact. Do not build the slide on it. Best, Priya",
  },

  // ---- personal narratives with real texture ----
  {
    id: "hum-narrative-01",
    genre: "personal-narrative",
    text: "My grandmother kept every letter my grandfather sent her during the war, bundled in a biscuit tin, and she would not let anyone read them until after she died. When we finally opened the tin last spring there were forty-one letters and a receipt for a bicycle. Forty-one letters over three years. And the bicycle receipt confused us until my aunt remembered he had actually come home once, for eleven days, without warning, and borrowed his brother's bike to ride the last thirty miles because the trains had stopped. The letters never mention the visit. She knew, obviously, he was standing in the kitchen. But the letters pretend the visit never happened and I think about that a lot.",
  },
  {
    id: "hum-narrative-02",
    genre: "personal-narrative",
    text: "The first apartment I rented had a shower that only got hot if you ran the kitchen sink at the same time, which the landlord described as a feature of the building's character. I lived there two years. You develop habits in a place like that. You learn the exact minute when the water turns, you keep a kettle filled for the mornings you don't feel like performing the ritual. When I moved out I caught myself, in the new apartment, running the kitchen sink before every shower, out of nothing but superstition. It took about a month to stop. The new water heater broke six months later and I swear I felt vindicated.",
  },
  {
    id: "hum-narrative-03",
    genre: "personal-narrative",
    text: "I taught my dad to text when he was 71 and he immediately became the funniest person I know. He signs every message. 'The weather is lovely here. — Dad.' Every single one. For three years. Then one day he sent 'ok' with no sign-off and I called my sister in a panic because clearly something was wrong, and something WAS wrong, he'd dropped his phone in the harbor. The replacement phone had a bigger keyboard. Now he dictates, which means every text arrives like a small opera: 'HELLO SON THIS MACHINE DOES NOT KNOW WHEN I HAVE FINISHED SPEAKING THE DOCTOR SAYS THE KNEE IS FINE LOVE DAD.' He has never once texted me and not made my whole week.",
  },
  {
    id: "hum-narrative-04",
    genre: "personal-narrative",
    text: "We got the dog the same week I lost the job, which in hindsight was insane timing, and she was a puppy, and I was home all day, so we walked. Same route mostly, twice a day, through the worst winter of my life. And here is the thing nobody tells you about unemployment: the days get long. The walks were the only part of the day with a shape to it. She learned the route so well she'd stop at the bench where the man with the whippet sat at 9:15, visibly offended if he wasn't there. I got interviews eventually, got a worse job, then a better one. She's eleven now and still stops at the bench. The whippet man moved away in 2019.",
  },
  {
    id: "hum-narrative-05",
    genre: "personal-narrative",
    text: "Every family has a dish that nobody outside the family understands. Ours is called garbage bread. I want to be clear up front: it is delicious. It is also, objectively, a loaf of bread with an entire dinner inside it, invented by my great-uncle Sal during some lean year in the fifties, and named, with admirable honesty, for what it looks like. Leftover chicken, whatever cheese is dying in the drawer, the end of a jar of sauce, all wrapped in dough and baked until structurally unsound. You eat it with your hands standing over the sink. My partner's family calls it a calzone. It is not a calzone. There are rules.",
  },
  {
    id: "hum-narrative-06",
    genre: "personal-narrative",
    text: "I almost drowned when I was nine and the thing I remember most, forty years on, is how quiet it got. On the surface the lake was loud, other kids, a radio somewhere. Two feet down there was nothing. I wasn't even scared, I remember being mostly curious. The lifeguard pulled me out by the arm and yelled at me in front of everyone, and I cried from the yelling, not the water. My mother was told, and she did not mention it again for thirty years, and then one day she brought it up at dinner like it was yesterday, and it turned out she'd blamed herself the entire time because she'd looked away for one minute. One minute. Anyway, I can swim now.",
  },

  // ---- student writing, earnest, slightly rough ----
  {
    id: "hum-student-01",
    genre: "student-essay",
    text: "In this essay I will discuss why the school should keep the field trip program even with the budget cuts. First reason is that the trips are not actually that expensive, most of the cost is the bus and we could carpool with parents like the music department does. Second reason, and I think this is the strongest one, is that alot of students at our school have never been to the museum downtown, including me until last year, and you cant really understand art from just pictures in a textbook. I know the counter argument is that money should go to new computers instead. But the computers get replaced every 4 years anyway and the trips are what students actually remember. I asked 30 students in my grade and 27 said the trips was the best part of last year. In conclusion the trips should stay because of learning but also because of the memories.",
  },
  {
    id: "hum-student-02",
    genre: "student-essay",
    text: "The book Animal Farm is about how power corrupts. My initial impression when we started reading it was that it was just going to be a boring book about farm animals, honestly, because I read the back cover and it said it was about pigs who take over a farm. I was wrong about that. The pigs are actually the russians. Snowball gets chased away which is like what happened with Trotsky, we learned about him in history class last unit so it was pretty cool to recognize it. The most shocking part for me was Boxer being sent to the glue factory after he worked so hard his whole life, it made me actually angry, I dont think any book has done that to me before. I would recommend this book to anyone who thinks they dont like old books.",
  },
  {
    id: "hum-student-03",
    genre: "student-lab",
    text: "Our experiment did not really work but I think we know why now. We were supposed to measure how fast the ice melted with different salt amounts but we put the bowls too close to the window and the sun came out at 11:40 which heated up bowl 3 more then the others. This means our data for the third trial is wrong and we marked it in the table with a star. The first two trials did show what we expected, more salt = faster melting, but only by a few minutes each time. Also we forgot to take the temperature of the room until the end so we only have one reading for the whole experiment which was a mistake. Next time we would put the bowls somewhere with no sun and check the thermometer every 10 minutes like the rubric actually said.",
  },
  {
    id: "hum-student-04",
    genre: "student-essay",
    text: "Dear Mrs. Chen, I am writing this reflection about the group project because I want to be honest about how it went. It went badly for the first week. I took over too much and did the whole slide deck by myself without asking, which was not fair to Marcos and Aaliyah, because the point of the project was working together and I basically made them watch. Then the feedback you gave us made me realize why the rubric says what it says about participation. The second week we divided it up properly and it went much better, and honestly the slides Marcos made were better then mine, his had the chart that made the numbers make sense. I learned that I have a habit of doing everything myself when im stressed and that this hurts the group even when I think im helping.",
  },

  // ---- reviews, opinionated, uneven ----
  {
    id: "hum-review-01",
    genre: "review",
    text: "Two stars and I feel bad about it because the owner is lovely. Genuinely. Asked about my day, remembered my name on the second visit, told me a whole story about the mural. The coffee though. I've given it four chances, which is generous, and it's consistently sour in a way that isn't a style, it's a problem with the grind or the temp or something upstream. The pastries are from the bakery on 9th and they're excellent, so go for those. The vibe is great, the wifi is great, the bathrooms are immaculate. But a coffee shop where the coffee is the weakest item is a hard thing to keep paying for. Owner, if you read this: I'm rooting for you, please recalibrate.",
  },
  {
    id: "hum-review-02",
    genre: "review",
    text: "We stayed 6 nights. Positives: location is absurd, you walk out the door and you're basically in the old town; breakfast included and it was real food not sad hotel croissants; the front desk staff (both of them, the sisters) are the nicest people we met in the whole country. Negatives, and I want to be balanced here: the room smelled faintly of cigarettes for the first two days, the shower drained so slowly that by the end of a shower you're standing in a puddle, and the walls are thin enough that we heard our neighbor's entire alarm-clock saga every morning at 6. Would we stay again? Probably, honestly, for the price and the location. Would we bring earplugs? Absolutely.",
  },
  {
    id: "hum-review-03",
    genre: "review",
    text: "I don't write reviews but this dishwasher deserves one. 14 months in: it cleans fine, I guess. It's a dishwasher. However, and this is why I'm here at 11pm writing this, the little soap dispenser door has a spring mechanism designed by someone who hates humanity. It jams. It jams every single time. You think it's closed, it's not closed. There's a trick to it that I've now mastered, a little wiggle and a prayer, and my wife cannot do the trick, so I am the household dishwasher-door shaman now, appointed by forces beyond my control. Five stars for cleaning. The spring door gets its own review circle of hell.",
  },
  {
    id: "hum-review-04",
    genre: "review",
    text: "Went on a Tuesday. Half the menu was off, which the waiter told us about upfront, so points for honesty, but it does change the experience when the two things you came for are gone. We had the gnocchi, which was genuinely excellent, and the bean thing whose name I've forgotten, which was fine but tasted like it was missing a decision. Salt? The room was so dark we used phone flashlights to read the menu, which the waiter seemed embarrassed about. Dessert, some olive oil cake thing, was the best thing we ate all week anywhere, including the fancy place we went Thursday. So, a mixed bag. 3 stars feels right, could argue 4 for the cake alone.",
  },

  // ---- technical/professional human notes ----
  {
    id: "hum-tech-01",
    genre: "technical-note",
    text: "Root cause, finally. The cache was being invalidated by the metrics collector, not the deploy pipeline, which is why the deploy logs looked clean every time it happened. The collector writes a timestamp file into the shared config dir every 30s; the cache layer watches that dir and treats ANY change as a flush signal. This has been true since 2022. Nobody connected the two because the flush doesn't log, it just silently drops warm entries, so the symptom is a latency graph with a slow sawtooth instead of a spike. Fix is one line (exclude the metrics subdir from the watcher) but the review will take a while because touching the cache layer requires two approvals and a sacrifice. I'll open the PR tomorrow with the graph attached.",
  },
  {
    id: "hum-tech-02",
    genre: "technical-note",
    text: "Migration notes so nobody repeats my morning. 1) The old table has duplicate rows for user ids ending in 00 — do NOT dedupe by user id alone, check the created_at, the earlier row is the real one in every case I sampled (30 rows). 2) The downtime estimate in the doc (20 min) assumes the index rebuild finishes; on staging with the same row count it took 74 min, so either budget 90 min or do the index after the cutover. 3) Whoever named the column 'active_flag2' — I know why you did it, I found the email thread from 2019 — but it's now 'active_flag3' in my branch and I refuse to explain that in the changelog. Good luck.",
  },
  {
    id: "hum-tech-03",
    genre: "technical-forum",
    text: "Answering my own question in case anyone lands here from search. The short version: no, you can't pass the context through the wrapper, and the wrapper is load-bearing. What worked was ditching the wrapper entirely and calling the underlying client with the raw options object — the wrapper was silently rewriting the timeout field, which is why every retry strategy we tried behaved like it was on drugs. Found it by accident when a colleague bypassed the wrapper for an unrelated reason and suddenly the timeouts worked. 4 hours of my life. The maintainer knows; there's a GitHub issue from March sitting unaddressed with 40+ thumbs up. Upvote it.",
  },
  {
    id: "hum-tech-04",
    genre: "work-standup",
    text: "Yesterday: finished the export bug (the encoding one, not the permissions one, that's still open). Started reviewing the API docs PR but it's 900 lines and most of it is whitespace so I'm going to ask for a rebase. Blocked: still waiting on the staging credentials, day 3, I pinged the channel again. Today: docs review, then I want to take a real run at the permissions bug because I have a theory it's the middleware order, not the policy itself. Notes: I'm out Friday, and someone should water the plant by the window, it's visibly suffering and it's become a morale issue for the whole floor.",
  },

  // ---- human blog/list writing ----
  {
    id: "hum-blog-01",
    genre: "blog",
    text: "Things I believed about running that turned out to be nonsense, a list that will annoy some of you.\n\n1. You need good shoes. I ran my first year in $30 shoes and my knees are fine. I now own $160 shoes and they are better, but the relationship is comfort, not injury.\n\n2. Music helps. For me, personally, music is worse. It makes me run at the tempo of the song. I figured this out embarrassingly late.\n\n3. You should stretch before. No idea where I got this. Every physio I've asked says the opposite and my own experience agrees.\n\n4. Running gets easier. It's been six years. It has never once gotten easier. You just go further while it's hard.",
  },
  {
    id: "hum-blog-02",
    genre: "blog",
    text: "I want to defend the comma splice for a second, even though every editor I've worked with is now reaching for their red pen. Sometimes two thoughts belong in one breath. Sometimes a full stop is a door slamming on something that should be a doorway. 'I came home, the house was empty.' A semicolon there would look like the writer was showing off, a full stop would make it two facts instead of one feeling. Look, I'm not saying write like this in your dissertation. I'm saying the people who taught you the rule were teaching you a convention, conventions have a pulse, and this one is still breathing.",
  },
  {
    id: "hum-blog-03",
    genre: "blog",
    text: "Six months ago our team went four-day weeks and I have a report. The honest one, not the LinkedIn one. Productivity: same, roughly, though the last hour of Thursday is now a write-off, which is fine because on paper it doesn't exist. Mistakes: fewer, weirdly, we think because code review happens with fresher eyes. Morale: high, suspiciously high, the kind of number that makes me want to audit it. What actually surprised me: Wednesday nights changed. Knowing the week is shorter changed how people treat the middle of it. Nobody works later on Wednesday anymore. Before, Wednesday was the day someone always stayed until 8. I don't fully understand that part yet but it's real.",
  },

  // ---- short-ish human texts (the detector must stay quiet, not guess wildly) ----
  {
    id: "hum-short-01",
    genre: "message",
    text: "totally forgot about the thing tomorrow, is it 10 or 10:30? also do I need to bring anything, last time I showed up empty handed and your mom gave me the look",
  },
  {
    id: "hum-short-02",
    genre: "message",
    text: "The printer is doing the thing again where it says paper jam and there is no jam. I opened every door. There's no paper anywhere it shouldn't be. I turned it off and on. It works now. I hate that it works now.",
  },
  {
    id: "hum-short-03",
    genre: "message",
    text: "back from the dentist. no cavities but he lectured me about the flossing again, like sir, I am 34, we both know how this conversation ends",
  },
  {
    id: "hum-short-04",
    genre: "note",
    text: "Reminders for next week: call about the gutters (the number is on the fridge, under the magnet), return the ladder to Paul, and DO NOT buy the cheap coffee again, past me bought it to save money and it was false economy, present me suffered.",
  },
];
