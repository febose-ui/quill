# R6 Mac app — bug review

Scope: `apps/mac/**` (shell TS + Rust, selection Swift, webview, ui, insights,
integration). Base: `quill-v2` @ `7be5957`. Read-only review; no source files
were changed.

## Environment / commands run

- `pnpm install --offline --frozen-lockfile` (to get the pinned toolchain)
- `pnpm check` — typecheck, lint and all 652 tests pass.
- `pnpm exec vitest run apps/mac` — 12 files / 72 tests pass.
- `node apps/mac/webview/build.mjs` — bundle succeeds (1.3 MB, Hunspell
  dictionaries + core modules inlined).
- `cargo check --offline` in `apps/mac/shell/src-tauri` — succeeds, no warnings
  from our code.
- `swiftc -O -o <scratch> apps/mac/selection/main.swift` — compiles cleanly;
  running it with the documented example requests produced the expected NDJSON.
- Several temporary scratch tests/binaries were created inside the worktree to
  reproduce findings and were deleted before this report.

The bugs below are behavioral/wiring defects that isolated unit tests do not
cover — every test uses injected ports, so the missing production wiring is
invisible to the suite.

---

## 1. BLOCKER — Global shortcut is emitted by Rust but never listened for; the documented selection-check flow cannot run

**Location:** `apps/mac/webview/entry.ts:14-22`, `apps/mac/webview/ipc.ts:46-66`,
`apps/mac/shell/src-tauri/src/main.rs:33-36`,
`apps/mac/shell/bridge/shortcut.ts:89-104`, `apps/mac/integration/createMacFlow.ts:30-103`.

**What breaks:** `main.rs:33-36` registers `Cmd+Shift+.` and emits the local Tauri
event `quill://shortcut`. The receiving half — `createShortcutBridge()` in
`shell/bridge/shortcut.ts` — is **dead code**: it is exported and unit-tested but
never imported by any shipped entry point. The real webview entry (`entry.ts:14-22`)
only calls `mountWebview(...)`; it never registers a Tauri `listen` handler for
`SHORTCUT_EVENT` and never calls the `checkSelection()` handle that
`app.ts:100-118` exposes. `ipc.ts` provides an `invoke` bridge but no `listen`
port at all. Likewise `integration/createMacFlow.ts` and `integration/ui-adapter.ts`
are never imported outside their own tests. Net effect: pressing the global
shortcut emits an event nobody consumes, so the app never reads the system
selection and never checks it. The headline "select text → press shortcut → see
issues" flow (docs/INTEGRATION.md §6) does not work in the built app.

**Reproduce:**

1. `grep -rn "createShortcutBridge\\|quill://shortcut\\|createMacFlow" apps/mac
   --include="*.ts" | grep -v ".test.ts"` — the only non-test references are the
   definitions themselves.
2. `node apps/mac/webview/build.mjs`, load `dist/index.html` + `dist/webview.js`
   in a DOM: both panels mount, but no `listen` call is made and nothing reacts
   to a `quill://shortcut` event.

**Proposed fix:** In `entry.ts`, after `mountWebview`, create a Tauri `listen`
port (via `@tauri-apps/api/event` or the low-level `__TAURI_IPC__` subscribe
mechanism) and call `createShortcutBridge(ports, (selection) => void app.checkSelection())`
(or wire `createMacFlow` with the real helper/checker/UI). Add a `listen` seam to
`ipc.ts`. Add an integration test that starts the real entry with a fake Tauri
event bus and asserts an emitted shortcut triggers `check_selection` and a
render.

---

## 2. MAJOR — Default selection-helper build path does not match the path Rust spawns

**Location:** `apps/mac/selection/build.sh:9`,
`apps/mac/shell/src-tauri/src/commands.rs:23-32,42-47`,
`apps/mac/selection/README.md:27-31`.

**What breaks:** `build.sh:9` defaults to `OUTPUT="bin/quill-selection"`, so the
documented `./build.sh` writes `apps/mac/selection/bin/quill-selection`. But
`commands.rs:25` spawns `../../selection/quill-selection` relative to
`src-tauri`, i.e. `apps/mac/selection/quill-selection` (no `bin/`). `shell/README.md:35`
and `docs/INTEGRATION.md:228-229` both expect the binary at the latter path.
After following the helper's own README, `check_selection` fails at
`commands.rs:46-47` with `failed to start selection helper: No such file or
directory (os error 2)`.

**Reproduce:**

1. `printf '%s\n' 'apps/mac/selection/bin/quill-selection' 'apps/mac/selection/quill-selection' | while read p; do test -e "$p" && echo "present: $p" || echo "missing: $p"; done`
   — after a default `./build.sh`, only the `bin/` path exists.
