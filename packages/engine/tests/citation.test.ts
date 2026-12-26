import { describe, expect, it } from 'vitest';
import {
  CITATION_STYLES,
  formatCitation,
  longDate,
  mlaDate,
  parseAuthors,
} from '../src/citation/index.js';
import type { CitationRequest } from '../src/types.js';

describe('parseAuthors', () => {
  it('parses plain given-first names', () => {
    expect(parseAuthors('Jane Doe')).toEqual([{ family: 'Doe', given: 'Jane' }]);
  });

  it('splits multiple authors on ; and and', () => {
    const a = parseAuthors('Jane Doe and John Smith, Jr.');
    expect(a).toHaveLength(2);
    expect(a[0]).toEqual({ family: 'Doe', given: 'Jane' });
    expect(a[1]).toEqual({ family: 'Smith', given: 'John', suffix: 'Jr.' });
  });

  it('parses last-comma-first single names', () => {
    expect(parseAuthors('Doe, Jane')).toEqual([{ family: 'Doe', given: 'Jane' }]);
  });

  it('keeps a single-token family name', () => {
    expect(parseAuthors('Plato')).toEqual([{ family: 'Plato' }]);
  });

  it('returns [] for empty input', () => {
    expect(parseAuthors(undefined)).toEqual([]);
    expect(parseAuthors('   ')).toEqual([]);
  });
});

describe('date helpers', () => {
  it("longDate renders ISO dates as 'November 18, 2026'", () => {
    expect(longDate('2026-11-18')).toBe('November 18, 2026');
    expect(longDate('early May 2024')).toBe('early May 2024');
    expect(longDate(undefined)).toBeNull();
  });

  it("mlaDate renders ISO dates as '18 Nov. 2026'", () => {
    expect(mlaDate('2026-11-18')).toBe('18 Nov. 2026');
    expect(mlaDate(undefined)).toBeNull();
  });
});

