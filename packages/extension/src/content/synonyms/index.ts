// Double-click synonyms: the offline equivalent of Grammarly's free
// double-click thesaurus. A dblclick inside a managed field selects a word;
// if the curated thesaurus knows it, a small menu offers case-matched
// replacements that are applied through the field's normal editing pipeline
// (so native undo keeps working).
import type { ContentContext, ContentController } from "../context";
import { lookupSynonyms, synonymsFor } from "./thesaurus";
import { intersect, placePanel, toBox, unionBox, type Box } from "../rewrite/position";
import { fitToSelection, relocate } from "../rewrite/ranges";
import type { Offsets } from "../adapters/types";
import type { FieldSessionHandle } from "../context";
import css from "./synonyms.css?inline";

const MAX_ITEMS = 8;

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
const viewportBox = (): Box => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });

type Active = {
  session: FieldSessionHandle;
  sel: Offsets;
  word: string;
  /** Length of the whole text when the menu opened. */
  length: number;
  menu: HTMLElement;
};

export function startSynonyms(ctx: ContentContext): ContentController {
  let active: Active | null = null;
  let destroyed = false;
  const offs: Array<() => void> = [];

  const on = (target: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions | boolean) => {
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  };

  function close() {
    if (!active) return;
    active.menu.remove();
    active = null;
  }

  /** A dblclick landed inside a managed field: maybe show the synonym menu. */
  function maybeShow(e: MouseEvent): void {
    if (destroyed) return;
    // Never react to clicks inside Quill's own UI.
    if (e.composedPath().some((n) => n instanceof Element && n.tagName === "QUILL-ROOT")) return;
    // A fresh dblclick is a new intent: any open menu must not survive it,
    // even when this dblclick resolves to nothing (observed as a rare flake
    // under suite load where the previous menu lingered through the retry
    // ladder). Known words re-open immediately via open().
    if (!ctx.active) { close(); return; }

    const session = ctx.sessionFor(e.target instanceof Element ? e.target : null);
    if (!session) { close(); return; }
    close();

    // The browser's native dblclick selects the word; read it back through
    // the adapter (one retry ladder for editors that update late). The
    // model is re-read first: a programmatic value change (fill, a page
    // script setting .value) fires no input event, so adapter.text can lag
    // the live DOM — and offsets from the live selection would then slice
    // the wrong word out of the stale model. read() is cheap; it runs on
    // every input event anyway.
    const read = (): Offsets | null => {
      session.adapter.read();
      const sel = session.adapter.getSelection();
      if (!sel || sel.end - sel.start < 2 || sel.end - sel.start > 40) return null;
      return sel;
    };
    const show = (sel: Offsets) => {
      const word = session.adapter.text.slice(sel.start, sel.end);
      if (!lookupSynonyms(word)) { close(); return; }
      const list = synonymsFor(word, MAX_ITEMS);
      if (!list.length) { close(); return; }
      open(session, sel, word, list);
    };

    const sel = read();
    if (sel) show(sel);
    // Editors can deliver the selection a task or two after the dblclick
    // (observed as a rare flake under suite load); retry for a few frames
    // before giving up instead of a single next-frame read.
    else {
      let tries = 0;
      const retry = () => {
        if (destroyed) return;
        const sel2 = read();
        if (sel2) show(sel2);
        else if (++tries < 6) requestAnimationFrame(retry);
      };
      requestAnimationFrame(retry);
    }
  }

  function open(session: FieldSessionHandle, sel: Offsets, word: string, list: string[]): void {
    close();
    const ui = ctx.ui;
    ui.addStyle("synonyms", css);

    const menu = document.createElement("div");
    menu.className = "q-syn";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", `Synonyms for ${word}`);

    const head = document.createElement("div");
    head.className = "q-syn-head";
    head.textContent = `Synonyms for “${word}”`;
    menu.appendChild(head);

    const makeItem = (text: string, index: number) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "q-syn-item";
      b.setAttribute("role", "menuitem");
      b.dataset.index = String(index);
      b.textContent = text;
      b.addEventListener("click", () => { if (active) void apply(active, text); });
      menu.appendChild(b);
    };
    list.forEach(makeItem);

    const tip = document.createElement("div");
    tip.className = "q-syn-tip";
    tip.textContent = "Double-click a word for synonyms";
    menu.appendChild(tip);

    ui.floating.appendChild(menu);
    active = { session, sel, word, length: session.adapter.text.length, menu };

    // Place after insertion so the menu can be measured.
    const rects = session.adapter.rangeRects(sel.start, sel.end);
    const fieldBox = toBox(session.adapter.el.getBoundingClientRect());
    const anchor = unionBox(rects.map(toBox)) ?? fieldBox;
    const size = { width: menu.offsetWidth || 220, height: menu.offsetHeight || 160 };
    const vp = viewport();
    const placement = placePanel(anchor, size, vp, 6, intersect(fieldBox, viewportBox()));
    menu.style.left = `${placement.left}px`;
    menu.style.top = `${placement.top}px`;

    (menu.querySelector<HTMLElement>(".q-syn-item") ?? menu).focus({ preventScroll: true });
  }

  async function apply({ session, sel, word, length }: Active, replacement: string): Promise<void> {
    close();
    // The text may have moved while the menu was open: find the word again.
    const at = relocate(session.adapter.read(), word, sel.start, length);
    if (!at) return;
    try {
      const ok = await session.adapter.replaceRange(at.start, at.end, fitToSelection(word, replacement));
      if (ok) session.recheck();
    } catch { /* the editor refused; nothing to restore — the word is unchanged */ }
  }

  function onKeydown(e: KeyboardEvent): void {
    if (!active) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter" && e.key !== "Tab") return;
    const items = Array.from(active.menu.querySelectorAll<HTMLElement>(".q-syn-item"));
    if (!items.length) return;
    const focused = items.indexOf(active.menu.ownerDocument.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = (focused + 1) % items.length;
    else if (e.key === "ArrowUp") next = (focused <= 0 ? items.length : focused) - 1;
    else if (e.key === "Enter" || e.key === "Tab") {
      // Enter/Tab on a focused item applies it; otherwise focus the first.
      if (focused >= 0) { e.preventDefault(); e.stopPropagation(); items[focused].click(); return; }
      next = 0;
    }
    if (next >= 0) {
      e.preventDefault();
      e.stopPropagation();
      items[next].focus();
    }
  }

  function onMousedown(e: MouseEvent): void {
    if (!active) return;
    if (e.composedPath().some((n) => n instanceof Element && (n === active!.menu || active!.menu.contains(n)))) return;
    close();
  }

  function onScroll(): void {
    // Scrolling moves the word away from the menu: close rather than chase it.
    close();
  }

  on(document, "dblclick", maybeShow as EventListener, { capture: true });
  on(document, "keydown", onKeydown as EventListener, true);
  on(document, "mousedown", onMousedown as EventListener, { capture: true });
  on(window, "scroll", onScroll, { capture: true, passive: true });
  on(window, "resize", onScroll, { passive: true });

  return {
    onSettings() {
      if (!ctx.active) close();
    },
    destroy() {
      destroyed = true;
      close();
      for (const off of offs) off();
    },
  };
}
