// Field adapters for the rewrite module: the inline module's session when it
// manages the field, otherwise our own adapter (cached per element).
import type { ContentContext, FieldSessionHandle } from "../context";
import type { FieldAdapter } from "../adapters/types";
import { createAdapter, editableRoot } from "../adapters/fields";

export type Field = { root: HTMLElement; adapter: FieldAdapter; session: FieldSessionHandle | null };

export class FieldAccess {
  private own = new WeakMap<HTMLElement, FieldAdapter>();
  private owned = new Set<FieldAdapter>();

  constructor(private ctx: ContentContext) {}

  /** The managed field containing `el`, or null when it isn't an editable field Quill handles. */
  get(el: Element | null): Field | null {
    const root = editableRoot(el);
    if (!root) return null;
    let session: FieldSessionHandle | null = null;
    try { session = this.ctx.sessionFor(root); } catch { session = null; }
    if (session) return { root, adapter: session.adapter, session };
    let a = this.own.get(root);
    if (!a) {
      this.prune();
      a = createAdapter(root, this.ctx.ui.measure);
      this.own.set(root, a);
      this.owned.add(a);
    }
    return { root, adapter: a, session: null };
  }

  /** Ask the inline module to re-check a field after we changed its text. */
  recheck(root: HTMLElement) {
    try { this.ctx.sessionFor(root)?.recheck(); } catch { /* inline module not ready */ }
  }

  private prune() {
    for (const a of this.owned) {
      if (!a.el.isConnected) { a.destroy(); this.owned.delete(a); this.own.delete(a.el); }
    }
  }

  destroy() {
    for (const a of this.owned) a.destroy();
    this.owned.clear();
    this.own = new WeakMap();
  }
}
