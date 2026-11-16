import { describe, expect, it, vi } from 'vitest';
import type { CheckResult, Checker, Issue, Replacement } from '@quill/core';
import { createMacFlow } from './createMacFlow';
import type {
  MacFlow,
  ResultsUI,
  SelectedText,
  SelectionHelper,
  ShortcutSource,
} from './types';

class FakeShortcut implements ShortcutSource {
  private callback: (() => void) | null = null;

  onCheckSelection(cb: () => void): void {
    this.callback = cb;
  }

  press(): void {
    this.callback?.();
  }
}

class FakeHelper implements SelectionHelper {
  selection: SelectedText | null = null;
  getSelectionError: Error | null = null;
  replaceResult = true;
  replaceError: Error | null = null;
  lastReplace: string | null = null;

  async getSelection(): Promise<SelectedText | null> {
    if (this.getSelectionError !== null) {
      throw this.getSelectionError;
    }
    return this.selection;
  }

  async replaceSelection(text: string): Promise<boolean> {
    this.lastReplace = text;
    if (this.replaceError !== null) {
      throw this.replaceError;
    }
    return this.replaceResult;
  }
}

class FakeUI implements ResultsUI {
  readonly rendered: CheckResult[] = [];

  render(result: CheckResult): void {
    this.rendered.push(result);
  }
}

class FakeChecker implements Checker {
  result: CheckResult = { text: '', issues: [] };
  readonly flushCalls: string[] = [];
  throwOnFlush = false;

  request(text: string, onResult: (result: CheckResult) => void): void {
    onResult(this.flush(text));
  }

  flush(text: string): CheckResult {
    this.flushCalls.push(text);
    if (this.throwOnFlush) {
      throw new Error('checker failed');
    }
    return this.result;
  }

  clear(): void {
    this.flushCalls.length = 0;
  }
}

interface Fixture {
  flow: MacFlow;
  shortcut: FakeShortcut;
  helper: FakeHelper;
  ui: FakeUI;
  checker: FakeChecker;
}

function setup(): Fixture {
  const shortcut = new FakeShortcut();
  const helper = new FakeHelper();
  const ui = new FakeUI();
  const checker = new FakeChecker();
  const flow = createMacFlow({ shortcut, helper, ui, checker });
  return { flow, shortcut, helper, ui, checker };
}

function makeIssue(replacement: Replacement): Issue {
  return {
    ruleId: 'spelling',
    category: 'spelling',
    severity: 'warning',
    title: 'Misspelling',
    message: 'Possible misspelling',
    start: 7,
    end: 12,
    original: 'appls',
    replacements: [replacement],
  };
}

async function checkedFlow(): Promise<Fixture> {
  const fixture = setup();
  const replacement: Replacement = { value: 'apples' };
  const issue = makeIssue(replacement);
  fixture.helper.selection = { text: 'I like appls.', start: 0, end: 13 };
  fixture.checker.result = { text: 'I like appls.', issues: [issue] };
  await fixture.flow.checkSelection();
  return fixture;
}

describe('createMacFlow', () => {
  it('runs the full flow from shortcut to render and applies a chosen replacement', async () => {
    const { flow, shortcut, helper, ui, checker } = setup();
    const replacement: Replacement = { value: 'apples', label: 'apples' };
    const issue = makeIssue(replacement);
    const result: CheckResult = { text: 'I like appls.', issues: [issue] };

    helper.selection = { text: result.text, start: 4, end: 17 };
    checker.result = result;

    shortcut.press();
    await vi.waitFor(() => expect(ui.rendered).toHaveLength(1));

    expect(checker.flushCalls).toEqual(['I like appls.']);
    expect(ui.rendered[0]).toBe(result);

    await expect(flow.applyReplacement(issue, replacement)).resolves.toBe(true);
    expect(helper.lastReplace).toBe('I like apples.');
  });

  it('renders the empty state and does not check when there is no selection', async () => {
    const { flow, helper, ui, checker } = setup();
    helper.selection = null;

    await expect(flow.checkSelection()).resolves.toBeUndefined();

    expect(checker.flushCalls).toEqual([]);
    expect(ui.rendered).toEqual([{ text: '', issues: [] }]);
  });

  it('handles helper read errors without throwing', async () => {
    const { flow, helper, ui, checker } = setup();
    helper.getSelectionError = new Error('access denied');

    await expect(flow.checkSelection()).resolves.toBeUndefined();

    expect(checker.flushCalls).toEqual([]);
    expect(ui.rendered).toEqual([{ text: '', issues: [] }]);
  });

  it('handles checker errors without throwing', async () => {
    const { flow, helper, ui, checker } = setup();
    helper.selection = { text: 'I like appls.', start: 0, end: 13 };
    checker.throwOnFlush = true;

    await expect(flow.checkSelection()).resolves.toBeUndefined();

    expect(ui.rendered).toEqual([{ text: 'I like appls.', issues: [] }]);
  });

  it('returns false and does not throw when a replacement fails', async () => {
    const { flow, helper } = await checkedFlow();
    const replacement: Replacement = { value: 'apples' };
    const issue = makeIssue(replacement);

    // The helper reports the write as unsuccessful.
    helper.replaceResult = false;
    await expect(flow.applyReplacement(issue, replacement)).resolves.toBe(false);
    expect(helper.lastReplace).toBe('I like apples.');

    // The helper throws while writing.
    helper.replaceError = new Error('write failed');
    await expect(flow.applyReplacement(issue, replacement)).resolves.toBe(false);
  });

  it('returns false when applying a replacement before any selection was checked', async () => {
    const { flow, helper } = setup();
    const replacement: Replacement = { value: 'apples' };

    await expect(flow.applyReplacement(makeIssue(replacement), replacement)).resolves.toBe(false);
    expect(helper.lastReplace).toBeNull();
  });

  it('stops reacting to the shortcut after dispose', async () => {
    const { flow, shortcut, ui, checker } = setup();

    flow.dispose();
    shortcut.press();
    await Promise.resolve();

    expect(checker.flushCalls).toEqual([]);
    expect(ui.rendered).toEqual([]);
  });
});
