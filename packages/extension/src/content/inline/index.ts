// Inline checker: finds the text fields the user works in, checks them with the
// engine while they type, draws underlines, the hover card and the floating
// badge, and serves the side panel's commands for the active field.
//
// Nothing is ever inserted into the page's DOM except Quill's own shadow root;
// focus and the caret are never moved except when the user accepts a change.
import type { Category, Suggestion } from '../../shared/contract';
import type { DocState, PanelCommand, UndoBatch } from '../../shared/messages';
import { emptyCounts } from '../../shared/messages';
import { UNDO_ALL_MS, invertEdits, type BatchEdit, movedBy } from './batch';
import { addToDictionary, hostOf, type Settings } from '../../shared/settings';
import { engine } from '../../shared/client';
import type { ContentContext, ContentController, FieldSessionHandle } from '../context';
import type { UiRoot } from '../ui/root';
import type { Offsets } from '../adapters/types';
import { createAdapter, editableRoot, isLocked } from '../adapters/fields';
import css from './inline.css?inline';
import { Session, type SessionHost } from './session';
import { HoverCard } from './card';
import { Badge, BADGE_INSET, BADGE_MIN_H, BADGE_MIN_W, BADGE_SIZE } from './badge';
import {
  badgeView,
  byPosition,
  contains,
  countByCategory,
  dismissKey,
  feedbackFingerprint,
  type Box,
} from './logic';
import { deepActiveElement } from './dom';

export type InlineController = ContentController & {
  sessionFor(el: Element | null): FieldSessionHandle | null;
  activeSession(): FieldSessionHandle | null;
};

/** How long the side panel offers "Undo all" after a batch. */

type Batch = {
  id: string;
  s: Session;
  before: string;
  after: string;
  edits: BatchEdit[];
  expired: boolean;
};

const SIDEBAR_HINT = 'Press Alt+Shift+Q to open the Quill sidebar';

type Snapshot = { dictionary: string; language: string; goals: string; showBadge: boolean };
const snap = (s: Settings): Snapshot => ({
  dictionary: JSON.stringify(s.dictionary),
  language: s.language,
  goals: JSON.stringify(s.goals),
  showBadge: s.showBadge,
});

