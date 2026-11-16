/**
 * Entry point for the Quill side panel.
 *
 * Wires the injectable store to the local `chrome.runtime` transport and
 * renders into `#app`. It never imports a model or performs a network call.
 */
import { DEFAULT_GOALS } from '@quill/extension/shared/messages';
import { chromeSendMessage, onContractMessage } from './messages';
import { createSidepanelStore } from './store';
import { renderSidepanel } from './ui';

const root = document.getElementById('app');

if (root instanceof HTMLElement) {
  const store = createSidepanelStore({
    send: chromeSendMessage,
    initialGoals: DEFAULT_GOALS,
  });

  renderSidepanel(root, store);
  onContractMessage((message) => store.handleMessage(message));
  // Load persisted preferences and activity. Live editor updates arrive later
  // through the EDITOR_TEXT broadcast and are handled by the store.
  void store.loadGoals();
  void store.loadAnalytics();
}
