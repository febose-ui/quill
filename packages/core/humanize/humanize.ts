/**
 * Local, deterministic "make it sound human" rewrite for Quill.
 *
 * This is the conservative inverse of `@quill/core/ai-detection`: instead of
 * explaining surface patterns, it rewrites a small, fixed set of them into
 * plainer wording. It is deliberately NOT a detector evader and never claims
 * anything about who wrote a passage.
 *
 * Constraints honoured here:
 *   - 100% local, synchronous and deterministic. No model, SDK, network,
 *     telemetry or storage. The input string is only ever read.
 *   - No `any`, no `console`, no mutable module state.
 *   - Every transformation is a static, ordered table; nothing is invented.
 */

/** Exact disclaimer returned with the feature (not part of the result object). */
export const HUMANIZE_DISCLAIMER =
  'Rule-based rewrite — it cannot guarantee how a reader or detector will judge the text.';

/** One explainable rewrite family that actually fired. */
export interface HumanizeChange {
  id: string;
  label: string;
  detail: string;
}

/** The result of a full rewrite pass. */
export interface HumanizeResult {
  text: string;
  changed: boolean;
  changes: HumanizeChange[];
}

/** A single from → to substitution made while rewriting. */
export interface HumanizeReplacement {
  readonly from: string;
  readonly to: string;
}

/** Outcome of one conversion family, including the change record it produced. */
export interface FamilyOutcome {
  readonly text: string;
  readonly replacements: readonly HumanizeReplacement[];
  readonly change: HumanizeChange | null;
}

/** Horizontal whitespace: spaces and tabs, but never newlines. */
const HSPACE = '[^\\S\\r\\n]*';

/** ------------------------------------------------------------------ */
/** Static conversion tables (in fixed application order).              */
/** ------------------------------------------------------------------ */

const CONNECTIVE_MAP: Readonly<Record<string, string>> = {
  furthermore: 'also',
  moreover: 'also',
  additionally: 'also',
  nevertheless: 'still',
  consequently: 'so',
  therefore: 'so',
  thus: 'so',
  however: 'but',
  'in conclusion': 'overall',
  'in summary': 'overall',
};

interface HedgeEntry {
  readonly phrase: string;
  readonly trailingComma: boolean;
}

const HEDGES: readonly HedgeEntry[] = [
  { phrase: 'it is important to note that', trailingComma: false },
  { phrase: 'it should be noted that', trailingComma: false },
  { phrase: 'it is worth noting that', trailingComma: false },
  { phrase: 'needless to say', trailingComma: true },
  { phrase: 'arguably', trailingComma: true },
  { phrase: 'generally speaking', trailingComma: true },
];

const CONTRACTION_MAP: Readonly<Record<string, string>> = {
  'do not': "don't",
  cannot: "can't",
  'will not': "won't",
  'it is': "it's",
  'we are': "we're",
  'they are': "they're",
  'you are': "you're",
  'i am': "I'm",
  'is not': "isn't",
  'are not': "aren't",
  'does not': "doesn't",
  'did not': "didn't",
};

const FILLER_MAP: Readonly<Record<string, string>> = {
  'in order to': 'to',
  'due to the fact that': 'because',
  'at this point in time': 'now',
  'a wide range of': 'many',
  'has the ability to': 'can',
};

/** ------------------------------------------------------------------ */
/** Small pure helpers.                                                  */
/** ------------------------------------------------------------------ */

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-word, case-insensitive matcher with an optional trailing suffix. */
function buildBoundaryRegex(phrases: readonly string[], suffix: string): RegExp {
  const alternation = phrases
    .slice()
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
  return new RegExp(`\\b(?:${alternation})\\b${suffix}`, 'gi');
}

const CONNECTIVES_RE = buildBoundaryRegex(Object.keys(CONNECTIVE_MAP), `${HSPACE},`);
const CONTRACTIONS_RE = buildBoundaryRegex(Object.keys(CONTRACTION_MAP), '');
const FILLERS_RE = buildBoundaryRegex(Object.keys(FILLER_MAP), '');

function buildHedgesRegex(): RegExp {
  const noComma = HEDGES.filter((entry) => !entry.trailingComma).map((entry) =>
    escapeRegExp(entry.phrase),
  );
  const withComma = HEDGES.filter((entry) => entry.trailingComma).map((entry) =>
    escapeRegExp(entry.phrase),
  );
  const parts: string[] = [];
  if (noComma.length > 0) {
    parts.push(`\\b(?:${noComma.join('|')})\\b${HSPACE}`);
  }
  if (withComma.length > 0) {
    parts.push(`\\b(?:${withComma.join('|')})\\b${HSPACE},${HSPACE}`);
  }
  return new RegExp(parts.join('|'), 'gi');
}

const HEDGES_RE = buildHedgesRegex();

/** The URL shapes we protect from any rewrite. */
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;

