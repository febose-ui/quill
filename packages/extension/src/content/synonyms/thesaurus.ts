// The offline thesaurus behind double-click synonyms (Grammarly's free
// double-click feature, local and instant — no AI round-trip).
//
// Curated headwords only: entries writers actually reach for. Each group is
// ordered best-first; the popup caps what it shows. Replacement preserves the
// clicked word's capitalisation, and inflected lookups (running, walked,
// ideas) map the same inflection onto each synonym.

export type Pos = "verb" | "noun" | "adj" | "adv";
export type SynonymGroup = { pos: Pos; words: string[] };

export const THESAURUS: Record<string, SynonymGroup[]> = {
  // ---------------------------------------------------------------- verbs
  make: [{ pos: "verb", words: ["create", "build", "produce", "craft", "form", "assemble"] }],
  get: [{ pos: "verb", words: ["obtain", "receive", "acquire", "fetch", "earn", "land"] }],
  give: [{ pos: "verb", words: ["offer", "provide", "hand", "present", "grant", "supply"] }],
  take: [{ pos: "verb", words: ["grab", "seize", "capture", "accept", "collect", "claim"] }],
  show: [{ pos: "verb", words: ["display", "reveal", "demonstrate", "present", "exhibit", "prove"] }],
  help: [
    { pos: "verb", words: ["assist", "support", "aid", "guide", "back", "serve"] },
    { pos: "noun", words: ["assistance", "aid", "support", "backing", "hand", "lifeline"] },
  ],
  start: [{ pos: "verb", words: ["begin", "launch", "initiate", "open", "kick off", "set up"] }],
  stop: [{ pos: "verb", words: ["halt", "cease", "end", "pause", "quit", "shut down"] }],
  use: [{ pos: "verb", words: ["employ", "apply", "utilise", "operate", "draw on", "rely on"] }],
  need: [{ pos: "verb", words: ["require", "want", "must have", "call for", "demand"] }],
  want: [{ pos: "verb", words: ["wish", "desire", "crave", "fancy", "long for", "hope for"] }],
  think: [{ pos: "verb", words: ["believe", "reckon", "consider", "suppose", "judge", "reflect"] }],
  say: [{ pos: "verb", words: ["state", "mention", "declare", "note", "remark", "express"] }],
  tell: [{ pos: "verb", words: ["inform", "notify", "let know", "advise", "reveal to", "report to"] }],
  ask: [{ pos: "verb", words: ["request", "inquire", "query", "enquire", "pose", "consult"] }],
  look: [{ pos: "verb", words: ["glance", "gaze", "stare", "peek", "examine", "watch"] }],
  see: [{ pos: "verb", words: ["spot", "notice", "observe", "view", "witness", "catch sight of"] }],
  find: [{ pos: "verb", words: ["discover", "locate", "uncover", "detect", "come across", "identify"] }],
  understand: [{ pos: "verb", words: ["comprehend", "grasp", "follow", "get", "make sense of", "fathom"] }],
  learn: [{ pos: "verb", words: ["study", "pick up", "master", "absorb", "digest", "take in"] }],
  teach: [{ pos: "verb", words: ["instruct", "train", "educate", "coach", "guide", "school"] }],
  build: [{ pos: "verb", words: ["construct", "assemble", "erect", "put up", "craft", "develop"] }],
  create: [{ pos: "verb", words: ["make", "produce", "invent", "craft", "design", "originate"] }],
  break: [{ pos: "verb", words: ["shatter", "smash", "crack", "fracture", "snap", "rupture"] }],
  fix: [{ pos: "verb", words: ["repair", "mend", "restore", "patch", "correct", "resolve"] }],
  improve: [{ pos: "verb", words: ["enhance", "refine", "better", "upgrade", "polish", "sharpen"] }],
  change: [
    { pos: "verb", words: ["alter", "modify", "adjust", "revise", "transform", "adapt"] },
    { pos: "noun", words: ["shift", "alteration", "adjustment", "transformation", "revision", "shake-up"] },
  ],
  grow: [{ pos: "verb", words: ["develop", "expand", "increase", "flourish", "thrive", "mature"] }],
  choose: [{ pos: "verb", words: ["select", "pick", "opt for", "decide on", "settle on", "favour"] }],
  decide: [{ pos: "verb", words: ["determine", "resolve", "conclude", "settle", "commit", "elect"] }],
  plan: [
    { pos: "verb", words: ["organise", "arrange", "map out", "prepare", "devise", "plot"] },
    { pos: "noun", words: ["scheme", "strategy", "blueprint", "roadmap", "outline", "game plan"] },
  ],
  try: [{ pos: "verb", words: ["attempt", "endeavour", "strive", "have a go", "aim", "test"] }],
  work: [
    { pos: "verb", words: ["labour", "toil", "operate", "function", "run", "perform"] },
    { pos: "noun", words: ["effort", "output", "craft", "handiwork", "graft", "slog"] },
  ],
  run: [{ pos: "verb", words: ["sprint", "jog", "race", "dash", "bolt", "tear"] }],
  walk: [{ pos: "verb", words: ["stroll", "stride", "wander", "amble", "march", "pace"] }],
  move: [{ pos: "verb", words: ["shift", "relocate", "budge", "transfer", "slide", "transport"] }],
  finish: [{ pos: "verb", words: ["complete", "wrap up", "conclude", "finalise", "end", "polish off"] }],
  agree: [{ pos: "verb", words: ["concur", "consent", "approve", "accept", "go along with", "back"] }],
  prevent: [{ pos: "verb", words: ["stop", "avert", "forestall", "deter", "block", "ward off"] }],
  cause: [{ pos: "verb", words: ["trigger", "bring about", "lead to", "produce", "provoke", "spark"] }],
  solve: [{ pos: "verb", words: ["resolve", "settle", "work out", "unravel", "fix", "untangle"] }],
  explain: [{ pos: "verb", words: ["clarify", "describe", "illustrate", "spell out", "walk through", "unpick"] }],
  describe: [{ pos: "verb", words: ["depict", "portray", "characterise", "outline", "sketch", "convey"] }],
  suggest: [{ pos: "verb", words: ["propose", "recommend", "put forward", "advocate", "hint", "float"] }],
  believe: [{ pos: "verb", words: ["trust", "accept", "be convinced", "hold", "credit", "presume"] }],
  feel: [{ pos: "verb", words: ["sense", "perceive", "experience", "sense of", "intuit", "touch"] }],
  avoid: [{ pos: "verb", words: ["evade", "sidestep", "dodge", "shun", "skirt", "shy away from"] }],
  reduce: [{ pos: "verb", words: ["lower", "cut", "shrink", "curtail", "slash", "scale back"] }],
  increase: [{ pos: "verb", words: ["raise", "boost", "grow", "expand", "amplify", "step up"] }],
  add: [{ pos: "verb", words: ["append", "attach", "include", "insert", "tack on", "slip in"] }],
  remove: [{ pos: "verb", words: ["delete", "take out", "strip", "eliminate", "discard", "clear"] }],
  keep: [{ pos: "verb", words: ["hold", "retain", "preserve", "maintain", "store", "hang on to"] }],
  send: [{ pos: "verb", words: ["dispatch", "post", "transmit", "forward", "ship", "fire off"] }],
  return: [{ pos: "verb", words: ["come back", "go back", "restore", "repay", "hand back", "revisit"] }],
  continue: [{ pos: "verb", words: ["carry on", "persist", "proceed", "keep going", "press on", "resume"] }],
  begin: [{ pos: "verb", words: ["start", "launch", "open", "initiate", "embark on", "set out"] }],
  watch: [{ pos: "verb", words: ["observe", "view", "monitor", "keep an eye on", "follow", "track"] }],
  listen: [{ pos: "verb", words: ["hear", "heed", "pay attention", "tune in", "attend", "eavesdrop"] }],
  read: [{ pos: "verb", words: ["peruse", "study", "scan", "skim", "devour", "pore over"] }],
  write: [{ pos: "verb", words: ["compose", "pen", "draft", "author", "jot", "scribble"] }],
  travel: [{ pos: "verb", words: ["journey", "roam", "tour", "voyage", "trek", "globe-trot"] }],
  arrive: [{ pos: "verb", words: ["reach", "show up", "land", "get in", "turn up", "make it"] }],
  leave: [{ pos: "verb", words: ["depart", "exit", "go", "withdraw", "pull out", "set off"] }],
  open: [{ pos: "verb", words: ["unveil", "unlock", "launch", "flip open", "start", "inaugurate"] }],
  close: [{ pos: "verb", words: ["shut", "seal", "end", "conclude", "wrap up", "fold"] }],
  connect: [{ pos: "verb", words: ["link", "join", "attach", "hook up", "tie", "unite"] }],
  share: [{ pos: "verb", words: ["distribute", "split", "pass on", "divide", "spread", "circulate"] }],
  hide: [{ pos: "verb", words: ["conceal", "cover", "stash", "tuck away", "mask", "cloak"] }],
  reveal: [{ pos: "verb", words: ["expose", "disclose", "uncover", "unveil", "lay bare", "let slip"] }],
  support: [{ pos: "verb", words: ["back", "bolster", "uphold", "champion", "underpin", "stand by"] }],
  accept: [{ pos: "verb", words: ["take", "approve", "welcome", "embrace", "acknowledge", "sign off on"] }],
  refuse: [{ pos: "verb", words: ["decline", "reject", "turn down", "veto", "spurn", "pass on"] }],
  provide: [{ pos: "verb", words: ["supply", "furnish", "offer", "deliver", "give", "equip"] }],
  lead: [{ pos: "verb", words: ["guide", "head", "steer", "direct", "captain", "spearhead"] }],
  follow: [{ pos: "verb", words: ["trail", "shadow", "pursue", "keep up with", "obey", "tag along"] }],
  influence: [{ pos: "verb", words: ["shape", "sway", "affect", "steer", "impress upon", "colour"] }],
  develop: [{ pos: "verb", words: ["build", "evolve", "cultivate", "foster", "expand", "refine"] }],
  design: [{ pos: "verb", words: ["devise", "craft", "plan", "sketch", "model", "engineer"] }],
  test: [{ pos: "verb", words: ["try out", "check", "probe", "trial", "assess", "evaluate"] }],
  measure: [{ pos: "verb", words: ["gauge", "quantify", "assess", "weigh", "size up", "calibrate"] }],
  discover: [{ pos: "verb", words: ["find", "uncover", "detect", "stumble upon", "unearth", "locate"] }],
  imagine: [{ pos: "verb", words: ["envisage", "picture", "conceive", "visualise", "dream up", "fantasise"] }],
  remember: [{ pos: "verb", words: ["recall", "recollect", "keep in mind", "retain", "memorise", "think back"] }],
  forget: [{ pos: "verb", words: ["overlook", "omit", "drop", "leave behind", "mislay", "blank on"] }],
  notice: [{ pos: "verb", words: ["spot", "observe", "catch", "register", "detect", "become aware of"] }],
  succeed: [{ pos: "verb", words: ["prevail", "triumph", "flourish", "make it", "come through", "win out"] }],
  fail: [{ pos: "verb", words: ["fall short", "flop", "founder", "miss the mark", "come up short", "break down"] }],
  win: [{ pos: "verb", words: ["triumph", "prevail", "carry off", "clinch", "land", "secure"] }],
  lose: [{ pos: "verb", words: ["misplace", "mislay", "drop", "forfeit", "be beaten", "shed"] }],
  pay: [{ pos: "verb", words: ["settle", "hand over", "remunerate", "compensate", "shell out", "cough up"] }],
  save: [{ pos: "verb", words: ["rescue", "preserve", "store", "salvage", "set aside", "spare"] }],
  waste: [{ pos: "verb", words: ["squander", "burn through", "fritter", "throw away", "misspend", "dissipate"] }],

  // ---------------------------------------------------------------- adjectives
  good: [{ pos: "adj", words: ["fine", "solid", "great", "excellent", "decent", "strong"] }],
  great: [{ pos: "adj", words: ["excellent", "superb", "outstanding", "wonderful", "remarkable", "terrific"] }],
  bad: [{ pos: "adj", words: ["poor", "weak", "lousy", "substandard", "awful", "shoddy"] }],
  awful: [{ pos: "adj", words: ["dreadful", "terrible", "appalling", "atrocious", "abysmal", "grim"] }],
  nice: [{ pos: "adj", words: ["pleasant", "lovely", "kind", "agreeable", "charming", "gracious"] }],
  kind: [{ pos: "adj", words: ["caring", "warm", "considerate", "thoughtful", "generous", "gentle"] }],
  happy: [{ pos: "adj", words: ["cheerful", "glad", "joyful", "content", "delighted", "elated"] }],
  sad: [{ pos: "adj", words: ["unhappy", "down", "gloomy", "sorrowful", "dejected", "downcast"] }],
  angry: [{ pos: "adj", words: ["mad", "furious", "irritated", "livid", "cross", "incensed"] }],
  calm: [{ pos: "adj", words: ["composed", "serene", "relaxed", "unruffled", "cool-headed", "peaceful"] }],
  excited: [{ pos: "adj", words: ["thrilled", "eager", "delighted", "animated", "pumped", "buzzing"] }],
  tired: [{ pos: "adj", words: ["exhausted", "weary", "drained", "sleepy", "worn out", "spent"] }],
  strong: [{ pos: "adj", words: ["powerful", "sturdy", "robust", "mighty", "hardy", "solid"] }],
  weak: [{ pos: "adj", words: ["frail", "feeble", "flimsy", "fragile", "faint", "flabby"] }],
  fast: [{ pos: "adj", words: ["quick", "rapid", "swift", "speedy", "brisk", "nimble"] }],
  quick: [{ pos: "adj", words: ["swift", "rapid", "prompt", "brisk", "snappy", "fleet"] }],
  slow: [{ pos: "adj", words: ["unhurried", "gradual", "leisurely", "sluggish", "plodding", "lagging"] }],
  big: [{ pos: "adj", words: ["large", "sizeable", "substantial", "hefty", "spacious", "bulky"] }],
  small: [{ pos: "adj", words: ["tiny", "little", "compact", "modest", "miniature", "petite"] }],
  tiny: [{ pos: "adj", words: ["miniature", "minute", "microscopic", "wee", "itty-bitty", "puny"] }],
  long: [{ pos: "adj", words: ["extended", "lengthy", "prolonged", "stretched", "drawn-out", "elongated"] }],
  short: [{ pos: "adj", words: ["brief", "concise", "compact", "little", "curt", "abbreviated"] }],
  hard: [{ pos: "adj", words: ["difficult", "tough", "strenuous", "arduous", "demanding", "challenging"] }],
  easy: [{ pos: "adj", words: ["simple", "straightforward", "effortless", "painless", "smooth", "uncomplicated"] }],
  difficult: [{ pos: "adj", words: ["hard", "tricky", "demanding", "challenging", "tough", "knotty"] }],
  simple: [{ pos: "adj", words: ["plain", "basic", "uncomplicated", "elementary", "no-frills", "minimal"] }],
  complex: [{ pos: "adj", words: ["complicated", "intricate", "involved", "elaborate", "convoluted", "layered"] }],
  clear: [{ pos: "adj", words: ["obvious", "evident", "plain", "apparent", "lucid", "unmistakable"] }],
  confusing: [{ pos: "adj", words: ["baffling", "puzzling", "muddled", "bewildering", "hazy", "unclear"] }],
  important: [{ pos: "adj", words: ["crucial", "essential", "vital", "significant", "key", "critical"] }],
  essential: [{ pos: "adj", words: ["vital", "crucial", "necessary", "indispensable", "key", "core"] }],
  new: [{ pos: "adj", words: ["fresh", "recent", "novel", "modern", "brand-new", "current"] }],
  old: [{ pos: "adj", words: ["aged", "ancient", "dated", "antique", "long-standing", "former"] }],
  clean: [{ pos: "adj", words: ["spotless", "tidy", "pristine", "immaculate", "neat", "sparkling"] }],
  dirty: [{ pos: "adj", words: ["grimy", "mucky", "filthy", "soiled", "grubby", "muddy"] }],
  beautiful: [{ pos: "adj", words: ["gorgeous", "stunning", "lovely", "elegant", "breathtaking", "exquisite"] }],
  bright: [{ pos: "adj", words: ["luminous", "radiant", "brilliant", "gleaming", "vivid", "sunny"] }],
  dark: [{ pos: "adj", words: ["dim", "shadowy", "murky", "gloomy", "unlit", "pitch-black"] }],
  loud: [{ pos: "adj", words: ["noisy", "blaring", "deafening", "thunderous", "ear-splitting", "raucous"] }],
  quiet: [{ pos: "adj", words: ["silent", "hushed", "still", "noiseless", "muted", "peaceful"] }],
  expensive: [{ pos: "adj", words: ["costly", "pricey", "premium", "steep", "high-end", "exorbitant"] }],
  cheap: [{ pos: "adj", words: ["inexpensive", "affordable", "budget", "low-cost", "economical", "cut-price"] }],
  useful: [{ pos: "adj", words: ["helpful", "handy", "practical", "valuable", "functional", "worthwhile"] }],
  safe: [{ pos: "adj", words: ["secure", "protected", "risk-free", "harmless", "out of danger", "sheltered"] }],
  dangerous: [{ pos: "adj", words: ["hazardous", "risky", "perilous", "unsafe", "treacherous", "precarious"] }],
  brave: [{ pos: "adj", words: ["courageous", "bold", "fearless", "valiant", "daring", "gutsy"] }],
  friendly: [{ pos: "adj", words: ["warm", "welcoming", "amiable", "cordial", "genial", "neighbourly"] }],
  polite: [{ pos: "adj", words: ["courteous", "well-mannered", "gracious", "respectful", "civil", "considerate"] }],
  honest: [{ pos: "adj", words: ["truthful", "sincere", "candid", "forthright", "straight", "frank"] }],
  smart: [{ pos: "adj", words: ["clever", "intelligent", "sharp", "bright", "quick-witted", "astute"] }],
  clever: [{ pos: "adj", words: ["smart", "ingenious", "resourceful", "quick-witted", "shrewd", "inventive"] }],
  wise: [{ pos: "adj", words: ["sage", "prudent", "judicious", "insightful", "sensible", "seasoned"] }],
  strange: [{ pos: "adj", words: ["odd", "peculiar", "unusual", "bizarre", "weird", "curious"] }],
  common: [{ pos: "adj", words: ["ordinary", "widespread", "everyday", "prevalent", "usual", "run-of-the-mill"] }],
  special: [{ pos: "adj", words: ["unique", "distinctive", "exceptional", "extraordinary", "one-of-a-kind", "rare"] }],
  perfect: [{ pos: "adj", words: ["flawless", "impeccable", "ideal", "spot-on", "faultless", "seamless"] }],
  broken: [{ pos: "adj", words: ["shattered", "damaged", "faulty", "cracked", "on the fritz", "defunct"] }],
  busy: [{ pos: "adj", words: ["occupied", "swamped", "tied up", "hectic", "overloaded", "snowed under"] }],
  empty: [{ pos: "adj", words: ["bare", "vacant", "hollow", "blank", "void", "unfilled"] }],
  full: [{ pos: "adj", words: ["packed", "crowded", "filled", "brimming", "loaded", "bursting"] }],
  famous: [{ pos: "adj", words: ["renowned", "celebrated", "well-known", "legendary", "iconic", "notable"] }],
  popular: [{ pos: "adj", words: ["well-liked", "in demand", "trendy", "sought-after", "beloved", "hot"] }],
  interesting: [{ pos: "adj", words: ["fascinating", "compelling", "engaging", "intriguing", "absorbing", "gripping"] }],
  boring: [{ pos: "adj", words: ["dull", "tedious", "monotonous", "mind-numbing", "ho-hum", "sleep-inducing"] }],
  funny: [{ pos: "adj", words: ["amusing", "hilarious", "comical", "witty", "entertaining", "humorous"] }],
  serious: [{ pos: "adj", words: ["grave", "earnest", "solemn", "weighty", "no laughing matter", "sober"] }],
  wrong: [{ pos: "adj", words: ["incorrect", "mistaken", "erroneous", "off base", "faulty", "wide of the mark"] }],
  right: [{ pos: "adj", words: ["correct", "accurate", "proper", "fitting", "sound", "spot-on"] }],
  sure: [{ pos: "adj", words: ["certain", "confident", "positive", "convinced", "definite", "assured"] }],

  // ---------------------------------------------------------------- adverbs
  very: [{ pos: "adv", words: ["really", "truly", "extremely", "highly", "deeply", "utterly"] }],
  really: [{ pos: "adv", words: ["truly", "genuinely", "very", "actually", "indeed", "honestly"] }],
  extremely: [{ pos: "adv", words: ["exceptionally", "incredibly", "immensely", "exceedingly", "extraordinarily", "wildly"] }],
  quite: [{ pos: "adv", words: ["rather", "fairly", "somewhat", "pretty", "reasonably", "moderately"] }],
  completely: [{ pos: "adv", words: ["entirely", "totally", "utterly", "fully", "absolutely", "thoroughly"] }],
  quickly: [{ pos: "adv", words: ["rapidly", "swiftly", "speedily", "briskly", "fast", "post-haste"] }],
  slowly: [{ pos: "adv", words: ["gradually", "unhurriedly", "leisurely", "gently", "at a snail's pace", "steadily"] }],
  carefully: [{ pos: "adv", words: ["cautiously", "meticulously", "thoughtfully", "attentively", "gingerly", "deliberately"] }],
  easily: [{ pos: "adv", words: ["effortlessly", "smoothly", "readily", "with ease", "comfortably", "handily"] }],
  always: [{ pos: "adv", words: ["invariably", "consistently", "every time", "without exception", "perpetually", "forever"] }],
  never: [{ pos: "adv", words: ["not once", "at no point", "not ever", "under no circumstances", "nowise", "not at all"] }],
  often: [{ pos: "adv", words: ["frequently", "regularly", "commonly", "time and again", "again and again", "habitually"] }],
  sometimes: [{ pos: "adv", words: ["occasionally", "at times", "now and then", "every so often", "intermittently", "on occasion"] }],
  usually: [{ pos: "adv", words: ["typically", "generally", "normally", "as a rule", "most of the time", "ordinarily"] }],
  immediately: [{ pos: "adv", words: ["instantly", "at once", "right away", "straightaway", "without delay", "pronto"] }],
  finally: [{ pos: "adv", words: ["eventually", "at last", "in the end", "ultimately", "after all that", "at long last"] }],
  suddenly: [{ pos: "adv", words: ["abruptly", "unexpectedly", "all at once", "out of nowhere", "swiftly", "in a flash"] }],
  clearly: [{ pos: "adv", words: ["obviously", "evidently", "plainly", "unmistakably", "without doubt", "patently"] }],
  especially: [{ pos: "adv", words: ["particularly", "notably", "specifically", "above all", "chiefly", "principally"] }],
  luckily: [{ pos: "adv", words: ["fortunately", "thankfully", "as luck would have it", "happily", "by good fortune", "providentially"] }],
  unfortunately: [{ pos: "adv", words: ["sadly", "regrettably", "alas", "unhappily", "regretfully", "worse luck"] }],
  exactly: [{ pos: "adv", words: ["precisely", "specifically", "to the letter", "just", "veritably", "spot on"] }],
  briefly: [{ pos: "adv", words: ["shortly", "concisely", "in a nutshell", "in short", "quickly", "in brief"] }],
  strongly: [{ pos: "adv", words: ["firmly", "powerfully", "forcefully", "staunchly", "resolutely", "emphatically"] }],
  badly: [{ pos: "adv", words: ["poorly", "terribly", "awfully", "severely", "gravely", "shoddily"] }],

  // ---------------------------------------------------------------- nouns
  problem: [{ pos: "noun", words: ["issue", "challenge", "difficulty", "trouble", "snag", "stumbling block"] }],
  issue: [{ pos: "noun", words: ["matter", "concern", "problem", "question", "subject", "bone of contention"] }],
  solution: [{ pos: "noun", words: ["answer", "remedy", "fix", "way out", "resolution", "cure"] }],
  answer: [{ pos: "noun", words: ["reply", "response", "solution", "explanation", "rejoinder", "comeback"] }],
  idea: [{ pos: "noun", words: ["thought", "notion", "concept", "brainwave", "brainstorm", "inkling"] }],
  thought: [{ pos: "noun", words: ["idea", "notion", "reflection", "consideration", "impression", "conception"] }],
  opinion: [{ pos: "noun", words: ["view", "belief", "take", "stance", "perspective", "point of view"] }],
  goal: [{ pos: "noun", words: ["objective", "aim", "target", "ambition", "endgame", "aspiration"] }],
  reason: [{ pos: "noun", words: ["cause", "grounds", "justification", "rationale", "motive", "basis"] }],
  result: [{ pos: "noun", words: ["outcome", "consequence", "effect", "upshot", "end result", "product"] }],
  effect: [{ pos: "noun", words: ["impact", "consequence", "outcome", "result", "impression", "footprint"] }],
  difference: [{ pos: "noun", words: ["distinction", "contrast", "disparity", "variance", "gap", "dissimilarity"] }],
  example: [{ pos: "noun", words: ["instance", "case", "sample", "illustration", "specimen", "exemplar"] }],
  method: [{ pos: "noun", words: ["approach", "technique", "procedure", "way", "process", "system"] }],
  way: [{ pos: "noun", words: ["route", "path", "method", "manner", "means", "course"] }],
  process: [{ pos: "noun", words: ["procedure", "workflow", "method", "routine", "operation", "drill"] }],
  system: [{ pos: "noun", words: ["network", "framework", "structure", "setup", "arrangement", "scheme"] }],
  part: [{ pos: "noun", words: ["portion", "section", "piece", "segment", "component", "chunk"] }],
  group: [{ pos: "noun", words: ["cluster", "bunch", "set", "collection", "gathering", "band"] }],
  team: [{ pos: "noun", words: ["crew", "squad", "group", "staff", "line-up", "band"] }],
  person: [{ pos: "noun", words: ["individual", "someone", "soul", "human", "character", "figure"] }],
  job: [{ pos: "noun", words: ["role", "position", "post", "occupation", "gig", "appointment"] }],
  task: [{ pos: "noun", words: ["job", "assignment", "chore", "duty", "errand", "undertaking"] }],
  project: [{ pos: "noun", words: ["venture", "undertaking", "assignment", "scheme", "endeavour", "programme"] }],
  meeting: [{ pos: "noun", words: ["gathering", "session", "assembly", "huddle", "get-together", "conference"] }],
  conversation: [{ pos: "noun", words: ["discussion", "chat", "dialogue", "talk", "exchange", "parley"] }],
  question: [{ pos: "noun", words: ["query", "enquiry", "inquiry", "ask", "point", "poser"] }],
  mistake: [{ pos: "noun", words: ["error", "slip", "blunder", "oversight", "miss", "howler"] }],
  success: [{ pos: "noun", words: ["achievement", "triumph", "win", "accomplishment", "victory", "breakthrough"] }],
  failure: [{ pos: "noun", words: ["collapse", "flop", "defeat", "let-down", "shortfall", "bust"] }],
  challenge: [{ pos: "noun", words: ["difficulty", "obstacle", "test", "hurdle", "trial", "uphill battle"] }],
  opportunity: [{ pos: "noun", words: ["chance", "opening", "possibility", "prospect", "window", "shot"] }],
  risk: [{ pos: "noun", words: ["danger", "hazard", "threat", "exposure", "peril", "gamble"] }],
  fear: [{ pos: "noun", words: ["dread", "anxiety", "worry", "panic", "fright", "unease"] }],
  hope: [{ pos: "noun", words: ["optimism", "aspiration", "expectation", "wish", "dream", "promise"] }],
  feeling: [{ pos: "noun", words: ["emotion", "sentiment", "mood", "sensation", "impression", "vibe"] }],
  knowledge: [{ pos: "noun", words: ["understanding", "expertise", "insight", "know-how", "grasp", "command"] }],
  information: [{ pos: "noun", words: ["facts", "details", "data", "intelligence", "material", "particulars"] }],
  research: [{ pos: "noun", words: ["study", "investigation", "analysis", "inquiry", "fieldwork", "exploration"] }],
  study: [{ pos: "noun", words: ["analysis", "examination", "investigation", "review", "survey", "appraisal"] }],
  theory: [{ pos: "noun", words: ["hypothesis", "explanation", "proposition", "thesis", "notion", "conjecture"] }],
  money: [{ pos: "noun", words: ["cash", "funds", "capital", "currency", "finances", "dough"] }],
  cost: [{ pos: "noun", words: ["price", "expense", "charge", "outlay", "expenditure", "toll"] }],
  value: [{ pos: "noun", words: ["worth", "merit", "usefulness", "importance", "significance", "weight"] }],
  benefit: [{ pos: "noun", words: ["advantage", "gain", "upside", "perk", "plus", "payoff"] }],
  advantage: [{ pos: "noun", words: ["edge", "upper hand", "benefit", "lead", "plus", "leg up"] }],
  story: [{ pos: "noun", words: ["tale", "narrative", "account", "yarn", "chronicle", "saga"] }],
  message: [{ pos: "noun", words: ["note", "communication", "memo", "word", "dispatch", "missive"] }],
  detail: [{ pos: "noun", words: ["particular", "specific", "element", "fine point", "specifics", "nuance"] }],
  fact: [{ pos: "noun", words: ["truth", "reality", "certainty", "given", "actuality", "datum"] }],
  topic: [{ pos: "noun", words: ["subject", "theme", "matter", "issue", "focus", "angle"] }],
  beginning: [{ pos: "noun", words: ["start", "outset", "onset", "kick-off", "dawn", "genesis"] }],
  end: [{ pos: "noun", words: ["conclusion", "finish", "close", "finale", "terminus", "wrap-up"] }],
  middle: [{ pos: "noun", words: ["centre", "midpoint", "core", "heart", "midst", "waist"] }],
  place: [{ pos: "noun", words: ["location", "spot", "site", "setting", "venue", "position"] }],
  house: [{ pos: "noun", words: ["home", "residence", "dwelling", "abode", "place", "pad"] }],
  city: [{ pos: "noun", words: ["town", "metropolis", "municipality", "urban centre", "conurbation", "concrete jungle"] }],
  world: [{ pos: "noun", words: ["earth", "globe", "planet", "humanity", "civilisation", "wide world"] }],
  time: [{ pos: "noun", words: ["period", "moment", "spell", "stretch", "interval", "duration"] }],
  moment: [{ pos: "noun", words: ["instant", "second", "minute", "flash", "beat", "heartbeat"] }],
  day: [{ pos: "noun", words: ["date", "weekday", "spell", "stretch"] }],
  food: [{ pos: "noun", words: ["meal", "fare", "nourishment", "eats", "provisions", "sustenance"] }],
  trip: [{ pos: "noun", words: ["journey", "voyage", "excursion", "expedition", "outing", "jaunt"] }],
  gift: [{ pos: "noun", words: ["present", "offering", "token", "gesture", "handout", "souvenir"] }],
  child: [{ pos: "noun", words: ["youngster", "young one", "little one", "juvenile", "minor", "sprog"] }],
  friend: [{ pos: "noun", words: ["companion", "pal", "buddy", "mate", "confidant", "chum"] }],
  teacher: [{ pos: "noun", words: ["educator", "instructor", "tutor", "mentor", "coach", "schoolmaster"] }],
  student: [{ pos: "noun", words: ["pupil", "learner", "scholar", "apprentice", "understudy", "trainee"] }],
  boss: [{ pos: "noun", words: ["manager", "supervisor", "chief", "superior", "head", "higher-up"] }],
  customer: [{ pos: "noun", words: ["client", "patron", "buyer", "shopper", "consumer", "guest"] }],
  product: [{ pos: "noun", words: ["item", "goods", "offering", "article", "merchandise", "wares"] }],
  tool: [{ pos: "noun", words: ["implement", "instrument", "device", "utensil", "appliance", "gadget"] }],
  device: [{ pos: "noun", words: ["gadget", "appliance", "instrument", "machine", "contraption", "widget"] }],
  building: [{ pos: "noun", words: ["structure", "edifice", "construction", "premises", "block", "complex"] }],
  document: [{ pos: "noun", words: ["file", "paper", "record", "paperwork", "text", "write-up"] }],
  report: [{ pos: "noun", words: ["account", "summary", "write-up", "briefing", "statement", "paper"] }],
  article: [{ pos: "noun", words: ["piece", "write-up", "story", "essay", "feature", "item"] }],
  book: [{ pos: "noun", words: ["volume", "publication", "tome", "text", "work", "title"] }],
  word: [{ pos: "noun", words: ["term", "expression", "phrase", "name", "designation", "locution"] }],
  sentence: [{ pos: "noun", words: ["line", "statement", "clause", "phrase", "passage", "utterance"] }],
  title: [{ pos: "noun", words: ["name", "heading", "label", "caption", "header", "designation"] }],
  subject: [{ pos: "noun", words: ["topic", "theme", "matter", "field", "discipline", "area"] }],
  health: [{ pos: "noun", words: ["wellbeing", "wellness", "condition", "fitness", "constitution", "state"] }],
  war: [{ pos: "noun", words: ["conflict", "hostilities", "combat", "battle", "warfare", "struggle"] }],
  peace: [{ pos: "noun", words: ["calm", "harmony", "tranquility", "stability", "ceasefire", "quiet"] }],
  game: [{ pos: "noun", words: ["match", "contest", "round", "fixture", "bout", "play-off"] }],
  lesson: [{ pos: "noun", words: ["class", "session", "tutorial", "exercise", "unit", "seminar"] }],
  weather: [{ pos: "noun", words: ["conditions", "climate", "outlook", "elements", "forecast", "atmosphere"] }],
};

