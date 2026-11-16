# Engine-side contract notes

The frozen `docs/CONTRACT.md` is unchanged. These are **additive, optional**
fields/ex behaviours the engine accepts; old clients keep working unchanged.

## 1. `POST /check/fast` accepts `visibleRange` (2026-11-16)

Request body gains an optional field:

```ts
visibleRange?: { start: number; end: number } // UTF-16 offsets into `text`
```

When present on a long, cold document, the engine checks the paragraphs that
overlap this range (plus their immediate neighbours) first and returns their
underlines immediately. The remaining paragraphs are warmed into the cache in
the background and appear on the next check. This is what makes a new
underline land within ~150 ms of a typing pause. Clients that omit the field
get the previous behaviour (all paragraphs checked before responding).

No response-field change. No new endpoint. Invalid values return HTTP 400.

## 2. `/rewrite` fast-path first-token latency (2026-11-16)

The contract text says the fast fallback happens after "2 s with no first
token", which measured 1.5–2.8 s to first content token for `/rewrite`
(Haiku 5.5). To meet the interactive < 1 s target, `/rewrite` with
`quality: "fast"` now runs the configured fast primary and the **existing**
fast fallback concurrently and emits deltas from whichever produces the first
content token; the loser is aborted. Model assignment is unchanged
(`claude-haiku-5-5` primary, `gemini-3.5-flash-lite` fallback; never Grok).
`/check`, `/reply` and `best`/`think` keep the original routing and 2 s rule.
Owner sign-off is requested on updating the frozen contract's wording to
reflect this route-specific behaviour (see STATUS-engine.md "Needs owner").
