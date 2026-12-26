// Pure logic for the inline checker: merging /check/fast and /check results,
// filtering (dictionary, dismissed), hit-testing underline rects, card placement
// and the badge's visual state. No DOM access here, so it is unit-tested directly.
import type { Category, Suggestion } from '../../shared/contract';
import type { DocStatus } from '../../shared/messages';
import { emptyCounts } from '../../shared/messages';
import { worstCategory } from '../../shared/categories';
import { diffText, shiftSuggestions, validSuggestions } from '../adapters/diff';

/** Axis-aligned box. Coordinates depend on context (viewport or field content). */
export type Box = { x: number; y: number; w: number; h: number };

export const CATEGORY_ORDER: Record<Category, number> = {
  correctness: 0,
  clarity: 1,
  engagement: 2,
  delivery: 3,
};

/**
 * Dismissed suggestions are remembered by what they say about which text, not by
 * id or offset: a recheck returns new ids/offsets for the same issue.
 */
export function dismissKey(s: Pick<Suggestion, 'original' | 'title'>): string {
  return `${s.title}\u0000${s.original}`;
}

/** Matches the engine's StatsStore.fingerprintOf so learning carries over. */
export function feedbackFingerprint(s: Pick<Suggestion, 'original' | 'title'>): string {
  return `${s.title.trim()}\u0000${s.original.trim().toLowerCase()}`;
}

/** Cache key for measured geometry: changes whenever the suggestion moves. */
export function rectKey(s: Pick<Suggestion, 'id' | 'start' | 'end'>): string {
  return `${s.id}@${s.start}:${s.end}`;
}

export function byPosition<T extends Pick<Suggestion, 'start' | 'end' | 'category'>>(
  a: T,
  b: T,
): number {
  return (
    a.start - b.start || CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || a.end - b.end
  );
}

/** Move suggestions computed for `from` so they point into `to` (drops the ones the edit touched). */
export function rebase<T extends Pick<Suggestion, 'start' | 'end' | 'original'>>(
  list: T[],
  from: string,
  to: string,
): T[] {
  if (from === to) return list;
  const d = diffText(from, to);
  return d ? shiftSuggestions(list, d, to) : list;
}

export type FilterOptions = { dictionary: readonly string[]; dismissed: ReadonlySet<string> };

/**
 * Suggestions worth showing for `text`: still matching the text, not covered by
 * the personal dictionary (case-insensitive), not dismissed, no exact duplicates.
 * Sorted by position.
 */
