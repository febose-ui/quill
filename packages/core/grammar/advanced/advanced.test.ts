import { describe, expect, it } from 'vitest';
import type { CheckContext, Locale, Rule } from '@quill/core';
import {
  advancedRules,
  nounClusterRules,
  repetitionRules,
  spellingRules,
  vagueRules,
  varietyRules,
  weakVerbRules,
  wordinessRules,
} from '@quill/core/grammar/advanced';
import { mixedSpellingRule, ukUsSpellingRule } from '@quill/core/grammar/advanced';

function makeContext(text: string, locale: Locale = 'en-GB'): CheckContext {
  return {
    text,
    locale,
    personalDictionary: {
      has: () => false,
      add: () => undefined,
      remove: () => undefined,
      words: () => [],
    },
  };
}

const byId = new Map<string, Rule>(advancedRules.map((rule) => [rule.id, rule]));

function ruleFor(id: string): Rule {
  const rule = byId.get(id);
  if (rule === undefined) {
    throw new Error(`No advanced rule with id "${id}" was exported.`);
  }
  return rule;
}

interface Fixture {
  ruleId: string;
  positive: string;
  /** The exact substring the rule is expected to underline. */
  original: string;
  negative: string;
  /** Which occurrence of `original` is flagged (when it appears more than once). */
  occurrence?: number;
  locale?: Locale;
}

const longSentence = `${Array.from({ length: 45 }, (_, i) => `word${i + 1}`).join(' ')}.`;

const fixtures: Fixture[] = [
  {
    ruleId: 'redundant-phrase',
    positive: 'This is a past history lesson.',
    original: 'past history',
    negative: 'This is a history lesson.',
  },
  {
    ruleId: 'wordy-phrase',
    positive: 'We will start in the near future.',
    original: 'in the near future',
    negative: 'We will start soon.',
  },
  {
    ruleId: 'sentence-length-variety',
    positive: 'I like cats. I like dogs. I like birds.',
    original: 'I like dogs.',
    negative: 'I like cats. I like dogs and I like birds that are nice.',
  },
  {
    ruleId: 'overlong-sentence',
    positive: longSentence,
    original: longSentence,
    negative: 'This is short.',
  },
  {
    ruleId: 'weak-verb',
    positive: 'She is able to swim.',
    original: 'is able to',
    negative: 'She can swim.',
  },
  {
    ruleId: 'nominalization',
    positive: 'We made a decision to leave.',
    original: 'made a decision',
    negative: 'We decided to leave.',
  },
  {
    ruleId: 'vocabulary-repetition',
    positive: 'The report was late. The report was wrong. The report was lost.',
    original: 'report',
    occurrence: 2,
    negative: 'The report was late. The memo was wrong. The letter was lost.',
  },
  {
    ruleId: 'repeated-sentence-opening',
    positive: 'We went home. We ate dinner. We slept.',
    original: 'We',
    occurrence: 1,
    negative: 'We went home. Then we ate dinner. Afterwards we slept.',
  },
  {
    ruleId: 'uk-us-spelling',
    positive: 'The colour is nice.',
    original: 'colour',
    negative: 'The color is nice.',
    locale: 'en-US',
  },
  {
    ruleId: 'mixed-spelling',
    positive: 'We use colour here but color there.',
    original: 'color',
    negative: 'We use colour here.',
  },
  {
    ruleId: 'vague-noun',
    positive: 'I need a thing for this.',
    original: 'thing',
    negative: 'I need a hammer for this.',
  },
  {
    ruleId: 'empty-filler',
    positive: 'Needless to say, it worked.',
    original: 'Needless to say',
    negative: 'It worked.',
  },
  {
    ruleId: 'noun-cluster',
    positive: 'We need a customer service quality improvement program.',
    original: 'customer service quality improvement program',
    negative: 'We need a clear plan.',
  },
  {
    ruleId: 'noun-of-chain',
    positive: 'The management of the development of the system is complex.',
    original: 'management of the development of the system',
    negative: 'The management of the system is complex.',
  },
];

/** Find the nth (0-based) occurrence of `needle` in `text`. */
function nthIndexOf(text: string, needle: string, n: number): number {
  let from = 0;
  for (let i = 0; i <= n; i += 1) {
    const index = text.indexOf(needle, from);
    if (index < 0) {
      throw new Error(`Occurrence ${n} of "${needle}" was not found in "${text}".`);
    }
    if (i === n) {
      return index;
    }
    from = index + 1;
  }
  throw new Error('unreachable');
}

