import { describe, expect, it, vi } from 'vitest';
import { createStore, emptyState } from './store';

describe('webview store', () => {
  it('starts from a finite empty state with distinct references', () => {
    const a = emptyState();
    const b = emptyState();

    expect(a.result.issues).toEqual([]);
    expect(a.insights.issueCount).toBe(0);
    expect(a.insights.scores).toEqual({ clarity: 0, engagement: 0, delivery: 0, overall: 0 });
    expect(a).not.toBe(b);
    expect(a.insights).not.toBe(b.insights);
  });

  it('merges patches, notifies listeners and supports unsubscribe', () => {
    const store = createStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    const first = {
      result: { text: 'hello', issues: [] },
      insights: { ...emptyState().insights, issueCount: 3 },
    };
    store.setState(first);

    expect(store.getState()).toEqual(first);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(first);

    unsubscribe();
    store.setState({ result: { text: 'again', issues: [] } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().result.text).toBe('again');
    expect(store.getState().insights.issueCount).toBe(3);
  });
});
