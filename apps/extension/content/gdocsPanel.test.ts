// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import type { Issue } from '@quill/core';
import { buildFixPlan, type FixPlan } from '@quill/extension/gdocs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GDOCS_PANEL_ATTR, mountGdocsIntegration } from './gdocsPanel';
import type { GdocsPanelHandle, GdocsPanelOptions } from './gdocsPanel';

const DOCS_URL = 'https://docs.google.com/document/d/TEST/edit';
const ANNOTATED = `
  <div class="kix-canvas-tile-content"><svg><g role="paragraph">
    <rect aria-label="Teh cat"></rect>
  </g></svg></div>`;

const spellingIssue: Issue = {
  ruleId: 'spelling',
  category: 'spelling',
  severity: 'error',
  title: 'Possible misspelling',
  message: 'Check this word.',
  start: 0,
  end: 3,
  original: 'Teh',
  replacements: [{ value: 'The' }],
};

const activeHandles: GdocsPanelHandle[] = [];

function makeClipboard() {
  return { writeText: vi.fn(() => Promise.resolve()) };
}

function fixture(url = DOCS_URL, overrides: Partial<GdocsPanelOptions> = {}) {
  const doc = new Window({ url }).document as unknown as Document;
  doc.body.innerHTML = ANNOTATED;
  const check = vi.fn((_text: string): Issue[] => [spellingIssue]);
  const clipboard = makeClipboard();
  const handle = mountGdocsIntegration({
    doc,
    url,
    check,
    clipboard,
    start: false,
    ...overrides,
  });
  activeHandles.push(handle);
  return { doc, check, clipboard, handle };
}

afterEach(() => {
  while (activeHandles.length > 0) activeHandles.pop()?.stop();
  vi.restoreAllMocks();
});

