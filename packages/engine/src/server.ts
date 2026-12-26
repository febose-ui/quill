import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { analyzeWithAI, inferHeuristicTone } from './ai/analyzer.js';
import { checkProxyHealth, closeProxyAgent } from './ai/client.js';
import { generateExplanation, streamReply, streamRewrite } from './ai/generators.js';
import { detectAiWriting, deepScanAiWriting } from './ai-detection/index.js';
import { CITATION_SOURCES, CITATION_STYLES, formatCitation } from './citation/index.js';
import { ENGINE_VERSION, SERVER_CONFIG } from './config.js';
import {
  computeCategoryScores,
  computeOverallScore,
  countByCategory,
  mergeAndRankSuggestions,
} from './engine/merge.js';
import { OriginalityStore } from './originality/index.js';
import type { RulesChecker } from './rules/languagetool.js';
import { StatsStore } from './stats/db.js';
import {
  CATEGORIES,
  QUALITIES,
  REWRITE_MODES,
  type Category,
  type CheckFastResponse,
  type CheckResponse,
  type CitationFields,
  type CitationRequest,
  type CitationSource,
  type CitationStyle,
  type Goals,
  type HealthResponse,
  type LanguageOption,
  type Quality,
  type RewriteMode,
  type StatsEventType,
  type Suggestion,
  type VisibleRange,
} from './types.js';
import { buildExplainExtras, computeStats, splitParagraphs } from './utils/text.js';

const VALID_LANGUAGES = new Set<LanguageOption>(['en-US', 'en-GB', 'auto']);
const VALID_STATS_TYPES = new Set<StatsEventType>(['accepted', 'dismissed', 'rewrite']);

function isTrustedOrigin(origin: string): boolean {
  return (
    origin.startsWith('chrome-extension://') ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:') ||
    origin === 'http://localhost' ||
    origin === 'http://127.0.0.1'
  );
}

function applyCors(req: http.IncomingMessage, res: http.ServerResponse): void {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  if (origin && isTrustedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded) return;
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.end(payload);
}

class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}

async function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = 2 * 1024 * 1024,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    // Keep reading, without storing: stopping here would leave the rest of the
    // body on the keep-alive connection and hang the next request that uses it.
    if (total > maxBytes) chunks.length = 0;
    else chunks.push(buf);
  }
  if (total > maxBytes) throw new BadRequestError('Request body too large');

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    throw new BadRequestError('Request body must be JSON');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadRequestError('Invalid JSON body');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BadRequestError('JSON body must be an object');
  }
  return parsed as Record<string, unknown>;
}

function parseLanguage(value: unknown): LanguageOption {
  if (value === undefined) return 'auto';
  if (typeof value === 'string' && VALID_LANGUAGES.has(value as LanguageOption)) {
    return value as LanguageOption;
  }
  throw new BadRequestError('Invalid language; expected en-US, en-GB, or auto');
}

function parseDictionary(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
    throw new BadRequestError('dictionary must be an array of strings');
  }
  return value;
}

/** Optional additive hint so /check/fast can prioritise visible paragraphs. */
function parseVisibleRange(value: unknown): VisibleRange | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BadRequestError('visibleRange must be an object');
  }
  const r = value as Record<string, unknown>;
  if (
    typeof r.start !== 'number' ||
    !Number.isFinite(r.start) ||
    typeof r.end !== 'number' ||
    !Number.isFinite(r.end) ||
    r.start < 0 ||
    r.end < r.start
  ) {
    throw new BadRequestError('visibleRange needs non-negative start and end >= start');
  }
  return { start: Math.floor(r.start), end: Math.floor(r.end) };
}

/**
 * Optional additive document id. When present, checks for the same document
 * supersede one another (the older one is cancelled) and only changed
 * paragraphs are re-checked. Old clients omit it and keep existing behaviour.
 */
function parseDocumentId(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) {
    throw new BadRequestError('documentId must be a non-empty string <= 200 chars');
  }
  return value;
}

