# Requests from EXTENSION

The contract (`docs/CONTRACT.md`) is frozen and the extension works with it as it is. Nothing here blocks the
extension. These are observations for the engine side, measured from the extension (see `PERF.md`).

## 1. `/rewrite` doesn't stream until the answer is nearly finished (2026-11-13) — RESOLVED 2026-11-16

Fixed on the engine side: fast rewrites now start from whichever of Haiku 5.5 and the existing
fast fallback produces the first content token, and SSE deltas are flushed with TCP_NODELAY.
Direct HTTP measurement went from 1.5–2.8 s to ~0.76 s p50 for the first token (occasional
samples still exceed 1 s under proxy load). The extension card now shows the live stream and
first-token timing. No contract change was needed; the additive engine note is in
`docs/engine/REQUESTS.md` on the engine branch.

Measured directly over HTTP: `/rewrite` (quality fast) sends its first `delta` at about 1.8 s and `done` at about
2.0 s. `/reply` on the same engine sends its first delta at about 0.37 s. So the rewrite preview appears all at
once instead of word by word. If the rewrite path buffers the model's output (e.g. to validate or clean it), sending
deltas as they come would make the preview feel much faster. No contract change is needed.

## 2. `/check` is at or over the 4 s target (2026-11-13)

3 samples each: 1,000 words took 4.0 s median and 100 words took 5.0 s median. The extension doesn't wait on
`/check` for underlines (those come from `/check/fast`), but the side panel's score and tone arrive later than the
target.

## Contract notes (no change requested)

- The extension sends `language` and `dictionary` on every `/check/fast` and `/check`, and `goals` on `/check`,
  `/rewrite` and `/reply`. It sends `quality` only on `/rewrite` and `/reply`.
- `/stats/event` is sent with `type: "rewrite"` when a rewrite or reply result is used (Replace / Insert).