function setProtected(mask: boolean[], start: number, end: number): void {
  const upper = Math.min(end, mask.length);
  for (let i = Math.max(0, start); i < upper; i++) {
    mask[i] = false;
  }
}

function isWordChar(ch: string | undefined): boolean {
  return typeof ch === 'string' && /[A-Za-z0-9]/.test(ch);
}

function protectCodeSpans(text: string, mask: boolean[]): void {
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '`') {
      i++;
      continue;
    }
    const start = i;
    let j = i + 1;
    while (j < text.length && text[j] !== '`') j++;
    const end = j < text.length ? j + 1 : text.length;
    setProtected(mask, start, end);
    i = end;
  }
}

function protectUrls(text: string, mask: boolean[]): void {
  for (const match of text.matchAll(URL_RE)) {
    const value = match[0];
    if (value === undefined || value.length === 0) continue;
    const start = match.index ?? 0;
    setProtected(mask, start, start + value.length);
  }
}

function isQuoteOpenerContext(text: string, i: number): boolean {
  if (i === 0) return true;
  const prev = text[i - 1];
  return prev === undefined || /[\s([{]/.test(prev);
}

function isQuoteCloserContext(text: string, i: number): boolean {
  if (i === text.length - 1) return true;
  const next = text[i + 1];
  return next === undefined || /[\s.,!?;:)\]}]/.test(next);
}

/**
 * Protect complete quoted spans for one quote character. A single quote that
 * sits between two word characters is treated as an apostrophe, not a quote
 * delimiter. Unmatched delimiters are left alone (too ambiguous to guess).
 */
function protectQuoteChar(text: string, mask: boolean[], quote: '"' | "'"): void {
  let open = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== quote) continue;
    if (quote === "'" && isWordChar(text[i - 1]) && isWordChar(text[i + 1])) continue;
    if (open === -1) {
      if (isQuoteOpenerContext(text, i)) open = i;
    } else if (isQuoteCloserContext(text, i)) {
      setProtected(mask, open, i + 1);
      open = -1;
    }
  }
}

/**
 * Compute which character positions may be rewritten. Code spans, URLs and
 * matched quoted spans are protected (false); everything else is editable.
 * Pure and deterministic; the returned array is fresh on every call.
 */
export function computeEditableMask(text: string): boolean[] {
  const mask = new Array<boolean>(text.length).fill(true);
  protectCodeSpans(text, mask);
  protectUrls(text, mask);
  protectQuoteChar(text, mask, '"');
  protectQuoteChar(text, mask, "'");
  return mask;
}

function isRangeEditable(mask: readonly boolean[], start: number, end: number): boolean {
  for (let i = start; i < end; i++) {
    if (mask[i] === false) return false;
  }
  return true;
}

/**
 * A hedge is only removable at a clause/sentence boundary: at the very start,
 * or just after sentence / clause punctuation (a period, "!", "?", ";", ","
 * or ":"). Text in the middle of a clause is left intact.
 */
