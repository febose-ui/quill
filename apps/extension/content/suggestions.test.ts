// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Issue } from '@quill/core';
import type { Message } from '@quill/extension/shared/messages';
import { isEditableField, readFieldText } from './fields';
import { acceptReplacement, showSuggestionFor, undoReplacement } from './suggestions';

let sendMessage: Mock<(message: Message) => void>;

function stubChrome(): void {
  sendMessage = vi.fn<(message: Message) => void>();
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    writable: true,
    value: { runtime: { sendMessage } },
  });
}

function spellingIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    ruleId: 'spelling',
    category: 'spelling',
    severity: 'error',
    title: 'Possible spelling mistake',
    message: 'The word may be misspelled.',
    start: 4,
    end: 7,
    original: 'teh',
    replacements: [{ value: 'the', label: 'the' }],
    ...overrides,
  };
}

/** Three fixable issues over "teh recieve teh" with distinct identities. */
function navigationIssues(): Issue[] {
  return [
    spellingIssue({
      ruleId: 'spelling-a',
      start: 0,
      end: 3,
      original: 'teh',
      replacements: [{ value: 'the', label: 'the' }],
    }),
    spellingIssue({
      ruleId: 'spelling-b',
      start: 4,
      end: 11,
      original: 'recieve',
      replacements: [{ value: 'receive', label: 'receive' }],
    }),
    spellingIssue({
      ruleId: 'spelling-c',
      start: 12,
      end: 15,
      original: 'teh',
      replacements: [{ value: 'the', label: 'the' }],
    }),
  ];
}

function makeTextarea(value = 'The teh cat'): HTMLTextAreaElement {
  const textarea = document.createElement('textarea');
  textarea.value = value;
  document.body.appendChild(textarea);
  return textarea;
}

function makeContentEditable(text = 'hello teh world'): HTMLElement {
  const editor = document.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.appendChild(document.createTextNode(text));
  document.body.appendChild(editor);
  return editor;
}

function card(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.quill-suggestion-card');
}

