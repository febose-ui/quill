// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { AnalyticsSummary, InsightsPayload, Issue, WritingGoals } from '@quill/core';
import { DEFAULT_SETTINGS, type Message } from '@quill/extension/shared/messages';
import { sampleAnalytics, sampleGoals, sampleInsights, sampleIssues } from './fixtures';
import type { SendMessage } from './messages';
import { createSidepanelStore } from './store';
import { renderSidepanel } from './ui';

interface HarnessOptions {
  goals?: WritingGoals;
  insights?: InsightsPayload | null;
  issues?: Issue[];
  analytics?: AnalyticsSummary | null;
  editorDebounceMs?: number;
}

function setup(options: HarnessOptions = {}) {
  const sent: Message[] = [];
  const send: SendMessage = async (message) => {
    sent.push(message);
    switch (message.type) {
      case 'CHECK_REQUEST':
        return { type: 'CHECK_RESULT', requestId: message.requestId, issues: options.issues ?? [] };
      case 'INSIGHTS_REQUEST':
        return options.insights === null
          ? undefined
          : {
              type: 'INSIGHTS_RESULT',
              requestId: message.requestId,
              insights: options.insights ?? sampleInsights,
            };
      case 'GET_SETTINGS':
        return {
          type: 'SETTINGS_RESULT',
          settings: { ...DEFAULT_SETTINGS, goals: options.goals ?? sampleGoals },
        };
      case 'GET_ANALYTICS':
        return options.analytics === null
          ? undefined
          : { type: 'ANALYTICS_RESULT', analytics: options.analytics ?? sampleAnalytics };
      default:
        return undefined;
    }
  };

  const store = createSidepanelStore({
    send,
    initialGoals: options.goals ?? sampleGoals,
    editorDebounceMs: options.editorDebounceMs,
  });
  const root = document.createElement('div');
  document.body.append(root);
  const unsubscribe = renderSidepanel(root, store);
  return {
    root,
    store,
    sent,
    cleanup: () => {
      unsubscribe();
      store.dispose();
      root.remove();
    },
  };
}

