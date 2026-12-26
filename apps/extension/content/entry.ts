/**
 * Content-script entry point.
 *
 * The manifest loads this file (via the build output `content/entry.js`) so the
 * controller starts exactly once when the script runs. `index.ts` deliberately
 * stays passive — it only exports start()/stop() — so unit tests can import and
 * drive the controller directly without triggering auto-start.
 *
 * On top of the controller's native editable-field detection, this entry mounts
 * the dedicated Gmail compose observer and registers every compose editor it
 * finds with the controller. Both paths are idempotent (the controller dedupes
 * by element), so a Gmail editor is never registered twice.
 */
import { observeGmailCompose } from '@quill/extension/gmail';
import { start } from './index';
import { registerEditor, stop, unregisterEditor } from './index';
import { mountGdocsIntegration } from './gdocsPanel';

// Google Docs types into a hidden frame of its own, which is not a text box.
const insideDocs =
  window !== window.top &&
  Array.from(location.ancestorOrigins ?? []).includes('https://docs.google.com');

// Auto-start the controller exactly once when the built content script loads.
if (!insideDocs) start();

// Mount the Gmail compose observer after the controller is running and feed
// every observed editor into the generic controller. Keep the set of editors we
// handed over so teardown can explicitly unregister them along with stopping
// the observer and controller.
const gmailEditors = new Set<HTMLElement>();
const stopGmailObserver = observeGmailCompose((editor) => {
  gmailEditors.add(editor);
  registerEditor(editor);
});

// On Google Docs the text lives on a canvas, so a side-panel adapter supplies
// the issue plan instead of inline underlines. It self-gates on the host page.
const gdocsIntegration = mountGdocsIntegration();

/** Stop the observer and controller together, for tests / a future unload hook. */
export function teardown(): void {
  stopGmailObserver();
  gmailEditors.forEach(unregisterEditor);
  gmailEditors.clear();
  gdocsIntegration.stop();
  // stop() disconnects the controller's MutationObserver and drops all state.
  stop();
}
