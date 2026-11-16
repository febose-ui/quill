# R3 review — extension background / engine / shared messages

Reviewer: R3 sub-agent (read-only). Scope: `apps/extension/background/**`,
`apps/extension/engine/**`, `apps/extension/shared/messages.ts`. Base: `7be5957`.

All findings below were reproduced with temporary scratch tests inside the
worktree (deleted before reporting) against the real modules via
`pnpm exec vitest run --config vitest.config.ts`. The existing 40 scoped tests
all pass; these are bugs the current tests do not cover.

---

## 1. Analytics records the *full* document word count on every check (and twice per keystroke) — MAJOR

**Location**

- `apps/extension/background/index.ts:427-435` — `recordFromText()` calls
  `recordWords(textStats(text).words)` with the entire current text.
- `apps/extension/background/index.ts:508` — `flush()` (CHECK_REQUEST path)
  calls `recordFromText(current.text)`.
- `apps/extension/background/index.ts:485` — `runInsights()` (INSIGHTS_REQUEST
  path) *also* calls `recordFromText(text)` for the same text.

**What breaks**

`recordWords()` (`packages/core/analytics/storage.ts:33-37`) *accumulates* into
the daily bucket. Because the background records the whole-document count on
each debounced check rather than the number of newly typed words, the persisted
daily total grows roughly quadratically with document length. Typing an
N-word document one word at a time records `1 + 2 + … + N ≈ N²/2` words instead
of `N`. It is then persisted to `chrome.storage.local` via `persistWordLog()`,
so the inflation is permanent and feeds `GET_ANALYTICS`, `goalProgress`,
`currentStreak`, and the analytics attached to `INSIGHTS_RESULT`.

Additionally, the side panel sends a `CHECK_REQUEST` **and** an
`INSIGHTS_REQUEST` for the same text on every editor change
(`apps/extension/sidepanel/store.ts:214-219`), and both paths call
`recordFromText`, so every keystroke is counted **twice**.

**How to reproduce**

Scratch test (happy-dom, fake timers, injected no-op checker):

1. CHECK_REQUEST with 4-word text `one two three four`, flush; then
   CHECK_REQUEST with 5-word text `one two three four five`, flush.
   Persisted word log is `[{date, words: 9}]` — expected `5`.
2. CHECK_REQUEST and INSIGHTS_REQUEST for the same 4-word text.
   Persisted word log is `[{date, words: 8}]` — expected `4`.

Both assertions passed, confirming the inflated values.

**Proposed fix**

- Keep a per-editor/per-document baseline (`lastRecordedWords`) and record only
  the positive delta: `delta = Math.max(0, words - lastRecordedWords)`; reset the
  baseline when `words` drops (cleared/replaced document). Better still, record
  on actual edit events rather than on full-text checks.
- De-duplicate the two paths: remove `recordFromText` from `runInsights`
  (`index.ts:485`) and record only in the CHECK_REQUEST path, or maintain a
  `Set` of already-counted `(text/requestId)` values so the same content is not
  recorded twice.

---

## 2. APPLY_REPLACEMENT is forwarded to the active tab, not the originating tab — MAJOR

**Location**

- `apps/extension/background/index.ts:449-462` — `forwardToActiveTab()` queries
  `{active: true, currentWindow: true}` and sends to `matches[0].id`.
- `apps/extension/background/index.ts:571-573` — `handle()` calls it for
  `APPLY_REPLACEMENT` with no sender information.
- `apps/extension/background/index.ts:643-647` — `startBackground()`'s listener
  explicitly discards the sender: `(message, _sender, sendResponse)`.

**What breaks**

The message carries no target tab, the controller API has no way to accept one,
and the listener throws away `sender.tab.id`. Every replacement is therefore
applied to whichever tab happens to be active, which may differ from the tab
whose content produced the issue (e.g. ambient/repeat checks in a background
tab, multiple windows, or a tab switch racing the panel click). The receiving
content script applies the edit only when it finds a matching issue
(`apps/extension/content/index.ts:163-180`), so the usual symptom is a silent
no-op (card dismissed, edit never applied); in the worst case a coincidentally
matching issue in the wrong document is edited instead.

**How to reproduce**

Scratch test: register the real listener via `startBackground()` with a fake
`chrome.tabs.query` returning active tab `99`. Invoke the listener with an
`APPLY_REPLACEMENT` message and `sender = { tab: { id: 7 } }`.
Observed: `tabs.sendMessage(99, message)` — the sender's tab `7` is ignored.

**Proposed fix**

Thread the sender through: add a `sender?: { tab?: { id?: number } }` parameter
to `BackgroundController.handle` / `forwardToActiveTab`, pass `_sender` from the
`startBackground` listener, and target `sender.tab.id` when it is a number,
falling back to the active-tab query only when it is absent. (Alternatively,
add a `tabId` field to the `APPLY_REPLACEMENT` contract message.) Update the
unit tests that call `handle(replacement)` directly.

---

## 3. A rejected `handle()` leaves `sendResponse` uncalled and raises an unhandled rejection — MAJOR

**Location**

- `apps/extension/background/index.ts:643-647`:
  `void controller.handle(message).then((response) => sendResponse(response));`
  — no rejection handler.

**What breaks**

`handle()` rejects when `chrome.storage.local` fails on any settings path:
`GET_SETTINGS` (`:534`), `SET_SETTINGS` (`:537`), `SET_GOALS` (`:551`), and
`ADD_WORD` (`:577`) all `await` `getSettings()`/`persistSettings()` without a
catch. With no `.catch` on the promise chain, `sendResponse` is never called,
so the requesting page waits until the message channel times out, and the
service worker logs an unhandled promise rejection. If storage is unavailable
at startup, `settingsCache` is never populated, so *every* settings message
fails this way.

