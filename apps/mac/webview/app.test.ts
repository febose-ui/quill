// @vitest-environment happy-dom
/**
 * happy-dom test for the Mac webview host. It proves a local TypeScript check
 * of text with a misspelling/repeated word produces issues and a finite
 * InsightsPayload, that both panels render it with the literal "AI not
 * connected", and that no text is ever sent to Rust (the only IPC reads the
 * system selection).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InsightsPayload, Issue } from '@quill/core';
import { mountWebview, renderPanels, type MountedWebview } from './app';
import type { Invoke, Selection } from './ipc';
import { emptyState } from './store';

const mounted: MountedWebview[] = [];
const containers: HTMLElement[] = [];
const TEXT = 'I recieve teh letter. This is is a test.';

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
    ruleId: 'spelling',
    category: 'spelling',
    severity: 'warning',
    title: 'Misspelling',
    message: 'Possible spelling mistake.',
    start: 2,
    end: 9,
    original: 'recieve',
    replacements: [{ value: 'receive', label: 'receive' }],
  },
  {
    ruleId: 'repeated-word',
    category: 'grammar',
    severity: 'suggestion',
    title: 'Repeated word',
    message: 'This word is repeated.',
    start: 28,
    end: 32,
    original: 'is is',
    replacements: [{ value: 'is' }],
  },
];

const insights: InsightsPayload = {
  scores: { clarity: 82, engagement: 74, delivery: 91, overall: 83 },
  tone: { label: 'friendly', confidence: 0.86, evidence: ['thanks'] },
  stats: { words: 9, characters: 41, sentences: 2, paragraphs: 1, readingMinutes: 0.045 },
  categoryCounts: { spelling: 1, grammar: 1 },
  goalAdherence: 78,
  issueCount: 2,
};

/** An invoker that records every call; used only to read the selection. */
function fakeInvoke(selection?: Selection): {
  invoke: Invoke;
  calls: Array<{ command: string; args?: Record<string, unknown> }>;
} {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const invoke: Invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    calls.push({ command, args });
    return Promise.resolve((selection ?? {}) as unknown as T);
  };
  return { invoke, calls };
}

