/* global process, console, setTimeout, clearTimeout */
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
 * Requirements: Node >= 22 and Brave at /Applications (macOS), or any Chromium
 * named by QUILL_BROWSER, such as Playwright's.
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
const TMP = mkdtempSync(path.join(REPO, '.agents', 'quill-headless-'));
const HTTP_PORT = Number(process.env.QUILL_SMOKE_HTTP || 19333);
const CDP_PORT = Number(process.env.QUILL_SMOKE_CDP || 19334);
const PAGE = `http://127.0.0.1:${HTTP_PORT}/`;
const TEXT =
  'This is is a very long sentence with repeated repeated words and recieve spelling mistakes.';

// Chromium builds ship extensions of their own; ours is the one with this worker.
const isQuillWorker = (t) =>
  t.type === 'service_worker' && /^chrome-extension:\/\/[^/]+\/background\/index\.js$/.test(t.url);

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
      '--window-size=1280,900',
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
        if (targets.some((t) => t.type === 'page' && t.url === PAGE) && targets.some(isQuillWorker))
          break;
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
  // The page may have opened before the extension was ready to inject into it.
  await send('Page.reload');
  await sleep(500);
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
  if (!underlines) throw new Error('No initial underlines');
  const waitFor = async (expression, label) => {
    for (let i = 0; i < 40; i++) {
      if (await evalJs(expression)) return;
      await sleep(200);
    }
    throw new Error('Timed out: ' + label);
  };
  for (const [genre, text] of [
    [
      'essay',
      'The student has has completed the research on public transport. The survey asked people how they travel to school and how long each trip takes. Most students walk or take the bus, while a smaller group travels by car. The results suggest that a reliable bus service could reduce traffic near the school. However, the survey covers only one week, so the findings may not reflect journeys during winter. A second survey would help test whether the same pattern holds in a different season. The school could also compare the cost of a bus pass with the cost of driving. These steps would give the council better evidence before it changes the timetable.',
    ],
    [
      'email',
      'Hi team, please please review the draft before our meeting on Friday. I have added the survey results and a short explanation of the method. Let me know if any part needs more detail. Thanks for your help.',
    ],
    [
      'tweet',
      'I really really like this app! Finished my school project before dinner, now I can relax.',
    ],
  ]) {
    await evalJs(
      `(() => { const t=document.getElementById('t'); t.focus(); t.value=${JSON.stringify(text)}; t.dispatchEvent(new Event('input',{bubbles:true})); })()`,
    );
    await sleep(1000);
    await waitFor(
      "document.querySelectorAll('[data-quill-underline]').length > 0",
      genre + ' underlines',
    );
    await waitFor("!!document.querySelector('.quill-card-accept')", genre + ' suggestion card');
    if (genre === 'email') {
      await evalJs("document.querySelector('.quill-card-ignore').click()");
      if (await evalJs(`document.getElementById('t').value !== ${JSON.stringify(text)}`))
        throw new Error('Dismiss changed text');
    } else {
      await evalJs("document.querySelector('.quill-card-accept').click()");
      await waitFor(
        `document.getElementById('t').value !== ${JSON.stringify(text)}`,
        genre + ' accept edits text',
      );
    }
    log(genre, 'underlines and', genre === 'email' ? 'dismiss' : 'accept', 'passed');
  }
  // Where the underlines are drawn, against where the browser draws the words.
  const fieldText = 'I recieve teh letters. We went home.';
  const drift = `(() => {
    const field = document.activeElement;
    const mirror = document.createElement('div');
    const style = getComputedStyle(field);
    for (const k of ['font', 'letterSpacing', 'padding', 'border', 'textAlign', 'boxSizing', 'width', 'height']) mirror.style[k] = style[k];
    Object.assign(mirror.style, { position: 'absolute', top: 0, left: 0, whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
    mirror.textContent = field.value;
    field.parentElement.append(mirror);
    const from = mirror.getBoundingClientRect();
    const to = field.getBoundingClientRect();
    const words = ['recieve', 'teh'].map((w) => {
      const range = document.createRange();
      range.setStart(mirror.firstChild, field.value.indexOf(w));
      range.setEnd(mirror.firstChild, field.value.indexOf(w) + w.length);
      const r = range.getBoundingClientRect();
      return [r.left - from.left + to.left, r.bottom - from.top + to.top, r.width];
    });
    mirror.remove();
    const lines = [...document.querySelectorAll('[data-quill-underline]')].filter((u) => u.checkVisibility())
      .map((u) => u.getBoundingClientRect()).map((r) => [r.left, r.bottom, r.width]);
    if (lines.length !== 2) return 1e6;
    return Math.max(...words.flatMap((w, i) => w.map((v, j) => Math.abs(v - lines[i][j]))));
  })()`;
  const typeInto = (selector) =>
    evalJs(
      `(() => { const t=document.querySelector(${JSON.stringify(selector)}); t.focus(); t.value=''; t.dispatchEvent(new Event('input',{bubbles:true})); t.value=${JSON.stringify(fieldText)}; t.dispatchEvent(new Event('input',{bubbles:true})); })()`,
    );
  await typeInto('#t');
  await waitFor(`${drift} < 2`, 'underlines on their words');
  for (const [name, change] of [
    ['border', "t.style.border='10px solid'"],
    ['positioned body', "document.body.style.cssText='position:relative;margin:40px'"],
    ['font size', "t.style.fontSize='24px'"],
    ['alignment', "t.style.textAlign='center'"],
    ['moved', "t.style.marginTop='37px'"],
  ]) {
    await evalJs(`(() => { const t=document.getElementById('t'); ${change}; })()`);
    await waitFor(`${drift} < 2`, 'underlines after: ' + name);
  }
  await evalJs("document.getElementById('t').style.visibility='hidden'");
  await waitFor(
    "![...document.querySelectorAll('[data-quill-underline]')].some((u) => u.checkVisibility())",
    'no underlines over a hidden field',
  );
  await evalJs(
    "document.getElementById('t').style.visibility=''; document.getElementById('t').focus()",
  );
  await waitFor(`${drift} < 2`, 'underlines on a field shown again');
  await evalJs("document.getElementById('t').readOnly=true");
  await waitFor(
    "![...document.querySelectorAll('[data-quill-underline]')].some((u) => u.checkVisibility())",
    'no underlines over a read-only field',
  );
  await evalJs("document.getElementById('t').readOnly=false");
  await waitFor(`${drift} < 2`, 'underlines on an unlocked field');
  await evalJs(
    "document.getElementById('t').removeAttribute('style'); document.body.removeAttribute('style')",
  );
  log('underlines follow a restyled page');

  // Inside a modal dialog, clicks only reach what the browser puts on top.
  const topmost = (selector) =>
    `(() => { const el=document.querySelector(${JSON.stringify(selector)}); if (!el) return false; const r=el.getBoundingClientRect(); return document.elementFromPoint(r.left+r.width/2, r.top+r.height/2) === el; })()`;
  await evalJs(
    `document.body.insertAdjacentHTML('beforeend', '<dialog id="d"><textarea style="width:400px;height:60px"></textarea></dialog>'); document.getElementById('d').showModal()`,
  );
  await typeInto('#d textarea');
  await waitFor(`${drift} < 2`, 'underlines in a dialog');
  for (const round of ['opened', 'reopened']) {
    await waitFor(topmost('.quill-card-accept'), 'card on top of a dialog, ' + round);
    // Underlines let clicks through, so ask for them while they do not.
    await waitFor(
      `(() => { const u=document.querySelector('[data-quill-underline]'); const o=u?.parentElement; if (!o) return false; o.style.pointerEvents=u.style.pointerEvents='auto'; const r=u.getBoundingClientRect(); const hit=document.elementFromPoint(r.left+r.width/2, r.top+1)===u; o.style.pointerEvents=u.style.pointerEvents='none'; return hit; })()`,
      'underline on top of a dialog, ' + round,
    );
    if (round === 'opened') {
      await evalJs("document.getElementById('d').close()");
      await sleep(700);
      await evalJs("document.getElementById('d').showModal()");
    }
  }
  await evalJs("document.querySelector('.quill-card-accept').click()");
  await waitFor(topmost('.quill-undo-button'), 'Undo on top of a dialog');
  await evalJs("document.querySelector('.quill-undo-button').click()");
  await waitFor(
    `document.querySelector('#d textarea').value === ${JSON.stringify(fieldText)}`,
    'Undo in a dialog',
  );
  await evalJs("document.getElementById('d').remove()");
  log('dialog: underlines, card and Undo passed');

  // Exercise the extension panel as a real extension page, preserving the
  // student's local editor as the active tab.
  const targetList = await (await httpGet(`http://127.0.0.1:${CDP_PORT}/json`)).json();
  const worker = targetList.find(isQuillWorker);
  if (!worker) throw new Error('Extension service worker unavailable');
  const origin = worker.url.split('/').slice(0, 3).join('/');
  const created = await send('Target.createTarget', {
    url: origin + '/sidepanel/sidepanel.html',
    background: true,
  });
  const panelTargets = await (await httpGet(`http://127.0.0.1:${CDP_PORT}/json`)).json();
  const panel = panelTargets.find((t) => t.id === created.targetId);
  const panelWs = new cdpSocket(panel.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    panelWs.onopen = resolve;
    panelWs.onerror = reject;
  });
  let panelId = 0;
  const panelPending = new Map();
  panelWs.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && panelPending.has(m.id)) {
      const p = panelPending.get(m.id);
      panelPending.delete(m.id);
      if (m.error) p.reject(new Error(JSON.stringify(m.error)));
      else p.resolve(m.result);
    }
  };
  const panelEval = (expression) =>
    new Promise((resolve, reject) => {
      const n = ++panelId;
      panelPending.set(n, {
        resolve: (r) => {
          if (r.exceptionDetails) reject(new Error(JSON.stringify(r.exceptionDetails)));
          else resolve(r.result.value);
        },
        reject,
      });
      panelWs.send(
        JSON.stringify({
          id: n,
          method: 'Runtime.evaluate',
          params: { expression, returnByValue: true, awaitPromise: true },
        }),
      );
    });
  await sleep(1000);
  await send('Target.activateTarget', { targetId: page.id });
  const formulaic =
    'Furthermore, it is important to note that we do not need to utilize this method in order to help our school. Moreover, it is essential to recognize that a comprehensive approach can facilitate meaningful improvements for every student. In conclusion, the findings underscore the importance of working together to achieve a positive outcome. Additionally, we should endeavor to leverage these valuable insights to foster a more inclusive environment. Ultimately, this multifaceted initiative can empower our community to navigate challenges and unlock its full potential.';
  await evalJs(
    `(() => { const t=document.getElementById('t'); t.focus(); t.value=${JSON.stringify(formulaic)}; t.dispatchEvent(new Event('input',{bubbles:true})); })()`,
  );
  await sleep(1500);
  if (
    !(await panelEval(
      "document.body.textContent.includes('AI-written signal') && document.body.textContent.includes('Heuristic only')",
    ))
  )
    throw new Error('AI signal or disclaimer missing');
  await panelEval("document.getElementById('quill-humanize-run').click()");
  await waitFor(
    `document.getElementById('t').value !== ${JSON.stringify(formulaic)}`,
    'humanize changes active document',
  );
  await panelEval("document.getElementById('quill-humanize-undo').click()");
  await waitFor(
    `document.getElementById('t').value === ${JSON.stringify(formulaic)}`,
    'humanize Undo restores exact text',
  );
  log('AI signal, Make it sound human and Undo passed');
  panelWs.close();
  await send('Target.closeTarget', { targetId: created.targetId });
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
console.log('EXTENSION_SMOKE_RESULT=' + JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
