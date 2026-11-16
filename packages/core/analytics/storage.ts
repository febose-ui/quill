/**
 * Local, in-memory daily word log used by the analytics helpers.
 *
 * Persistence across sessions is intentionally left to the UI/background via
 * chrome.storage - this module never touches storage, the network or the file
 * system.
 */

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

/** Test-only helper: clear the in-memory log so cases stay isolated. */
export function resetWordLog(): void {
  wordLog.clear();
}