describe('formatCitation', () => {
  const web: CitationRequest = {
    source: 'web',
    fields: {
      authors: 'Jane Doe; John Smith',
      title: 'How Bees Navigate',
      container: 'Nature Notes',
      year: '2026',
      url: 'https://naturenotes.example/bees',
      accessed: '2026-11-18',
    },
  };

  it('formats all four styles by default', () => {
    const r = formatCitation(web);
    expect(r.citations.map((c) => c.style)).toEqual([...CITATION_STYLES]);
    expect(r.notes).toEqual([]);
  });

  it('APA web entry uses initials, year in parens and the URL', () => {
    const apa = formatCitation(web).citations[0];
    expect(apa.bibliography).toContain('Doe, J., & Smith, J.');
    expect(apa.bibliography).toContain('(2026)');
    expect(apa.bibliography).toContain('How Bees Navigate.');
    expect(apa.bibliography).toContain('Nature Notes.');
    expect(apa.bibliography).toContain('https://naturenotes.example/bees');
    expect(apa.inText).toBe('(Doe & Smith, 2026)');
  });

  it('MLA web entry quotes the title and shows the publication year', () => {
    const mla = formatCitation(web).citations[1];
    expect(mla.bibliography).toContain(`Doe, Jane, and John Smith.`);
    expect(mla.bibliography).toContain(`"How Bees Navigate."`);
    expect(mla.bibliography).toContain('Nature Notes, 2026, https://naturenotes.example/bees');
    expect(mla.inText).toBe('(Doe and Smith)');
  });

  it('MLA falls back to the accessed date when no year is given', () => {
    const r = formatCitation({
      source: 'web',
      fields: {
        authors: 'Jane Doe',
        title: 'Late Edits',
        container: 'Nature Notes',
        accessed: '2026-11-18',
        url: 'https://naturenotes.example/late',
      },
    });
    expect(r.citations[1].bibliography).toContain(
      'Nature Notes, 18 Nov. 2026, https://naturenotes.example/late',
    );
  });

  it('Chicago web entry carries the accessed date', () => {
    const chicago = formatCitation(web).citations[2];
    expect(chicago.bibliography).toContain('Accessed November 18, 2026.');
    expect(chicago.bibliography).toContain('https://naturenotes.example/bees');
  });

  it('formats a journal article with volume, issue, pages and DOI', () => {
    const r = formatCitation({
      source: 'journal',
      fields: {
        authors: 'Maria Chen',
        title: 'Sleep and Memory',
        container: 'Journal of Neuroscience',
        year: '2025',
        volume: '45',
        issue: '3',
        pages: '120-135',
        doi: '10.1234/jneuro.2025.0453',
      },
    });
    const apa = r.citations[0];
    expect(apa.bibliography).toContain('Chen, M.');
    expect(apa.bibliography).toContain('Journal of Neuroscience, 45(3), 120–135.');
    expect(apa.bibliography).toContain('https://doi.org/10.1234/jneuro.2025.0453');
    expect(apa.inText).toBe('(Chen, 2025)');
    const mla = r.citations[1];
    expect(mla.bibliography).toContain('vol. 45, no. 3, 2025, pp. 120–135');
    expect(mla.inText).toBe('(Chen 120–135)');
    const chicago = r.citations[2];
    expect(chicago.bibliography).toContain('Journal of Neuroscience 45, no. 3 (2025): 120–135.');
  });

  it('formats a book with edition and publisher', () => {
    const r = formatCitation({
      source: 'book',
      fields: {
        authors: 'Rachel Carson',
        title: 'Silent Spring',
        container: 'Houghton Mifflin',
        year: '1962',
        edition: '1st',
      },
    });
    const apa = r.citations[0];
    expect(apa.bibliography).toContain(
      'Carson, R. (1962). Silent Spring (1st ed.). Houghton Mifflin.',
    );
    const mla = r.citations[1];
    expect(mla.bibliography).toContain(
      'Carson, Rachel. Silent Spring. 1st ed., Houghton Mifflin, 1962',
    );
    const chicago = r.citations[2];
    expect(chicago.bibliography).toContain('1st ed.');
  });

  it('degrades gracefully with no authors and no title', () => {
    const r = formatCitation({
      source: 'web',
      fields: { url: 'example.com/x' },
    });
    expect(r.notes.join(' ')).toContain('No title given');
    expect(r.notes.join(' ')).toContain('No authors given');
    expect(r.citations[0].inText).toContain('Untitled');
    // Bare hostnames become https URLs.
    expect(r.citations[0].bibliography).toContain('https://example.com/x');
  });

  it('respects a requested subset of styles', () => {
    const r = formatCitation({ ...web, styles: ['mla'] });
    expect(r.citations).toHaveLength(1);
    expect(r.citations[0].style).toBe('mla');
  });

  it('Harvard inverts every author and brackets the year', () => {
    const harvard = formatCitation(web).citations[3];
    expect(harvard.bibliography).toContain('Doe, J. and Smith, J. (2026) How Bees Navigate.');
    expect(harvard.bibliography).toContain('Nature Notes.');
    expect(harvard.bibliography).toContain('Available at: https://naturenotes.example/bees');
    expect(harvard.bibliography).toContain('(Accessed: 18 November 2026).');
    expect(harvard.inText).toBe('(Doe and Smith, 2026)');
  });

  it('Harvard collapses four or more authors to et al. in both parts', () => {
    const r = formatCitation({
      source: 'web',
      fields: {
        authors: 'Jane Doe; John Smith; Ann Brown; Tom Gray',
        title: 'Team Writing',
        year: '2024',
        url: 'https://example.com/team',
      },
    });
    const harvard = r.citations[3];
    expect(harvard.bibliography).toContain('Doe, J. et al. (2024) Team Writing.');
    expect(harvard.inText).toBe('(Doe et al., 2024)');
  });

  it('Harvard journal entry quotes the title and carries pages and DOI', () => {
    const harvard = formatCitation({
      source: 'journal',
      fields: {
        authors: 'Maria Chen',
        title: 'Sleep and Memory',
        container: 'Journal of Neuroscience',
        year: '2025',
        volume: '45',
        issue: '3',
        pages: '120-135',
        doi: 'https://doi.org/10.1234/jneuro.2025.0453',
      },
    }).citations[3];
    expect(harvard.bibliography).toBe(
      "Chen, M. (2025) 'Sleep and Memory', Journal of Neuroscience, 45(3), pp. 120–135. doi: 10.1234/jneuro.2025.0453.",
    );
    expect(harvard.inText).toBe('(Chen, 2025, pp. 120–135)');
  });

  it('Harvard book entry uses edn. and the publisher', () => {
    const harvard = formatCitation({
      source: 'book',
      fields: {
        authors: 'Rachel Carson',
        title: 'Silent Spring',
        container: 'Houghton Mifflin',
        year: '1962',
        edition: '1st',
      },
    }).citations[3];
    expect(harvard.bibliography).toBe(
      'Carson, R. (1962) Silent Spring. 1st edn. Houghton Mifflin.',
    );
  });

  it('Harvard moves the year behind the title when no authors are given', () => {
    const harvard = formatCitation({
      source: 'web',
      fields: { title: 'Anonymous Notes', year: '2021', url: 'https://example.com/anon' },
    }).citations[3];
    expect(harvard.bibliography).toContain('Anonymous Notes (2021).');
    expect(harvard.inText).toBe("('Anonymous Notes', 2021)");
  });

  it('never throws on sparse fields', () => {
    expect(() => formatCitation({ source: 'book', fields: {} })).not.toThrow();
    expect(() => formatCitation({ source: 'journal', fields: { authors: 'x' } })).not.toThrow();
  });
});

