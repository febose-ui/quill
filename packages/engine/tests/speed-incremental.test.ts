import http from "node:http";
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
        if (params.text === "slow-ignores-abort") {
          await new Promise<void>((resolve) => releases.push(resolve));
        }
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

  it("closes a superseded check even when its rules finish normally", async () => {
    const first = post({ text: "slow-ignores-abort", documentId: "doc-late" }).then(
      () => "answered",
      () => "closed",
    );
    await waitFor(() => seen.length === 1);
    await (await post({ text: "fast", documentId: "doc-late" })).json();
    releases.forEach((r) => r());
    const timeout = new Promise((r) => setTimeout(() => r("hung"), 2000));
    expect(await Promise.race([first, timeout])).toBe("closed");
  });

  it("forgets a document once its check has finished", async () => {
    const { latestByDoc } = server as unknown as { latestByDoc: Map<string, unknown> };
    await (await post({ text: "hello", documentId: "doc-done" })).json();
    await waitFor(() => !latestByDoc.has("doc-done"));
  });

  it("refuses requests from websites but not from the extension or command line", async () => {
    const from = async (origin?: string) =>
      (
        await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "text/plain", ...(origin ? { Origin: origin } : {}) },
          body: '{"text":"hello"}',
        })
      ).status;
    expect(await from("https://evil.example")).toBe(403);
    expect(await from("http://localhost.evil.example")).toBe(403);
    expect(await from("null")).toBe(403);
    expect(seen).toHaveLength(0);
    expect(await from("chrome-extension://abcdefghijklmnopabcdefghijklmnop")).toBe(200);
    expect(await from("http://localhost:3000")).toBe(200);
    expect(await from()).toBe(200);
  });

  it("keeps the connection usable after an oversized body", async () => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const send = (body: string) =>
      new Promise<number | undefined>((resolve, reject) => {
        const req = http.request(url, { method: "POST", agent, timeout: 2000 }, (res) => {
          res.resume().on("end", () => resolve(res.statusCode));
        });
        req.on("timeout", () => req.destroy(new Error("hung"))).on("error", reject);
        req.end(body);
      });
    try {
      expect(await send(JSON.stringify({ text: "a b ".repeat(750_000) }))).toBe(400);
      for (let i = 0; i < 3; i++) expect(await send('{"text":"hello"}')).toBe(200);
    } finally {
      agent.destroy();
    }
  });

  it("rejects an invalid documentId without touching the rules checker", async () => {
    const res = await post({ text: "hello", documentId: 42 });
    expect(res.status).toBe(400);
    expect(seen).toHaveLength(0);
  });
});
