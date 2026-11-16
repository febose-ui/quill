# Suggestion cards

`renderSuggestionCard(issue, handlers)` returns a floating `HTMLElement` that the
caller positions near the underlined issue. It renders the issue title, message
and original text, one Accept button per replacement, and the Ignore / Add to
dictionary actions. The rewrite area always shows the literal text
`AI not connected`.

The card itself is pure DOM and delegates every action to the injected
`handlers`:

- `onAccept(value)` - the caller applies the chosen replacement to the editor.
  There is no "apply replacement" message in the shared contract, so this stays
  a local content-script edit.
- `onIgnore()` - send `{ type: 'IGNORE_ISSUE', ruleId, start, end }`.
- `onAddToDictionary()` - send `{ type: 'ADD_WORD', word: issue.original }`.

`createContractHandlers(issue, options)` builds those handlers for you, sending
messages through `chrome.runtime.sendMessage` by default (inject `send` to
override, and `applyReplacement` to handle Accept). Escape or the close button
dismisses the card; `closeSuggestionCard(card)` dismisses it programmatically.

### Issue navigation

Pass an optional third argument to `renderSuggestionCard`:

```ts
renderSuggestionCard(issue, handlers, {
  currentIndex: 1, // zero-based index of the displayed issue
  total: 3,
  onPrevious: () => {
    /* swap to the previous issue */
  },
  onNext: () => {
    /* swap to the next issue */
  },
});
```

This adds an "n of N" label (e.g. `2 of 3`) and previous/next buttons. The
buttons are disabled at the first/last issue and only invoke the callbacks;
they never trigger a check. Omitting the third argument keeps the original
single-issue card with no navigation UI.

The content layer's `showSuggestionFor(field, issues, options?, currentIndex?)`
uses this to page through a whole check result. The `currentIndex` is optional
(it can also be set as `options.currentIndex`); navigation swaps the displayed
issue locally, and Accept / Ignore / Add-to-dictionary always act on whichever
issue is currently shown. Nothing is re-checked while navigating.

All messaging is local `chrome.runtime` messaging - no network calls and no AI
or model code.