describe('author names', () => {
  const cite = (authors: string) =>
    Object.fromEntries(
      formatCitation({
        source: 'book',
        fields: { authors, title: 'A Study', container: 'Press', year: '2020' },
      }).citations.map((c) => [c.style, c]),
    );

  it.each(['World Health Organization', 'Food and Agriculture Organization'])(
    'keeps %s whole',
    (name) => {
      expect(parseAuthors(name)).toEqual([{ family: name }]);
      expect(cite(name).apa).toMatchObject({
        bibliography: `${name}. (2020). A Study. Press.`,
        inText: `(${name}, 2020)`,
      });
    },
  );

  it('keeps particles with the family name', () => {
    expect(parseAuthors('Ludwig van Beethoven & Vasco da Gama')).toEqual([
      { family: 'van Beethoven', given: 'Ludwig' },
      { family: 'da Gama', given: 'Vasco' },
    ]);
  });

  it('names three authors the way each style asks', () => {
    const c = cite('Jane Doe; John Smith; Ann Brown');
    expect(c.apa.inText).toBe('(Doe et al., 2020)');
    expect(c.mla.inText).toBe('(Doe et al.)');
    expect(c.chicago.inText).toBe('(Doe, Smith, and Brown 2020)');
    expect(c.harvard.inText).toBe('(Doe, Smith and Brown, 2020)');
    expect(c.chicago.bibliography).toContain('Doe, Jane, John Smith, and Ann Brown. A Study.');
  });
});

