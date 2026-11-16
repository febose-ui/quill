import { describe, expect, it } from 'vitest';
import type { CheckContext, Rule } from '@quill/core';
import {
  allRules,
  capitalizationRules,
  grammarRules,
  punctuationRules,
  styleRules,
} from '@quill/core/grammar/rules';

function makeContext(text: string): CheckContext {
  return {
    text,
    locale: 'en-GB',
    personalDictionary: {
      has: () => false,
      add: () => undefined,
      remove: () => undefined,
      words: () => [],
    },
  };
}

const byId = new Map<string, Rule>(allRules.map((rule) => [rule.id, rule]));

function ruleFor(id: string): Rule {
  const rule = byId.get(id);
  if (rule === undefined) {
    throw new Error(`No rule with id "${id}" was exported.`);
  }
  return rule;
}

interface Fixture {
  ruleId: string;
  positive: string;
  /** The exact substring the rule is expected to underline. */
  original: string;
  negative: string;
}

const longSentence = `${Array.from({ length: 35 }, (_, i) => `word${i + 1}`).join(' ')}.`;

const fixtures: Fixture[] = [
  {
    ruleId: 'repeated-word',
    positive: 'We went to the the store.',
    original: 'the the',
    negative: 'We went to the store.',
  },
  {
    ruleId: 'could-have',
    positive: 'I could of gone.',
    original: 'could of',
    negative: 'I could have gone.',
  },
  {
    ruleId: 'double-negative',
    positive: "I don't have no money.",
    original: "don't have no",
    negative: "I don't have any money.",
  },
  {
    ruleId: 'its-apostrophe',
    positive: "The its' handle is broken.",
    original: "its'",
    negative: 'The its handle is broken.',
  },
  {
    ruleId: 'their-there-theyre',
    positive: 'Their is a problem.',
    original: 'Their',
    negative: 'There is a problem.',
  },
  {
    ruleId: 'your-youre',
    positive: 'Your welcome.',
    original: 'Your',
    negative: "You're welcome.",
  },
  {
    ruleId: 'to-too',
    positive: 'It is to much.',
    original: 'to',
    negative: 'It is too much.',
  },
  {
    ruleId: 'affect-effect',
    positive: 'This will effect the result.',
    original: 'will effect',
    negative: 'This will affect the result.',
  },
  {
    ruleId: 'a-lot',
    positive: 'I have alot of friends.',
    original: 'alot',
    negative: 'I have a lot of friends.',
  },
  {
    ruleId: 'irregardless',
    positive: 'Irregardless, we won.',
    original: 'Irregardless',
    negative: 'Regardless, we won.',
  },
  {
    ruleId: 'double-comparative',
    positive: 'This is more better than that.',
    original: 'more better',
    negative: 'This is better than that.',
  },
  {
    ruleId: 'fewer-less',
    positive: 'There are less people here.',
    original: 'less people',
    negative: 'There are fewer people here.',
  },
  {
    ruleId: 'subject-verb-agreement',
    positive: "He don't like it.",
    original: "He don't",
    negative: "He doesn't like it.",
  },
  {
    ruleId: 'then-than',
    positive: 'It is more then enough.',
    original: 'more then',
    negative: 'It is more than enough.',
  },
  {
    ruleId: 'advice-advise',
    positive: 'I advice you to go.',
    original: 'advice',
    negative: 'I advise you to go.',
  },
  {
    ruleId: 'passive-voice',
    positive: 'The report was written yesterday.',
    original: 'was written',
    negative: 'The author wrote the report.',
  },
  {
    ruleId: 'long-sentence',
    positive: longSentence,
    original: longSentence,
    negative: 'It works well.',
  },
  {
    ruleId: 'weak-intensifier',
    positive: 'This is very good.',
    original: 'very',
    negative: 'This is good.',
  },
  {
    ruleId: 'filler-words',
    positive: 'It is, basically, fine.',
    original: 'basically',
    negative: 'It is fine.',
  },
  {
    ruleId: 'vague-words',
    positive: 'I bought some stuff.',
    original: 'stuff',
    negative: 'I bought some groceries.',
  },
  {
    ruleId: 'wordiness',
    positive: 'In order to win, we must try.',
    original: 'In order to',
    negative: 'To win, we must try.',
  },
  {
    ruleId: 'hedging',
    positive: 'I think it works.',
    original: 'I think',
    negative: 'It works.',
  },
  {
    ruleId: 'cliche',
    positive: 'At the end of the day, we won.',
    original: 'At the end of the day',
    negative: 'In the end, we won.',
  },
  {
    ruleId: 'double-space',
    positive: 'Hello  world.',
    original: '  ',
    negative: 'Hello world.',
  },
  {
    ruleId: 'space-before-punctuation',
    positive: 'Hello , world.',
    original: ' ,',
    negative: 'Hello, world.',
  },
  {
    ruleId: 'missing-space-after-punctuation',
    positive: 'Hello,world.',
    original: ',',
    negative: 'Hello, world.',
  },
  {
    ruleId: 'double-punctuation',
    positive: 'Really!!',
    original: '!!',
    negative: 'Really!',
  },
  {
    ruleId: 'spaced-dash',
    positive: 'word - word',
    original: ' - ',
    negative: 'word-word',
  },
  {
    ruleId: 'sentence-start-lowercase',
    positive: 'hello world.',
    original: 'h',
    negative: 'Hello world.',
  },
  {
    ruleId: 'i-pronoun',
    positive: 'i went home.',
    original: 'i',
    negative: 'I went home.',
  },
  {
    ruleId: 'all-caps-word',
    positive: 'This is IMPORTANT.',
    original: 'IMPORTANT',
    negative: 'This is important.',
  },
];

