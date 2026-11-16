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

All messaging is local `chrome.runtime` messaging - no network calls and no AI
or model code.
