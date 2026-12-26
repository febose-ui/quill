import { describe, expect, it } from "vitest";
import { parseAiPayload } from "../src/ai/analyzer.js";

const entry = (original: string) => ({ p: 0, original, replacements: ["x"], message: 'Say "x" {not} [this].' });
const reply = JSON.stringify({ suggestions: [entry("one"), entry("two"), entry("three")], tone: [] });
const originals = (raw: string) => parseAiPayload(raw)?.suggestions?.map((s) => s.original);

describe("parseAiPayload", () => {
  it.each([
    ["plain JSON", reply],
    ["a fenced reply", `\`\`\`json\n${reply}\n\`\`\``],
    ["chatter around the JSON", `Here you go:\n${reply}\nHope that helps!`],
  ])("reads %s", (_name, raw) => expect(originals(raw)).toEqual(["one", "two", "three"]));

  it("keeps the whole suggestions of a reply cut off mid-entry", () => {
    expect(originals(reply.slice(0, reply.indexOf("three") + 2))).toEqual(["one", "two"]);
  });

  it("skips one malformed entry", () => {
    expect(originals(reply.replace('"two"', "two"))).toEqual(["one", "three"]);
  });

  it("accepts a trailing comma", () => {
    expect(originals(reply.replace("}],", "},],"))).toEqual(["one", "two", "three"]);
  });

  it.each(['{"suggestions":{"original":"one"},"tone":"warm"}', '{"suggestions":null}', "{}"])(
    "treats %s as no suggestions",
    (raw) => expect(parseAiPayload(raw)).toEqual({ suggestions: [], tone: [] }),
  );

  it.each(["", "I could not find any issues.", "{ not json"])("rejects %j", (raw) =>
    expect(parseAiPayload(raw)).toBeNull(),
  );
});
