// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type {
  AiWritingResult,
  AnalyticsSummary,
  InsightsPayload,
  Issue,
  WritingGoals,
} from '@quill/core';
import type { Provider } from '@quill/core/ai/Provider';
import { HUMANIZE_DISCLAIMER } from '@quill/core/humanize';
import { DEFAULT_SETTINGS, type Message } from '@quill/extension/shared/messages';
import { sampleAnalytics, sampleGoals, sampleInsights, sampleIssues } from './fixtures';
import type { SendMessage } from './messages';
import { prioritizeIssues } from './smart';
import { createSidepanelStore } from './store';
import { renderSidepanel } from './ui';

interface HumanizeFake {
  text: string;
  changed: boolean;
  changes: Array<{ id: string; label: string; detail: string }>;
}

interface HarnessOptions {
  goals?: WritingGoals;
  insights?: InsightsPayload | null;
  issues?: Issue[];
  analytics?: AnalyticsSummary | null;
  editorDebounceMs?: number;
  rewriteProvider?: Provider;
  initialText?: string;
  humanizeText?: (text: string) => HumanizeFake;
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
    initialText: options.initialText,
    editorDebounceMs: options.editorDebounceMs,
    humanizeText: options.humanizeText,
  });
  const root = document.createElement('div');
  document.body.append(root);
  const unsubscribe = renderSidepanel(root, store, { rewriteProvider: options.rewriteProvider });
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

