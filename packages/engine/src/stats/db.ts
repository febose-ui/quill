import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SERVER_CONFIG } from "../config.js";
import {
  CATEGORIES,
  type Category,
  type StatsEventType,
  type StatsWeeklyResponse,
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

export class StatsStore {
  private db: DatabaseSync;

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
    `);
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

    let recordedAnyWords = false;
    for (const p of paragraphs) {
      const words = countWords(p.text);
      if (words <= 0) continue;
      recordedAnyWords = true;
      insertPara.run(sha256(p.text), day, words);
    }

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
