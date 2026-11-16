// @vitest-environment happy-dom
/**
 * DOM tests for the Mac results panel. The panel itself is a pure Preact
 * component; these tests drive it through happy-dom exactly as the shell would.
 */
import { h, render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Category, Issue, Replacement } from '@quill/core';
import { AI_NOT_CONNECTED, ResultsPanel } from './ResultsPanel';
import type { ResultsPanelProps } from './types';

const containers: HTMLElement[] = [];

/** Mount a panel into a fresh container that is cleaned up after each test. */
function mount(props: ResultsPanelProps): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  containers.push(container);
  render(h(ResultsPanel, props), container);
  return container;
}

afterEach(() => {
  for (const container of containers.splice(0)) {
    render(null, container);
    container.remove();
  }
});

/** Build a deterministic issue for a given category. */
function makeIssue(category: Category, ruleId: string, fix?: Replacement): Issue {
  return {
    ruleId,
    category,
    severity: 'warning',
    title: `${category} title`,
    message: `${category} message`,
    start: 0,
    end: 3,
    original: 'teh',
    replacements: fix ? [fix] : [],
  };
}

describe('ResultsPanel', () => {
  it('shows the literal AI-not-connected state regardless of issues', () => {
    const container = mount({
      issues: [],
      onApply: vi.fn(),
      onIgnore: vi.fn(),
    });

    expect(container.textContent).toContain(AI_NOT_CONNECTED);
    expect(container.textContent).toContain('AI not connected');
    expect(container.querySelector('.ai-status')?.textContent).toBe('AI not connected');
  });

  it('renders an explicit empty state when there are no issues', () => {
    const container = mount({
      issues: [],
      onApply: vi.fn(),
      onIgnore: vi.fn(),
    });

    const empty = container.querySelector('.empty-state');
    expect(empty).not.toBeNull();
    expect(empty?.textContent).toContain('No issues found');
    expect(container.querySelectorAll('.issue-group').length).toBe(0);
    expect(container.querySelector('.issue-count')?.textContent).toBe('0 issues');
  });

  it('groups issues by category in a stable order with per-group counts', () => {
    const style = makeIssue('style', 'weak-words');
    const spelling = makeIssue('spelling', 'misspelling');
    const grammar = makeIssue('grammar', 'repeated-word');
    const styleTwo = makeIssue('style', 'long-sentence');

    const container = mount({
      issues: [style, spelling, grammar, styleTwo],
      onApply: vi.fn(),
      onIgnore: vi.fn(),
    });

    const groupOrder = Array.from(container.querySelectorAll('.issue-group')).map((group) =>
      group.getAttribute('data-category'),
    );
    expect(groupOrder).toEqual(['spelling', 'grammar', 'style']);

    expect(container.querySelector('[data-category="spelling"] .category-count')?.textContent).toBe(
      '(1)',
    );
    expect(container.querySelector('[data-category="grammar"] .category-count')?.textContent).toBe(
      '(1)',
    );
    expect(container.querySelector('[data-category="style"] .category-count')?.textContent).toBe(
      '(2)',
    );

    // Issues stay inside their own group, in input order for that group.
    const styleRules = Array.from(container.querySelectorAll('[data-category="style"] .issue')).map(
      (row) => row.getAttribute('data-rule-id'),
    );
    expect(styleRules).toEqual(['weak-words', 'long-sentence']);

    expect(container.querySelector('.issue-count')?.textContent).toBe('4 issues');
  });

  it('calls onApply with the issue and the selected replacement', () => {
    const fix: Replacement = { value: 'the', label: 'the' };
    const issue = makeIssue('spelling', 'misspelling', fix);
    const onApply = vi.fn();

    const container = mount({ issues: [issue], onApply, onIgnore: vi.fn() });
    const applyButton = container.querySelector('.apply-button');
    expect(applyButton?.textContent).toBe('Apply: the');

    applyButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(issue, fix);
  });

  it('calls onIgnore with the issue', () => {
    const issue = makeIssue('grammar', 'repeated-word');
    const onIgnore = vi.fn();

    const container = mount({ issues: [issue], onApply: vi.fn(), onIgnore });
    container
      .querySelector('.ignore-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onIgnore).toHaveBeenCalledTimes(1);
    expect(onIgnore).toHaveBeenCalledWith(issue);
  });

  it('optionally offers Add to dictionary for spelling issues only', () => {
    const spelling = makeIssue('spelling', 'misspelling');
    const grammar = makeIssue('grammar', 'repeated-word');
    const onAddToDictionary = vi.fn();

    const container = mount({
      issues: [spelling, grammar],
      onApply: vi.fn(),
      onIgnore: vi.fn(),
      onAddToDictionary,
    });

    expect(container.querySelectorAll('.add-dictionary-button').length).toBe(1);
    container
      .querySelector('.add-dictionary-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onAddToDictionary).toHaveBeenCalledWith(spelling.original);
  });

  it('renders the readability summary when supplied', () => {
    const container = mount({
      issues: [],
      readability: { fleschReadingEase: 60.25, fleschKincaidGrade: 8.5, label: 'Plain English' },
      onApply: vi.fn(),
      onIgnore: vi.fn(),
    });

    expect(container.querySelector('.readability')?.textContent).toContain('60.3');
    expect(container.querySelector('.readability')?.textContent).toContain('8.5');
    expect(container.querySelector('.readability')?.textContent).toContain('Plain English');
  });
});
