/** Entry point for the toolbar popup (popup.html). */
import { chromeSendMessage } from './messages';
import { createSettingsStore } from './store';
import { renderSettingsUI } from './ui';

const root = document.getElementById('quill-root');
if (root) {
  const store = createSettingsStore(chromeSendMessage);
  renderSettingsUI(root, store);
  void store.load();
}
