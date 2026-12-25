// Internal message protocol between content scripts, the service worker and
// extension pages. Content scripts never fetch the engine themselves (page CORS /
// private-network rules); everything goes through the service worker.
import type {
  AiScanRequest, AiScanResponse, AiWritingResult, Category, CheckFastRequest, CheckFastResponse, CheckRequest, CheckResponse,
  CitationRequest, CitationResponse, ExplainRequest, ExplainResponse, HealthResponse, OriginalityRequest,
  OriginalityResponse, ReplyRequest, RewriteRequest, RewriteMode, StatsEventRequest, StatsWeeklyResponse, Suggestion,
  Tone, CheckStats,
} from "./contract";

// ---------- one-shot engine calls: chrome.runtime.sendMessage({type:"engine", call}) ----------
export type EngineCall =
  | { kind: "health" }
  | { kind: "checkFast"; body: CheckFastRequest }
  | { kind: "check"; body: CheckRequest }
  | { kind: "explain"; body: ExplainRequest }
  | { kind: "statsEvent"; body: StatsEventRequest }
  | { kind: "statsWeekly" }
  | { kind: "originality"; body: OriginalityRequest }
  | { kind: "citation"; body: CitationRequest }
  | { kind: "aiScan"; body: AiScanRequest };

export type EngineResultMap = {
  health: HealthResponse;
  checkFast: CheckFastResponse;
  check: CheckResponse;
  explain: ExplainResponse;
  statsEvent: { ok: true };
  statsWeekly: StatsWeeklyResponse;
  originality: OriginalityResponse;
  citation: CitationResponse;
  aiScan: AiScanResponse;
};

/** offline = engine not reachable at all (connection refused / timeout). */
export type EngineError = { ok: false; error: string; status?: number; offline?: boolean };
export type EngineResult<K extends EngineCall["kind"]> = { ok: true; data: EngineResultMap[K] } | EngineError;

// ---------- streaming (rewrite / reply): chrome.runtime.connect({name: STREAM_PORT}) ----------
export const STREAM_PORT = "quill-stream";
export type StreamStart =
  | { kind: "rewrite"; body: RewriteRequest }
  | { kind: "reply"; body: ReplyRequest };
/** Messages the service worker posts back on a stream port. */
export type StreamMessage =
  | { type: "delta"; delta: string }
  | { type: "done" }
  | { type: "error"; error: string; offline?: boolean };

// ---------- document state published by a content script for the side panel ----------
export type DocStatus = "idle" | "checking" | "ok" | "offline" | "error" | "disabled";

export type DocState = {
  /** Unique per field per page load. */
  fieldId: string;
  mode: "field" | "gdocs";
  url: string;
  host: string;
  title: string;
  /** Plain text the suggestions refer to (offsets index into this). */
  text: string;
  suggestions: Suggestion[];
  /** null until the first full /check came back. */
  score: number | null;
  tone: Tone[];
  counts: Record<Category, number>;
  stats: CheckStats | null;
  /** Additive optional (engine 2026-11-18): local AI-writing heuristic. */
  aiWriting?: AiWritingResult | null;
  /** Additive optional (engine 2026-11-18): per-category dials, 0-99. */
  categoryScores?: Record<Category, number> | null;
  status: DocStatus;
  error?: string;
  /** How the text was obtained (Google Docs mode only). */
  source?: string;
  /** The last "Fix all" / "Accept all", while it can still be undone in one click. */
  undoBatch?: UndoBatch | null;
  updatedAt: number;
};

export type UndoBatch = {
  id: string;
  /** How many fixes the batch applied. */
  count: number;
};

/** Commands the side panel / popup send to the content script of a tab. */
export type PanelCommand =
  | { kind: "apply"; suggestionId: string; replacementIndex?: number }
  | { kind: "dismiss"; suggestionId: string; mute?: boolean }
  | { kind: "addToDictionary"; word: string; suggestionId?: string }
  | { kind: "fixAll"; category: Category }
  /** Put back the exact text from before the batch; refused when the text changed since. */
  | { kind: "undoFixAll"; batchId: string }
  | { kind: "focus"; suggestionId: string }
  | { kind: "recheck" }
  | { kind: "improveAll"; mode?: RewriteMode }
  | { kind: "insertText"; text: string; replaceSelection?: boolean }
  | { kind: "getSelectionText" };

// Content script -> service worker
export type ContentToBackground =
  | { type: "engine"; call: EngineCall }
  | { type: "openSidePanel" }
  | { type: "docState"; state: DocState | null }
  | { type: "focusChanged" }
  /** Google Docs' txt export redirects cross-origin (googleusercontent.com), which a content-script fetch can't follow. */
  | { type: "gdocsExport"; url: string };

export type GdocsExportResponse =
  | { ok: true; status: number; contentType: string; finalUrl: string; text: string }
  | { ok: false; error: string };

// Service worker -> content script (chrome.tabs.sendMessage)
export type BackgroundToContent =
  | { type: "panelCommand"; command: PanelCommand }
  /** Ask the content script to re-publish its DocState (e.g. after the worker restarted). */
  | { type: "requestState" }
  | { type: "ping" };

// Side panel <-> service worker over a port named PANEL_PORT
export const PANEL_PORT = "quill-panel";
export type PanelToBackground =
  | { type: "subscribe"; tabId: number }
  /** `requestId` is echoed in the matching commandResult (replies can finish out of order). */
  | { type: "command"; tabId: number; command: PanelCommand; requestId?: number };
export type BackgroundToPanel =
  | { type: "state"; tabId: number; state: DocState | null }
  | { type: "commandResult"; ok: boolean; error?: string; data?: unknown; requestId?: number };

export function emptyCounts(): Record<Category, number> {
  return { correctness: 0, clarity: 0, engagement: 0, delivery: 0 };
}
