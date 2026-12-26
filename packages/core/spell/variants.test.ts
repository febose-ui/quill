import { describe, expect, it } from 'vitest';
import { createSpellChecker } from './index';

describe('US and UK spelling variants', () => {
  const gb = createSpellChecker('en-GB');
  const us = createSpellChecker('en-US');

  it.each([
    ['math', 'maths'],
    ['center', 'centre'],
    ['honor', 'honour'],
    ['color', 'colour'],
    ['colorful', 'colourful'],
    ['colored', 'coloured'],
    ['neighbor', 'neighbour'],
    ['jewelry', 'jewellery'],
    ['gray', 'grey'],
    ['organize', 'organise'],
    ['recognized', 'recognised'],
    ['organization', 'organisation'],
    ['apologizing', 'apologising'],
    ['fulfill', 'fulfil'],
    ['enrollment', 'enrolment'],
  ])('en-GB offers %s as %s first', (wrong, right) => {
    expect(gb.suggest(wrong)[0]).toBe(right);
  });

  it.each([
    ['maths', 'math'],
    ['centre', 'center'],
    ['honour', 'honor'],
    ['colourful', 'colorful'],
    ['organise', 'organize'],
    ['realised', 'realized'],
    ['organisation', 'organization'],
    ['jewellery', 'jewelry'],
    ['grey', 'gray'],
  ])('en-US offers %s as %s first', (wrong, right) => {
    expect(us.suggest(wrong)[0]).toBe(right);
  });

  it('keeps the capital letter', () => {
    expect(gb.suggest('Color')[0]).toBe('Colour');
    expect(gb.suggest('COLOR')[0]).toBe('COLOUR');
  });

  it('does not invent a variant for an ordinary slip', () => {
    expect(gb.suggest('teh')).not.toContain('maths');
    expect(gb.suggest('teh').length).toBeGreaterThan(0);
    expect(us.suggest('recieve')).not.toContain('organise');
  });
});
