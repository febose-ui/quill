/**
 * Gmail compose integration entry point.
 *
 * Public API (see docs/SPEC.md §5):
 *   - isGmailCompose(el) - detect a Gmail compose editor.
 *   - observeGmailCompose(onEditor) - watch for compose editors as Gmail
 *     navigates, returning a cleanup function.
 */
export { isGmailCompose } from './detect';
export { observeGmailCompose } from './observe';
export type { StopObserving } from './observe';
