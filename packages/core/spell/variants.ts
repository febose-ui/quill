/**
 * Common spelling differences between American and British English, so an
 * offline suggestion offers the variant the writer chose ("math" in en-GB is
 * "maths", "center" is "centre") instead of a near-lookalike from the speller
 * ("bath", "enter"). The table is only consulted for a word the active
 * dictionary does not accept.
 */
import type { Locale } from '@quill/core';

/** American first, British second. */
const PAIRS: ReadonlyArray<[string, string]> = [
  ['color', 'colour'],
  ['favor', 'favour'],
  ['honor', 'honour'],
  ['labor', 'labour'],
  ['neighbor', 'neighbour'],
  ['behavior', 'behaviour'],
  ['flavor', 'flavour'],
  ['humor', 'humour'],
  ['rumor', 'rumour'],
  ['savior', 'saviour'],
  ['harbor', 'harbour'],
  ['armor', 'armour'],
  ['vapor', 'vapour'],
  ['odor', 'odour'],
  ['endeavor', 'endeavour'],
  ['splendor', 'splendour'],
  ['vigor', 'vigour'],
  ['glamor', 'glamour'],
  ['tumor', 'tumour'],
  ['valor', 'valour'],
  ['center', 'centre'],
  ['theater', 'theatre'],
  ['meter', 'metre'],
  ['liter', 'litre'],
  ['fiber', 'fibre'],
  ['somber', 'sombre'],
  ['specter', 'spectre'],
  ['caliber', 'calibre'],
  ['saber', 'sabre'],
  ['scepter', 'sceptre'],
  ['meager', 'meagre'],
  ['luster', 'lustre'],
  ['defense', 'defence'],
  ['offense', 'offence'],
  ['pretense', 'pretence'],
  ['traveled', 'travelled'],
  ['traveling', 'travelling'],
  ['canceled', 'cancelled'],
  ['canceling', 'cancelling'],
  ['modeled', 'modelled'],
  ['modeling', 'modelling'],
  ['labeled', 'labelled'],
  ['labeling', 'labelling'],
  ['fulfill', 'fulfil'],
  ['enroll', 'enrol'],
  ['skillful', 'skilful'],
  ['willful', 'wilful'],
  ['counselor', 'counsellor'],
  ['jewelry', 'jewellery'],
  ['math', 'maths'],
  ['gray', 'grey'],
  ['aluminum', 'aluminium'],
  ['mustache', 'moustache'],
  ['pajamas', 'pyjamas'],
  ['mold', 'mould'],
  ['smolder', 'smoulder'],
  ['plow', 'plough'],
  ['catalog', 'catalogue'],
  ['dialog', 'dialogue'],
  ['analog', 'analogue'],
  ['maneuver', 'manoeuvre'],
  // Stems that take endings regularly.
  ['fueled', 'fuelled'],
  ['fueling', 'fuelling'],
  ['leveled', 'levelled'],
  ['leveling', 'levelling'],
  ['signaled', 'signalled'],
  ['signaling', 'signalling'],
  ['marveled', 'marvelled'],
  ['tunneled', 'tunnelled'],
  ['totaled', 'totalled'],
  ['fulfillment', 'fulfilment'],
  ['enrollment', 'enrolment'],
  ['installment', 'instalment'],
];

/** Endings where both spellings are ordinary words. */
const SUFFIXES = ['s', 'ed', 'ing', 'ful', 'less', 'ly', 'able', 'er', 'ers', 'ment', 'ments'];

function buildTable(): Map<string, { us: string; gb: string }> {
  const table = new Map<string, { us: string; gb: string }>();
  const add = (us: string, gb: string) => {
    if (!table.has(us)) table.set(us, { us, gb });
    if (!table.has(gb)) table.set(gb, { us, gb });
  };
  for (const [us, gb] of PAIRS) {
    add(us, gb);
    for (const suffix of SUFFIXES) add(us + suffix, gb + suffix);
  }
  return table;
}

const VARIANTS = buildTable();

function matchCase(source: string, target: string): string {
  if (source.length > 1 && source === source.toUpperCase()) return target.toUpperCase();
  if (/^\p{Lu}/u.test(source)) return target.charAt(0).toUpperCase() + target.slice(1);
  return target;
}

/**
 * The spelling the writer's language prefers, when the word is a known
 * US/UK variant (or a regular -ise/-ize form the dictionary accepts). Null
 * when there is nothing better than the dictionary's own suggestions.
 */
export function variantSuggestion(
  word: string,
  locale: Locale,
  accepts: (candidate: string) => boolean,
): string | null {
  const lower = word.toLowerCase();
  const pair = VARIANTS.get(lower);
  if (pair) {
    const preferred = locale === 'en-GB' ? pair.gb : pair.us;
    return preferred === lower ? null : matchCase(word, preferred);
  }
  const ends: ReadonlyArray<readonly [string, string]> =
    locale === 'en-GB'
      ? [
          ['ize', 'ise'],
          ['izes', 'ises'],
          ['ized', 'ised'],
          ['izing', 'ising'],
          ['ization', 'isation'],
          ['izations', 'isations'],
          ['izable', 'isable'],
          ['izer', 'iser'],
          ['izers', 'isers'],
        ]
      : [
          ['ise', 'ize'],
          ['ises', 'izes'],
          ['ised', 'ized'],
          ['ising', 'izing'],
          ['isation', 'ization'],
          ['isations', 'izations'],
          ['isable', 'izable'],
          ['iser', 'izer'],
          ['isers', 'izers'],
        ];
  for (const [ending, replacement] of ends) {
    if (lower.endsWith(ending)) {
      const candidate = lower.slice(0, lower.length - ending.length) + replacement;
      if (accepts(candidate)) return matchCase(word, candidate);
      break;
    }
  }
  return null;
}
