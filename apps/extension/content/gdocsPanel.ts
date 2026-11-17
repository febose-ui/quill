/**
 * Google Docs integration for the content side (Y3).
 *
 * Self-contained: the content entry only calls `mountGdocsIntegration()` once.
 * It mounts the existing offline gdocs adapter on Docs pages, renders its issue
 * plan in a local side panel (before / original / after plus the literal
 * "AI not connected"), and applies fixes through the FixPlan path with a
 * clipboard-copy fallback when Docs blocks synthetic input. It never draws
 * inline squiggles on the canvas and never imports the content controller.
 */
import type { Issue } from '@quill/core';
import { isMessage, type Message } from '@quill/extension/shared/messages';
import {
  buildFixPlan,
  createGdocsAdapter,
  applyFixWithFallback,
  COPY_HINT,
  type ClipboardLike,
  type DocsInputDriver,
  type FixApplyResult,
  type FixPlan,
  type GdocsAdapter,
  type GdocsIssueView,
  type GdocsSnapshot,
} from '@quill/extension/gdocs';

/** Attribute on the panel root, handy for tests and for de-duplicating mounts. */
export const GDOCS_PANEL_ATTR = 'data-quill-gdocs-panel';

let checkCounter = 0;

function chromeRuntime(): typeof chrome.runtime | null {
  if (typeof chrome === 'undefined' || !chrome.runtime) return null;
  return chrome.runtime;
}

/** Local (chrome.runtime) checker used when the lead does not inject one. */
function defaultCheck(text: string): Promise<Issue[]> {
  const runtime = chromeRuntime();
  if (!runtime) return Promise.resolve([]);
  checkCounter += 1;
  const requestId = `quill-gdocs-${Date.now()}-${checkCounter}`;
  return new Promise<Issue[]>((resolve) => {
    try {
      void Promise.resolve(runtime.sendMessage({ type: 'CHECK_REQUEST', requestId, text }))
        .then((response: unknown) => {
          if (isMessage(response)) {
            const message = response as Message;
            if (message.type === 'CHECK_RESULT') {
              resolve(message.issues);
              return;
            }
          }
          resolve([]);
        })
        .catch(() => resolve([]));
    } catch {
      resolve([]);
    }
  });
}

export interface GdocsPanelOptions {
  /** Document to read and mount into; defaults to the global document. */
  doc?: Document;
  /** URL to gate Docs detection on; defaults to the document URL. */
  url?: string;
  /** Panel parent; defaults to the document body. */
  host?: HTMLElement;
  /** Local deterministic checker; defaults to a CHECK_REQUEST over chrome.runtime. */
  check?: (text: string) => Issue[] | Promise<Issue[]>;
  /** Synthetic-input attempt; defaults to the best-effort Docs input driver. */
  inputDriver?: DocsInputDriver;
  /** Clipboard override; pass `null` to simulate an absent clipboard API. */
  clipboard?: ClipboardLike | null;
  maxChars?: number;
  /** Set false to create the handle without starting; call `start()` later. */
  start?: boolean;
}

export interface GdocsPanelHandle {
  readonly mounted: boolean;
  readonly panel: HTMLElement | null;
  readonly snapshot: GdocsSnapshot | null;
  start(): boolean;
  stop(): void;
  refresh(): Promise<GdocsSnapshot | null>;
  applyFix(view: GdocsIssueView): Promise<FixApplyResult | null>;
}

/**
 * Mount the Docs integration. Idempotent per handle; `start()`/`stop()` control
 * observation. Returns a no-op handle (no panel) on non-Docs pages.
 */
