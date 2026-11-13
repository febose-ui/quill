# Quill extension: performance

Measured 2026-11-13 on an Apple M4 (10 cores, 16 GB), macOS 26.6.1, Node 24.22, Playwright 1.64 with its headless
Chromium (revision 1248), using the unpacked extension from `packages/extension/dist`. The real engine was the
merged `engine` branch running under its LaunchAgent (`/health` → `{"ok":true,"version":"0.1.0","rules":true,"ai":true}`),
with models reached through CLIProxyAPI.

How to reproduce:

```bash
cd packages/extension
node scripts/perf-engine.mjs                                        # engine endpoints, direct HTTP
QUILL_PERF=1 QUILL_ENGINE=real npx playwright test perf --workers=1   # in the browser, real engine
QUILL_PERF=1 npx playwright test perf --workers=1                     # same, mock engine (extension cost only)
```

## What you feel while writing (real engine, in the browser)

| Measurement | median | p90 | n |
|---|---:|---:|---:|
| Typo typed → its red underline is on screen | **379 ms** | 393 ms | 7 |
| Stop typing → score and tone in the side panel (1.5 s pause is by design) | **5.0 s** | 5.1 s | 4 |
| Rewrite: click "Improve" (quality fast) → first words on screen | **2.7 s** | 3.0 s | 4 |
| Rewrite: click → complete | 2.7 s | 3.0 s | 4 |
| Keystroke → next paint, 2,000-word textarea, typing mid-document, **Quill on** | **13 ms** | 20 ms | 26 |
| same, Quill off (browser baseline) | 6 ms | 16 ms | 26 |
| Keystroke → next paint, 2,000-word contenteditable, mid-document, **Quill on** | **14 ms** | 17 ms | 26 |
| same, Quill off | 5 ms | 16 ms | 26 |

How the 379 ms breaks down: the last keystroke restarts the 250 ms debounce, then `/check/fast` takes about 60 ms on a
short text, then relay and drawing. Against the mock engine the same measurement is 358 ms, so rendering and messaging
add about 20 ms.

Typing never waits for the engine. Underlines move with the text locally (edits shift suggestions before the next
check answers), and all DOM reads and writes are batched into one animation frame. With 300 underlines in a
2,000-word field, typing stays within one frame (16.7 ms) of the browser's own baseline, and the Playwright suite
asserts there are no long tasks (> 50 ms) while typing.

Rewrite and score latency is almost entirely the model. Against the mock, click → first words is 11 ms and pause →
score is 1.8 s (1.5 s of that is the debounce).

## Typing smoothness under load (`test/e2e/typing-smooth.spec.ts`, runs in every e2e run)

200 characters typed at 20 ms each in the middle of a 2,000-word field, in the default suite, with the real engine
(the mock gives the same numbers within 0.5 ms). The test first proves its long-task observer catches a deliberate
120 ms task, so "0 long tasks" is a real measurement.

| Field | Long tasks | Frame gap p95 / max | Keystroke → underline moved, p50 / p95 | Keystroke → underline painted, p50 / p95 |
|---|---:|---:|---:|---:|
| textarea | 0 | 16.7 / 16.8 ms | 9.5 / 17.1 ms | 26.1 / 33.9 ms |
| contenteditable | 0 | 16.7 / 16.8 ms | 9.7 / 17.0 ms | 26.4 / 33.9 ms |

No dropped frames at 60 Hz: underlines move within the frame after the keystroke and are on screen one frame later.

## Engine endpoints (direct HTTP, from `scripts/perf-engine.mjs`)

| Measurement | n | median ms | p90 ms | min | max |
|---|---:|---:|---:|---:|---:|
| GET /health | 5 | 2.9 | 5.1 | 2.1 | 5.1 |
| POST /check/fast, 100 words (new text) | 5 | 53 | 101 | 45 | 101 |
| POST /check/fast, 1,000 words (new text) | 5 | 213 | 308 | 170 | 308 |
| POST /check/fast, 1,000 words, one word changed (typing) | 5 | 63 | 102 | 49 | 102 |
| POST /check/fast, 1,000 words, unchanged (cache) | 5 | 1.8 | 2.2 | 1.6 | 2.2 |
| POST /check (rules + AI), 100 words | 3 | 4956 | 5156 | 3765 | 5156 |
| POST /check (rules + AI), 1,000 words | 3 | 4014 | 4191 | 3316 | 4191 |
| POST /explain | 3 | 1703 | 1798 | 1694 | 1798 |
| POST /rewrite improve, fast: first token | 3 | 1805 | 2790 | 1587 | 2790 |
| POST /rewrite improve, fast: complete | 3 | 1989 | 2790 | 1678 | 2790 |
| POST /rewrite improve, best: first token | 3 | 2522 | 3172 | 1716 | 3172 |
| POST /rewrite improve, best: complete | 3 | 2804 | 3331 | 1932 | 3331 |
| POST /rewrite improve, think: first token | 3 | 6878 | 7116 | 6499 | 7116 |
| POST /rewrite improve, think: complete | 3 | 6930 | 7179 | 6500 | 7179 |
| POST /reply, fast: first token | 3 | 365 | 516 | 363 | 516 |
| POST /reply, fast: complete | 3 | 703 | 861 | 693 | 861 |
| GET /stats/weekly | 5 | 0.7 | 1.2 | 0.5 | 1.2 |

Against the contract's targets:

- `/check/fast` < 300 ms for 1,000 words: met for typing (63 ms) and the cache; a brand-new 1,000-word text is
  213 ms median, 308 ms worst of 5.
- `/check` < 4 s: about at the limit (4.0 s for 1,000 words, 5.0 s for 100 words in this run).

Observations for the engine side (not changeable from the extension; noted in `docs/extension/REQUESTS.md`):

- `/rewrite` streams its first token only shortly before it completes (fast: 1.8 s first token, 2.0 s complete),
  while `/reply` streams from 365 ms. The rewrite preview therefore appears all at once rather than word by word.
  The extension renders deltas as they arrive, as the mock-engine tests show.
- `/check` for a short text is slower than for a long one in this run (5.0 s vs 4.0 s, 3 samples each), which
  suggests the time is dominated by the model call rather than the text size.

## History

- Before the fix in `src/content/inline/session.ts` (underline nodes keyed by suggestion id instead of position),
  typing in the middle of a 2,000-word textarea rebuilt every underline after the caret on each keystroke:
  keystroke → paint was 241 ms median and 638 ms p90 (contenteditable: 94 / 513 ms). It is now 13 / 20 ms.
