// @vitest-environment happy-dom
/**
 * DOM tests for the Mac insights panel. The panel is a pure Preact component;
 * these tests drive it through happy-dom exactly as the shell would, checking
 * scores, tone, statistics, issue counts, the empty state, the AI placeholder
 * and the optional Apply / Ignore callbacks.
 */
import { h, render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InsightsPayload, Issue, Replacement } from '@quill/core';
import { AI_NOT_CONNECTED, InsightsPanel } from './InsightsPanel';
import type { InsightsPanelProps } from './types';

const containers: HTMLElement[] = [];

/** Mount a panel into a fresh container that is cleaned up after each test. */
function mount(props: InsightsPanelProps): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  containers.push(container);
  render(h(InsightsPanel, props), container);
  return container;
}

afterEach(() => {
  for (const container of containers.splice(0)) {
    render(null, container);
    container.remove();
  }
});

/** A representative, fully populated insights payload. */
const sampleInsights: InsightsPayload = {
  scores: { clarity: 82, engagement: 74, delivery: 91, overall: 83 },
  tone: { label: 'friendly', confidence: 0.86, evidence: ['thanks', 'happy'] },
  stats: { words: 120, characters: 640, sentences: 8, paragraphs: 2, readingMinutes: 1 },
  categoryCounts: { spelling: 2, grammar: 1, style: 3 },
  goalAdherence: 78,
  issueCount: 6,
};

/** A clean payload with no text and no issues. */
const emptyInsights: InsightsPayload = {
  scores: { clarity: 100, engagement: 100, delivery: 100, overall: 100 },
  tone: { label: 'neutral', confidence: 0, evidence: [] },
  stats: { words: 0, characters: 0, sentences: 0, paragraphs: 0, readingMinutes: 0 },
  categoryCounts: {},
  goalAdherence: 100,
  issueCount: 0,
};

describe('InsightsPanel', () => {
  it('renders a score dial for clarity, engagement, delivery and overall', () => {
    const container = mount({ insights: sampleInsights });

    for (const [metric, value] of Object.entries(sampleInsights.scores)) {
      const dial = container.querySelector(`.score-dial[data-metric="${metric}"]`);
      expect(dial).not.toBeNull();
      expect(dial?.querySelector('.score-value')?.textContent).toBe(String(value));
      expect(dial?.getAttribute('aria-valuenow')).toBe(String(value));
      expect(dial?.getAttribute('aria-valuemin')).toBe('0');
      expect(dial?.getAttribute('aria-valuemax')).toBe('100');
    }

    expect(container.querySelectorAll('.score-dial').length).toBe(4);
  });

  it('renders the tone label, confidence and evidence words', () => {
    const container = mount({ insights: sampleInsights });

    const tone = container.querySelector('.tone-result');
    expect(tone?.getAttribute('data-tone')).toBe('friendly');
    expect(tone?.querySelector('.tone-label')?.textContent).toBe('Friendly');
    expect(tone?.querySelector('.tone-confidence')?.textContent).toContain('86%');

    expect(container.querySelectorAll('.tone-evidence li').length).toBe(2);
    expect(container.querySelector('.tone-evidence')?.textContent).toContain('thanks');
    expect(container.querySelector('.tone-evidence')?.textContent).toContain('happy');
  });

  it('renders analytics including word count and reading time', () => {
    const container = mount({ insights: sampleInsights });

    const stat = (name: string) =>
      container.querySelector(`.stat[data-stat="${name}"] .stat-value`)?.textContent;

    expect(stat('words')).toBe('120');
    expect(stat('characters')).toBe('640');
    expect(stat('sentences')).toBe('8');
    expect(stat('paragraphs')).toBe('2');
    expect(stat('reading-minutes')).toBe('1 min read');
  });

  it('renders the issue count and per-category counts in a stable order', () => {
    const container = mount({ insights: sampleInsights });

    expect(container.querySelector('.issue-count')?.textContent).toBe('6 issues');
    expect(container.querySelector('.goal-adherence')?.textContent).toContain('78%');

    const counts = Array.from(container.querySelectorAll('.category-count')).map((row) => [
      row.getAttribute('data-category'),
      row.querySelector('.category-value')?.textContent,
    ]);
    expect(counts).toEqual([
      ['spelling', '2'],
      ['grammar', '1'],
      ['style', '3'],
    ]);
  });

  it('renders an explicit empty state when there are no issues', () => {
    const container = mount({ insights: emptyInsights });

    expect(container.querySelector('.empty-state')?.textContent).toContain('No issues found');
    expect(container.querySelector('.issue-count')?.textContent).toBe('0 issues');
    expect(container.querySelectorAll('.category-count').length).toBe(0);
    expect(container.querySelectorAll('.insight-issue').length).toBe(0);
  });

  it('always shows the literal AI-not-connected placeholder', () => {
    const container = mount({ insights: sampleInsights });

    expect(container.textContent).toContain('AI not connected');
    expect(container.querySelector('.ai-status')?.textContent).toBe(AI_NOT_CONNECTED);
    expect(AI_NOT_CONNECTED).toBe('AI not connected');
  });

  it('calls optional onApply and onIgnore for supplied issue rows', () => {
    const fix: Replacement = { value: 'the', label: 'the' };
    const issue: Issue = {
      ruleId: 'misspelling',
      category: 'spelling',
      severity: 'warning',
      title: 'Misspelling',
      message: 'Possible spelling mistake.',
      start: 0,
      end: 3,
      original: 'teh',
      replacements: [fix],
    };
    const onApply = vi.fn();
    const onIgnore = vi.fn();

    const container = mount({ insights: sampleInsights, issues: [issue], onApply, onIgnore });

    const applyButton = container.querySelector('.apply-button');
    expect(applyButton?.textContent).toBe('Apply: the');
    applyButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(issue, fix);

    container
      .querySelector('.ignore-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onIgnore).toHaveBeenCalledTimes(1);
    expect(onIgnore).toHaveBeenCalledWith(issue);
  });

  it('treats callbacks as optional and guards non-finite scores without NaN', () => {
    const oddScores: InsightsPayload = {
      ...sampleInsights,
      scores: {
        clarity: Number.NaN,
        engagement: -12,
        delivery: 150,
        overall: Number.POSITIVE_INFINITY,
      },
    };
    const container = mount({ insights: oddScores });

    const valueFor = (metric: string) =>
      container.querySelector(`.score-dial[data-metric="${metric}"] .score-value`)?.textContent;

    expect(valueFor('clarity')).toBe('0');
    expect(valueFor('engagement')).toBe('0');
    expect(valueFor('delivery')).toBe('100');
    expect(valueFor('overall')).toBe('0');
    expect(container.textContent).not.toContain('NaN');
  });
});
