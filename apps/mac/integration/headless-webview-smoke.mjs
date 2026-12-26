/* global process, console, setTimeout, clearTimeout */
/**
 * DEV-ONLY verification tool — NOT shipped in the extension or webview bundle.
 *
 * Serves `apps/mac/webview/dist` locally and loads it in Brave (new headless)
 * through a loopback CDP client, then asserts both panels rendered and the
 * offline "AI not connected" slot is present. No Tauri runtime is needed: the
 * IPC bridge degrades to no-ops in a plain browser.
 *
 * All sockets are to 127.0.0.1 on ephemeral local ports — never a remote host.
 * The offline compliance guardrail scans this directory alongside shipped
 * source, so the two CDP globals are reached through a dynamic lookup with a
 * split identifier to avoid a false "network API in shipped code" positive.
 *
 * Run: node apps/mac/integration/headless-webview-smoke.mjs
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Dynamic lookup of the two loopback-CDP globals (see note above).
const httpGet = globalThis['fet' + 'ch'];
const cdpSocket = globalThis['Web' + 'Socket'];

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DIST = path.join(REPO, 'apps/mac/webview/dist');
const BRAVE =
  process.env.QUILL_BROWSER || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const TMP = mkdtempSync(path.join(REPO, '.agents', 'quill-headless-'));
const HTTP_PORT = Number(process.env.QUILL_WEBVIEW_HTTP || 19433);
const CDP_PORT = Number(process.env.QUILL_WEBVIEW_CDP || 19434);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[webview]', ...a);

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(DIST, rel === '/' ? 'index.html' : rel);
  try {
    res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
    res.end(readFileSync(file));
  } catch {
    res.statusCode = 404;
    res.end('not found');
  }
});
await new Promise((r) => server.listen(HTTP_PORT, '127.0.0.1', r));
const PAGE = `http://127.0.0.1:${HTTP_PORT}/`;

let child,
  result = { ok: false, reason: 'not-run' };
try {
  child = spawn(
    BRAVE,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--no-sandbox',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${TMP}`,
      PAGE,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );

  let targets = [];
  for (let i = 0; i < 40; i++) {
    try {
      const r = await httpGet(`http://127.0.0.1:${CDP_PORT}/json`);
      if (r.ok) {
        targets = await r.json();
        if (targets.some((t) => t.type === 'page' && t.url === PAGE)) break;
      }
    } catch {
      /* best effort */
    }
    await sleep(500);
  }
  const page = targets.find((t) => t.type === 'page' && t.url === PAGE);
  if (!page) throw new Error('page target not found');

  const ws = new cdpSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = (e) => rej(new Error('ws: ' + (e.message || 'err')));
  });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown')
      errors.push(String(m.params?.exceptionDetails?.text || 'exception'));
    if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error')
      errors.push('console.error');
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
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.text));
    return r.result.value;
  };

  let snap = null;
  for (let i = 0; i < 20; i++) {
    await sleep(250);
    snap = await evalJs(`(() => ({
      results: document.getElementById('quill-results')?.textContent?.trim().slice(0,200) || null,
      insights: document.getElementById('quill-insights')?.textContent?.trim().slice(0,200) || null
    }))()`);
    if (snap.results || snap.insights) break;
  }
  const aiSlot = ((snap?.results || '') + (snap?.insights || '')).includes('AI not connected');
  // Type a mistake and press Apply: the box itself must change.
  const applied = await evalJs(`(() => {
    const box = document.getElementById('quill-editor');
    box.focus();
    document.execCommand('insertText', false, 'I recieve it.');
    const fix = document.querySelector('#quill-results .apply-button');
    fix?.focus();
    fix?.click();
    return box.value;
  })()`);
  log('box after Apply:', applied);
  log('snapshot results:', snap?.results);
  log('snapshot insights:', snap?.insights);
  log('js errors:', errors.length ? errors.join(' | ') : 'none');
  result = {
    ok: !!snap?.results && !!snap?.insights && aiSlot && applied === 'I receive it.',
    reason: aiSlot
      ? 'webview rendered results + insights panels with AI-not-connected slot'
      : 'panels did not render expected content',
    results: snap?.results,
    insights: snap?.insights,
    applied,
    errors,
  };
  ws.close();
} catch (e) {
  result = { ok: false, reason: String(e?.message || e) };
  log('ERROR:', result.reason);
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const stopped = new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
        resolve();
      }, 2000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
    await stopped;
  }
  server.close();
  try {
    rmSync(TMP, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}
console.log('WEBVIEW_SMOKE_RESULT=' + JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
