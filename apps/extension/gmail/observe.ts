/**
 * Gmail compose observer.
 *
 * Gmail is a single-page app: compose windows and their editors are added,
 * removed and replaced without a full page load. A MutationObserver watches
 * the document for those changes and reports each newly seen compose editor
 * exactly once through `onEditor`. The returned function stops all observation.
 *
 * This module performs no network access and contains no model/AI code.
 */

import { findComposeEditors } from './detect';

/** Disconnects the observer and prevents any further editor callbacks. */
export type StopObserving = () => void;

/**
 * Observe the document for Gmail compose editors and feed each new editor to
 * `onEditor`. The scan runs immediately for editors already present and again
 * whenever the DOM changes (Gmail navigation / compose open or close).
 */
export function observeGmailCompose(onEditor: (el: HTMLElement) => void): StopObserving {
  const reported = new WeakSet<HTMLElement>();
  let stopped = false;

  const scan = (): void => {
    if (stopped) return;
    for (const el of findComposeEditors()) {
      if (reported.has(el)) continue;
      reported.add(el);
      onEditor(el);
    }
  };

  const observer =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
          scan();
        })
      : null;

  // Report editors that are already in the DOM before any mutation happens.
  scan();

  if (observer) {
    observer.observe(document.body ?? document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['contenteditable', 'aria-label', 'class'],
    });
  }

  return () => {
    if (stopped) return;
    stopped = true;
    observer?.disconnect();
  };
}
