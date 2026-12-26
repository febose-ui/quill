// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Message, type Settings } from '@quill/extension/shared/messages';
import type { SendMessage } from './messages';
import { createSettingsStore, mergeSettings, normalizeWord } from './store';
import { renderSettingsUI, type SettingsUIOptions } from './ui';

function cloneSettings(settings: Settings): Settings {
  return { ...settings, personalDictionary: [...settings.personalDictionary] };
}

function setup(initial: Settings = DEFAULT_SETTINGS, options: SettingsUIOptions = {}) {
  let settings = cloneSettings(initial);
  const sent: Message[] = [];
  const sendMessage: SendMessage = async (message) => {
    sent.push(message);
    switch (message.type) {
      case 'GET_SETTINGS':
        return { type: 'SETTINGS_RESULT', settings: cloneSettings(settings) };
      case 'SET_SETTINGS':
        settings = mergeSettings(settings, message.patch);
        return undefined;
      case 'ADD_WORD': {
        const word = normalizeWord(message.word);
        if (word !== '' && !settings.personalDictionary.includes(word)) {
          settings = {
            ...settings,
            personalDictionary: [...settings.personalDictionary, word],
          };
        }
        return undefined;
      }
      default:
        return undefined;
    }
  };

  const root = document.createElement('main');
  document.body.append(root);
  const store = createSettingsStore(sendMessage, initial);
  renderSettingsUI(root, store, options);
  return { root, store, sent, current: () => settings };
}

