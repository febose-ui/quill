import type { CheckResult, Issue, Replacement } from '@quill/core';

/**
 * Minimal interfaces that let the Mac integration compile against the three
 * Mac sub-systems (shell / selection helper / results UI) before those agents
 * have finished. Each dependency is injected structurally, so this folder
 * never imports — and never needs to import — their in-progress code.
 */

/** The text currently selected in the active application. */
export interface SelectedText {
  text: string;
  start: number;
  end: number;
}

/** Source of the global "check selection" shortcut (Cmd+Shift+. on macOS). */
export interface ShortcutSource {
  /** Register a callback fired whenever the check-selection shortcut is pressed. */
  onCheckSelection(cb: () => void): void;
}

/** Reads and replaces the system-wide text selection. */
export interface SelectionHelper {
  getSelection(): Promise<SelectedText | null>;
  /** Replace the current selection; resolves to whether the write succeeded. */
  replaceSelection(text: string): Promise<boolean>;
}

/** Renders a check result in the results panel. */
export interface ResultsUI {
  render(result: CheckResult): void;
}

/** The controller returned by {@link createMacFlow}. */
export interface MacFlow {
  /** Run one check of the current selection and render the result. */
  checkSelection(): Promise<void>;
  /** Apply one replacement for a previously reported issue to the selection. */
  applyReplacement(issue: Issue, replacement: Replacement): Promise<boolean>;
  /** Stop reacting to the shortcut and forget cached selection state. */
  dispose(): void;
}
