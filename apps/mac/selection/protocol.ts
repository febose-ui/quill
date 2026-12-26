/**
 * TypeScript side of the mac-selection wire contract.
 *
 * The Swift helper reads one JSON request per line from stdin and writes one
 * JSON response per line to stdout (newline-delimited JSON). This module is
 * pure: it defines the message shapes, canonical examples, and runtime shape
 * guards. It performs no I/O and is shared by the contract tests and any
 * in-repo consumer of the helper.
 */

export interface GetSelectionRequest {
  cmd: 'get_selection';
}

export interface ReplaceSelectionRequest {
  cmd: 'replace_selection';
  text: string;
  /** Write only while the selection still holds this text. */
  expected?: string;
}

export type SelectionRequest = GetSelectionRequest | ReplaceSelectionRequest;

/** `start` is inclusive, `end` is exclusive; both are UTF-16 offsets into the
 * focused element's value. `text === value.slice(start, end)`. */
export interface SelectionResponse {
  text: string;
  start: number;
  end: number;
}

export interface OkResponse {
  ok: true;
}

export interface ErrorResponse {
  error: string;
}

export type SelectionReply = SelectionResponse | OkResponse | ErrorResponse;

// Canonical examples. These mirror the JSON lines documented in PROTOCOL.md
// and the acceptance examples in docs/TASKS.md.
export const exampleGetSelectionRequest: GetSelectionRequest = { cmd: 'get_selection' };
export const exampleSelectionResponse: SelectionResponse = {
  text: 'Hello world',
  start: 0,
  end: 5,
};
export const exampleReplaceSelectionRequest: ReplaceSelectionRequest = {
  cmd: 'replace_selection',
  text: 'Hello Quill',
};
export const exampleOkResponse: OkResponse = { ok: true };

export const exampleRequestLines: readonly string[] = [
  JSON.stringify(exampleGetSelectionRequest),
  JSON.stringify(exampleReplaceSelectionRequest),
];

export const exampleResponseLines: readonly string[] = [
  JSON.stringify(exampleSelectionResponse),
  JSON.stringify(exampleOkResponse),
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse a single NDJSON line into an unknown value for shape validation. */
export function parseJsonLine(line: string): unknown {
  return JSON.parse(line) as unknown;
}

export function isSelectionRequest(value: unknown): value is SelectionRequest {
  if (!isRecord(value)) {
    return false;
  }
  if (value['cmd'] === 'get_selection') {
    return true;
  }
  return (
    value['cmd'] === 'replace_selection' &&
    typeof value['text'] === 'string' &&
    (value['expected'] === undefined || typeof value['expected'] === 'string')
  );
}

export function isSelectionResponse(value: unknown): value is SelectionResponse {
  if (!isRecord(value)) {
    return false;
  }
  const start = value['start'];
  const end = value['end'];
  return (
    typeof value['text'] === 'string' &&
    typeof start === 'number' &&
    Number.isInteger(start) &&
    start >= 0 &&
    typeof end === 'number' &&
    Number.isInteger(end) &&
    end >= start
  );
}

export function isOkResponse(value: unknown): value is OkResponse {
  return isRecord(value) && value['ok'] === true;
}

export function isErrorResponse(value: unknown): value is ErrorResponse {
  return isRecord(value) && typeof value['error'] === 'string';
}

export function isSelectionReply(value: unknown): value is SelectionReply {
  return isSelectionResponse(value) || isOkResponse(value) || isErrorResponse(value);
}
