ENGINE DONE

# Quill Engine Status

## Checklist
- [x] **Rules checker (`packages/engine/src/rules/languagetool.ts`)**: LanguageTool 6.6 standalone server jar managed locally via Java (`/opt/homebrew/opt/openjdk@21/bin/java`), `packages/engine/scripts/setup.sh` downloads into `packages/engine/vendor` (gitignored), verifies SHA-256, and is idempotent. Picky mode, `en-US`/`en-GB`/`auto` (with `preferredVariants`), noisy rules disabled, personal dictionary respected, categories mapped to `correctness`/`clarity`/`engagement`/`delivery`.
- [x] **AI layer (`packages/engine/src/ai/`)**: CLIProxyAPI (`http://127.0.0.1:8317/v1/chat/completions`, key read at runtime from `/opt/homebrew/etc/cliproxyapi.conf` and never printed/committed), persistent `undici` keep-alive pool, strict JSON output, exact UTF-16 offset validation (non-matching offsets dropped), deduplication/merging/ranking with rules, 0–100 score, tone labels with emoji and confidence, readability, word count, reading time.
- [x] **Streaming & Stats (`packages/engine/src/server.ts`, `packages/engine/src/stats/db.ts`)**: `/rewrite` (all 9 modes + custom instruction) and `/reply` streaming SSE (`data: {"delta":...}` then `data: {"done":true}` or `data: {"error":...}`), `fast`/`best`/`think` quality routing (`claude-haiku-5-5` with 2s TTFT / 429 / error fallback to `gemini-3.5-flash-lite`; `claude-opus-5-5`; `gemini-4-hydrogen-xhigh`), upstream abort on client disconnect, `/explain`, `/stats/event` & `/stats/weekly` persisted in SQLite (`packages/engine/data/quill.db`, gitignored).
- [x] **Speed**: `/check/fast` caches full text and individual paragraphs by hash, batches uncached paragraphs concurrently across LanguageTool threads, and maintains HTTP keep-alive to both LanguageTool and CLIProxyAPI (120.3 ms observed on live 1,000-word incremental check; cold 1,080-word uncached check takes ~472 ms on initial pass before paragraph cache is populated).
- [x] **Background service**: `pnpm --filter engine start`, `packages/engine/scripts/install-launchd.sh` (`local.quill.engine` LaunchAgent, auto-starts at login, logs to `~/Library/Logs/Quill/engine.log`). Installed, running, and `/health` confirmed `{"ok":true,"version":"0.1.0","rules":true,"ai":true}`.
- [x] **Tests (`packages/engine/tests/`)**: `pnpm --filter engine test` — 4/4 files, 17/17 tests passing (contract coverage for every endpoint and field, UTF-16 emoji/unicode offsets, fake proxy 429/2s-TTFT fallback, client-disconnect abort, SSE format, SQLite stats).
- [x] **Eval suite (`packages/engine/evals/`)**: 160 real-style texts (32 each across emails, essays, tweets, Slack messages, cover letters) with expected fixes + `run-evals.ts` scoring precision/recall/latency across `claude-haiku-5-5`, `claude-opus-5-5`, and `gemini-4-hydrogen-xhigh`; results and honest fast-path weakness analysis in `docs/engine/EVALS.md`.
- [x] **README**: `packages/engine/README.md` covering setup, build, start, stop, restart, logs, tests, and evals.

## Not done / Known limitations
- Cold uncached `/check/fast` on a brand-new 1,000-word document takes ~472 ms on LanguageTool 6.6 `picky` mode; incremental edits (changed paragraphs only) take ~28–120 ms and cached checks take < 1 ms.
- As documented in `docs/engine/EVALS.md`, `claude-haiku-5-5` is weakest on `delivery` recall (58.3%) and `cover_letter` recall (63.2%) compared to `claude-opus-5-5` (97.9% overall recall) and `gemini-4-hydrogen-xhigh` (95.9% overall recall).

## Needs owner
- None.
