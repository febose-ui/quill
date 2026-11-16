/** Shared, deterministic fixtures for the side-panel tests. */
import type { AnalyticsSummary, InsightsPayload, Issue, WritingGoals } from '@quill/core';

export const sampleGoals: WritingGoals = {
  formality: 'neutral',
  audience: 'general',
  domain: 'general',
  intent: 'inform',
  tone: 'general',
  dailyWordGoal: 100,
};

export const sampleIssues: Issue[] = [
  {
    ruleId: 'repeated-word',
    category: 'grammar',
    severity: 'warning',
    title: 'Repeated word',
    message: 'The word “the” is repeated.',
    start: 0,
    end: 7,
    original: 'the the',
    replacements: [{ value: 'the', label: 'the' }],
  },
  {
    ruleId: 'spell-misspelling',
    category: 'spelling',
    severity: 'error',
    title: 'Possible spelling mistake',
    message: '“recieve” may be misspelled.',
    start: 10,
    end: 17,
    original: 'recieve',
    replacements: [{ value: 'receive', label: 'receive' }],
  },
  {
    ruleId: 'long-sentence',
    category: 'style',
    severity: 'suggestion',
    title: 'Long sentence',
    message: 'Consider splitting this sentence.',
    start: 20,
    end: 60,
    original: 'A very long sentence that keeps going and going.',
    replacements: [],
  },
];

export const sampleAnalytics: AnalyticsSummary = {
  weekly: [
    { date: '2026-11-10', words: 120 },
    { date: '2026-11-11', words: 200 },
    { date: '2026-11-12', words: 80 },
    { date: '2026-11-13', words: 150 },
    { date: '2026-11-14', words: 90 },
    { date: '2026-11-15', words: 240 },
    { date: '2026-11-16', words: 60 },
  ],
  streak: 5,
  todayWords: 60,
};

export const sampleInsights: InsightsPayload = {
  scores: { clarity: 72, engagement: 64, delivery: 81, overall: 74 },
  tone: { label: 'friendly', confidence: 0.8, evidence: ['thanks', 'please'] },
  stats: { words: 50, characters: 300, sentences: 4, paragraphs: 1, readingMinutes: 1 },
  categoryCounts: { grammar: 1, spelling: 1, style: 1 },
  goalAdherence: 88,
  issueCount: 3,
};
