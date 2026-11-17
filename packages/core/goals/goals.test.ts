import { describe, expect, it } from 'vitest';
import type { Category, Issue, Severity, WritingGoals } from '@quill/core';
import { applyGoals, describeGoals, goalAdherence } from './index';

function makeGoals(overrides: Partial<WritingGoals> = {}): WritingGoals {
  return {
    formality: 'neutral',
    audience: 'general',
    domain: 'general',
    intent: 'inform',
    tone: 'general',
    dailyWordGoal: 500,
    ...overrides,
  };
}

function makeIssue(ruleId: string, category: Category, severity: Severity): Issue {
  return {
    ruleId,
    category,
    severity,
    title: ruleId,
    message: ruleId,
    start: 0,
    end: ruleId.length,
    original: ruleId,
    replacements: [],
  };
}

const strict = makeGoals();

describe('applyGoals', () => {
  it('returns a fresh, ordered copy when no goal relaxes anything', () => {
    const input = [
      makeIssue('spell', 'spelling', 'error'),
      makeIssue('gram', 'grammar', 'warning'),
      makeIssue('sty', 'style', 'suggestion'),
    ];

    const result = applyGoals(input, strict);

    expect(result).not.toBe(input);
    expect(result).toEqual(input);
    result.forEach((issue, index) => {
      expect(issue).not.toBe(input[index]);
    });
  });

  it('formality: casual relaxes style and readability, formal leaves them strict', () => {
    const input = [
      makeIssue('style-warning', 'style', 'warning'),
      makeIssue('read-warning', 'readability', 'warning'),
    ];

    const casual = applyGoals(input, makeGoals({ formality: 'casual' }));
    const formal = applyGoals(input, makeGoals({ formality: 'formal' }));

    // Two style relaxation points remove style issues entirely; readability
    // is down-ranked by one severity step.
    expect(casual.map((issue) => issue.ruleId)).toEqual(['read-warning']);
    expect(casual[0]?.severity).toBe('suggestion');
    // Formal writing keeps both issues at full strength.
    expect(formal.map((issue) => issue.ruleId)).toEqual(['style-warning', 'read-warning']);
    expect(formal[0]?.severity).toBe('warning');
    expect(formal[1]?.severity).toBe('warning');
  });

  it('audience: academic/technical/business down-rank readability, general does not', () => {
    const input = [makeIssue('read', 'readability', 'warning')];

    expect(applyGoals(input, strict)[0]?.severity).toBe('warning');
    for (const audience of ['academic', 'technical', 'business'] as const) {
      expect(applyGoals(input, makeGoals({ audience }))[0]?.severity).toBe('suggestion');
    }
  });

  it('domain: creative relaxes style, punctuation, capitalization and readability', () => {
    const input = [
      makeIssue('style', 'style', 'suggestion'),
      makeIssue('punct', 'punctuation', 'warning'),
      makeIssue('cap', 'capitalization', 'suggestion'),
      makeIssue('read', 'readability', 'warning'),
    ];

    const creative = applyGoals(input, makeGoals({ domain: 'creative' }));
    const general = applyGoals(input, makeGoals({ domain: 'general' }));

    // Style is dropped (2 points); the other soft categories drop one rung.
    expect(creative.map((issue) => issue.ruleId)).toEqual(['punct', 'cap', 'read']);
    expect(creative.map((issue) => issue.severity)).toEqual(['suggestion', 'info', 'suggestion']);
    expect(general.map((issue) => issue.ruleId)).toEqual(['style', 'punct', 'cap', 'read']);
    expect(general).toEqual(input);
  });

  it('intent: tellStory and describe relax style, inform does not', () => {
    const input = [makeIssue('style', 'style', 'warning')];

    expect(applyGoals(input, makeGoals({ intent: 'inform' }))[0]?.severity).toBe('warning');
    expect(applyGoals(input, makeGoals({ intent: 'tellStory' }))[0]?.severity).toBe('suggestion');
    expect(applyGoals(input, makeGoals({ intent: 'describe' }))[0]?.severity).toBe('suggestion');
    expect(applyGoals(input, makeGoals({ intent: 'persuade' }))[0]?.severity).toBe('warning');
  });

  it('tone: friendly relaxes style, other tones do not', () => {
    const input = [makeIssue('style', 'style', 'warning')];

    expect(applyGoals(input, makeGoals({ tone: 'friendly' }))[0]?.severity).toBe('suggestion');
    for (const tone of ['general', 'knowledgeable', 'confident'] as const) {
      expect(applyGoals(input, makeGoals({ tone }))[0]?.severity).toBe('warning');
    }
  });

  it('keeps spelling and grammar strict under every goal dimension', () => {
    const input = [
      makeIssue('spelling', 'spelling', 'error'),
      makeIssue('grammar', 'grammar', 'error'),
    ];
    const permissive = makeGoals({
      formality: 'casual',
      audience: 'general',
      domain: 'creative',
      intent: 'tellStory',
      tone: 'friendly',
    });

    const result = applyGoals(input, permissive);

    expect(result).toEqual(input);
    expect(result.every((issue) => issue.severity === 'error')).toBe(true);
  });

  it('never mutates the input array or its issue objects', () => {
    const input = [
      makeIssue('style', 'style', 'warning'),
      makeIssue('read', 'readability', 'warning'),
      makeIssue('gram', 'grammar', 'error'),
    ];
    const snapshot = structuredClone(input);

    Object.freeze(input);
    for (const issue of input) {
      Object.freeze(issue.replacements);
      Object.freeze(issue);
    }

    expect(() => applyGoals(input, makeGoals({ formality: 'casual' }))).not.toThrow();
    expect(input).toEqual(snapshot);
  });

  it('preserves stable ordering across both drops and down-ranks', () => {
    const input = [
      makeIssue('spelling', 'spelling', 'error'),
      makeIssue('style-1', 'style', 'warning'),
      makeIssue('grammar', 'grammar', 'warning'),
      makeIssue('readability', 'readability', 'warning'),
      makeIssue('style-2', 'style', 'suggestion'),
      makeIssue('punctuation', 'punctuation', 'warning'),
    ];

    const result = applyGoals(input, makeGoals({ formality: 'casual' }));

    expect(result.map((issue) => issue.ruleId)).toEqual([
      'spelling',
      'grammar',
      'readability',
      'punctuation',
    ]);
  });
});

