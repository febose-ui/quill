import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RulesChecker } from "../src/rules/languagetool.js";
import type { Goals, Suggestion } from "../src/types.js";

const goals = (formality: Goals["formality"]): Goals => ({
  audience: "general",
  formality,
  domain: "general",
  intent: "inform",
});

describe("RulesChecker caching and incremental re-check", () => {
  let lt: http.Server;
  let checker: RulesChecker;
  let checkRequests = 0;

  beforeAll(async () => {
    lt = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/v2/languages") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end("[]");
        return;
      }
      if (req.method === "POST" && req.url?.startsWith("/v2/check")) {
        checkRequests++;
        // Drain the body so the connection stays reusable.
        req.resume();
        req.on("end", () => {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ matches: [] }));
        });
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((resolve) => lt.listen(0, "127.0.0.1", resolve));
    const port = (lt.address() as AddressInfo).port;
    checker = new RulesChecker({ ltHost: "127.0.0.1", ltPort: port });
  });

  afterAll(async () => {
    await checker.stop();
    await new Promise<void>((resolve) => lt.close(() => resolve()));
  });

  beforeEach(() => {
    checker.clearCaches();
    checkRequests = 0;
  });

  const doc = () =>
    "Alpha apples ripen quickly.\n\nBravo bicycles roll smoothly.\n\nCharlie clouds drift slowly.";

  it("checks all unique paragraphs once, then serves warm checks from cache", async () => {
    const text = doc();
    const first = await checker.check({ text, language: "en-US" });
    expect(first).toEqual([]);
    const afterFirst = checkRequests;
    expect(afterFirst).toBeGreaterThan(0);

    await checker.check({ text, language: "en-US" });
    expect(checkRequests).toBe(afterFirst); // no LT calls on a warm cache hit
  });

  it("re-checks only the one changed paragraph on an incremental edit", async () => {
    const text = doc();
    await checker.check({ text, language: "en-US", documentId: "doc-1" });
    const afterFirst = checkRequests;

    // Change only the middle paragraph.
    const edited = text.replace("Bravo bicycles", "Bravo shiny bicycles");
    await checker.check({ text: edited, language: "en-US", documentId: "doc-1" });

    expect(checkRequests - afterFirst).toBe(1);
  });

  it("returns style suggestions for the current goals, not a stale cached result", async () => {
    const text = "Yo guys, please review this draft.";

    const informal = await checker.check({
      text,
      language: "en-US",
      goals: goals("informal"),
    });
    expect(informal.some((s) => s.title === "Informal greeting")).toBe(false);

    // Same text, different goals: the frozen-contract old docCache key was
    // `${lang}:${sha256(text)}` and returned the informal result here.
    const formal: Suggestion[] = await checker.check({
      text,
      language: "en-US",
      goals: goals("formal"),
    });
    expect(formal.some((s) => s.title === "Informal greeting")).toBe(true);
  });
});
