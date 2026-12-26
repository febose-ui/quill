// Deterministic citation formatter: the offline counterpart of Grammarly's
// premium "auto-citations" (APA 7, MLA 9, Chicago 17, Harvard). No network, no
// model — the panel prefills what it knows about the current page and the
// writer fills the rest; the engine formats all four styles in one call.
//
// Scope: the three source types that cover almost everything a browser user
// cites — web page, book, journal article. Missing fields degrade gracefully
// instead of throwing.

import type {
  CitationFields,
  CitationRequest,
  CitationResponse,
  CitationResult,
  CitationSource,
  CitationStyle,
} from '../types.js';

export const CITATION_STYLES: readonly CitationStyle[] = [
  'apa',
  'mla',
  'chicago',
  'harvard',
] as const;
export const CITATION_SOURCES: readonly CitationSource[] = ['web', 'book', 'journal'] as const;

export type {
  CitationFields,
  CitationRequest,
  CitationResponse,
  CitationResult,
  CitationSource,
  CitationStyle,
};

// ------------------------------------------------------------------ helpers

type Author = { family: string; given?: string; suffix?: string };

/**
 * Parse a free-text author line. Multiple authors are separated by ";" or
 * " and "; each name is "First [Middle] Last" or "Last, First [, Suffix]".
 * A trailing "Jr."/"III" is kept as a suffix, not mistaken for a given name.
 */
const SUFFIX_RE = /^(jr|sr|ii|iii|iv|v|esq)\.?$/i;

/** An organisation is one author, written as it stands ("World Health Organization"). */
const ORGANISATION_RE =
  /\b(?:organi[sz]ation|university|universidade|institut[eo]?|association|agency|ministry|department|foundation|council|committee|commission|bank|group|nations|union|cent(?:re|er)|society|office|bureau|company|corporation|college|academy|inc|ltd|llc)\b/i;

/** Lowercase name particles belong to the family name: "Ludwig van Beethoven". */
const PARTICLE_RE =
  /^(?:van|von|der|den|de|da|do|dos|das|di|del|della|du|la|le|ten|ter|bin|ibn|al)$/;

/** Where the family name starts in "Given [Middle] [particles] Family". */
function familyStart(words: string[]): number {
  let at = words.length - 1;
  while (at > 1 && PARTICLE_RE.test(words[at - 1])) at--;
  return at;
}

export function parseAuthors(raw: string | undefined): Author[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw
    .split(';')
    .flatMap((p) => (ORGANISATION_RE.test(p) ? [p] : p.split(/\s+(?:and|&)\s+/i)))
    .map((p) => p.trim())
    .filter(Boolean);
  const authors: Author[] = [];
  for (const part of parts) {
    if (ORGANISATION_RE.test(part)) {
      authors.push({ family: part });
      continue;
    }
    if (part.includes(',')) {
      const segments = part.split(',').map((s) => s.trim());
      const second = segments[1] ?? '';
      // "John Smith, Jr." — comma introduces a suffix, not a given name.
      if (SUFFIX_RE.test(second)) {
        const words = segments[0].split(/\s+/).filter(Boolean);
        if (words.length >= 2) {
          authors.push({
            family: words[words.length - 1],
            given: words.slice(0, -1).join(' '),
            suffix: second,
          });
          continue;
        }
        if (words.length === 1) {
          authors.push({ family: words[0], suffix: second });
          continue;
        }
      }
      const family = segments[0];
      const given = second || undefined;
      const suffix = segments.slice(2).join(', ') || undefined;
      if (family)
        authors.push({ family, ...(given ? { given } : {}), ...(suffix ? { suffix } : {}) });
    } else {
      const words = part.split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;
      if (words.length === 1) {
        authors.push({ family: words[0] });
      } else {
        const at = familyStart(words);
        authors.push({ family: words.slice(at).join(' '), given: words.slice(0, at).join(' ') });
      }
    }
  }
  return authors;
}

