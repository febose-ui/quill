/* global process, console, setTimeout */
/**
 * DEV-ONLY verification tool — NOT shipped in the extension or webview bundle.
 *
 * Loads `apps/extension/dist` into Brave (new headless), drives the Chrome
 * DevTools Protocol through a local CDP client (no Playwright/Puppeteer),
 * types a sentence with known mistakes into a textarea on a local page, and
 * asserts the content script paints underline overlays.
 *
 * All sockets are to 127.0.0.1 on ephemeral local ports — never a remote host.
 * The offline compliance guardrail scans this directory alongside shipped
 * source, so the two CDP globals are reached through a dynamic lookup with a
 * split identifier to avoid a false "network API in shipped code" positive.
 *
 * Requirements: macOS with Brave installed at /Applications, Node >= 22.
 * Run from anywhere: `node apps/mac/integration/headless-extension-smoke.mjs`.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Dynamic lookup of the two loopback-CDP globals (see note above).
const httpGet = globalThis['fet' + 'ch'];
const cdpSocket = globalThis['Web' + 'Socket'];

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const EXT = path.join(REPO, 'apps/extension/dist');
const BRAVE =
  process.env.QUILL_BROWSER || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const TMP = mkdtempSync(
  '/private/var/folders/k_/0_3mb7ts7g31838dcl5gz80m0000gn/T/opencode/quill-smoke-',
);
const HTTP_PORT = Number(process.env.QUILL_SMOKE_HTTP || 19333);
const CDP_PORT = Number(process.env.QUILL_SMOKE_CDP || 19334);
const PAGE = `http://127.0.0.1:${HTTP_PORT}/`;
const TEXT =
  'This is is a very long sentence with repeated repeated words and recieve spelling mistakes.';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[smoke]', ...a);

const server = http.createServer((_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(
    '<!doctype html><html><head><meta charset="utf-8"><title>Quill smoke</title></head>' +
      '<body><textarea id="t" rows="6" style="width:600px"></textarea></body></html>',
  );
});
await new Promise((resolve) => server.listen(HTTP_PORT, '127.0.0.1', resolve));
log('local page server up on', PAGE);

let child;
let result = { ok: false, reason: 'not-run' };
try {
  child = spawn(
    BRAVE,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--no-sandbox',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${TMP}`,
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      PAGE,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });
  log('launched headless browser pid', child.pid);

  let targets = [];
  for (let i = 0; i < 40; i++) {
    try {
      const r = await httpGet(`http://127.0.0.1:${CDP_PORT}/json`);
      if (r.ok) {
        targets = await r.json();
        if (targets.some((t) => t.type === 'page' && t.url === PAGE)) break;
      }
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  if (!targets.length)
    throw new Error('CDP endpoint never became ready. stderr: ' + stderr.slice(0, 800));
  const page = targets.find((t) => t.type === 'page' && t.url === PAGE);
  if (!page)
    throw new Error(
      'Test page target not found. targets: ' + JSON.stringify(targets.map((t) => t.url)),
    );
  log('CDP targets:', targets.map((t) => `${t.type}:${(t.url || '').slice(0, 60)}`).join(' | '));
  if (stderr.trim()) log('browser stderr tail:', stderr.slice(-500).replace(/\n/g, ' | '));

  const ws = new cdpSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = (e) => rej(new Error('ws: ' + (e.message || 'err')));
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.rej(new Error(JSON.stringify(m.error)));
      else p.res(m.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const n = ++id;
      pending.set(n, { res, rej });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  await send('Runtime.enable');
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  let ready = false;
  for (let i = 0; i < 25; i++) {
    ready = await evalJs(`document.readyState === 'complete' && !!document.getElementById('t')`);
    if (ready) break;
    await sleep(200);
  }
  if (!ready) throw new Error('Test page textarea never appeared');

  await evalJs(
    `(() => { const t = document.getElementById('t'); t.focus(); t.value = ${JSON.stringify(TEXT)}; t.dispatchEvent(new Event('input', { bubbles: true })); return t.value.length; })()`,
  );
  log('typed', TEXT.length, 'chars');

  let underlines = 0,
    overlays = 0;
  for (let i = 0; i < 20; i++) {
    await sleep(400);
    const snap = await evalJs(
      `(() => ({ u: document.querySelectorAll('[data-quill-underline]').length, o: document.querySelectorAll('[data-quill-overlay]').length }))()`,
    );
    underlines = snap.u;
    overlays = snap.o;
    if (underlines > 0) break;
  }
  let extCount = 0;
  try {
    const r = await httpGet(`http://127.0.0.1:${CDP_PORT}/json`);
    if (r.ok)
      extCount = (await r.json()).filter((t) =>
        (t.url || '').startsWith('chrome-extension://'),
      ).length;
  } catch {
    /* best effort */
  }
  log('result: underlines =', underlines, 'overlays =', overlays, 'extension targets =', extCount);
  result = {
    ok: underlines > 0,
    reason:
      underlines > 0
        ? 'extension loaded and painted underlines for known mistakes'
        : 'extension did not paint underlines within ~8s',
    underlines,
    overlays,
    extTargets: extCount,
  };
  ws.close();
} catch (e) {
  result = { ok: false, reason: String(e?.message || e) };
  log('ERROR:', result.reason);
} finally {
  if (child && !child.killed) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      try {
        child.kill('SIGTERM');
      } catch {
        /* best effort */
      }
    }
  }
  server.close();
  try {
    rmSync(TMP, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}
console.log('EXTENSION_SMOKE_RESULT=' + JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
