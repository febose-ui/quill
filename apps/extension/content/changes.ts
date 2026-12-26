/** The words that differ between two versions of a text, so that a rewrite leaves the rest of a rich editor alone. */

export interface Change {
  start: number;
  end: number;
  original: string;
  value: string;
}

/** Above this many word pairs a line is replaced from its first difference to its last. */
const MAX_PAIRS = 4_000_000;

function lineChanges(before: string, after: string, offset: number): Change[] {
  const a = before.match(/\s+|\S+/g) ?? [];
  const b = after.match(/\s+|\S+/g) ?? [];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail += 1;
  }
  const from = a.slice(head, a.length - tail);
  const to = b.slice(head, b.length - tail);
  if (from.length === 0 && to.length === 0) return [];

  const width = to.length + 1;
  const diffable = from.length * to.length <= MAX_PAIRS;
  /** common[i * width + j]: longest run of words shared by from[i..] and to[j..]. */
  const common = new Uint32Array(diffable ? (from.length + 1) * width : 0);
  if (diffable) {
    for (let i = from.length - 1; i >= 0; i -= 1) {
      for (let j = to.length - 1; j >= 0; j -= 1) {
        common[i * width + j] =
          from[i] === to[j]
            ? common[(i + 1) * width + j + 1]! + 1
            : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
      }
    }
  }

  const changes: Change[] = [];
  let at = offset + a.slice(0, head).join('').length;
  let original = '';
  let value = '';
  const flush = (): void => {
    if (original !== value) changes.push({ start: at - original.length, end: at, original, value });
    original = '';
    value = '';
  };
  let i = 0;
  let j = 0;
  while (i < from.length || j < to.length) {
    if (diffable && i < from.length && j < to.length && from[i] === to[j]) {
      flush();
      at += from[i]!.length;
      i += 1;
      j += 1;
    } else if (
      j >= to.length ||
      (i < from.length && (!diffable || common[(i + 1) * width + j]! >= common[i * width + j + 1]!))
    ) {
      original += from[i]!;
      at += from[i]!.length;
      i += 1;
    } else {
      value += to[j]!;
      j += 1;
    }
  }
  flush();
  return changes;
}

/** Changes in text order, or null when lines were added or removed. An insertion takes in the character beside it. */
export function changedWords(before: string, after: string): Change[] | null {
  const from = before.split('\n');
  const to = after.split('\n');
  if (from.length !== to.length) return null;
  const changes: Change[] = [];
  let offset = 0;
  from.forEach((line, i) => {
    for (const change of lineChanges(line, to[i]!, offset)) {
      changes.push(change.original ? change : widened(change, line, offset));
    }
    offset += line.length + 1;
  });
  return changes.some((change) => change.original === '') ? null : changes;
}

/**
 * Give an insertion a neighbouring character to replace: an edit needs words to
 * select. A space is best, as a letter may be the end of a link.
 */
function widened(change: Change, line: string, offset: number): Change {
  const at = change.start - offset;
  if (at === 0 || /\s/.test(line.charAt(at))) {
    const beside = line.charAt(at);
    return {
      ...change,
      end: change.end + beside.length,
      original: beside,
      value: change.value + beside,
    };
  }
  const beside = line.charAt(at - 1);
  return { ...change, start: change.start - 1, original: beside, value: beside + change.value };
}
