import { describe, expect, it } from "vitest";
import { SseParser } from "../../src/shared/sse";

describe("SseParser", () => {
  it("parses deltas split across chunks and CRLF endings", () => {
    const p = new SseParser();
    const evs = [...p.push('data: {"del'), ...p.push('ta":"Hel"}\r\n\r\ndata: {"delta":"lo"}\n\n'), ...p.push('data: {"done":true}\n\n')];
    expect(evs).toEqual([{ delta: "Hel" }, { delta: "lo" }, { done: true }]);
  });
  it("handles errors, comments and a final event without blank line", () => {
    const p = new SseParser();
    expect(p.push(": keepalive\n\ndata: {\"error\":\"boom\"}")).toEqual([]);
    expect(p.end()).toEqual([{ error: "boom" }]);
  });
});

describe("SseParser edge cases", () => {
  const all = (chunks: string[]) => {
    const p = new SseParser();
    return [...chunks.flatMap((c) => p.push(c)), ...p.end()];
  };

  it("parses the exact framing the engine sends (data: {json}\\n\\n)", () => {
    expect(all(['data: {"delta":"Hi"}\n\ndata: {"delta":" there"}\n\ndata: {"done":true}\n\n'])).toEqual([{ delta: "Hi" }, { delta: " there" }, { done: true }]);
  });
  it("survives every possible chunk split of a stream", () => {
    const stream = 'data: {"delta":"a\\nb"}\r\n\r\ndata: {"delta":"😀"}\n\n: ping\n\ndata: {"done":true}\n\n';
    const want = [{ delta: "a\nb" }, { delta: "😀" }, { done: true }];
    for (let i = 0; i <= stream.length; i++) {
      for (let j = i; j <= stream.length; j += 7) expect(all([stream.slice(0, i), stream.slice(i, j), stream.slice(j)]), `${i}/${j}`).toEqual(want);
    }
  });
  it("feeding one character at a time gives the same events", () => {
    const stream = 'data: {"delta":"x"}\r\n\r\ndata: {"error":"boom"}\r\n\r\n';
    expect(all(stream.split(""))).toEqual([{ delta: "x" }, { error: "boom" }]);
  });
  it("supports bare \\r line endings", () => {
    expect(all(['data: {"delta":"x"}\r\rdata: {"done":true}\r\r'])).toEqual([{ delta: "x" }, { done: true }]);
  });
  it("joins multi-line data fields with \\n", () => {
    expect(all(['data: {"delta":\ndata: "joined"}\n\n'])).toEqual([{ delta: "joined" }]);
  });
  it("accepts data without the optional space and ignores other fields", () => {
    expect(all(['event: message\nid: 7\nretry: 100\ndata:{"delta":"y"}\n\n'])).toEqual([{ delta: "y" }]);
  });
  it("maps [DONE] to done and skips malformed or unknown payloads", () => {
    expect(all(["data: not json\n\ndata: {\"other\":1}\n\ndata: [DONE]\n\n"])).toEqual([{ done: true }]);
  });
  it("blank lines without data dispatch nothing", () => {
    expect(all(["\n\n\n", ": comment only\n\n"])).toEqual([]);
  });
  // Regression: a "\r\n" split across chunks between two data lines used to end the event early.
  it("keeps a CRLF split across chunks as one line ending (two data lines, one event)", () => {
    // "data: a\r" | "\ndata: b\r\n\r\n" must be ONE event whose data is "a\nb".
    expect(all(['data: {"delta":\r', '\ndata: "ab"}\r\n\r\n'])).toEqual([{ delta: "ab" }]);
  });
});
