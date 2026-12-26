import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SERVER_CONFIG } from "../config.js";
import {
  CATEGORIES,
  type Category,
  type FeedbackDetails,
  type StatsEventType,
  type StatsWeeklyResponse,
  type Suggestion,
} from "../types.js";
import { sha256 } from "../utils/hash.js";
import { countWords, type TextParagraph } from "../utils/text.js";

function formatLocalDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function daysAgo(n: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
  return formatLocalDay(d);
}

const RECENT_PARAGRAPHS = 300;

/** True when one edit turns `before` into `after` and most of the shorter text survives it. */
function isNextVersion(before: string, after: string): boolean {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < shorter - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return start + end >= shorter * 0.6;
}

export class StatsStore {
  private db: DatabaseSync;
  private mutedCache = new Set<string>();
  /** Paragraphs counted lately, newest last, to recognise the next version of one. */
  private recent: Array<{ hash: string; day: string; text: string }> = [];
  /** Number of dismissals before a pattern is muted automatically. */
  static readonly MUTE_AFTER = 3;

  constructor(dbPath: string = SERVER_CONFIG.dbPath) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 3000;");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS stats_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        category TEXT,
        day TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_stats_events_day
        ON stats_events(day, type);

      CREATE TABLE IF NOT EXISTS checked_paragraphs (
        hash TEXT NOT NULL,
        day TEXT NOT NULL,
        words INTEGER NOT NULL,
        PRIMARY KEY (hash, day)
      );

      CREATE INDEX IF NOT EXISTS idx_checked_paragraphs_day
        ON checked_paragraphs(day);

      CREATE TABLE IF NOT EXISTS daily_activity (
        day TEXT PRIMARY KEY
      );

      CREATE TABLE IF NOT EXISTS suggestion_feedback (
        fingerprint TEXT NOT NULL,
        type TEXT NOT NULL,
        hits INTEGER NOT NULL DEFAULT 0,
        category TEXT,
        original TEXT,
        title TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (fingerprint, type)
      );

