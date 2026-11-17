/**
 * DOM rendering for the popup and options page.
 *
 * Plain DOM is used deliberately: it is deterministic, needs no build-time
 * JSX transform, and is straightforward to exercise in happy-dom. The UI only
 * reads/writes settings through the injected `SettingsStore`, which in turn
 * persists via the background message contract.
 */
import type { Settings } from '@quill/extension/shared/messages';
import {
  applyThemePreference,
  readThemePreference,
  type ThemePreference,
} from '@quill/extension/cards/theme';
import { isLocale, type SettingsStore } from './store';

interface CheckboxRow {
  row: HTMLElement;
  input: HTMLInputElement;
}

function checkboxRow(id: string, label: string): CheckboxRow {
  const row = document.createElement('label');
  row.className = 'quill-row';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = id;
  row.append(input, document.createTextNode(` ${label}`));
  return { row, input };
}

function heading(text: string): HTMLElement {
  const node = document.createElement('h2');
  node.textContent = text;
  return node;
}

function localeSelect(): HTMLSelectElement {
  const select = document.createElement('select');
  select.id = 'quill-locale';
  const options: Array<{ value: string; label: string }> = [
    { value: 'en-GB', label: 'English (UK)' },
    { value: 'en-US', label: 'English (US)' },
  ];
  for (const option of options) {
    const el = document.createElement('option');
    el.value = option.value;
    el.textContent = option.label;
    select.append(el);
  }
  return select;
}

/**
 * Build the settings form inside `root`, bind it to `store`, and paint the
 * current state. Returns an unsubscribe function that detaches the store
 * listener (useful when a page is torn down).
 */
export function renderSettingsUI(root: HTMLElement, store: SettingsStore): () => void {
  root.replaceChildren();

  const title = document.createElement('h1');
  title.textContent = 'Quill settings';
  root.append(title);

  const enabled = checkboxRow('quill-enabled', 'Enable Quill');
  root.append(enabled.row);

  // Theme follows the system until the user chooses an override. The choice is
  // local-only (localStorage) and mirrored to <html data-quill-theme>.
  root.append(heading('Appearance'));
  const themeSelect = document.createElement('select');
  themeSelect.id = 'quill-theme';
  themeSelect.className = 'quill-theme-select';
  for (const [value, text] of [
    ['system', 'System'],
    ['light', 'Light'],
    ['dark', 'Dark'],
  ] as const) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    themeSelect.append(option);
  }
  themeSelect.value = readThemePreference();
  themeSelect.addEventListener('change', () => {
    applyThemePreference(themeSelect.value as ThemePreference);
  });
  const themeRow = document.createElement('label');
  themeRow.className = 'quill-row';
  themeRow.append(document.createTextNode('Theme '), themeSelect);
  root.append(themeRow);

  root.append(heading('Language'));
  const locale = localeSelect();
  const localeRow = document.createElement('label');
  localeRow.className = 'quill-row';
  localeRow.append(document.createTextNode('Locale '), locale);
  root.append(localeRow);

  root.append(heading('Checks'));
  const showUnderlines = checkboxRow('quill-show-underlines', 'Show underlines');
  const checkSpelling = checkboxRow('quill-check-spelling', 'Spelling');
  const checkGrammar = checkboxRow('quill-check-grammar', 'Grammar');
  const checkStyle = checkboxRow('quill-check-style', 'Style');
  root.append(showUnderlines.row, checkSpelling.row, checkGrammar.row, checkStyle.row);

  root.append(heading('Personal dictionary'));
  const dictList = document.createElement('ul');
  dictList.id = 'quill-dict-list';
  const dictControls = document.createElement('div');
  dictControls.className = 'quill-dict-controls';
  const dictInput = document.createElement('input');
  dictInput.type = 'text';
  dictInput.id = 'quill-dict-input';
  dictInput.placeholder = 'Add a word';
  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.id = 'quill-dict-add';
  addButton.textContent = 'Add word';
  dictControls.append(dictInput, addButton);
  root.append(dictList, dictControls);

  const aiNote = document.createElement('p');
  aiNote.id = 'quill-ai-note';
  aiNote.className = 'quill-ai-note';
  aiNote.textContent = 'AI not connected';
  root.append(aiNote);

  enabled.input.addEventListener('change', () => {
    void store.update({ enabled: enabled.input.checked });
  });
  locale.addEventListener('change', () => {
    if (isLocale(locale.value)) void store.update({ locale: locale.value });
  });
  showUnderlines.input.addEventListener('change', () => {
    void store.update({ showUnderlines: showUnderlines.input.checked });
  });
  checkSpelling.input.addEventListener('change', () => {
    void store.update({ checkSpelling: checkSpelling.input.checked });
  });
  checkGrammar.input.addEventListener('change', () => {
    void store.update({ checkGrammar: checkGrammar.input.checked });
  });
  checkStyle.input.addEventListener('change', () => {
    void store.update({ checkStyle: checkStyle.input.checked });
  });

  addButton.addEventListener('click', () => {
    const value = dictInput.value;
    void store.addWord(value).then(() => {
      dictInput.value = '';
    });
  });
  dictInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') addButton.click();
  });

  function paint(settings: Settings): void {
    enabled.input.checked = settings.enabled;
    locale.value = settings.locale;
    showUnderlines.input.checked = settings.showUnderlines;
    checkSpelling.input.checked = settings.checkSpelling;
    checkGrammar.input.checked = settings.checkGrammar;
    checkStyle.input.checked = settings.checkStyle;

    dictList.replaceChildren();
    for (const word of settings.personalDictionary) {
      const item = document.createElement('li');
      item.className = 'quill-dict-item';
      const label = document.createElement('span');
      label.textContent = word;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'quill-dict-remove';
      remove.dataset.word = word;
      remove.textContent = 'Remove';
      remove.addEventListener('click', () => {
        void store.removeWord(word);
      });
      item.append(label, remove);
      dictList.append(item);
    }
  }

  const unsubscribe = store.subscribe(paint);
  paint(store.getSettings());
  return unsubscribe;
}
