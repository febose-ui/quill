// @vitest-environment happy-dom
/**
 * Q16 — e2e with the real, already-merged rules.
 *
 * Drives the real facade + grammar engine (allRules) + readability analyser
 * end to end, entirely offline and deterministically. No spell checker and no
 * model/AI runtime is involved: every issue comes from local, rule-based code.
 * The only import from the harness is the local card/message test scaffolding.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckContext, Issue, PersonalDictionary } from '@quill/core';
import { createQuillCheck } from '@quill/core/facade';
import { createEngine } from '@quill/core/grammar/engine';
import { allRules } from '@quill/core/grammar/rules';
import { analyzeReadability } from '@quill/core/readability';
import { isMessage, type Message } from '@quill/extension/shared/messages';
import { buildTextareaFixture } from './fixtures';
import { createLocalFlowHarness, textareaAdapter } from './harness';

/** A short sentence whose opening "The the" triggers the repeated-word rule. */
const SHORT_SENTENCE = 'The the report arrived yesterday.';
/** A deliberately long, polysyllabic sentence (> 30 words) for style/readability. */
const LONG_SENTENCE =
  "Although the administration's comprehensive documentation ostensibly elucidates " +
  'extraordinarily intricate methodological considerations, the remarkably inexperienced ' +
  'interns invariably misunderstand the fundamentally consequential implications and ' +
  'consequently implement inappropriate, ineffective remedies that unfortunately exacerbate ' +
  'the originally identified complications.';
const TEXT = `${SHORT_SENTENCE} ${LONG_SENTENCE}`;

/** Minimal in-memory PersonalDictionary, used by the facade's injected checkers. */
function inMemoryDictionary(): PersonalDictionary {
  const words = new Set<string>();
  return {
    has: (word) => words.has(word),
    add: (word) => {
      words.add(word);
    },
    remove: (word) => {
      words.delete(word);
    },
    words: () => [...words],
  };
}

function findIssue(issues: Issue[], ruleId: string): Issue {
  const found = issues.find((issue) => issue.ruleId === ruleId);
  if (!found) throw new Error(`Expected an issue from rule "${ruleId}"`);
  return found;
}

function expectValidAbsoluteOffsets(issue: Issue, text: string): void {
  expect(issue.start).toBeGreaterThanOrEqual(0);
  expect(issue.end).toBeGreaterThan(issue.start);
  expect(issue.end).toBeLessThanOrEqual(text.length);
  expect(issue.original).toBe(text.slice(issue.start, issue.end));
}

describe('e2e with the real merged rules', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  /**
   * Build a facade whose checkers are the real merged modules. The facade
   * creates the CheckContext (text, locale and our in-memory dictionary) and
   * passes it to each injected checker; we capture it from the grammar one.
   */
  function buildChecker() {
    const personalDictionary = inMemoryDictionary();
    const engine = createEngine(allRules);
    let seenContext: CheckContext | undefined;

    const checker = createQuillCheck({
      personalDictionary,
      grammar: (ctx: CheckContext): Issue[] => {
        seenContext = ctx;
        return engine.check(ctx).issues;
      },
      readability: (ctx: CheckContext): Issue[] => analyzeReadability(ctx.text).issues,
    });

    return { checker, personalDictionary, getContext: () => seenContext };
  }

  it('produces repeated-word and long-sentence/readability issues with valid absolute offsets', () => {
    const { checker, personalDictionary, getContext } = buildChecker();
    const result = checker.flush(TEXT);

    expect(result.text).toBe(TEXT);
    expect(getContext()).toBeDefined();
    expect(getContext()?.text).toBe(TEXT);
    expect(getContext()?.locale).toBe('en-GB');
    expect(getContext()?.personalDictionary).toBe(personalDictionary);

    const issues = result.issues;

    const repeated = findIssue(issues, 'repeated-word');
    expect(repeated.category).toBe('grammar');
    expect(repeated.original).toBe('The the');
    expectValidAbsoluteOffsets(repeated, TEXT);

    const longSentence = findIssue(issues, 'long-sentence');
    expect(longSentence.category).toBe('style');
    expect(longSentence.original).toBe(LONG_SENTENCE);
    expectValidAbsoluteOffsets(longSentence, TEXT);

    const hardSentence = findIssue(issues, 'difficult-sentence');
    expect(hardSentence.category).toBe('readability');
    expectValidAbsoluteOffsets(hardSentence, TEXT);

    // Every merged issue honours the absolute, 0-based offset contract.
    for (const issue of issues) {
      expectValidAbsoluteOffsets(issue, TEXT);
    }
  });

  it('renders a real issue into a card and fires Ignore / Add-to-dictionary messages', () => {
    const { checker } = buildChecker();
    const repeated = findIssue(checker.flush(TEXT).issues, 'repeated-word');

    const fixture = buildTextareaFixture(TEXT);
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const card = harness.presentIssue(repeated);

    expect(document.body.contains(card)).toBe(true);
    expect(card.dataset.ruleId).toBe('repeated-word');
    expect(card.querySelector('.quill-card-original')?.textContent).toBe(repeated.original);
    expect(card.querySelector('.quill-card-rewrite-status')?.textContent).toBe('AI not connected');

    const ignoreButton = card.querySelector<HTMLButtonElement>('.quill-card-ignore');
    const dictionaryButton = card.querySelector<HTMLButtonElement>('.quill-card-add-dictionary');
    if (!ignoreButton || !dictionaryButton) throw new Error('Card action buttons are missing');

    ignoreButton.click();
    dictionaryButton.click();

    const messages: Message[] = harness.chromeMock.messages;
    expect(messages).toContainEqual({
      type: 'IGNORE_ISSUE',
      ruleId: 'repeated-word',
      start: repeated.start,
      end: repeated.end,
    });
    expect(messages).toContainEqual({ type: 'ADD_WORD', word: repeated.original });
    expect(messages.every(isMessage)).toBe(true);
  });
});
