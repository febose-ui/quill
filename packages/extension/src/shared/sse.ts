import type { StreamEvent } from "./contract";

/**
 * Incremental parser for the engine's Server-Sent Events. Feed it decoded text
 * chunks as they arrive; it returns every complete `data:` payload parsed as JSON.
 * Handles \n, \r\n and \r line endings, multi-line data fields, comments and
 * events split across chunk boundaries.
 */
export class SseParser {
  private buf = "";
  private data: string[] = [];

  push(chunk: string): StreamEvent[] {
    this.buf += chunk;
    const out: StreamEvent[] = [];
    // Split on any line terminator, keep the trailing partial line in the buffer.
    // A lone "\r" at the end might be the first half of "\r\n": keep it buffered.
    const hold = this.buf.endsWith("\r");
    const lines = (hold ? this.buf.slice(0, -1) : this.buf).split(/\r\n|\r|\n/);
    this.buf = (lines.pop() ?? "") + (hold ? "\r" : "");
    for (const line of lines) this.line(line, out);
    return out;
  }

  /** Flush at end of stream (a final event without the blank line). */
  end(): StreamEvent[] {
    const out: StreamEvent[] = [];
    if (this.buf) this.line(this.buf.replace(/\r$/, ""), out);
    this.buf = "";
    this.line("", out);
    return out;
  }

  private line(line: string, out: StreamEvent[]) {
    if (line === "") {
      if (this.data.length) {
        const payload = this.data.join("\n");
        this.data = [];
        const ev = parsePayload(payload);
        if (ev) out.push(ev);
      }
      return;
    }
    if (line.startsWith(":")) return; // comment / keep-alive
    const idx = line.indexOf(":");
    const field = idx === -1 ? line : line.slice(0, idx);
    let value = idx === -1 ? "" : line.slice(idx + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") this.data.push(value);
  }
}

function parsePayload(payload: string): StreamEvent | null {
  if (payload === "[DONE]") return { done: true };
  try {
    const v = JSON.parse(payload) as Record<string, unknown>;
    if (typeof v.delta === "string") return { delta: v.delta };
    if (v.done === true) return { done: true };
    if (typeof v.error === "string") return { error: v.error };
    return null;
  } catch {
    return null;
  }
}
