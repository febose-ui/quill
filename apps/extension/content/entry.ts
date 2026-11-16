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
import { registerEditor, stop } from './index';
import { mountGdocsIntegration } from './gdocsPanel';

// Auto-start the controller exactly once when the built content script loads.
start();

// Mount the Gmail compose observer after the controller is running and feed
// every observed editor into the generic controller.
const stopGmailObserver = observeGmailCompose((editor) => registerEditor(editor));

// On Google Docs the text lives on a canvas, so a side-panel adapter supplies
// the issue plan instead of inline underlines. It self-gates on the host page.
const gdocsIntegration = mountGdocsIntegration();

/** Stop the observer and controller together, for tests / a future unload hook. */
export function teardown(): void {
  stopGmailObserver();
  gdocsIntegration.stop();
  stop();
}