function parseGoals(value: unknown): Goals | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BadRequestError('goals must be an object');
  }
  const g = value as Record<string, unknown>;
  const audiences = new Set(['general', 'knowledgeable', 'expert']);
  const formalities = new Set(['informal', 'neutral', 'formal']);
  const domains = new Set(['general', 'academic', 'business', 'email', 'casual', 'creative']);
  const intents = new Set(['inform', 'describe', 'convince', 'tell-story']);

  return {
    audience: audiences.has(String(g.audience)) ? (g.audience as Goals['audience']) : 'general',
    formality: formalities.has(String(g.formality))
      ? (g.formality as Goals['formality'])
      : 'neutral',
    domain: domains.has(String(g.domain)) ? (g.domain as Goals['domain']) : 'general',
    intent: intents.has(String(g.intent)) ? (g.intent as Goals['intent']) : 'inform',
  };
}

function parseQuality(value: unknown): Quality {
  if (value === undefined) return 'fast';
  if (typeof value === 'string' && (QUALITIES as readonly string[]).includes(value)) {
    return value as Quality;
  }
  throw new BadRequestError('quality must be fast, best, or think');
}

function parseCategory(value: unknown): Category | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value)) {
    return value as Category;
  }
  throw new BadRequestError('category must be correctness, clarity, engagement, or delivery');
}

