/**
 * Adapter between the Mac integration's minimal {@link ResultsUI} contract and
 * the Preact {@link ResultsPanel} owned by the mac-ui agent.
 *
 * The integration deliberately depends only on a tiny structural interface
 * (`ResultsUI`) so it can be wired before any UI implementation exists. This
 * module is the concrete seam that mounts the real panel into a host-provided
 * element, forwards Apply/Ignore callbacks, and unmounts cleanly on `dispose`.
 *
 * No checking, model, or network code lives here — the panel is a pure view and
 * the host shell owns every action.
 */
import { h, render } from 'preact';
import type { CheckResult, Issue, Replacement } from '@quill/core';
import { ResultsPanel } from '../ui/src/index';
import type { ResultsUI } from './types';

/** Optional callbacks the host can wire up to panel actions. */
export interface PanelUIHandlers {
  /** Called when the user accepts a specific replacement for an issue. */
  onApply?: (issue: Issue, replacement: Replacement) => void;
  /** Called when the user dismisses an issue. */
  onIgnore?: (issue: Issue) => void;
}

/**
 * A {@link ResultsUI} that also owns its mounted Preact tree. The extra
 * `dispose()` lets the host tear the panel down without knowing about Preact.
 */
export interface PanelUI extends ResultsUI {
  /** Unmount the panel and release the mount reference. Idempotent. */
  dispose(): void;
}

/**
 * Create a results UI backed by the Preact panel.
 *
 * @param mount element the panel is rendered into (owned by the caller)
 * @param handlers optional Apply/Ignore callbacks; missing ones become no-ops
 */
export function createPanelUI(mount: HTMLElement, handlers: PanelUIHandlers = {}): PanelUI {
  let disposed = false;

  const onApply = (issue: Issue, replacement: Replacement): void => {
    handlers.onApply?.(issue, replacement);
  };
  const onIgnore = (issue: Issue): void => {
    handlers.onIgnore?.(issue);
  };

  function renderResult(result: CheckResult): void {
    if (disposed) {
      return;
    }

    render(
      h(ResultsPanel, {
        issues: result.issues,
        onApply,
        onIgnore,
      }),
      mount,
    );
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    // Preact removes everything it rendered into `mount`; the element itself
    // belongs to the host and is left in place.
    render(null, mount);
  }

  return { render: renderResult, dispose };
}