export function mountGdocsIntegration(options: GdocsPanelOptions = {}): GdocsPanelHandle {
  const doc = options.doc ?? document;
  const url = options.url ?? doc.location.href;
  const host = options.host ?? doc.body ?? doc.documentElement;
  const check = options.check ?? defaultCheck;

  let adapter: GdocsAdapter | null = null;
  let mounted = false;
  let panel: HTMLElement | null = null;
  let hint: HTMLElement | null = null;
  let latest: GdocsSnapshot | null = null;
  let lastSignature = '';

  const showHint = (text: string): void => {
    if (!hint) return;
    hint.textContent = text;
    hint.hidden = false;
  };

  /** Apply one fix: try the FixPlan path, then copy + "copy and paste yourself". */
  const applyFix = async (view: GdocsIssueView): Promise<FixApplyResult | null> => {
    if (!latest) return null;
    const replacement = view.replacement ?? view.original;
    const plan: FixPlan | null = buildFixPlan(latest.text, view.start, view.end, replacement);
    // The synthetic path uses `plan.replacementText` (it replaces the whole
    // unique Find window). The clipboard fallback must copy only the bare
    // replacement - otherwise, when the plan widened a bare "the" into the
    // unique window "the lazy", we would copy "The lazy" while telling the
    // user to select just "the", duplicating the context word on paste.
    const result = await applyFixWithFallback({
      doc,
      plan,
      replacement,
      driver: options.inputDriver,
      clipboard: options.clipboard,
    });
    if (result.applied) {
      showHint(`Applied fix for "${view.original}".`);
    } else if (result.copied) {
      showHint(`Docs blocked the fix. Copied "${result.text}" - ${COPY_HINT} in the document.`);
    } else {
      showHint(
        `Docs blocked the fix. Select "${view.original}" and ${COPY_HINT}: "${result.text}".`,
      );
    }
    return result;
  };

  const renderPanel = (snapshot: GdocsSnapshot): void => {
    const signature = JSON.stringify({
      source: snapshot.source,
      text: snapshot.text,
      truncated: snapshot.truncated,
      issues: snapshot.issues.map((view) => `${view.key}|${view.replacement ?? ''}`),
    });
    // The adapter observes the body, so re-rendering would schedule another
    // read. Skip identical snapshots to stop that feedback loop.
    if (signature === lastSignature) return;
    lastSignature = signature;

    if (!panel) {
      panel = doc.createElement('aside');
      panel.setAttribute(GDOCS_PANEL_ATTR, '');
      panel.setAttribute('role', 'complementary');
      panel.setAttribute('aria-label', 'Quill writing suggestions');
      Object.assign(panel.style, {
        position: 'fixed',
        top: '0',
        right: '0',
        width: '320px',
        maxHeight: '100vh',
        overflowY: 'auto',
        background: '#fff',
        borderLeft: '1px solid #ddd',
        fontFamily: 'sans-serif',
        fontSize: '13px',
        zIndex: '2147483647',
      });
      host.appendChild(panel);
    }
    panel.replaceChildren();

    const header = doc.createElement('div');
    const title = doc.createElement('strong');
    title.textContent = 'Quill';
    const source = doc.createElement('span');
    source.setAttribute('data-quill-gdocs-source', '');
    source.textContent = `Source: ${snapshot.source}${snapshot.truncated ? ' (truncated)' : ''}`;
    const ai = doc.createElement('span');
    ai.setAttribute('data-quill-gdocs-ai', '');
    ai.textContent = snapshot.aiStatus;
    header.append(title, source, ai);
    panel.appendChild(header);

    const list = doc.createElement('ul');
    list.setAttribute('data-quill-gdocs-issues', '');
    for (const view of snapshot.issues) {
      const row = doc.createElement('li');
      row.setAttribute('data-quill-gdocs-issue', '');
      row.setAttribute('data-rule-id', view.ruleId);

      const context = doc.createElement('div');
      const before = doc.createElement('span');
      before.setAttribute('data-quill-gdocs-before', '');
      before.textContent = view.before;
      const original = doc.createElement('span');
      original.setAttribute('data-quill-gdocs-original', '');
      original.textContent = view.original;
      const after = doc.createElement('span');
      after.setAttribute('data-quill-gdocs-after', '');
      after.textContent = view.after;
      context.append(before, original, after);
      row.appendChild(context);

      const message = doc.createElement('p');
      message.setAttribute('data-quill-gdocs-message', '');
      message.textContent = `${view.title}: ${view.message}`;
      row.appendChild(message);

      if (view.replacement !== null) {
        const fix = doc.createElement('button');
        fix.setAttribute('data-quill-gdocs-fix', '');
        fix.textContent = `Fix: ${view.replacement}`;
        fix.addEventListener('click', () => {
          void applyFix(view);
        });
        row.appendChild(fix);
      }
      list.appendChild(row);
    }
    panel.appendChild(list);

    hint = doc.createElement('div');
    hint.setAttribute('data-quill-gdocs-hint', '');
    hint.hidden = true;
    panel.appendChild(hint);
  };

  const onSnapshot = (snapshot: GdocsSnapshot): void => {
    latest = snapshot;
    renderPanel(snapshot);
  };

  const startHandle = (): boolean => {
    if (mounted) return true;
    if (!adapter) {
      adapter = createGdocsAdapter({ doc, url, check, onSnapshot, maxChars: options.maxChars });
    }
    if (!adapter.start()) return false;
    mounted = true;
    return true;
  };

  const stopHandle = (): void => {
    adapter?.stop();
    mounted = false;
    latest = null;
    lastSignature = '';
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = null;
    hint = null;
  };

  if (options.start !== false) startHandle();

  return {
    get mounted() {
      return mounted;
    },
    get panel() {
      return panel;
    },
    get snapshot() {
      return latest;
    },
    start: startHandle,
    stop: stopHandle,
    refresh: () => (adapter ? adapter.refresh() : Promise.resolve(null)),
    applyFix,
  };
}
