/**
 * Local originality checker: the offline counterpart of a plagiarism scan.
 *
 * Grammarly's plagiarism checker compares against a licensed web + academic
 * corpus. Quill is local-only, so the honest equivalent is: compare a document
 * against every other document the writer has deliberately scanned. Each scan
 * indexes the text (8-word shingles) into the engine's SQLite store; later
 * scans report shared passages with the earlier document. Nothing is indexed
 * unless the user runs a scan from the panel — normal /check traffic never
 * stores document content.
 */
import { DatabaseSync } from "node:sqlite";
import type {
  OriginalityMatch,
  OriginalityPassage,
  OriginalityResponse,
} from "../types.js";
import { sha256 } from "../utils/hash.js";
import { countWords } from "../utils/text.js";

/** Shingle length in words. 8 is long enough to rule out coincidence in prose. */
export const SHINGLE_WORDS = 8;
/** Upper bound on indexed shingles per document (bounds work per request). */
const MAX_SHINGLES = 150_000;
/** Matches returned per scan, most-overlapping documents first. */
const MAX_MATCH_DOCS = 25;
/** Merge matched runs whose gap is at most this many shingles (16 words). */
const MAX_GAP_SHINGLES = 2;
/** A reported passage must cover at least this many query words. */
const MIN_PASSAGE_WORDS = SHINGLE_WORDS;

export type { OriginalityMatch, OriginalityPassage, OriginalityResponse };

export type OriginalityStoreDeps = {
  dbPath?: string;
  now?: () => number;
};

/** Token with its character span in the original text. */
type Token = { word: string; start: number; end: number };

/**
 * Lowercase and split into alphanumeric word tokens with their original
 * character spans. Punctuation is ignored for matching but preserved in the
 * reported passage text (span covers the whole passage, punctuation included).
 */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const re = /[\p{L}\p{N}\p{M}'’]+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    tokens.push({ word: m[0].normalize("NFC").toLowerCase().replaceAll("’", "'").replace(/^'+|'+$/g, ""), start: m.index, end: m.index + m[0].length });
  }
  return tokens;
}

/** The 8-word shingle hashes for a token list, in order. */
export function shingleHashes(tokens: Token[]): string[] {
  if (tokens.length < SHINGLE_WORDS) {
    return tokens.length === 0 ? [] : [sha256(tokens.map((t) => t.word).join(" "))];
  }
  const hashes: string[] = [];
  for (let i = 0; i + SHINGLE_WORDS <= tokens.length; i++) {
    hashes.push(sha256(tokens.slice(i, i + SHINGLE_WORDS).map((t) => t.word).join(" ")));
  }
  return hashes;
}

export class OriginalityStore {
  private db: DatabaseSync;
  private now: () => number;

