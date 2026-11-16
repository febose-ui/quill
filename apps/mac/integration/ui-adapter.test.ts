// @vitest-environment happy-dom
/**
 * DOM tests for the Mac panel adapter. These drive the adapter exactly as the
 * host shell would: create a mounted UI, render CheckResults into it, click the
 * panel's buttons, and dispose it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Category, CheckResult, Issue, Replacement } from '@quill/core';
import { createPanelUI } from './ui-adapter';
import type { PanelUI } from './ui-adapter';

const mounts: HTMLElement[] = [];
const UIs: PanelUI[] = [];

/** Fresh mount for each test, removed afterwards. */
function setup(handlers: Parameters<typeof createPanelUI>[1] = {}): {
  mount: HTMLElement;
  ui: PanelUI;
} {
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  mounts.push(mount);

  const ui = createPanelUI(mount, handlers);
  UIs.push(ui);
  return { mount, ui };
}

afterEach(() => {
  for (const ui of UIs.splice(0)) {
    ui.dispose();
  }
  for (const mount of mounts.splice(0)) {
    mount.remove();
  }
});

/** Deterministic issue factory. */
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

function resultWith(...issues: Issue[]): CheckResult {
  return { text: 'teh', issues };
}

describe('createPanelUI', () => {
  it('mounts grouped issues and the literal AI-not-connected state', () => {
    const { mount, ui } = setup();
    ui.render(
      resultWith(
        makeIssue('style', 'weak-words'),
        makeIssue('spelling', 'misspelling'),
        makeIssue('grammar', 'repeated-word'),
      ),
    );

    const groups = Array.from(mount.querySelectorAll('.issue-group')).map((group) =>
      group.getAttribute('data-category'),
    );
    expect(groups).toEqual(['spelling', 'grammar', 'style']);
    expect(mount.querySelectorAll('.issue').length).toBe(3);
    expect(mount.querySelector('.issue-count')?.textContent).toBe('3 issues');
    expect(mount.textContent).toContain('AI not connected');
    expect(mount.querySelector('.ai-status')?.textContent).toBe('AI not connected');
  });

  it('forwards the Apply callback with the issue and chosen replacement', () => {
    const fix: Replacement = { value: 'the', label: 'the' };
    const issue = makeIssue('spelling', 'misspelling', fix);
    const onApply = vi.fn();
    const { mount, ui } = setup({ onApply });

    ui.render(resultWith(issue));
    const applyButton = mount.querySelector('.apply-button');
    expect(applyButton?.textContent).toBe('Apply: the');

    applyButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(issue, fix);
  });

  it('forwards the Ignore callback with the issue', () => {
    const issue = makeIssue('grammar', 'repeated-word');
    const onIgnore = vi.fn();
    const { mount, ui } = setup({ onIgnore });

    ui.render(resultWith(issue));
    mount
      .querySelector('.ignore-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onIgnore).toHaveBeenCalledTimes(1);
    expect(onIgnore).toHaveBeenCalledWith(issue);
  });

  it('does not throw when no handlers were supplied', () => {
    const { mount, ui } = setup();

    ui.render(resultWith(makeIssue('spelling', 'misspelling', { value: 'the' })));

    expect(() => {
      mount
        .querySelector('.apply-button')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      mount
        .querySelector('.ignore-button')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }).not.toThrow();
  });

  it('shows the empty state for an empty result, keeping the AI slot visible', () => {
    const { mount, ui } = setup();
    ui.render(resultWith());

    expect(mount.querySelector('.empty-state')?.textContent).toContain('No issues found');
    expect(mount.querySelectorAll('.issue-group').length).toBe(0);
    expect(mount.querySelector('.issue-count')?.textContent).toBe('0 issues');
    expect(mount.querySelector('.ai-status')?.textContent).toBe('AI not connected');
  });

  it('re-renders into the same mount when a new result arrives', () => {
    const { mount, ui } = setup();

    ui.render(resultWith(makeIssue('spelling', 'misspelling')));
    expect(mount.querySelectorAll('.quill-results-panel').length).toBe(1);
    expect(mount.querySelectorAll('.issue').length).toBe(1);

    ui.render(resultWith());
    expect(mount.querySelectorAll('.quill-results-panel').length).toBe(1);
    expect(mount.querySelector('.empty-state')).not.toBeNull();
    expect(mount.querySelectorAll('.issue').length).toBe(0);
  });

  it('unmounts cleanly on dispose and ignores renders afterwards', () => {
    const { mount, ui } = setup();

    ui.render(resultWith(makeIssue('grammar', 'repeated-word')));
    expect(mount.querySelector('.quill-results-panel')).not.toBeNull();

    ui.dispose();

    expect(mount.querySelector('.quill-results-panel')).toBeNull();
    expect(mount.innerHTML).toBe('');

    // Disposing twice and rendering after disposal are safe no-ops.
    expect(() => {
      ui.dispose();
      ui.render(resultWith(makeIssue('spelling', 'misspelling')));
    }).not.toThrow();
    expect(mount.innerHTML).toBe('');
  });
});