/** "Jane Doe" -> "J. Doe"; "Doe, Jane" -> "Doe, J."; "Plato" -> "Plato". */
function initialsOf(a: Author): string {
  if (!a.given) return a.family;
  const initials = a.given
    .split(/\s+/)
    .map((g) =>
      g
        .split('-')
        .map((part) => `${part[0].toUpperCase()}.`)
        .join('-'),
    )
    .join(' ');
  return a.suffix ? `${a.family}, ${initials}, ${a.suffix}` : `${a.family}, ${initials}`;
}

/** "Doe, Jane" -> "Jane Doe"; "Plato" -> "Plato". */
function fullName(a: Author): string {
  if (!a.given) return a.family;
  return a.suffix ? `${a.given} ${a.family} ${a.suffix}` : `${a.given} ${a.family}`;
}

/** MLA/Chicago "Last, First" form. */
function lastFirst(a: Author): string {
  if (!a.given) return a.family;
  return a.suffix ? `${a.family}, ${a.given}, ${a.suffix}` : `${a.family}, ${a.given}`;
}

/** Names for the in-text reference: up to `max` family names, otherwise "Doe et al.". */
function inTextNames(authors: Author[], max: number, lastJoiner: string): string | null {
  if (authors.length === 0) return null;
  const names = authors.map((a) => a.family);
  if (names.length > max) return `${names[0]} et al.`;
  return names.length === 1
    ? names[0]
    : names.slice(0, -1).join(', ') + lastJoiner + names[names.length - 1];
}

function etAlCap(
  authors: Author[],
  cap: number,
  joiner: string,
  lastJoiner: string,
  fmt: (a: Author) => string,
): string {
  if (authors.length === 0) return '';
  if (authors.length === 1) return fmt(authors[0]);
  if (authors.length <= cap) {
    const all = authors.map(fmt);
    return all.slice(0, -1).join(joiner) + lastJoiner + all[all.length - 1];
  }
  return `${fmt(authors[0])} et al.`;
}

/** Turn "2026-11-18" (or free text) into "November 18, 2026". Best effort. */
export function longDate(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (iso) {
    const months = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    const mi = Number(iso[2]) - 1;
    if (mi >= 0 && mi < 12) return `${months[mi]} ${Number(iso[3])}, ${iso[1]}`;
  }
  return raw.trim();
}

/** Turn "2026-11-18" (or free text) into "18 Nov. 2026" (MLA's short form). */
export function mlaDate(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (iso) {
    const months = [
      'Jan.',
      'Feb.',
      'Mar.',
      'Apr.',
      'May',
      'June',
      'July',
      'Aug.',
      'Sept.',
      'Oct.',
      'Nov.',
      'Dec.',
    ];
    const mi = Number(iso[2]) - 1;
    if (mi >= 0 && mi < 12) return `${Number(iso[3])} ${months[mi]} ${iso[1]}`;
  }
  return raw.trim();
}

/** Turn "2026-11-18" (or free text) into "18 November 2026" (Harvard's full form). */
export function harvardDate(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (iso) {
    const months = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    const mi = Number(iso[2]) - 1;
    if (mi >= 0 && mi < 12) return `${Number(iso[3])} ${months[mi]} ${iso[1]}`;
  }
  return raw.trim();
}