  constructor(deps: OriginalityStoreDeps = {}) {
    this.now = deps.now ?? (() => Date.now());
    const path = deps.dbPath ?? ":memory:";
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 3000;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS originality_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        words INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS originality_shingles (
        hash TEXT NOT NULL,
        doc_id INTEGER NOT NULL REFERENCES originality_documents(id) ON DELETE CASCADE,
        PRIMARY KEY (hash, doc_id)
      );

      CREATE INDEX IF NOT EXISTS idx_originality_shingles_doc
        ON originality_shingles(doc_id);
    `);
  }

  /**
   * Index `text` under `title` and return its document id. Idempotent enough
   * for the panel's retry semantics: a re-scan creates a new document row
   * (the UI passes the same title, so matches against the older copy are
   * still titled correctly).
   */
  indexDocument(title: string, text: string): number {
    const cleanTitle = (title.trim() || "Untitled document").slice(0, 300);
    const tokens = tokenize(text);
    const words = countWords(text);
    const created = this.now();
    const info = this.db
      .prepare("INSERT INTO originality_documents (title, words, created_at) VALUES (?, ?, ?)")
      .run(cleanTitle, words, created);
    const docId = Number(info.lastInsertRowid);

    const hashes = shingleHashes(tokens).slice(0, MAX_SHINGLES);
    if (hashes.length > 0) {
      const insert = this.db.prepare("INSERT OR IGNORE INTO originality_shingles (hash, doc_id) VALUES (?, ?)");
      this.db.exec("BEGIN");
      try {
        for (const hash of hashes) insert.run(hash, docId);
        this.db.exec("COMMIT");
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      }
    }
    return docId;
  }

  /**
   * Shared 8-word passages between `text` and every other indexed document.
   * `excludeDocId` (the id of the document being scanned) never matches itself.
   */
  findMatches(text: string, excludeDocId?: number): OriginalityMatch[] {
    const tokens = tokenize(text);
    const hashes = shingleHashes(tokens);
    if (hashes.length === 0 || tokens.length < SHINGLE_WORDS) return [];

    // Temp table join: SQLite's bound parameters cannot take thousands of hashes.
    this.db.exec("DROP TABLE IF EXISTS temp.query_shingles;");
    this.db.exec("CREATE TEMP TABLE query_shingles (hash TEXT PRIMARY KEY);");
    const insert = this.db.prepare("INSERT OR IGNORE INTO query_shingles (hash) VALUES (?)");
    this.db.exec("BEGIN");
    try {
      for (const hash of hashes) insert.run(hash);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    const rows = this.db
      .prepare(
        `SELECT s.doc_id AS doc_id, COUNT(*) AS hits
         FROM originality_shingles s
         JOIN query_shingles q ON q.hash = s.hash
         WHERE s.doc_id != ?
         GROUP BY s.doc_id
         ORDER BY hits DESC
         LIMIT ${MAX_MATCH_DOCS}`,
      )
      .all(excludeDocId ?? -1) as Array<{ doc_id: number; hits: number }>;

    const matches: OriginalityMatch[] = [];
    const totalWords = Math.max(1, tokens.length);
    for (const row of rows) {
      const doc = this.db
        .prepare("SELECT title, words, created_at FROM originality_documents WHERE id = ?")
        .get(row.doc_id) as { title: string; words: number; created_at: number } | undefined;
      if (!doc) continue;

      const docShingles = new Set(
        (
          this.db
            .prepare("SELECT hash FROM originality_shingles WHERE doc_id = ?")
            .all(row.doc_id) as Array<{ hash: string }>
        ).map((r) => r.hash),
      );

      // Which query shingles matched this document, as token runs.
      const runs: Array<{ from: number; to: number }> = [];
      let runStart = -1;
      let prevHit = -99;
      for (let i = 0; i + SHINGLE_WORDS <= tokens.length; i++) {
        const hit = docShingles.has(hashes[i]);
        if (hit) {
          if (runStart < 0 || i - prevHit > MAX_GAP_SHINGLES + 1) {
            if (runStart >= 0) runs.push({ from: runStart, to: prevHit + SHINGLE_WORDS });
            runStart = i;
          }
          prevHit = i;
        }
      }
      if (runStart >= 0) runs.push({ from: runStart, to: prevHit + SHINGLE_WORDS });

      const passages: OriginalityPassage[] = [];
      let matchedWords = 0;
      for (const run of runs) {
        const wordCount = run.to - run.from;
        if (wordCount < MIN_PASSAGE_WORDS) continue;
        const start = tokens[run.from].start;
        const endToken = tokens[Math.min(run.to, tokens.length) - 1];
        // Swallow the punctuation right after the last token so the reported
        // passage reads as a sentence, not a truncated fragment.
        let end = endToken.end;
        const tail = /^[.,!?;:"')\]]{1,3}/.exec(text.slice(end));
        if (tail) end += tail[0].length;
        matchedWords += wordCount;
        passages.push({ start, end, text: text.slice(start, end), words: wordCount });
      }
      if (passages.length === 0) continue;

      matches.push({
        docId: row.doc_id,
        title: doc.title,
        words: doc.words,
        scannedAt: doc.created_at,
        matchedWords,
        overlap: Math.min(1, matchedWords / totalWords),
        passages,
      });
    }

    this.db.exec("DROP TABLE IF EXISTS temp.query_shingles;");
    return matches;
  }

  /**
   * Full scan: index the text, then report shared passages with every other
   * indexed document. This is the /originality endpoint's core.
   */
  scan(title: string, text: string): OriginalityResponse {
    const documentId = this.indexDocument(title, text);
    const matches = this.findMatches(text, documentId);
    const words = countWords(text);
    const cleanTitle = (title.trim() || "Untitled document").slice(0, 300);
    const summary =
      matches.length === 0
        ? "No shared passages with your other scanned documents."
        : matches.length === 1
          ? `1 document shares passages with this text (${Math.round(matches[0].overlap * 100)}% of it).`
          : `${matches.length} documents share passages with this text.`;
    return { documentId, title: cleanTitle, words, matches, summary };
  }

  /** Number of indexed documents (for tests and the panel's empty state). */
  documentCount(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM originality_documents").get() as { n: number };
    return Number(row.n);
  }

  close(): void {
    this.db.close();
  }
}
