// The suggestion card shown when hovering (or clicking) an underlined word.
import type { ExplainResponse, Suggestion } from '../../shared/contract';
import { CATEGORY_META } from '../../shared/categories';
import { ellipsize, isSingleWord, placeCard, type Box } from './logic';
import { h, icon, ICONS, px } from './dom';

export interface CardActions {
  accept(s: Suggestion, replacement: string): void;
  dismiss(s: Suggestion): void;
  neverShow(s: Suggestion): void;
  acceptAll(category: Suggestion['category']): void;
  addToDictionary(s: Suggestion): void;
  explain(s: Suggestion): Promise<ExplainResponse | null>;
  /** Move to the next flag in the document (Tab), showing its card. */
  nextFlag(s: Suggestion): void;
  /** Where this suggestion sits in the text out of all current ones, for "2 of 5". */
  position?(s: Suggestion): { index: number; total: number } | null;
  openPanel(): void;
  hoverChange(over: boolean): void;
}

export class HoverCard {
  readonly el: HTMLDivElement;
  suggestion: Suggestion | null = null;
  ownerId: string | null = null;
  /** Owner of a card that is fading out: its buttons can still be seen, so one click on them still counts. */
  fadingFor: string | null = null;
  /** Opened by a click: stays until Esc / click outside / typing. */
  pinned = false;
  hovered = false;
  private token = 0;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private removeTimer: ReturnType<typeof setTimeout> | null = null;
  private score: number | null = null;

  constructor(
    private layer: HTMLElement,
    private actions: CardActions,
  ) {
    this.el = h('div', { class: 'q-card', role: 'dialog', 'aria-live': 'polite' });
    // Clicking card controls must not move focus or the selection out of the field.
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
    // Keep our clicks away from the page's own (bubbling) handlers, e.g. "click outside closes the editor".
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
      this.el.addEventListener(t, (e) => e.stopPropagation());
    // Runs after the button's own handler, so a double click acts once.
    this.el.addEventListener('click', () => {
      this.fadingFor = null;
    });
    this.el.addEventListener('mouseenter', () => {
      this.hovered = true;
      this.cancelHide();
      actions.hoverChange(true);
    });
    this.el.addEventListener('mouseleave', () => {
      this.hovered = false;
      actions.hoverChange(false);
    });
    // Keyboard: Tab moves to the next flag, Enter accepts, Esc dismisses.
    // (Enter also accepts from a replacement chip; Tab used to accept, but a
    // keyboard user needs a way to STEP through flags without a mouse.)
    this.el.addEventListener('keydown', (e) => {
      const s = this.suggestion;
      if (!s) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        actions.nextFlag(s);
      } else if (e.key === 'Enter') {
        if (!s.replacements.length) return;
        e.preventDefault();
        e.stopPropagation();
        actions.accept(s, s.replacements[0]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        actions.dismiss(s);
      }
    });
  }

  get visible(): boolean {
    return this.suggestion !== null;
  }

  isFor(ownerId: string, s: Suggestion): boolean {
    return this.ownerId === ownerId && this.suggestion?.id === s.id;
  }

  /** Show for `s`, anchored under the viewport box `anchor`. `fixed` = owner field is in a fixed container. */
  show(
    ownerId: string,
    s: Suggestion,
    anchor: Box,
    origin: { x: number; y: number },
    fixed: boolean,
    pinned = false,
    score: number | null = null,
  ) {
    this.cancelHide();
    if (this.removeTimer) {
      clearTimeout(this.removeTimer);
      this.removeTimer = null;
    }
    this.score = score;
    const same = this.isFor(ownerId, s);
    this.pinned = pinned || (same && this.pinned);
    if (!same) {
      this.token++;
      this.suggestion = s;
      this.ownerId = ownerId;
      this.build(s);
    }
    const el = this.el;
    if (!el.isConnected) this.layer.appendChild(el);
    el.style.position = fixed ? 'fixed' : 'absolute';
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    el.style.maxWidth = px(Math.min(340, vw - 16));
    const size = { w: el.offsetWidth, h: el.offsetHeight };
    const p = placeCard(anchor, size, { w: vw, h: vh });
    el.style.left = px(p.x - (fixed ? 0 : origin.x));
    el.style.top = px(p.y - (fixed ? 0 : origin.y));
    el.classList.toggle('q-above', p.above);
    if (!el.classList.contains('q-open'))
      requestAnimationFrame(() => {
        if (this.suggestion) el.classList.add('q-open');
      });
  }

