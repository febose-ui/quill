/**
 * The text of a rich editor as its writer sees it, and the way back from an
 * offset in that text to the DOM. `textContent` glues paragraphs together
 * ("...by noon.Then we left"), which invents mistakes at every line end.
 */

export interface TextPoint {
  node: Text;
  offset: number;
}

interface Segment {
  node: Text;
  start: number;
  end: number;
}

export interface FieldText {
  text: string;
  segments: Segment[];
}

const BLOCK =
  /^(?:ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DD|DIV|DL|DT|FIGCAPTION|FIGURE|FOOTER|H[1-6]|HEADER|HR|LI|MAIN|OL|P|PRE|SECTION|TABLE|TD|TH|TR|UL)$/;

/** `text` with non-breaking spaces as ordinary ones, at the same offsets. */
export const plainSpaces = (text: string): string => text.replaceAll('\u00a0', ' ');

/** Read `root` with one line break per visual line end. */
export function readDomText(root: Node): FieldText {
  const segments: Segment[] = [];
  let text = '';
  let lineEnded = false;

  const startLine = (): void => {
    if (lineEnded && text !== '' && !text.endsWith('\n')) text += '\n';
    lineEnded = false;
  };
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const { data } = node as Text;
      if (data === '') return;
      startLine();
      segments.push({ node: node as Text, start: text.length, end: text.length + data.length });
      text += data;
      return;
    }
    if (node.nodeName === 'BR') {
      startLine();
      text += '\n';
      return;
    }
    const isBlock = node !== root && BLOCK.test(node.nodeName);
    if (isBlock) lineEnded = true;
    node.childNodes.forEach(visit);
    if (isBlock) lineEnded = true;
  };
  visit(root);
  return { text, segments };
}

/** The DOM position of `offset`; a line break maps to the end of the line before it. */
export function textPointAt({ segments }: FieldText, offset: number): TextPoint | null {
  let before: Segment | undefined;
  for (const segment of segments) {
    if (offset < segment.start && before) break;
    if (offset < segment.end) {
      return { node: segment.node, offset: Math.max(0, offset - segment.start) };
    }
    before = segment;
  }
  return before ? { node: before.node, offset: before.end - before.start } : null;
}

/** The text offset of a DOM position. */
export function textOffsetOf({ segments }: FieldText, container: Node, offset: number): number {
  const own = segments.find((segment) => segment.node === container);
  if (own) return own.start + offset;
  // Between elements: everything that ends before the position.
  const next = container.childNodes[offset];
  let consumed = 0;
  for (const segment of segments) {
    const isBefore = next
      ? next !== segment.node &&
        !next.contains(segment.node) &&
        (next.compareDocumentPosition(segment.node) & Node.DOCUMENT_POSITION_PRECEDING) !== 0
      : container.contains(segment.node) ||
        (container.compareDocumentPosition(segment.node) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
    if (!isBefore) break;
    consumed = segment.end;
  }
  return consumed;
}