describe('citation edge cases', () => {
  const one = (authors: string, style = 'apa') =>
    formatCitation({
      source: 'book',
      fields: { authors, title: 'A Study', year: '2020' },
      styles: [style as never],
    }).citations[0];

  it('keeps both initials of a hyphenated given name', () => {
    expect(one('Jean-Luc Picard').bibliography).toContain('Picard, J.-L.');
    expect(one('Jean-Luc Picard').inText).toBe('(Picard, 2020)');
    expect(one('Anne-Marie de la Cruz').bibliography).toContain('de la Cruz, A.-M.');
  });

  it('keeps an edition on an author-less APA book and does not repeat Untitled', () => {
    const edition = formatCitation({
      source: 'book',
      fields: { title: 'Silent Spring', edition: '2', year: '1962', container: 'Houghton Mifflin' },
      styles: ['apa'],
    }).citations[0].bibliography;
    expect(edition).toBe('Silent Spring (2nd ed.). (1962). Houghton Mifflin.');
    const untitled = formatCitation({
      source: 'web',
      fields: { url: 'https://example.org/x' },
      styles: ['apa'],
    }).citations[0].bibliography;
    expect(untitled).toBe('Untitled. (n.d.). https://example.org/x');
  });

  it('turns a numeric edition into an ordinal in every style', () => {
    const r = formatCitation({
      source: 'book',
      fields: {
        authors: 'Jane Doe',
        title: 'Silent Spring',
        year: '1962',
        edition: '2',
        container: 'Houghton Mifflin',
      },
    });
    const by = (style: string) => r.citations.find((c) => c.style === style)!.bibliography;
    expect(by('apa')).toContain('Silent Spring (2nd ed.). Houghton Mifflin.');
    expect(by('mla')).toContain('Silent Spring. 2nd ed., Houghton Mifflin, 1962.');
    expect(by('chicago')).toContain('2nd ed.');
    expect(by('harvard')).toContain('2nd edn.');
    expect(
      formatCitation({ source: 'book', fields: { title: 'X', edition: '11' } }).citations[0]
        .bibliography,
    ).toContain('(11th ed.)');
    expect(
      formatCitation({ source: 'book', fields: { title: 'X', edition: '21' } }).citations[0]
        .bibliography,
    ).toContain('(21st ed.)');
  });

  it('formats a full ISO date where a style wants one and only the year where it wants that', () => {
    const r = formatCitation({
      source: 'web',
      fields: {
        authors: 'Jane Doe',
        title: 'A page',
        year: '2024-03-05',
        container: 'Example Site',
        url: 'https://example.org/a',
      },
    });
    const by = (style: string) => r.citations.find((c) => c.style === style)!;
    expect(by('apa').bibliography).toContain('(2024, March 5).');
    expect(by('apa').inText).toBe('(Doe, 2024)');
    expect(by('chicago').bibliography).toContain('March 5, 2024.');
    expect(by('chicago').inText).toBe('(Doe 2024)');
    expect(by('harvard').bibliography).toContain('(2024) A page.');
    expect(by('harvard').inText).toBe('(Doe, 2024)');
    expect(by('mla').bibliography).toContain('5 Mar. 2024');
  });

  it('lists the first 19, an ellipsis and the last for 21 or more APA authors', () => {
    const authors = Array.from({ length: 22 }, (_, i) => `Ann A${i}`).join('; ');
    const apa = formatCitation({
      source: 'journal',
      fields: { authors, title: 'Long Team', year: '2020' },
    }).citations[0];
    expect(apa.bibliography).toContain('A0, A., A1, A.');
    expect(apa.bibliography).not.toContain('A19, A.');
    expect(apa.bibliography).toContain('. . . A21, A. (2020).');
    expect(apa.inText).toBe('(A0 et al., 2020)');
    const twenty = Array.from({ length: 20 }, (_, i) => `Ann A${i}`).join('; ');
    const apa20 = formatCitation({
      source: 'journal',
      fields: { authors: twenty, title: 'Team', year: '2020' },
    }).citations[0];
    expect(apa20.bibliography).not.toContain('. . .');
    expect(apa20.bibliography).toContain('A19, A. (2020).');
  });

  it('gives the year in a Chicago in-text citation with no author', () => {
    const chicago = formatCitation({
      source: 'web',
      fields: { title: 'Anonymous Notes', year: '2021', url: 'https://example.com/anon' },
    }).citations[2];
    expect(chicago.inText).toBe('("Anonymous Notes" 2021)');
  });
});