describe('goalAdherence', () => {
  it('returns 100 when there are no issues', () => {
    expect(goalAdherence([], strict)).toBe(100);
  });

  it('always returns an integer within [0, 100]', () => {
    const issues = [
      makeIssue('a', 'grammar', 'error'),
      makeIssue('b', 'style', 'warning'),
      makeIssue('c', 'readability', 'suggestion'),
      makeIssue('d', 'spelling', 'info'),
    ];
    const goals = [
      strict,
      makeGoals({ formality: 'casual' }),
      makeGoals({ domain: 'creative', tone: 'friendly', intent: 'tellStory' }),
      makeGoals({ audience: 'academic', formality: 'formal' }),
    ];

    for (const goal of goals) {
      const score = goalAdherence(issues, goal);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it('scores the same text higher under permissive goals than strict goals', () => {
    const issues = [
      makeIssue('style', 'style', 'warning'),
      makeIssue('read', 'readability', 'warning'),
    ];

    const permissive = goalAdherence(issues, makeGoals({ formality: 'casual' }));
    const strictScore = goalAdherence(issues, makeGoals({ formality: 'formal' }));

    expect(permissive).toBeGreaterThan(strictScore);
  });

  it('treats Object.prototype keys as unknown severities with zero weight', () => {
    for (const severity of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      const score = goalAdherence([makeIssue('weird', 'grammar', severity as Severity)], strict);
      expect(Number.isFinite(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
      expect(score).toBe(100);
    }
  });

  it('clamps to zero for a large number of severe issues', () => {
    const issues = Array.from({ length: 20 }, (_, index) =>
      makeIssue(`error-${index}`, 'grammar', 'error'),
    );

    expect(goalAdherence(issues, strict)).toBe(0);
  });
});

describe('describeGoals', () => {
  it('mentions every goal dimension', () => {
    const description = describeGoals(
      makeGoals({
        formality: 'formal',
        audience: 'academic',
        domain: 'academic',
        intent: 'inform',
        tone: 'knowledgeable',
        dailyWordGoal: 750,
      }),
    );

    expect(description).toContain('Formal');
    expect(description).toContain('an academic audience');
    expect(description).toContain('academic work');
    expect(description).toContain('inform readers');
    expect(description).toContain('a knowledgeable tone');
    expect(description).toContain('750 words');
  });

  it('is deterministic for the same goals', () => {
    const goal = makeGoals();
    expect(describeGoals(goal)).toBe(describeGoals(goal));
  });

  it('reflects changed values', () => {
    const base = describeGoals(makeGoals());
    const changed = describeGoals(
      makeGoals({
        formality: 'casual',
        audience: 'technical',
        domain: 'creative',
        intent: 'tellStory',
        tone: 'friendly',
        dailyWordGoal: 120,
      }),
    );

    expect(changed).not.toBe(base);
    expect(changed).toContain('Casual');
    expect(changed).toContain('a technical audience');
    expect(changed).toContain('creative writing');
    expect(changed).toContain('tell a story');
    expect(changed).toContain('a friendly tone');
    expect(changed).toContain('120 words');
  });
});
