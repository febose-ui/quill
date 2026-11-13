export type FieldKind = "textarea" | "input" | "contenteditable";

export type Offsets = { start: number; end: number };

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
  /** Viewport-coordinate rects covering [start,end) (one per line fragment). Uses the last read(). */
  rangeRects(start: number, end: number): DOMRect[];
  /**
   * Replace [start,end) of the last read() text with `text` using real editing
   * events so the page's editor (React, ProseMirror, Draft, Slate, Lexical...)
   * keeps its model and native undo works. Resolves true when the field text
   * afterwards contains the replacement at `start`.
   */
  replaceRange(start: number, end: number, text: string): Promise<boolean>;
  /** Stop observing / free the mirror. */
  destroy(): void;
}