function must<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing element: ${selector}`);
  return node;
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe('renderSettingsUI', () => {
  it('renders all controls and the literal AI-not-connected note', () => {
    const { root } = setup();
    expect(must<HTMLInputElement>(root, '#quill-enabled').type).toBe('checkbox');
    expect(must<HTMLInputElement>(root, '#quill-show-underlines').type).toBe('checkbox');
    expect(must<HTMLInputElement>(root, '#quill-check-spelling').type).toBe('checkbox');
    expect(must<HTMLInputElement>(root, '#quill-check-grammar').type).toBe('checkbox');
    expect(must<HTMLInputElement>(root, '#quill-check-style').type).toBe('checkbox');
    expect(must<HTMLSelectElement>(root, '#quill-locale').options.length).toBe(2);
    expect(must(root, '#quill-dict-input')).toBeTruthy();
    expect(must(root, '#quill-dict-add')).toBeTruthy();
    expect(must(root, '#quill-dict-list')).toBeTruthy();
    expect(must(root, '#quill-ai-note').textContent).toBe('AI not connected');
  });

  it('reflects loaded settings in the controls', async () => {
    const { root, store } = setup({
      enabled: false,
      locale: 'en-US',
      personalDictionary: ['colour'],
      showUnderlines: false,
      checkGrammar: false,
      checkSpelling: true,
      checkStyle: true,
    });

    await store.load();

    expect(must<HTMLInputElement>(root, '#quill-enabled').checked).toBe(false);
    expect(must<HTMLSelectElement>(root, '#quill-locale').value).toBe('en-US');
    expect(must<HTMLInputElement>(root, '#quill-show-underlines').checked).toBe(false);
    expect(must<HTMLInputElement>(root, '#quill-check-grammar').checked).toBe(false);
    expect(root.querySelectorAll('#quill-dict-list li')).toHaveLength(1);
    expect(must(root, '#quill-dict-list li span').textContent).toBe('colour');
  });

  it('saves enable, locale and check toggles through SET_SETTINGS', async () => {
    const { root, sent } = setup();

    const enabled = must<HTMLInputElement>(root, '#quill-enabled');
    enabled.checked = false;
    enabled.dispatchEvent(new Event('change'));

    const locale = must<HTMLSelectElement>(root, '#quill-locale');
    locale.value = 'en-US';
    locale.dispatchEvent(new Event('change'));

    const spelling = must<HTMLInputElement>(root, '#quill-check-spelling');
    spelling.checked = false;
    spelling.dispatchEvent(new Event('change'));

    const style = must<HTMLInputElement>(root, '#quill-check-style');
    style.checked = false;
    style.dispatchEvent(new Event('change'));

    await flush();

    expect(sent).toContainEqual({ type: 'SET_SETTINGS', patch: { enabled: false } });
    expect(sent).toContainEqual({ type: 'SET_SETTINGS', patch: { locale: 'en-US' } });
    expect(sent).toContainEqual({ type: 'SET_SETTINGS', patch: { checkSpelling: false } });
    expect(sent).toContainEqual({ type: 'SET_SETTINGS', patch: { checkStyle: false } });
  });

  it('adds and removes personal dictionary words through the contract messages', async () => {
    const { root, sent, current } = setup();
    const input = must<HTMLInputElement>(root, '#quill-dict-input');
    const addButton = must<HTMLButtonElement>(root, '#quill-dict-add');

    input.value = '  Colour ';
    addButton.click();
    await flush();

    expect(sent).toContainEqual({ type: 'ADD_WORD', word: 'colour' });
    expect(current().personalDictionary).toEqual(['colour']);
    expect(root.querySelectorAll('#quill-dict-list li')).toHaveLength(1);
    expect(must<HTMLInputElement>(root, '#quill-dict-input').value).toBe('');

    const remove = must<HTMLButtonElement>(root, '.quill-dict-remove');
    expect(remove.dataset.word).toBe('colour');
    remove.click();
    await flush();

    expect(sent).toContainEqual({
      type: 'SET_SETTINGS',
      patch: { personalDictionary: [] },
    });
    expect(current().personalDictionary).toEqual([]);
    expect(root.querySelectorAll('#quill-dict-list li')).toHaveLength(0);
  });

  it('lets the user override the system theme from a labelled select', () => {
    const { root } = setup();
    const select = must<HTMLSelectElement>(root, '#quill-theme');
    expect(select.options.length).toBe(3);
    expect(select.closest('label')?.textContent).toContain('Theme');

    select.value = 'dark';
    select.dispatchEvent(new Event('change'));
    expect(document.documentElement.getAttribute('data-quill-theme')).toBe('dark');
    expect(localStorage.getItem('quill.theme')).toBe('dark');

    select.value = 'system';
    select.dispatchEvent(new Event('change'));
    expect(document.documentElement.hasAttribute('data-quill-theme')).toBe(false);
    localStorage.clear();
  });

  it('does not add blank or duplicate words', async () => {
    const { root, sent } = setup({
      ...DEFAULT_SETTINGS,
      personalDictionary: ['colour'],
    });
    const input = must<HTMLInputElement>(root, '#quill-dict-input');
    const addButton = must<HTMLButtonElement>(root, '#quill-dict-add');

    input.value = '   ';
    addButton.click();
    await flush();

    input.value = 'COLOUR';
    addButton.click();
    await flush();

    expect(sent.filter((message) => message.type === 'ADD_WORD')).toHaveLength(0);
    expect(root.querySelectorAll('#quill-dict-list li')).toHaveLength(1);
  });
});

describe('personal dictionary import/export', () => {
  it('renders the import/export controls', () => {
    const { root } = setup();
    expect(must(root, '#quill-dict-import')).toBeTruthy();
    expect(must(root, '#quill-dict-file')).toBeTruthy();
    expect(must(root, '#quill-dict-export')).toBeTruthy();
    expect(must(root, '#quill-dict-status').textContent).toBe('');
  });

  it('exports a stable .txt snapshot through the injected downloader', async () => {
    const downloads: Array<{ filename: string; text: string }> = [];
    const { root, store } = setup(
      { ...DEFAULT_SETTINGS, personalDictionary: ['theatre', 'colour'] },
      {
        downloadText: (filename, text) => {
          downloads.push({ filename, text });
        },
      },
    );
    await store.load();

    must<HTMLButtonElement>(root, '#quill-dict-export').click();

    expect(downloads).toEqual([
      { filename: 'quill-personal-dictionary.txt', text: 'colour\ntheatre\n' },
    ]);
    expect(must(root, '#quill-dict-status').textContent).toContain('Exported 2');
  });

  it('imports a chosen file locally and reports the outcome', async () => {
    const file = { name: 'words.txt' } as File;
    const { root, store } = setup(DEFAULT_SETTINGS, {
      readFile: async () => 'Colour,\ntheatre\norganise',
    });
    const input = must<HTMLInputElement>(root, '#quill-dict-file');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });

    input.dispatchEvent(new Event('change'));
    await flush();

    expect(store.getSettings().personalDictionary).toEqual(['colour', 'theatre', 'organise']);
    expect(must(root, '#quill-dict-status').textContent).toContain('Imported 3 word(s)');
  });

  it('reports a read failure without changing the dictionary', async () => {
    const file = { name: 'bad.txt' } as File;
    const { root, store } = setup(DEFAULT_SETTINGS, {
      readFile: async () => {
        throw new Error('unreadable');
      },
    });
    const input = must<HTMLInputElement>(root, '#quill-dict-file');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });

    input.dispatchEvent(new Event('change'));
    await flush();

    expect(store.getSettings().personalDictionary).toEqual([]);
    expect(must(root, '#quill-dict-status').textContent).toBe('Could not read that file.');
  });
});

describe('ignored suggestions', () => {
  it('stay out of sight until there are some, and can be shown again', async () => {
    expect(must<HTMLElement>(setup().root, '#quill-ignored-rules').hidden).toBe(true);

    const { root, current } = setup({
      ...DEFAULT_SETTINGS,
      ignoredRules: ['repeated-word', 'passive-voice'],
    });
    expect(must<HTMLElement>(root, '#quill-ignored-rules').hidden).toBe(false);
    expect(must(root, '#quill-ignored-list').textContent).toContain('Repeated word');

    must<HTMLButtonElement>(root, '[data-rule="repeated-word"]').click();
    await flush();
    expect(current().ignoredRules).toEqual(['passive-voice']);
    expect(root.querySelector('[data-rule="repeated-word"]')).toBeNull();
  });
});

it('removes a dictionary word that was added with a capital letter', async () => {
  const { root, current } = setup({ ...DEFAULT_SETTINGS, personalDictionary: ['Thier'] });
  must<HTMLButtonElement>(root, '[data-word="Thier"]').click();
  await flush();
  expect(current().personalDictionary).toEqual([]);
});
