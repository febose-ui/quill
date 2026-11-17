# Privacy

Quill is free, private, and open-source. Privacy is not a setting — it is a
property of the architecture. Quill is local-only: every check runs on your own
device.

## The short version

- **No telemetry.** We do not collect usage data, analytics, crash reports, or
  device information.
- **No network.** Quill makes no network calls at runtime — no remote fonts,
  scripts, dictionaries fetched on demand, or external services.
- **Local-only rule-based checks.** Spelling, grammar, style, and readability
  are computed locally from rules and bundled offline dictionaries.
- **No AI models.** Quill does not call any AI or language model, local or
  remote. An AI slot coming later may host an optional provider; until then AI
  features are not connected and the UI shows "AI not connected".

## What Quill stores

Only data you choose to keep, and only on your device:

- Your preferences (locale and which check categories are enabled).
- Your personal dictionary (words you tell Quill to ignore).

In the browser these live in `chrome.storage`, local to your browser profile. In
the macOS app they live in local application storage. None of this data is
uploaded, and none of it is shared with us or with third parties.

## What Quill does not do

- Does not read or transmit your text beyond the active editor on your device.
- Does not phone home, check for updates over the network, or contact any
  server.
- Does not use cookies, trackers, advertising SDKs, or analytics.
- Does not request broad host permissions; the extension declares none.

## Open source and auditability

Quill is open-source and released under the [MIT License](../LICENSE). Because
the source is public and MIT licensed, you can inspect the code and build it
yourself to verify these claims. If you find a discrepancy, please open an
issue.
