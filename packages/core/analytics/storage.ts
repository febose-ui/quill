/**
 * Local, in-memory daily word log used by the analytics helpers.
 *
 * Persistence across sessions is intentionally left to the UI/background via
 * chrome.storage - this module never touches storage, the network or the file
 * system. `exportWordLog` / `hydrateWordLog` are the serialisation seam that
 * lets a host persist and restore the log without importing storage APIs here.
 */
import type { DailyWords } from '@quill/core';

/** Daily word totals keyed by a local-calendar `YYYY-MM-DD` string. */
const wordLog = new Map<string, number>();

/** Format a date as a local-calendar `YYYY-MM-DD` key. */
function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Return a copy of "today" shifted by `days` (negative = past) in local time. */
function offsetDate(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

/**
 * Add `count` words to the bucket for `date` (default: today). Non-positive or
 * non-finite counts are ignored. Multiple calls on the same day accumulate.
 */
export function recordWords(count: number, date?: Date): void {
  if (!Number.isFinite(count) || count <= 0) return;
  const key = dateKey(date ?? new Date());
  wordLog.set(key, (wordLog.get(key) ?? 0) + count);
}

/** Return the last seven days (oldest first) with their recorded word totals. */
export function weeklyStats(): Array<{ date: string; words: number }> {
  const days: Array<{ date: string; words: number }> = [];
  for (let offset = -6; offset <= 0; offset++) {
    const key = dateKey(offsetDate(offset));
    days.push({ date: key, words: wordLog.get(key) ?? 0 });
  }
  return days;
}

/**
 * Consecutive days with recorded words, counting back from today. A day that
 * has not been written in yet does not break an existing streak, so when today
 * is empty the count starts from yesterday.
 */
export function currentStreak(): number {
  let offset = 0;
  if ((wordLog.get(dateKey(offsetDate(0))) ?? 0) <= 0) offset = -1;

  let streak = 0;
  while ((wordLog.get(dateKey(offsetDate(offset))) ?? 0) > 0) {
    streak++;
    offset--;
  }
  return streak;
}

/**
 * Serialise the in-memory log as a deterministic, ascending-by-date list.
 *
 * Only days with a finite, positive total are included. The returned objects
 * are fresh copies, so callers cannot mutate the internal log.
 */
export function exportWordLog(): DailyWords[] {
  return [...wordLog.entries()]
    .filter(([, words]) => Number.isFinite(words) && words > 0)
    .map(([date, words]) => ({ date, words }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Replace the in-memory log with previously persisted entries.
 *
 * Malformed or non-positive entries are ignored. Duplicate dates accumulate,
 * which keeps hydration stable even if a host persisted overlapping snapshots.
 */
export function hydrateWordLog(entries: DailyWords[]): void {
  wordLog.clear();
  if (!Array.isArray(entries)) return;
  for (const entry of entries) {
    if (!entry || typeof entry.date !== 'string' || entry.date === '') continue;
    const words = entry.words;
    if (typeof words !== 'number' || !Number.isFinite(words) || words <= 0) continue;
    wordLog.set(entry.date, (wordLog.get(entry.date) ?? 0) + words);
  }
}

/** Test-only helper: clear the in-memory log so cases stay isolated. */
export function resetWordLog(): void {
  wordLog.clear();
}
