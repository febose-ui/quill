/** Entry point for the full options page (options.html). */
import { initTheme } from '@quill/extension/cards/theme';
import { chromeSendMessage } from './messages';
import { createSettingsStore } from './store';
import { renderSettingsUI } from './ui';

initTheme();

const root = document.getElementById('quill-root');
if (root) {
  const store = createSettingsStore(chromeSendMessage);
  renderSettingsUI(root, store);
  void store.load();
}