export function filterSuggestions(
  list: Suggestion[],
  text: string,
  opts: FilterOptions,
): Suggestion[] {
  const dict = new Set(opts.dictionary.map((w) => w.trim().toLowerCase()).filter(Boolean));
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const s of validSuggestions(list, text)) {
    if (dict.size && dict.has(s.original.trim().toLowerCase())) continue;
    if (opts.dismissed.has(dismissKey(s))) continue;
    const k = `${s.start}:${s.end}:${s.category}:${s.title}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out.sort(byPosition);
}

/** Result of merging a response into the current list (null = ignore the response). */
export type MergeResult = { suggestions: Suggestion[]; rulesVersion: number };

/**
 * A full /check replaces everything, unless a /check/fast for newer text has
 * already been applied: then its rules suggestions are fresher than the ones in
 * this response, so only the AI ones are taken from it.
 * `incoming` must already be rebased onto the current text.
 */
export function mergeFull(
  current: Suggestion[],
  incoming: Suggestion[],
  reqVersion: number,
  rulesVersion: number,
): MergeResult {
  if (reqVersion >= rulesVersion)
    return { suggestions: [...incoming].sort(byPosition), rulesVersion: reqVersion };
  const ids = new Set<string>();
  const out: Suggestion[] = [];
  for (const s of current)
    if (s.source !== 'ai') {
      out.push(s);
      ids.add(s.id);
    }
  for (const s of incoming) if (s.source === 'ai' && !ids.has(s.id)) out.push(s);
  return { suggestions: out.sort(byPosition), rulesVersion };
}

/**
 * A /check/fast replaces the rules suggestions and keeps the (already shifted) AI
 * ones from the last full check. Responses for text older than the rules we have
 * are ignored.
 */
export function mergeFast(
  current: Suggestion[],
  incoming: Suggestion[],
  reqVersion: number,
  rulesVersion: number,
): MergeResult | null {
  if (reqVersion < rulesVersion) return null;
  const ids = new Set(incoming.map((s) => s.id));
  const out: Suggestion[] = [...incoming];
  for (const s of current) if (s.source === 'ai' && !ids.has(s.id)) out.push(s);
  return { suggestions: out.sort(byPosition), rulesVersion: reqVersion };
}

/** Same suggestions at the same places (cheap change detection). */
export function sameSuggestions(a: Suggestion[], b: Suggestion[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i],
      y = b[i];
    if (x.id !== y.id || x.start !== y.start || x.end !== y.end) return false;
  }
  return true;
}

export type HitItem<T> = { item: T; rects: Box[]; span: number };
export type Hit<T> = { item: T; rect: Box };

/** Index of the first item that ends at or below `y`, for items drawn from top to bottom. Items without a box are looked past. */
export function firstBelow<T>(
  items: readonly T[],
  boxOf: (item: T) => Box | undefined,
  y: number,
): number {
  let lo = 0,
    hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    let i = mid;
    let box = boxOf(items[i]!);
    while (!box && ++i < hi) box = boxOf(items[i]!);
    if (!box || box.y + box.h >= y) hi = mid;
    else lo = i + 1;
  }
  return lo;
}

/**
 * Suggestion under the point. Rects are text boxes; the hit area extends a few px
 * below them to cover the underline. When several overlap (a sentence-level
 * suggestion containing a misspelling) the narrowest wins.
 */
export function hitTest<T>(
  items: Iterable<HitItem<T>>,
  x: number,
  y: number,
  slopX = 1,
  slopBottom = 4,
): Hit<T> | null {
  let best: Hit<T> | null = null;
  let bestSpan = Infinity;
  for (const it of items) {
    if (it.span >= bestSpan) continue;
    for (const r of it.rects) {
      if (
        x >= r.x - slopX &&
        x <= r.x + r.w + slopX &&
        y >= r.y - 1 &&
        y <= r.y + r.h + slopBottom
      ) {
        best = { item: it.item, rect: r };
        bestSpan = it.span;
        break;
      }
    }
  }
  return best;
}

export function intersect(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w),
    bt = Math.min(a.y + a.h, b.y + b.h);
  return { x, y, w: Math.max(0, r - x), h: Math.max(0, bt - y) };
}

export function contains(b: Box, x: number, y: number): boolean {
  return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
}

export type Placement = { x: number; y: number; above: boolean };

/** Card position (viewport) under `anchor`, flipped above when it would not fit below. */
export function placeCard(
  anchor: Box,
  size: { w: number; h: number },
  viewport: { w: number; h: number },
  gap = 6,
  margin = 8,
): Placement {
  const below = anchor.y + anchor.h + gap;
  const aboveY = anchor.y - gap - size.h;
  const fitsBelow = below + size.h <= viewport.h - margin;
  const above = !fitsBelow && aboveY >= margin;
  const y = above ? aboveY : Math.max(margin, Math.min(below, viewport.h - margin - size.h));
  const x = Math.max(margin, Math.min(anchor.x - 12, viewport.w - margin - size.w));
  return { x, y, above };
}

export type BadgeKind = 'idle' | 'checking' | 'count' | 'clean' | 'offline' | 'error';
export type BadgeView = {
  kind: BadgeKind;
  count: number;
  category: Category | null;
  busy: boolean;
  tip: string;
  color: string;
};

/**
 * Badge colours, dark enough that the white count and icons on them reach the
 * 4.5:1 text contrast (WCAG AA); the bright category colours are for underlines.
 */
export const BADGE_COLORS: Record<Category | 'offline' | 'clean', string> = {
  correctness: '#c8302f',
  clarity: '#2b5fd1',
  engagement: '#157a55',
  delivery: '#8e4ec6',
  offline: '#686a75',
  clean: '#157a55',
};

export const OFFLINE_TIP = "Quill engine isn't running — open the Quill popup for help";

export function badgeView(
  status: DocStatus,
  suggestions: Pick<Suggestion, 'category'>[],
  checked: boolean,
  error?: string | null,
): BadgeView {
  const count = suggestions.length;
  const category = worstCategory(suggestions);
  const busy = status === 'checking';
  if (status === 'offline')
    return {
      kind: 'offline',
      count: 0,
      category: null,
      busy: false,
      tip: OFFLINE_TIP,
      color: BADGE_COLORS.offline,
    };
  if (status === 'error' && !count) {
    return {
      kind: 'error',
      count: 0,
      category: null,
      busy: false,
      tip: `Quill couldn't check this text${error ? `: ${error}` : '.'}`,
      color: BADGE_COLORS.offline,
    };
  }
  if (count > 0 && category) {
    return {
      kind: 'count',
      count,
      category,
      busy,
      color: BADGE_COLORS[category],
      tip: `${count} ${count === 1 ? 'suggestion' : 'suggestions'} — click to open Quill`,
    };
  }
  if (busy)
    return {
      kind: 'checking',
      count: 0,
      category: null,
      busy: true,
      tip: 'Checking your writing…',
      color: BADGE_COLORS.clean,
    };
  if (checked)
    return {
      kind: 'clean',
      count: 0,
      category: null,
      busy: false,
      tip: 'Looks good — no issues found',
      color: BADGE_COLORS.clean,
    };
  return {
    kind: 'idle',
    count: 0,
    category: null,
    busy: false,
    tip: 'Quill is checking this field',
    color: BADGE_COLORS.clean,
  };
}