beforeEach(() => {
  document.body.innerHTML = '';
  stubChrome();
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('showSuggestionFor', () => {
  it('renders a real issue without mutating the field or sending messages', () => {
    const textarea = makeTextarea();
    const dismiss = showSuggestionFor(textarea, [spellingIssue()]);

    expect(card()).not.toBeNull();
    expect(card()?.dataset.ruleId).toBe('spelling');
    expect(card()?.dataset.issueStart).toBe('4');
    expect(card()?.dataset.issueEnd).toBe('7');
    expect(card()?.textContent).toContain('AI not connected');
    expect(card()?.querySelectorAll('.quill-card-accept')).toHaveLength(1);
    expect(textarea.value).toBe('The teh cat');
    expect(sendMessage).not.toHaveBeenCalled();

    dismiss();
  });

  it('Accept replaces only the covered range in a textarea and fires no messages', () => {
    const textarea = makeTextarea();
    const inputEvents: Event[] = [];
    textarea.addEventListener('input', (event) => inputEvents.push(event));

    showSuggestionFor(textarea, [spellingIssue()]);
    card()?.querySelector<HTMLButtonElement>('.quill-card-accept')?.click();

    expect(textarea.value).toBe('The the cat');
    expect(inputEvents).toHaveLength(1);
    expect(sendMessage).not.toHaveBeenCalled();
    // The card closes itself after an explicit Accept.
    expect(card()).toBeNull();
  });

  it('Accept replaces only the covered range in a contenteditable', () => {
    const editor = makeContentEditable();
    const inputEvents: Event[] = [];
    editor.addEventListener('input', (event) => inputEvents.push(event));

    showSuggestionFor(editor, [spellingIssue({ start: 6, end: 9 })]);
    card()?.querySelector<HTMLButtonElement>('.quill-card-accept')?.click();

    expect(editor.textContent).toBe('hello the world');
    expect(inputEvents).toHaveLength(1);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('Accept is a no-op when the field text no longer matches the issue', () => {
    const textarea = makeTextarea('something else entirely');

    showSuggestionFor(textarea, [spellingIssue()]);
    card()?.querySelector<HTMLButtonElement>('.quill-card-accept')?.click();

    expect(textarea.value).toBe('something else entirely');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('Ignore sends the IGNORE_ISSUE contract message through chrome.runtime', () => {
    const textarea = makeTextarea();
    showSuggestionFor(textarea, [spellingIssue()]);

    card()?.querySelector<HTMLButtonElement>('.quill-card-ignore')?.click();

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      type: 'IGNORE_ISSUE',
      ruleId: 'spelling',
      start: 4,
      end: 7,
    });
    expect(textarea.value).toBe('The teh cat');
  });

  it('Add to dictionary sends the ADD_WORD contract message through chrome.runtime', () => {
    const textarea = makeTextarea();
    showSuggestionFor(textarea, [spellingIssue()]);

    card()?.querySelector<HTMLButtonElement>('.quill-card-add-dictionary')?.click();

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({ type: 'ADD_WORD', word: 'teh' });
    expect(textarea.value).toBe('The teh cat');
  });

  it('dismisses on Escape, the close button, and the returned dismiss function', () => {
    const textarea = makeTextarea();

    showSuggestionFor(textarea, [spellingIssue()]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(card()).toBeNull();

    showSuggestionFor(textarea, [spellingIssue()]);
    card()?.querySelector<HTMLButtonElement>('.quill-card-close')?.click();
    expect(card()).toBeNull();

    const dismiss = showSuggestionFor(textarea, [spellingIssue()]);
    dismiss();
    dismiss(); // idempotent
    expect(card()).toBeNull();
  });

  it('mounts nothing and returns a safe dismiss when there are no issues', () => {
    const textarea = makeTextarea();
    const dismiss = showSuggestionFor(textarea, []);

    expect(card()).toBeNull();
    expect(() => dismiss()).not.toThrow();
  });

  it('shows "n of N" and navigates three issues with next/previous, without re-checking', () => {
    const textarea = makeTextarea('teh recieve teh');
    showSuggestionFor(textarea, navigationIssues());

    expect(card()?.querySelector('.quill-card-position')?.textContent).toBe('1 of 3');
    expect(card()?.dataset.issueStart).toBe('0');
    expect(card()?.querySelector<HTMLButtonElement>('.quill-card-prev')?.disabled).toBe(true);

    card()?.querySelector<HTMLButtonElement>('.quill-card-next')?.click();
    expect(card()?.querySelector('.quill-card-position')?.textContent).toBe('2 of 3');
    expect(card()?.dataset.issueStart).toBe('4');
    expect(card()?.dataset.ruleId).toBe('spelling-b');
    expect(card()?.querySelector('.quill-card-original')?.textContent).toBe('recieve');

    card()?.querySelector<HTMLButtonElement>('.quill-card-next')?.click();
    expect(card()?.querySelector('.quill-card-position')?.textContent).toBe('3 of 3');
    expect(card()?.dataset.issueStart).toBe('12');
    expect(card()?.querySelector<HTMLButtonElement>('.quill-card-next')?.disabled).toBe(true);

    card()?.querySelector<HTMLButtonElement>('.quill-card-prev')?.click();
    expect(card()?.querySelector('.quill-card-position')?.textContent).toBe('2 of 3');

    // Navigation never re-checks the editor or sends contract messages.
    expect(sendMessage).not.toHaveBeenCalled();
    expect(textarea.value).toBe('teh recieve teh');
    expect(document.querySelectorAll('.quill-suggestion-card')).toHaveLength(1);
  });

  it('Accept acts on the displayed issue after navigating', () => {
    const textarea = makeTextarea('teh recieve teh');
    showSuggestionFor(textarea, navigationIssues());

    card()?.querySelector<HTMLButtonElement>('.quill-card-next')?.click();
    expect(card()?.querySelector('.quill-card-position')?.textContent).toBe('2 of 3');
    card()?.querySelector<HTMLButtonElement>('.quill-card-accept')?.click();

    // Only the second issue's range was replaced; the others are untouched.
    expect(textarea.value).toBe('teh receive teh');
    expect(sendMessage).not.toHaveBeenCalled();
    expect(card()).toBeNull();
  });

  it('Ignore and Add-to-dictionary act on the displayed issue after navigating', () => {
    const textarea = makeTextarea('teh recieve teh');
    showSuggestionFor(textarea, navigationIssues());
    card()?.querySelector<HTMLButtonElement>('.quill-card-next')?.click();

    card()?.querySelector<HTMLButtonElement>('.quill-card-ignore')?.click();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      type: 'IGNORE_ISSUE',
      ruleId: 'spelling-b',
      start: 4,
      end: 11,
    });
    expect(textarea.value).toBe('teh recieve teh');

    sendMessage.mockClear();
    showSuggestionFor(textarea, navigationIssues(), {}, 1);
    expect(card()?.querySelector('.quill-card-position')?.textContent).toBe('2 of 3');
    card()?.querySelector<HTMLButtonElement>('.quill-card-add-dictionary')?.click();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({ type: 'ADD_WORD', word: 'recieve' });
  });

  it('still dismisses after navigating and accepts an optional starting index', () => {
    const textarea = makeTextarea('teh recieve teh');

    // Fourth-argument form starts on the second issue.
    const dismiss = showSuggestionFor(textarea, navigationIssues(), {}, 1);
    expect(card()?.querySelector('.quill-card-position')?.textContent).toBe('2 of 3');
    card()?.querySelector<HTMLButtonElement>('.quill-card-next')?.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(card()).toBeNull();
    dismiss(); // idempotent after the card already closed itself

    // options.currentIndex form starts on the last issue.
    showSuggestionFor(textarea, navigationIssues(), { currentIndex: 99 });
    expect(card()?.querySelector('.quill-card-position')?.textContent).toBe('3 of 3');
    card()?.querySelector<HTMLButtonElement>('.quill-card-close')?.click();
    expect(card()).toBeNull();
  });
});

describe('card position', () => {
  const place = (top: number, height: number): string => {
    const field = document.createElement('textarea');
    field.value = 'teh';
    document.body.appendChild(field);
    vi.spyOn(field, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top,
      bottom: top + height,
      width: 300,
      height,
    } as DOMRect);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    vi.stubGlobal('innerHeight', 600);
    const dismiss = showSuggestionFor(field, [
      {
        ruleId: 'spelling',
        category: 'spelling',
        severity: 'error',
        title: 'Spelling',
        message: 'Check',
        start: 0,
        end: 3,
        original: 'teh',
        replacements: [{ value: 'the' }],
      },
    ]);
    const result = document.querySelector<HTMLElement>('.quill-suggestion-card')!.style.top;
    dismiss();
    field.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    return result;
  };

  it('sits below the field when there is room', () => {
    expect(place(100, 50)).toBe('156px');
  });

  it('moves above a field near the bottom of the window', () => {
    expect(place(500, 50)).toBe('294px');
  });

  it('stays below a field that fills the window, where the page can scroll to it', () => {
    expect(place(10, 580)).toBe('596px');
  });
});

describe('undoing an accepted fix', () => {
  const setup = () => {
    const field = document.createElement('textarea');
    field.value = 'teh recieve teh';
    document.body.appendChild(field);
    return { field, issues: navigationIssues() };
  };

  it('restores each fix, in any order, after fixes of a different length', () => {
    const { field, issues } = setup();
    acceptReplacement(field, 'the', issues[2]!);
    acceptReplacement(field, 'received', issues[1]!);
    acceptReplacement(field, 'these', issues[0]!);
    expect(field.value).toBe('these received the');

    expect(undoReplacement(field, 'spelling-c', 12)).toBe(true);
    expect(field.value).toBe('these received teh');
    expect(undoReplacement(field, 'spelling-a', 0)).toBe(true);
    expect(undoReplacement(field, 'spelling-b', 4)).toBe(true);
    expect(field.value).toBe('teh recieve teh');
    expect(undoReplacement(field, 'spelling-b', 4)).toBe(false);
  });

  it('leaves the text alone when the fixed word was edited since', () => {
    const { field, issues } = setup();
    acceptReplacement(field, 'the', issues[0]!);
    field.value = 'thy recieve teh';
    expect(undoReplacement(field, 'spelling-a', 0)).toBe(false);
    expect(field.value).toBe('thy recieve teh');
  });

  it("works from the card's own Undo button", () => {
    const { field, issues } = setup();
    showSuggestionFor(field, issues);
    document.querySelector<HTMLButtonElement>('.quill-card-accept')!.click();
    expect(field.value).toBe('the recieve teh');
    document.querySelector<HTMLButtonElement>('.quill-undo-button')!.click();
    expect(field.value).toBe('teh recieve teh');
  });
});

describe('a field the page has locked', () => {
  it.each([
    ['read-only', '<textarea readonly>I saw teh cat</textarea>'],
    ['disabled', '<textarea disabled>I saw teh cat</textarea>'],
    ['not editable', '<div contenteditable="false">I saw teh cat</div>'],
  ])('is never changed when it is %s', (_name, html) => {
    document.body.innerHTML = html;
    const field = document.querySelector<HTMLElement>('textarea, div')!;
    const issue = spellingIssue({ start: 6, end: 9 });
    expect(isEditableField(field)).toBe(false);
    expect(acceptReplacement(field, 'the', issue)).toBe(false);
    expect(readFieldText(field)).toBe('I saw teh cat');
  });
});
