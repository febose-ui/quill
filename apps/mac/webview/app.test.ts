// @vitest-environment happy-dom
/**
 * happy-dom test for the Mac webview host. It proves both panels mount from a
 * single local store, that a sample InsightsPayload + issues render in both,
 * the literal AI placeholder is present in both, and that a check is issued
 * over local Tauri IPC (an injected fake invoker stands in for the shell).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InsightsPayload, Issue } from '@quill/core';
import { mountWebview, renderPanels, type MountedWebview } from './app';
import { CHECK_TEXT_COMMAND, type CheckPayload, type Invoke } from './ipc';
import { emptyState } from './store';

const mounted: MountedWebview[] = [];
const containers: HTMLElement[] = [];

function makeRoots(): {
  results: HTMLElement;
  insights: HTMLElement;
  editor: HTMLTextAreaElement;
} {
  const results = document.createElement('div');
  const insights = document.createElement('div');
  const editor = document.createElement('textarea');
  document.body.append(results, insights, editor);
  containers.push(results, insights, editor);
  return { results, insights, editor };
}

afterEach(() => {
  for (const app of mounted.splice(0)) {
    app.dispose();
  }
  for (const container of containers.splice(0)) {
    container.remove();
  }
});

const issues: Issue[] = [
  {
    ruleId: 'misspelling',
    category: 'spelling',
    severity: 'warning',
    title: 'Misspelling',
    message: 'Possible spelling mistake.',
    start: 0,
    end: 3,
    original: 'teh',
    replacements: [{ value: 'the', label: 'the' }],
  },
  {
    ruleId: 'repeated-word',
    category: 'grammar',
    severity: 'suggestion',
    title: 'Repeated word',
    message: 'This word is repeated.',
    start: 9,
    end: 13,
    original: 'the the',
    replacements: [{ value: 'the' }],
  },
];

const insights: InsightsPayload = {
  scores: { clarity: 82, engagement: 74, delivery: 91, overall: 83 },
  tone: { label: 'friendly', confidence: 0.86, evidence: ['thanks'] },
  stats: { words: 120, characters: 640, sentences: 8, paragraphs: 2, readingMinutes: 1 },
  categoryCounts: { spelling: 1, grammar: 1 },
  goalAdherence: 78,
  issueCount: 2,
};

const payload: CheckPayload = {
  result: { text: 'teh cat the the', issues },
  insights,
};

/** An injectable invoker that records every call and resolves to `payload`. */
function fakeInvoke(): {
  invoke: Invoke;
  calls: Array<{ command: string; args?: Record<string, unknown> }>;
} {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const invoke: Invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    calls.push({ command, args });
    return Promise.resolve(payload as unknown as T);
  };
  return { invoke, calls };
}

describe('Mac webview host', () => {
  it('mounts both panels with a sample payload and issues from one store', async () => {
    const roots = makeRoots();
    const { invoke, calls } = fakeInvoke();
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    await app.check(payload.result.text);

    // Results panel: both issues are present, grouped by category.
    expect(roots.results.querySelector('.quill-results-panel')).not.toBeNull();
    expect(roots.results.querySelectorAll('.issue').length).toBe(2);
    expect(roots.results.querySelector('.issue-count')?.textContent).toBe('2 issues');

    // Insights panel: score dials, tone, analytics and the issue summary.
    expect(roots.insights.querySelector('.quill-insights-panel')).not.toBeNull();
    expect(roots.insights.querySelectorAll('.score-dial').length).toBe(4);
    expect(roots.insights.querySelector('.tone-result')?.getAttribute('data-tone')).toBe(
      'friendly',
    );
    expect(roots.insights.querySelector('.stat[data-stat="words"] .stat-value')?.textContent).toBe(
      '120',
    );
    expect(roots.insights.querySelector('.issue-count')?.textContent).toBe('2 issues');

    // The literal AI placeholder is visible in both panels.
    expect(roots.results.querySelector('.ai-status')?.textContent).toBe('AI not connected');
    expect(roots.insights.querySelector('.ai-status')?.textContent).toBe('AI not connected');

    // The check went through local Tauri IPC only.
    expect(calls).toEqual([{ command: CHECK_TEXT_COMMAND, args: { text: payload.result.text } }]);
    expect(CHECK_TEXT_COMMAND).toBe('check_text');
  });

  it('renders the empty state in both panels before any check', () => {
    const roots = makeRoots();
    const { invoke } = fakeInvoke();
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    expect(roots.results.querySelector('.empty-state')?.textContent).toContain('No issues found');
    expect(roots.insights.querySelector('.empty-state')?.textContent).toContain('No issues found');
    expect(app.store.getState()).toEqual(emptyState());
  });

  it('publishes new snapshots to store subscribers', async () => {
    const roots = makeRoots();
    const { invoke } = fakeInvoke();
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    const listener = vi.fn();
    const unsubscribe = app.store.subscribe(listener);
    await app.check('teh cat the the');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(app.store.getState());
    unsubscribe();
  });

  it('renders both panels directly when renderPanels is called', () => {
    const roots = makeRoots();
    renderPanels({ result: payload.result, insights }, roots);

    expect(roots.results.querySelectorAll('.issue').length).toBe(2);
    expect(roots.insights.querySelectorAll('.score-dial').length).toBe(4);
  });

  it('forwards panel actions to the supplied handlers', async () => {
    const roots = makeRoots();
    const { invoke } = fakeInvoke();
    const onApply = vi.fn();
    const onIgnore = vi.fn();
    const onAddToDictionary = vi.fn();
    const app = mountWebview(roots, invoke, { onApply, onIgnore, onAddToDictionary });
    mounted.push(app);

    await app.check(payload.result.text);

    roots.results
      .querySelector('.apply-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    roots.insights
      .querySelector('.ignore-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    roots.results
      .querySelector('.add-dictionary-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onApply).toHaveBeenCalledWith(issues[0], { value: 'the', label: 'the' });
    expect(onIgnore).toHaveBeenCalledWith(issues[0]);
    expect(onAddToDictionary).toHaveBeenCalledWith('teh');
  });

  it('checks editor input locally and unmounts cleanly on dispose', async () => {
    const roots = makeRoots();
    const { invoke, calls } = fakeInvoke();
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    roots.editor.value = 'teh cat the the';
    roots.editor.dispatchEvent(new Event('input'));
    await Promise.resolve();

    expect(calls.length).toBe(1);
    expect(app.store.getState().result.issues.length).toBe(2);

    app.dispose();
    expect(roots.results.textContent).toBe('');
    expect(roots.insights.textContent).toBe('');

    roots.editor.dispatchEvent(new Event('input'));
    await Promise.resolve();
    expect(calls.length).toBe(1);
  });
});