export function startInline(ctx: ContentContext): InlineController {
  const sessions = new Map<HTMLElement, Session>();
  let focused: Session | null = null;
  let active: Session | null = null;
  let badgeOwner: Session | null = null;
  let destroyed = false;
  let prev = snap(ctx.settings);
  let lastBatch: Batch | null = null;
  let batchCounter = 0;
  let batchRunning = false;
  let batchTimer: ReturnType<typeof setTimeout> | null = null;

  // ---------------------------------------------------------------- UI (lazy: no shadow root until a field is used)
  let ui: UiRoot | null = null;
  let card: HoverCard | null = null;
  let badge: Badge | null = null;
  const getUi = (): UiRoot => {
    if (ui) return ui;
    ui = ctx.ui;
    ui.addStyle('inline', css);
    ui.onMoved(() => {
      // An element moved from under the pointer never gets its mouseleave.
      if (card) card.hovered = false;
      if (badge) badge.hovered = false;
      relayout();
    });
    card = new HoverCard(ui.floating, {
      accept: (s, r) => {
        const o = ownerOfCard();
        if (o) void accept(o, s, r);
      },
      dismiss: (s) => {
        const o = ownerOfCard();
        if (o) dismiss(o, s);
      },
      neverShow: (s) => {
        const o = ownerOfCard();
        if (o) neverShow(o, s);
      },
      acceptAll: (category) => {
        const o = ownerOfCard();
        if (o) void runBatch(() => fixAll(o, category)).catch(() => {});
      },
      addToDictionary: (s) => {
        void addWord(s.original);
      },
      explain: async (s) => {
        const o = ownerOfCard();
        const r = await engine({ kind: 'explain', body: { text: o?.text ?? '', suggestion: s } });
        return r.ok && r.data.explanation ? r.data : null;
      },
      nextFlag: (s) => {
        const o = ownerOfCard();
        if (o) void focusNextFlag(o, s);
      },
      position: (s) => {
        const o = ownerOfCard();
        if (!o) return null;
        const sorted = [...o.suggestions].sort((a, b) => a.start - b.start || a.end - b.end);
        const i = sorted.findIndex((x) => x.id === s.id);
        return i < 0 ? null : { index: i, total: sorted.length };
      },
      openPanel: () => openPanel(true),
      hoverChange: (over) => {
        if (!over) card?.scheduleHide();
        schedule();
      },
    });
    badge = new Badge(
      ui.floating,
      () => openPanel(false),
      () => schedule(),
    );
    return ui;
  };

  const ownerOfCard = (): Session | null => {
    const id = card?.ownerId ?? card?.fadingFor;
    if (!id) return null;
    for (const s of sessions.values()) if (s.id === id) return s;
    return null;
  };

  // ---------------------------------------------------------------- frame loop (all DOM work batched per animation frame)
  let raf = 0;
  let inFrame = false;
  let geoPending = true;
  let mouseMoved = false;
  let selPending = false;
  let publishPending = false;
  const dirty = new Set<Session>();
  let origin = { x: 0, y: 0 };
  const mouse = { x: -1, y: -1 };
  let hover: { s: Session; sug: Suggestion; box: Box } | null = null;
  let showTimer: ReturnType<typeof setTimeout> | null = null;

  /** A schedule() during a frame: run one more frame afterwards instead of dropping the request. */
  let again = false;
  const schedule = () => {
    if (inFrame) {
      again = true;
      return;
    }
    if (!raf && !destroyed) raf = requestAnimationFrame(frame);
  };

  const host: SessionHost = {
    settings: () => ctx.settings,
    changed(s) {
      geoPending = true;
      if (s === active) publishPending = true;
      schedule();
    },
    invalidate(_s, scrolled) {
      geoPending = true;
      if (scrolled && card?.visible) hideCard();
      schedule();
    },
  };

  /** Something may have restyled or revealed a field: check positions in the next frame. */
  let verifyPending = false;
  const verify = () => {
    if (!sessions.size) return;
    geoPending = verifyPending = true;
    schedule();
  };

  const needsGeometry = (s: Session) =>
    s.suggestions.length > 0 || s === badgeOwner || s === focused;

  function frame() {
    raf = 0;
    if (destroyed) return;
    inFrame = true;
    try {
      // 1. Text: re-read fields that changed, shift suggestions through the edit.
      for (const s of dirty) if (!s.destroyed) s.sync();
      dirty.clear();
      for (const s of sessions.values()) if (s.adapter.text !== s.text) s.sync();

      badgeOwner = focused ?? (badgeOwner && (badge?.hovered || card?.hovered) ? badgeOwner : null);
      if (badgeOwner?.destroyed) badgeOwner = null;

      // 2. Geometry reads (no writes in between).
      if (geoPending) {
        geoPending = false;
        if (ui) {
          const hr = ui.host.getBoundingClientRect();
          origin = { x: hr.left, y: hr.top };
        }
        for (const s of sessions.values()) if (needsGeometry(s)) s.readGeometry();
      }
      // 3. Measure what is new (mirror writes are confined to Quill's shadow root).
      for (const s of sessions.values()) if (s.suggestions.length) s.measure(verifyPending);
      verifyPending = false;

      // 4. Selection tracking for side-panel insert/getSelection.
      if (selPending) {
        selPending = false;
        if (focused) {
          const sel = focused.adapter.getSelection();
          if (sel) focused.lastSelection = sel;
        }
      }

      // 5. Hover.
      if (mouseMoved) {
        mouseMoved = false;
        updateHover();
      }

      // 6. Writes.
      for (const s of sessions.values()) s.render(origin, highlightFor(s), true);
      renderBadge();

      // 7. Side panel.
      if (publishPending) {
        publishPending = false;
        publishActive();
      }
    } finally {
      inFrame = false;
      if (again) {
        again = false;
        schedule();
      }
    }
  }

  function highlightFor(s: Session): string | null {
    if (card?.visible && card.ownerId === s.id) return card.suggestion!.id;
    if (hover && hover.s === s) return hover.sug.id;
    return null;
  }

  function renderBadge() {
    if (!badge) return;
    const s = badgeOwner;
    const g = s?.geo;
    if (
      !s ||
      !g ||
      !g.visible ||
      !ctx.settings.showBadge ||
      g.fr.width < BADGE_MIN_W ||
      g.fr.height < BADGE_MIN_H
    ) {
      badge.render(null, null);
      return;
    }
    const fr = g.fr;
    const x = fr.right - BADGE_INSET - BADGE_SIZE;
    const y =
      fr.height >= BADGE_SIZE + 2 * BADGE_INSET
        ? fr.bottom - BADGE_INSET - BADGE_SIZE
        : fr.top + (fr.height - BADGE_SIZE) / 2;
    // Hidden when its corner is scrolled out of a scroll container.
    if (g.outer && !contains(g.outer, x + BADGE_SIZE / 2, y + BADGE_SIZE / 2)) {
      badge.render(null, null);
      return;
    }
    const ox = s.fixed ? 0 : origin.x;
    const oy = s.fixed ? 0 : origin.y;
    badge.render(
      { x: x - ox, y: y - oy, fixed: s.fixed },
      badgeView(s.status, s.suggestions, s.checked, s.error),
    );
  }

  // ---------------------------------------------------------------- hover card

  function hitAt(x: number, y: number): { s: Session; sug: Suggestion; box: Box } | null {
    let best: { s: Session; sug: Suggestion; box: Box } | null = null;
    for (const s of sessions.values()) {
      const h = s.hit(x, y);
      if (h && (!best || h.item.end - h.item.start < best.sug.end - best.sug.start))
        best = { s, sug: h.item, box: h.rect };
    }
    return best;
  }

  function clearShowTimer() {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
  }

  function updateHover() {
    if (!card) return;
    if (card.hovered || badge?.hovered) {
      card.cancelHide();
      return;
    }
    const hit = mouse.x < 0 ? null : hitAt(mouse.x, mouse.y);
    if (hit) {
      card.cancelHide();
      const same = hover && hover.s === hit.s && hover.sug.id === hit.sug.id;
      hover = hit;
      if (same) return;
      clearShowTimer();
      if (card.visible && card.isFor(hit.s.id, hit.sug)) return;
      const target = hit;
      showTimer = setTimeout(
        () => {
          showTimer = null;
          // Still over the same suggestion (later moves inside it replace `hover`
          // with a fresh hit, so compare by identity of session + suggestion id).
          const cur = hover;
          if (cur && cur.s === target.s && cur.sug.id === target.sug.id && !cur.s.destroyed)
            openCard(cur, false);
        },
        card.visible ? 90 : 150,
      );
    } else {
      if (hover) {
        hover = null;
        clearShowTimer();
      }
      if (card.visible) card.scheduleHide();
    }
  }

  function openCard(t: { s: Session; sug: Suggestion; box: Box }, pinned: boolean) {
    if (!card || !ui) return;
    const hr = ui.host.getBoundingClientRect();
    origin = { x: hr.left, y: hr.top };
    card.show(t.s.id, t.sug, t.box, origin, t.s.fixed, pinned, t.s.full?.score ?? null);
    schedule();
  }

  function hideCard() {
    clearShowTimer();
    hover = null;
    if (card?.visible) {
      card.hide();
      schedule();
    }
  }

  /**
   * Keyboard flow: move from `cur` to the next flag in the document (wrapping),
   * scroll it into view, select it, and show its card so Tab can keep cycling.
   */
  async function focusNextFlag(s: Session, cur: Suggestion): Promise<void> {
    const sorted = [...s.suggestions].sort((a, b) => a.start - b.start);
    if (sorted.length === 0) return;
    const i = sorted.findIndex((x) => x.id === cur.id);
    const next = sorted[(i < 0 ? 0 : i + 1) % sorted.length];
    if (!next || next.id === cur.id) {
      s.flash(cur.id);
      return;
    }
    await focusSuggestion(s, next);
    const rs = s.adapter.rangeRects(next.start, next.end);
    if (rs.length) {
      const r0 = rs[0];
      openCard(
        {
          s,
          sug: next,
          box: { x: r0.left, y: r0.top, w: r0.right - r0.left, h: r0.bottom - r0.top },
        },
        true,
      );
    }
  }

  // ---------------------------------------------------------------- actions

  const stat = (
    type: 'accepted' | 'dismissed',
    category: Category,
    sug?: { original: string; title: string },
    mute = false,
  ) => {
    void engine({
      kind: 'statsEvent',
      body: {
        type,
        category,
        ...(sug
          ? {
              fingerprint: feedbackFingerprint(sug),
              original: sug.original,
              title: sug.title,
            }
          : {}),
        ...(mute ? { mute: true } : {}),
      },
    });
  };

  async function accept(s: Session, sug: Suggestion, replacement: string): Promise<boolean> {
    hideCard();
    s.sync();
    const cur = s.find(sug.id) ?? sug;
    if (s.text.slice(cur.start, cur.end) !== cur.original) {
      s.checkNow();
      return false;
    }
    markActive(s);
    s.remove(cur.id);
    let ok = false;
    try {
      ok = await s.adapter.replaceRange(cur.start, cur.end, replacement);
    } catch {
      ok = false;
    }
    if (destroyed || s.destroyed) return ok;
    const changed = s.sync();
    if (!changed) s.checkNow(); // nothing happened: bring the suggestion back
    if (ok) stat('accepted', cur.category, cur);
    schedule();
    return ok;
  }

  function dismiss(s: Session, sug: Suggestion, mute = false) {
    hideCard();
    s.dismissed.add(dismissKey(sug));
    s.refilter();
    stat('dismissed', sug.category, sug, mute);
    schedule();
  }

  /** "Never show this again": hide locally now and tell the engine to mute it. */
  function neverShow(s: Session, sug: Suggestion) {
    dismiss(s, sug, true);
  }

  async function addWord(word: string) {
    hideCard();
    const w = word.trim();
    if (!w) return;
    const lw = w.toLowerCase();
    for (const s of sessions.values())
      s.setSuggestions(s.suggestions.filter((x) => x.original.trim().toLowerCase() !== lw));
    schedule();
    await addToDictionary(w);
  }

  function openPanel(fromCard: boolean) {
    void ctx.openSidePanel().then((ok) => {
      if (ok || destroyed) return;
      if (fromCard && card?.visible) card.notify(SIDEBAR_HINT);
      else badge?.flashTip(SIDEBAR_HINT);
    });
  }

  // ---------------------------------------------------------------- sessions

  function ensure(root: HTMLElement): Session {
    const existing = sessions.get(root);
    if (existing && !existing.destroyed) return existing;
    const u = getUi();
    const adapter = createAdapter(root, u.measure);
    const s: Session = new Session(adapter, host, u.decorations, () => {
      s.invalidateGeometry();
      dirty.add(s);
      geoPending = true;
      schedule();
    });
    sessions.set(root, s);
    // First time we see a field that already has text: check it right away.
    if (s.hasText) s.checkNow();
    geoPending = true;
    schedule();
    return s;
  }

  function markActive(s: Session) {
    s.lastUsed = Date.now();
    if (active !== s) {
      active = s;
      publishPending = true;
      schedule();
    }
  }

  function dropSession(s: Session) {
    if (card?.ownerId === s.id) hideCard();
    if (hover?.s === s) hover = null;
    if (lastBatch?.s === s) setBatch(null);
    s.destroy();
    sessions.delete(s.el);
    dirty.delete(s);
    if (focused === s) focused = null;
    if (badgeOwner === s) badgeOwner = null;
    if (active === s) {
      active = null;
      for (const o of sessions.values()) if (!active || o.lastUsed > active.lastUsed) active = o;
      publishPending = true;
    }
    schedule();
  }

  const isOurs = (path: EventTarget[]) =>
    path.some((n) => n instanceof HTMLElement && n.tagName === 'QUILL-ROOT');

  function targetOf(e: Event): Element | null {
    const path = e.composedPath();
    if (isOurs(path)) return null;
    const t = path[0] ?? e.target;
    if (t instanceof Element) return t;
    if (t instanceof Node) return t.parentElement;
    return null;
  }

  function fieldFor(e: Event): HTMLElement | null {
    return editableRoot(targetOf(e));
  }

  // ---------------------------------------------------------------- DOM listeners

  const offs: Array<() => void> = [];
  const on = (
    t: EventTarget,
    type: string,
    fn: (e: Event) => void,
    opts?: AddEventListenerOptions | boolean,
  ) => {
    t.addEventListener(type, fn, opts);
    offs.push(() => t.removeEventListener(type, fn, opts));
  };

  on(
    document,
    'focusin',
    (e) => {
      const root = fieldFor(e);
      if (!root) return;
      const s = ensure(root);
      focused = s;
      markActive(s);
      geoPending = true;
      schedule();
    },
    true,
  );

  on(
    document,
    'focusout',
    () => {
      setTimeout(() => {
        if (destroyed || !focused) return;
        const a = deepActiveElement();
        if (a && (a === focused.el || focused.el.contains(a))) return;
        focused = null;
        schedule();
      }, 0);
    },
    true,
  );

  on(
    document,
    'pointerdown',
    (e) => {
      const path = e.composedPath();
      if (isOurs(path)) return;
      if (card?.visible) hideCard();
      const root = fieldFor(e);
      if (root) ensure(root);
    },
    true,
  );

  on(
    document,
    'input',
    (e) => {
      const root = fieldFor(e);
      if (!root) return;
      const s = ensure(root);
      dirty.add(s);
      if (!focused) focused = s;
      markActive(s);
      if (card?.ownerId === s.id) hideCard();
      schedule();
    },
    true,
  );

  // Clicking an underlined word (caret lands inside it) opens its card.
  on(
    document,
    'click',
    (e) => {
      const me = e as MouseEvent;
      if (me.button !== 0 || me.detail > 1) return;
      const root = fieldFor(e);
      const s = root ? sessions.get(root) : undefined;
      if (!s || !s.suggestions.length) return;
      s.readGeometry();
      const hit = s.hit(me.clientX, me.clientY);
      if (!hit) return;
      const sel = s.adapter.getSelection();
      if (
        sel &&
        sel.start === sel.end &&
        sel.start >= hit.item.start &&
        sel.start <= hit.item.end
      ) {
        hover = { s, sug: hit.item, box: hit.rect };
        clearShowTimer();
        openCard(hover, true);
      }
    },
    true,
  );

  on(
    document,
    'keydown',
    (e) => {
      const k = e as KeyboardEvent;
      if (k.key === 'Escape' && card?.visible) {
        // Task 7: Esc dismisses the suggestion (and closes the card), rather than
        // merely hiding it so it pops straight back on the next hover.
        const s = card.suggestion;
        const o = ownerOfCard();
        if (s && o) dismiss(o, s);
        else hideCard();
        k.preventDefault();
        k.stopPropagation();
      }
    },
    true,
  );

  on(document, 'selectionchange', () => {
    if (!focused) return;
    selPending = true;
    schedule();
  });

  on(
    document,
    'mousemove',
    (e) => {
      const me = e as MouseEvent;
      mouse.x = me.clientX;
      mouse.y = me.clientY;
      if (!hover && !card?.visible) {
        let any = false;
        for (const s of sessions.values())
          if (s.suggestions.length) {
            any = true;
            break;
          }
        if (!any) return;
      }
      mouseMoved = true;
      schedule();
    },
    { capture: true, passive: true },
  );

  on(
    document.documentElement,
    'mouseleave',
    () => {
      mouse.x = mouse.y = -1;
      mouseMoved = true;
      schedule();
    },
    { passive: true },
  );

  on(
    window,
    'scroll',
    (e) => {
      geoPending = true;
      if (card?.visible && !card.el.contains(e.composedPath()[0] as Node)) hideCard();
      schedule();
    },
    { capture: true, passive: true },
  );

  const relayout = () => {
    for (const s of sessions.values()) {
      s.refreshStructure();
      s.invalidateGeometry();
    }
    geoPending = true;
    if (card?.visible) hideCard();
    schedule();
  };
  on(window, 'resize', relayout, { passive: true });
  if (document.fonts) on(document.fonts, 'loadingdone', relayout);

  function adoptFocusedField() {
    const root = editableRoot(deepActiveElement());
    if (!root || sessions.has(root)) return;
    const s = ensure(root);
    focused = s;
    markActive(s);
  }

  // Low-frequency housekeeping: forget removed and locked fields, pick a field
  // up again once it is unlocked under the caret, catch programmatic value changes and layout shifts.
  let ticks = 0;
  const timer = setInterval(() => {
    if (destroyed) return;
    for (const s of [...sessions.values()]) if (!s.el.isConnected || isLocked(s.el)) dropSession(s);
    adoptFocusedField();
    if (!sessions.size) return;
    ticks++;
    for (const s of sessions.values()) {
      if (s.adapter.kind !== 'contenteditable' && (s.el as HTMLTextAreaElement).value !== s.text)
        dirty.add(s);
      if (ticks % 3 === 0 && needsGeometry(s)) s.refreshStructure();
    }
    ui?.place();
    verify();
  }, 1000);
  offs.push(() => clearInterval(timer));
  // Sooner than the next tick where there is a hint: a toolbar click, the end of a transition.
  on(document, 'click', () => setTimeout(verify, 50), { capture: true, passive: true });
  on(document, 'transitionend', verify, { capture: true, passive: true });
  on(document, 'animationend', verify, { capture: true, passive: true });

  // The content script may load after the user already focused a field.
  adoptFocusedField();

  // ---------------------------------------------------------------- side panel state

  function stateOf(s: Session): DocState {
    const status = s.status;
    return {
      fieldId: s.id,
      mode: 'field',
      url: location.href,
      host: location.hostname || hostOf(document.referrer),
      title: document.title,
      text: s.text,
      suggestions: [...s.suggestions].sort(byPosition),
      score: s.full?.score ?? null,
      tone: s.full?.tone ?? [],
      counts: s.full ? countByCategory(s.suggestions) : emptyCounts(),
      stats: s.full?.stats ?? null,
      aiWriting: s.full?.aiWriting ?? null,
      categoryScores: s.full?.categoryScores ?? null,
      status,
      undoBatch: undoOffer(s),
      error:
        status === 'offline'
          ? 'Quill engine is not running.'
          : status === 'error'
            ? (s.error ?? undefined)
            : undefined,
      updatedAt: Date.now(),
    };
  }

  function liveActive(): Session | null {
    if (active && !active.destroyed && active.el.isConnected) return active;
    return null;
  }

  function publishActive() {
    const s = liveActive();
    ctx.publishState(s ? stateOf(s) : null);
  }

  // ---------------------------------------------------------------- side panel commands

  function findSuggestion(id: string): { s: Session; sug: Suggestion } | null {
    const a = liveActive();
    const x = a?.find(id);
    if (a && x) return { s: a, sug: x };
    for (const s of sessions.values()) {
      const f = s.find(id);
      if (f) return { s, sug: f };
    }
    return null;
  }

  const gone = () => Promise.reject(new Error('That suggestion is no longer available.'));

  function currentSelection(s: Session): Offsets {
    const len = s.text.length;
    const sel = s.adapter.getSelection() ?? s.lastSelection ?? { start: len, end: len };
    const start = Math.max(0, Math.min(len, sel.start));
    return { start, end: Math.max(start, Math.min(len, sel.end)) };
  }

  /** The batch is offered until it expires, is undone, or the writer undid it by hand. */
  function undoOffer(s: Session): UndoBatch | null {
    const b = lastBatch;
    if (!b || b.s !== s || b.expired || s.text === b.before) return null;
    return { id: b.id, count: b.edits.length };
  }

  function setBatch(b: Batch | null) {
    lastBatch = b;
    if (batchTimer) clearTimeout(batchTimer);
    batchTimer = b
      ? setTimeout(() => {
          batchTimer = null;
          b.expired = true;
          publishPending = true;
          schedule();
        }, UNDO_ALL_MS)
      : null;
    publishPending = true;
    schedule();
  }

  /** A batch moves the selection from word to word; put it back where the writer was. */
  function returnTo(s: Session, was: Offsets | null, edits: readonly BatchEdit[]) {
    if (!was || !edits.length) return;
    try {
      s.adapter.select(movedBy(was.start, edits), movedBy(was.end, edits));
    } catch {
      /* the editor rebuilt itself */
    }
  }

  /** One batch at a time: two interleaved ones would each edit text the other has moved. */
  async function runBatch<T>(fn: () => Promise<T>): Promise<T> {
    if (batchRunning) throw new Error('Quill is still changing this text. Try again in a moment.');
    batchRunning = true;
    try {
      return await fn();
    } finally {
      batchRunning = false;
    }
  }

  async function undoFixAll(batchId: string): Promise<{ undone: number }> {
    const b = lastBatch;
    if (!b || b.id !== batchId || b.expired)
      throw new Error(
        'That can no longer be undone here. Press Ctrl/Cmd+Z in the text box instead.',
      );
    const { s } = b;
    if (s.destroyed || !s.el.isConnected) {
      setBatch(null);
      throw new Error('That text box is no longer on the page.');
    }
    hideCard();
    const text = s.adapter.read();
    if (text !== b.after && text !== b.before) {
      throw new Error(
        'The text changed since Fix all, so nothing was undone. Press Ctrl/Cmd+Z in the text box instead.',
      );
    }
    if (text === b.after) {
      const was = s.adapter.getSelection() ?? s.lastSelection;
      const undo = invertEdits(b.edits);
      for (const e of undo) {
        if (destroyed || s.destroyed) break;
        const now = s.adapter.read();
        if (now.slice(e.start, e.end) !== e.original) break;
        if (!(await s.adapter.replaceRange(e.start, e.end, e.replacement).catch(() => false)))
          break;
      }
      if (!destroyed && !s.destroyed && s.adapter.read() === b.before) returnTo(s, was, undo);
    }
    if (destroyed || s.destroyed) throw new Error('That text box is no longer on the page.');
    const restored = s.adapter.read() === b.before;
    setBatch(null);
    s.sync();
    s.checkNow();
    markActive(s);
    if (!restored)
      throw new Error(
        'Quill couldn’t undo every fix. Press Ctrl/Cmd+Z in the text box to undo the rest.',
      );
    return { undone: b.edits.length };
  }

  async function fixAll(s: Session, category: Category): Promise<{ applied: number }> {
    hideCard();
    s.sync();
    const before = s.text;
    const was = s.adapter.getSelection() ?? s.lastSelection;
    let expected = before;
    const edits: BatchEdit[] = [];
    const list = s.suggestions
      .filter((x) => x.category === category && x.replacements.length > 0)
      .sort((a, b) => b.start - a.start);
    let applied = 0;
    let limit = Infinity;
    for (const x of list) {
      if (destroyed || s.destroyed) break;
      if (x.end > limit) continue; // overlaps one already applied
      const text = s.adapter.read();
      if (text.slice(x.start, x.end) !== x.original) continue;
      let ok = false;
      try {
        ok = await s.adapter.replaceRange(x.start, x.end, x.replacements[0]);
      } catch {
        ok = false;
      }
      if (!ok) continue; // the suggestion stays: the text still has the mistake
      s.remove(x.id);
      applied++;
      limit = x.start;
      edits.push({
        start: x.start,
        end: x.end,
        original: x.original,
        replacement: x.replacements[0],
      });
      expected = expected.slice(0, x.start) + x.replacements[0] + expected.slice(x.end);
      stat('accepted', x.category);
    }
    if (!s.destroyed) {
      if (!s.sync()) s.checkNow();
      if (s.text === expected) returnTo(s, was, edits);
      // Offer the undo only when the field holds exactly the text this batch produced.
      if (applied)
        setBatch(
          s.text === expected
            ? { id: `b${++batchCounter}`, s, before, after: expected, edits, expired: false }
            : null,
        );
    }
    markActive(s);
    schedule();
    return { applied };
  }

  async function focusSuggestion(s: Session, sug: Suggestion): Promise<{ ok: true }> {
    hideCard();
    markActive(s);
    const el = s.el;
    const vh = window.innerHeight;
    const fr = el.getBoundingClientRect();
    if (fr.bottom < 0 || fr.top > vh)
      el.scrollIntoView({ block: fr.height > vh * 0.8 ? 'start' : 'center', inline: 'nearest' });
    s.sync();
    const cur = s.find(sug.id) ?? sug;
    let rs = s.adapter.rangeRects(cur.start, cur.end);
    if (rs.length) {
      const f = el.getBoundingClientRect();
      const top = f.top + el.clientTop,
        left = f.left + el.clientLeft;
      const r0 = rs[0];
      if (
        el.scrollHeight > el.clientHeight + 1 &&
        (r0.top < top || r0.bottom > top + el.clientHeight)
      ) {
        const next = el.scrollTop + r0.top - top - el.clientHeight / 3;
        // Within a line of the start, go all the way: a few px of scroll only clips the first line.
        el.scrollTop = next < r0.height ? 0 : next;
      }
      if (
        el.scrollWidth > el.clientWidth + 1 &&
        (r0.left < left || r0.right > left + el.clientWidth)
      ) {
        el.scrollLeft += r0.left - left - el.clientWidth / 3;
      }
      rs = s.adapter.rangeRects(cur.start, cur.end);
      const r1 = rs[0];
      if (r1 && (r1.top < 0 || r1.bottom > vh))
        window.scrollBy({ top: r1.top - vh / 3, behavior: 'instant' as ScrollBehavior });
    }
    s.adapter.select(cur.start, cur.end);
    focused = s;
    geoPending = true;
    schedule();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!s.destroyed) s.flash(cur.id);
      }),
    );
    return { ok: true };
  }

  function handleCommand(cmd: PanelCommand): Promise<unknown> | undefined {
    switch (cmd.kind) {
      case 'apply': {
        const f = findSuggestion(cmd.suggestionId);
        if (!f) return gone();
        const r = f.sug.replacements[cmd.replacementIndex ?? 0];
        if (r === undefined)
          return Promise.reject(new Error('This suggestion has no replacement.'));
        return accept(f.s, f.sug, r).then((applied) => ({ applied }));
      }
      case 'dismiss': {
        const f = findSuggestion(cmd.suggestionId);
        if (!f) return gone();
        dismiss(f.s, f.sug, cmd.mute === true);
        return Promise.resolve({ ok: true });
      }
      case 'addToDictionary': {
        return addWord(cmd.word).then(() => ({ ok: true }));
      }
      case 'fixAll': {
        const s = liveActive();
        if (!s) return undefined;
        return runBatch(() => fixAll(s, cmd.category));
      }
      case 'undoFixAll':
        // Broadcasts reach every frame: stay silent unless the batch is ours.
        if (!lastBatch) return undefined;
        return runBatch(() => undoFixAll(cmd.batchId));
      case 'focus': {
        const f = findSuggestion(cmd.suggestionId);
        if (!f) return gone();
        return focusSuggestion(f.s, f.sug);
      }
      case 'recheck': {
        const s = liveActive();
        if (!s) return undefined;
        s.recheck();
        return Promise.resolve({ ok: true });
      }
      case 'insertText': {
        const s = liveActive();
        if (!s) return undefined;
        const sel = currentSelection(s);
        const start = cmd.replaceSelection ? sel.start : sel.end;
        return s.adapter.replaceRange(start, sel.end, cmd.text).then((ok) => {
          s.sync();
          return { ok };
        });
      }
      case 'getSelectionText': {
        const s = liveActive();
        if (!s) return undefined;
        s.sync();
        const sel = currentSelection(s);
        return Promise.resolve({
          text: s.text.slice(sel.start, sel.end),
          start: sel.start,
          end: sel.end,
        });
      }
    }
    return undefined;
  }

  // ---------------------------------------------------------------- controller

  return {
    sessionFor(el) {
      if (destroyed) return null;
      const root = editableRoot(el);
      return root ? ensure(root) : null;
    },
    activeSession: () => liveActive(),
    handleCommand,
    republish: () => publishActive(),
    onSettings(s: Settings) {
      const next = snap(s);
      const dictChanged = next.dictionary !== prev.dictionary;
      const recheck = dictChanged || next.language !== prev.language || next.goals !== prev.goals;
      prev = next;
      if (dictChanged) for (const x of sessions.values()) x.refilter();
      if (recheck)
        for (const x of sessions.values()) if (x.el.isConnected && x.hasText) x.checkNow();
      geoPending = true;
      schedule();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      clearShowTimer();
      if (batchTimer) clearTimeout(batchTimer);
      for (const off of offs) off();
      for (const s of sessions.values()) s.destroy();
      sessions.clear();
      card?.destroy();
      badge?.destroy();
      ctx.publishState(null);
    },
  };
}