describe('advanced rule registry', () => {
  it('exports at least 12 distinct rules with stable lowercase-hyphenated IDs', () => {
    expect(advancedRules.length).toBeGreaterThanOrEqual(12);
    const ids = advancedRules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it('has a fixture for every exported rule, and no orphan fixtures', () => {
    const fixtureIds = fixtures.map((fixture) => fixture.ruleId);
    expect(new Set(fixtureIds).size).toBe(fixtures.length);
    expect(new Set(fixtureIds)).toEqual(new Set(advancedRules.map((rule) => rule.id)));
  });

  it('grouped exports partition advancedRules without overlap', () => {
    const grouped = [
      ...wordinessRules,
      ...varietyRules,
      ...weakVerbRules,
      ...repetitionRules,
      ...spellingRules,
      ...vagueRules,
      ...nounClusterRules,
    ];
    expect(grouped).toHaveLength(advancedRules.length);
    expect(new Set(grouped.map((rule) => rule.id))).toEqual(
      new Set(advancedRules.map((rule) => rule.id)),
    );
  });

  it('every rule issues only style issues with valid severities', () => {
    for (const rule of advancedRules) {
      expect(rule.category).toBe('style');
      expect(['error', 'warning', 'suggestion', 'info']).toContain(rule.severity);
      expect(rule.title.length).toBeGreaterThan(0);
      expect(rule.description.length).toBeGreaterThan(0);
    }
  });

  it('every issue slices the source text at its offsets', () => {
    const sample = [
      'The colour and color are both words.',
      'We made a decision in the near future.',
      'I like cats. I like dogs. I like birds.',
      'The report was late. The report was wrong. The report was lost.',
      'Needless to say, this is a past history thing.',
      'We need a customer service quality improvement program.',
    ].join('\n');
    for (const rule of advancedRules) {
      for (const issue of rule.check(makeContext(sample, 'en-US'))) {
        expect(issue.start).toBeGreaterThanOrEqual(0);
        expect(issue.end).toBeLessThanOrEqual(sample.length);
        expect(issue.start).toBeLessThanOrEqual(issue.end);
        expect(issue.original).toBe(sample.slice(issue.start, issue.end));
        expect(issue.ruleId).toBe(rule.id);
      }
    }
  });

  it('no rule throws on empty or unusual input', () => {
    const oddInputs = ['', '   ', '\n\t', '...!!!???', "'--'", '😀🎉', 'a'.repeat(1000)];
    for (const text of oddInputs) {
      for (const rule of advancedRules) {
        expect(() => rule.check(makeContext(text))).not.toThrow();
        expect(() => rule.check(makeContext(text, 'en-US'))).not.toThrow();
      }
    }
  });

  it('checks are deterministic', () => {
    const text = 'The colour is nice. In the near future we made a decision. The report was late.';
    for (const rule of advancedRules) {
      expect(rule.check(makeContext(text, 'en-US'))).toEqual(
        rule.check(makeContext(text, 'en-US')),
      );
    }
  });
});

describe('individual advanced rules', () => {
  for (const fixture of fixtures) {
    it(`${fixture.ruleId} — positive case has exact offsets`, () => {
      const rule = ruleFor(fixture.ruleId);
      const start = nthIndexOf(fixture.positive, fixture.original, fixture.occurrence ?? 0);
      const end = start + fixture.original.length;

      const issues = rule.check(makeContext(fixture.positive, fixture.locale));
      const issue = issues.find((candidate) => candidate.start === start && candidate.end === end);
      expect(issue, `issues were ${JSON.stringify(issues)}`).toBeDefined();
      expect(issue?.original).toBe(fixture.original);
      expect(issue?.original).toBe(fixture.positive.slice(start, end));
      expect(issue?.ruleId).toBe(fixture.ruleId);
    });

    it(`${fixture.ruleId} — negative case is ignored`, () => {
      expect(ruleFor(fixture.ruleId).check(makeContext(fixture.negative, fixture.locale))).toEqual(
        [],
      );
    });
  }
});

describe('spelling-consistency details', () => {
  it('UK locale flags US spellings, and US locale flags UK spellings', () => {
    const ukIssues = ukUsSpellingRule.check(makeContext('The color is nice.', 'en-GB'));
    expect(ukIssues.map((issue) => issue.original)).toEqual(['color']);
    expect(ukIssues[0]?.replacements[0]?.value).toBe('colour');

    const usIssues = ukUsSpellingRule.check(makeContext('The colour is nice.', 'en-US'));
    expect(usIssues.map((issue) => issue.original)).toEqual(['colour']);
    expect(usIssues[0]?.replacements[0]?.value).toBe('color');
  });

  it('preserves initial capitalisation when suggesting a spelling', () => {
    const issues = ukUsSpellingRule.check(makeContext('Colour is a word.', 'en-US'));
    expect(issues[0]?.original).toBe('Colour');
    expect(issues[0]?.replacements[0]?.value).toBe('Color');
  });

  it('mixed-spelling flags the later variant regardless of locale', () => {
    const ukFirst = mixedSpellingRule.check(makeContext('We use colour here but color there.'));
    expect(ukFirst.map((issue) => issue.original)).toEqual(['color']);
    expect(ukFirst[0]?.replacements[0]?.value).toBe('colour');

    const usFirst = mixedSpellingRule.check(makeContext('We use color here but colour there.'));
    expect(usFirst.map((issue) => issue.original)).toEqual(['colour']);
    expect(usFirst[0]?.replacements[0]?.value).toBe('color');
  });
});

describe('suggestion quality', () => {
  it('offers a concrete replacement for wordiness, weak verbs and nominalisation', () => {
    const cases: Array<{ ruleId: string; text: string; value: string }> = [
      { ruleId: 'redundant-phrase', text: 'past history', value: 'history' },
      { ruleId: 'wordy-phrase', text: 'in the near future', value: 'soon' },
      { ruleId: 'weak-verb', text: 'is able to', value: 'can' },
      { ruleId: 'nominalization', text: 'made a decision', value: 'decided' },
      { ruleId: 'empty-filler', text: 'Needless to say', value: '' },
    ];
    for (const item of cases) {
      const issue = ruleFor(item.ruleId).check(makeContext(item.text))[0];
      expect(issue, `${item.ruleId} produced no issue`).toBeDefined();
      expect(issue?.replacements[0]?.value).toBe(item.value);
    }
  });
});
