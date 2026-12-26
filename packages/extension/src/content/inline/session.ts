// One managed text field: its adapter, its suggestions, the check scheduling
// (debounced /check/fast and /check), cached geometry and its underline layer.
import type { AiWritingResult, Suggestion, Tone, CheckStats, Category } from "../../shared/contract";
import type { DocStatus, EngineError } from "../../shared/messages";
import { goalsForHost, type Settings } from "../../shared/settings";
import type { FieldAdapter, Offsets } from "../adapters/types";
import type { FieldSessionHandle } from "../context";
import { engine } from "../../shared/client";
import { diffText, shiftSuggestions } from "../adapters/diff";
import {
  CATEGORY_ORDER, FAST_DELAY, FULL_DELAY, RETRY_BASE, filterSuggestions, firstBelow, intersect, mergeFast, mergeFull,
  hitTest, nextRetry, rebase, rectKey, sameSuggestions, visibleTextRange, type Box, type Hit, type HitItem,
} from "./logic";
import { composedParent, h, px, setStyle } from "./dom";

export interface SessionHost {
  settings(): Settings;
  /** Suggestions, status or text changed: re-render, republish. */
  changed(s: Session): void;
  /** Geometry/decoration work is needed on the next frame (`scrolled`: the field or a container scrolled). */
  invalidate(s: Session, scrolled?: boolean): void;
}

/** Geometry read once per frame (all reads, no writes). Viewport coordinates. */
export type Geo = {
  fr: DOMRect;
  sx: number;
  sy: number;
  sl: number;
  st: number;
  cw: number;
  ch: number;
  /** Visible part of the field (null = not clipped by anything). */
  clip: Box | null;
  /** Clip from ancestors only (scroll containers), used for the badge. */
  outer: Box | null;
  visible: boolean;
};

let counter = 0;

/** Most suggestions re-measured per field in one check for text that moved without notice. */
const VERIFY_SAMPLE = 20;
/** Up to this many underlines are all kept in the page; past it only those near the view, or typing stutters. */
const DRAW_ALL = 400;

/** Hidden by `visibility` or `opacity`, on the field or anything around it. */
const isInvisible = (el: Element): boolean =>
  el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false;

export class Session implements FieldSessionHandle {
  readonly id: string;
  readonly el: HTMLElement;
  text: string;
  /** Increments on every text change; responses are tagged with the version they were computed for. */
  version = 0;
  suggestions: Suggestion[] = [];
  readonly dismissed = new Set<string>();
  /** Score/tone/stats of the last full check (null before). */
  full: {
    score: number;
    tone: Tone[];
    stats: CheckStats;
    aiWriting: AiWritingResult | null;
    categoryScores: Record<Category, number> | null;
  } | null = null;
  checked = false;
  offline = false;
  error: string | null = null;
  lastSelection: Offsets | null = null;
  lastUsed = 0;
  destroyed = false;

  private rulesVersion = -1;
  private fastSeq = 0;
  private fullSeq = 0;
  private inflight = 0;
  private fastTimer: ReturnType<typeof setTimeout> | null = null;
  private fullTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = RETRY_BASE;

  // ---- geometry
  geo: Geo | null = null;
  fixed = false;
  private fieldClips = true;
/** Later text is never drawn higher up: true of a horizontal textarea, not of columns or tables. */
  private linesInOrder = false;
  /** Which part of the content has its underlines in the page. */
  private drawn = { top: 0, bottom: 0 };
  private alignStable = true;
  private clipAncestors: Element[] = [];
  /** Underline boxes per suggestion in field-content coordinates (independent of scroll). */
  readonly rects = new Map<string, Box[]>();
  private measuredW = -1;
  private measuredH = -1;

  // ---- DOM (inside Quill's shadow root only)
  readonly container: HTMLDivElement;
  private inner: HTMLDivElement;
  private ulEls = new Map<string, HTMLDivElement[]>();
  private hlEls: HTMLDivElement[] = [];
  private hlKey = "";
  private domDirty = true;
  private hitCache: HitItem<Suggestion>[] | null = null;
  private cStyle: Record<string, string> = {};
  private iStyle: Record<string, string> = {};
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  private mo: MutationObserver | null = null;
  private ro: ResizeObserver | null = null;
  private scrollTargets: Element[] = [];
  private onScroll = () => this.host.invalidate(this, true);

