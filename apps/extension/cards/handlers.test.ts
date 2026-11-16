// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import type { Message } from '@quill/extension/shared/messages';
import { createContractHandlers } from './handlers';
import { renderSuggestionCard } from './renderSuggestionCard';

const issue: Issue = {
  ruleId: 'spelling',
  category: 'spelling',
  severity: 'error',
  title: 'Possible spelling mistake',
  message: 'Misspelled word.',
  start: 0,
  end: 3,
  original: 'teh',
  replacements: [{ value: 'the', label: 'the' }],
};

function setup() {
  const send = vi.fn<(message: Message) => void>();
  const applyReplacement = vi.fn<(value: string, target: Issue) => void>();
  const handlers = createContractHandlers(issue, { send, applyReplacement });
  const card = renderSuggestionCard(issue, handlers);
  document.body.appendChild(card);
  return { send, applyReplacement, card };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('createContractHandlers', () => {
  it('sends IGNORE_ISSUE with the issue identity when Ignore is clicked', () => {
    const { send, card } = setup();

    card.querySelector<HTMLButtonElement>('.quill-card-ignore')?.click();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      type: 'IGNORE_ISSUE',
      ruleId: 'spelling',
      start: 0,
      end: 3,
    });
  });

  it('sends ADD_WORD with the original text when Add to dictionary is clicked', () => {
    const { send, card } = setup();

    card.querySelector<HTMLButtonElement>('.quill-card-add-dictionary')?.click();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: 'ADD_WORD', word: 'teh' });
  });

  it('forwards Accept to the local replacement callback (no contract message exists)', () => {
    const { send, applyReplacement, card } = setup();

    card.querySelector<HTMLButtonElement>('.quill-card-accept')?.click();

    expect(applyReplacement).toHaveBeenCalledTimes(1);
    expect(applyReplacement).toHaveBeenCalledWith('the', issue);
    expect(send).not.toHaveBeenCalled();
  });
});
