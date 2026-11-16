# Quill mac-selection helper

A small, offline helper for the Quill macOS menu-bar app. It reads and replaces
the system-wide selected text through the macOS Accessibility API and speaks a
newline-delimited JSON protocol over stdin/stdout. It contains no networking and
no AI/model code — all behaviour is deterministic and local.

## Accessibility permission (required)

The macOS Accessibility API is protected. Before the helper can read or replace
text, the process that hosts it must be trusted:

1. Open **System Settings → Privacy & Security → Accessibility**.
2. Add the app that launches the helper (for example `Quill.app`), or the helper
   binary itself, and enable its toggle.
3. Restart the host app if it was already running.

The helper checks `AXIsProcessTrusted()` on every request. Until permission is
granted it responds with `{"error":"accessibility_not_authorized"}`. Denying or
revoking the permission disables selection reading and replacement; the rest of
Quill continues to work offline.

## Build

Requires macOS and the Xcode command-line tools (`swiftc`). No package manager
or third-party dependency is needed, and the build is fully offline.

```sh
./build.sh                    # writes ./quill-selection (the path Rust spawns)
./build.sh /path/to/output    # custom output path
```

## Run

The helper is a filter: feed it one request per line on stdin and read one
response per line on stdout.

```sh
printf '%s\n' '{"cmd":"get_selection"}' | ./quill-selection
```

See [PROTOCOL.md](./PROTOCOL.md) for the full request/response contract, error
values, and an example session. The `protocol.ts` module is the TypeScript side
of that contract and `protocol.test.ts` validates the example JSON shapes.
