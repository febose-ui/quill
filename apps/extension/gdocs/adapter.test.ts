// @vitest-environment happy-dom
import { Window } from 'happy-dom';
import type { Issue } from '@quill/core';
import { describe, expect, it, vi } from 'vitest';
import { createGdocsAdapter } from './adapter';
import type { GdocsSnapshot } from './adapter';
import { AI_STATUS_LABEL, DOCS_TIMING } from './selectors';

const DOCS_URL = 'https://docs.google.com/document/d/TEST/edit';
const ANNOTATED = `
  <div class="kix-canvas-tile-content"><svg><g role="paragraph">
    <rect aria-label="Teh cat"></rect>
  </g></svg></div>`;

function setup(html: string, url = DOCS_URL, maxChars?: number) {
  const doc = new Window({ url, settings: { enableIframePageLoading: true } })
    .document as unknown as Document;
  doc.body.innerHTML = html;
  const snapshots: GdocsSnapshot[] = [];
  const check = vi.fn((_text: string): Issue[] | Promise<Issue[]> => []);
  const adapter = createGdocsAdapter({
    doc,
    url,
    check,
    onSnapshot: (snapshot) => {
      snapshots.push(snapshot);
    },
    maxChars,
  });
  return { doc, check, snapshots, adapter };
}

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

describe('createGdocsAdapter', () => {
  it('does not start outside a Docs document', () => {
    const { adapter, check } = setup('<div>hi</div>', 'https://example.com');
    expect(adapter.start()).toBe(false);
    expect(adapter.running).toBe(false);
    expect(check).not.toHaveBeenCalled();
    adapter.stop();
  });

  it('reads the accessibility DOM and maps issues for the panel', async () => {
    const { adapter, check, snapshots } = setup(ANNOTATED);
    check.mockReturnValue([spellingIssue]);
    expect(adapter.start()).toBe(true);
    expect(adapter.running).toBe(true);

    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    const snapshot = snapshots[0]!;
    expect(check).toHaveBeenCalledWith('Teh cat');
    expect(snapshot.source).toBe('dom-annotated');
    expect(snapshot.text).toBe('Teh cat');
    expect(snapshot.truncated).toBe(false);
    expect(snapshot.aiStatus).toBe(AI_STATUS_LABEL);
    expect(snapshot.issues).toHaveLength(1);
    expect(snapshot.issues[0]).toMatchObject({
      key: 'spelling:0:3:Teh',
      original: 'Teh',
      before: '',
      after: ' cat',
      replacement: 'The',
    });
    adapter.stop();
  });

  it('falls back to the selection mirror when no DOM text is exposed', async () => {
    const { doc, adapter, snapshots } = setup(
      '<iframe class="docs-texteventtarget-iframe"></iframe>',
    );
    doc.querySelector('iframe')!.contentDocument!.body.innerHTML =
      '<div contenteditable="true">teh</div>';

    expect(adapter.start()).toBe(true);
    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    expect(snapshots[0]!.source).toBe('selection');
    expect(snapshots[0]!.text).toBe('teh');
    adapter.stop();
  });

  it('returns null when nothing readable is available', async () => {
    const { adapter, check, snapshots } = setup('<div>plain page</div>');
    expect(await adapter.refresh()).toBeNull();
    expect(snapshots).toHaveLength(0);
    expect(check).not.toHaveBeenCalled();
  });

  it('reports truncation for long documents', async () => {
    const { adapter, snapshots } = setup(ANNOTATED, DOCS_URL, 3);
    expect(adapter.start()).toBe(true);
    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    expect(snapshots[0]!.text).toBe('Teh');
    expect(snapshots[0]!.truncated).toBe(true);
    adapter.stop();
  });

  it('re-checks after a DOM change and stops observing on stop()', async () => {
    const { doc, adapter, check, snapshots } = setup(
      '<div class="kix-paragraphrenderer">One</div>',
    );
    expect(adapter.start()).toBe(true);
    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    expect(snapshots[0]!.text).toBe('One');

    const paragraph = doc.querySelector('.kix-paragraphrenderer')!;
    paragraph.firstChild!.textContent = 'Two';
    await vi.waitFor(() => expect(check.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(snapshots[snapshots.length - 1]!.text).toBe('Two');

    adapter.stop();
    const count = snapshots.length;
    paragraph.firstChild!.textContent = 'Three';
    await new Promise((resolve) => setTimeout(resolve, DOCS_TIMING.activityReadMs + 100));
    expect(snapshots).toHaveLength(count);
  });

  it('falls back to the legacy DOM when annotated runs are unreadable', async () => {
    const { adapter, snapshots } = setup(`
      <div class="kix-canvas-tile-content"><svg><g role="paragraph"><rect></rect></g></svg></div>
      <div class="kix-paragraphrenderer">
        <span class="kix-wordhtmlgenerator-word-node">Hello</span>
      </div>`);
    expect(adapter.start()).toBe(true);
    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    expect(snapshots[0]!.source).toBe('dom-legacy');
    expect(snapshots[0]!.text).toBe('Hello');
    adapter.stop();
  });

  it('does not emit an unhandled rejection when onSnapshot throws', async () => {
    const doc = new Window({ url: DOCS_URL, settings: { enableIframePageLoading: true } })
      .document as unknown as Document;
    doc.body.innerHTML = ANNOTATED;
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const adapter = createGdocsAdapter({
        doc,
        url: DOCS_URL,
        check: () => [],
        onSnapshot: () => {
          throw new Error('boom');
        },
      });
      expect(adapter.start()).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, DOCS_TIMING.activityReadMs + 100));
      expect(unhandled).not.toHaveBeenCalled();
      adapter.stop();
      // A caller that awaits refresh() still gets the snapshot.
      await expect(adapter.refresh()).resolves.toMatchObject({ source: 'dom-annotated' });
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('refreshes on selectionchange inside the Docs hidden iframe', async () => {
    const { doc, adapter, check, snapshots } = setup(
      '<iframe class="docs-texteventtarget-iframe"></iframe>',
    );
    const frameDoc = doc.querySelector('iframe')!.contentDocument!;
    frameDoc.body.innerHTML = '<div contenteditable="true">teh</div>';

    expect(adapter.start()).toBe(true);
    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    expect(snapshots[0]!.source).toBe('selection');

    const before = check.mock.calls.length;
    frameDoc.dispatchEvent(new frameDoc.defaultView!.Event('selectionchange'));
    await vi.waitFor(() => expect(check.mock.calls.length).toBeGreaterThan(before));

    // The iframe listener is detached on stop().
    adapter.stop();
    const afterStop = check.mock.calls.length;
    frameDoc.dispatchEvent(new frameDoc.defaultView!.Event('selectionchange'));
    await new Promise((resolve) => setTimeout(resolve, DOCS_TIMING.activityReadMs + 100));
    expect(check.mock.calls.length).toBe(afterStop);
  });

  it('discards a stale check result after stop()', async () => {
    const { adapter, check, snapshots } = setup(ANNOTATED);
    let resolveFirst: ((issues: Issue[]) => void) | null = null;
    check.mockImplementationOnce(
      () =>
        new Promise<Issue[]>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    expect(adapter.start()).toBe(true);
    await vi.waitFor(() => expect(check).toHaveBeenCalled());
    adapter.stop();
    expect(resolveFirst).not.toBeNull();
    resolveFirst!([spellingIssue]);
    await Promise.resolve();
    await Promise.resolve();
    expect(snapshots).toHaveLength(0);
  });
});