describe('Google Docs integration panel', () => {
  it('reads the canvas copy, builds an issue plan and renders before/original/after', async () => {
    const { doc, handle } = fixture();
    expect(handle.start()).toBe(true);
    await vi.waitFor(() => expect(handle.snapshot).not.toBeNull());

    // The adapter produced a usable issue plan with a fix.
    const snapshot = handle.snapshot!;
    const view = snapshot.issues[0]!;
    expect(view).toMatchObject({
      original: 'Teh',
      before: '',
      after: ' cat',
      replacement: 'The',
    });
    const plan: FixPlan | null = buildFixPlan(
      snapshot.text,
      view.start,
      view.end,
      view.replacement!,
    );
    expect(plan).toMatchObject({ query: 'Teh', replacementText: 'The', unique: true });

    // The panel lists it as text; there are no inline squiggles on the canvas.
    const panel = doc.querySelector(`[${GDOCS_PANEL_ATTR}]`);
    expect(panel).not.toBeNull();
    expect(panel!.querySelector('[data-quill-gdocs-source]')!.textContent).toContain(
      'dom-annotated',
    );
    const row = panel!.querySelector('[data-quill-gdocs-issue]')!;
    expect(row.querySelector('[data-quill-gdocs-before]')!.textContent).toBe('');
    expect(row.querySelector('[data-quill-gdocs-original]')!.textContent).toBe('Teh');
    expect(row.querySelector('[data-quill-gdocs-after]')!.textContent).toBe(' cat');
    expect(row.querySelector('[data-quill-gdocs-message]')!.textContent).toContain(
      'Check this word',
    );
    expect(panel!.textContent).toContain('AI not connected');
    expect(doc.querySelector('.kix-canvas-tile-content [data-quill-underline]')).toBeNull();
  });

  it('copies the replacement and shows the hint when synthetic input is blocked', async () => {
    const driver = vi.fn(() => false);
    const clipboard = makeClipboard();
    const { doc, handle } = fixture(DOCS_URL, { inputDriver: driver, clipboard });
    expect(handle.start()).toBe(true);
    await vi.waitFor(() => expect(handle.snapshot).not.toBeNull());

    const button = doc.querySelector('[data-quill-gdocs-fix]') as HTMLButtonElement;
    expect(button).not.toBeNull();
    button.click();

    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled());
    expect(driver).toHaveBeenCalledTimes(1);
    expect(clipboard.writeText).toHaveBeenCalledWith('The');
    const hint = doc.querySelector('[data-quill-gdocs-hint]') as HTMLElement;
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toContain('copy and paste yourself');
  });

  it('copies only the bare replacement when the plan widened to a unique window', async () => {
    const text = 'the quick brown fox the lazy dog';
    const doc = new Window({ url: DOCS_URL }).document as unknown as Document;
    doc.body.innerHTML =
      '<div class="kix-canvas-tile-content"><svg><g role="paragraph">' +
      `<rect aria-label="${text}"></rect>` +
      '</g></svg></div>';
    const issue: Issue = {
      ruleId: 'capitalization',
      category: 'capitalization',
      severity: 'warning',
      title: 'Lowercase sentence start',
      message: 'Capitalise the first word.',
      start: 20,
      end: 23,
      original: 'the',
      replacements: [{ value: 'The' }],
    };
    const clipboard = makeClipboard();
    const handle = mountGdocsIntegration({
      doc,
      url: DOCS_URL,
      check: () => [issue],
      clipboard,
      inputDriver: () => false,
      start: false,
    });
    activeHandles.push(handle);

    expect(handle.start()).toBe(true);
    await vi.waitFor(() => expect(handle.snapshot).not.toBeNull());
    const view = handle.snapshot!.issues[0]!;
    expect(view.original).toBe('the');

    // The plan widened the ambiguous "the" into the unique window "the lazy".
    const plan = buildFixPlan(handle.snapshot!.text, view.start, view.end, view.replacement!);
    expect(plan).toMatchObject({ query: 'the lazy', replacementText: 'The lazy' });

    (doc.querySelector('[data-quill-gdocs-fix]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled());
    // Copy only the word so following the "select the original" hint cannot
    // duplicate the context word ("The lazy lazy dog").
    expect(clipboard.writeText).toHaveBeenCalledWith('The');
    const hint = doc.querySelector('[data-quill-gdocs-hint]') as HTMLElement;
    expect(hint.textContent).toContain('Copied "The"');
    expect(hint.textContent).not.toContain('The lazy');
  });

  it('names the bare original and replacement in the manual hint for a widened plan', async () => {
    const text = 'the quick brown fox the lazy dog';
    const doc = new Window({ url: DOCS_URL }).document as unknown as Document;
    doc.body.innerHTML =
      '<div class="kix-canvas-tile-content"><svg><g role="paragraph">' +
      `<rect aria-label="${text}"></rect>` +
      '</g></svg></div>';
    const issue: Issue = {
      ruleId: 'capitalization',
      category: 'capitalization',
      severity: 'warning',
      title: 'Lowercase sentence start',
      message: 'Capitalise the first word.',
      start: 20,
      end: 23,
      original: 'the',
      replacements: [{ value: 'The' }],
    };
    const handle = mountGdocsIntegration({
      doc,
      url: DOCS_URL,
      check: () => [issue],
      clipboard: null,
      inputDriver: () => false,
      start: false,
    });
    activeHandles.push(handle);

    expect(handle.start()).toBe(true);
    await vi.waitFor(() => expect(handle.snapshot).not.toBeNull());
    (doc.querySelector('[data-quill-gdocs-fix]') as HTMLButtonElement).click();

    await vi.waitFor(() => {
      const hint = doc.querySelector('[data-quill-gdocs-hint]') as HTMLElement;
      expect(hint.hidden).toBe(false);
    });
    const hint = doc.querySelector('[data-quill-gdocs-hint]') as HTMLElement;
    expect(hint.textContent).toContain('Select "the"');
    expect(hint.textContent).toContain('"The"');
    expect(hint.textContent).not.toContain('The lazy');
  });

  it('shows the manual hint without throwing when there is no clipboard API', async () => {
    const { doc, handle } = fixture(DOCS_URL, {
      inputDriver: () => false,
      clipboard: null,
    });
    expect(handle.start()).toBe(true);
    await vi.waitFor(() => expect(handle.snapshot).not.toBeNull());

    const button = doc.querySelector('[data-quill-gdocs-fix]') as HTMLButtonElement;
    button.click();

    await vi.waitFor(() => {
      const hint = doc.querySelector('[data-quill-gdocs-hint]') as HTMLElement;
      expect(hint.hidden).toBe(false);
      expect(hint.textContent).toContain('copy and paste yourself');
    });
  });

  it('does not use the clipboard when the synthetic path succeeds', async () => {
    const driver = vi.fn(() => true);
    const clipboard = makeClipboard();
    const { doc, handle } = fixture(DOCS_URL, { inputDriver: driver, clipboard });
    expect(handle.start()).toBe(true);
    await vi.waitFor(() => expect(handle.snapshot).not.toBeNull());

    (doc.querySelector('[data-quill-gdocs-fix]') as HTMLButtonElement).click();

    await vi.waitFor(() => {
      expect(driver).toHaveBeenCalledTimes(1);
      expect(doc.querySelector('[data-quill-gdocs-hint]')!.textContent).toContain('Applied fix');
    });
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('does not mount a panel outside Google Docs', () => {
    const { doc, handle } = fixture('https://example.com/page');
    expect(handle.start()).toBe(false);
    expect(handle.mounted).toBe(false);
    expect(doc.querySelector(`[${GDOCS_PANEL_ATTR}]`)).toBeNull();
  });

  it('removes the panel on stop()', async () => {
    const { doc, handle } = fixture();
    expect(handle.start()).toBe(true);
    await vi.waitFor(() => expect(handle.panel).not.toBeNull());
    handle.stop();
    expect(doc.querySelector(`[${GDOCS_PANEL_ATTR}]`)).toBeNull();
  });

  it('ships no network or AI/model code', () => {
    const root = process.cwd();
    const sources = [
      readFileSync(join(root, 'apps/extension/content/gdocsPanel.ts'), 'utf8'),
      readFileSync(join(root, 'apps/extension/gdocs/apply.ts'), 'utf8'),
    ];
    const forbidden: RegExp[] = [
      /\bfetch\s*\(/,
      /\bXMLHttpRequest\b/,
      /\bWebSocket\b/,
      /\baxios\b/,
      /\bsendBeacon\s*\(/,
      /\bEventSource\b/,
      /https?:\/\//,
      /\b(ollama|languagetool|llm|openai|anthropic)\b/i,
    ];
    for (const code of sources) {
      for (const pattern of forbidden) {
        expect(code.match(pattern), `source should not contain ${String(pattern)}`).toBeNull();
      }
    }
  });
});
