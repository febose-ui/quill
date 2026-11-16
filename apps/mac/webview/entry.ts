/**
 * Browser entry for the hidden Tauri window. Loaded by `index.html`; it finds
 * the host elements, resolves the real local Tauri bridge and starts the app.
 * Keeping auto-start here (separate from `app.ts`) lets tests import the app
 * without any side effects.
 */
import { mountWebview } from './app';
import { createTauriInvoke } from './ipc';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function start(): void {
  const results = byId('quill-results');
  const insights = byId('quill-insights');
  if (!results || !insights) {
    return;
  }

  const editor = byId<HTMLTextAreaElement>('quill-editor');
  mountWebview({ results, insights, editor }, createTauriInvoke());
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}
