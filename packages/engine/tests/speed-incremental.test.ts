import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RulesChecker } from "../src/rules/languagetool.js";
import { QuillEngineServer } from "../src/server.js";
import { StatsStore } from "../src/stats/db.js";
import type { Suggestion } from "../src/types.js";
import {
  IncrementalTracker,
  diffParagraphs,
  hashParagraph,
} from "../src/utils/incremental-check.js";
import { splitParagraphs } from "../src/utils/text.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(predicate: () => boolean, timeoutMs = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("waitFor timed out");
    await sleep(5);
  }
}

describe("incremental paragraph diffing", () => {
  it("marks only the newly inserted paragraph as changed", () => {
    const before = splitParagraphs("Alpha one.\n\nBravo two.\n\nCharlie three.");
    const prevHashes = before.map((p) => hashParagraph(p.text));
    const after = splitParagraphs(
      "Zulu zero.\n\nAlpha one.\n\nBravo two.\n\nCharlie three.",
    );

    const diff = diffParagraphs(prevHashes, after);
    expect(diff.changed.map((p) => p.text)).toEqual(["Zulu zero."]);
    expect(diff.reusedCount).toBe(3);
    expect(diff.total).toBe(4);
    expect(diff.hashes).toHaveLength(4);
  });

  it("reuses paragraphs that were reordered, and marks an extra duplicate as changed", () => {
    const before = splitParagraphs("A line.\n\nB line.\n\nC line.");
    const prevHashes = before.map((p) => hashParagraph(p.text));
    const after = splitParagraphs("C line.\n\nA line.\n\nB line.\n\nA line.");

    const diff = diffParagraphs(prevHashes, after);
    // C, A and B are reused even though their positions changed; only the
    // extra copy of A has no matching prior occurrence.
    expect(diff.changed.map((p) => p.text)).toEqual(["A line."]);
    expect(diff.reusedCount).toBe(3);
    expect(diff.total).toBe(4);
  });

  it("does not advance the baseline for a cancelled check", () => {
    const tracker = new IncrementalTracker();
    const paras = splitParagraphs("One.\n\nTwo.\n\nThree.");

    const diff = tracker.diff("doc", paras);
    expect(diff.changed).toHaveLength(3);
    // A cancelled check never commits.
    expect(tracker.has("doc")).toBe(false);
    expect(tracker.diff("doc", paras).changed).toHaveLength(3);

    // A successful check commits; the next identical check is a no-op diff.
    tracker.commit("doc", diff);
    expect(tracker.diff("doc", paras).changed).toHaveLength(0);

    // Editing one paragraph marks only that paragraph as changed.
    const edited = splitParagraphs("One.\n\nTwo edited.\n\nThree.");
    expect(tracker.diff("doc", edited).changed.map((p) => p.text)).toEqual([
      "Two edited.",
    ]);
  });

  it("evicts the least-recently-used document snapshot", () => {
    const tracker = new IncrementalTracker(2);
    const p = splitParagraphs("Same.");
    tracker.commit("a", tracker.diff("a", p));
    tracker.commit("b", tracker.diff("b", p));
    tracker.commit("a", tracker.diff("a", p)); // touch "a" via a committed check
    tracker.commit("c", tracker.diff("c", p));
    expect(tracker.has("a")).toBe(true);
    expect(tracker.has("b")).toBe(false);
    expect(tracker.has("c")).toBe(true);
  });
});

describe("check cancellation and additive documentId", () => {
  type Seen = { text: string; signal: AbortSignal; documentId?: string; visibleRange?: unknown };
  let server: QuillEngineServer;
  let stats: StatsStore;
  let url = "";
  let seen: Seen[] = [];
  let releases: Array<() => void> = [];

  beforeAll(async () => {
    const rules = {
      isHealthy: async () => true,
      check: async (params: {
        text: string;
        signal?: AbortSignal;
        documentId?: string;
        visibleRange?: unknown;
      }): Promise<Suggestion[]> => {
        const entry: Seen = {
          text: params.text,
          signal: params.signal as AbortSignal,
          documentId: params.documentId,
          visibleRange: params.visibleRange,
        };
        seen.push(entry);
        if (params.text === "slow") {
          await new Promise<void>((resolve, reject) => {
            const release = () => resolve();
            releases.push(release);
            params.signal?.addEventListener(
              "abort",
              () => reject(new Error("aborted")),
              { once: true },
            );
          });
        }
        return [];
      },
    } as unknown as RulesChecker;

    stats = new StatsStore(":memory:");
    server = new QuillEngineServer({ rules, stats });
    const addr = await server.listen(0, "127.0.0.1");
    url = `http://${addr.host}:${addr.port}/check/fast`;
  });

  afterAll(async () => {
    releases.forEach((r) => r());
    await server.close();
    stats.close();
  });

  beforeEach(() => {
    seen = [];
    releases = [];
  });

  function post(body: unknown): Promise<Response> {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("forwards documentId, visibleRange and an AbortSignal to the rules checker", async () => {
    const res = await post({
      text: "hello",
      documentId: "doc-1",
      visibleRange: { start: 0, end: 5 },
    });
    expect(res.status).toBe(200);
    // /check/fast also carries the additive optional `aiWriting` signal.
    expect(await res.json()).toMatchObject({ suggestions: [] });
    expect(seen).toHaveLength(1);
    expect(seen[0].documentId).toBe("doc-1");
    expect(seen[0].visibleRange).toEqual({ start: 0, end: 5 });
    expect(seen[0].signal?.aborted).toBe(false);
  });

  it("cancels a stale check when a newer check for the same documentId arrives", async () => {
    const first = post({ text: "slow", documentId: "doc-stale" }).catch(() => null);
    await waitFor(() => seen.length === 1);

    const second = await post({ text: "fast", documentId: "doc-stale" });
    expect(second.status).toBe(200);

    // The older in-flight check must have been aborted by the newer one.
    expect(seen[0].signal.aborted).toBe(true);
    expect(seen[1].signal.aborted).toBe(false);

    releases.forEach((r) => r());
    await first;
  });

  it("does not cancel checks belonging to different documents", async () => {
    const first = post({ text: "slow", documentId: "doc-a" }).catch(() => null);
    await waitFor(() => seen.length === 1);

    const second = await post({ text: "fast", documentId: "doc-b" });
    expect(second.status).toBe(200);
    expect(seen[0].signal.aborted).toBe(false);
    expect(seen[1].signal.aborted).toBe(false);

    releases.forEach((r) => r());
    await first;
  });

  it("rejects an invalid documentId without touching the rules checker", async () => {
    const res = await post({ text: "hello", documentId: 42 });
    expect(res.status).toBe(400);
    expect(seen).toHaveLength(0);
  });
});