function mustAt<T>(items: readonly T[], index: number): T {
  const value = items[index];
  if (value === undefined) throw new Error(`Missing item at ${index}`);
  return value;
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

const AI_WRITING_DISCLAIMER = 'Heuristic only — not proof of AI authorship.';

const sampleAiWriting: AiWritingResult = {
  label: 'medium',
  likelihood: 0.62,
  evidence: [
    {
      id: 'uniform-sentence-length',
      label: 'Uniform sentence length',
      detail: 'Sentence lengths are unusually consistent.',
      weight: 0.4,
    },
    {
      id: 'formulaic-transitions',
      label: 'Formulaic transitions',
      detail: 'Several stock transition phrases appear.',
      weight: 0.2,
    },
  ],
  summary: 'A few surface patterns resemble AI-written text.',
  disclaimer: AI_WRITING_DISCLAIMER,
};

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

  it('renders the AI-written signal from an INSIGHTS_RESULT', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({
        type: 'INSIGHTS_RESULT',
        requestId: 'r-ai',
        insights: { ...sampleInsights, aiWriting: sampleAiWriting },
      });

      expect(must(root, '#quill-ai-written-label').textContent).toBe('medium');
      expect(must(root, '#quill-ai-written-likelihood').textContent).toBe('62%');
      expect(must<HTMLElement>(root, '#quill-ai-written-bar').style.width).toBe('62%');

      const evidence = mustAll(root, '.quill-ai-written-evidence-item');
      expect(evidence).toHaveLength(2);
      expect(mustAt(evidence, 0).textContent).toContain('Uniform sentence length');
      expect(mustAt(evidence, 0).textContent).toContain(
        'Sentence lengths are unusually consistent.',
      );
      expect(mustAt(evidence, 1).textContent).toContain('Formulaic transitions');
      expect(must(root, '#quill-ai-written-summary').textContent).toContain('surface patterns');
    } finally {
      cleanup();
    }
  });

  it('shows an empty AI-written signal before data and when the result omits it', () => {
    const { root, store, cleanup } = setup();
    try {
      expect(must(root, '#quill-ai-written-label').textContent).toBe('—');
      expect(must(root, '#quill-ai-written-likelihood').textContent).toBe('—');
      expect(must<HTMLElement>(root, '#quill-ai-written-bar').style.width).toBe('0%');
      expect(must(root, '#quill-ai-written-evidence').textContent).toBe('');
      expect(must(root, '#quill-ai-written-summary').textContent).toBe('');

      store.handleMessage({
        type: 'INSIGHTS_RESULT',
        requestId: 'r-no-ai',
        insights: sampleInsights,
      });
      expect(must(root, '#quill-ai-written-label').textContent).toBe('—');
      expect(mustAll(root, '.quill-ai-written-evidence-item')).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it('always shows the AI-written disclaimer, using the exact result text when present', () => {
    const { root, store, cleanup } = setup();
    try {
      expect(must(root, '#quill-ai-written-disclaimer').textContent).toBe(AI_WRITING_DISCLAIMER);

      store.handleMessage({
        type: 'INSIGHTS_RESULT',
        requestId: 'r-ai',
        insights: { ...sampleInsights, aiWriting: sampleAiWriting },
      });
      expect(must(root, '#quill-ai-written-disclaimer').textContent).toBe(
        sampleAiWriting.disclaimer,
      );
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
      // The most important issue (the spelling error) is now first.
      const first = mustIn(cards[0], '.quill-issue-title');
      expect(first.textContent).toBe('Possible spelling mistake');
      expect(mustIn(cards[0], '.quill-issue-message').textContent).toContain('recieve');
      expect(mustIn(cards[0], '.quill-issue-original').textContent).toBe('recieve');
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

  it('explains the active goals in the side panel', () => {
    const { root, cleanup } = setup();
    try {
      const summary = must(root, '#quill-goals-summary').textContent ?? '';
      expect(summary).toContain('Neutral writing');
      expect(summary).toContain('general audience');
      expect(summary).toContain('Correctness checks are never weakened');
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
      const first = mustAt(prioritizeIssues(sampleIssues), 0);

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
      const first = mustAt(prioritizeIssues(sampleIssues), 0);

      must<HTMLButtonElement>(root, '.quill-issue-card [data-action="accept"]').click();

      expect(sent).toContainEqual({
        type: 'APPLY_REPLACEMENT',
        ruleId: first.ruleId,
        start: first.start,
        end: first.end,
        value: first.replacements[0]?.value,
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
      const first = mustAt(prioritizeIssues(sampleIssues), 0);

      must<HTMLButtonElement>(root, '.quill-issue-card .quill-issue-suggestion').click();

      expect(sent).toContainEqual({
        type: 'APPLY_REPLACEMENT',
        ruleId: first.ruleId,
        start: first.start,
        end: first.end,
        value: first.replacements[0]?.value,
      });
      expect(mustAll(root, '.quill-issue-card')).toHaveLength(2);
    } finally {
      cleanup();
    }
  });

  it('shows a ready placeholder in the rewrite area by default', () => {
    const { root, cleanup } = setup();
    try {
      expect(must(root, '#quill-rewrite').textContent).toContain('local rules');
      expect(must(root, '#quill-rewrite-result').textContent).toContain('Ready to suggest');
      expect(must(root, '#quill-rewrite-result').getAttribute('data-state')).toBe('idle');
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

  it('renders an at-a-glance summary and score bands', () => {
    const { root, store, cleanup } = setup();
    try {
      expect(must(root, '#quill-summary-headline').textContent).toBe('Waiting for text');
      expect(must(root, '#quill-score-overall-label').textContent).toBe('—');

      store.handleMessage({ type: 'INSIGHTS_RESULT', requestId: 'r1', insights: sampleInsights });
      expect(must(root, '#quill-summary-headline').textContent).toBe('Looking good');
      expect(must(root, '#quill-summary').getAttribute('data-band')).toBe('good');
      expect(must(root, '#quill-score-overall-label').textContent).toBe('Good');
      expect(must(root, '[data-score="overall"]').getAttribute('data-band')).toBe('good');
    } finally {
      cleanup();
    }
  });

  it('prioritises issues and explains why each one matters', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
      const cards = mustAll<HTMLElement>(root, '.quill-issue-card');
      // Error (spelling) outranks warning (grammar) outranks suggestion (style).
      expect(mustAt(cards, 0).dataset.ruleId).toBe('spell-misspelling');
      expect(mustAt(cards, 1).dataset.ruleId).toBe('repeated-word');
      expect(mustAt(cards, 2).dataset.ruleId).toBe('long-sentence');
      expect(mustIn(cards[0], '.quill-issue-why').textContent).toContain('misspelling');
      expect(mustIn(cards[0], '.quill-issue-severity').textContent).toBe('error');
    } finally {
      cleanup();
    }
  });

  it('navigates issues with next/previous controls and the keyboard', () => {
    const { root, store, cleanup } = setup();
    try {
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
      expect(must(root, '#quill-issue-position').textContent).toBe('1 of 3');
      expect(mustAll(root, '.quill-issue-card.is-active')).toHaveLength(1);

      must<HTMLButtonElement>(root, '[data-action="next-issue"]').click();
      expect(must(root, '#quill-issue-position').textContent).toBe('2 of 3');
      expect(mustAt(mustAll(root, '.quill-issue-card'), 1).classList.contains('is-active')).toBe(
        true,
      );

      must<HTMLButtonElement>(root, '[data-action="prev-issue"]').click();
      expect(must(root, '#quill-issue-position').textContent).toBe('1 of 3');

      must<HTMLButtonElement>(root, '[data-action="prev-issue"]').click();
      expect(must(root, '#quill-issue-position').textContent).toBe('3 of 3');

      must(root, '.quill-panel').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      );
      expect(must(root, '#quill-issue-position').textContent).toBe('1 of 3');
    } finally {
      cleanup();
    }
  });

  it('uses an injected provider for rewrites and tone', async () => {
    const rewrites: Array<{ text: string; style: string }> = [];
    const provider: Provider = {
      async rewrite(text, style) {
        rewrites.push({ text, style });
        return `Rewritten: ${text}`;
      },
      async tone() {
        return 'Confident tone.';
      },
    };
    const { root, cleanup } = setup({
      issues: [],
      insights: sampleInsights,
      rewriteProvider: provider,
      initialText: 'hello world',
    });
    try {
      must<HTMLButtonElement>(root, '[data-style="formal"]').click();
      must<HTMLButtonElement>(root, '#quill-rewrite-run').click();
      await flush();

      expect(rewrites).toEqual([{ text: 'hello world', style: 'formal' }]);
      expect(must(root, '#quill-rewrite-result').textContent).toBe('Rewritten: hello world');
      expect(must(root, '#quill-rewrite-result').getAttribute('data-state')).toBe('success');

      must<HTMLButtonElement>(root, '#quill-rewrite-tone').click();
      await flush();
      expect(must(root, '#quill-rewrite-result').textContent).toBe('Confident tone.');
    } finally {
      cleanup();
    }
  });

  it('uses the default deterministic provider to apply issue fixes', async () => {
    const matched: Issue[] = [
      {
        ...mustAt(sampleIssues, 0),
        start: 0,
        end: 7,
        original: 'the the',
        replacements: [{ value: 'the' }],
      },
    ];
    const { root, store, cleanup } = setup({ issues: matched, initialText: 'the the' });
    try {
      // The provider reads the live issues from the store, so feed the check
      // result in before asking for a rewrite.
      store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: matched });
      must<HTMLButtonElement>(root, '#quill-rewrite-run').click();
      await flush();
      expect(must(root, '#quill-rewrite-result').textContent).toBe('the');
    } finally {
      cleanup();
    }
  });

  it('surfaces rewrites that make no change and provider failures', async () => {
    const { root, cleanup } = setup({
      issues: [],
      insights: sampleInsights,
      initialText: 'clean text',
    });
    try {
      must<HTMLButtonElement>(root, '#quill-rewrite-run').click();
      await flush();
      expect(must(root, '#quill-rewrite-result').textContent).toContain('No changes');

      const failing: Provider = {
        async rewrite() {
          throw new Error('offline failure');
        },
        async tone() {
          return '';
        },
      };
      const failingSetup = setup({
        issues: [],
        insights: sampleInsights,
        rewriteProvider: failing,
        initialText: 'clean text',
      });
      try {
        must<HTMLButtonElement>(failingSetup.root, '#quill-rewrite-run').click();
        await flush();
        expect(must(failingSetup.root, '#quill-rewrite-result').textContent).toContain(
          'unavailable',
        );
        expect(must(failingSetup.root, '#quill-rewrite-result').getAttribute('data-state')).toBe(
          'error',
        );
      } finally {
        failingSetup.cleanup();
      }
    } finally {
      cleanup();
    }
  });

  it('resets a displayed rewrite when the text changes', async () => {
    const { root, cleanup } = setup({
      issues: [],
      insights: sampleInsights,
      initialText: 'first text',
    });
    try {
      must<HTMLButtonElement>(root, '#quill-rewrite-run').click();
      await flush();
      expect(must(root, '#quill-rewrite-result').getAttribute('data-state')).toBe('success');

      must<HTMLTextAreaElement>(root, '#quill-text').value = 'second text';
      must<HTMLTextAreaElement>(root, '#quill-text').dispatchEvent(new Event('input'));
      expect(must(root, '#quill-rewrite-result').textContent).toContain('Ready to suggest');
      expect(must(root, '#quill-rewrite-result').getAttribute('data-state')).toBe('idle');
    } finally {
      cleanup();
    }
  });

  it('renders the humanize action and an initially hidden undo button', () => {
    const { root, cleanup } = setup();
    try {
      const button = must<HTMLButtonElement>(root, '#quill-humanize-run');
      expect(button.textContent).toBe('Make it sound human');
      expect(button.type).toBe('button');
      const row = must<HTMLElement>(root, '#quill-humanize-undo-row');
      expect(row.hidden).toBe(true);
      expect(must(root, '#quill-humanize-undo').textContent).toBe('Undo');
    } finally {
      cleanup();
    }
  });

  it('shows the change count and exact disclaimer, and offers undo, after humanizing', async () => {
    const change = { id: 'c1', label: 'Rewrite', detail: 'A rewrite' };
    const { root, sent, cleanup } = setup({
      initialText: 'old text',
      humanizeText: () => ({ text: 'new text', changed: true, changes: [change] }),
    });
    try {
      must<HTMLButtonElement>(root, '#quill-humanize-run').click();
      await flush();

      const result = must(root, '#quill-rewrite-result');
      expect(result.textContent).toContain('1 change');
      expect(result.textContent).toContain(HUMANIZE_DISCLAIMER);
      expect(must<HTMLElement>(root, '#quill-humanize-undo-row').hidden).toBe(false);
      expect(sent).toContainEqual({
        type: 'REPLACE_DOCUMENT',
        expectedText: 'old text',
        text: 'new text',
      });
    } finally {
      cleanup();
    }
  });

  it('dispatches the inverse REPLACE_DOCUMENT and hides undo when Undo is clicked', async () => {
    const change = { id: 'c1', label: 'Rewrite', detail: 'A rewrite' };
    const { root, sent, cleanup } = setup({
      initialText: 'old text',
      humanizeText: () => ({ text: 'new text', changed: true, changes: [change] }),
    });
    try {
      must<HTMLButtonElement>(root, '#quill-humanize-run').click();
      await flush();

      must<HTMLButtonElement>(root, '#quill-humanize-undo').click();
      await flush();

      expect(sent).toContainEqual({
        type: 'REPLACE_DOCUMENT',
        expectedText: 'new text',
        text: 'old text',
      });
      expect(must<HTMLElement>(root, '#quill-humanize-undo-row').hidden).toBe(true);
    } finally {
      cleanup();
    }
  });

  it('shows a zero-change status and no undo when the text is already human', async () => {
    const { root, sent, cleanup } = setup({
      initialText: 'clean text',
      humanizeText: (text) => ({ text, changed: false, changes: [] }),
    });
    try {
      must<HTMLButtonElement>(root, '#quill-humanize-run').click();
      await flush();

      const result = must(root, '#quill-rewrite-result');
      expect(result.textContent).toContain('No changes needed');
      expect(result.textContent).toContain(HUMANIZE_DISCLAIMER);
      expect(must<HTMLElement>(root, '#quill-humanize-undo-row').hidden).toBe(true);
      expect(sent.filter((message) => message.type === 'REPLACE_DOCUMENT')).toHaveLength(0);
    } finally {
      cleanup();
    }
  });
});
