// Rewrite module: the "Rewrite with AI" selection button + panel, and the
// "Draft a reply" / "Write with AI" pill + panel. Everything is drawn in Quill's
// shadow root (ctx.ui.floating) with position: fixed, in viewport coordinates.
import { h, render, type VNode } from "preact";
import css from "./rewrite.css?inline";
import type { ContentContext, ContentController } from "../context";
import type { Offsets } from "../adapters/types";
import { editableRoot } from "../adapters/fields";
import { engine } from "../../shared/client";
import { updateSettings, withStyleSample, goalsForHost, voiceInstruction, type Settings } from "../../shared/settings";
import type { Quality, RewriteMode } from "../../shared/contract";
import { FieldAccess, type Field } from "./fields";
import { ReplyPanel, RewritePanel } from "./panel";
import { SPARKLE_PEN, iconElement } from "./icons";
import { fitToSelection, flattenForInput, isRewritable, planInsertBelow, planReplyInsert, relocate, splitByStyle, type Edit } from "./ranges";
import { intersect, placePanel, placePill, placeSelectionButton, toBox, unionBox, type Box } from "./position";
import { buildReplyContext, gmailMode, isGmailBody, isGmailHost, type ReplyContext } from "./replyContext";

const BTN_SIZE = 30;
const PILL_H = 28;
const PANEL_W = 384;
const PAGE_SELECTION_TTL = 5 * 60_000;

const GONE = "The text you selected has changed, so Quill can't find it any more. Select it again and retry.";
const FAILED = "This field didn't accept the change. Use Copy and paste it instead.";

const SOURCE_LABEL: Record<ReplyContext["source"], string> = {
  gmail: "From this thread", x: "From the post", post: "From the post above", page: "From this page", none: "Context",
};

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
const viewportBox = (): Box => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
const visibleBox = (el: Element): Box | null => intersect(toBox(el.getBoundingClientRect()), viewportBox());
const near = (r: Box, b: Box) => r.bottom > b.top - 1 && r.top < b.bottom + 1 && r.right > b.left - 1 && r.left < b.right + 1;

type Btn = { wrap: HTMLElement; field: Field; sel: Offsets; key: string };
type Pill = { wrap: HTMLElement; field: Field; label: string; text: HTMLElement };
type Panel = { wrap: HTMLElement; field: Field; anchor(): Box | null; restore(): void; ro: ResizeObserver | null; placed: boolean };

