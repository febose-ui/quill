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
