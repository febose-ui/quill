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
} from "../types.js";

export const CITATION_STYLES: readonly CitationStyle[] = ["apa", "mla", "chicago", "harvard"] as const;
export const CITATION_SOURCES: readonly CitationSource[] = ["web", "book", "journal"] as const;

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

export function parseAuthors(raw: string | undefined): Author[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw
    .split(/\s*(?:;|\band\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const authors: Author[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.includes(",")) {
      const segments = part.split(",").map((s) => s.trim());
      const second = segments[1] ?? "";
      // "John Smith, Jr." — comma introduces a suffix, not a given name.
      if (SUFFIX_RE.test(second)) {
        const words = segments[0].split(/\s+/).filter(Boolean);
        if (words.length >= 2) {
          authors.push({
            family: words[words.length - 1],
            given: words.slice(0, -1).join(" "),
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
      const suffix = segments.slice(2).join(", ") || undefined;
      if (family) authors.push({ family, ...(given ? { given } : {}), ...(suffix ? { suffix } : {}) });
    } else {
      const words = part.split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;
      if (words.length === 1) {
        authors.push({ family: words[0] });
      } else {
        authors.push({ family: words[words.length - 1], given: words.slice(0, -1).join(" ") });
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
    .map((g) => `${g[0].toUpperCase()}.`)
    .join(" ");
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

function firstAuthorFamily(authors: Author[]): string | null {
  if (authors.length === 0) return null;
  return authors[0].family;
}

function etAlCap(authors: Author[], cap: number, joiner: string, lastJoiner: string, fmt: (a: Author) => string): string {
  if (authors.length === 0) return "";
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
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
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
      "Jan.", "Feb.", "Mar.", "Apr.", "May", "June",
      "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec.",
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
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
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
  return p.includes("-") || p.includes("–") ? `pp. ${p.replace(/-/g, "–")}` : `p. ${p}`;
}

function pagesChicago(pages: string | undefined): string | null {
  if (!pages || !pages.trim()) return null;
  return pages.trim().replace(/-/g, "–");
}

// ------------------------------------------------------------------ styles

/**
 * Final punctuation cleanup for assembled entries: no double periods after
 * initials ("Chen, M.. (2025)"), no comma-period collisions, single spaces.
 */
function tidy(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .replace(/\s*\.\s*\./g, ".")
    .replace(/,\s*\./g, ".")
    .replace(/,\s*,/g, ",")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
}

/** MLA author list: only the first author is inverted ("Doe, Jane, and John Smith"). */
function mlaAuthors(authors: Author[]): string {
  if (authors.length === 0) return "";
  if (authors.length === 1) return lastFirst(authors[0]);
  if (authors.length === 2) return `${lastFirst(authors[0])}, and ${fullName(authors[1])}`;
  return `${lastFirst(authors[0])}, et al.`;
}

/** Normalize an edition value to "1st ed." / "2nd ed." form. */
function editionLabel(raw: string | undefined): string | null {
  const ed = raw?.trim();
  if (!ed) return null;
  return /ed\.?$/i.test(ed) ? ed : `${ed} ed.`;
}

function apaCitation(req: CitationRequest, authors: Author[]): CitationResult {
  const f = req.fields;
  const title = f.title?.trim() ?? "Untitled";
  const authorList = etAlCap(authors, 20, ", ", ", & ", initialsOf);
  const head = authorList || title;
  const year = (f.year || "n.d.").trim();
  const datePart = `(${year}).`;

  let source: string;
  if (req.source === "web") {
    const url = cleanUrl(f.url);
    source = [f.container?.trim(), url].filter(Boolean).map((p) => (p === url ? p : `${p}.`)).join(" ");
  } else if (req.source === "book") {
    const ed = editionLabel(f.edition);
    source = [f.container?.trim(), ed ? `(${ed})` : ""].filter(Boolean).join(" ");
    source = source ? `${source}.` : "";
  } else {
    const vol = f.volume?.trim();
    const iss = f.issue?.trim();
    const vi = vol ? (iss ? `${vol}(${iss})` : vol) : "";
    let container = f.container?.trim() ? `${f.container.trim()}${vi ? `, ${vi}` : ""}` : vi;
    const pages = f.pages?.trim().replace(/-/g, "–");
    if (pages) container = container ? `${container}, ${pages}` : pages;
    if (container) container = `${container}.`;
    const rawDoi = f.doi?.trim();
    const doi = rawDoi
      ? rawDoi.startsWith("https://")
        ? rawDoi
        : `https://doi.org/${rawDoi.replace(/^https?:\/\/doi\.org\//i, "")}`
      : null;
    source = [container, doi].filter(Boolean).join(" ");
  }

  // No author: the title already leads the entry, so it is not repeated.
  const titlePart = authorList || !f.title?.trim() ? `${title}. ` : "";
  const bibliography = tidy(`${head}. ${datePart} ${titlePart}${source}`);

  const family = firstAuthorFamily(authors);
  const inText = family ? `(${family}, ${year})` : `("${title.slice(0, 40)}", ${year})`;
  return { style: "apa", bibliography, inText };
}

function mlaCitation(req: CitationRequest, authors: Author[]): CitationResult {
  const f = req.fields;
  const title = f.title?.trim() ?? "Untitled";
  const head = mlaAuthors(authors) || title;
  let tail: string;

  if (req.source === "web") {
    const date = mlaDate(f.year) ?? mlaDate(f.accessed);
    const url = cleanUrl(f.url);
    tail = [f.container?.trim(), date, url].filter(Boolean).join(", ");
  } else if (req.source === "book") {
    tail = [f.container?.trim(), f.year?.trim()].filter(Boolean).join(", ");
  } else {
    const vol = f.volume?.trim() ? `vol. ${f.volume.trim()}` : "";
    const no = f.issue?.trim() ? `no. ${f.issue.trim()}` : "";
    const pp = pagesMla(f.pages);
    tail = [f.container?.trim(), vol, no, f.year?.trim(), pp].filter(Boolean).join(", ");
  }

  const quoted = req.source === "book" ? `${title}.` : `"${title}."`;
  const titlePart = head === title ? "" : quoted;
  let bibliography = tidy(`${head}. ${titlePart} ${tail}`);
  // MLA entries end with a period (or the URL, which is left bare per MLA 9).
  if (!/[.?!"]$/.test(bibliography) && !cleanUrl(f.url)) bibliography += ".";
  const family = firstAuthorFamily(authors);
  const pageRef = req.source === "journal" && f.pages?.trim() ? ` ${f.pages.trim().replace(/-/g, "–")}` : "";
  const inText = family ? `(${family}${pageRef})` : `("${title.slice(0, 40)}")`;
  return { style: "mla", bibliography, inText };
}

function chicagoCitation(req: CitationRequest, authors: Author[]): CitationResult {
  const f = req.fields;
  const title = f.title?.trim() ?? "Untitled";
  const head = etAlCap(authors, 10, ", ", ", and ", lastFirst) || title;
  let tail: string;

  if (req.source === "web") {
    const long = longDate(f.accessed);
    const accessed = long ? `Accessed ${long}.` : "";
    const url = cleanUrl(f.url);
    tail = [f.container?.trim() ? `${f.container.trim()}.` : "", accessed, url].filter(Boolean).join(" ");
  } else if (req.source === "book") {
    const ed = editionLabel(f.edition);
    const pubYear = [f.container?.trim(), f.year?.trim()].filter(Boolean).join(", ");
    tail = [ed, pubYear].filter(Boolean).join(" ");
  } else {
    const vol = f.volume?.trim() ?? "";
    const no = f.issue?.trim() ? `, no. ${f.issue.trim()}` : "";
    const yr = f.year?.trim() ? ` (${f.year.trim()})` : "";
    const pages = pagesChicago(f.pages);
    const head2 = f.container?.trim() ? `${f.container.trim()}${vol ? ` ${vol}` : ""}${no}${yr}` : `${vol}${no}${yr}`.trim();
    tail = [head2, pages ? `: ${pages}.` : yr ? "." : ""].filter(Boolean).join("");
  }

  const quoted = req.source === "book" ? `${title}.` : `"${title}."`;
  const titlePart = head === title ? "" : quoted;
  let bibliography = tidy(`${head}. ${titlePart} ${tail}`);
  // Chicago bibliography entries end with a period; URLs stay bare.
  if (!/[.?!"]$/.test(bibliography) && !cleanUrl(f.url)) bibliography += ".";
  const family = firstAuthorFamily(authors);
  const pageRef = req.source === "journal" && f.pages?.trim() ? `, ${f.pages.trim().replace(/-/g, "–")}` : "";
  const yr = f.year?.trim() || "n.d.";
  const inText = family ? `(${family} ${yr}${pageRef})` : `("${title.slice(0, 40)}")`;
  return { style: "chicago", bibliography, inText };
}

/**
 * Harvard (author–date, Cite-them-right form): every author inverted, year in
 * parentheses after the author list, "edn." editions, "Available at:" web
 * entries with a full "(Accessed: d Month yyyy)" date, single-quoted article
 * titles and 4+ author lists collapsed to "Family, I. et al.".
 */
function harvardCitation(req: CitationRequest, authors: Author[]): CitationResult {
  const f = req.fields;
  const title = f.title?.trim() ?? "Untitled";
  const year = (f.year || "n.d.").trim();

  let body: string;
  if (req.source === "web") {
    const url = cleanUrl(f.url);
    const accessed = harvardDate(f.accessed);
    body = [
      f.container?.trim() ? `${f.container.trim()}.` : "",
      url ? `Available at: ${url}` : "",
      accessed ? `(Accessed: ${accessed}).` : "",
    ]
      .filter(Boolean)
      .join(" ");
  } else if (req.source === "book") {
    const ed = editionLabel(f.edition)?.replace(/ed\.$/, "edn.");
    body = [ed, f.container?.trim()].filter(Boolean).join(" ");
  } else {
    const vol = f.volume?.trim();
    const iss = f.issue?.trim();
    const vi = vol ? (iss ? `${vol}(${iss})` : vol) : iss ? `(${iss})` : "";
    const journal = f.container?.trim();
    const pages = f.pages?.trim() ? `pp. ${f.pages.trim().replace(/-/g, "–")}` : "";
    const rawDoi = f.doi?.trim();
    const doi = rawDoi ? `doi: ${rawDoi.replace(/^https?:\/\/doi\.org\//i, "")}` : "";
    const lead = [[journal, vi].filter(Boolean).join(", "), pages].filter(Boolean).join(", ");
    // Cite-them-right: pages end the entry's run-in part; the doi follows a period.
    body = doi ? (lead ? `${lead}. ${doi}` : doi) : lead;
  }

  // With authors the list leads and the year follows it; without authors the
  // title leads and the year follows the title instead.
  let bibliography: string;
  if (authors.length > 0) {
    const head = etAlCap(authors, 3, ", ", " and ", initialsOf);
    const titlePart = req.source === "journal" ? `'${title}',` : `${title}.`;
    bibliography = tidy(`${head} (${year}) ${titlePart} ${body}`);
  } else {
    bibliography = tidy(`${title} (${year}). ${body}`);
  }
  // Entries end with a period; URLs and "(Accessed: ...)." already do.
  if (!/[.?!"]$/.test(bibliography) && !cleanUrl(f.url)) bibliography += ".";

  const family = firstAuthorFamily(authors);
  const pageRef = req.source === "journal" && f.pages?.trim() ? `, pp. ${f.pages.trim().replace(/-/g, "–")}` : "";
  const inText = family
    ? `(${authors.length > 3 ? `${family} et al.` : family}, ${year}${pageRef})`
    : `('${title.slice(0, 40)}', ${year})`;
  return { style: "harvard", bibliography, inText };
}

// ------------------------------------------------------------------ entry point

export function formatCitation(req: CitationRequest): CitationResponse {
  const authors = parseAuthors(req.fields.authors);
  const styles = req.styles?.length ? req.styles : CITATION_STYLES;
  const notes: string[] = [];
  if (!req.fields.title?.trim()) notes.push("No title given — check the entry before pasting.");
  if (authors.length === 0) notes.push("No authors given — the title leads the entry.");
  if (req.source === "web" && !cleanUrl(req.fields.url)) notes.push("No URL given.");
  if (req.source === "journal" && !req.fields.container?.trim()) notes.push("No journal name given.");

  const citations = styles.map((style) => {
    if (style === "apa") return apaCitation(req, authors);
    if (style === "mla") return mlaCitation(req, authors);
    if (style === "chicago") return chicagoCitation(req, authors);
    return harvardCitation(req, authors);
  });
  return { citations, notes };
}