  constructor(readonly adapter: FieldAdapter, private host: SessionHost, decorations: HTMLElement, onDomChange: () => void) {
    this.el = adapter.el;
    this.id = `f${Date.now().toString(36)}${(++counter).toString(36)}`;
    this.text = adapter.text;
    this.container = h("div", { class: "q-field", "data-field-id": this.id, "data-kind": adapter.kind });
    this.inner = h("div", { class: "q-inner" });
    this.container.appendChild(this.inner);
    decorations.appendChild(this.container);
    if (adapter.kind === "contenteditable") {
      this.mo = new MutationObserver(onDomChange);
      this.mo.observe(this.el, { characterData: true, childList: true, subtree: true });
    }
    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(() => { this.invalidateGeometry(); this.host.invalidate(this); });
      this.ro.observe(this.el);
    }
    this.refreshStructure();
  }

  // ------------------------------------------------------------------ FieldSessionHandle

  recheck(): void {
    this.sync();
    this.checkNow();
  }

  // ------------------------------------------------------------------ status

  get status(): DocStatus {
    if (this.offline) return "offline";
    if (this.inflight > 0 || this.fastTimer || this.fullTimer) return "checking";
    if (this.error) return "error";
    return this.checked ? "ok" : "idle";
  }

  get hasText(): boolean {
    return this.text.trim().length > 0;
  }

  // ------------------------------------------------------------------ text

  /** Re-read the field; shift suggestions through the edit so underlines follow typing. Returns true if the text changed. */
  sync(): boolean {
    if (this.destroyed) return false;
    const prev = this.text;
    const next = this.adapter.read();
    if (next === prev) return false;
    this.text = next;
    this.version++;
    const d = diffText(prev, next);
    if (d) {
      this.suggestions = shiftSuggestions(this.suggestions, d, next);
      if (this.adapter.kind === "contenteditable" || !this.alignStable) this.rects.clear();
      else {
        // Text before the edit keeps its position in a left-aligned field; everything from the edit on is re-measured.
        const keep = new Set<string>();
        for (const s of this.suggestions) if (s.end < d.start) keep.add(rectKey(s));
        for (const k of this.rects.keys()) if (!keep.has(k)) this.rects.delete(k);
      }
    }
    this.dirtyDom();
    this.scheduleChecks();
    this.host.changed(this);
    return true;
  }

  // ------------------------------------------------------------------ checking

  private clearTimers() {
    if (this.fastTimer) clearTimeout(this.fastTimer);
    if (this.fullTimer) clearTimeout(this.fullTimer);
    this.fastTimer = this.fullTimer = null;
  }

  /** Text is empty: nothing to check, nothing to show. */
  private resetEmpty() {
    this.clearTimers();
    this.fastSeq++;
    this.fullSeq++;
    this.suggestions = [];
    this.rects.clear();
    this.full = null;
    this.checked = false;
    this.error = null;
    this.dirtyDom();
  }

  scheduleChecks(fastDelay = FAST_DELAY, fullDelay = FULL_DELAY) {
    if (this.destroyed) return;
    if (!this.hasText) { this.resetEmpty(); return; }
    this.clearTimers();
    this.fastTimer = setTimeout(() => { this.fastTimer = null; void this.run("fast"); }, fastDelay);
    this.fullTimer = setTimeout(() => { this.fullTimer = null; void this.run("full"); }, fullDelay);
  }

  private hostForGoals(): string {
    try { return location.hostname; } catch { return ""; }
  }

  /**
   * Best-effort character range of the text visible right now. Passed to
   * /check/fast so the engine can check visible paragraphs first and get
   * underlines on screen sooner. Returns undefined when geometry isn't ready.
   */
  private computeVisibleRange(): { start: number; end: number } | undefined {
    const g = this.geo;
    if (!g || !g.visible || !this.text) return undefined;
    const cs = getComputedStyle(this.el);
    const fontSize = parseFloat(cs.fontSize) || 14;
    const rawLine = parseFloat(cs.lineHeight);
    const lineHeight =
      Number.isFinite(rawLine) && rawLine > 0 ? rawLine : fontSize * 1.45;
    // Average glyph advance ≈ 0.58em for proportional UI fonts.
    const charsPerLine = Math.max(8, g.cw / (fontSize * 0.58));
    return visibleTextRange({
      textLength: this.text.length,
      scrollTop: g.st,
      clientHeight: g.ch,
      lineHeight,
      charsPerLine,
    }) ?? undefined;
  }

  /** Fast + full check right away (first focus, settings change, explicit recheck). */
  checkNow() {
    if (this.destroyed) return;
    if (!this.hasText) { this.resetEmpty(); this.host.changed(this); return; }
    this.clearTimers();
    void this.run("fast");
    void this.run("full");
  }

  private async run(kind: "fast" | "full") {
    if (this.destroyed) return;
    if (!this.hasText) { this.resetEmpty(); this.host.changed(this); return; }
    const text = this.text;
    const version = this.version;
    const st = this.host.settings();
    const seq = kind === "fast" ? ++this.fastSeq : ++this.fullSeq;
    this.inflight++;
    this.host.changed(this);
    const r = kind === "fast"
      ? await engine({ kind: "checkFast", body: { text, language: st.language, dictionary: st.dictionary, visibleRange: this.computeVisibleRange() } })
      : await engine({ kind: "check", body: { text, language: st.language, goals: goalsForHost(st, this.hostForGoals()), dictionary: st.dictionary } });
    this.inflight--;
    if (this.destroyed) return;
    // A newer request of the same kind was sent meanwhile: this answer is superseded.
    if (seq !== (kind === "fast" ? this.fastSeq : this.fullSeq)) { this.host.changed(this); return; }
    if (!r.ok) { this.fail(r); return; }
    this.offline = false;
    this.error = null;
    this.retryDelay = RETRY_BASE;
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    // The user may have typed while the request was in flight: move the answer onto the current text.
    const incoming = rebase(r.data.suggestions, text, this.text);
    if (kind === "full") {
      const d = r.data as unknown as { score: number; tone: Tone[]; stats: CheckStats; aiWriting?: AiWritingResult | null; categoryScores?: Record<Category, number> | null };
      const merged = mergeFull(this.suggestions, incoming, version, this.rulesVersion);
      this.rulesVersion = merged.rulesVersion;
      this.full = {
        score: d.score,
        tone: d.tone ?? [],
        stats: d.stats,
        aiWriting: d.aiWriting ?? null,
        categoryScores: d.categoryScores ?? null,
      };
      this.checked = true;
      this.setSuggestions(merged.suggestions);
    } else {
      const merged = mergeFast(this.suggestions, incoming, version, this.rulesVersion);
      this.checked = true;
      if (merged) {
        this.rulesVersion = merged.rulesVersion;
        this.setSuggestions(merged.suggestions);
      }
    }
    this.host.changed(this);
  }

  private fail(r: EngineError) {
    if (r.offline) {
      this.offline = true;
      this.suggestions = [];
      this.rects.clear();
      this.dirtyDom();
    } else {
      this.error = r.error || "The engine returned an error.";
    }
    // Retry later; any keystroke retries sooner through the normal debounce.
    if (!this.retryTimer) {
      const delay = this.retryDelay;
      this.retryDelay = nextRetry(this.retryDelay);
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (!this.destroyed && this.el.isConnected && this.hasText) this.checkNow();
      }, delay);
    }
    this.host.changed(this);
  }

  /** Replace the shown suggestions (filtered by dictionary / dismissed / validity). */
  setSuggestions(list: Suggestion[]) {
    const st = this.host.settings();
    const next = filterSuggestions(list, this.text, { dictionary: st.dictionary, dismissed: this.dismissed })
      .filter((s) => !this.adapter.touchesFixed?.(s.start, s.end));
    if (sameSuggestions(next, this.suggestions)) return;
    this.suggestions = next;
    this.dirtyDom();
    this.host.changed(this);
  }

  /** Re-apply filters to the current list (dictionary changed, something dismissed). */
  refilter() {
    this.setSuggestions(this.suggestions);
  }

  remove(id: string) {
    const next = this.suggestions.filter((s) => s.id !== id);
    if (next.length === this.suggestions.length) return;
    this.suggestions = next;
    this.dirtyDom();
    this.host.changed(this);
  }

  find(id: string): Suggestion | undefined {
    return this.suggestions.find((s) => s.id === id);
  }

  // ------------------------------------------------------------------ geometry

  private dirtyDom() {
    this.domDirty = true;
    this.hitCache = null;
  }

  invalidateGeometry() {
    this.rects.clear();
    this.dirtyDom();
  }

  /**
   * Re-evaluate what positions/clips the field: a position:fixed ancestor (use
   * viewport coordinates), scroll containers that clip it, text alignment.
   */
  refreshStructure() {
    if (!this.el.isConnected) return;
    const cs = getComputedStyle(this.el);
    let fixed = cs.position === "fixed";
    this.fieldClips = this.adapter.kind !== "contenteditable" || cs.overflowX !== "visible" || cs.overflowY !== "visible";
    this.linesInOrder = this.adapter.kind === "textarea" && cs.writingMode === "horizontal-tb";
    this.alignStable = cs.direction !== "rtl" && /^(start|left|-webkit-auto|-webkit-left)$/.test(cs.textAlign);
    const clips: Element[] = [];
    if (!fixed) {
      const html = document.documentElement, body = document.body;
      for (let n = composedParent(this.el); n && n !== html && n !== body; n = composedParent(n)) {
        const c = getComputedStyle(n);
        if (c.display !== "contents" && (c.overflowX !== "visible" || c.overflowY !== "visible")) clips.push(n);
        if (c.position === "fixed") { fixed = true; break; }
      }
    }
    if (fixed !== this.fixed) { this.fixed = fixed; this.cStyle = {}; }
    this.clipAncestors = clips;
    // Scroll events are not composed, so listen on the field and its scroll containers directly
    // (the document-level capture listener misses scrolls inside shadow roots).
    const targets = [this.el, ...clips];
    if (targets.length !== this.scrollTargets.length || targets.some((t, i) => t !== this.scrollTargets[i])) {
      for (const t of this.scrollTargets) t.removeEventListener("scroll", this.onScroll);
      for (const t of targets) t.addEventListener("scroll", this.onScroll, { passive: true });
      this.scrollTargets = targets;
    }
  }

  /** Read phase: field box, scroll offsets and clip (no DOM writes). */
  readGeometry() {
    const el = this.el;
    if (!el.isConnected) { this.geo = null; return; }
    const fr = el.getBoundingClientRect();
    const ow = el.offsetWidth, oh = el.offsetHeight;
    const sx = ow ? fr.width / ow : 1;
    const sy = oh ? fr.height / oh : 1;
    const cw = el.clientWidth, ch = el.clientHeight;
    // Boxes are kept in viewport pixels, so a new zoom or scale makes them all wrong.
    if (this.geo && (Math.abs(this.geo.sx - sx) > 0.001 || Math.abs(this.geo.sy - sy) > 0.001)) this.rects.clear();
    const pad: Box = { x: fr.left + el.clientLeft * sx, y: fr.top + el.clientTop * sy, w: cw * sx, h: ch * sy + 2 };
    let outer: Box | null = null;
    for (const a of this.clipAncestors) {
      if (!a.isConnected) continue;
      const r = a.getBoundingClientRect();
      const b: Box = { x: r.left + a.clientLeft, y: r.top + a.clientTop, w: a.clientWidth, h: a.clientHeight };
      outer = outer ? intersect(outer, b) : b;
    }
    const clip = this.fieldClips ? (outer ? intersect(outer, pad) : pad) : outer;
    this.geo = {
      fr, sx, sy, sl: el.scrollLeft, st: el.scrollTop, cw, ch, clip, outer,
      visible: (fr.width > 0 || fr.height > 0) && (!clip || (clip.w > 0 && clip.h > 0)) && !isInvisible(el),
    };
  }

  /**
   * Nothing announces a change of font, spacing, alignment or a style inside an
   * editor, so compare a sample of cached boxes with where the text is now.
   */
  private moved(ox: number, oy: number): boolean {
    const step = Math.max(1, Math.ceil(this.suggestions.length / VERIFY_SAMPLE));
    for (let i = 0; i < this.suggestions.length; i += step) {
      const s = this.suggestions[i]!;
      const cached = this.rects.get(rectKey(s));
      if (!cached) continue;
      const now = this.adapter.rangeRects(s.start, s.end);
      if (now.length !== cached.length) return true;
      if (now.some((r, j) => {
        const b = cached[j]!;
        return Math.abs(r.left - ox - b.x) > 0.75 || Math.abs(r.top - oy - b.y) > 0.75 || Math.abs(r.width - b.w) > 0.75 || Math.abs(r.height - b.h) > 0.75;
      })) return true;
    }
    return false;
  }

  /** The part of the field on screen, in content coordinates, with `screens` of margin above and below. Everything, in a short text. */
  private nearView(g: Geo, screens = 1): { top: number; bottom: number } {
    if (this.suggestions.length <= DRAW_ALL) return { top: -Infinity, bottom: Infinity };
    const oy = g.fr.top - g.st * g.sy;
    const top = Math.max(g.clip?.y ?? 0, 0);
    const bottom = Math.min(g.clip ? g.clip.y + g.clip.h : innerHeight, innerHeight);
    const margin = Math.max(bottom - top, 200) * screens;
    return { top: top - oy - margin, bottom: bottom - oy + margin };
  }

  /** Measure suggestions that have no cached boxes; `verify` also re-checks a sample of the cached ones. */
  measure(verify = false): boolean {
    const g = this.geo;
    if (!g || !g.visible || this.destroyed) return false;
    if (this.adapter.text !== this.text) { this.host.changed(this); return false; } // re-read mid-edit: sync in the next frame
    if (this.adapter.kind !== "contenteditable") {
      const h = this.adapter.kind === "input" ? g.ch : -1;
      if (g.cw !== this.measuredW || h !== this.measuredH) { this.rects.clear(); this.measuredW = g.cw; this.measuredH = h; }
    }
    let changed = false;
    const ox = g.fr.left - g.sl * g.sx;
    const oy = g.fr.top - g.st * g.sy;
    if (verify && this.moved(ox, oy)) this.rects.clear();
    const boxesOf = (s: Suggestion): Box[] => {
      const k = rectKey(s);
      let boxes = this.rects.get(k);
      if (!boxes) {
        boxes = this.adapter.rangeRects(s.start, s.end).map((r) => ({ x: r.left - ox, y: r.top - oy, w: r.width, h: r.height }));
        this.rects.set(k, boxes);
        changed = true;
      }
      return boxes;
    };
    if (this.linesInOrder && g.clip) {
      // Every edit moves all the text after it, so a long text would re-measure hundreds of
      // underlines per keystroke. Measure those within a screen of view; scrolling measures the rest.
      const near = this.nearView(g);
      const from = firstBelow(this.suggestions, (s) => boxesOf(s).at(-1), near.top);
      for (let i = from; i < this.suggestions.length; i++) {
        const y = boxesOf(this.suggestions[i]!)[0]?.y;
        if (y !== undefined && y > near.bottom) break;
      }
    } else for (const s of this.suggestions) boxesOf(s);
    if (this.rects.size > this.suggestions.length) {
      const keep = new Set(this.suggestions.map(rectKey));
      for (const k of this.rects.keys()) if (!keep.has(k)) this.rects.delete(k);
    }
    if (changed) this.dirtyDom();
    return changed;
  }

  /** Viewport box of a content-coordinate box, using the last geometry. */
  toViewport(b: Box): Box {
    const g = this.geo!;
    return { x: b.x + g.fr.left - g.sl * g.sx, y: b.y + g.fr.top - g.st * g.sy, w: b.w, h: b.h };
  }

  /** Suggestion under a viewport point (only inside the field's visible part), with its viewport box. */
  hit(x: number, y: number): Hit<Suggestion> | null {
    const g = this.geo;
    if (!g || !g.visible || !this.suggestions.length) return null;
    if (g.clip && !(x >= g.clip.x && x <= g.clip.x + g.clip.w && y >= g.clip.y - 1 && y <= g.clip.y + g.clip.h + 3)) return null;
    if (!this.hitCache) {
      this.hitCache = [];
      for (const s of this.suggestions) {
        const rs = this.rects.get(rectKey(s));
        if (rs?.length) this.hitCache.push({ item: s, rects: rs, span: s.end - s.start });
      }
    }
    const ox = g.fr.left - g.sl * g.sx;
    const oy = g.fr.top - g.st * g.sy;
    const r = hitTest(this.hitCache, x - ox, y - oy);
    return r ? { item: r.item, rect: { x: r.rect.x + ox, y: r.rect.y + oy, w: r.rect.w, h: r.rect.h } } : null;
  }

  // ------------------------------------------------------------------ rendering (write phase)

  /** Write phase. `origin` = viewport position of Quill's root (document 0,0). */
  render(origin: { x: number; y: number }, hoverId: string | null, show: boolean) {
    const g = this.geo;
    const c = this.container;
    if (!show || !g || !g.visible || !this.suggestions.length) {
      setStyle(c, this.cStyle, "display", "none");
      // Nothing left to show: drop the old nodes rather than keep them hidden.
      if (!this.suggestions.length && this.ulEls.size) {
        for (const arr of this.ulEls.values()) for (const d of arr) d.remove();
        this.ulEls.clear();
        for (const d of this.hlEls) d.remove();
        this.hlEls = [];
        this.hlKey = "";
        this.domDirty = true;
      }
      return;
    }
    setStyle(c, this.cStyle, "display", "block");
    const box = g.clip ?? { x: g.fr.left, y: g.fr.top, w: 0, h: 0 };
    const ox = this.fixed ? 0 : origin.x;
    const oy = this.fixed ? 0 : origin.y;
    setStyle(c, this.cStyle, "position", this.fixed ? "fixed" : "absolute");
    setStyle(c, this.cStyle, "left", px(box.x - ox));
    setStyle(c, this.cStyle, "top", px(box.y - oy));
    setStyle(c, this.cStyle, "width", px(box.w));
    setStyle(c, this.cStyle, "height", px(box.h));
    setStyle(c, this.cStyle, "overflow", g.clip ? "hidden" : "visible");
    const tx = g.fr.left - g.sl * g.sx - box.x;
    const ty = g.fr.top - g.st * g.sy - box.y;
    setStyle(this.inner, this.iStyle, "transform", `translate(${px(tx)}, ${px(ty)})`);

    const seen = this.nearView(g, 0);
    if (seen.top < this.drawn.top || seen.bottom > this.drawn.bottom) this.domDirty = true;

    if (this.domDirty) {
      this.domDirty = false;
      this.drawn = this.nearView(g);
      this.hlKey = "";
      const want = new Set<string>();
      for (const s of this.suggestions) {
        const boxes = this.rects.get(rectKey(s));
        if (!boxes?.some((b) => b.y + b.h >= this.drawn.top && b.y <= this.drawn.bottom)) continue;
        // Nodes are keyed by id, which survives shifts: typing earlier in a long
        // text only moves the underlines after the caret instead of rebuilding them.
        const k = this.elKey(s, want);
        want.add(k);
        let arr = this.ulEls.get(k);
        if (!arr) { arr = []; this.ulEls.set(k, arr); }
        while (arr.length < boxes.length) {
          const d = h("div", { class: "q-ul", "data-sid": s.id, "data-cat": s.category, "data-original": s.original });
          this.inner.appendChild(d);
          arr.push(d);
        }
        while (arr.length > boxes.length) arr.pop()!.remove();
        // More severe categories draw on top; sentence-level (long) suggestions underneath.
        const z = String(8 - CATEGORY_ORDER[s.category] * 2 - (s.end - s.start > 40 ? 1 : 0));
        boxes.forEach((b, i) => {
          const st = arr![i].style;
          st.left = px(b.x);
          st.top = px(b.y + b.h - 1);
          st.width = px(b.w);
          st.zIndex = z;
        });
      }
      for (const [k, arr] of this.ulEls) if (!want.has(k)) { for (const d of arr) d.remove(); this.ulEls.delete(k); }
    }

    // Soft tint behind the hovered suggestion.
    const hs = hoverId ? this.find(hoverId) : undefined;
    const hboxes = hs ? this.rects.get(rectKey(hs)) : undefined;
    const key = hs && hboxes ? `${rectKey(hs)}` : "";
    if (key !== this.hlKey) {
      this.hlKey = key;
      for (const d of this.hlEls) d.remove();
      this.hlEls = [];
      if (hs && hboxes) {
        for (const b of hboxes) {
          const d = h("div", { class: "q-hl", "data-cat": hs.category, "data-sid": hs.id });
          d.style.left = px(b.x - 1);
          d.style.top = px(b.y);
          d.style.width = px(b.w + 2);
          d.style.height = px(b.h + 1);
          this.inner.insertBefore(d, this.inner.firstChild);
          this.hlEls.push(d);
        }
      }
    }
  }

  /** DOM key for a suggestion's underline nodes: its id, or id+position if the id is taken. */
  private elKey(s: Suggestion, taken?: Set<string>): string {
    return taken?.has(s.id) ? `${s.id}@${s.start}` : s.id;
  }

  /** Briefly pulse a suggestion's underline (side panel "focus"). */
  flash(id: string) {
    const s = this.find(id);
    if (!s) return;
    const arr = this.ulEls.get(this.elKey(s)) ?? [];
    for (const d of arr) { d.classList.remove("q-flash"); void d.offsetWidth; d.classList.add("q-flash"); }
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => { for (const d of arr) d.classList.remove("q-flash"); }, 1300);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearTimers();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.mo?.disconnect();
    this.ro?.disconnect();
    for (const t of this.scrollTargets) t.removeEventListener("scroll", this.onScroll);
    this.scrollTargets = [];
    this.container.remove();
    this.adapter.destroy();
  }
}
