# Quill engine continuation — 2026-11-17

## Measurement discipline

- Engine source is edited only in `/Users/ops/quill-engine` on `engine`;
  UI imports it only through `git merge engine`.
- Frozen v2 data and its hash/version are unchanged. The actual scored set is
  200 items: 117 labelled mistakes and 83 clean items, rather than the older
  prose description of 120/80. Precision is suggestion-span precision under
  the existing scorer, not a guarantee that every proposed rewrite is ideal.
- Every full run uses only `claude-haiku-5-5`, with cache bypassed. No Grok,
  Opus or model fallback is used by this evaluator. Model results vary between
  runs. Development cases are independently authored in `evals/tuning/`.
- AI request failures previously became empty suggestions and escaped the
  harness error count. The eval now makes at most three attempts and records
  failed attempts/retries separately; exhausted requests are errors, scored
  conservatively as misses. Missing LT now fails the config rather than
  silently evaluating rules alone. Latency includes retries.
- The frozen harness retains its historical default AI goals; style rules use
  register goals. The 44-item combined hard-negative check supplies register
  goals to both layers. They measure different input distributions.
- Harness p95 covers the component pipeline, not HTTP. The separate HTTP
  measurement uses `/check` over all 200 cold texts with default goals. HTTP
  errors cannot reveal AI errors swallowed by the server's existing graceful
  degradation; pinned model evals provide the upstream-error count.

## Changes and rejected experiment

The broad prompt compression was rejected: P88.6/R86.3/F1 87.4 became
P89.2/R84.6/F1 86.8, violating the one-point recall budget. Clean flags fell
6.0→4.8%, but run-on/fragment recall also fell 55.6→44.4%. Raw results remain
in `CONTINUATION-REJECTED-SHORT.md` and the corresponding history JSON.

The original precision instructions were restored. A smaller revision adds
fresh clause-boundary examples and requests no generated tone; the existing
local heuristic fills the unchanged required `tone` response. A regression
test verifies that HTTP behavior. Before the LT policy change this scored
P89.6/R88.0/F1 88.8, 4.8% clean flags, p95 4512 ms, zero upstream failures.
Run-on/fragment recall remained 55.6%; do not claim an improvement there.

A narrow copular comma-splice rule passes four fresh positives and ten clean
controls (subordinate clauses, dialogue, correct punctuation and fragments).
It has no effect on the frozen rules-only score; tuning coverage is not a
held-out gain.

The combined 44-control diagnostic flagged 8 texts (81.8% clean pass), all
from LT: optional compound-clause commas, slang and code/technical tokens.
The eval seam also bypassed production's existing technical-word allowlist.
The final shared filter applies the same policy in production and evaluation:
protect code/URLs, allow established technical words and `ngl`/`repro`, and
suppress the observed optional comma / informal `gonna` / `low key` hyphen
advice. Fresh tests retain genuine typos outside code and required clause
punctuation. No baseline frozen extra suggestion matched the old production
allowlist, so that particular harness mismatch did not inflate its measured
false-positive count.

The AI-only hard-negative comparison scored 44/44 clean for both the baseline
and rejected short prompt, with zero failures. It must not be presented as the
combined pipeline's result. All intermediate JSONs are retained, rather than
selecting only the best run.

## Reproduction

From `/Users/ops/quill-engine`, serialize these commands with
`NODE_OPTIONS=--max-old-space-size=3072`; wait below 20% free memory:

```sh
pnpm --filter engine test
pnpm --filter engine build
pnpm --filter engine exec tsx evals/heldout-v2/run.ts --config=all
pnpm --filter engine exec tsx evals/measure-hard-negatives.ts
pnpm --filter engine exec tsx evals/measure-http.ts
```

The HTTP measurement requires a freshly restarted service to avoid full-text
AI cache hits. It records HTTP success/latency, not hidden model fallback use.

## Accepted frozen-v2 result

Fresh baseline → final shared policy; values are P / R / F1, percentages.

| Config | Before P/R/F1 | After P/R/F1 | Clean flags before → after | Pipeline p95 before → after | Errors |
|---|---:|---:|---:|---:|---:|
| rules | 95.2/17.1/29.0 | 95.2/17.1/29.0 | 0.0 → 0.0% | 0.11 → 0.06 ms | 0 → 0 |
| rules-lt | 84.8/57.3/68.4 | 87.0/57.3/69.1 | 4.8 → 2.4% | 36.28 → 14.01 ms | 0 → 0 |
| full | 88.6/86.3/87.4 | 90.3/87.2/88.7 | 6.0 → 3.6% | 4988.50 → 4117.03 ms | 0 → 0 |