describe('Mac webview host', () => {
  it('checks locally and renders both panels with real issues and finite insights', async () => {
    const roots = makeRoots();
    const { invoke, calls } = fakeInvoke();
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    const payload = await app.check(TEXT);

    // Real local issues: a misspelling and a repeated word.
    expect(payload.result.issues.some((issue) => issue.ruleId === 'spelling')).toBe(true);
    expect(payload.result.issues.some((issue) => issue.ruleId === 'repeated-word')).toBe(true);

    // Finite insights, consistent with the issue count.
    expect(Number.isFinite(payload.insights.scores.overall)).toBe(true);
    expect(Number.isFinite(payload.insights.goalAdherence)).toBe(true);
    expect(payload.insights.issueCount).toBe(payload.result.issues.length);

    // Results panel renders both issues, grouped by category.
    expect(roots.results.querySelector('.quill-results-panel')).not.toBeNull();
    expect(roots.results.querySelectorAll('.issue').length).toBe(payload.result.issues.length);
    expect(roots.results.querySelector('.issue-count')?.textContent).toBe(
      `${payload.result.issues.length} issues`,
    );

    // Insights panel renders score dials, tone and analytics from the local payload.
    expect(roots.insights.querySelector('.quill-insights-panel')).not.toBeNull();
    expect(roots.insights.querySelectorAll('.score-dial').length).toBe(4);
    expect(roots.insights.querySelector('.tone-result')).not.toBeNull();
    expect(roots.insights.querySelector('.stat[data-stat="words"] .stat-value')?.textContent).toBe(
      String(payload.insights.stats.words),
    );
    expect(roots.insights.querySelector('.issue-count')?.textContent).toBe(
      `${payload.insights.issueCount} issues`,
    );

    // The literal AI placeholder is visible in both panels.
    expect(roots.results.querySelector('.ai-status')?.textContent).toBe('AI not connected');
    expect(roots.insights.querySelector('.ai-status')?.textContent).toBe('AI not connected');

    // No check was sent over IPC — checking is entirely local TypeScript.
    expect(calls).toEqual([]);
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
    const app = mountWebview(roots);
    mounted.push(app);

    const listener = vi.fn();
    const unsubscribe = app.store.subscribe(listener);
    await app.check(TEXT);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(app.store.getState());
    unsubscribe();
  });

  it('renders both panels directly when renderPanels is called', () => {
    const roots = makeRoots();
    renderPanels({ result: { text: TEXT, issues }, insights }, roots);

    expect(roots.results.querySelectorAll('.issue').length).toBe(2);
    expect(roots.insights.querySelectorAll('.score-dial').length).toBe(4);
  });

  it('forwards panel actions to the supplied handlers', () => {
    const roots = makeRoots();
    const onApply = vi.fn();
    const onIgnore = vi.fn();
    const onAddToDictionary = vi.fn();
    renderPanels({ result: { text: TEXT, issues }, insights }, roots, {
      onApply,
      onIgnore,
      onAddToDictionary,
    });

    roots.results
      .querySelector('.apply-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    roots.insights
      .querySelector('.ignore-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    roots.results
      .querySelector('.add-dictionary-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onApply).toHaveBeenCalledWith(issues[0], { value: 'receive', label: 'receive' });
    expect(onIgnore).toHaveBeenCalledWith(issues[0]);
    expect(onAddToDictionary).toHaveBeenCalledWith('recieve');
  });

  it('checks editor input locally (no IPC) and unmounts cleanly on dispose', async () => {
    const roots = makeRoots();
    const { invoke, calls } = fakeInvoke();
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    roots.editor.value = TEXT;
    roots.editor.dispatchEvent(new Event('input'));
    await Promise.resolve();

    expect(calls).toEqual([]);
    expect(app.store.getState().result.issues.length).toBeGreaterThan(0);

    app.dispose();
    expect(roots.results.textContent).toBe('');
    expect(roots.insights.textContent).toBe('');

    roots.editor.dispatchEvent(new Event('input'));
    await Promise.resolve();
    expect(calls).toEqual([]);
  });

  it('reads the system selection over IPC then checks its text locally', async () => {
    const roots = makeRoots();
    const { invoke, calls } = fakeInvoke({ text: TEXT, start: 0, end: TEXT.length });
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    const payload = await app.checkSelection();

    expect(calls).toEqual([{ command: 'check_selection', args: undefined }]);
    expect(roots.editor.value).toBe(TEXT);
    expect(payload?.result.issues.some((issue) => issue.ruleId === 'repeated-word')).toBe(true);
    expect(roots.results.querySelector('.ai-status')?.textContent).toBe('AI not connected');
  });

  it('returns null from checkSelection without an IPC bridge or on denial', async () => {
    const roots = makeRoots();
    const withoutBridge = mountWebview(roots);
    mounted.push(withoutBridge);
    await expect(withoutBridge.checkSelection()).resolves.toBeNull();

    const invoke: Invoke = () => Promise.reject(new Error('permission denied'));
    const denied = mountWebview(makeRoots(), invoke);
    mounted.push(denied);
    await expect(denied.checkSelection()).resolves.toBeNull();
  });

  it('surfaces a permission error in both panels instead of failing silently', async () => {
    const roots = makeRoots();
    const message =
      'Accessibility permission is not granted. Enable Quill under System Settings > Privacy & Security > Accessibility.';
    const invoke: Invoke = () => Promise.reject(new Error(message));
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    await expect(app.checkSelection()).resolves.toBeNull();

    expect(app.store.getState().error).toBe(message);
    expect(roots.results.querySelector('.quill-status')?.textContent).toBe(message);
    expect(roots.insights.querySelector('.quill-status')?.textContent).toBe(message);
  });

  it('checks a prefetched selection without a second IPC read', async () => {
    const roots = makeRoots();
    const { invoke, calls } = fakeInvoke();
    const app = mountWebview(roots, invoke);
    mounted.push(app);

    await app.checkSelection({ text: TEXT, start: 0, end: TEXT.length });

    expect(calls).toEqual([]);
    expect(roots.editor.value).toBe(TEXT);
    expect(app.store.getState().error).toBeNull();
  });
});
