# Privacy

Quill is free, private, and open-source. It comes in two browser-extension lanes
and a macOS app, and what each one does with your writing is set out here.

- **Offline-only** (`apps/extension`, and the macOS app): the **local-only**
  lane. It checks with **rule-based** code and bundled dictionaries, makes
  **no network** requests at all, and has **no telemetry**. Its extension
  declares no host permissions.
- **Engine-backed** (`packages/extension`): adds the local engine in
  `packages/engine` (rules, LanguageTool, writing statistics, rewrites,
  citations and originality) and, if you configure one, a model proxy. It still
  has **no telemetry**, and its rules and LanguageTool checks never leave your
  machine.

## What each lane can reach

- **Offline-only extension.** No network. Reading, checking and fixing happen
  in the browser tab, and the extension requests no access to any website's
  server.
- **Engine-backed extension.** It talks to the Quill engine on `127.0.0.1`
  (port 8730 by default), which you start yourself. Its host permissions are
  limited to `127.0.0.1`, `localhost` and Google Docs (`docs.google.com` and
  `*.googleusercontent.com`), the last only so it can read the document you
  have open in Google Docs when you use that feature. It listens for text
  edits on the pages you type in, and uses `clipboardWrite` when you ask it to
  insert into a Google Doc.
- **The engine itself.** It listens on `127.0.0.1` only and refuses requests
  from websites. LanguageTool runs as a child process on `127.0.0.1`.
- **macOS app.** Runs the offline core. The results window asks the selection
  helper only for the text you selected, and writes back only when you press
  Apply.

## AI is optional and off unless you configure it

Without a model proxy the engine reports `ai: false`, and AI features are not
available. If you set `QUILL_PROXY_BASE_URL` and `QUILL_PROXY_API_KEY` (for
example a local CLIProxyAPI at `http://127.0.0.1:8317/v1`), the engine sends
text to that OpenAI-compatible proxy: the text being checked for AI
suggestions, the passage you rewrite or reply to, and the suggestion you ask
to explain, together with whatever goals or voice you chose. Whether that
proxy forwards the text anywhere else is up to how you configured it. Review
its privacy terms before enabling AI.

## What Quill stores, and where

In the browser extension (`chrome.storage.local`):

- Your settings: language, theme, goals, ignored sites, check switches.
- Your personal dictionary.
- Engine-backed lane only: snippets, per-site goal profiles, and **style
  samples**, which are short accepted rewrites kept only to match your voice
  in later AI rewrites.
- Offline-only lane: a daily word count log, so the side panel can show your
  weekly totals.

In the macOS app: your personal dictionary and preferences, in the app's own
local storage.

In the engine (`packages/engine/data/quill.db`, on the machine running it):

- Counts of events by day and category (for weekly stats and streaks).
- A SHA-256 hash of each checked paragraph and its word count, so one
  paragraph counts once per day. The paragraph text is not saved there.
- The text of suggestions you dismissed or chose "never show again" for, so
  the engine can stop showing that pattern. The most recently checked
  paragraphs are kept in memory, not written to disk.
- Only if you run an originality scan (`originality.db`): each scanned
  document's title, word count and hashes of its eight-word sequences, to
  compare later documents with your own. The text itself is not stored. The
  scan compares only against documents you have scanned; it does not search
  the web.

Engine logs record the request method, path and any error message, never the
text you were checking.

## What Quill does not do

- No telemetry, analytics, crash reports, cookies or trackers.
- No account, and no server run by this project.
- Quill never sends your text to any service you have not configured, and its
  source is MIT licensed so you can audit that.

The AI-written check is a local heuristic, not a verdict on who wrote
something, and the interface labels it as such.