      CREATE TABLE IF NOT EXISTS muted_patterns (
        fingerprint TEXT PRIMARY KEY,
        category TEXT,
        original TEXT,
        title TEXT,
        created_at INTEGER NOT NULL
      );
    `);
    this.loadMuted();
  }

  private loadMuted(): void {
    const rows = this.db
      .prepare("SELECT fingerprint FROM muted_patterns")
      .all() as Array<{ fingerprint: string }>;
    this.mutedCache = new Set(rows.map((r) => r.fingerprint));
  }

  /** Stable identity of a suggestion across rechecks (offsets/ids change). */
  static fingerprintOf(s: Pick<Suggestion, "original" | "title">): string {
    return `${s.title.trim()}\u0000${s.original.trim().toLowerCase()}`;
  }

  /**
   * Record an accept/dismiss for a specific suggestion. Repeated dismissals
   * (or an explicit "never show this again") mute the pattern for future checks.
   */
  recordFeedback(
    type: "accepted" | "dismissed" | "rewrite",
    details: FeedbackDetails = {},
    now: Date = new Date(),
  ): void {
    const original = details.original?.trim() ?? "";
    const title = details.title?.trim() ?? "";
    if (!details.fingerprint && !original) return;
    const fp = details.fingerprint || StatsStore.fingerprintOf({ original, title });
    const ts = now.getTime();

    if (type === "accepted") {
      // Accepting the same pattern is a clear signal the user wants it back.
      this.db.prepare("DELETE FROM suggestion_feedback WHERE fingerprint = ? AND type = 'dismissed'").run(fp);
      this.db.prepare("DELETE FROM muted_patterns WHERE fingerprint = ?").run(fp);
      this.mutedCache.delete(fp);
      return;
    }

    if (type !== "dismissed") return;

    this.db
      .prepare(
        "INSERT INTO suggestion_feedback (fingerprint, type, hits, category, original, title, updated_at) VALUES (?, 'dismissed', 1, ?, ?, ?, ?) " +
          "ON CONFLICT(fingerprint, type) DO UPDATE SET hits = hits + 1, updated_at = excluded.updated_at",
      )
      .run(fp, details.category ?? null, original || null, title || null, ts);

    const row = this.db
      .prepare("SELECT hits FROM suggestion_feedback WHERE fingerprint = ? AND type = 'dismissed'")
      .get(fp) as { hits: number };
    if (details.mute || row.hits >= StatsStore.MUTE_AFTER) {
      this.db
        .prepare(
          "INSERT OR REPLACE INTO muted_patterns (fingerprint, category, original, title, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(fp, details.category ?? null, original || null, title || null, ts);
      this.mutedCache.add(fp);
    }
  }

  isMuted(s: Suggestion): boolean {
    return this.mutedCache.has(StatsStore.fingerprintOf(s));
  }

  mutedCount(): number {
    return this.mutedCache.size;
  }

  recordEvent(
    type: StatsEventType,
    category?: Category,
    now: Date = new Date(),
  ): void {
    const day = formatLocalDay(now);
    const ts = now.getTime();
    this.db
      .prepare(
        "INSERT INTO stats_events (type, category, day, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(type, category ?? null, day, ts);
    this.db
      .prepare("INSERT OR IGNORE INTO daily_activity (day) VALUES (?)")
      .run(day);
  }

  recordCheckedParagraphs(
    paragraphs: TextParagraph[],
    now: Date = new Date(),
  ): void {
    if (paragraphs.length === 0) return;
    const day = formatLocalDay(now);
    const insertPara = this.db.prepare(
      "INSERT OR IGNORE INTO checked_paragraphs (hash, day, words) VALUES (?, ?, ?)",
    );

    const dropPara = this.db.prepare(
      "DELETE FROM checked_paragraphs WHERE hash = ? AND day = ?",
    );

    let recordedAnyWords = false;
    const hashes = paragraphs.map((p) => sha256(p.text));
    const current = new Set(hashes);
    paragraphs.forEach((p, i) => {
      const words = countWords(p.text);
      if (words <= 0) return;
      recordedAnyWords = true;
      const hash = hashes[i];
      if (this.recent.some((r) => r.hash === hash && r.day === day)) return;
      // A paragraph is checked many times while it is typed: only its latest
      // version counts, or one sentence would add its words over and over.
      const earlier = this.recent.findIndex(
        (r) => r.day === day && !current.has(r.hash) && isNextVersion(r.text, p.text),
      );
      if (earlier !== -1) {
        dropPara.run(this.recent[earlier].hash, day);
        this.recent.splice(earlier, 1);
      }
      insertPara.run(hash, day, words);
      this.recent.push({ hash, day, text: p.text });
      if (this.recent.length > RECENT_PARAGRAPHS) this.recent.shift();
    });

    if (recordedAnyWords) {
      this.db
        .prepare("INSERT OR IGNORE INTO daily_activity (day) VALUES (?)")
        .run(day);
    }
  }

  getWeeklyStats(now: Date = new Date()): StatsWeeklyResponse {
    const sinceDay = daysAgo(6, now);

    const wordsRow = this.db
      .prepare(
        "SELECT COALESCE(SUM(words), 0) AS total FROM checked_paragraphs WHERE day >= ?",
      )
      .get(sinceDay) as { total: number } | undefined;

    const acceptedRow = this.db
      .prepare(
        "SELECT COUNT(*) AS total FROM stats_events WHERE type = 'accepted' AND day >= ?",
      )
      .get(sinceDay) as { total: number } | undefined;

    const catRows = this.db
      .prepare(
        "SELECT category, COUNT(*) AS cnt FROM stats_events WHERE type = 'accepted' AND day >= ? AND category IS NOT NULL GROUP BY category",
      )
      .all(sinceDay) as Array<{ category: string; cnt: number }>;

    const byCategory: Record<Category, number> = {
      correctness: 0,
      clarity: 0,
      engagement: 0,
      delivery: 0,
    };
    for (const row of catRows) {
      if ((CATEGORIES as readonly string[]).includes(row.category)) {
        byCategory[row.category as Category] = Number(row.cnt);
      }
    }

    const activeDaysRows = this.db
      .prepare("SELECT day FROM daily_activity ORDER BY day DESC LIMIT 365")
      .all() as Array<{ day: string }>;
    const activeSet = new Set(activeDaysRows.map((r) => r.day));

    let streakDays = 0;
    const todayStr = daysAgo(0, now);
    const yesterdayStr = daysAgo(1, now);
    let offset = activeSet.has(todayStr)
      ? 0
      : activeSet.has(yesterdayStr)
        ? 1
        : -1;

    if (offset >= 0) {
      while (activeSet.has(daysAgo(offset, now))) {
        streakDays++;
        offset++;
      }
    }

    return {
      words: Number(wordsRow?.total ?? 0),
      accepted: Number(acceptedRow?.total ?? 0),
      byCategory,
      streakDays,
    };
  }

  close(): void {
    this.db.close();
  }
}
