# mac-selection wire protocol

The helper is a long-running process. It reads **one JSON request per line** from
stdin and writes **exactly one JSON response per line** to stdout. This is
newline-delimited JSON (NDJSON): the stream is a sequence of compact, single-line
JSON values separated by `\n`. Nothing other than response lines is ever written
to stdout, so callers can parse one line at a time.

All values are local. The helper uses the macOS Accessibility API and performs no
network I/O.

## Commands

| Command             | Request line                           | Response line                  |
| ------------------- | -------------------------------------- | ------------------------------ |
| `get_selection`     | `{"cmd":"get_selection"}`              | `{"text":…,"start":…,"end":…}` |
| `replace_selection` | `{"cmd":"replace_selection","text":…}` | `{"ok":true}`                  |

### `get_selection`

Reads the text selected in the element that currently has keyboard focus, across
all applications (system-wide).

Response fields:

- `text` (string) — the selected text.
- `start` (integer) — inclusive start offset of the selection.
- `end` (integer) — exclusive end offset of the selection.

`start` and `end` are UTF-16 offsets into the focused element's full text value,
and `text` equals that value sliced from `start` to `end`. When an application
exposes its selection directly these come from the `AXSelectedTextRange`
attribute; otherwise the helper slices the element's value with the same range.

### `replace_selection`

Replaces the current selection in the focused element with `text`.

- `text` (string) — the replacement text. Required.
- `expected` (string) — optional. When present, the text is written only if the
  current selection still holds exactly this text (line-ending style aside).
- Response `{"ok":true}` on success. If the replacement could not be applied, the
  response is `{"ok":false}` (the same shape, with a false value).

## Error responses

Any failure is reported as a single object with an `error` string. Empty or
whitespace-only input lines are ignored (they produce no response).

- `{"error":"invalid_json"}` — the line was not a valid request object.
- `{"error":"accessibility_not_authorized"}` — Accessibility permission has not
  been granted (see README).
- `{"error":"selection_unavailable"}` — no focused element or no readable
  selection was found.
- `{"error":"selection_changed"}` — `expected` was sent and the selection now
  holds something else. Nothing was written.
- `{"error":"missing_text"}` — `replace_selection` was sent without `text`.
- `{"error":"unknown_command"}` — unrecognised `cmd` value.

## Example session

The following two request lines on stdin:

```text
{"cmd":"get_selection"}
{"cmd":"replace_selection","text":"Hello Quill"}
```

produce two response lines on stdout, for example:

```text
{"text":"Hello world","start":0,"end":5}
{"ok":true}
```

The TypeScript contract (message types, canonical examples, and runtime shape
guards) lives in `protocol.ts`, with coverage in `protocol.test.ts`.
