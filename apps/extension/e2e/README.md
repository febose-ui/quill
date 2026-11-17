# Q3 — Offline local-flow e2e harness

A happy-dom integration harness for Quill's local writing-assistant flow. It is
**fully offline**: no network calls, no model/AI code, and no `fetch`.

## Scope

It imports only modules that already exist on this branch:

- `@quill/core` — shared `Issue` types
- `@quill/extension/shared/messages` — the local `Message` contract and `isMessage`
- `@quill/extension/cards` — `renderSuggestionCard` / `createContractHandlers`
- `@quill/extension/gmail` — `isGmailCompose` / `observeGmailCompose`

It deliberately does **not** import `apps/extension/content` or
`apps/extension/background`, which other agents own. A small `EditorAdapter`
in `harness.ts` stands in for the content layer.

## Pieces

- `fixtures.ts` — a plain `<textarea>` fixture and a Gmail-like compose fixture
  (`.ark-apa-container` > `div[aria-label="Message Body"][contenteditable]`),
  plus a sample `spellingIssue` builder whose offsets slice the fixture text.
- `mockChrome.ts` — installs a recording stub for the global
  `chrome.runtime.sendMessage` and exposes the messages it captured.
- `harness.ts` — renders real suggestion cards wired to the mock message
  channel and to a local `applyReplacement` edit callback.
- `local-flow.test.ts` — the integration tests.

## Accept / Ignore / Add to dictionary

The shared message contract has no "apply replacement" message: Accept is a
local edit performed by the content script. The harness applies it to the
fixture editor and simulates the content layer's follow-up `CHECK_REQUEST`
through the same mocked channel, so all three card actions are observable as
messages:

| Action            | Recorded message                        |
| ----------------- | --------------------------------------- |
| Accept            | `CHECK_REQUEST` with the edited text    |
| Ignore            | `IGNORE_ISSUE` with rule id and offsets |
| Add to dictionary | `ADD_WORD` with the original word       |

## Run

From the repo root: `pnpm check` (or `pnpm vitest run apps/extension/e2e`).
