// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  findEditableField,
  findEditableFields,
  isEditableField,
  isGmailEditor,
  readFieldText,
} from './fields';

describe('editable field detection', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('recognises textareas', () => {
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);
    expect(isEditableField(textarea)).toBe(true);
    expect(findEditableFields()).toContain(textarea);
  });

  it('recognises contenteditable=true and bare contenteditable, but not false/inherit', () => {
    const yes = document.createElement('div');
    yes.setAttribute('contenteditable', 'true');
    const bare = document.createElement('div');
    bare.setAttribute('contenteditable', '');
    const no = document.createElement('div');
    no.setAttribute('contenteditable', 'false');
    const inherited = document.createElement('div');
    inherited.setAttribute('contenteditable', 'inherit');
    document.body.append(yes, bare, no, inherited);

    expect(isEditableField(yes)).toBe(true);
    expect(isEditableField(bare)).toBe(true);
    expect(isEditableField(no)).toBe(false);
    expect(isEditableField(inherited)).toBe(false);
    expect(findEditableFields()).toEqual([yes, bare]);
  });

  it('recognises Gmail compose containers', () => {
    const gmail = document.createElement('div');
    gmail.className = 'ark-apa-container';
    document.body.appendChild(gmail);

    expect(isGmailEditor(gmail)).toBe(true);
    expect(isEditableField(gmail)).toBe(true);
    expect(findEditableFields()).toContain(gmail);
  });

  it.each([
    ['<input>', true],
    ['<input type="text" name="subject">', true],
    ['<input name="post_title" autocomplete="off">', true],
    ['<input type="search">', false],
    ['<input type="email">', false],
    ['<input type="password">', false],
    ['<input name="q" role="combobox">', false],
    ['<input id="firstName">', false],
    ['<input autocomplete="street-address">', false],
    ['<input inputmode="numeric">', false],
    ['<input list="towns">', false],
    ['<input spellcheck="false">', false],
    ['<input readonly>', false],
    ['<textarea></textarea>', true],
    ['<textarea data-gramm="false"></textarea>', false],
    ['<div class="monaco-editor"><textarea></textarea></div>', false],
    ['<div class="cm-editor"><div contenteditable="true"></div></div>', false],
  ])('decides whether %s is for writing: %s', (html, expected) => {
    document.body.innerHTML = html;
    const field = document.querySelector('input, textarea, [contenteditable]');
    expect(isEditableField(field)).toBe(expected);
  });

  it('ignores plain elements', () => {
    const div = document.createElement('div');
    document.body.appendChild(div);
    expect(isEditableField(div)).toBe(false);
    expect(isEditableField(null)).toBe(false);
  });

  it('walks up from a nested target to the nearest editable field', () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    const child = document.createElement('span');
    child.textContent = 'hi';
    editor.appendChild(child);
    document.body.appendChild(editor);

    expect(findEditableField(child)).toBe(editor);
    expect(findEditableField(editor)).toBe(editor);
    expect(findEditableField(null)).toBeNull();
  });

  it('reads text from textareas and contenteditable without changing them', () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'typed text';
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.textContent = 'composed text';

    expect(readFieldText(textarea)).toBe('typed text');
    expect(readFieldText(editor)).toBe('composed text');
    expect(textarea.value).toBe('typed text');
    expect(editor.textContent).toBe('composed text');
  });
});
