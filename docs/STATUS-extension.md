EXTENSION DONE

# STATUS — EXTENSION

Last update: 2026-11-16 (Quill improvement run, tasks 1–9).

Load it: `brave://extensions` → Developer mode → Load unpacked → `/Users/ops/quill/packages/extension/dist`
(details in `docs/extension/INSTALL.md`).

## Before / after (this run)

All numbers are from headless, mock-engine specs unless marked otherwise. "Before" is the
fresh baseline measured this morning; "After" is after tasks 1–9 with all tests green.

| Measurement | Before | After | Target |
|---|---:|---:|---|
| Unit tests (`npx vitest run`) | 247 passed / 15 files | **262 passed / 18 files** | green |
| Typecheck (`tsc --noEmit`) | 0 errors | **0 errors** | green |
| Keystroke → typo underline visible (median) | 543 ms (p90 1622 ms) | **171 ms (p90 180 ms)** | <150 ms after the pause |
| Pause → score + tone in side panel | 1994 ms | **1815 ms** | lower is better |
| Rewrite click → first words (mock) | 56 ms | **14 ms** | model-bound on real engine |
| Keydown → paint, 2,000-word textarea, Quill on | 21 ms | **12 ms** | ~browser baseline (5 ms) |
| Keydown → paint, 2,000-word contenteditable, Quill on | 25 ms | **12 ms** | ~browser baseline (5 ms) |
| Long tasks while typing 200 chars (textarea / CE) | 0 / 0 | **0 / 0** | 0 |
| Frame gap p95 while typing | 16.8 ms | **16.8 ms** | 16.7 ms (60 Hz) |
| Key → underline painted p50 | 25.9 / 26 ms | **25.9 / 25.5 ms** | one frame |

The underline improvement comes from a 70 ms fast debounce (was 250 ms) plus an optional
`visibleRange` hint that makes the engine check visible paragraphs first. Typing smoothness was
not traded away: long tasks stayed at zero and per-frame paint time improved.

## What changed in this run

- **Streaming card**: the rewrite result now renders each SSE delta as it arrives and shows a
  live "Streaming live · first token 0.8s · N tokens" badge, so token-by-token output is visible.
- **Speed**: 70 ms fast debounce, visible-range hint sent on `/check/fast`.
- **Learning**: accepts/dismisses carry the suggestion fingerprint; "Never show this again" on
  both the hover card and side-panel card mutes a pattern in the engine (accepting unmutes it).
- **Cards**: score at the top, one-line reason, before → after, Accept / Dismiss / Never,
  Accept all correctness, Tab = accept, Esc = dismiss.
- **New features**: per-site goals (`siteProfiles`, with casual defaults available for Slack and
  X in Settings → Sites), full-text "Improve it" from the side panel, and "Sound like me", which
  builds a custom-rewrite instruction from rewrites the user kept.
- **Polish**: clearer offline message (including why the engine is local), empty state with the
  document score, dark-mode coverage verified by tests.
- **Personal dictionary**: add / remove / search / import / export already existed and is covered
  by the options tests; unchanged in this run.

## Verification (final run)

| Check | Result |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` | 0 errors |
| `npx vitest run` | 262 passed (18 files) |
| `npx playwright test --workers=2` (full e2e, mock engine) | **214 passed, 10 skipped, 0 failed** |
| `QUILL_PERF=1 npx playwright test perf typing-smooth --workers=1` | 6 passed |
| `npx playwright test smoke --workers=1` (rebuilt dist) | 1 passed — extension loads, service worker reaches the engine, content script answers |

Skipped tests remain deliberate: opt-in perf measurements and real-engine-only cases.

## Not done / limitations (honest)

- Live logged-in sites were not driven in this environment (no sessions for Gmail, Notion, X,
  Slack, ChatGPT, Google Docs). Local fixtures with the same editor frameworks are used instead.
- Real-engine `/rewrite` first token improved from 1.5–2.8 s to ~0.76 s p50 (direct measurement),
  but occasional samples still exceed 1 s under proxy load. See `docs/extension/REQUESTS.md`.

## Needs owner

- Spot-check Gmail / Notion / X / Slack in a logged-in Brave (underline, Accept, Ctrl+Z).
- Try the real Google Docs 5-minute checklist at the end of `docs/extension/GOOGLE_DOCS.md`.