All returned offsets are valid. Both full runs had zero failed upstream
attempts and zero retries. The final full run improves precision and recall
against the fresh baseline; clean flags fall from 5/83 to 3/83. Run-on/fragment
recall is unchanged at 5/9 (55.6%). The 4117 ms pipeline p95 still misses the
4000 ms target; it must not be rounded down to a pass.

The final combined hard-negative run is **43/44 clean (97.7%)**, one flagged
text, zero errors/failed attempts/retries. That passes the ≥95% target. The
diagnostic raw seam was 36/44 (81.8%); it bypassed the existing production
allowlist, so this is not a pure production before/after comparison. The older
89.9% historical number also uses a different run; do not substitute it for
this fresh measurement.

Engine verification: **25 test files / 191 tests PASS**, TypeScript build PASS.
LaunchAgent restarted gracefully to PID 83195; `/health` returned
`{"ok":true,"version":"0.1.0","rules":true,"ai":true}`.

## Connection-lifetime regression found by HTTP validation

The first real HTTP run scored P90.5/R89.7/F1 90.1 and p95 4102 ms, but had
**six HTTP timeouts**; the service then reported `rules:false`. That is not a
successful gate. Its raw result is preserved as
`continuation-http-before-health-fix.json`.

Proxy and LT health probes returned after response headers without consuming
the body. They now drain the response while the abort deadline is active,
allowing pooled sockets and server threads to be reused. A regression test
runs 24 consecutive 1 MiB health responses through each 16-connection pool.
The complete engine suite passes 25 files / 191 tests; build passes.

The LaunchAgent was restarted again with the new build (PID 83195), including
its verified owned LT child; `/health` returned ok/rules/ai true. A fresh
200-item HTTP accuracy/latency run follows. These health-only changes do not
alter the accepted suggestion algorithm or the frozen component scoring.

### Confirmed LT stall cause: unread child stdout

The response-body fix alone did not solve the workload stall: a second HTTP
run reached p95 3603 ms but had five 15-second request timeouts and ended with
`rules:false`. Its raw result is `continuation-http-before-stdout-fix.json`.
It is retained as a failed gate, not advertised as a latency success.

A thread dump of the Quill-owned LT process showed one request thread blocked
in `FileOutputStream.writeBytes` through Logback's console appender; the other
request threads waited for the appender's lock. Both LT launch paths opened
stdout as a pipe and never consumed it. Check requests plus frequent health
probes eventually filled the pipe and blocked the server's logging path.

Both launch paths now call `drainChildStdout` immediately after spawning LT.
Stdout is discarded (it is logs, not a protocol); stderr remains drained into
the existing bounded diagnostic tail. An 8 MiB noisy-child regression test
verifies that the process can finish rather than block on pipe capacity.
Engine suite: **25 files / 191 tests PASS**, build PASS. The service was
restarted again (PID 83195), with ok/rules/ai true, before the final cold HTTP
accuracy/latency run. This fix changes process I/O, not suggestion scoring.

## Final real HTTP gate

After draining LT stdout, all **200/200 `/check` requests completed**. On the
same frozen texts, with default goals and the existing configured fast route:
**P90.6/R90.6/F1 90.6**, clean flags **2.4%**, offset validity **100%**,
**p95 3322 ms**, **zero HTTP errors**. The service still returned
`{"ok":true,"version":"0.1.0","rules":true,"ai":true}` after the workload.
The four-second HTTP target passes in this run. No model race or deadline
truncation was added. Normal route fallback remains unchanged; the HTTP
response does not identify fallback use, unlike the pinned Haiku benchmark.

The component row (Haiku-only, 4117 ms) and HTTP row (configured fast route,
3322 ms) are distinct measurements and must not be substituted for each other.
The pinned benchmark reported zero upstream failures/retries; the HTTP route
reports zero HTTP errors but cannot expose model failures hidden by its
existing graceful fallback. Raw final HTTP data: `continuation-http.json`.

Final engine gate: **25 files / 191 tests PASS**, TypeScript build PASS.
The remaining owner-only items are `/rewrite` fast-fallback wording sign-off,
macOS Accessibility permission, logged-in site checks, and signing/notarization.
Run-on/fragment held-out recall remains 55.6%; this work does not establish a
held-out improvement in that category.