function isSentenceStartContext(text: string, start: number): boolean {
  let j = start - 1;
  while (j >= 0 && /[\s"')\]}]/.test(text[j] ?? '')) j--;
  if (j < 0) return true;
  const prev = text[j];
  return (
    prev === '.' || prev === '!' || prev === '?' || prev === ';' || prev === ',' || prev === ':'
  );
}

/** Uppercase the replacement when the original began with a capital letter. */
function applyInitialCase(replacement: string, original: string): string {
  if (replacement.length > 0 && /^[A-Z]/.test(original)) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function connectiveReplacement(matched: string): string {
  const key = matched.replace(/,/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
  const base = CONNECTIVE_MAP[key] ?? key;
  return `${applyInitialCase(base, matched)},`;
}

function contractionReplacement(matched: string): string {
  const key = matched.toLowerCase().replace(/\s+/g, ' ');
  const base = CONTRACTION_MAP[key] ?? matched;
  return applyInitialCase(base, matched);
}

function fillerReplacement(matched: string): string {
  const key = matched.toLowerCase().replace(/\s+/g, ' ');
  const base = FILLER_MAP[key] ?? matched;
  return applyInitialCase(base, matched);
}

/** ------------------------------------------------------------------ */
/** Generic, masked rewrite runner.                                      */
/** ------------------------------------------------------------------ */

interface RunOptions {
  readonly regex: RegExp;
  readonly toReplacement: (matched: string) => string;
  readonly contextOk?: (text: string, start: number) => boolean;
}

interface RawOutcome {
  readonly text: string;
  readonly replacements: readonly HumanizeReplacement[];
}

function runFamily(text: string, options: RunOptions): RawOutcome {
  const mask = computeEditableMask(text);
  let result = '';
  let cursor = 0;
  const replacements: HumanizeReplacement[] = [];
  for (const match of text.matchAll(options.regex)) {
    const matched = match[0];
    if (matched === undefined || matched.length === 0) continue;
    const start = match.index ?? 0;
    const end = start + matched.length;
    if (!isRangeEditable(mask, start, end)) continue;
    if (options.contextOk !== undefined && !options.contextOk(text, start)) continue;
    const replacement = options.toReplacement(matched);
    result += text.slice(cursor, start);
    result += replacement;
    if (replacement !== matched) {
      replacements.push({ from: matched, to: replacement });
    }
    cursor = end;
  }
  result += text.slice(cursor);
  return { text: result, replacements };
}

/** ------------------------------------------------------------------ */
/** Plain-English change details.                                        */
/** ------------------------------------------------------------------ */

function distinctPairs(replacements: readonly HumanizeReplacement[]): HumanizeReplacement[] {
  const seen = new Set<string>();
  const out: HumanizeReplacement[] = [];
  for (const item of replacements) {
    const key = `${item.from}\u0000${item.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function joinList(items: readonly string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0] ?? ''} and ${items[1] ?? ''}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1] ?? ''}`;
}

function substitutionDetail(replacements: readonly HumanizeReplacement[]): string {
  const parts = distinctPairs(replacements).map(
    (item) => `"${item.from.trim()}" with "${item.to.trim()}"`,
  );
  return `Replaced ${joinList(parts)}.`;
}

function removalDetail(replacements: readonly HumanizeReplacement[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const item of replacements) {
    const key = item.from.trim();
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(`"${key}"`);
  }
  return `Removed boilerplate phrasing such as ${joinList(parts)}.`;
}

/** ------------------------------------------------------------------ */
/** The four conversion families (each a pure, exported helper).         */
/** ------------------------------------------------------------------ */

/** Family 1: formal connectives → plainer equivalents. */
export function rewriteConnectives(text: string): FamilyOutcome {
  const raw = runFamily(text, {
    regex: CONNECTIVES_RE,
    toReplacement: connectiveReplacement,
  });
  const change: HumanizeChange | null =
    raw.replacements.length > 0
      ? {
          id: 'formal-connectives',
          label: 'Formal connectives',
          detail: substitutionDetail(raw.replacements),
        }
      : null;
  return { text: raw.text, replacements: raw.replacements, change };
}

/** Family 2: remove stock hedges at clause boundaries, never inside quotes. */
export function removeHedgeBoilerplate(text: string): FamilyOutcome {
  const raw = runFamily(text, {
    regex: HEDGES_RE,
    toReplacement: (): string => '',
    contextOk: isSentenceStartContext,
  });
  const change: HumanizeChange | null =
    raw.replacements.length > 0
      ? {
          id: 'hedge-boilerplate',
          label: 'Hedge and boilerplate',
          detail: removalDetail(raw.replacements),
        }
      : null;
  return { text: raw.text, replacements: raw.replacements, change };
}

/** Family 3: expand common phrases into conversational contractions. */
export function rewriteContractions(text: string): FamilyOutcome {
  const raw = runFamily(text, {
    regex: CONTRACTIONS_RE,
    toReplacement: contractionReplacement,
  });
  const change: HumanizeChange | null =
    raw.replacements.length > 0
      ? {
          id: 'contractions',
          label: 'Contractions',
          detail: substitutionDetail(raw.replacements),
        }
      : null;
  return { text: raw.text, replacements: raw.replacements, change };
}

/** Family 4: trim wordy filler phrases. */
export function rewriteFillers(text: string): FamilyOutcome {
  const raw = runFamily(text, {
    regex: FILLERS_RE,
    toReplacement: fillerReplacement,
  });
  const change: HumanizeChange | null =
    raw.replacements.length > 0
      ? {
          id: 'filler-words',
          label: 'Filler phrases',
          detail: substitutionDetail(raw.replacements),
        }
      : null;
  return { text: raw.text, replacements: raw.replacements, change };
}

/** ------------------------------------------------------------------ */
/** Public API.                                                          */
/** ------------------------------------------------------------------ */

const FAMILIES: readonly ((text: string) => FamilyOutcome)[] = [
  rewriteConnectives,
  removeHedgeBoilerplate,
  rewriteContractions,
  rewriteFillers,
];

/**
 * Rewrite a passage with a small set of deterministic, local rules. Empty or
 * whitespace-only input is returned untouched. The input string is never
 * mutated, `changed` is true only when the text actually differs, and `changes`
 * lists only the families that fired, in a stable order.
 *
 * Family 5 (sentence-rhythm variation) is intentionally not applied: the only
 * safe local option would be to delete the space between two long sentences,
 * which risks fusing them and changing meaning. We prefer no rhythm change.
 */
export function humanizeText(text: string): HumanizeResult {
  if (text.trim().length === 0) {
    return { text, changed: false, changes: [] };
  }

  let current = text;
  const changes: HumanizeChange[] = [];
  for (const family of FAMILIES) {
    const outcome = family(current);
    current = outcome.text;
    if (outcome.change !== null) {
      changes.push(outcome.change);
    }
  }

  const changed = current !== text;
  return { text: current, changed, changes: changed ? changes : [] };
}
