// Deterministic rule set for the mock engine. Small, but every endpoint returns
// data in exactly the shapes defined by docs/CONTRACT.md.

/** FNV-1a 32-bit, hex. Contract: id = stable hash of start+end+original+first replacement. */
export function hashId(start, end, original, first) {
  const s = `${start}|${end}|${original}|${first ?? ""}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return "m" + h.toString(16).padStart(8, "0");
}

const SPELLING = {
  teh: "the", recieve: "receive", definately: "definitely", seperate: "separate", wierd: "weird",
  occured: "occurred", untill: "until", alot: "a lot", becuase: "because", accomodate: "accommodate",
  thier: "their", freind: "friend", goverment: "government", tommorow: "tomorrow", wich: "which",
  adress: "address", beleive: "believe", enviroment: "environment", neccessary: "necessary",
  writting: "writing", sentance: "sentence", grammer: "grammar", calender: "calendar", acheive: "achieve",
  arguement: "argument", begining: "beginning", existance: "existence", foriegn: "foreign", happend: "happened",
  realy: "really", suprise: "surprise", truely: "truly", wednsday: "Wednesday", quikly: "quickly", recieved: "received",
};

const GB = { color: "colour", favorite: "favourite", organize: "organise", center: "centre", realize: "realise", analyze: "analyse" };

const WORDY = [
  ["in order to", "to", "Wordy phrase", "“In order to” can usually be just “to”."],
  ["due to the fact that", "because", "Wordy phrase", "Say it with one word: “because”."],
  ["at this point in time", "now", "Wordy phrase", "“Now” says the same thing."],
  ["in the event that", "if", "Wordy phrase", "“If” is shorter and clearer."],
  ["very unique", "unique", "Redundant modifier", "Something unique can’t be more or less unique."],
  ["each and every", "every", "Redundant phrase", "“Every” already covers it."],
  ["for all intents and purposes", "effectively", "Wordy phrase", "Replace the idiom with one word."],
  ["the reason why is because", "because", "Redundant phrase", "“Because” carries the whole meaning."],
];

const BLAND = [
  ["very good", ["excellent", "great"], "Bland phrase", "Try a more vivid word than “very good”."],
  ["very bad", ["terrible", "awful"], "Bland phrase", "Try a stronger word than “very bad”."],
  ["very big", ["huge", "enormous"], "Bland phrase", "One precise word beats “very big”."],
  ["very small", ["tiny", "minute"], "Bland phrase", "One precise word beats “very small”."],
  ["a lot of", ["many", "plenty of"], "Vague quantity", "“A lot of” is vague; be more specific."],
  ["nice", ["pleasant", "lovely", "kind"], "Overused word", "“Nice” is overused; pick a word that says more."],
];

const HEDGES = [
  ["I think", "Hedging", "Drop “I think” to sound more confident."],
  ["just wanted to", "Hedging", "“Just wanted to” undercuts your request."],
  ["sorry to bother you", "Apologetic opener", "No need to apologise for writing."],
  ["maybe", "Hedging", "“Maybe” makes the statement sound unsure."],
  ["kind of", "Hedging", "“Kind of” weakens the point."],
];

const CONTRACTIONS = { "don't": "do not", "can't": "cannot", "won't": "will not", "isn't": "is not", "it's": "it is", "I'm": "I am", "we're": "we are", "you're": "you are", "doesn't": "does not", "didn't": "did not" };

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function matchCase(src, repl) {
  if (!repl) return repl;
  if (src[0] && src[0] === src[0].toUpperCase() && src[0] !== src[0].toLowerCase()) return repl[0].toUpperCase() + repl.slice(1);
  return repl;
}

function mk(start, original, replacements, category, title, message, explanation, source = "rules") {
  const end = start + original.length;
  return { id: hashId(start, end, original, replacements[0]), start, end, original, replacements, category, title, message, explanation, source };
}

/** Rules-only suggestions (the /check/fast set). */
export function ruleSuggestions(text, { dictionary = [], language = "en-US", goals } = {}) {
  const dict = new Set(dictionary.map((w) => String(w).toLowerCase()));
  const out = [];
  const wordRe = /[A-Za-z][A-Za-z']*/g;
  let m;
  let prevWord = null;
  while ((m = wordRe.exec(text))) {
    const w = m[0];
    const lw = w.toLowerCase();
    const start = m.index;
    if (!dict.has(lw)) {
      if (SPELLING[lw]) {
        const r = matchCase(w, SPELLING[lw]);
        out.push(mk(start, w, [r], "correctness", "Spelling", `“${w}” looks misspelled. Did you mean “${r}”?`,
          `“${w}” is a common misspelling of “${r}”. If this is a name or a term you use on purpose, add it to your dictionary.`));
      } else if (language === "en-GB" && GB[lw]) {
        out.push(mk(start, w, [matchCase(w, GB[lw])], "correctness", "British spelling", `In British English this is spelled “${GB[lw]}”.`));
      }
    }
    if (w === "i") out.push(mk(start, w, ["I"], "correctness", "Capitalisation", "The pronoun “I” is always capitalised."));
    if (prevWord && prevWord.w.toLowerCase() === lw && /^\s+$/.test(text.slice(prevWord.end, start))) {
      const s0 = prevWord.end;
      const orig = text.slice(s0, start + w.length);
      out.push(mk(s0, orig, [""], "correctness", "Repeated word", `“${w}” is repeated.`, "The same word appears twice in a row; remove the second one."));
    }
    if (prevWord && /^(a)$/i.test(prevWord.w) && /^\s$/.test(text.slice(prevWord.end, start)) && /^[aeio]/i.test(w) && !/^(one|uni|eu|use)/i.test(w)) {
      out.push(mk(prevWord.start, prevWord.w, [prevWord.w === "A" ? "An" : "an"], "correctness", "Article", `Use “an” before a vowel sound: “an ${w}”.`, "The article “an” is used before words that start with a vowel sound."));
    }
    prevWord = { w, start, end: start + w.length };
  }
  // Double spaces between words.
  const ds = /(?<=\S) {2,}(?=\S)/g;
  while ((m = ds.exec(text))) out.push(mk(m.index, m[0], [" "], "correctness", "Extra space", "There are extra spaces here."));
  // Sentence must start with a capital letter.
  const sc = /(?:^|[.!?]\s+)([a-z][a-z]*)/g;
  while ((m = sc.exec(text))) {
    const w = m[1];
    const start = m.index + m[0].length - w.length;
    if (w === "i" || SPELLING[w]) continue;
    out.push(mk(start, w, [w[0].toUpperCase() + w.slice(1)], "correctness", "Capitalisation", "Start the sentence with a capital letter."));
  }
  const phrase = (list, category, build) => {
    for (const item of list) {
      const re = new RegExp(`\\b${escapeRe(item[0])}\\b`, "gi");
      while ((m = re.exec(text))) out.push(build(item, m.index, m[0]));
    }
  };
  phrase(WORDY, "clarity", ([, r, t, msg], i, o) => mk(i, o, [matchCase(o, r)], "clarity", t, msg, "Shorter phrasing makes the sentence easier to read."));
  phrase(BLAND, "engagement", ([, rs, t, msg], i, o) => mk(i, o, rs.map((r) => matchCase(o, r)), "engagement", t, msg));
  for (const [p, t, msg] of HEDGES) {
    const re = new RegExp(`\\b${escapeRe(p)}\\b,? ?`, "gi");
    while ((m = re.exec(text))) {
      const o = m[0];
      out.push(mk(m.index, o, [""], "delivery", t, msg, "Hedging words make you sound less sure of what you are saying."));
    }
  }
  if (goals && goals.formality === "formal") {
    for (const [c, full] of Object.entries(CONTRACTIONS)) {
      const re = new RegExp(`\\b${escapeRe(c)}\\b`, "g");
      while ((m = re.exec(text))) out.push(mk(m.index, m[0], [full], "delivery", "Contraction", "Formal writing usually avoids contractions."));
    }
  }
  // Drop overlaps (keep earlier, then more severe).
  const order = { correctness: 0, clarity: 1, engagement: 2, delivery: 3 };
  out.sort((a, b) => a.start - b.start || order[a.category] - order[b.category]);
  const kept = [];
  for (const s of out) {
    const last = kept[kept.length - 1];
    if (last && s.start < last.end) continue;
    kept.push(s);
  }
  return kept;
}

/** Extra "AI" suggestions for /check: long sentences (clarity). */
export function aiSuggestions(text) {
  const out = [];
  const re = /[^.!?\n]+[.!?]/g;
  let m;
  while ((m = re.exec(text))) {
    const sentence = m[0].trim();
    const words = sentence.split(/\s+/).length;
    if (words >= 35) {
      const start = m.index + m[0].indexOf(sentence);
      out.push({ ...mk(start, sentence, [], "clarity", "Long sentence", `This sentence has ${words} words; consider splitting it.`, "Sentences over 30 words are harder to follow.", "ai") });
    }
  }
  return out;
}

export function countWords(text) {  return (text.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) ?? []).length;
}

/** Sentence count matching the engine's countSentences. */
export function countSentences(text) {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const parts = trimmed.split(/[.!?]+(?:\s|$)/).map((s) => s.trim()).filter((s) => s.length > 0 && /[\p{L}\p{N}]/u.test(s));
  return Math.max(1, parts.length);
}

function syllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length <= 3) return 1;
  const m = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}

export function readability(text) {
  const words = text.match(/[A-Za-z]+/g) ?? [];
  if (!words.length) return 0;
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) ?? []).length);
  const syl = words.reduce((a, w) => a + syllables(w), 0);
  const score = 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syl / words.length);
  return Math.round(Math.max(0, Math.min(100, score)));
}

export function tone(text) {
  const t = text.toLowerCase();
  const tones = [];
  if (/!/.test(text)) tones.push({ label: "Excited", emoji: "🤩", confidence: 0.7 });
  if (/\b(please|thanks|thank you|appreciate)\b/.test(t)) tones.push({ label: "Friendly", emoji: "🙂", confidence: 0.8 });
  if (/\b(i think|maybe|kind of|sorry)\b/.test(t)) tones.push({ label: "Tentative", emoji: "🤔", confidence: 0.6 });
  if (/\b(must|will|definitely|certainly)\b/.test(t)) tones.push({ label: "Confident", emoji: "💪", confidence: 0.65 });
  if (!tones.length && text.trim()) tones.push({ label: "Neutral", emoji: "😐", confidence: 0.5 });
  return tones.slice(0, 3);
}

export function fullCheck(text, opts = {}) {
  const suggestions = [...ruleSuggestions(text, opts), ...aiSuggestions(text)].sort((a, b) => a.start - b.start);
  const counts = { correctness: 0, clarity: 0, engagement: 0, delivery: 0 };
  for (const s of suggestions) counts[s.category]++;
  const words = countWords(text);
  const weight = counts.correctness * 6 + counts.clarity * 3 + counts.engagement * 2 + counts.delivery * 2;
  const per100 = words ? (weight * 100) / Math.max(words, 50) : 0;
  const score = words ? Math.max(0, Math.min(100, Math.round(100 - per100))) : 100;
  // Mirrors the engine's per-category dials (2026-11-18): 99 for a clean
  // category, density-falloff otherwise, floored at 30.
  const CAT_WEIGHTS = { correctness: 5, clarity: 3, delivery: 2.5, engagement: 2 };
  const categoryScores = {};
  for (const c of Object.keys(CAT_WEIGHTS)) {
    if (words <= 0) categoryScores[c] = 100;
    else if (counts[c] === 0) categoryScores[c] = 99;
    else categoryScores[c] = Math.round(Math.max(30, Math.min(99, 100 * Math.exp(-1.45 * (counts[c] * CAT_WEIGHTS[c]) / Math.max(60, words)))));
  }
  const sentences = countSentences(text);
  const rd = readability(text);
  return {
    suggestions,
    score,
    tone: tone(text),
    counts,
    // Mirrors the engine's additive AI-writing heuristic signal (2026-11-18).
    aiWriting: mockAiWriting(text),
    // Mirrors the engine's additive per-category scores (2026-11-18).
    categoryScores,
    stats: {
      words,
      readingTimeSec: Math.round((words / 238) * 60),
      readability: rd,
      ...(sentences > 0 && words > 0 ? { avgSentenceWords: Math.round((words / sentences) * 10) / 10 } : {}),
      ...(words > 0 ? { gradeBand: fleschGradeBand(rd) } : {}),
    },
  };
}

/** Small deterministic stand-in for the engine's local AI-writing heuristic (v2). */
const AI_MARKERS = ["furthermore", "moreover", "in conclusion", "it is important to note", "delve", "tapestry", "in today's world", "navigating the"];
export function mockAiWriting(text) {
  const words = countWords(text);
  if (words < 30) {
    return {
      label: "low", likelihood: 0, evidence: [],
      summary: "Too little text to judge (fewer than 30 words) — the AI check needs a few sentences to work with.",
      disclaimer: "Heuristic signal — not proof of AI authorship. Deep scan fuses a local model judge.",
    };
  }
  const lower = ` ${text.toLowerCase()} `;
  const hits = AI_MARKERS.filter((m) => lower.includes(m));
  const likelihood = Math.max(0, Math.min(0.9, 0.15 + hits.length * 0.18));
  const label = likelihood < 0.4 ? "low" : likelihood < 0.7 ? "medium" : "high";
  // One "most suspect sentence" (the first one containing a marker).
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim());
  const suspects = [];
  for (const s of sentences) {
    if (hits.some((m) => s.toLowerCase().includes(m))) {
      const start = text.indexOf(s);
      suspects.push({ start, end: start + s.trim().length, text: s.trim(), score: 0.7, note: "model-favourite vocabulary" });
    }
    if (suspects.length >= 2) break;
  }
  return {
    label,
    likelihood,
    evidence: hits.map((m, i) => ({ id: `marker-${i}`, label: "Model-favourite vocabulary", detail: `Contains "${m}"`, weight: 0.2 })),
    summary: hits.length
      ? `Machine-like patterns: ${hits.length} stock AI phrase(s). AI likelihood ${Math.round(likelihood * 100)}%.`
      : `Reads like a person wrote it — varied rhythm, no stock phrasing. AI likelihood ${Math.round(likelihood * 100)}%.`,
    disclaimer: "Heuristic signal — not proof of AI authorship. Deep scan fuses a local model judge.",
    ...(suspects.length ? { sentences: suspects } : {}),
    confidence: words < 60 ? "low" : likelihood >= 0.7 || likelihood <= 0.3 ? "high" : "medium",
  };
}

/** Mirrors the engine's fleschGradeBand. */
export function fleschGradeBand(readability) {
  if (readability >= 90) return "Grade 5";
  if (readability >= 80) return "Grade 6";
  if (readability >= 70) return "Grade 7";
  if (readability >= 60) return "Grades 8-9";
  if (readability >= 50) return "Grades 10-12";
  if (readability >= 30) return "College";
  return "College graduate";
}

const MODE_SUFFIX = {
  expand: " This matters because it gives the reader the full picture, with the context and detail they need.",
};

/** Deterministic rewrite used for streaming. */
export function rewrite(text, mode, instruction) {
  let out = text;
  const applyAll = (t) => {
    const s = ruleSuggestions(t).filter((x) => x.replacements.length);
    let r = t;
    for (const x of [...s].sort((a, b) => b.start - a.start)) r = r.slice(0, x.start) + x.replacements[0] + r.slice(x.end);
    return r.replace(/ {2,}/g, " ");
  };
  switch (mode) {
    case "improve": out = applyAll(text); break;
    case "shorten": {
      out = applyAll(text).replace(/\b(very|really|just|actually|basically|quite)\s+/gi, "");
      const sentences = out.match(/[^.!?]+[.!?]*/g) ?? [out];
      if (sentences.length > 2) out = sentences.slice(0, Math.ceil(sentences.length / 2)).join("").trim();
      break;
    }
    case "summarize": {
      const sentences = applyAll(text).match(/[^.!?]+[.!?]*/g) ?? [text];
      out = sentences.slice(0, Math.max(1, Math.ceil(sentences.length / 3))).join("").trim();
      break;
    }
    case "humanize": {
      // Deterministic stand-in: strip stock AI phrasing, vary the rhythm, add a small human aside.
      let t = applyAll(text)
        .replace(/\b(furthermore|moreover|additionally|in conclusion)[, ]*/gi, "")
        .replace(/\butili[sz]e\b/gi, "use")
        .replace(/\bdelve into\b/gi, "look at")
        .replace(/ in today's world\b/gi, "")
        .replace(/—/g, ", ")
        .replace(/\bpivotal\b/gi, "key")
        .replace(/\.\s+([A-Z][a-z]+)\b/g, (m, w) => `. Also ${w.toLowerCase()}`);
      const sentences = t.match(/[^.!?]+[.!?]*/g) ?? [t];
      if (sentences.length > 2) {
        const mid = Math.floor(sentences.length / 2);
        sentences.splice(mid, 0, " Which is a whole thing. ");
        t = sentences.join("");
      }
      out = `${t.trim()} (And honestly, that's the gist of it.)`;
      break;
    }
    case "academic": {
      // Deterministic stand-in: a formal scholarly register — no contractions,
      // measured stance, formal framing.
      const formal = Object.entries(CONTRACTIONS).reduce((t, [c, f]) => t.replace(new RegExp(`\\b${escapeRe(c)}\\b`, "gi"), f), applyAll(text))
        .replace(/\bkinda\b/gi, "somewhat")
        .replace(/\bstuff\b/gi, "material")
        .replace(/\bshows\b/gi, "suggests");
      out = `It is submitted that ${formal.replace(/\.\s*$/, "").toLowerCase()} This argument is consistent with the evidence presented.`;
      break;
    }
    case "expand": out = applyAll(text).replace(/\s*$/, "") + MODE_SUFFIX.expand; break;
    case "formal": out = Object.entries(CONTRACTIONS).reduce((t, [c, f]) => t.replace(new RegExp(`\\b${escapeRe(c)}\\b`, "gi"), f), applyAll(text)).replace(/\bhi\b/gi, "Dear colleague"); break;
    case "casual": out = Object.entries(CONTRACTIONS).reduce((t, [c, f]) => t.replace(new RegExp(`\\b${escapeRe(f)}\\b`, "g"), c), applyAll(text)); break;
    case "confident": out = HEDGES.reduce((t, [p]) => t.replace(new RegExp(`\\b${escapeRe(p)}\\b,? ?`, "gi"), ""), applyAll(text)); break;
    case "friendly": out = "Hi there! " + applyAll(text).replace(/\.\s*$/, "") + ". Thanks so much!"; break;
    case "simplify": out = applyAll(text).replace(/\butili[sz]e\b/gi, "use").replace(/\bapproximately\b/gi, "about").replace(/\bcommence\b/gi, "start").replace(/\bassistance\b/gi, "help"); break;
    case "custom": out = `${applyAll(text)} (${(instruction ?? "").trim() || "rewritten"})`; break;
    default: out = applyAll(text);
  }
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function reply(context, intent) {
  const firstLine = (context.split(/\n/).find((l) => l.trim()) ?? "").trim().slice(0, 80);
  const want = (intent || "reply").trim().replace(/\.$/, "");
  return `Hi,\n\nThanks for your message${firstLine ? ` about “${firstLine}”` : ""}. ${want.charAt(0).toUpperCase() + want.slice(1)}.\n\nBest regards`;
}

export function explain(_text, suggestion) {
  const base = suggestion.explanation || suggestion.message;
  const fix = suggestion.replacements[0];
  return `${base} ${fix !== undefined ? (fix === "" ? "Removing it keeps the sentence tight." : `Replacing “${suggestion.original}” with “${fix}” fixes it.`) : "There is no automatic fix; consider rephrasing."}`;
}