2. Compare `build.sh:9` with `commands.rs:25`.

**Proposed fix:** Make the paths agree: change `build.sh:9` default to
`OUTPUT="quill-selection"` (and update `selection/README.md`) **or** change
`HELPER_RELATIVE_PATH` to `../../selection/bin/quill-selection`. Pick one and
assert it in a test that parses both files, so the two cannot drift again.

---

## 3. MAJOR — Swift error responses are parsed as a `Selection`; permission errors become an opaque serde failure

**Location:** `apps/mac/selection/main.swift:150-170`,
`apps/mac/shell/src-tauri/src/commands.rs:40-72`, `apps/mac/webview/app.ts:100-118`.

**What breaks:** For `get_selection` the helper emits either a `SelectionResponse`
(`{"text", "start", "end"}`) or an `ErrorResponse`
(`{"error":"accessibility_not_authorized"}` /
`{"error":"selection_unavailable"}`). `commands.rs:71-72` unconditionally runs
`serde_json::from_str::<Selection>(line.trim())`. An error line has none of the
three required fields, so the command returns
`invalid selection helper response: missing field 'text' at line 1 column 40`
(reproduced with the crate's own serde/serde_json). This defeats the explicit
promise at `commands.rs:36-38` of "a friendly message if Accessibility
permission has not been granted". Downstream, `app.ts:113-117` catches every IPC
failure and returns `null` with no UI message at all, so the user gets silent
failure with no guidance to grant Accessibility permission.

**Reproduce:**

1. Compile `main.swift` and pipe `{"cmd":"get_selection"}` on a machine where
   the helper process is not trusted → `{"error":"accessibility_not_authorized"}`
   (observed in this worktree).
2. Feed that line to `serde_json::from_str::<Selection>` (scratch Rust program
   using the crate's rlibs) → `Err(Error("missing field \`text\`", line: 1, column: 40))`.

**Proposed fix:** In `commands.rs`, parse into a small tagged enum
(`enum HelperReply { Selection(Selection), Error{ error: String }, Ok{ ok: bool } }`)
with `#[serde(untagged)]`, then map `Error` to a typed `Err(error)` (e.g.
`"accessibility_not_authorized"`), and unexpected shapes to a distinct parse
error. Surface that string in the webview (render a status message instead of
silently returning `null`).

---

## 4. MAJOR — Apply / Ignore / Add-to-dictionary buttons are inert in the shipped webview

**Location:** `apps/mac/webview/entry.ts:22`, `apps/mac/webview/app.ts:46-72`,
`apps/mac/selection/main.swift:162-167`, `apps/mac/shell/src-tauri/src/commands.rs:30`.

**What breaks:** `entry.ts:22` calls
`mountWebview({ results, insights, editor }, createTauriInvoke())` with **no**
`actions` argument. In `app.ts:54-72` every callback is
`actions.onApply?.(...)`, `actions.onIgnore?.(...)`, `actions.onAddToDictionary?.(...)`,
so with `actions = {}` all three are no-ops. Every Apply/Ignore/Add-to-dictionary
button rendered by `ResultsPanel` and `InsightsPanel` does nothing. There is also
no Rust command wrapping the Swift `replace_selection` command that the protocol
already implements (`main.swift:162-167`); `commands.rs` exposes only
`check_selection`. The `integration/ui-adapter.ts` and `createMacFlow.applyReplacement`
that would implement this are again never wired (see finding 1).

**Reproduce:**

1. Load the built bundle in a DOM, run a local check so issues render, click an
   `.apply-button`; nothing is selected/replaced and no IPC call occurs
   (`createTauriInvoke` is only used by `checkSelection`).
2. `grep -n "invoke_handler" apps/mac/shell/src-tauri/src/main.rs:30` — only
   `check_selection` is registered.

**Proposed fix:** Add a `replace_selection` Tauri command that speaks the Swift
NDJSON protocol and register it in `generate_handler!`. Supply real `actions` to
`mountWebview` in `entry.ts`: Apply → `replace_selection` with the corrected full
text, Ignore → local store filter, Add-to-dictionary → add to the personal
dictionary used by `localCheck` (currently `createPersonalDictionary()` is
created fresh on every check at `engine.ts:72`, so even a dictionary add would be
lost).

---

## 5. MINOR — Config test validates the unused `tauri.conf.json` copy; the two copies have already drifted

**Location:** `apps/mac/shell/tauri.config.test.ts:18`,
`apps/mac/shell/tauri.conf.json:7,14`,
`apps/mac/shell/src-tauri/tauri.conf.json:7`.

**What breaks:** `tauri.config.test.ts:18` resolves `tauri.conf.json` relative to
the test file (`apps/mac/shell/`), i.e. the **outer** copy. Tauri actually builds
with `apps/mac/shell/src-tauri/tauri.conf.json` (confirmed by `build.rs` /
`cargo check`, which watches `src-tauri/tauri.conf.json`). The two copies are not
identical: `distDir` is `../webview/dist` in the outer copy and
`../../webview/dist` in the real one; the outer copy also declares an
`icon: ["icons/icon.png"]` for which no `apps/mac/shell/icons/` directory exists
(the icon lives at `src-tauri/icons/icon.png`). Consequently the test's assertion
about the tray icon and the "no network URLs" check apply to a file Tauri never
reads; editing the real config cannot break the test.

**Reproduce:**

1. Diff the two JSON files and observe the `distDir` difference.
2. Change `iconAsTemplate` in `src-tauri/tauri.conf.json` to `false` and run
   `pnpm exec vitest run apps/mac/shell/tauri.config.test.ts` — it still passes.

**Proposed fix:** Delete the stale outer `apps/mac/shell/tauri.conf.json` and
point `configPath` in the test at `src-tauri/tauri.conf.json` so the shipped
config is the one validated. (Related doc rot: `apps/mac/shell/README.md:9-10`
and `docs/INTEGRATION.md:214` claim a `tauri.globalShortcut` config field that
neither copy has — the shortcut is registered at runtime in `main.rs:33-36`.)

---

## 6. MINOR — Editor input inflates the daily word log quadratically

**Location:** `apps/mac/webview/engine.ts:92-95`,
`apps/mac/webview/app.ts:122-131`,
`packages/core/analytics/storage.ts:29-37`.

**What breaks:** `localCheck()` calls `recordWords(stats.words)` on every check,
and `app.ts:125-130` calls `check(editor.value)` on every `input` event with no
debounce. `recordWords()` *accumulates*, so each keystroke adds the full current
document word count to today's bucket. A 5-word document typed word-by-word logs
`1 + 2 + 3 + 4 + 5 = 15` words (reproduced). `getWordLog()` (`engine.ts:57-59`)
is exported specifically "ready for host-side persistence", so if a host
persists it the daily word count / streak analytics will be wildly inflated;
`wordGoalProgress()` itself uses `textStats(text)` directly, so the UI masks the
problem.

**Reproduce:** Scratch vitest test: capture today's total from `getWordLog()`,
call `localCheck()` for `'one'`, `'one two'`, … `'one two three four five'`, then
re-read the total — delta is 15, not 5.

**Proposed fix:** Record only the delta, e.g. keep the last checked text/count in
the webview and call `recordWords(Math.max(0, newWords - lastWords))`, or debounce
editor checks and record once per committed document change. Add a regression
test that types incrementally and asserts the logged total equals the final
document's word count.

---

## Verified correct

- **No checking logic in Rust:** `commands.rs` only spawns the Swift helper and
  deserializes its `Selection`; `main.rs` only sets up the tray/shortcut. No
  spell/grammar/score/insight computation lives in Rust.
- **No network / AI / model code anywhere in `apps/mac`:** grep for `fetch`,
  `XMLHttpRequest`, `WebSocket`, `axios`, `http(s)://`, `reqwest`, API keys and
  model names found only comments/test assertions. Both config copies pass the
  "no URLs / network APIs" test.
- **Webview bundle is self-contained:** `node apps/mac/webview/build.mjs`
  produces `dist/webview.js` with both Preact panels, all `@quill/core` modules
  and the Hunspell `.aff`/`.dic` contents inlined; no `fetch()`/`import()` of
  remote assets. A smoke test loading `dist/index.html` + `dist/webview.js` in
  happy-dom mounted both `.quill-results-panel` and `.quill-insights-panel`.
- **Swift helper compiles and speaks NDJSON correctly for valid requests:**
  `swiftc` build succeeded; the documented `get_selection` /
  `replace_selection` / invalid-JSON examples produce the protocol-documented
  single-line responses. (Error-line parsing on the Rust side is finding 3.)
- **Toolchain health:** `pnpm check` (typecheck + lint + 652 tests),
  `pnpm exec vitest run apps/mac` (72 tests), `cargo check --offline` all pass;
  no test or config file was modified.
- **Panel rendering / grouping / store:** `ResultsPanel`, `InsightsPanel`,
  category grouping, store subscription and `emptyState()` are internally
  consistent and finite; tests cover them.

---

**Total findings: 6** (1 blocker, 3 major, 2 minor).
