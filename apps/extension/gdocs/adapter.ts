/**
 * The Google Docs prototype: a side-panel adapter, not an underliner.
 *
 * Docs paints text on canvas, so we read the accessibility DOM copy (or the
 * user's selection mirror), run the *injected local* checker, and hand a
 * snapshot to a panel renderer. The adapter never imports a checker, a model,
 * or any messaging code; the lead supplies `check` when wiring the extension.
 */
import type { Issue } from '@quill/core';
import { AI_STATUS_LABEL, DOCS_LIMITS, DOCS_SELECTORS, DOCS_TIMING } from './selectors';
import { detectGdocsMode } from './detect';
import { readDomText, readSelectionText, textEventTarget } from './text';
import { buildIssueViews, truncateForCheck } from './logic';
import type { GdocsIssueView } from './logic';

export type GdocsSource = 'dom-annotated' | 'dom-legacy' | 'selection';

export interface GdocsSnapshot {
  /** Where the text came from; shown in the panel so the user knows its freshness. */
  source: GdocsSource;
  /** The text actually checked (possibly truncated). */
  text: string;
  truncated: boolean;
  issues: GdocsIssueView[];
  /** Literal text for the AI area of the panel. */
  aiStatus: typeof AI_STATUS_LABEL;
}

export interface GdocsAdapterOptions {
  /** Document to read; defaults to the current global document. */
  doc?: Document;
  /** URL to gate on; defaults to the document's URL. */
  url?: string;
  /** Local, deterministic checker. Sync or async (for message-based wiring). */
  check: (text: string) => Issue[] | Promise<Issue[]>;
  onSnapshot: (snapshot: GdocsSnapshot) => void;
  maxChars?: number;
}

export interface GdocsAdapter {
  /** Begin observing. False when this is not a Docs document frame. */
  start(): boolean;
  stop(): void;
  /** Force one read + check; null when no readable text was available. */
  refresh(): Promise<GdocsSnapshot | null>;
  readonly running: boolean;
}

export function createGdocsAdapter(options: GdocsAdapterOptions): GdocsAdapter {
  const doc = options.doc ?? document;
  const url = options.url ?? doc.location.href;
  const maxChars = options.maxChars ?? DOCS_LIMITS.maxCheckChars;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;
  let generation = 0;
  let running = false;
  let iframeDoc: Document | null = null;
  let frameEl: HTMLIFrameElement | null = null;

  const refresh = async (): Promise<GdocsSnapshot | null> => {
    const currentGeneration = generation;
    const dom = readDomText(doc);
    let source: GdocsSource | null = null;
    let fullText = '';

    if (dom && dom.text.trim()) {
      source = dom.source;
      fullText = dom.text;
    } else {
      const selected = readSelectionText(doc);
      if (selected) {
        source = 'selection';
        fullText = selected;
      }
    }
    if (!source) return null;

    const chunk = truncateForCheck(fullText, maxChars);
    let raw: Issue[];
    try {
      raw = await options.check(chunk.text);
    } catch {
      return null;
    }
    if (currentGeneration !== generation) return null; // a newer read superseded this one

    const snapshot: GdocsSnapshot = {
      source,
      text: chunk.text,
      truncated: chunk.truncated,
      issues: buildIssueViews(chunk.text, Array.isArray(raw) ? raw : []),
      aiStatus: AI_STATUS_LABEL,
    };
    // A throwing consumer callback must not turn the fire-and-forget
    // `void refresh()` calls in start()/scheduleRefresh() into unhandled
    // promise rejections. Callers that await refresh() still get the snapshot.
    try {
      options.onSnapshot(snapshot);
    } catch {
      // Swallow consumer errors: they are outside the adapter's responsibility.
    }
    return snapshot;
  };

  const scheduleRefresh = (): void => {
    if (!running) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void refresh();
    }, DOCS_TIMING.activityReadMs);
  };

  /**
   * Docs mirrors the selection into a hidden same-origin iframe and dispatches
   * `selectionchange` on that document, which does not bubble to the top one.
   * Listen on the iframe document too when it is accessible. The iframe may be
   * added or replaced later, so this is re-run on DOM mutations and on load.
   * Any failure (cross-origin, not yet loaded) degrades to the top-document
   * listener only - it never throws.
   */
  const attachFrameSelectionListener = (): void => {
    try {
      const currentFrame = doc.querySelector<HTMLIFrameElement>(DOCS_SELECTORS.textEventIframe);
      if (currentFrame && currentFrame !== frameEl) {
        frameEl?.removeEventListener('load', onFrameLoad);
        frameEl = currentFrame;
        frameEl.addEventListener('load', onFrameLoad);
      }
      const target = textEventTarget(doc);
      if (!target || target.doc === iframeDoc) return;
      if (iframeDoc) iframeDoc.removeEventListener('selectionchange', scheduleRefresh);
      iframeDoc = target.doc;
      iframeDoc.addEventListener('selectionchange', scheduleRefresh);
    } catch {
      // Keep the top-document listener; iframe listening is best-effort.
    }
  };

  const onFrameLoad = (): void => {
    attachFrameSelectionListener();
  };

  const start = (): boolean => {
    if (running) return true;
    if (detectGdocsMode(url) !== 'document') return false;
    running = true;
    generation += 1;
    const target: Node | null = doc.body ?? doc.documentElement;
    if (target) {
      observer = new MutationObserver(() => {
        scheduleRefresh();
        if (running) attachFrameSelectionListener();
      });
      observer.observe(target, { childList: true, characterData: true, subtree: true });
    }
    doc.addEventListener('selectionchange', scheduleRefresh);
    attachFrameSelectionListener();
    void refresh();
    return true;
  };

  const stop = (): void => {
    if (!running) return;
    running = false;
    generation += 1;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    observer?.disconnect();
    observer = null;
    doc.removeEventListener('selectionchange', scheduleRefresh);
    if (iframeDoc) {
      iframeDoc.removeEventListener('selectionchange', scheduleRefresh);
      iframeDoc = null;
    }
    frameEl?.removeEventListener('load', onFrameLoad);
    frameEl = null;
  };

  return {
    start,
    stop,
    refresh,
    get running(): boolean {
      return running;
    },
  };
}
