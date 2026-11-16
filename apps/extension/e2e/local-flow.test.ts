// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMessage, type Message } from '@quill/extension/shared/messages';
import { AI_NOT_CONNECTED } from '@quill/extension/cards';
import { isGmailCompose, observeGmailCompose } from '@quill/extension/gmail';
import { buildGmailFixture, buildTextareaFixture, mountFixture, spellingIssue } from './fixtures';
import { contentEditableAdapter, createLocalFlowHarness, textareaAdapter } from './harness';

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function button(card: HTMLElement, selector: string): HTMLButtonElement {
  const el = card.querySelector<HTMLButtonElement>(selector);
  if (!el) throw new Error(`Card button not found: ${selector}`);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('normal textarea local flow', () => {
  it('renders a suggestion card for a sample issue with the AI disclosure', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const issue = spellingIssue(fixture.text);

    const card = harness.presentIssue(issue);

    expect(document.body.contains(card)).toBe(true);
    expect(card.dataset.ruleId).toBe('spelling');
    expect(card.querySelector('.quill-card-original')?.textContent).toBe('teh');
    expect(card.textContent).toContain(AI_NOT_CONNECTED);
  });

  it('Accept edits the textarea locally and records a CHECK_REQUEST for the new text', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const issue = spellingIssue(fixture.text);
    const card = harness.presentIssue(issue);

    button(card, '.quill-card-accept').click();

    expect(harness.applyReplacement).toHaveBeenCalledWith('the', issue);
    expect(fixture.editor.value).toBe('This the quick brown fox.');
    expect(harness.chromeMock.messages).toContainEqual({
      type: 'CHECK_REQUEST',
      requestId: expect.any(String),
      text: 'This the quick brown fox.',
    });
    expect(document.body.contains(card)).toBe(false);
  });

  it('Ignore sends IGNORE_ISSUE through the mock chrome.runtime channel', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const card = harness.presentIssue(spellingIssue(fixture.text));

    button(card, '.quill-card-ignore').click();

    expect(harness.chromeMock.sendMessage).toHaveBeenCalledWith({
      type: 'IGNORE_ISSUE',
      ruleId: 'spelling',
      start: 5,
      end: 8,
    });
  });

  it('Add to dictionary sends ADD_WORD with the original word', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const card = harness.presentIssue(spellingIssue(fixture.text));

    button(card, '.quill-card-add-dictionary').click();

    expect(harness.chromeMock.sendMessage).toHaveBeenCalledWith({
      type: 'ADD_WORD',
      word: 'teh',
    });
  });

  it('records only valid local contract messages for all three actions', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const issue = spellingIssue(fixture.text);

    button(harness.presentIssue(issue), '.quill-card-accept').click();
    button(harness.presentIssue(issue), '.quill-card-ignore').click();
    button(harness.presentIssue(issue), '.quill-card-add-dictionary').click();

    const messages: Message[] = harness.chromeMock.messages;
    expect(messages).toHaveLength(3);
    expect(messages.every(isMessage)).toBe(true);
    expect(messages.map((message) => message.type)).toEqual([
      'CHECK_REQUEST',
      'IGNORE_ISSUE',
      'ADD_WORD',
    ]);
  });
});

describe('Gmail-like compose local flow', () => {
  it('isGmailCompose recognises the compose editor in the fixture', () => {
    const fixture = buildGmailFixture();
    expect(isGmailCompose(fixture.editor)).toBe(true);
    expect(fixture.editor.getAttribute('aria-label')).toBe('Message Body');
  });

  it('observeGmailCompose reports a compose editor already in the DOM', () => {
    const fixture = buildGmailFixture();
    const onEditor = vi.fn<(el: HTMLElement) => void>();

    const stop = observeGmailCompose(onEditor);

    expect(onEditor).toHaveBeenCalledTimes(1);
    expect(onEditor.mock.calls[0]?.[0]).toBe(fixture.editor);
    stop();
  });

  it('observeGmailCompose reports a compose editor introduced by navigation', async () => {
    const root = mountFixture('<div id="thread"></div>');
    const onEditor = vi.fn<(el: HTMLElement) => void>();
    const stop = observeGmailCompose(onEditor);
    expect(onEditor).not.toHaveBeenCalled();

    const thread = root.querySelector<HTMLElement>('#thread');
    if (!thread) throw new Error('Missing #thread in Gmail fixture');
    thread.innerHTML =
      '<div class="ark-apa-container">' +
      '<div aria-label="Message Body" contenteditable="true">New compose</div>' +
      '</div>';
    await flush();

    expect(onEditor).toHaveBeenCalledTimes(1);
    expect(onEditor.mock.calls[0]?.[0].getAttribute('aria-label')).toBe('Message Body');
    stop();
  });

  it('drives a card on the editor reported by the Gmail observer', () => {
    const fixture = buildGmailFixture();
    const editors: HTMLElement[] = [];
    const stop = observeGmailCompose((el) => {
      editors.push(el);
    });
    expect(editors[0]).toBe(fixture.editor);

    const harness = createLocalFlowHarness(contentEditableAdapter(fixture.editor));
    const card = harness.presentIssue(spellingIssue(fixture.text));
    button(card, '.quill-card-ignore').click();

    expect(harness.chromeMock.messages).toContainEqual({
      type: 'IGNORE_ISSUE',
      ruleId: 'spelling',
      start: 6,
      end: 9,
    });
    expect(fixture.editor.textContent).toBe('Hello teh world.');
    stop();
  });
});
