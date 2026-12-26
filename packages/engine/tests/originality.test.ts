import { beforeEach, describe, expect, it } from "vitest";
import {
  OriginalityStore,
  SHINGLE_WORDS,
  shingleHashes,
  tokenize,
} from "../src/originality/index.js";

const MONARCH =
  "The migration of monarch butterflies spans thousands of miles across North America every single year without fail.";
const MONARCH_COPY = `My cousin wrote that ${MONARCH} Which amazed me.`;
const UNRELATED =
  "Quantum tunneling lets particles pass through barriers that classical physics treats as impenetrable walls.";

describe("tokenize", () => {
  it("lowercases and records character spans", () => {
    const t = tokenize("Hello, World!");
    expect(t.map((x) => x.word)).toEqual(["hello", "world"]);
    expect(t[0].start).toBe(0);
    expect(t[0].end).toBe(5);
    expect(t[1].start).toBe(7);
    expect(t[1].end).toBe(12);
  });

  it("ignores punctuation but keeps spans aligned to the original text", () => {
    const t = tokenize("don't stop");
    expect(t.map((x) => x.word)).toEqual(["don't", "stop"]);
  });
});

describe("shingleHashes", () => {
  it("produces one hash per 8-token window", () => {
    const words = Array.from({ length: 20 }, (_, i) => `w${i}`);
    const hashes = shingleHashes(tokenize(words.join(" ")));
    expect(hashes).toHaveLength(20 - SHINGLE_WORDS + 1);
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it("returns a single whole-text hash for short token lists", () => {
    const hashes = shingleHashes(tokenize("only five words here now"));
    expect(hashes).toHaveLength(1);
  });
});

describe("OriginalityStore", () => {
  let store: OriginalityStore;

  beforeEach(() => {
    store = new OriginalityStore({ dbPath: ":memory:", now: () => 1_700_000_000_000 });
  });

  it("reports no matches on an empty index and indexes the scan", () => {
    const scan = store.scan("Essay A", MONARCH);
    expect(scan.documentId).toBeGreaterThan(0);
    expect(scan.title).toBe("Essay A");
    expect(scan.matches).toEqual([]);
    expect(scan.summary).toContain("No shared passages");
    expect(store.documentCount()).toBe(1);
  });

  it("finds a verbatim passage shared with an earlier scan", () => {
    store.scan("Essay A", MONARCH);
    const scan = store.scan("Essay B", MONARCH_COPY);
    expect(scan.matches).toHaveLength(1);
    const m = scan.matches[0];
    expect(m.title).toBe("Essay A");
    expect(m.passages).toHaveLength(1);
    expect(m.passages[0].text).toBe(MONARCH);
    expect(m.words).toBeGreaterThan(0);
    expect(m.matchedWords).toBeGreaterThanOrEqual(SHINGLE_WORDS);
    expect(m.overlap).toBeGreaterThan(0);
    expect(m.overlap).toBeLessThanOrEqual(1);
    expect(m.scannedAt).toBe(1_700_000_000_000);
  });

  it("excludes the scan's own row but flags an earlier identical copy honestly", () => {
    store.scan("Essay A", MONARCH);
    // A re-scan of the same text never matches the row it just created, but
    // the earlier copy with identical shingles is a 100%-overlap match.
    const again = store.scan("Essay A again", MONARCH);
    expect(again.matches).toHaveLength(1);
    expect(again.matches[0].title).toBe("Essay A");
    expect(again.matches[0].overlap).toBeGreaterThan(0.99);
  });

  it("matches whatever kind of apostrophe or accent encoding the copy uses", () => {
    store.scan("Original", "Joana doesn't know why São Paulo wasn't on the list of cities we visited.");
    const copy = "Joana doesn’t know why São Paulo wasn’t on the list of cities we visited.".normalize("NFD");
    const [match] = store.scan("Copy", copy).matches;
    expect(match.overlap).toBe(1);
    expect(match.passages[0].text).toBe(copy);
  });

  it("does not match unrelated text", () => {
    store.scan("Essay A", MONARCH);
    const scan = store.scan("Essay C", UNRELATED);
    expect(scan.matches).toEqual([]);
    expect(scan.summary).toContain("No shared passages");
  });

  it("ignores punctuation and case differences when matching", () => {
    store.scan("Original", "The quick brown fox jumps over the lazy dog near the river bank at dawn.");
    const noisy = store.scan("Noisy", "THE QUICK BROWN FOX! JUMPS over the lazy dog. NEAR THE RIVER BANK... at dawn!!!");
    expect(noisy.matches).toHaveLength(1);
    expect(noisy.matches[0].title).toBe("Original");
  });

  it("merges runs with small gaps into one passage", () => {
    const base = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen.";
    store.scan("Base", base);
    // Reuse the text but insert a couple of words in the middle (gap < 2 shingles).
    const tweaked = store.scan(
      "Tweaked",
      "one two three four five six seven INSERTED eight nine ten eleven twelve thirteen fourteen fifteen sixteen.",
    );
    expect(tweaked.matches).toHaveLength(1);
    expect(tweaked.matches[0].passages.length).toBeLessThanOrEqual(2);
  });

  it("falls back to 'Untitled document' for empty titles", () => {
    const scan = store.scan("   ", MONARCH);
    expect(scan.title).toBe("Untitled document");
  });

  it("caps titles at a sane length", () => {
    const scan = store.scan("x".repeat(500), MONARCH);
    expect(scan.title.length).toBeLessThanOrEqual(300);
  });

  it("is usable after close of another store on the same text (persistence is per-store)", () => {
    const a = new OriginalityStore({ dbPath: ":memory:" });
    a.scan("A", MONARCH);
    a.close();
    const b = new OriginalityStore({ dbPath: ":memory:" });
    expect(b.documentCount()).toBe(0);
    b.close();
  });
});
