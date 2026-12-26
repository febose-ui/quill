import type { Suggestion } from "../types.js";
import { suggestionId } from "../utils/hash.js";
import { isInDictionary } from "../utils/text.js";

/**
 * Whole-document consistency checks. These complement the local style rules:
 * they only fire when there is evidence *within the same document* (a variant,
 * a name or a repeated topic), so a single clean paragraph is never touched.
 */

const VARIANT_PAIRS: Array<[string, string]> = [
  ["color", "colour"],
  ["behavior", "behaviour"],
  ["organize", "organise"],
  ["organize", "organise"],
  ["analyze", "analyse"],
  ["realize", "realise"],
  ["center", "centre"],
  ["defense", "defence"],
  ["license", "licence"],
  ["traveled", "travelled"],
  ["canceled", "cancelled"],
  ["modeling", "modelling"],
];

const WORD_RE = /[\p{L}][\p{L}'’-]*/gu;

/**
 * Common English words that legitimately appear both capitalised and lowercase
 * (sentence starts, proper phrases like "Super Bowl", everyday nouns). A mixed
 * case spelling of one of these is not an inconsistent proper name.
 * (Regression: accuracy-repetition.test.ts)
 */
const NAME_CASE_STOP = new Set([
  "super", "reading", "models", "good", "best", "great", "happy", "bowl",
  "code", "data", "notes", "team", "report", "meeting", "review", "build",
  "deploy", "friday", "monday", "sunday", "codebase", "software", "design",
]);

type Occurrence = { start: number; end: number; word: string };

function wordMatches(text: string): Occurrence[] {
  const out: Occurrence[] = [];
  let m: RegExpExecArray | null;
  WORD_RE.lastIndex = 0;
  while ((m = WORD_RE.exec(text)) !== null) {
    out.push({ start: m.index, end: m.index + m[0].length, word: m[0] });
  }
  return out;
}

function warning(
  start: number,
  end: number,
  original: string,
  title: string,
  message: string,
  replacements: string[] = [],
): Suggestion {
  return {
    id: suggestionId(start, end, original, replacements[0] ?? ""),
    start,
    end,
    original,
    replacements,
    category: "clarity",
    title,
    message,
    explanation:
      "Keeping one spelling, name or tense throughout a document makes it read as a single, polished piece.",
    source: "rules",
  };
}

/** Flag the less common US/GB spelling when a document mixes both variants. */
export function findSpellingVariantIssues(text: string, dict: Set<string>): Suggestion[] {
  const lower = text.toLowerCase();
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  for (const [us, gb] of VARIANT_PAIRS) {
    const usCount = (lower.match(new RegExp(`\\b${us}\\b`, "g")) ?? []).length;
    const gbCount = (lower.match(new RegExp(`\\b${gb}\\b`, "g")) ?? []).length;
    if (usCount === 0 || gbCount === 0 || usCount === gbCount) continue;
    const minority = usCount < gbCount ? us : gb;
    const majority = usCount < gbCount ? gb : us;
    const re = new RegExp(`\\b${minority}\\b`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (dict.has(m[0].toLowerCase())) continue;
      const key = `${m.index}:${m[0].length}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(
        warning(
          m.index,
          m.index + m[0].length,
          m[0],
          "Spelling variant",
          `You use "${majority}" elsewhere; keep one spelling variant throughout.`,
          [matchCase(m[0], majority)],
        ),
      );
    }
  }
  return out;
}

function matchCase(source: string, target: string): string {
  if (source === source.toUpperCase() && /[A-Z]/.test(source)) return target.toUpperCase();
  if (/^[A-Z]/.test(source)) return target[0].toUpperCase() + target.slice(1);
  return target;
}

/** True when an occurrence sits at the very start or just after sentence punctuation. */
function isSentenceInitial(text: string, start: number): boolean {
  let i = start - 1;
  while (i >= 0 && (text[i] === " " || text[i] === "\t" || text[i] === "\n")) i--;
  if (i < 0) return true;
  return text[i] === "." || text[i] === "!" || text[i] === "?";
}

/**
 * Flag inconsistent capitalisation of a repeated name/product (e.g. "Github"
 * and "GitHub"). Requires both forms to appear in the document.
 */
export function findNameCapitalizationIssues(text: string, dict: Set<string>): Suggestion[] {
  const byFold = new Map<string, Map<string, Occurrence[]>>();
  for (const o of wordMatches(text)) {
    if (o.word.length < 4) continue;
    if (dict.has(o.word.toLowerCase())) continue;
    if (NAME_CASE_STOP.has(o.word.toLowerCase())) continue;
    let forms = byFold.get(o.word.toLowerCase());
    if (!forms) { forms = new Map(); byFold.set(o.word.toLowerCase(), forms); }
    const list = forms.get(o.word) ?? [];
    list.push(o);
    forms.set(o.word, list);
  }
  const out: Suggestion[] = [];
  for (const forms of byFold.values()) {
    if (forms.size < 2) continue;
    // "The Board" and "a board member" are both right. Only a capital inside the
    // word ("GitHub") shows that it is a name with one fixed spelling.
    if (![...forms.keys()].some((form) => /\p{Ll}\p{Lu}/u.test(form))) continue;
    const capFirst = (form: string) => (/[A-Z]/.test(form) ? 0 : 1);
    const ranked = [...forms.entries()].sort(
      (a, b) =>
        b[1].length - a[1].length ||
        capFirst(a[0]) - capFirst(b[0]) ||
        a[0].localeCompare(b[0]),
    );
    const [canonical, canonicalOccs] = ranked[0];
    // If the capitalised form only ever appears at the start of a sentence,
    // the lowercase form is ordinary sentence casing ("Reading old code ...
    // like reading someone else's diary"), not an inconsistent proper name.
    // (Regression: accuracy-repetition.test.ts)
    if (
      /^[A-Z]/.test(canonical) &&
      canonicalOccs.every((o) => isSentenceInitial(text, o.start))
    ) {
      continue;
    }
    for (const [form, occs] of ranked.slice(1)) {
      if (occs.length > 2) continue; // avoid noisy minority forms
      for (const o of occs) {
        out.push(
          warning(
            o.start,
            o.end,
            o.word,
            "Inconsistent capitalisation",
            `Use "${canonical}" consistently for this name.`,
            [canonical],
          ),
        );
      }
    }
  }
  return out;
}

const REPETITION_STOP = new Set([
  "about", "after", "again", "also", "because", "before", "being", "between",
  "could", "every", "first", "from", "have", "into", "itself", "might", "more",
  "other", "over", "people", "really", "should", "since", "something", "still",
  "their", "there", "these", "thing", "think", "those", "through", "under",
  "until", "using", "where", "which", "while", "would", "years", "software",
  "system", "systems", "design", "writing", "users", "product", "experience",
]);

/** Three paragraphs using a word within this many characters read as an echo. */
const ECHO_SPAN = 200;

/**
 * Flag a content word that three or more paragraphs use close together. A
 * longer text naturally repeats its own subject ("contract", "library"), and a
 * name has no synonym, so neither is flagged.
 */
export function findCrossParagraphRepetition(text: string, dict: Set<string>): Suggestion[] {
  const paras = text.split(/\n\s*\n/).filter((p) => p.trim().length > 0);
  if (paras.length < 3) return [];
  const cursor: number[] = [];
  let at = 0;
  for (const p of paras) { const i = text.indexOf(p, at); cursor.push(i); at = i + p.length; }

  const byWord = new Map<string, Array<Occurrence & { para: number }>>();
  paras.forEach((para, pi) => {
    for (const o of wordMatches(para)) {
      const w = o.word.toLowerCase();
      if (w.length < 7 || REPETITION_STOP.has(w) || dict.has(w)) continue;
      const uses = byWord.get(w) ?? [];
      uses.push({ ...o, start: o.start + cursor[pi], end: o.end + cursor[pi], para: pi });
      byWord.set(w, uses);
    }
  });
  const out: Suggestion[] = [];
  for (const [word, uses] of byWord) {
    const parasSet = new Set(uses.map((use) => use.para));
    if (parasSet.size < 3) continue;
    if (uses.some((use) => /^\p{Lu}/u.test(use.word) && !isSentenceInitial(text, use.start))) continue;
    const firsts = [...parasSet].map((para) => uses.find((use) => use.para === para)!);
    const echo = firsts.some((use, i) => i + 2 < firsts.length && firsts[i + 2].start - use.start <= ECHO_SPAN);
    if (!echo) continue;
    const o = uses[0];
    out.push(
      warning(
        o.start,
        o.end,
        o.word,
        "Repeated across paragraphs",
        `"${o.word}" recurs in ${parasSet.size} paragraphs; vary the wording or group the points together.`,
      ),
    );
  }
  return out.slice(0, 4);
}

const PAST = new Set(["was", "were", "had", "did", "went", "said", "took", "made", "built", "wrote", "ran", "shipped", "launched", "reviewed", "signed", "deployed", "opened", "closed", "checked", "started", "finished", "created", "used", "added", "changed", "found"]);
const PRESENT = new Set(["does", "goes", "says", "takes", "makes", "builds", "writes", "runs", "ships", "launches", "reviews", "signs", "deploys", "opens", "closes", "checks", "starts", "finishes", "creates", "uses", "adds", "changes", "finds"]);

/**
 * Conservative tense check: only fires inside one paragraph that is strongly
 * past-tense (4+ past verbs) when one present-tense verb continues a run of
 * past actions ("found the milk, then goes"). A present verb elsewhere usually
 * states something still true ("The new limit is 4 GB").
 */
export function findTenseShifts(text: string, dict: Set<string>): Suggestion[] {
  const out: Suggestion[] = [];
  let at = 0;
  for (const para of text.split(/\n\s*\n/)) {
    const pStart = text.indexOf(para, at);
    at = pStart + para.length;
    const occ = wordMatches(para);
    let past = 0;
    const presents: Occurrence[] = [];
    for (const o of occ) {
      const w = o.word.toLowerCase();
      if (dict.has(w)) continue;
      if (PAST.has(w)) past++;
      else if (PRESENT.has(w)) presents.push(o);
    }
    if (past < 4 || presents.length !== 1) continue;
    const o = presents[0];
    const lead = para.slice(0, o.start).split(/[.!?;:]\s/).pop() ?? "";
    if (!/(?:\band|\bthen|,)\s+$/i.test(lead)) continue;
    const lastPast = wordMatches(lead).filter((w) => PAST.has(w.word.toLowerCase())).pop();
    if (!lastPast || /\b(?:that|which|who|where|because|what|how)\b/i.test(lead.slice(lastPast.end))) continue;
    const start = pStart + o.start;
    out.push(
      warning(
        start,
        start + o.word.length,
        o.word,
        "Tense shift",
        `This paragraph is written in the past tense; consider a past-tense verb here for consistency.`,
      ),
    );
  }
  return out.slice(0, 2);
}

export function runDocumentContextRules(params: {
  text: string;
  dictionary?: string[];
}): Suggestion[] {
  const { text } = params;
  if (!text || text.trim().length < 20) return [];
  const dict = new Set(
    (params.dictionary ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean),
  );
  const found = [
    ...findSpellingVariantIssues(text, dict),
    ...findNameCapitalizationIssues(text, dict),
    ...findCrossParagraphRepetition(text, dict),
    ...findTenseShifts(text, dict),
  ];
  const seen = new Set<string>();
  return found.filter((s) => {
    const key = `${s.start}:${s.end}:${s.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
