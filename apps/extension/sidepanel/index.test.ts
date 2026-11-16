// @vitest-environment happy-dom
/**
 * End-to-end wiring for the side panel entry point: loading the page requests
 * the persisted analytics, and an EDITOR_TEXT broadcast drives a real check /
 * insights render without the panel's own text box being used. Everything is
 * local chrome.runtime messaging — no network, no model.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import { DEFAULT_SETTINGS, type Message } from '@quill/extension/shared/messages';
import { sampleAnalytics, sampleGoals, sampleInsights, sampleIssues } from './fixtures';

interface RuntimeStub {
  runtime: {
    sendMessage(message: Message, callback: (response: unknown) => void): void;
    onMessage: {
      addListener(listener: (message: unknown) => void): void;
    };
  };
}

function setChrome(stub: RuntimeStub | undefined): void {
  (globalThis as unknown as { chrome?: RuntimeStub }).chrome = stub;
}

async function flush(ms = 0): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function must<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing element: ${selector}`);
  return node;
}

describe('sidepanel entry point', () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = '<div id="app"></div>';
  });

  afterEach(() => {
    setChrome(undefined);
    document.body.innerHTML = '';
  });

  it('loads analytics on startup and renders live editor updates from EDITOR_TEXT', async () => {
    const sent: Message[] = [];
    let inboundListener: ((message: unknown) => void) | undefined;
    const spelling = sampleIssues.find((issue) => issue.ruleId === 'spell-misspelling');
    if (!spelling) throw new Error('Missing fixture');

    setChrome({
      runtime: {
        sendMessage(message, callback) {
          sent.push(message);
          let reply: Message | undefined;
          switch (message.type) {
            case 'GET_SETTINGS':
              reply = {
                type: 'SETTINGS_RESULT',
                settings: { ...DEFAULT_SETTINGS, goals: sampleGoals },
              };
              break;
            case 'GET_ANALYTICS':
              reply = { type: 'ANALYTICS_RESULT', analytics: sampleAnalytics };
              break;
            case 'CHECK_REQUEST': {
              const issues: Issue[] = message.text.includes('recieve') ? [spelling] : [];
              reply = { type: 'CHECK_RESULT', requestId: message.requestId, issues };
              break;
            }
            case 'INSIGHTS_REQUEST':
              reply = {
                type: 'INSIGHTS_RESULT',
                requestId: message.requestId,
                insights: {
                  ...sampleInsights,
                  scores: { ...sampleInsights.scores, overall: 55 },
                },
              };
              break;
            default:
              reply = undefined;
          }
          callback(reply);
        },
        onMessage: {
          addListener(listener) {
            inboundListener = listener;
          },
        },
      },
    });

    await import('./index');
    await flush();

    const app = must<HTMLElement>(document, '#app');
    expect(sent).toContainEqual({ type: 'GET_ANALYTICS' });
    expect(sent).toContainEqual({ type: 'GET_SETTINGS' });
    expect(must(app, '#quill-analytics-weekly').textContent).toBe('940');
    expect(must(app, '#quill-analytics-streak').textContent).toBe('5');
    expect(must(app, '#quill-analytics-today').textContent).toBe('60');
    if (!inboundListener) throw new Error('No runtime.onMessage listener registered');

    // Simulate the content script broadcasting the active editor's text.
    inboundListener({ type: 'EDITOR_TEXT', text: 'the the recieve' });
    await flush(200);

    expect(sent).toContainEqual({
      type: 'CHECK_REQUEST',
      requestId: expect.any(String),
      text: 'the the recieve',
    });
    expect(sent).toContainEqual({
      type: 'INSIGHTS_REQUEST',
      requestId: expect.any(String),
      text: 'the the recieve',
    });
    expect(must<HTMLTextAreaElement>(app, '#quill-text').value).toBe('the the recieve');
    expect(must(app, '#quill-score-overall').textContent).toBe('55');
    expect(app.querySelectorAll('.quill-issue-card')).toHaveLength(1);
    expect(must(app, '.quill-issue-original').textContent).toBe('recieve');

    // No echo: the panel never republishes EDITOR_TEXT to the runtime.
    expect(sent.some((message) => message.type === 'EDITOR_TEXT')).toBe(false);
  });
});
