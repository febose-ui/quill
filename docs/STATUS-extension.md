# STATUS — EXTENSION

Last update: 2026-11-13 18:23

## Done
- Foundation: package (npm, TS, Vite, Preact), build script → `packages/extension/dist`, MV3 manifest, original icon set.
- Service worker: engine client for every contract endpoint, SSE relay, side-panel hub, keyboard command, toolbar badge.
- Contract types, settings store, SSE parser, field adapters (textarea/input mirror, contenteditable text model, apply-fix strategies).
- Mock engine (`test/mock-engine`) implementing docs/CONTRACT.md.
- Playwright harness loading the unpacked extension headless; smoke test green (1/1).

## In progress
- Inline underlines/badge/hover card, rewrite toolbar + reply, side panel, popup/options, Google Docs mode, editor-compat tests.

## Blockers
- None.

## Needs owner
- Nothing yet.