describe('rule registry', () => {
  it('exports at least 25 distinct rules with stable lowercase-hyphenated IDs', () => {
    expect(allRules.length).toBeGreaterThanOrEqual(25);
    const ids = allRules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it('groups partition allRules without overlap', () => {
    const grouped = [...grammarRules, ...styleRules, ...punctuationRules, ...capitalizationRules];
    expect(grouped).toHaveLength(allRules.length);
    expect(new Set(grouped.map((rule) => rule.id))).toEqual(
      new Set(allRules.map((rule) => rule.id)),
    );
  });

  it('has a positive-and-negative fixture for every exported rule', () => {
    const fixtureIds = fixtures.map((fixture) => fixture.ruleId);
    expect(new Set(fixtureIds).size).toBe(fixtures.length);
    expect(new Set(fixtureIds)).toEqual(new Set(allRules.map((rule) => rule.id)));
  });

  it('every issue slices the source text at its offsets', () => {
    const sample =
      'Hello  world. This is is very IMPORTANT.\nTheir is a problem. i went there & said "hi"!!';
    for (const rule of allRules) {
      for (const issue of rule.check(makeContext(sample))) {
        expect(issue.start).toBeGreaterThanOrEqual(0);
        expect(issue.end).toBeLessThanOrEqual(sample.length);
        expect(issue.start).toBeLessThanOrEqual(issue.end);
        expect(issue.original).toBe(sample.slice(issue.start, issue.end));
      }
    }
  });

  it('rules never throw on empty or unusual input', () => {
    for (const text of ['', '   ', '\n\t', '...!!!???', 'a'.repeat(500)]) {
      for (const rule of allRules) {
        expect(() => rule.check(makeContext(text))).not.toThrow();
      }
    }
  });
});

describe('individual rules', () => {
  for (const fixture of fixtures) {
    it(`${fixture.ruleId} — positive case has exact offsets`, () => {
      const rule = ruleFor(fixture.ruleId);
      const start = fixture.positive.indexOf(fixture.original);
      expect(start).toBeGreaterThanOrEqual(0);
      const end = start + fixture.original.length;

      const issues = rule.check(makeContext(fixture.positive));
      const issue = issues.find((candidate) => candidate.start === start && candidate.end === end);
      expect(issue, `issues were ${JSON.stringify(issues)}`).toBeDefined();
      expect(issue?.original).toBe(fixture.original);
      expect(issue?.original).toBe(fixture.positive.slice(start, end));
      expect(issue?.ruleId).toBe(fixture.ruleId);
    });

    it(`${fixture.ruleId} — negative case is ignored`, () => {
      expect(ruleFor(fixture.ruleId).check(makeContext(fixture.negative))).toEqual([]);
    });
  }
});

describe('bug regressions', () => {
  it('its-apostrophe ignores the quoted word \'its\' but still flags the possessive', () => {
    const rule = ruleFor('its-apostrophe');
    expect(rule.check(makeContext("The word 'its' is possessive."))).toEqual([]);
    expect(rule.check(makeContext('The "its" here.'))).toEqual([]);
    expect(rule.check(makeContext("The its' handle is broken."))).toHaveLength(1);
  });

  it('i-pronoun does not flag the i in i.e.', () => {
    const rule = ruleFor('i-pronoun');
    expect(rule.check(makeContext('i.e. this is fine'))).toEqual([]);
    expect(rule.check(makeContext('See i.e. this example'))).toEqual([]);
    expect(rule.check(makeContext('i went home.'))).toHaveLength(1);
  });

  it('sentence-start-lowercase ignores i.e. / e.g. abbreviations', () => {
    const rule = ruleFor('sentence-start-lowercase');
    expect(rule.check(makeContext('i.e. this is fine'))).toEqual([]);
    expect(rule.check(makeContext('See i.e. this example'))).toEqual([]);
    expect(rule.check(makeContext('Use e.g. this one'))).toEqual([]);
    expect(rule.check(makeContext('hello world.'))).toHaveLength(1);
  });

  it('repeated-word covers the whole run and ignores line wraps', () => {
    const rule = ruleFor('repeated-word');

    const run = rule.check(makeContext('the the the'));
    expect(run).toHaveLength(1);
    expect(run[0]?.original).toBe('the the the');
    expect(run[0]?.replacements).toEqual([{ value: 'the', label: 'the' }]);

    expect(rule.check(makeContext('hello\nhello'))).toEqual([]);
    expect(rule.check(makeContext('We went to the the store.'))).toHaveLength(1);
  });
});