export function startRewrite(ctx: ContentContext): ContentController {
  const fields = new FieldAccess(ctx);
  const gmail = isGmailHost(location.hostname);
  let destroyed = false;
  let hostEl: HTMLElement | null = null;
  let btn: Btn | null = null;
  let pill: Pill | null = null;
  let panel: Panel | null = null;
  /** A selection the user dismissed (Esc / closed the panel): don't pop the button again for it. */
  let suppressed: { root: HTMLElement; key: string } | null = null;
  /** Field whose pill the user dismissed with Esc (until it is focused again). */
  let pillDismissed: HTMLElement | null = null;
  let pointerDown = false;
  let pageSel = { text: "", at: 0 };
  /** Last field the user focused: side-panel commands ("Improve it", "Make it
   * read human") arrive after that click blurred the page, so improveAll falls
   * back to it when the live focus is gone. */
  let lastFieldRoot: HTMLElement | null = null;

  const ui = () => {
    const u = ctx.ui;
    u.addStyle("rewrite", css);
    hostEl = u.host;
    return u;
  };
  const eventIsOurs = (e: Event) => !!hostEl && e.composedPath().includes(hostEl);
  const deepActive = (): Element | null => {
    let a = document.activeElement;
    while (a && a !== hostEl && a.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return a;
  };
  const activeField = (): Field | null => {
    const a = deepActive();
    if (!a || a === hostEl) return null;
    return fields.get(a);
  };
  /** Identifies a selection by position and content: changed text under it counts as a new selection. */
  const selKey = (sel: Offsets, text: string) => `${sel.start}:${sel.end}:${text.length}:${text.slice(sel.start, sel.end)}`;

  // ---------------------------------------------------------------- selection button

  function trackPageSelection() {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return;
    const a = deepActive();
    if (a && a !== hostEl && editableRoot(a)) return; // the selection belongs to a field
    const n = s.anchorNode;
    const el = n instanceof Element ? n : n?.parentElement;
    if (!el || editableRoot(el)) return;
    const t = s.toString().trim();
    if (t.length >= 2) pageSel = { text: t.slice(0, 4000), at: Date.now() };
  }

  function refreshSelection() {
    if (destroyed) return;
    trackPageSelection();
    if (panel || pointerDown || !ctx.settings.showRewrite) { hideButton(); return; }
    const f = activeField();
    if (!f) { hideButton(); return; }
    f.adapter.read();
    const sel = f.adapter.getSelection();
    if (!sel || sel.end - sel.start < 2 || !isRewritable(f.adapter.text.slice(sel.start, sel.end))) {
      hideButton();
      suppressed = null;
      return;
    }
    const key = selKey(sel, f.adapter.text);
    if (suppressed && suppressed.root === f.root && suppressed.key === key) { hideButton(); return; }
    suppressed = null;
    if (btn && btn.field.root === f.root && btn.key === key) { positionButton(); return; }
    hideButton();
    showButton(f, sel, key);
  }

  function showButton(field: Field, sel: Offsets, key: string) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "q-rw-btn";
    b.setAttribute("aria-label", "Rewrite with AI (Alt+Shift+R)");
    b.title = "Rewrite with AI (Alt+Shift+R)";
    b.appendChild(iconElement(SPARKLE_PEN, 17));
    // Never take focus from the field (that would drop a contenteditable selection).
    b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const cur = btn;
      if (cur) openRewrite(cur.field, cur.sel);
    });
    const wrap = anchorEl("q-rw-btn-anchor", b);
    btn = { wrap, field, sel, key };
    positionButton();
  }

  function anchorEl(cls: string, child: HTMLElement) {
    const wrap = document.createElement("div");
    wrap.className = `q-rw-anchor ${cls}`;
    wrap.appendChild(child);
    ui().floating.appendChild(wrap);
    return wrap;
  }

  function positionButton() {
    if (!btn) return;
    const { field: f, sel, wrap } = btn;
    if (!f.root.isConnected) { hideButton(); return; }
    const vis = visibleBox(f.root);
    const rects = vis ? f.adapter.rangeRects(sel.start, sel.end).map(toBox).filter((r) => near(r, vis)) : [];
    if (!rects.length) { wrap.hidden = true; return; }
    const p = placeSelectionButton(rects[0], rects[rects.length - 1], BTN_SIZE, viewport());
    wrap.hidden = false;
    wrap.style.left = `${p.left}px`;
    wrap.style.top = `${p.top}px`;
  }

  function hideButton() {
    if (!btn) return;
    btn.wrap.remove();
    btn = null;
  }

  // ---------------------------------------------------------------- reply pill

  function pillLabel(f: Field): string | null {
    if (gmail && isGmailBody(f.root)) return gmailMode(f.root) === "reply" ? "Draft a reply" : "Write with AI";
    if (f.adapter.kind === "input") return null;
    return f.adapter.text.trim().length < 3 ? "Write with AI" : null;
  }

  function refreshPill() {
    if (destroyed) return;
    if (panel) { hidePill(); return; }
    const f = activeField();
    if (!f || f.root === pillDismissed) { hidePill(); return; }
    f.adapter.read();
    const label = pillLabel(f);
    if (!label) { hidePill(); return; }
    if (pill && pill.field.root === f.root) {
      if (pill.label !== label) { pill.label = label; pill.text.textContent = label; }
      positionPill();
      return;
    }
    hidePill();
    showPill(f, label);
  }

  function showPill(field: Field, label: string) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "q-rw-pill";
    b.appendChild(iconElement(SPARKLE_PEN, 15));
    const text = document.createElement("span");
    text.textContent = label;
    b.appendChild(text);
    b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const cur = pill;
      if (cur) openReply(cur.field, cur.label);
    });
    const wrap = anchorEl("q-rw-pill-anchor", b);
    pill = { wrap, field, label, text };
    positionPill();
  }

  function positionPill() {
    if (!pill) return;
    const { field: f, wrap } = pill;
    if (!f.root.isConnected) { hidePill(); return; }
    const p = placePill(toBox(f.root.getBoundingClientRect()), PILL_H, viewport());
    if (!p) { wrap.hidden = true; return; }
    wrap.hidden = false;
    wrap.style.left = `${p.right}px`;
    wrap.style.top = `${p.top}px`;
  }

  function hidePill() {
    if (!pill) return;
    pill.wrap.remove();
    pill = null;
  }

  // ---------------------------------------------------------------- panels

  function mountPanel(field: Field, anchor: () => Box | null, restore: () => void, vnode: VNode<any>) {
    closePanel(false);
    hideButton();
    hidePill();
    const wrap = document.createElement("div");
    wrap.className = "q-rw-panel";
    wrap.style.visibility = "hidden";
    ui().floating.appendChild(wrap);
    panel = { wrap, field, anchor, restore, ro: null, placed: false };
    render(vnode, wrap);
    positionPanel();
    wrap.style.visibility = "";
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(() => positionPanel());
      ro.observe(wrap);
      panel.ro = ro;
    }
  }

  function positionPanel() {
    if (!panel) return;
    const p = panel;
    if (!p.field.root.isConnected) { closePanel(false); return; }
    const a = p.anchor() ?? visibleBox(p.field.root) ?? toBox(p.field.root.getBoundingClientRect());
    const pos = placePanel(a, { width: p.wrap.offsetWidth || PANEL_W, height: p.wrap.offsetHeight }, viewport(), 8, toBox(p.field.root.getBoundingClientRect()));
    p.wrap.style.left = `${pos.left}px`;
    p.wrap.style.top = `${pos.top}px`;
    if (!p.placed) { p.placed = true; p.wrap.dataset.placement = pos.placement; }
  }

  function closePanel(restoreFocus: boolean) {
    if (!panel) return;
    const p = panel;
    panel = null;
    p.ro?.disconnect();
    render(null, p.wrap);
    p.wrap.remove();
    if (restoreFocus) {
      try { p.restore(); } catch { /* field gone */ }
    }
    scheduleRefresh(0);
  }

  const rememberQuality = (q: Quality) => { void updateSettings({ quality: q }).catch(() => {}); };

  function afterApply(root: HTMLElement, result?: string) {
    void engine({ kind: "statsEvent", body: { type: "rewrite" } });
    // "Sound like me" learns from rewrites the user actually kept.
    if (result && result.trim().length >= 20) {
      void updateSettings((s) => ({ styleSamples: withStyleSample(s.styleSamples, result) })).catch(() => {});
    }
    fields.recheck(root);
  }

  async function applyEdit({ adapter }: Field, edit: Edit): Promise<boolean> {
    const text = adapter.text;
    const cuts = edit.end > edit.start ? adapter.styleCuts?.(edit.start, edit.end) ?? null : null;
    for (const part of splitByStyle(text, edit, cuts)) {
      // Everything before the last edit is still untouched, unless the user typed meanwhile.
      if (adapter.read().slice(0, part.end) !== text.slice(0, part.end)) return false;
      if (!(await adapter.replaceRange(part.start, part.end, part.text))) return false;
    }
    return true;
  }

  function openRewrite(field: Field, sel: Offsets) {
    field.adapter.read();
    const original = field.adapter.text.slice(sel.start, sel.end);
    if (!isRewritable(original)) return;
    const oldStart = sel.start;
    const oldLen = field.adapter.text.length;
    const root = field.root;
    const locate = () => {
      const cur = fields.get(root) ?? field;
      cur.adapter.read();
      return { cur, loc: relocate(cur.adapter.text, original, oldStart, oldLen) };
    };
    const anchor = (): Box | null => {
      const { cur, loc } = locate();
      const vis = visibleBox(root);
      if (!loc || !vis) return null;
      return unionBox(cur.adapter.rangeRects(loc.start, loc.end).map(toBox).filter((r) => near(r, vis)));
    };
    const restore = () => {
      const { cur, loc } = locate();
      if (!loc) { root.focus({ preventScroll: true }); return; }
      suppressed = { root, key: selKey(loc, cur.adapter.text) };
      cur.adapter.select(loc.start, loc.end);
    };
    const apply = async (plan: (cur: Field, loc: Offsets) => { start: number; end: number; text: string }) => {
      const { cur, loc } = locate();
      if (!loc) return GONE;
      const edit = plan(cur, loc);
      if (!(await applyEdit(cur, edit))) return FAILED;
      // The draft is in the box now: no pill over it until the box is focused again.
      pillDismissed = root;
      afterApply(root, edit.text);
      closePanel(false);
      return null;
    };
    const singleLine = field.adapter.kind === "input";
    mountPanel(field, anchor, restore, h(RewritePanel, {
      selected: original,
      singleLine,
      quality: ctx.settings.quality,
      goals: goalsForHost(ctx.settings, location.hostname),
      styleInstruction: voiceInstruction(ctx.settings.voice, ctx.settings.styleSamples),
      styleLabel: ctx.settings.voice === "academic" ? "Academic voice"
        : ctx.settings.voice === "none" ? undefined
        : "Human voice",
      onQuality: rememberQuality,
      replace: (result) => apply((_cur, loc) => ({
        start: loc.start, end: loc.end,
        text: fitToSelection(original, singleLine ? flattenForInput(result) : result),
      })),
      insert: (result) => apply((cur, loc) => planInsertBelow(cur.adapter.kind, cur.adapter.text, loc, result)),
      copy: copyText,
      close: () => closePanel(true),
    }));
  }

  function openReply(field: Field, title: string) {
    field.adapter.read();
    const caret = field.adapter.getSelection();
    const oldText = field.adapter.text;
    const root = field.root;
    const selected = Date.now() - pageSel.at < PAGE_SELECTION_TTL ? pageSel.text : "";
    const info = buildReplyContext(root, location.hostname, selected);
    const anchor = (): Box | null => {
      const b = toBox(root.getBoundingClientRect());
      const p = placePill(b, PILL_H, viewport());
      if (!p) return visibleBox(root);
      return { left: Math.max(b.left, p.right - PANEL_W), right: p.right, top: p.top, bottom: p.top + PILL_H };
    };
    const restore = () => {
      const cur = fields.get(root) ?? field;
      cur.adapter.read();
      if (caret && cur.adapter.text === oldText) cur.adapter.select(caret.start, caret.end);
      else root.focus({ preventScroll: true });
      pillDismissed = root;
    };
    const insert = async (result: string) => {
      const cur = fields.get(root) ?? field;
      cur.adapter.read();
      const edit = planReplyInsert(cur.adapter.kind, cur.adapter.text, cur.adapter.text === oldText ? caret : null, result);
      const ok = await cur.adapter.replaceRange(edit.start, edit.end, edit.text);
      if (!ok) return FAILED;
      // The draft is in the box now: no pill over it until the box is focused again.
      pillDismissed = root;
      afterApply(root, edit.text);
      closePanel(false);
      return null;
    };
    mountPanel(field, anchor, restore, h(ReplyPanel, {
      title,
      mode: info.mode,
      context: info.context,
      sourceLabel: info.source === "gmail" && info.mode === "compose" ? "From this email" : SOURCE_LABEL[info.source],
      quality: ctx.settings.quality,
      goals: goalsForHost(ctx.settings, location.hostname),
      styleInstruction: voiceInstruction(ctx.settings.voice, ctx.settings.styleSamples),
      onQuality: rememberQuality,
      insert,
      copy: copyText,
      close: () => closePanel(true),
    }));
  }

  async function copyText(t: string): Promise<boolean> {
    const text = t.trim();
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* not focused / not permitted: fall back to execCommand */ }
    const shadow = ui().shadow;
    const prev = shadow.activeElement as HTMLElement | null;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    Object.assign(ta.style, { position: "fixed", left: "-10000px", top: "0", opacity: "0" });
    ui().floating.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    prev?.focus({ preventScroll: true });
    return ok;
  }

  // ---------------------------------------------------------------- events

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleRefresh = (delay = 80) => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { refreshSelection(); refreshPill(); }, delay);
  };
  let raf = 0;
  const scheduleLayout = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (btn) { btn.field.adapter.read(); positionButton(); }
      if (pill) positionPill();
      if (panel) positionPanel();
    });
  };

  const onSelectionChange = () => scheduleRefresh(80);
  const onPointerDown = (e: PointerEvent) => {
    if (eventIsOurs(e)) return;
    pointerDown = true;
    // A new mouse selection, even of the same text, should offer the button again.
    suppressed = null;
    hideButton();
    if (panel && !e.composedPath().includes(panel.field.root)) closePanel(false);
  };
  const onPointerUp = () => {
    if (!pointerDown) return;
    pointerDown = false;
    scheduleRefresh(10);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (eventIsOurs(e)) return;
    // Shift+arrows / Ctrl+A re-select deliberately: offer the button again.
    if (e.shiftKey || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a")) suppressed = null;
    scheduleRefresh(e.shiftKey ? 20 : 60);
  };
  const onInput = (e: Event) => { if (!eventIsOurs(e)) scheduleRefresh(40); };
  const onFocusIn = (e: FocusEvent) => {
    if (eventIsOurs(e)) return;
    if (panel && !e.composedPath().includes(panel.field.root)) closePanel(false);
    const f = editableRoot(deepActive());
    if (f) lastFieldRoot = f;
    if (f !== pillDismissed) pillDismissed = null;
    scheduleRefresh(0);
  };
  const onFocusOut = (e: FocusEvent) => {
    if (eventIsOurs(e)) return;
    if (pillDismissed && e.composedPath().includes(pillDismissed)) pillDismissed = null;
    // Focus moves after focusout; look at where it landed.
    setTimeout(() => scheduleRefresh(0), 0);
  };
  const onBlur = () => { pointerDown = false; };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (panel) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closePanel(true);
        return;
      }
      if (btn && !btn.wrap.hidden) {
        suppressed = { root: btn.field.root, key: btn.key };
        hideButton();
      }
      if (pill) { pillDismissed = pill.field.root; hidePill(); }
      return;
    }
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyR" && !e.repeat) {
      if (panel || eventIsOurs(e)) return;
      const f = activeField();
      if (!f) return;
      f.adapter.read();
      const sel = f.adapter.getSelection();
      if (!sel || !isRewritable(f.adapter.text.slice(sel.start, sel.end))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openRewrite(f, sel);
    }
  };

  document.addEventListener("selectionchange", onSelectionChange);
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointerup", onPointerUp, true);
  window.addEventListener("pointercancel", onPointerUp, true);
  window.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);
  document.addEventListener("input", onInput, true);
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", onFocusOut, true);
  window.addEventListener("scroll", scheduleLayout, { capture: true, passive: true });
  window.addEventListener("resize", scheduleLayout, { passive: true });
  window.addEventListener("blur", onBlur);

  // A field may already be focused when the module starts (autofocus, re-enable).
  const startField = activeField();
  if (startField) lastFieldRoot = startField.root;
  scheduleRefresh(0);

  // ---------------------------------------------------------------- full-text "Improve it"

  function improveAll(mode: RewriteMode = "improve"): Promise<{ ok: true }> | undefined {
    // The side-panel click blurred the page, so the live focus may be gone:
    // fall back to the last focused field when it is still in the document.
    let f = activeField();
    if (!f && lastFieldRoot?.isConnected) f = fields.get(lastFieldRoot);
    if (!f) return undefined;
    f.adapter.read();
    const original = f.adapter.text;
    if (!isRewritable(original)) {
      return Promise.reject(new Error("There is no text in this field to improve."));
    }
    const root = f.root;
    const oldLen = original.length;
    const locate = () => {
      const cur = fields.get(root) ?? f;
      cur.adapter.read();
      return { cur, loc: relocate(cur.adapter.text, original, 0, oldLen) };
    };
    const anchor = (): Box | null => {
      const { cur, loc } = locate();
      const vis = visibleBox(root);
      if (!loc || !vis) return null;
      return unionBox(cur.adapter.rangeRects(loc.start, loc.end).map(toBox).filter((r) => near(r, vis)));
    };
    const restore = () => {
      const { cur, loc } = locate();
      if (!loc) { root.focus({ preventScroll: true }); return; }
      suppressed = { root, key: selKey(loc, cur.adapter.text) };
      cur.adapter.select(loc.start, loc.end);
    };
    const singleLine = f.adapter.kind === "input";
    const apply = async (plan: (cur: Field, loc: Offsets) => { start: number; end: number; text: string }) => {
      const { cur, loc } = locate();
      if (!loc) return GONE;
      const edit = plan(cur, loc);
      if (!(await applyEdit(cur, edit))) return FAILED;
      pillDismissed = root;
      afterApply(root, edit.text);
      closePanel(false);
      return null;
    };
    mountPanel(f, anchor, restore, h(RewritePanel, {
      selected: original,
      singleLine,
      quality: ctx.settings.quality,
      goals: goalsForHost(ctx.settings, location.hostname),
      styleInstruction: voiceInstruction(ctx.settings.voice, ctx.settings.styleSamples),
      autoMode: mode,
      onQuality: rememberQuality,
      replace: (result) => apply((_cur, loc) => ({
        start: loc.start, end: loc.end,
        text: fitToSelection(original, singleLine ? flattenForInput(result) : result),
      })),
      insert: (result) => apply((cur, loc) => planInsertBelow(cur.adapter.kind, cur.adapter.text, loc, result)),
      copy: copyText,
      close: () => closePanel(true),
    }));
    return Promise.resolve({ ok: true });
  }

  return {
    handleCommand(cmd) {
      if (cmd.kind === "improveAll") return improveAll(cmd.mode);
      return undefined;
    },
    onSettings(s: Settings) {
      if (!s.showRewrite) hideButton();
      scheduleRefresh(0);
    },
    destroy() {
      destroyed = true;
      lastFieldRoot = null;
      clearTimeout(refreshTimer);
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener("selectionchange", onSelectionChange);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerUp, true);
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("scroll", scheduleLayout, { capture: true } as EventListenerOptions);
      window.removeEventListener("resize", scheduleLayout);
      window.removeEventListener("blur", onBlur);
      closePanel(false);
      hideButton();
      hidePill();
      fields.destroy();
    },
  };
}
