# Contract between EXTENSION and ENGINE (frozen)

The engine is a local HTTP server on http://127.0.0.1:8730 (Node 22 + TypeScript, packages/engine). The extension (packages/extension, Chrome/Brave MV3) only talks to it over this API. CORS: allow `chrome-extension://*`. JSON in and out. Text offsets are JavaScript string indexes (UTF-16 code units), `end` exclusive.

## Types
```ts
type Category = "correctness" | "clarity" | "engagement" | "delivery";
type Goals = {
  audience: "general" | "knowledgeable" | "expert";
  formality: "informal" | "neutral" | "formal";
  domain: "general" | "academic" | "business" | "email" | "casual" | "creative";
  intent: "inform" | "describe" | "convince" | "tell-story";
};
type Suggestion = {
  id: string;              // stable hash of start+end+original+first replacement
  start: number; end: number;
  original: string;        // text.slice(start, end)
  replacements: string[];  // best first; [] = just a warning
  category: Category;
  title: string;           // short, e.g. "Spelling", "Wordy sentence"
  message: string;         // one sentence for the hover card
  explanation?: string;    // longer "learn more"
  source: "rules" | "ai";
};
type Tone = { label: string; emoji: string; confidence: number }; // 0..1
type Quality = "fast" | "best" | "think";
```

## Endpoints
- `GET /health` -> `{ ok: true, version: string, rules: boolean, ai: boolean }`
- `POST /check/fast` `{ text, language?: "en-US"|"en-GB"|"auto", dictionary?: string[] }` -> `{ suggestions: Suggestion[] }` (rules only, target < 300 ms for 1,000 words)
- `POST /check` `{ text, language?, goals?: Goals, dictionary?: string[] }` -> `{ suggestions: Suggestion[], score: number /*0-100*/, tone: Tone[], counts: Record<Category, number>, stats: { words: number, readingTimeSec: number, readability: number } }` (rules + AI, target < 4 s)
- `POST /rewrite` `{ text, mode: "improve"|"shorten"|"expand"|"formal"|"casual"|"confident"|"friendly"|"simplify"|"custom", instruction?: string, goals?: Goals, quality?: Quality }` -> Server-Sent Events: `data: {"delta":"..."}` repeated, then `data: {"done":true}`; on failure `data: {"error":"..."}`
- `POST /reply` `{ context: string, intent: string, goals?: Goals, quality?: Quality }` -> same SSE as /rewrite
- `POST /explain` `{ text, suggestion: Suggestion }` -> `{ explanation: string }`
- `POST /stats/event` `{ type: "accepted"|"dismissed"|"rewrite", category?: Category }` -> `{ ok: true }`
- `GET /stats/weekly` -> `{ words: number, accepted: number, byCategory: Record<Category, number>, streakDays: number }`
- Errors: HTTP 4xx/5xx with `{ error: string }`.

## Models (engine side, in one config file)
Via CLIProxyAPI http://127.0.0.1:8317/v1/chat/completions, OpenAI-compatible, stream true.
- fast: `claude-haiku-5-5` (fallback `gemini-3.5-flash-lite` after an error or 429 or 2 s with no first token)
- best: `claude-opus-5-5`
- think: `gemini-4-hydrogen-xhigh`
Key read at runtime from /opt/homebrew/etc/cliproxyapi.conf (`access:` > `api-keys:`). Never print, log, or commit it.
