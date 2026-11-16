/**
 * The Google Docs prototype: a side-panel adapter, not an underliner.
 *
 * Docs paints text on canvas, so we read the accessibility DOM copy (or the
 * user's selection mirror), run the *injected local* checker, and hand a
 * snapshot to a panel renderer. The adapter never imports a checker, a model,
 * or any messaging code; the lead supplies `check` when wiring the extension.
 */
import type { Issue } from '@quill/core';
import { AI_STATUS_LABEL, DOCS_LIMITS, DOCS_TIMING } from './selectors';
import { detectGdocsMode } from './detect';
import { readDomText, readSelectionText } from './text';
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
    options.onSnapshot(snapshot);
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

  const start = (): boolean => {
    if (running) return true;
    if (detectGdocsMode(url) !== 'document') return false;
    running = true;
    generation += 1;
    const target: Node | null = doc.body ?? doc.documentElement;
    if (target) {
      observer = new MutationObserver(scheduleRefresh);
      observer.observe(target, { childList: true, characterData: true, subtree: true });
    }
    doc.addEventListener('selectionchange', scheduleRefresh);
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