function must<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing element: ${selector}`);
  return node;
}

function mustAll<T extends Element>(root: ParentNode, selector: string): T[] {
  return Array.from(root.querySelectorAll<T>(selector));
}

function mustIn<T extends Element>(node: Element | undefined, selector: string): T {
  if (!node) throw new Error(`Missing node for: ${selector}`);
  return must<T>(node, selector);
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe('renderSidepanel', () => {
  it('renders the four score dials from an INSIGHTS_RESULT message', () => {
    const { root, store, cleanup } = setup();
    try {
      expect(mustAll(root, '[data-score]')).toHaveLength(4);
      expect(must(root, '#quill-score-overall').textContent).toBe('—');

      store.handleMessage({ type: 'INSIGHTS_RESULT', requestId: 'r1', insights: sampleInsights });

      expect(must(root, '#quill-score-clarity').textContent).toBe('72');
      expect(must(root, '#quill-score-engagement').textContent).toBe('64');
      expect(must(root, '#quill-score-delivery').textContent).toBe('81');
      expect(must(root, '#quill-score-overall').textContent).toBe('74');
    } finally {
      cleanup();
    }
  });

  it('shows the detected tone label, confidence and evidence', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({ type: 'INSIGHTS_RESULT', requestId: 'r1', insights: sampleInsights });
      expect(must(root, '#quill-tone-label').textContent).toBe('friendly');
      expect(must(root, '#quill-tone-confidence').textContent).toContain('80%');
      expect(must(root, '#quill-tone-evidence').textContent).toContain('thanks');
    } finally {
      cleanup();
    }
  });

  it('renders analytics including word count, reading time and goal progress', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({ type: 'INSIGHTS_RESULT', requestId: 'r1', insights: sampleInsights });
      expect(must(root, '#quill-stat-words').textContent).toBe('50');
      expect(must(root, '#quill-stat-characters').textContent).toBe('300');
      expect(must(root, '#quill-stat-reading-time').textContent).toBe('1 min');
      expect(must(root, '#quill-goal-progress').textContent).toBe('50%');
      expect(must(root, '#quill-goal-adherence').textContent).toBe('88%');
    } finally {
      cleanup();
    }
  });

  it('clamps a non-finite goal adherence instead of rendering NaN%', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({
        type: 'INSIGHTS_RESULT',
        requestId: 'r-nan',
        insights: { ...sampleInsights, goalAdherence: Number.NaN },
      });
      expect(must(root, '#quill-goal-adherence').textContent).toBe('0%');
    } finally {
      cleanup();
    }
  });

  it('renders goal selectors with their options and current values', () => {
    const { root, cleanup } = setup();
    try {
      const formality = must<HTMLSelectElement>(root, '#quill-goal-formality');
      const audience = must<HTMLSelectElement>(root, '#quill-goal-audience');
      const domain = must<HTMLSelectElement>(root, '#quill-goal-domain');
      const intent = must<HTMLSelectElement>(root, '#quill-goal-intent');

      expect(formality.options.length).toBe(3);
      expect(formality.value).toBe('neutral');
      expect(audience.options.length).toBe(4);
      expect(domain.options.length).toBe(5);
      expect(intent.options.length).toBe(5);
      expect(intent.value).toBe('inform');
      expect(must<HTMLInputElement>(root, '#quill-goal-daily-word-goal').value).toBe('100');
    } finally {
      cleanup();
    }
  });

  it('does not clobber the focused daily word goal input during repaints', () => {
    const { root, store, cleanup } = setup();
    try {
      const dailyGoal = must<HTMLInputElement>(root, '#quill-goal-daily-word-goal');
      expect(dailyGoal.value).toBe('100');

      dailyGoal.focus();
      expect(document.activeElement).toBe(dailyGoal);
      // Mid-typing: the value has changed but `change` (and therefore setGoal)
      // has not fired yet.
      dailyGoal.value = '2500';

      // Unrelated background replies repaint the panel while the field is
      // focused. The in-progress value must survive.
      store.handleMessage({ type: 'INSIGHTS_RESULT', requestId: 'r1', insights: sampleInsights });
      store.handleMessage({ type: 'ANALYTICS_RESULT', analytics: sampleAnalytics });
      expect(dailyGoal.value).toBe('2500');

      // Once focus leaves the field, repaints reflect the stored goal again.
      dailyGoal.blur();
      expect(document.activeElement).not.toBe(dailyGoal);
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r2', issues: sampleIssues });
      expect(dailyGoal.value).toBe('100');
    } finally {
      cleanup();
    }
  });

  it('does not clobber a focused goal select during repaints', () => {
    const { root, store, cleanup } = setup();
    try {
      const formality = must<HTMLSelectElement>(root, '#quill-goal-formality');
      expect(formality.value).toBe('neutral');

      formality.focus();
      expect(document.activeElement).toBe(formality);
      formality.value = 'formal';

      store.handleMessage({ type: 'INSIGHTS_RESULT', requestId: 'r1', insights: sampleInsights });
      expect(formality.value).toBe('formal');

      formality.blur();
      store.handleMessage({ type: 'ANALYTICS_RESULT', analytics: sampleAnalytics });
      expect(formality.value).toBe('neutral');
    } finally {
      cleanup();
    }
  });

  it('renders category filters and issue cards with title, message, original and actions', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });

      expect(mustAll(root, '[data-category]')).toHaveLength(7);
      expect(must(root, '[data-category="all"]').textContent).toBe('All');
      expect(must(root, '#quill-issue-count').textContent).toBe('3');

      const cards = mustAll(root, '.quill-issue-card');
      expect(cards).toHaveLength(3);
      const first = mustIn(cards[0], '.quill-issue-title');
      expect(first.textContent).toBe('Repeated word');
      expect(mustIn(cards[0], '.quill-issue-message').textContent).toContain('repeated');
      expect(mustIn(cards[0], '.quill-issue-original').textContent).toBe('the the');
      expect(mustIn(cards[0], '[data-action="accept"]')).toBeTruthy();
      expect(mustIn(cards[0], '[data-action="ignore"]')).toBeTruthy();
    } finally {
      cleanup();
    }
  });

  it('filters issue cards when a category button is clicked', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });

      const spelling = must<HTMLButtonElement>(root, '[data-category="spelling"]');
      spelling.click();

      const cards = mustAll(root, '.quill-issue-card');
      expect(cards).toHaveLength(1);
      expect(mustIn(cards[0], '.quill-issue-title').textContent).toBe('Possible spelling mistake');
      expect(spelling.getAttribute('aria-pressed')).toBe('true');

      must<HTMLButtonElement>(root, '[data-category="all"]').click();
      expect(mustAll(root, '.quill-issue-card')).toHaveLength(3);
    } finally {
      cleanup();
    }
  });

  it('emits CHECK_REQUEST and INSIGHTS_REQUEST when Check text is clicked', async () => {
    const { root, sent, cleanup } = setup();
    try {
      const text = must<HTMLTextAreaElement>(root, '#quill-text');
      text.value = 'the the recieve';
      text.dispatchEvent(new Event('input'));
      must<HTMLButtonElement>(root, '#quill-check-button').click();
      await flush();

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
    } finally {
      cleanup();
    }
  });

  it('emits SET_GOALS when a goal selector changes', async () => {
    const { root, sent, cleanup } = setup();
    try {
      const formality = must<HTMLSelectElement>(root, '#quill-goal-formality');
      formality.value = 'formal';
      formality.dispatchEvent(new Event('change'));
      await flush();

      expect(sent).toContainEqual({ type: 'SET_GOALS', patch: { formality: 'formal' } });
    } finally {
      cleanup();
    }
  });

  it('emits IGNORE_ISSUE and removes the card when Ignore is clicked', async () => {
    const { root, store, sent, cleanup } = setup();
    try {
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
      const first = sampleIssues[0];
      if (!first) throw new Error('Missing fixture');

      must<HTMLButtonElement>(root, '.quill-issue-card [data-action="ignore"]').click();
      await flush();

      expect(sent).toContainEqual({
        type: 'IGNORE_ISSUE',
        ruleId: first.ruleId,
        start: first.start,
        end: first.end,
      });
      expect(mustAll(root, '.quill-issue-card')).toHaveLength(2);
    } finally {
      cleanup();
    }
  });

  it('emits APPLY_REPLACEMENT and removes the card locally when Accept is clicked', () => {
    const { root, store, sent, cleanup } = setup();
    try {
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
      const first = sampleIssues[0];
      if (!first) throw new Error('Missing fixture');

      must<HTMLButtonElement>(root, '.quill-issue-card [data-action="accept"]').click();

      expect(sent).toContainEqual({
        type: 'APPLY_REPLACEMENT',
        ruleId: first.ruleId,
        start: first.start,
        end: first.end,
        value: 'the',
      });
      expect(mustAll(root, '.quill-issue-card')).toHaveLength(2);
      expect(sent.filter((message) => message.type === 'IGNORE_ISSUE')).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it('emits APPLY_REPLACEMENT with the chosen value when a suggestion chip is clicked', () => {
    const { root, store, sent, cleanup } = setup();
    try {
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
      const first = sampleIssues[0];
      if (!first) throw new Error('Missing fixture');

      must<HTMLButtonElement>(root, '.quill-issue-card .quill-issue-suggestion').click();

      expect(sent).toContainEqual({
        type: 'APPLY_REPLACEMENT',
        ruleId: first.ruleId,
        start: first.start,
        end: first.end,
        value: 'the',
      });
      expect(mustAll(root, '.quill-issue-card')).toHaveLength(2);
    } finally {
      cleanup();
    }
  });

  it('shows the literal AI-not-connected note in the rewrite area', () => {
    const { root, cleanup } = setup();
    try {
      expect(must(root, '#quill-rewrite').textContent).toContain('AI not connected');
      expect(must(root, '#quill-rewrite-result').textContent).toBe('AI not connected');
    } finally {
      cleanup();
    }
  });

  it('renders an empty state before any issues arrive', () => {
    const { root, cleanup } = setup();
    try {
      expect(must(root, '#quill-issue-list').textContent).toContain('No issues');
      expect(must(root, '#quill-issue-count').textContent).toBe('0');
    } finally {
      cleanup();
    }
  });

  it('auto-checks an EDITOR_TEXT mirror and re-renders issues and scores', async () => {
    const sent: Message[] = [];
    const spelling = sampleIssues.find((issue) => issue.ruleId === 'spell-misspelling');
    if (!spelling) throw new Error('Missing fixture');

    const send: SendMessage = async (message) => {
      sent.push(message);
      if (message.type === 'CHECK_REQUEST') {
        return {
          type: 'CHECK_RESULT',
          requestId: message.requestId,
          issues: message.text.includes('recieve') ? [spelling] : [],
        };
      }
      if (message.type === 'INSIGHTS_REQUEST') {
        const overall = message.text.includes('recieve') ? 42 : 20;
        return {
          type: 'INSIGHTS_RESULT',
          requestId: message.requestId,
          insights: {
            ...sampleInsights,
            scores: { ...sampleInsights.scores, overall },
            analytics: sampleAnalytics,
          },
        };
      }
      return undefined;
    };

    const store = createSidepanelStore({
      send,
      initialGoals: sampleGoals,
      editorDebounceMs: 0,
    });
    const root = document.createElement('div');
    document.body.append(root);
    const unsubscribe = renderSidepanel(root, store);
    try {
      expect(must(root, '#quill-score-overall').textContent).toBe('—');

      store.handleMessage({ type: 'EDITOR_TEXT', text: 'the the recieve' });
      await flush();

      expect(must<HTMLTextAreaElement>(root, '#quill-text').value).toBe('the the recieve');
      expect(must(root, '#quill-score-overall').textContent).toBe('42');
      expect(must(root, '#quill-score-clarity').textContent).toBe('72');
      expect(must(root, '#quill-tone-label').textContent).toBe('friendly');
      expect(must(root, '#quill-issue-count').textContent).toBe('1');
      expect(mustAll(root, '.quill-issue-card')).toHaveLength(1);
      expect(must(root, '.quill-issue-original').textContent).toBe('recieve');
      expect(must(root, '#quill-stat-reading-time').textContent).toBe('1 min');
      expect(must(root, '#quill-analytics-weekly').textContent).toBe('940');

      // The panel never publishes EDITOR_TEXT back onto the bus.
      expect(sent.some((message) => message.type === 'EDITOR_TEXT')).toBe(false);
      expect(sent.filter((message) => message.type === 'CHECK_REQUEST')).toHaveLength(1);
    } finally {
      unsubscribe();
      store.dispose();
      root.remove();
    }
  });

  it('renders persisted weekly words, streak and today from ANALYTICS_RESULT', () => {
    const { root, store, cleanup } = setup();
    try {
      expect(must(root, '#quill-analytics-weekly').textContent).toBe('0');
      expect(must(root, '#quill-analytics-streak').textContent).toBe('0');
      expect(must(root, '#quill-analytics-today').textContent).toBe('0');

      store.handleMessage({ type: 'ANALYTICS_RESULT', analytics: sampleAnalytics });

      expect(must(root, '#quill-analytics-weekly').textContent).toBe('940');
      expect(must(root, '#quill-analytics-streak').textContent).toBe('5');
      expect(must(root, '#quill-analytics-today').textContent).toBe('60');
    } finally {
      cleanup();
    }
  });

  it('renders analytics delivered on INSIGHTS_RESULT', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({
        type: 'INSIGHTS_RESULT',
        requestId: 'r1',
        insights: { ...sampleInsights, analytics: sampleAnalytics },
      });
      expect(must(root, '#quill-analytics-weekly').textContent).toBe('940');
      expect(must(root, '#quill-analytics-streak').textContent).toBe('5');
      expect(must(root, '#quill-analytics-today').textContent).toBe('60');
    } finally {
      cleanup();
    }
  });
});