/** Counts per category of the suggestions being shown. */
export function countByCategory(list: Pick<Suggestion, 'category'>[]): Record<Category, number> {
  const c = emptyCounts();
  for (const s of list) c[s.category]++;
  return c;
}

/** "Add to dictionary" only makes sense for one word. */
export function isSingleWord(s: string): boolean {
  return /^[\p{L}\p{M}\p{N}'’-]+$/u.test(s) && /\p{L}/u.test(s);
}

/**
 * Debounce delays (ms) for checks after the last keystroke.
 * The fast rules check is intentionally tight: 70 ms of debounce + a warm
 * /check/fast (~30-60 ms) + one paint keeps a new underline on screen inside
 * the 150 ms target. The full AI check stays at 1.5 s (it is model-bound).
 */
export const FAST_DELAY = 70;
export const FULL_DELAY = 1500;

/**
 * Best-effort character range of the text currently visible in a field, used as
 * an optional hint to /check/fast so the engine can check visible paragraphs
 * first. Pure: geometry is read once by the caller and passed in.
 */
export function visibleTextRange(params: {
  textLength: number;
  scrollTop: number;
  clientHeight: number;
  lineHeight: number;
  charsPerLine: number;
}): { start: number; end: number } | null {
  const { textLength, scrollTop, clientHeight, lineHeight, charsPerLine } = params;
  if (textLength <= 0 || !(lineHeight > 0) || !(charsPerLine > 0) || !(clientHeight > 0))
    return null;
  const firstLine = Math.max(0, Math.floor(scrollTop / lineHeight) - 1);
  const lastLine = Math.ceil((scrollTop + clientHeight) / lineHeight) + 1;
  const start = Math.min(textLength, Math.max(0, Math.floor(firstLine * charsPerLine)));
  const end = Math.min(textLength, Math.max(start, Math.ceil(lastLine * charsPerLine)));
  return end > start ? { start, end } : null;
}
export const RETRY_BASE = 15000;
export const RETRY_MAX = 120000;

export function nextRetry(delay: number): number {
  return Math.min(RETRY_MAX, delay * 2);
}

/** Shorten long originals (sentence-level suggestions) for the card. */
export function ellipsize(s: string, max = 80): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}