function cleanUrl(url: string | undefined): string | null {
  if (!url || !url.trim()) return null;
  const t = url.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

function pagesMla(pages: string | undefined): string | null {
  if (!pages || !pages.trim()) return null;
  const p = pages.trim();
  return p.includes('-') || p.includes('–') ? `pp. ${p.replace(/-/g, '–')}` : `p. ${p}`;
}

function pagesChicago(pages: string | undefined): string | null {
  if (!pages || !pages.trim()) return null;
  return pages.trim().replace(/-/g, '–');
}

// ------------------------------------------------------------------ styles

/**
 * Final punctuation cleanup for assembled entries: no double periods after
 * initials ("Chen, M.. (2025)"), no comma-period collisions, single spaces.
 */
function tidy(s: string): string {
  // An ellipsis (". . .", APA's 21-author rule) is not a doubled period.
  const ELLIPSIS = '\u0000';
  return s
    .replace(/\. \. \./g, ELLIPSIS)
    .replace(/\s+/g, ' ')
    .replace(/\s*\.\s*\./g, '.')
    .replace(/,\s*\./g, '.')
    .replace(/,\s*,/g, ',')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(new RegExp(ELLIPSIS, 'g'), '. . .')
    .trim();
}

/** MLA author list: only the first author is inverted ("Doe, Jane, and John Smith"). */
function mlaAuthors(authors: Author[]): string {
  if (authors.length === 0) return '';
  if (authors.length === 1) return lastFirst(authors[0]);
  if (authors.length === 2) return `${lastFirst(authors[0])}, and ${fullName(authors[1])}`;
  return `${lastFirst(authors[0])}, et al.`;
}

function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** Normalize an edition value to "1st ed." / "2nd ed." form ("2" becomes "2nd ed."). */
function editionLabel(raw: string | undefined): string | null {
  const ed = raw?.trim();
  if (!ed) return null;
  const bare = ed.replace(/\s*ed\.?$/i, '').trim();
  const label = /^\d+$/.test(bare) ? ordinal(Number(bare)) : bare;
  return `${label} ed.`;
}

/** The year inside a value that may be a full ISO date ("2024-03-05" -> "2024"). */
function yearOnly(raw: string | undefined): string | undefined {
  const t = raw?.trim();
  if (!t) return undefined;
  return /^\d{4}-\d{2}(?:-\d{2})?$/.test(t) ? t.slice(0, 4) : t;
}

/** APA date in parentheses: "2024-03-05" -> "2024, March 5"; "2024-03" -> "2024, March". */
function apaDate(raw: string | undefined): string | undefined {
  const t = raw?.trim();
  if (!t) return undefined;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(t);
  if (!m) return t;
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  const month = months[Number(m[2]) - 1];
  if (!month) return t;
  return m[3] ? `${m[1]}, ${month} ${Number(m[3])}` : `${m[1]}, ${month}`;
}

function apaCitation(req: CitationRequest, authors: Author[]): CitationResult {
  const f = req.fields;
  const title = f.title?.trim() ?? 'Untitled';
  // APA 7: up to 20 authors are listed; from 21, name the first 19, an ellipsis, and the last.
  const authorList =
    authors.length > 20
      ? `${authors.slice(0, 19).map(initialsOf).join(', ')}, . . . ${initialsOf(authors[authors.length - 1])}`
      : etAlCap(authors, 20, ', ', ', & ', initialsOf);
  const head = authorList || title;
  const year = (f.year || 'n.d.').trim();
  const yearShort = yearOnly(year) ?? year;
  const datePart = `(${apaDate(year) ?? year}).`;

  let source: string;
  /** Follows the title: "Silent Spring (2nd ed.). Houghton Mifflin." */
  let edition = '';
  if (req.source === 'web') {
    const url = cleanUrl(f.url);
    source = [f.container?.trim(), url]
      .filter(Boolean)
      .map((p) => (p === url ? p : `${p}.`))
      .join(' ');
  } else if (req.source === 'book') {
    const ed = editionLabel(f.edition);
    edition = ed ? ` (${ed})` : '';
    source = f.container?.trim() ? `${f.container.trim()}.` : '';
  } else {
    const vol = f.volume?.trim();
    const iss = f.issue?.trim();
    const vi = vol ? (iss ? `${vol}(${iss})` : vol) : '';
    let container = f.container?.trim() ? `${f.container.trim()}${vi ? `, ${vi}` : ''}` : vi;
    const pages = f.pages?.trim().replace(/-/g, '–');
    if (pages) container = container ? `${container}, ${pages}` : pages;
    if (container) container = `${container}.`;
    const rawDoi = f.doi?.trim();
    const doi = rawDoi
      ? rawDoi.startsWith('https://')
        ? rawDoi
        : `https://doi.org/${rawDoi.replace(/^https?:\/\/doi\.org\//i, '')}`
      : null;
    source = [container, doi].filter(Boolean).join(' ');
  }

  // No author: the title leads the entry and takes the edition before the
  // date, so neither the title nor the edition is repeated or dropped.
  const bibliography = tidy(
    authorList
      ? `${authorList}. ${datePart} ${title}${edition}. ${source}`
      : `${head}${edition}. ${datePart} ${source}`,
  );

  const family = inTextNames(authors, 2, ' & ');
  const inText = family ? `(${family}, ${yearShort})` : `("${title.slice(0, 40)}", ${yearShort})`;
  return { style: 'apa', bibliography, inText };
}

function mlaCitation(req: CitationRequest, authors: Author[]): CitationResult {
  const f = req.fields;
  const title = f.title?.trim() ?? 'Untitled';
  const head = mlaAuthors(authors) || title;
  let tail: string;

  if (req.source === 'web') {
    const date = mlaDate(f.year) ?? mlaDate(f.accessed);
    const url = cleanUrl(f.url);
    tail = [f.container?.trim(), date, url].filter(Boolean).join(', ');
  } else if (req.source === 'book') {
    tail = [editionLabel(f.edition), f.container?.trim(), f.year?.trim()]
      .filter(Boolean)
      .join(', ');
  } else {
    const vol = f.volume?.trim() ? `vol. ${f.volume.trim()}` : '';
    const no = f.issue?.trim() ? `no. ${f.issue.trim()}` : '';
    const pp = pagesMla(f.pages);
    tail = [f.container?.trim(), vol, no, f.year?.trim(), pp].filter(Boolean).join(', ');
  }

  const quoted = req.source === 'book' ? `${title}.` : `"${title}."`;
  const titlePart = head === title ? '' : quoted;
  let bibliography = tidy(`${head}. ${titlePart} ${tail}`);
  // MLA entries end with a period (or the URL, which is left bare per MLA 9).
  if (!/[.?!"]$/.test(bibliography) && !cleanUrl(f.url)) bibliography += '.';
  const family = inTextNames(authors, 2, ' and ');
  const pageRef =
    req.source === 'journal' && f.pages?.trim() ? ` ${f.pages.trim().replace(/-/g, '–')}` : '';
  const inText = family ? `(${family}${pageRef})` : `("${title.slice(0, 40)}")`;
  return { style: 'mla', bibliography, inText };
}

function chicagoCitation(req: CitationRequest, authors: Author[]): CitationResult {
  const f = req.fields;
  const title = f.title?.trim() ?? 'Untitled';
  // Only the first name is inverted: "Doe, Jane, and John Smith".
  const names = authors.map((a, i) => (i === 0 ? lastFirst(a) : fullName(a)));
  const head =
    (names.length > 10
      ? `${names.slice(0, 7).join(', ')}, et al.`
      : names.length > 1
        ? `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
        : names[0]) || title;
  let tail: string;

  if (req.source === 'web') {
    const long = longDate(f.accessed);
    const accessed = long ? `Accessed ${long}.` : '';
    const url = cleanUrl(f.url);
    const published = [f.container?.trim(), longDate(f.year)].filter(Boolean).join(', ');
    tail = [published ? `${published}.` : '', accessed, url].filter(Boolean).join(' ');
  } else if (req.source === 'book') {
    const ed = editionLabel(f.edition);
    const pubYear = [f.container?.trim(), f.year?.trim()].filter(Boolean).join(', ');
    tail = [ed, pubYear].filter(Boolean).join(' ');
  } else {
    const vol = f.volume?.trim() ?? '';
    const no = f.issue?.trim() ? `, no. ${f.issue.trim()}` : '';
    const yr = f.year?.trim() ? ` (${f.year.trim()})` : '';
    const pages = pagesChicago(f.pages);
    const head2 = f.container?.trim()
      ? `${f.container.trim()}${vol ? ` ${vol}` : ''}${no}${yr}`
      : `${vol}${no}${yr}`.trim();
    tail = [head2, pages ? `: ${pages}.` : yr ? '.' : ''].filter(Boolean).join('');
  }

  const quoted = req.source === 'book' ? `${title}.` : `"${title}."`;
  const titlePart = head === title ? '' : quoted;
  let bibliography = tidy(`${head}. ${titlePart} ${tail}`);
  // Chicago bibliography entries end with a period; URLs stay bare.
  if (!/[.?!"]$/.test(bibliography) && !cleanUrl(f.url)) bibliography += '.';
  const family = inTextNames(authors, 3, authors.length === 2 ? ' and ' : ', and ');
  const pageRef =
    req.source === 'journal' && f.pages?.trim() ? `, ${f.pages.trim().replace(/-/g, '–')}` : '';
  const yr = yearOnly(f.year) || 'n.d.';
  const inText = family ? `(${family} ${yr}${pageRef})` : `("${title.slice(0, 40)}" ${yr})`;
  return { style: 'chicago', bibliography, inText };
}

/**
 * Harvard (author–date, Cite-them-right form): every author inverted, year in
 * parentheses after the author list, "edn." editions, "Available at:" web
 * entries with a full "(Accessed: d Month yyyy)" date, single-quoted article
 * titles and 4+ author lists collapsed to "Family, I. et al.".
 */
function harvardCitation(req: CitationRequest, authors: Author[]): CitationResult {
  const f = req.fields;
  const title = f.title?.trim() ?? 'Untitled';
  const year = (yearOnly(f.year) || 'n.d.').trim();

  let body: string;
  if (req.source === 'web') {
    const url = cleanUrl(f.url);
    const accessed = harvardDate(f.accessed);
    body = [
      f.container?.trim() ? `${f.container.trim()}.` : '',
      url ? `Available at: ${url}` : '',
      accessed ? `(Accessed: ${accessed}).` : '',
    ]
      .filter(Boolean)
      .join(' ');
  } else if (req.source === 'book') {
    const ed = editionLabel(f.edition)?.replace(/ed\.$/, 'edn.');
    body = [ed, f.container?.trim()].filter(Boolean).join(' ');
  } else {
    const vol = f.volume?.trim();
    const iss = f.issue?.trim();
    const vi = vol ? (iss ? `${vol}(${iss})` : vol) : iss ? `(${iss})` : '';
    const journal = f.container?.trim();
    const pages = f.pages?.trim() ? `pp. ${f.pages.trim().replace(/-/g, '–')}` : '';
    const rawDoi = f.doi?.trim();
    const doi = rawDoi ? `doi: ${rawDoi.replace(/^https?:\/\/doi\.org\//i, '')}` : '';
    const lead = [[journal, vi].filter(Boolean).join(', '), pages].filter(Boolean).join(', ');
    // Cite-them-right: pages end the entry's run-in part; the doi follows a period.
    body = doi ? (lead ? `${lead}. ${doi}` : doi) : lead;
  }

  // With authors the list leads and the year follows it; without authors the
  // title leads and the year follows the title instead.
  let bibliography: string;
  if (authors.length > 0) {
    const head = etAlCap(authors, 3, ', ', ' and ', initialsOf);
    const titlePart = req.source === 'journal' ? `'${title}',` : `${title}.`;
    bibliography = tidy(`${head} (${year}) ${titlePart} ${body}`);
  } else {
    bibliography = tidy(`${title} (${year}). ${body}`);
  }
  // Entries end with a period; URLs and "(Accessed: ...)." already do.
  if (!/[.?!"]$/.test(bibliography) && !cleanUrl(f.url)) bibliography += '.';

  const family = inTextNames(authors, 3, ' and ');
  const pageRef =
    req.source === 'journal' && f.pages?.trim() ? `, pp. ${f.pages.trim().replace(/-/g, '–')}` : '';
  const inText = family ? `(${family}, ${year}${pageRef})` : `('${title.slice(0, 40)}', ${year})`;
  return { style: 'harvard', bibliography, inText };
}

// ------------------------------------------------------------------ entry point

export function formatCitation(req: CitationRequest): CitationResponse {
  const authors = parseAuthors(req.fields.authors);
  const styles = req.styles?.length ? req.styles : CITATION_STYLES;
  const notes: string[] = [];
  if (!req.fields.title?.trim()) notes.push('No title given — check the entry before pasting.');
  if (authors.length === 0) notes.push('No authors given — the title leads the entry.');
  if (req.source === 'web' && !cleanUrl(req.fields.url)) notes.push('No URL given.');
  if (req.source === 'journal' && !req.fields.container?.trim())
    notes.push('No journal name given.');

  const citations = styles.map((style) => {
    if (style === 'apa') return apaCitation(req, authors);
    if (style === 'mla') return mlaCitation(req, authors);
    if (style === 'chicago') return chicagoCitation(req, authors);
    return harvardCitation(req, authors);
  });
  return { citations, notes };
}
