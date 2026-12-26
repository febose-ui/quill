export type FieldKind = "textarea" | "input" | "contenteditable";

export type Offsets = { start: number; end: number };

/**
 * How replaceRange() got the text in (see docs/extension/DECISIONS.md item 8):
 * beforeinput = the editor handled a synthetic beforeinput itself (Slate, Lexical);
 * execCommand = native editing command (native undo; ProseMirror/Draft read the mutation);
 * paste = the editor handled a synthetic paste (Draft/ProseMirror multi-line);
 * setter = value setter + input event (textarea/input fallback);
 * range = direct DOM edit (last resort, no native undo);
 * declined = a model-owning editor refused the edit and nothing was changed.
 */
export type ApplyStrategy = "beforeinput" | "execCommand" | "paste" | "setter" | "range" | "declined";

/**
 * Uniform view of one editable field. Offsets are UTF-16 indexes into the
 * string returned by read()/text, the same string that is sent to the engine.
 */
export interface FieldAdapter {
  readonly el: HTMLElement;
  readonly kind: FieldKind;
  /** Last text produced by read(). */
  readonly text: string;
  /** Re-read the text (and the offset map) from the DOM. Cheap enough to call on every input event. */
  read(): string;
  /** Current selection inside the field, or null if the selection is elsewhere. */
  getSelection(): Offsets | null;
  /** Select [start,end) in the field (focuses it). */
  select(start: number, end: number): void;
  /** True when [start, end) touches text the writer cannot edit, such as a mention chip. */
  touchesFixed?(start: number, end: number): boolean;
  /** Offsets in [start, end) where the look of the text changes (a link, bold, a list item), or null when it is all plain. */
  styleCuts?(start: number, end: number): number[] | null;
  /** Viewport-coordinate rects covering [start,end) (one per line fragment). Uses the last read(). */
  rangeRects(start: number, end: number): DOMRect[];
  /**
   * Replace [start,end) of the last read() text with `text` using real editing
   * events so the page's editor (React, ProseMirror, Draft, Slate, Lexical...)
   * keeps its model and native undo works. Resolves true when the field text
   * afterwards contains the replacement at `start`.
   */
  replaceRange(start: number, end: number, text: string): Promise<boolean>;
  /** Strategy used by the last replaceRange() call, null before the first one or on a no-op. */
  readonly lastStrategy?: ApplyStrategy | null;
  /** Stop observing / free the mirror. */
  destroy(): void;
}