function writeSseEvent(res: http.ServerResponse, payload: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export type EngineServerDeps = {
  rules: RulesChecker;
  stats: StatsStore;
  checkAiHealth?: () => Promise<boolean>;
  /**
   * Originality index store. Optional so existing tests/consumers keep
   * working; when omitted the server lazily opens the configured db path on
   * the first /originality scan.
   */
  originality?: OriginalityStore;
};

export class QuillEngineServer {
  private server: http.Server;
  private deps: EngineServerDeps;
  /** Newest in-flight check per document id, used to cancel stale checks. */
  private readonly latestByDoc = new Map<string, AbortController>();
  /** Lazily created when /originality is first used without an injected store. */
  private lazyOriginality: OriginalityStore | null = null;

  constructor(deps: EngineServerDeps) {
    this.deps = deps;
    this.server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    this.server.keepAliveTimeout = 65_000;
    this.server.headersTimeout = 66_000;
  }

  /** The originality index for /originality scans. */
  private originality(): OriginalityStore {
    if (this.deps.originality) return this.deps.originality;
    this.lazyOriginality ??= new OriginalityStore({
      dbPath: SERVER_CONFIG.originalityDbPath,
    });
    return this.lazyOriginality;
  }

  async listen(
    port = SERVER_CONFIG.port,
    host = SERVER_CONFIG.host,
  ): Promise<{ host: string; port: number }> {
    await new Promise<void>((resolve, reject) => {
      const onErr = (err: Error) => {
        this.server.off('error', onErr);
        reject(err);
      };
      this.server.once('error', onErr);
      this.server.listen(port, host, () => {
        this.server.off('error', onErr);
        resolve();
      });
    });
    const addr = this.server.address() as AddressInfo;
    return { host: addr.address, port: addr.port };
  }

  async close(): Promise<void> {
    for (const controller of this.latestByDoc.values()) controller.abort();
    this.latestByDoc.clear();
    await new Promise<void>((resolve) => {
      this.server.close(() => resolve());
      // An open rewrite stream would otherwise hold the shutdown until it ends.
      this.server.closeAllConnections();
    });
    this.lazyOriginality?.close();
    this.lazyOriginality = null;
  }

  /**
   * Builds the AbortController for a check. It aborts on client disconnect, and
   * when a newer check for the same document id arrives, so stale work stops
   * and its late results are never written back.
   */
  private beginCheck(documentId: string | undefined, res: http.ServerResponse): AbortController {
    const controller = new AbortController();
    if (documentId) {
      this.latestByDoc.get(documentId)?.abort();
      this.latestByDoc.set(documentId, controller);
    }
    // "close" follows every response, whether it was finished or cut off.
    res.once('close', () => {
      if (!res.writableEnded) controller.abort();
      if (documentId && this.latestByDoc.get(documentId) === controller) {
        this.latestByDoc.delete(documentId);
      }
    });
    return controller;
  }

  private discardIfAborted(
    controller: AbortController,
    res: http.ServerResponse,
    err: unknown,
  ): void {
    if (!controller.signal.aborted) throw err;
    if (!res.writableEnded && !res.destroyed) res.destroy();
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    applyCors(req, res);

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    // CORS only hides the reply. Without this, any website could still spend the
    // user's model quota or write to their stats with a plain cross-site POST.
    const { origin } = req.headers;
    if (origin && !isTrustedOrigin(origin)) {
      sendJson(res, 403, { error: 'Origin not allowed' });
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    try {
      if (req.method === 'GET' && pathname === '/health') {
        const [rulesOk, aiOk] = await Promise.all([
          this.deps.rules.isHealthy(),
          (this.deps.checkAiHealth ?? checkProxyHealth)(),
        ]);
        const body: HealthResponse = {
          ok: true,
          version: ENGINE_VERSION,
          rules: rulesOk,
          ai: aiOk,
        };
        sendJson(res, 200, body);
        return;
      }

      if (req.method === 'POST' && pathname === '/check/fast') {
        const body = await readJsonBody(req);
        if (typeof body.text !== 'string') {
          throw new BadRequestError('text must be a string');
        }
        const language = parseLanguage(body.language);
        const dictionary = parseDictionary(body.dictionary);
        const visibleRange = parseVisibleRange(body.visibleRange);
        const documentId = parseDocumentId(body.documentId);
        const controller = this.beginCheck(documentId, res);

        try {
          const suggestions = (
            await this.deps.rules.check({
              text: body.text,
              language,
              dictionary,
              visibleRange,
              documentId,
              signal: controller.signal,
            })
          ).filter((s) => !this.deps.stats.isMuted(s));
          controller.signal.throwIfAborted();
          const resp: CheckFastResponse = {
            suggestions,
            aiWriting: detectAiWriting(body.text),
          };
          sendJson(res, 200, resp);
        } catch (err) {
          this.discardIfAborted(controller, res, err);
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/check') {
        const body = await readJsonBody(req);
        if (typeof body.text !== 'string') {
          throw new BadRequestError('text must be a string');
        }
        const text = body.text;
        const language = parseLanguage(body.language);
        const goals = parseGoals(body.goals);
        const dictionary = parseDictionary(body.dictionary);
        const documentId = parseDocumentId(body.documentId);
        const controller = this.beginCheck(documentId, res);

        try {
          const stats = computeStats(text);
          const paragraphs = splitParagraphs(text);
          if (paragraphs.length > 0) {
            try {
              this.deps.stats.recordCheckedParagraphs(paragraphs);
            } catch (err) {
              // A full disk or locked database must not cost the user the check.
              console.error('[quill-engine] Could not save writing stats:', err);
            }
          }

          const [rulesSuggestions, aiResult] = await Promise.all([
            this.deps.rules.check({
              text,
              language,
              goals,
              dictionary,
              documentId,
              signal: controller.signal,
            }),
            analyzeWithAI({
              text,
              language,
              goals,
              dictionary,
              signal: controller.signal,
            }).catch(() => ({
              suggestions: [] as Suggestion[],
              tone: inferHeuristicTone(text),
              model: 'fallback',
              fellBack: true,
            })),
          ]);

          controller.signal.throwIfAborted();

          const suggestions = mergeAndRankSuggestions(
            rulesSuggestions,
            aiResult.suggestions,
          ).filter((s) => !this.deps.stats.isMuted(s));
          const counts = countByCategory(suggestions);
          const score = computeOverallScore(suggestions, stats.words);

          const resp: CheckResponse = {
            suggestions,
            score,
            tone: aiResult.tone,
            counts,
            stats,
            aiWriting: detectAiWriting(text),
            categoryScores: computeCategoryScores(suggestions, stats.words),
          };
          sendJson(res, 200, resp);
        } catch (err) {
          this.discardIfAborted(controller, res, err);
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/rewrite') {
        const body = await readJsonBody(req);
        if (typeof body.text !== 'string' || body.text.trim().length === 0) {
          throw new BadRequestError('text must be a non-empty string');
        }
        if (
          typeof body.mode !== 'string' ||
          !(REWRITE_MODES as readonly string[]).includes(body.mode)
        ) {
          throw new BadRequestError('Invalid rewrite mode');
        }
        const mode = body.mode as RewriteMode;
        const instruction = typeof body.instruction === 'string' ? body.instruction : undefined;
        if (mode === 'custom' && (!instruction || instruction.trim().length === 0)) {
          throw new BadRequestError('instruction is required when mode is custom');
        }
        const goals = parseGoals(body.goals);
        const quality = parseQuality(body.quality);

        await this.handleSseStream(res, async (signal, sendDelta) => {
          await streamRewrite({
            text: body.text as string,
            mode,
            instruction,
            goals,
            quality,
            signal,
            onDelta: sendDelta,
          });
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/reply') {
        const body = await readJsonBody(req);
        if (typeof body.context !== 'string' || body.context.trim().length === 0) {
          throw new BadRequestError('context must be a non-empty string');
        }
        if (typeof body.intent !== 'string' || body.intent.trim().length === 0) {
          throw new BadRequestError('intent must be a non-empty string');
        }
        const goals = parseGoals(body.goals);
        const quality = parseQuality(body.quality);
        const instruction =
          typeof body.instruction === 'string' && body.instruction.trim()
            ? body.instruction
            : undefined;

        await this.handleSseStream(res, async (signal, sendDelta) => {
          await streamReply({
            context: body.context as string,
            intent: body.intent as string,
            ...(instruction ? { instruction } : {}),
            goals,
            quality,
            signal,
            onDelta: sendDelta,
          });
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/explain') {
        const body = await readJsonBody(req);
        if (typeof body.text !== 'string') {
          throw new BadRequestError('text must be a string');
        }
        if (
          !body.suggestion ||
          typeof body.suggestion !== 'object' ||
          Array.isArray(body.suggestion)
        ) {
          throw new BadRequestError('suggestion must be an object');
        }
        const sug = body.suggestion as Suggestion;
        if (typeof sug.original !== 'string') {
          throw new BadRequestError('suggestion.original must be a string');
        }
        if (
          !Array.isArray(sug.replacements) ||
          !sug.replacements.every((r) => typeof r === 'string')
        ) {
          throw new BadRequestError('suggestion.replacements must be an array of strings');
        }
        if (typeof sug.message !== 'string') {
          throw new BadRequestError('suggestion.message must be a string');
        }
        if (typeof sug.title !== 'string') {
          throw new BadRequestError('suggestion.title must be a string');
        }
        if (sug.explanation !== undefined && typeof sug.explanation !== 'string') {
          throw new BadRequestError('suggestion.explanation must be a string');
        }
        if (
          !Number.isInteger(sug.start) ||
          !Number.isInteger(sug.end) ||
          sug.start < 0 ||
          sug.end < sug.start
        ) {
          throw new BadRequestError('suggestion.start and suggestion.end must be valid offsets');
        }

        const controller = new AbortController();
        res.on('close', () => {
          if (!res.writableEnded) controller.abort();
        });

        const explanation = await generateExplanation({
          text: body.text,
          suggestion: sug,
          signal: controller.signal,
        });
        const extras = buildExplainExtras(body.text, sug);
        sendJson(res, 200, {
          explanation,
          ...(extras.why ? { why: extras.why } : {}),
          ...(extras.example ? { example: extras.example } : {}),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/stats/event') {
        const body = await readJsonBody(req);
        if (typeof body.type !== 'string' || !VALID_STATS_TYPES.has(body.type as StatsEventType)) {
          throw new BadRequestError('type must be accepted, dismissed, or rewrite');
        }
        const category = parseCategory(body.category);
        const type = body.type as StatsEventType;
        this.deps.stats.recordEvent(type, category);
        // Optional additive feedback: let the engine learn which specific
        // suggestions to stop making. Old clients never send these fields.
        this.deps.stats.recordFeedback(type, {
          fingerprint: typeof body.fingerprint === 'string' ? body.fingerprint : undefined,
          original: typeof body.original === 'string' ? body.original : undefined,
          title: typeof body.title === 'string' ? body.title : undefined,
          mute: body.mute === true,
        });
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'GET' && pathname === '/stats/weekly') {
        const weekly = this.deps.stats.getWeeklyStats();
        sendJson(res, 200, weekly);
        return;
      }

      if (req.method === 'POST' && pathname === '/originality') {
        const body = await readJsonBody(req);
        if (typeof body.text !== 'string' || body.text.trim().length === 0) {
          throw new BadRequestError('text must be a non-empty string');
        }
        const title =
          typeof body.title === 'string' && body.title.trim().length > 0
            ? body.title.trim().slice(0, 300)
            : 'Untitled document';
        const scan = this.originality().scan(title, body.text);
        sendJson(res, 200, scan);
        return;
      }

      if (req.method === 'POST' && pathname === '/ai-scan') {
        const body = await readJsonBody(req);
        if (typeof body.text !== 'string' || body.text.trim().length === 0) {
          throw new BadRequestError('text must be a non-empty string');
        }
        const scan = await deepScanAiWriting(body.text);
        sendJson(res, 200, scan);
        return;
      }

      if (req.method === 'POST' && pathname === '/citation') {
        const body = await readJsonBody(req);
        if (
          typeof body.source !== 'string' ||
          !(CITATION_SOURCES as readonly string[]).includes(body.source)
        ) {
          throw new BadRequestError('source must be web, book, or journal');
        }
        if (!body.fields || typeof body.fields !== 'object' || Array.isArray(body.fields)) {
          throw new BadRequestError('fields must be an object');
        }
        const rawFields = body.fields as Record<string, unknown>;
        const fields: CitationFields = {};
        for (const key of [
          'authors',
          'title',
          'container',
          'year',
          'url',
          'accessed',
          'volume',
          'issue',
          'pages',
          'doi',
          'edition',
        ] as const) {
          const v = rawFields[key];
          if (typeof v === 'string' && v.trim().length > 0) {
            fields[key] = v.trim().slice(0, 500);
          }
        }
        let styles: CitationStyle[] | undefined;
        if (body.styles !== undefined) {
          if (
            !Array.isArray(body.styles) ||
            !body.styles.every(
              (s) => typeof s === 'string' && (CITATION_STYLES as readonly string[]).includes(s),
            )
          ) {
            throw new BadRequestError(`styles must be an array of ${CITATION_STYLES.join(', ')}`);
          }
          styles = body.styles as CitationStyle[];
        }
        const req2: CitationRequest = {
          source: body.source as CitationSource,
          fields,
          ...(styles ? { styles } : {}),
        };
        sendJson(res, 200, formatCitation(req2));
        return;
      }

      sendJson(res, 404, { error: `Not found: ${req.method} ${pathname}` });
    } catch (err) {
      if (err instanceof BadRequestError) {
        sendJson(res, 400, { error: err.message });
        return;
      }
      const message = err instanceof Error ? err.message : 'Internal server error';
      // Method + path + message only: request bodies are user text and must
      // never reach the log. Timestamped so load-window incidents line up
      // with test runs and probes.
      console.error(
        `[quill-engine] ${new Date().toISOString()} ${req.method} ${pathname} failed: ${message}`,
      );
      if (!res.headersSent) {
        sendJson(res, 500, { error: message });
      } else if (!res.writableEnded) {
        writeSseEvent(res, { error: message });
        res.end();
      }
    }
  }

  private async handleSseStream(
    res: http.ServerResponse,
    runner: (signal: AbortSignal, sendDelta: (delta: string) => void) => Promise<void>,
  ): Promise<void> {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    // Disable Nagle's algorithm so each SSE delta reaches the extension as soon
    // as it is generated instead of waiting for a full TCP segment.
    res.socket?.setNoDelay(true);

    const controller = new AbortController();
    let streamFinished = false;
    res.on('close', () => {
      if (!streamFinished) {
        controller.abort();
      }
    });

    try {
      await runner(controller.signal, (delta) => {
        if (!controller.signal.aborted) {
          writeSseEvent(res, { delta });
        }
      });
      if (!controller.signal.aborted && !res.writableEnded) {
        writeSseEvent(res, { done: true });
      }
    } catch (err) {
      if (!controller.signal.aborted && !res.writableEnded) {
        const message = err instanceof Error ? err.message : 'Streaming failed';
        writeSseEvent(res, { error: message });
      }
    } finally {
      streamFinished = true;
      if (!res.writableEnded) {
        res.end();
      }
    }
  }
}

export async function shutdownSharedAgents(): Promise<void> {
  await closeProxyAgent();
}
