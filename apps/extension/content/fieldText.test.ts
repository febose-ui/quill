// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { runEngineCheck } from '@quill/core/engine';
import { readDomText, textOffsetOf, textPointAt } from './fieldText';

const editor = (html: string): HTMLElement => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};

describe('readDomText', () => {
  it.each([
    ['one line', '<b>Hel</b>lo there', 'Hello there'],
    ['Gmail', '<div>Hi Ana.</div><div><br></div><div>See you.</div>', 'Hi Ana.\n\nSee you.'],
    ['text before the first block', 'Hi Ana.<div>See you.</div>', 'Hi Ana.\nSee you.'],
    ['a trailing break in a block', '<p>One<br></p><p>Two</p>', 'One\nTwo'],
    ['soft line breaks', 'One<br>Two<br><br>Three', 'One\nTwo\n\nThree'],
    ['nested lists', '<ul><li>One</li><li><div>Two</div></li></ul>', 'One\nTwo'],
  ])('reads %s', (_name, html, text) => expect(readDomText(editor(html)).text).toBe(text));

  it('maps every offset to the DOM and back', () => {
    const root = editor('<div>Hi <b>Ana</b>.</div><div><br></div><p>See you.</p>');
    const content = readDomText(root);
    for (let offset = 0; offset <= content.text.length; offset += 1) {
      const point = textPointAt(content, offset)!;
      if (content.text[offset] !== '\n' && offset < content.text.length) {
        expect(point.node.data[point.offset]).toBe(content.text[offset]);
        expect(textOffsetOf(content, point.node, point.offset)).toBe(offset);
      }
    }
    expect(textOffsetOf(content, root, 0)).toBe(0);
    expect(textOffsetOf(content, root, 1)).toBe('Hi Ana.'.length);
    expect(textOffsetOf(content, root, 3)).toBe(content.text.length);
  });

  it('gives the checker no mistakes to invent between paragraphs', () => {
    const { text } = readDomText(editor('<div>We met at noon.</div><div>Then we left.</div>'));
    const personalDictionary = { has: () => false, add() {}, remove() {}, words: () => [] };
    expect(runEngineCheck({ text, locale: 'en-GB', personalDictionary })).toEqual([]);
  });
});