/** Word characters with an optional inner apostrophe (don't, o'clock). */
const WORD_RE = /^[A-Za-z][A-Za-z'’-]*$/;

const VOWELS = new Set("aeiou");

function isVowel(ch: string): boolean {
  return VOWELS.has(ch.toLowerCase());
}

/** True for a consonant-vowel-consonant ending that doubles in inflection (big -> bigger). */
function cvc(base: string): boolean {
  if (base.length < 3) return false;
  const last = base[base.length - 1];
  const mid = base[base.length - 2];
  const first = base[base.length - 3];
  return !isVowel(last) && isVowel(mid) && !isVowel(first) && !"wxy".includes(last);
}

/**
 * Apply the clicked word's inflection to a base synonym, so "running" offers
 * "sprinting" rather than "sprint". Deterministic string morphology — good
 * enough for a curated list of regular forms.
 */
export function matchForm(base: string, template: string): string {
  const t = template.toLowerCase();
  if (t === base.toLowerCase()) return base;
  const ends = (s: string) => t.endsWith(s);

  // Suffix engine with e-dropping ("large" -> larger/largest) and CVC
  // doubling ("big" -> bigger/biggest).
  const withSuffix = (suffix: "er" | "est" | "ed" | "ing"): string => {
    if (base.endsWith("e")) {
      // larger/largest/racing from large; raced from race.
      if (suffix === "ed") return `${base}d`;
      return `${base.slice(0, -1)}${suffix}`;
    }
    if (suffix !== "est" && cvc(base)) return `${base}${base[base.length - 1]}${suffix}`; // running
    return `${base}${suffix}`;
  };

  if (ends("est")) return withSuffix("est");
  if (ends("er")) return withSuffix("er");
  if (ends("ing")) return withSuffix("ing");
  if (ends("ed")) return withSuffix("ed");

  // Plurals: ideas -> notions; boxes -> crates (same -es rule after sibilants).
  if (ends("ies") && /[bcdfgjklmnpqrstvwxz]y$/.test(base)) return `${base.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)es$/.test(t) || ends("es")) {
    if (/(s|x|z|ch|sh)$/.test(base)) return `${base}es`;
    return `${base}s`;
  }
  if (ends("s")) return `${base}s`;

  return base;
}

/** Base form candidates for an inflected word, most likely first. */
function baseForms(word: string): string[] {
  const w = word.toLowerCase();
  const forms = [w];
  if (w.endsWith("ies") && w.length > 4) forms.push(`${w.slice(0, -3)}y`);
  if (w.endsWith("es") && w.length > 3) {
    forms.push(w.slice(0, -2));
    if (/(s|x|z|ch|sh)es$/.test(w)) forms.push(w.slice(0, -1));
  }
  if (w.endsWith("s") && w.length > 2 && !w.endsWith("ss")) forms.push(w.slice(0, -1));
  if (w.endsWith("ing") && w.length > 5) {
    const stem = w.slice(0, -3);
    // Doubled final consonant (running -> runn): try the undoubled stem first.
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) forms.push(stem.slice(0, -1));
    forms.push(stem, `${stem}e`);
  }
  if (w.endsWith("ed") && w.length > 4) {
    const stem = w.slice(0, -2);
    forms.push(stem, `${stem}e`);
  }
  if (w.endsWith("est") && w.length > 5) forms.push(w.slice(0, -3));
  if (w.endsWith("er") && w.length > 4) forms.push(w.slice(0, -2));
  return [...new Set(forms)];
}

/** Candidate replacement words, cased to match the clicked word. */
function caseMatch(synonym: string, clicked: string): string {
  if (clicked === clicked.toUpperCase() && clicked.length > 1) return synonym.toUpperCase();
  if (clicked[0] === clicked[0].toUpperCase()) return synonym[0].toUpperCase() + synonym.slice(1);
  return synonym;
}

export type SynonymHit = {
  /** The base headword that matched (for the popup header). */
  base: string;
  groups: { pos: Pos; words: string[] }[];
};

/** Look up a clicked word; null when it (or any base form) is not curated. */
export function lookupSynonyms(rawWord: string): SynonymHit | null {
  const word = rawWord.trim();
  if (!word || !WORD_RE.test(word)) return null;
  const groups = baseForms(word).map((form) => THESAURUS[form]).find(Boolean);
  if (!groups) return null;
  return { base: word.toLowerCase(), groups };
}

/** The full replacement list for a clicked word, capped and case-matched. */
export function synonymsFor(rawWord: string, cap = 8): string[] {
  const hit = lookupSynonyms(rawWord);
  if (!hit) return [];
  const template = rawWord.trim();
  const out: string[] = [];
  for (const g of hit.groups) {
    for (const w of g.words) {
      if (w.toLowerCase() === template.toLowerCase()) continue;
      const formed = caseMatch(matchForm(w, template), template);
      if (!out.includes(formed)) out.push(formed);
      if (out.length >= cap) return out;
    }
  }
  return out;
}
