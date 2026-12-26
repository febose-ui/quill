import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODELS_CONFIG } from '../src/config.js';
import { OriginalityStore } from '../src/originality/index.js';
import { RulesChecker } from '../src/rules/languagetool.js';
import { QuillEngineServer } from '../src/server.js';
import { StatsStore } from '../src/stats/db.js';
import { suggestionId } from '../src/utils/hash.js';
import type {
  CheckFastResponse,
  CheckResponse,
  CitationResponse,
  HealthResponse,
  OriginalityResponse,
  RewriteMode,
  StatsWeeklyResponse,
} from '../src/types.js';
import { REWRITE_MODES } from '../src/types.js';

describe('Full HTTP Contract Tests (real LanguageTool + deterministic fake proxy)', () => {
  let rules: RulesChecker;
  let stats: StatsStore;
  let originality: OriginalityStore;
  let server: QuillEngineServer;
  let proxyServer: http.Server;
  let baseUrl = '';

  const origBaseUrl = MODELS_CONFIG.proxyBaseUrl;
  const origKey = process.env.QUILL_PROXY_API_KEY;

  beforeAll(async () => {
    proxyServer = http.createServer(async (req, res) => {
      if (req.method === 'GET' && req.url === '/v1/models') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ data: [{ id: 'claude-haiku-5-5' }] }));
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/chat/completions') {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(Buffer.from(c));
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          messages: Array<{ role: string; content: string }>;
        };
        const sys = body.messages[0]?.content ?? '';
        const usr = body.messages[1]?.content ?? '';

        let content = 'Rewritten output.';
        if (sys.includes('"suggestions"') && sys.includes('"tone"')) {
          // Structured /check response
          const hasUtilize = usr.includes('utilize');
          content = JSON.stringify({
            suggestions: hasUtilize
              ? [
                  {
                    p: 0,
                    original: 'utilize',
                    replacements: ['use'],
                    category: 'clarity',
                    title: 'Wordy verb',
                    message: "Use 'use' instead of 'utilize' for clarity.",
                    explanation: 'Plain language keeps prose concise.',
                  },
                ]
              : [],
            tone: [{ label: 'Informative', emoji: '📘', confidence: 0.88 }],
          });
        } else if (sys.includes('AI-authorship analyst')) {
          // Deep AI scan judge (deterministic test response).
          content = JSON.stringify({
            aiLikely: 42,
            reasons: ['Sentence rhythm is unusually even.', 'Stock email phrasing appears twice.'],
          });
        } else if (sys.includes('writing coach')) {
          content = 'This replacement fixes the spelling error so the sentence reads naturally.';
        } else if (sys.includes('drafting a reply')) {
          content = 'Sounds great, I will send the draft over shortly!';
        } else {
          content = 'Polished and clear text.';
        }

        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream');
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => {
      proxyServer.listen(0, '127.0.0.1', () => resolve());
    });
    const proxyPort = (proxyServer.address() as AddressInfo).port;
    (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl = `http://127.0.0.1:${proxyPort}/v1`;
    process.env.QUILL_PROXY_API_KEY = 'test-contract-key';

    rules = new RulesChecker({ ltPort: 18739 });
    await rules.start();
    stats = new StatsStore(':memory:');
    originality = new OriginalityStore({ dbPath: ':memory:' });
    server = new QuillEngineServer({ rules, stats, originality });
    const addr = await server.listen(0, '127.0.0.1');
    baseUrl = `http://${addr.host}:${addr.port}`;
  }, 35_000);

  afterAll(async () => {
    const t0 = Date.now();
    const step = (name: string) => console.log(`[contract teardown] ${name} +${Date.now() - t0}ms`);
    (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl = origBaseUrl;
    if (origKey === undefined) {
      delete process.env.QUILL_PROXY_API_KEY;
    } else {
      process.env.QUILL_PROXY_API_KEY = origKey;
    }
    await server.close();
    step('engine server closed');
    await rules.stop();
    step('LanguageTool stopped');
    stats.close();
    originality.close();
    // The fake proxy can keep pooled sockets open (the engine's outbound
    // keep-alives); force them after a short grace period so teardown is
    // bounded under a full parallel suite.
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => {
        try {
          (proxyServer as unknown as { closeAllConnections(): void }).closeAllConnections();
        } catch {
          /* not available */
        }
        resolve();
      }, 8_000);
      proxyServer.close(() => {
        clearTimeout(force);
        resolve();
      });
    });
    step('fake proxy closed');
  }, 35_000);

  it('allows chrome-extension://* CORS preflight and responses', async () => {
    const extOrigin = 'chrome-extension://abcdefghijklmnop';
    const pre = await fetch(`${baseUrl}/health`, {
      method: 'OPTIONS',
      headers: { Origin: extOrigin },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(extOrigin);

    const res = await fetch(`${baseUrl}/health`, {
      headers: { Origin: extOrigin },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(extOrigin);
    const body = (await res.json()) as HealthResponse;
    expect(body.ok).toBe(true);
    expect(typeof body.version).toBe('string');
    expect(body.rules).toBe(true);
    expect(body.ai).toBe(true);
  });

  it('POST /check/fast returns exact UTF-16 offsets around emojis, stable IDs, and respects dictionary & en-GB', async () => {
    const text = 'Hello 🚀👍🏽 world! Teh quillword test continued and I went too the store.';
    const res = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        language: 'en-US',
        dictionary: ['quillword'],
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    expect(data.suggestions.length).toBeGreaterThanOrEqual(1);

    const originals = data.suggestions.map((s) => s.original);
    // "Teh" is caught by the deterministic rules (the LT layer treats
    // Capitalized tokens as names); "too the" by LanguageTool.
    expect(originals).toContain('Teh');
    expect(originals).not.toContain('quillword');

    for (const s of data.suggestions) {
      expect(text.slice(s.start, s.end)).toBe(s.original);
      expect(s.source).toBe('rules');
      expect(s.id).toBe(suggestionId(s.start, s.end, s.original, s.replacements[0]));
      expect(['correctness', 'clarity', 'engagement', 'delivery']).toContain(s.category);
    }

    // en-GB should accept "colour" while en-US flags it
    const gbRes = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'The colour of the sky is blue.',
        language: 'en-GB',
      }),
    });
    const gbData = (await gbRes.json()) as CheckFastResponse;
    expect(gbData.suggestions.map((s) => s.original)).not.toContain('colour');

    const usRes = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'The colour of the sky is blue.',
        language: 'en-US',
      }),
    });
    const usData = (await usRes.json()) as CheckFastResponse;
    expect(usData.suggestions.map((s) => s.original)).toContain('colour');

    // Modern tech/workplace words should not produce spelling false positives
    const techRes = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'We reviewed carryover, oauth, mutex, and runbook updates during standup.',
        language: 'en-US',
      }),
    });
    const techData = (await techRes.json()) as CheckFastResponse;
    expect(techData.suggestions).toHaveLength(0);
  });

  it('never corrects quoted material or reference-list entries (citation guard)', async () => {
    const text = [
      'She wrote "I definately wont forget this" in her diary.',
      '',
      'References',
      'Smith, J. (2020). Teh Case for Slower News. Example Press.',
      '',
      'After the list, checking resumes and teh goverment matters again.',
    ].join('\n');

    const res = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: 'en-US' }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    const originals = data.suggestions
      .map((s) => s.original)
      .join('|')
      .toLowerCase();

    // Quoted material and the reference entry stay untouched.
    expect(originals).not.toContain('definately');
    expect(originals).not.toContain('wont');
    expect(originals).not.toContain('teh case');
    // The diary sentence around the quote and the prose after the list are
    // still checked (the outside mistake is caught).
    expect(originals).toContain('goverment');
  });

  it('POST /check/fast handles 1,000-word document under 300ms on incremental / warm checks', async () => {
    const cleanPara =
      'Software teams often debate whether to build custom tooling or adopt existing platforms. Clear documentation helps new contributors understand architectural boundaries and avoid subtle bugs.';
    const paras = Array.from({ length: 40 }, (_, i) => `Section ${i + 1}: ${cleanPara}`);
    const doc1k = paras.join('\n\n');

    // Initial check populates paragraph cache
    await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: doc1k, language: 'en-US' }),
    });

    // Incremental 1-paragraph edit on 1,000 words must be well under 300ms
    const edited = paras
      .map((p, i) => (i === 12 ? 'This paragraph has a smple typo.' : p))
      .join('\n\n');
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: edited, language: 'en-US' }),
    });
    const elapsed = performance.now() - t0;
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    expect(data.suggestions.some((s) => s.original === 'smple')).toBe(true);
    expect(elapsed).toBeLessThan(300);
  });

  it('POST /check/fast prioritises the visible range and validates the optional hint', async () => {
    const filler =
      'The quarterly planning document is available for review in the shared workspace today.';
    const paras = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}. ${filler}`);
    // Brand-new text: nothing cached. The typo sits in paragraph 20, far from
    // the start, and inside the supplied visible range.
    paras[19] = 'Paragraph 20. We noticed a smple typo in this visible paragraph.';
    const text = paras.join('\n\n');
    const rangeStart = text.indexOf('Paragraph 20.');
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        language: 'en-US',
        visibleRange: { start: rangeStart, end: rangeStart + 120 },
      }),
    });
    const elapsed = performance.now() - t0;
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    expect(data.suggestions.some((s) => s.original === 'smple')).toBe(true);
    // Visible-first: the response does not wait for every distant paragraph.
    expect(elapsed).toBeLessThan(300);

    const bad = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello world.', visibleRange: { start: -2, end: 5 } }),
    });
    expect(bad.status).toBe(400);
  });

  it('POST /check/fast handles a brand-new 1,000-word document in under 300 ms', async () => {
    const times: number[] = [];
    for (let run = 0; run < 3; run++) {
      const para = `Run ${run}. Software teams often debate whether to build custom tooling or adopt existing platforms for their workflows and release pipelines. Clear documentation helps new contributors understand architectural boundaries, avoid subtle bugs, and ship reliable updates on schedule.`;
      const doc = Array.from({ length: 40 }, (_, i) => `Section ${run}-${i + 1}: ${para}`).join(
        '\n\n',
      );
      const t0 = performance.now();
      const res = await fetch(`${baseUrl}/check/fast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: doc, language: 'en-US' }),
      });
      const elapsed = performance.now() - t0;
      expect(res.status).toBe(200);
      times.push(elapsed);
    }
    times.sort((a, b) => a - b);
    expect(times[1]).toBeLessThan(300);
  });

  it("POST /check/fast handles a single paragraph larger than LanguageTool's limit", async () => {
    // One 200k+ character paragraph with no line breaks: previously one
    // oversized LT request was rejected with HTTP 400 and the check failed
    // with a 500. The engine now splits it at sentence boundaries.
    const sentence = 'I recieve teh letter and file it away. ';
    const repetitions = Math.ceil(210_000 / sentence.length) + 1;
    const text = sentence.repeat(repetitions);
    expect(text.length).toBeGreaterThan(200_000);

    const res = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: 'en-US' }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;

    // The planted mistakes in every chunk are still found...
    const originals = data.suggestions.map((s) => s.original);
    expect(originals).toContain('recieve');
    expect(originals).toContain('teh');
    // ...and every suggestion slices the original text exactly.
    for (const s of data.suggestions) {
      expect(text.slice(s.start, s.end)).toBe(s.original);
    }
  }, 180_000);

  it('POST /check/fast passes pathological huge tokens through and still checks the prose', async () => {
    // A 60k-character blob followed by normal prose. LanguageTool handles
    // huge single tokens in linear time natively; the check must not fail,
    // the mistakes after the blob must still be caught, and every offset
    // must slice the original text exactly.
    const blob = 'A'.repeat(60_000);
    const text = `Data blob: ${blob} and then I recieve teh final report.`;
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}/check/fast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: 'en-US' }),
    });
    const elapsed = performance.now() - t0;
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckFastResponse;
    const originals = data.suggestions.map((s) => s.original);
    expect(originals).toContain('recieve');
    expect(originals).toContain('teh');
    for (const s of data.suggestions) {
      expect(text.slice(s.start, s.end)).toBe(s.original);
    }
    // A regression here (for example replacing the blob with spaces, which
    // is LanguageTool's own pathological input) would blow this budget.
    expect(elapsed).toBeLessThan(30_000);
  }, 60_000);

  it('POST /check/fast keeps every request green under a concurrent burst', async () => {
    // 24 simultaneous short checks used to overload LanguageTool's 8-thread
    // pool, which started rejecting with HTTP 500; the engine surfaced those
    // as 500s to the client (20/20 failures in the concurrency probe before
    // the pacing gate). Every request must now complete with 200 and find
    // its planted mistakes.
    const N = 24;
    // Each request carries a few hundred words so the burst represents real
    // concurrent editing load, not just 24 tiny strings.
    const filler =
      'Software teams often debate whether to build custom tooling or adopt existing platforms for their workflows. ';
    const results = await Promise.all(
      Array.from({ length: N }, (_, i) =>
        (async () => {
          const res = await fetch(`${baseUrl}/check/fast`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: `Concurrent probe ${i}: I recieve teh letter. ${filler.repeat(12)}`,
              language: 'en-US',
            }),
          });
          const data = (await res.json()) as CheckFastResponse;
          return { status: res.status, originals: data.suggestions.map((s) => s.original) };
        })(),
      ),
    );
    for (const r of results) {
      expect(r.status).toBe(200);
      expect(r.originals).toContain('recieve');
      expect(r.originals).toContain('teh');
    }
  }, 120_000);

  it("learns from feedback: 'never show this again' removes a suggestion from later checks", async () => {
    const text = 'The report has a smple typo and a teh mistake in it.';
    const check = async () => {
      const r = await fetch(`${baseUrl}/check/fast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language: 'en-US' }),
      });
      return (await r.json()) as CheckFastResponse;
    };
    const before = await check();
    const target = before.suggestions.find((s) => s.original === 'smple');
    expect(target).toBeDefined();

    const ev = await fetch(`${baseUrl}/stats/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'dismissed',
        category: target!.category,
        original: target!.original,
        title: target!.title,
        mute: true,
      }),
    });
    expect(ev.status).toBe(200);

    const after = await check();
    expect(after.suggestions.some((s) => s.original === 'smple')).toBe(false);
    // Unrelated suggestions are untouched.
    expect(after.suggestions.some((s) => s.original === 'teh')).toBe(true);
  });

  it('POST /check returns merged suggestions, score, tone, counts, and stats', async () => {
    const text = 'We should utilize teh new API to ship faster.';
    const res = await fetch(`${baseUrl}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        language: 'en-US',
        goals: {
          audience: 'general',
          formality: 'neutral',
          domain: 'business',
          intent: 'inform',
        },
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as CheckResponse;
    expect(data.score).toBeGreaterThanOrEqual(0);
    expect(data.score).toBeLessThanOrEqual(100);
    expect(data.tone.length).toBeGreaterThanOrEqual(1);
    expect(data.tone[0].confidence).toBeGreaterThanOrEqual(0);
    expect(data.tone[0].confidence).toBeLessThanOrEqual(1);
    expect(data.stats.words).toBe(9);
    expect(data.stats.readingTimeSec).toBeGreaterThanOrEqual(1);
    expect(data.suggestions.map((s) => s.original)).toEqual(
      expect.arrayContaining(['utilize', 'teh']),
    );
    expect(data.counts.correctness + data.counts.clarity).toBeGreaterThanOrEqual(2);
    // Additive optional (2026-11-18): per-category performance scores.
    expect(data.categoryScores).toBeDefined();
    const cs = data.categoryScores!;
    expect(Object.keys(cs).sort()).toEqual(['clarity', 'correctness', 'delivery', 'engagement']);
    for (const value of Object.values(cs)) {
      expect(value).toBeGreaterThanOrEqual(30);
      expect(value).toBeLessThanOrEqual(99);
    }
    expect(cs.correctness).toBeLessThan(99);
    expect(cs.clarity).toBeLessThan(99);
    expect(cs.delivery).toBe(99);
    expect(cs.engagement).toBe(99);
  });

  it('POST /rewrite supports every rewrite mode and the SSE contract', async () => {
    for (const mode of REWRITE_MODES as readonly RewriteMode[]) {
      const res = await fetch(`${baseUrl}/rewrite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'Please review this draft soon.',
          mode,
          ...(mode === 'custom' ? { instruction: 'Turn into haiku' } : {}),
        }),
      });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain('data: {"delta":');
      expect(text).toContain('data: {"done":true}');
    }
  });

  it('POST /originality indexes a scan and reports shared passages with earlier scans', async () => {
    // First scan: nothing indexed yet, so no matches.
    const first = await fetch(`${baseUrl}/originality`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Essay A',
        text: 'The migration of monarch butterflies spans thousands of miles across North America every single year without fail.',
      }),
    });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as OriginalityResponse;
    expect(firstBody.documentId).toBeGreaterThan(0);
    expect(firstBody.title).toBe('Essay A');
    expect(firstBody.matches).toEqual([]);
    expect(firstBody.summary).toContain('No shared passages');

    // Second scan shares a long verbatim passage with the first.
    const second = await fetch(`${baseUrl}/originality`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Essay B',
        text: 'My cousin wrote that the migration of monarch butterflies spans thousands of miles across North America every single year without fail, which amazed me.',
      }),
    });
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as OriginalityResponse;
    expect(secondBody.matches.length).toBe(1);
    const match = secondBody.matches[0];
    expect(match.title).toBe('Essay A');
    expect(match.passages.length).toBe(1);
    expect(match.passages[0].text).toContain('migration of monarch butterflies');
    expect(match.passages[0].words).toBeGreaterThanOrEqual(8);
    expect(match.overlap).toBeGreaterThan(0);
    expect(match.overlap).toBeLessThanOrEqual(1);

    // A fresh unrelated text matches nothing.
    const third = await fetch(`${baseUrl}/originality`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Essay C',
        text: 'Quantum tunneling lets particles pass through barriers that classical physics says are impenetrable walls.',
      }),
    });
    const thirdBody = (await third.json()) as OriginalityResponse;
    expect(thirdBody.matches).toEqual([]);

    // Empty text is a 400, never an index write.
    const empty = await fetch(`${baseUrl}/originality`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '   ' }),
    });
    expect(empty.status).toBe(400);
  });

  it('POST /citation formats APA, MLA, Chicago and Harvard for web, book and journal sources', async () => {
    const web = await fetch(`${baseUrl}/citation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'web',
        fields: {
          authors: 'Jane Doe; John Smith',
          title: 'How Bees Navigate',
          container: 'Nature Notes',
          year: '2026',
          url: 'https://naturenotes.example/bees',
          accessed: '2026-11-18',
        },
      }),
    });
    expect(web.status).toBe(200);
    const webBody = (await web.json()) as CitationResponse;
    expect(webBody.citations.map((c) => c.style)).toEqual(['apa', 'mla', 'chicago', 'harvard']);
    const apa = webBody.citations[0];
    expect(apa.bibliography).toContain('Doe, J., & Smith, J.');
    expect(apa.bibliography).toContain('(2026)');
    expect(apa.bibliography).toContain('https://naturenotes.example/bees');
    expect(apa.inText).toBe('(Doe & Smith, 2026)');
    const mla = webBody.citations[1];
    expect(mla.bibliography).toContain(`"How Bees Navigate."`);
    expect(mla.bibliography).toContain('Nature Notes');
    expect(mla.inText).toBe('(Doe and Smith)');
    const chicago = webBody.citations[2];
    expect(chicago.bibliography).toContain('Accessed November 18, 2026.');
    const harvard = webBody.citations[3];
    expect(harvard.bibliography).toContain('Doe, J. and Smith, J. (2026)');
    expect(harvard.bibliography).toContain('(Accessed: 18 November 2026).');
    expect(harvard.inText).toBe('(Doe and Smith, 2026)');

    // Journal article with volume/issue/pages, subset of styles.
    const journal = await fetch(`${baseUrl}/citation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'journal',
        styles: ['apa'],
        fields: {
          authors: 'Maria Chen',
          title: 'Sleep and Memory',
          container: 'Journal of Neuroscience',
          year: '2025',
          volume: '45',
          issue: '3',
          pages: '120-135',
          doi: '10.1234/jneuro.2025.0453',
        },
      }),
    });
    const journalBody = (await journal.json()) as CitationResponse;
    expect(journalBody.citations).toHaveLength(1);
    expect(journalBody.citations[0].bibliography).toContain('45(3), 120–135');
    expect(journalBody.citations[0].bibliography).toContain('https://doi.org/10.1234');

    // Book degrades gracefully with missing fields; notes explain what is absent.
    const book = await fetch(`${baseUrl}/citation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'book',
        fields: { title: 'Silent Spring', container: 'Houghton Mifflin', year: '1962' },
      }),
    });
    const bookBody = (await book.json()) as CitationResponse;
    expect(bookBody.notes.join(' ')).toContain('No authors given');
    expect(bookBody.citations[0].bibliography).toContain('Silent Spring');

    // Validation: bad source and bad styles are 400s.
    const badSource = await fetch(`${baseUrl}/citation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'podcast', fields: {} }),
    });
    expect(badSource.status).toBe(400);
    const badStyles = await fetch(`${baseUrl}/citation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'web', fields: {}, styles: ['turabian'] }),
    });
    expect(badStyles.status).toBe(400);
    expect(await badStyles.text()).toContain('harvard');
    // Harvard is now one of the four valid styles, not a rejection example.
    const harvardOnly = await fetch(`${baseUrl}/citation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'web',
        fields: { title: 'Solo', year: '2026' },
        styles: ['harvard'],
      }),
    });
    expect(harvardOnly.status).toBe(200);
    expect(((await harvardOnly.json()) as CitationResponse).citations).toHaveLength(1);
  });

  it('POST /ai-scan fuses the local heuristic with the model judge', async () => {
    const text =
      'I am writing to provide an update on the quarterly review. The team has completed the first phase, and I hope this email finds you well. ' +
      "Please don't hesitate to reach out if you have any questions or concerns about the timeline. " +
      'Thank you for taking the time to read this update; the next milestone is scheduled for Friday, and the report will follow shortly after. ' +
      'I appreciate your understanding as we work through the remaining details together.';
    const res = await fetch(`${baseUrl}/ai-scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      verdict: {
        label: string;
        likelihood: number;
        summary: string;
        disclaimer: string;
        evidence: unknown[];
      };
      local: { likelihood: number };
      model?: { likelihood: number; reasons: string[]; model: string };
      offline?: boolean;
    };
    // Local heuristic present and shaped like /check's aiWriting.
    expect(typeof body.local.likelihood).toBe('number');
    // The judge ran (fake proxy) and its verdict was fused in.
    expect(body.model).toBeDefined();
    expect(body.model!.likelihood).toBe(0.42);
    expect(body.model!.reasons).toHaveLength(2);
    expect(body.offline).toBeUndefined();
    expect(body.verdict.label).toBe('medium'); // 0.42-ish fused with a low local
    expect(body.verdict.disclaimer).toContain('not proof of AI authorship');
    expect(Array.isArray(body.verdict.evidence)).toBe(true);
  });

  it('POST /ai-scan degrades to the local heuristic for short text and 400s on empty', async () => {
    const short = await fetch(`${baseUrl}/ai-scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Too short to judge.' }),
    });
    expect(short.status).toBe(200);
    const shortBody = (await short.json()) as {
      verdict: { likelihood: number };
      local: { likelihood: number };
      model?: unknown;
    };
    expect(shortBody.verdict.likelihood).toBe(shortBody.local.likelihood);
    expect(shortBody.model).toBeUndefined();

    const empty = await fetch(`${baseUrl}/ai-scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '   ' }),
    });
    expect(empty.status).toBe(400);
  });

  it('POST /reply, POST /explain, POST /stats/event, GET /stats/weekly, and error responses follow contract', async () => {
    const replyRes = await fetch(`${baseUrl}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: 'Hey, are we still on for 3pm?',
        intent: 'Confirm 3pm works',
      }),
    });
    expect(replyRes.status).toBe(200);
    const replyRaw = await replyRes.text();
    expect(replyRaw).toContain('data: {"delta":');
    expect(replyRaw).toContain('data: {"done":true}');

    const explainRes = await fetch(`${baseUrl}/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Ths is broken.',
        suggestion: {
          id: 'abc',
          start: 0,
          end: 3,
          original: 'Ths',
          replacements: ['This'],
          category: 'correctness',
          title: 'Spelling',
          message: 'Possible typo.',
          source: 'rules',
        },
      }),
    });
    expect(explainRes.status).toBe(200);
    const explainBody = (await explainRes.json()) as {
      explanation: string;
      why?: string;
      example?: string;
    };
    expect(explainBody.explanation.length).toBeGreaterThan(5);
    // Additive optional explain fields (2026-11-18): one-line why + example.
    expect(explainBody.why).toBe('Possible typo.');
    expect(explainBody.example).toBe('Ths is broken. → This is broken.');

    // Malformed suggestions are rejected with 400, not a 500 from the explain helpers.
    for (const suggestion of [
      { original: 'go' },
      { original: 'go', replacements: 'go', message: 'x', title: 't', start: 0, end: 2 },
      { original: 'go', replacements: [], message: 'x', title: 't', start: '0', end: 2 },
      { original: 'go', replacements: [], message: 5, title: 't', start: 0, end: 2 },
      {
        original: 'go',
        replacements: [],
        message: 'x',
        title: 't',
        start: 0,
        end: 2,
        explanation: 5,
      },
    ]) {
      const badExplain = await fetch(`${baseUrl}/explain`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'He go home.', suggestion }),
      });
      expect(badExplain.status).toBe(400);
    }

    const evRes = await fetch(`${baseUrl}/stats/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'accepted', category: 'correctness' }),
    });
    expect(evRes.status).toBe(200);
    expect(await evRes.json()).toEqual({ ok: true });

    const weeklyRes = await fetch(`${baseUrl}/stats/weekly`);
    expect(weeklyRes.status).toBe(200);
    const weekly = (await weeklyRes.json()) as StatsWeeklyResponse;
    expect(weekly.accepted).toBeGreaterThanOrEqual(1);
    expect(weekly.byCategory.correctness).toBeGreaterThanOrEqual(1);
    expect(weekly.words).toBeGreaterThanOrEqual(9);
    expect(weekly.streakDays).toBeGreaterThanOrEqual(1);

    // 400 & 404 error contracts
    const badRes = await fetch(`${baseUrl}/rewrite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'hi', mode: 'bogus' }),
    });
    expect(badRes.status).toBe(400);
    expect(await badRes.json()).toHaveProperty('error');

    const notFound = await fetch(`${baseUrl}/nonexistent`);
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toHaveProperty('error');
  });
});