  scheduleHide(ms = 280) {
    if (!this.visible || this.pinned || this.hideTimer) return;
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      if (!this.hovered) this.hide();
    }, ms);
  }

  cancelHide() {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  hide() {
    this.cancelHide();
    if (!this.suggestion) return;
    this.suggestion = null;
    this.fadingFor = this.ownerId;
    this.ownerId = null;
    this.pinned = false;
    this.token++;
    if (this.hovered) {
      this.hovered = false;
      this.actions.hoverChange(false);
    }
    this.el.classList.remove('q-open');
    this.removeTimer = setTimeout(() => {
      this.removeTimer = null;
      if (!this.suggestion) {
        this.el.remove();
        this.hovered = false;
        this.fadingFor = null;
      }
    }, 180);
  }

  private build(s: Suggestion) {
    const meta = CATEGORY_META[s.category];
    const a = this.actions;
    const el = this.el;
    el.replaceChildren();
    el.setAttribute('data-cat', s.category);
    el.setAttribute('data-sid', s.id);
    el.setAttribute('aria-label', `${meta.label}: ${s.title}`);

    const pos = a.position?.(s) ?? null;
    el.appendChild(
      h(
        'div',
        { class: 'q-card-head' },
        h('span', { class: 'q-dot', 'aria-hidden': 'true' }),
        h('span', { class: 'q-card-title' }, s.title),
        pos && pos.total > 1
          ? h(
              'span',
              { class: 'q-card-pos', title: 'Position in this text' },
              `${pos.index + 1} of ${pos.total}`,
            )
          : null,
        h('span', { class: 'q-card-cat' }, meta.label),
        this.score !== null
          ? h(
              'span',
              { class: 'q-card-score', title: 'Your document score', 'data-testid': 'card-score' },
              `Score ${this.score}`,
            )
          : null,
      ),
    );

    if (s.replacements.length) {
      const change = h(
        'div',
        { class: 'q-card-change' },
        h('span', { class: 'q-orig' }, ellipsize(s.original, 48)),
        h(
          'span',
          { class: 'q-arrow', 'aria-hidden': 'true' },
          icon(ICONS.arrow, { size: 13, stroke: 2.2 }),
        ),
      );
      s.replacements.slice(0, 4).forEach((r, i) => {
        const chip = h(
          'button',
          {
            class: r ? 'q-chip' : 'q-chip q-chip-remove',
            type: 'button',
            'data-act': 'replace',
            'data-i': i,
            title: r ? `Replace with “${r}”` : 'Remove',
          },
          r ? ellipsize(r, 40) : 'Remove',
        );
        chip.addEventListener('click', () => a.accept(s, r));
        change.appendChild(chip);
      });
      el.appendChild(change);
    } else {
      el.appendChild(h('div', { class: 'q-card-quote' }, `“${ellipsize(s.original, 90)}”`));
    }

    el.appendChild(h('p', { class: 'q-card-msg' }, s.message));
    const explainBox = h('div', { class: 'q-card-explain', hidden: true });
    el.appendChild(explainBox);

    const actions = h('div', { class: 'q-card-actions' });
    if (s.replacements.length) {
      const acc = h(
        'button',
        { class: 'q-btn q-primary', type: 'button', 'data-act': 'accept' },
        icon(ICONS.check, { size: 13, stroke: 2.6 }),
        s.replacements[0] ? 'Accept' : 'Remove',
      );
      acc.addEventListener('click', () => a.accept(s, s.replacements[0]));
      actions.appendChild(acc);
    }
    const dis = h('button', { class: 'q-btn', type: 'button', 'data-act': 'dismiss' }, 'Dismiss');
    dis.addEventListener('click', () => a.dismiss(s));
    actions.appendChild(dis);
    const never = h(
      'button',
      {
        class: 'q-btn q-btn-ghost q-never',
        type: 'button',
        'data-act': 'never',
        title: 'Hide this kind of suggestion for good',
      },
      'Never show this again',
    );
    never.addEventListener('click', () => a.neverShow(s));
    actions.appendChild(never);
    if (s.category === 'correctness') {
      const all = h(
        'button',
        {
          class: 'q-btn q-btn-ghost q-accept-all',
          type: 'button',
          'data-act': 'accept-all',
          title: 'Accept all correctness fixes in this field (safe category)',
        },
        'Accept all correctness',
      );
      all.addEventListener('click', () => a.acceptAll(s.category));
      actions.appendChild(all);
    }
    if (s.category === 'correctness' && isSingleWord(s.original)) {
      const dict = h(
        'button',
        { class: 'q-btn', type: 'button', 'data-act': 'dictionary' },
        'Add to dictionary',
      );
      dict.addEventListener('click', () => a.addToDictionary(s));
      actions.appendChild(dict);
    }
    el.appendChild(actions);

    const learn = h(
      'button',
      { class: 'q-link', type: 'button', 'data-act': 'learn' },
      'Learn more',
    );
    const open = h(
      'button',
      { class: 'q-link q-open-panel', type: 'button', 'data-act': 'open' },
      icon(ICONS.external, { size: 12, stroke: 2.2 }),
      'Open Quill',
    );
    open.addEventListener('click', () => a.openPanel());
    learn.addEventListener('click', () => {
      learn.disabled = true;
      void this.learnMore(s, explainBox);
    });
    el.appendChild(h('div', { class: 'q-card-foot' }, learn, open));
  }

  private async learnMore(s: Suggestion, box: HTMLElement) {
    const token = this.token;
    box.hidden = false;
    box.replaceChildren();
    const text = h('p', { class: 'q-explain-text' }, s.explanation ?? '');
    if (!s.explanation) text.hidden = true;
    const shimmer = h(
      'div',
      { class: 'q-shimmer', 'aria-label': 'Loading explanation' },
      h('span', null),
      h('span', null),
      s.explanation ? null : h('span', null),
    );
    box.append(text, shimmer);
    this.reposition();
    const got = await this.actions.explain(s);
    if (token !== this.token) return;
    shimmer.remove();
    const explain = got ?? null;
    if (explain) {
      box.replaceChildren();
      if (explain.why) {
        box.append(h('p', { class: 'q-explain-why' }, h('strong', null, 'Why: '), explain.why));
      }
      box.append(text);
      text.textContent = explain.explanation;
      text.hidden = false;
      if (explain.example) {
        box.append(
          h('p', { class: 'q-explain-example' }, h('strong', null, 'Example: '), explain.example),
        );
      }
    } else if (!s.explanation) {
      text.textContent = "Couldn't load an explanation right now.";
      text.hidden = false;
    } else {
      text.hidden = false;
    }
    this.reposition();
  }

  /** A short note at the bottom of the card (e.g. how to open the sidebar). */
  notify(text: string) {
    if (!this.visible) return;
    this.el.querySelector('.q-card-note')?.remove();
    this.el.appendChild(h('div', { class: 'q-card-note', role: 'status' }, text));
    this.reposition();
  }

  /** Keep the card inside the viewport after its content grew. */
  private reposition() {
    const el = this.el;
    if (!el.isConnected) return;
    const r = el.getBoundingClientRect();
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const over = r.bottom - (vh - 8);
    if (over > 0)
      el.style.top = px(parseFloat(el.style.top || '0') - Math.min(over, Math.max(0, r.top - 8)));
  }

  destroy() {
    this.cancelHide();
    if (this.removeTimer) clearTimeout(this.removeTimer);
    this.el.remove();
  }
}