**How to reproduce**

Scratch test: set up the real listener with `storage.get/set` that reject.
Call the listener with `{type:'GET_SETTINGS'}`. `sendResponse` call count is `0`,
and an unhandled rejection (`Error: storage down`) is reported from
`index.ts:645`.

**Proposed fix**

Handle both outcomes in the listener, e.g.

```ts
void controller.handle(message).then(
  (response) => sendResponse(response),
  () => sendResponse(undefined), // or a defined error-shaped Message
);
```

and/or harden `getSettings()`/`persistSettings()` to catch storage errors and
return defaults, so `handle()` never rejects on a storage failure.

---

## 4. SET_GOALS with a malformed field resets it to the default instead of preserving the current value — MINOR

**Location**

- `apps/extension/background/index.ts:550-556` — `SET_GOALS` merges the patch via
  `mergeGoals({ ...(current.goals ?? DEFAULT_GOALS), ...message.patch })`.
- `apps/extension/background/index.ts:282-298` — `mergeGoals()` falls back to
  `DEFAULT_GOALS` for any invalid field.

**What breaks**

`mergeGoals()` is written for *loading persisted data* ("merge persisted goals
over defaults"), where falling back to a default is appropriate. Reusing it for
*patching* means an invalid patch value silently overwrites a valid, deliberate
setting with the default. Because `isMessage()` only checks for a `type` key,
any extension page can send a malformed patch.

**How to reproduce**

Scratch test: `SET_GOALS {formality:'formal', dailyWordGoal:500}` then
`SET_GOALS {formality:'bogus', dailyWordGoal:-5}`. Resulting goals are
`formality:'neutral'`, `dailyWordGoal:1000` (DEFAULT_GOALS), losing the user's
`formal`/`500` values. Expected: invalid patch fields are ignored.

**Proposed fix**

Sanitize the patch first (drop keys whose values are not in `GOAL_VALUES` / not
a finite non-negative integer) and merge only valid keys over
`current.goals ?? DEFAULT_GOALS`. Or parameterise `mergeGoals(raw, base)` so the
fallback base is the current goals for patches and `DEFAULT_GOALS` on load.

---

## 5. IGNORE_ISSUE matching is tied to raw offsets and is global across documents — MINOR

**Location**

- `apps/extension/background/index.ts:372-377` — `isIgnored()` matches on
  `ruleId + start + end`.
- `apps/extension/background/index.ts:384` — single global `ignored` array.
- `apps/extension/background/index.ts:587-602` — `IGNORE_ISSUE` handler.

**What breaks**

Ignoring an issue records only its current offsets. Any subsequent edit before
the issue shifts those offsets, so the next check no longer matches and the
issue the user explicitly dismissed reappears (the panel also only filters the
card locally at `sidepanel/store.ts:308-317`, so it comes back on re-check).
Because the array has no tab/field identifier, an ignore in one document also
suppresses a matching issue in a different tab/document served by the same
service worker. (Matching *does* still require the same `ruleId`, so unrelated
rules at the same offsets are not wrongly suppressed — verified.)

**How to reproduce**

Scratch test with an injected checker emitting one issue:
`IGNORE_ISSUE {ruleId:'repeated-word', start:4, end:7}`; a check producing the
issue at `4-7` yields `0` issues; the same logical issue after an edit that
shifts it to `6-9` yields `1` issue (reappears).

**Proposed fix**

Give an ignored issue a stable identity — include the offending text
(`original`) in `IgnoredIssue` and match on `ruleId + original` (optionally a
normalized local context), and add a `tabId`/field identifier to the
`IGNORE_ISSUE` message so ignores are scoped per document.

---

## Verified correct

- **ADD_WORD reflected in the next check.** With the real engine, `recieve` is
  flagged before `ADD_WORD` and is not flagged by the next real CHECK_REQUEST
  after it. `buildContext()` builds a fresh dictionary from the cached settings
  on every check, so no staleness. (No re-check is auto-triggered by ADD_WORD,
  but the *next* check is correct.)
- **requestId echo.** `CHECK_RESULT` echoes `current.requestId` in `flush()` and
  superseded requests (`emptyResult(pending.requestId)`); `INSIGHTS_RESULT`
  echoes `message.requestId` in both success and fallback paths. Correct.
- **AI_STATUS shape.** Returns exactly
  `{type:'AI_STATUS', connected:false, label:'AI not connected'}` with zero
  storage access, matching the contract type.
- **EDITOR_TEXT broadcast.** Broadcast once to extension pages via
  `forwardToExtensionPages()` and returns `undefined`; the side panel
  (`sidepanel/store.ts:173-184`) and content script (`content/index.ts:182-189`)
  both ignore EDITOR_TEXT echoes, so no broadcast loop forms.
- **INSIGHTS_REQUEST failure path.** Returns a finite `emptyInsights()` with the
  correct `requestId`; `analytics` is optional on `InsightsPayload`, so the
  omitted field is contract-valid and the panel preserves its prior summary.
- **Word-log validation / rehydration.** `parseWordLog()` drops malformed
  entries; `ensureHydrated()` is a single lazy promise and `hydrateWordLog()`
  replaces global state, so restart persistence is consistent; word-log writes
  are best-effort.
- **Settings/goal validation on load.** `mergeSettings()` and `mergeGoals()`
  sanitize persisted data correctly (the defect in finding 4 is limited to the
  patch path).
- **Chrome callback adapter.** `createChromeStorage()` correctly bridges both
  callback-style and promise-style `storage.local` and resolves with `{}` on
  missing items.

## Total

**5 findings** — 3 major (#1, #2, #3), 2 minor (#4, #5). No blockers.
