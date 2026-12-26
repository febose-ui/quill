import { describe, expect, it } from 'vitest';
import {
  exampleGetSelectionRequest,
  exampleOkResponse,
  exampleReplaceSelectionRequest,
  exampleRequestLines,
  exampleResponseLines,
  exampleSelectionResponse,
  isErrorResponse,
  isOkResponse,
  isSelectionReply,
  isSelectionRequest,
  isSelectionResponse,
  parseJsonLine,
} from './protocol';

describe('mac-selection NDJSON protocol contract', () => {
  it('matches the exact example lines from the spec', () => {
    expect(exampleRequestLines).toEqual([
      '{"cmd":"get_selection"}',
      '{"cmd":"replace_selection","text":"Hello Quill"}',
    ]);
    expect(exampleResponseLines).toEqual([
      '{"text":"Hello world","start":0,"end":5}',
      '{"ok":true}',
    ]);
  });

  it('validates the get_selection request shape', () => {
    const parsed = parseJsonLine('{"cmd":"get_selection"}');
    expect(parsed).toEqual({ cmd: 'get_selection' });
    expect(isSelectionRequest(parsed)).toBe(true);
    expect(Object.keys(exampleGetSelectionRequest).sort()).toEqual(['cmd']);
  });

  it('validates the replace_selection request shape', () => {
    const parsed = parseJsonLine('{"cmd":"replace_selection","text":"Hello Quill"}');
    expect(parsed).toEqual({ cmd: 'replace_selection', text: 'Hello Quill' });
    expect(isSelectionRequest(parsed)).toBe(true);
    expect(Object.keys(exampleReplaceSelectionRequest).sort()).toEqual(['cmd', 'text']);
  });

  it('accepts an optional expected text on replace_selection', () => {
    const request = { cmd: 'replace_selection', text: 'the', expected: 'teh' };
    expect(isSelectionRequest(request)).toBe(true);
    expect(isSelectionRequest({ ...request, expected: 3 })).toBe(false);
  });

  it('validates the get_selection response shape', () => {
    const parsed = parseJsonLine('{"text":"Hello world","start":0,"end":5}');
    expect(parsed).toEqual({ text: 'Hello world', start: 0, end: 5 });
    expect(isSelectionResponse(parsed)).toBe(true);
    expect(Object.keys(exampleSelectionResponse).sort()).toEqual(['end', 'start', 'text']);
    expect(exampleSelectionResponse.end).toBeGreaterThanOrEqual(exampleSelectionResponse.start);
  });

  it('validates the replace_selection response shape', () => {
    const parsed = parseJsonLine('{"ok":true}');
    expect(parsed).toEqual({ ok: true });
    expect(isOkResponse(parsed)).toBe(true);
    expect(Object.keys(exampleOkResponse)).toEqual(['ok']);
    expect(exampleOkResponse.ok).toBe(true);
  });

  it('rejects malformed request shapes', () => {
    expect(isSelectionRequest({ cmd: 'nope' })).toBe(false);
    expect(isSelectionRequest({ cmd: 'replace_selection', text: 42 })).toBe(false);
    expect(isSelectionRequest('get_selection')).toBe(false);
    expect(isSelectionRequest(null)).toBe(false);
  });

  it('tolerates extra keys like the Swift JSONDecoder does', () => {
    expect(isSelectionRequest({ cmd: 'get_selection', ignored: true })).toBe(true);
  });

  it('rejects malformed selection responses', () => {
    expect(isSelectionResponse({ text: 'x', start: -1, end: 0 })).toBe(false);
    expect(isSelectionResponse({ text: 'x', start: 3, end: 1 })).toBe(false);
    expect(isSelectionResponse({ text: 'x', start: 1.5, end: 2 })).toBe(false);
    expect(isSelectionResponse({ text: 5, start: 0, end: 1 })).toBe(false);
    expect(isSelectionResponse({ start: 0, end: 1 })).toBe(false);
    expect(isSelectionResponse([])).toBe(false);
  });

  it('distinguishes ok, error, and selection replies', () => {
    const error = { error: 'selection_unavailable' };
    expect(isErrorResponse(error)).toBe(true);
    expect(isErrorResponse({ error: 42 })).toBe(false);
    expect(isOkResponse({ ok: false })).toBe(false);
    expect(isSelectionReply(exampleSelectionResponse)).toBe(true);
    expect(isSelectionReply(exampleOkResponse)).toBe(true);
    expect(isSelectionReply(error)).toBe(true);
    expect(isSelectionReply({ unknown: true })).toBe(false);
  });
});
