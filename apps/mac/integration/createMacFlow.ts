import type { CheckResult, Checker, Issue, Replacement } from '@quill/core';
import type {
  MacFlow,
  ResultsUI,
  SelectedText,
  SelectionHelper,
  ShortcutSource,
} from './types';

/** Dependencies injected into {@link createMacFlow}. */
export interface MacFlowDeps {
  shortcut: ShortcutSource;
  helper: SelectionHelper;
  ui: ResultsUI;
  checker: Checker;
}

/** Shown to the UI when there is nothing to check (no selection / read error). */
const EMPTY_RESULT: CheckResult = { text: '', issues: [] };

/**
 * Wire the Mac shortcut, accessibility selection helper and results panel into
 * a single offline flow:
 *
 * 1. the shortcut fires `checkSelection()`;
 * 2. the selection helper supplies the selected text (or `null`);
 * 3. the injected {@link Checker} checks that text synchronously via `flush`;
 * 4. the result is rendered in the UI;
 * 5. `applyReplacement` writes a chosen fix back through the helper.
 *
 * Every external call that can fail (`getSelection`, `replaceSelection`, and
 * even `checker.flush`) is guarded so this flow never throws or leaks a
 * rejected promise. `Checker` is the shared contract from `@quill/core`; no
 * model or network code is involved.
 */
export function createMacFlow({ shortcut, helper, ui, checker }: MacFlowDeps): MacFlow {
  let disposed = false;
  let currentSelection: SelectedText | null = null;

  async function checkSelection(): Promise<void> {
    if (disposed) {
      return;
    }

    let selection: SelectedText | null;
    try {
      selection = await helper.getSelection();
    } catch {
      selection = null;
    }

    if (disposed) {
      return;
    }

    // No selection (or the read failed): show the empty state, never throw.
    if (selection === null) {
      currentSelection = null;
      ui.render(EMPTY_RESULT);
      return;
    }

    currentSelection = selection;

    let result: CheckResult;
    try {
      result = checker.flush(selection.text);
    } catch {
      result = { text: selection.text, issues: [] };
    }

    if (disposed) {
      return;
    }
    ui.render(result);
  }

  async function applyReplacement(issue: Issue, replacement: Replacement): Promise<boolean> {
    if (disposed || currentSelection === null) {
      return false;
    }

    const { text } = currentSelection;
    // Issue offsets are absolute into the checked text (here: the selection).
    if (issue.start < 0 || issue.end > text.length || issue.start > issue.end) {
      return false;
    }

    const nextText = text.slice(0, issue.start) + replacement.value + text.slice(issue.end);

    try {
      return (await helper.replaceSelection(nextText)) === true;
    } catch {
      return false;
    }
  }

  function dispose(): void {
    disposed = true;
    currentSelection = null;
  }

  // The shortcut callback is synchronous and fire-and-forget; all async work
  // and error handling live inside checkSelection().
  shortcut.onCheckSelection(() => {
    void checkSelection();
  });

  return { checkSelection, applyReplacement, dispose };
}
