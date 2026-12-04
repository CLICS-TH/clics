// The runner's own guards: the checklist and the check files must stay in step, and each floor assertion must
// fail on an undersized control. Run: node --test scripts/conventions/runner.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { CHECKLIST, CHECKS_DIR, PENDING, parseChecklist, loadRegistry, validate } from './lib/checklist.mjs';
import { assertTextFloor, assertTouchTarget } from './lib/floors.mjs';

const RUN = fileURLToPath(new URL('./run.mjs', import.meta.url));
const original = await readFile(CHECKLIST, 'utf8');
const { registry } = await loadRegistry();

// Runs the real CLI on a broken copy of the checklist, so the failure shown is the one CI would show.
async function runOn(markdown) {
  const dir = await mkdtemp(join(tmpdir(), 'conventions-'));
  const path = join(dir, 'checklist.md');
  await writeFile(path, markdown);
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [RUN, '--checklist', path, '--validate-only']);
    return { code: 0, stdout };
  } catch (e) {
    return { code: e.code, stdout: e.stdout };
  }
}

test('the committed checklist and the check files are in step', async () => {
  assert.deepEqual(validate(parseChecklist(original), registry), []);
  assert.equal((await runOn(original)).code, 0);
});

test('a row with no check fails the run', async () => {
  const broken = original.replace('`portal-chat/no-stop`', '`portal-chat/no-stop-renamed`');
  assert.notEqual(broken, original);
  const r = await runOn(broken);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /portal-chat\/no-stop-renamed\): row has no check/);
});

test('a check with no row fails the run', async () => {
  const broken = original.split('\n').filter((l) => !l.includes('`portal-chat/no-stop`')).join('\n');
  const r = await runOn(broken);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /check portal-chat\/no-stop has no checklist row/);
});

// No row of the committed checklist is pending now, so these two make their own example from an active row.
test('a pending row that names no ticket fails the run', async () => {
  const line = original.split('\n').find((l) => l.includes('`portal-chat/no-stop`'));
  const broken = original.replace(line, line.replace('| active |', '| pending |'));
  assert.notEqual(broken, original);
  const r = await runOn(broken);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /portal-chat\/no-stop\): pending row names no ticket/);
});

test('a row whose state disagrees with its check fails the run', () => {
  const rows = parseChecklist(original).map((r) => (r.check === 'portal-chat/no-stop' ? { ...r, state: 'pending #548' } : r));
  assert.match(validate(rows, registry).join('\n'), /no-stop\): row is pending but its check is implemented/);
});

test('an active row whose check is still PENDING fails the run', () => {
  assert.match(validate(parseChecklist(original), { ...registry, 'portal-chat/no-stop': PENDING }).join('\n'), /no-stop\): row is active but its check is PENDING/);
});

test('a row with a stray "|" in a cell fails to parse', () => {
  const line = original.split('\n').find((l) => l.includes('`portal-chat/no-stop`'));
  assert.throws(() => parseChecklist(original.replace(line, line.replace('in full', 'in | full'))), /8 cells, expected 7/);
});

// ---- floors: each assertion fails on an undersized control and passes on one that meets the floor ----
const browser = await chromium.launch({ headless: true });
test.after(() => browser.close());

async function phonePage(html) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.setContent(`<!doctype html><meta name=viewport content="width=device-width"><body style="margin:0;font-family:sans-serif">${html}</body>`);
  return page;
}

test('Thai text floor: fails at 14px Thai, passes at 15.36px', async () => {
  const page = await phonePage('<button id=small style="font-size:14px;min-height:44px">บันทึก</button><button id=ok style="font-size:15.36px;min-height:44px">บันทึก</button>');
  await assert.rejects(assertTextFloor(page.locator('#small')), /text floor: .*14px, floor 15.36px/);
  await assertTextFloor(page.locator('#ok'));
});

test('Thai text floor: measures text nested inside a control', async () => {
  const page = await phonePage('<a id=l href="#" style="font-size:16px">ดู<span style="font-size:13px">เพิ่ม</span></a>');
  await assert.rejects(assertTextFloor(page.locator('#l')), /"เพิ่ม" is 13px/);
});

test('micro text floor: fails at 11px, passes at 12px', async () => {
  const page = await phonePage('<span id=small style="font-size:11px">ล่าสุด</span><span id=ok style="font-size:12px">ล่าสุด</span>');
  await assert.rejects(assertTextFloor(page.locator('#small'), { micro: true }), /11px, floor 12px/);
  await assertTextFloor(page.locator('#ok'), { micro: true });
});

test('touch target: fails on a 32px button, passes at 44px', async () => {
  const page = await phonePage('<button id=small style="width:32px;height:32px">x</button><button id=ok style="width:44px;height:44px">x</button>');
  await assert.rejects(assertTouchTarget(page.locator('#small')), /hit area 32\.0x32\.0px/);
  await assertTouchTarget(page.locator('#ok'));
});

test('touch target: no exemption for a plain link', async () => {
  const page = await phonePage('<p style="font-size:16px">อ่าน <a id=l href="#">นโยบาย</a> ก่อน</p>');
  await assert.rejects(assertTouchTarget(page.locator('#l')), /touch target: <a#l>/);
});

test('touch target: no exemption for a checkbox; its label counts toward the hit area', async () => {
  const page = await phonePage('<input id=bare type=checkbox><label style="display:flex;align-items:center;min-height:44px;width:200px"><input id=labelled type=checkbox>ยินยอม</label>');
  await assert.rejects(assertTouchTarget(page.locator('#bare')), /touch target: <input#bare>/);
  await assertTouchTarget(page.locator('#labelled'));
});

test('touch target: refuses to measure above phone width', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.setContent('<button id=b style="width:60px;height:60px">x</button>');
  await assert.rejects(assertTouchTarget(page.locator('#b')), /measured at 1280px/);
});

test('a floor assertion on a control the page lacks fails', async () => {
  const page = await phonePage('<p>nothing here</p>');
  await assert.rejects(assertTouchTarget(page.locator('#missing')), /matches no element/);
});

// ---- a check that lists or forbids controls under a root fails when that root matches nothing ----
// The real portal-chat checks, on a stand-in Portal whose `open` serves a chat page with the markup given here.
function fakePortal(html) {
  return {
    setApi() {},
    async open(path, { phone = false } = {}) {
      const ctx = await browser.newContext(phone ? { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html><meta name=viewport content="width=device-width"><body style="margin:0;font-size:16px">${html}</body>`);
      return page;
    },
  };
}
const BOX = '<textarea id=input placeholder="Type" style="font-size:16px;min-height:44px;width:200px"></textarea><button id=sendBtn style="font-size:16px;min-width:44px;min-height:44px">Send</button>';
const REPLY_MSG = '<div class=msg-assistant>A reply.</div>';

test('forbidden composer controls: the check fails when .composer-wrap is renamed', async () => {
  const portal = fakePortal(`<div id=messages>${REPLY_MSG}</div><div class=composer-dock><div class=composer>${BOX}<button aria-label="Voice input">mic</button></div></div>`);
  await assert.rejects(registry['portal-chat/no-attachments-voice']({ portal }), /\.composer-wrap matches no element/);
});

test('forbidden composer controls: control, the root present, the voice button is reported', async () => {
  const portal = fakePortal(`<div id=messages>${REPLY_MSG}</div><div class=composer-wrap><div class=composer>${BOX}<button aria-label="Voice input">mic</button></div></div>`);
  await assert.rejects(registry['portal-chat/no-attachments-voice']({ portal }), /offers more than the box and Send: Voice input/);
});

test('forbidden message controls: the check fails when #messages is renamed', async () => {
  const portal = fakePortal(`<div id=thread>${REPLY_MSG}<button>Regenerate</button></div><div class=composer-wrap>${BOX}</div>`);
  await assert.rejects(registry['portal-chat/no-edit-regenerate']({ portal }), /#messages matches no element/);
});

// ---- a dashboard check runs through the runner against the served audit-dashboard ----
// Needs the built dashboard on DASH_URL (CI: the manuals + portal-browser job serves it). Off CI the two tests
// skip when nothing serves it; on CI a missing dashboard fails them.
const DASH = (process.env.DASH_URL || 'http://127.0.0.1:3002/audit').replace(/\/$/, '');
const dashServed = await fetch(`${DASH}/login`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
const dashSkip = !dashServed && !process.env.CI && `nothing serves ${DASH}`;

// A copy of the check files in which `dashboard-shell/sidebar` is active and waits for CONV_SELECTOR on the
// signed-in auditor's /home, and a copy of the checklist with that row set to active.
const SELECTOR_PROBE = `async ({ dashboard }) => {
    dashboard.setApi((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(req.url.endsWith('/auditor/queue') ? '[]' : '{}'); });
    const page = await dashboard.open('/home');
    const sel = process.env.CONV_SELECTOR;
    await page.locator(sel).first().waitFor({ timeout: 8000 }).catch(() => { throw new Error(sel + ' is not on the signed-in /home'); });
  }`;

async function dashboardCheckCopy(probe = SELECTOR_PROBE) {
  const dir = await mkdtemp(join(tmpdir(), 'conventions-checks-'));
  const lib = new URL('./lib/', import.meta.url).href;
  const fixtures = new URL('./fixtures/', import.meta.url).href;
  for (const f of (await readdir(CHECKS_DIR)).filter((n) => n.endsWith('.mjs'))) {
    await writeFile(join(dir, f), (await readFile(join(CHECKS_DIR, f), 'utf8')).replaceAll("'../lib/", `'${lib}`).replaceAll("'../fixtures/", `'${fixtures}`));
  }
  const shell = await readFile(join(dir, 'dashboard-shell.mjs'), 'utf8');
  // The probe replaces whatever the file holds for that key (PENDING or the real check, since #549): the file's
  // checks are kept under another name and re-exported with the probe last, which wins.
  const active = shell.replace('export default {', 'const fileChecks = {') + `
export default { ...fileChecks, 'dashboard-shell/sidebar': ${probe} };
`;
  assert.notEqual(active, shell);
  await writeFile(join(dir, 'dashboard-shell.mjs'), active);
  const line = original.split('\n').find((l) => l.includes('`dashboard-shell/sidebar`'));
  const checklist = join(dir, 'checklist.md');
  await writeFile(checklist, original.replace(line, line.replace(/pending #\d+/, 'active')));
  return { dir, checklist };
}

async function runDashboardCheck(selector, { probe, env = {} } = {}) {
  const { dir, checklist } = await dashboardCheckCopy(probe);
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [RUN, '--checklist', checklist, '--checks', dir, '--only', 'dashboard-shell/sidebar'], { env: { ...process.env, CONV_SELECTOR: selector, ...env }, timeout: 90000 });
    return { code: 0, stdout };
  } catch (e) {
    return { code: e.code, stdout: `${e.stdout}${e.stderr}` };
  }
}

// ---- a request still in flight when its context closes does not end the run ----
// The dashboard checks close a context mid-check (`page.context().close()`), and the runner closes every context
// after a check. The real runner and lib/dashboard.mjs run here against a stand-in page, so this needs no built
// dashboard: the stub API holds one request, the check closes the context, and the stub then answers into it.
async function runOnStandIn(probe) {
  const standIn = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>stand-in</title><p>stand-in</p>'); });
  await new Promise((r) => standIn.listen(0, '127.0.0.1', r));
  try {
    return await runDashboardCheck('', { probe, env: { DASH_URL: `http://127.0.0.1:${standIn.address().port}/audit` } });
  } finally {
    standIn.close();
  }
}

test('a check that closes its context with a stubbed request still in flight passes, and the run goes on', async () => {
  const probe = `async ({ dashboard }) => {
    let held;
    const asked = new Promise((r) => { held = r; });
    dashboard.setApi(async (req, res) => {
      held();
      await new Promise((r) => setTimeout(r, 600));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
    const page = await dashboard.open('/home');
    await page.evaluate(() => { fetch('/api/held').catch(() => {}); });
    await asked;
    await page.context().close();
    await new Promise((r) => setTimeout(r, 1500));
  }`;
  const r = await runOnStandIn(probe);
  assert.doesNotMatch(r.stdout, /route\.(fetch|fulfill|abort|continue)|has been (disposed|closed)/, r.stdout);
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, /PASS dashboard-shell\/sidebar/);
  assert.match(r.stdout, /1\/1 active checks passed/);
});

// ---- any other route-handler failure still ends the run, though the runner closes the context right after ----
// The stub drops the connection, so the route handler in lib/dashboard.mjs fails with a connection error while
// its context is open. The check then returns and the runner closes that context: the close must not excuse it.
test('a route handler that fails with its context open ends the run, though the context closes right after', async () => {
  const probe = `async ({ dashboard }) => {
    let held;
    const asked = new Promise((r) => { held = r; });
    dashboard.setApi((req) => { req.socket.destroy(); held(); });
    const page = await dashboard.open('/home');
    await page.evaluate(() => { fetch('/api/dropped').catch(() => {}); });
    await asked;
    await new Promise((r) => setTimeout(r, 300));
  }`;
  const r = await runOnStandIn(probe);
  assert.notEqual(r.code, 0, r.stdout);
  assert.match(r.stdout, /route\.fetch: .*(socket hang up|ECONNRESET)/, r.stdout);
  assert.doesNotMatch(r.stdout, /PASS dashboard-shell\/sidebar/, r.stdout);
});

test('whileOpen drops a closed-target failure and throws any other, whenever the context closes', async () => {
  const { whileOpen } = await import('./lib/route.mjs');
  const failing = (ctx, message) => whileOpen(ctx, async () => { throw new Error(message); })({});
  for (const closed of ['route.fulfill: Target page, context or browser has been closed', 'route.fulfill: Fetch response has been disposed', 'route.fetch: Request context disposed.']) {
    await failing(new EventEmitter(), closed);
  }
  for (const other of ["ENOENT: no such file or directory, open 'marked.min.js'", 'apiRequestContext.fetch: connect ECONNREFUSED 127.0.0.1:3001']) {
    const ctx = new EventEmitter();
    setTimeout(() => ctx.emit('close'), 50);
    await assert.rejects(failing(ctx, other), { message: other });
  }
});

test('a dashboard check passes on a selector the signed-in page has', { skip: dashSkip }, async () => {
  assert.ok(dashServed, `nothing serves ${DASH}/login`);
  // The signed-in navigation renders only with the stored session, so this also proves the session.
  const r = await runDashboardCheck('nav');
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, /PASS dashboard-shell\/sidebar/);
});

test('a dashboard check fails on a selector the page lacks', { skip: dashSkip }, async () => {
  assert.ok(dashServed, `nothing serves ${DASH}/login`);
  const r = await runDashboardCheck('#conventions-selftest-absent');
  assert.equal(r.code, 1, r.stdout);
  assert.match(r.stdout, /FAIL dashboard-shell\/sidebar: #conventions-selftest-absent is not on the signed-in \/home/);
});

// ---- #559: a request still in flight when its context closes does not end the run ----
// The dashboard checks close a context mid-check, and the runner closes every context after a check. The real
// runner and lib/dashboard.mjs run here against a stand-in page, so this needs no built dashboard: the stub API
// holds one request, the check closes the context, and the stub then answers into it. Kept apart from the
// helpers above (its own copy of the check files), so it sits beside #558's tests of the same shape.
async function runProbeOnStandIn(probe) {
  const { createServer } = await import('node:http');
  const standIn = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>stand-in</title><p>stand-in</p>'); });
  await new Promise((r) => standIn.listen(0, '127.0.0.1', r));
  const dir = await mkdtemp(join(tmpdir(), 'conventions-standin-'));
  const lib = new URL('./lib/', import.meta.url).href;
  const fixtures = new URL('./fixtures/', import.meta.url).href;
  for (const f of (await readdir(CHECKS_DIR)).filter((n) => n.endsWith('.mjs'))) {
    await writeFile(join(dir, f), (await readFile(join(CHECKS_DIR, f), 'utf8')).replaceAll("'../lib/", `'${lib}`).replaceAll("'../fixtures/", `'${fixtures}`));
  }
  const shell = await readFile(join(dir, 'dashboard-shell.mjs'), 'utf8');
  const active = shell.replace('export default {', 'const fileChecks = {') + `\nexport default { ...fileChecks, 'dashboard-shell/sidebar': ${probe} };\n`;
  assert.notEqual(active, shell);
  await writeFile(join(dir, 'dashboard-shell.mjs'), active);
  const line = original.split('\n').find((l) => l.includes('`dashboard-shell/sidebar`'));
  const checklist = join(dir, 'checklist.md');
  await writeFile(checklist, original.replace(line, line.replace(/pending #\d+/, 'active')));
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [RUN, '--checklist', checklist, '--checks', dir, '--only', 'dashboard-shell/sidebar'], { env: { ...process.env, DASH_URL: `http://127.0.0.1:${standIn.address().port}/audit` }, timeout: 90000 });
    return { code: 0, stdout };
  } catch (e) {
    return { code: e.code, stdout: `${e.stdout}${e.stderr}` };
  } finally {
    standIn.close();
  }
}

test('#559: a dashboard request still in flight when its context closes does not end the run', async () => {
  const probe = `async ({ dashboard }) => {
    let held;
    const asked = new Promise((r) => { held = r; });
    dashboard.setApi(async (req, res) => {
      held();
      await new Promise((r) => setTimeout(r, 600));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
    const page = await dashboard.open('/home');
    await page.evaluate(() => { fetch('/api/held').catch(() => {}); });
    await asked;
    await page.context().close();
    await new Promise((r) => setTimeout(r, 1500));
  }`;
  const r = await runProbeOnStandIn(probe);
  assert.doesNotMatch(r.stdout, /route\.(fetch|fulfill|abort|continue)|has been (disposed|closed)/, r.stdout);
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, /PASS dashboard-shell\/sidebar/);
  assert.match(r.stdout, /1\/1 active checks passed/);
});

// Any other route-handler failure still ends the run: the stub drops the connection, so the handler in
// lib/dashboard.mjs fails with a connection error while its context is open. The runner closes that context
// right after the check, and the close must not excuse the failure.
test('#559: a dashboard route handler that fails for another reason still ends the run', async () => {
  const probe = `async ({ dashboard }) => {
    let held;
    const asked = new Promise((r) => { held = r; });
    dashboard.setApi((req) => { req.socket.destroy(); held(); });
    const page = await dashboard.open('/home');
    await page.evaluate(() => { fetch('/api/dropped').catch(() => {}); });
    await asked;
    await new Promise((r) => setTimeout(r, 300));
  }`;
  const r = await runProbeOnStandIn(probe);
  assert.notEqual(r.code, 0, r.stdout);
  assert.match(r.stdout, /route\.fetch: .*(socket hang up|ECONNRESET)/, r.stdout);
  assert.doesNotMatch(r.stdout, /PASS dashboard-shell\/sidebar/, r.stdout);
});

// ---- #550: a Portal row that fails in English leaves what its page was doing ----
// `portal-language/portal-rows-in-english` once timed out on a wait and left nothing that said why. The real
// runner runs that row here on a copy of the check files in which every Portal row passes at once but one, which
// logs a console error, sends a request the stub never answers and one that is refused, then waits for an
// element the page lacks. The row must fail AND leave the capture: the page's address, the console error, the
// failed and the unanswered request, and a screenshot, under the run's output folder (CONVENTIONS_OUT).
test('#550: a Portal row that fails in English saves the page URL, console errors, failed and pending requests and a screenshot', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'conventions-capture-checks-'));
  const out = await mkdtemp(join(tmpdir(), 'conventions-capture-out-'));
  const lib = new URL('./lib/', import.meta.url).href;
  const fixtures = new URL('./fixtures/', import.meta.url).href;
  for (const f of (await readdir(CHECKS_DIR)).filter((n) => n.endsWith('.mjs'))) {
    await writeFile(join(dir, f), (await readFile(join(CHECKS_DIR, f), 'utf8')).replaceAll("'../lib/", `'${lib}`).replaceAll("'../fixtures/", `'${fixtures}`));
  }
  const probe = `async ({ portal }) => {
    portal.setApi((req, res, path) => { if (path === '/held') return; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
    const page = await portal.open('/login', { signedIn: false });
    await page.evaluate(() => { console.error('capture-selftest: zebra on the console'); fetch('/api/held').catch(() => {}); fetch('https://refused.invalid/capture-selftest').catch(() => {}); });
    await page.locator('#capture-selftest-absent').waitFor({ timeout: 1500 });
  }`;
  for (const [i, f] of ['portal-shell.mjs', 'start-screen.mjs', 'portal-chat.mjs'].entries()) {
    const src = await readFile(join(dir, f), 'utf8');
    const quiet = src.replace('export default {', 'const fileChecks = {') + `
const passAtOnce = Object.fromEntries(Object.keys(fileChecks).map((id) => [id, async () => {}]));
export default { ...passAtOnce${i === 0 ? `, [Object.keys(fileChecks)[0]]: ${probe}` : ''} };
`;
    assert.notEqual(quiet, src);
    await writeFile(join(dir, f), quiet);
  }
  let r;
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [RUN, '--checks', dir, '--only', 'portal-language/portal-rows-in-english'], { env: { ...process.env, CONVENTIONS_OUT: out }, timeout: 120000 });
    r = { code: 0, stdout };
  } catch (e) {
    r = { code: e.code, stdout: `${e.stdout}${e.stderr}` };
  }
  assert.equal(r.code, 1, r.stdout);
  assert.match(r.stdout, /FAIL portal-language\/portal-rows-in-english: 1 of \d+ Portal rows fail in English: portal-shell\//, r.stdout);
  const saved = (await readdir(out)).filter((f) => f.endsWith('.json'));
  assert.equal(saved.length, 1, `the failed row left ${saved.length} capture file(s) in ${out}; the run printed:\n${r.stdout}`);
  const capture = JSON.parse(await readFile(join(out, saved[0]), 'utf8'));
  assert.match(capture.check, /^english-portal-shell\//);
  assert.match(capture.error, /capture-selftest-absent|Timeout/);
  const page = capture.pages.find((p) => /\/login$/.test(p.url));
  assert.ok(page, `no page at /login in ${JSON.stringify(capture.pages.map((p) => p.url))}`);
  assert.ok(page.consoleErrors.some((t) => t.includes('capture-selftest: zebra on the console')), JSON.stringify(page.consoleErrors));
  assert.ok(page.failedRequests.some((t) => t.includes('refused.invalid/capture-selftest')), JSON.stringify(page.failedRequests));
  assert.ok(page.pendingRequests.some((t) => t.endsWith('/api/held')), JSON.stringify(page.pendingRequests));
  assert.ok(typeof page.screenshot === 'string' && page.screenshot.endsWith('.png'), String(page.screenshot));
  assert.ok((await readFile(page.screenshot)).length > 1000, 'the screenshot is empty');
  // The same is in the run's log, so the cause is readable where the folder is not kept.
  assert.match(r.stdout, /captured: .*english-portal-shell-.*\.json/, r.stdout);
  assert.match(r.stdout, /page 1: http:\/\/clics\.localhost:\d+\/login/, r.stdout);
  assert.match(r.stdout, /console error: capture-selftest: zebra on the console/, r.stdout);
  assert.match(r.stdout, /pending request: GET .*\/api\/held/, r.stdout);
});

// ---- #559: the dashboard language scan fails on what it is there to catch ----
// checks/dashboard-language.mjs scanPage, run on a small page: each control holds the pattern (the scan names
// it) and the same page without it (the scan is silent). Thai mode: the stackings the dashboard drew before it
// showed one language at a time (master's BiLabel and DomainScorer). English mode: Thai in a select, chosen or not.
async function scanOf(mode, html, prepare, arg) {
  const { scanPage, thaiRange } = await import('./checks/dashboard-language.mjs');
  const page = await browser.newPage();
  try {
    await page.setContent(`<!doctype html><body>${html}</body>`);
    if (prepare) await page.evaluate(prepare, arg);
    return await page.evaluate(([fn, mode, range]) => new Function(`return (${fn})`)()(mode, range), [scanPage.toString(), mode, thaiRange()]);
  } finally {
    await page.close();
  }
}

test('#559 Thai scan: the old BiLabel, Thai then English in a child span, is a stacked pair', async () => {
  const stacked = await scanOf('th', '<a href="#"><span>ผู้ใช้งาน<span class="ml-1">Users</span></span></a>');
  assert.equal(stacked.length, 1, JSON.stringify(stacked));
  assert.match(stacked[0], /ผู้ใช้งาน.*Users/);
  assert.deepEqual(await scanOf('th', '<a href="#"><span>ผู้ใช้งาน</span></a>'), []);
  // A Thai label that introduces a stored or technical value is not a pair.
  assert.deepEqual(await scanOf('th', '<p>ผู้ให้คะแนน: <span>anthropic</span></p><p>สำหรับ <span>local</span></p><p>ชื่อ<span data-content>Somchai Jaidee</span></p>'), []);
});

test('#559 Thai scan: a pair split over three text nodes of one element is a stacked pair', async () => {
  // What React draws for `{a.th} · {a.en}`: three text nodes, none of which is a pair alone.
  const split = (sep) => { document.querySelector('#anchor').append('ซักประวัติครบถ้วน', sep, 'Complete history'); };
  for (const sep of [' · ', ' / ']) {
    const stacked = await scanOf('th', '<p id="anchor"></p>', split, sep);
    assert.equal(stacked.length, 1, `${sep}: ${JSON.stringify(stacked)}`);
    assert.match(stacked[0], /ซักประวัติครบถ้วน . Complete history/);
  }
  // One Thai sentence that lists values around " · " is one language, Latin terms and all.
  assert.deepEqual(await scanOf('th', '<p>ซักประวัติครบถ้วน</p><p>3 ครั้ง · 12 ราย</p><p>8 รอบ · 5200 tokens</p>'), []);
});

test('#559 English scan: unmarked Thai in an option fails, chosen or not, in a closed select', async () => {
  const notChosen = await scanOf('en', '<select><option selected>All</option><option>แพทย์</option></select>');
  assert.ok(notChosen.some((f) => f.includes('แพทย์')), JSON.stringify(notChosen));
  const chosen = await scanOf('en', '<select><option>All</option><option selected>ผู้ตรวจ</option></select>');
  assert.ok(chosen.some((f) => f.includes('ผู้ตรวจ')), JSON.stringify(chosen));
  const byLabel = await scanOf('en', '<select><option label="ทั้งหมด" value="all"></option></select>');
  assert.ok(byLabel.some((f) => f.includes('ทั้งหมด')), JSON.stringify(byLabel));
  assert.deepEqual(await scanOf('en', '<select><option selected>All</option><option>Physician</option></select>'), []);
  // Stored values in a marked select are content, and a select that is not drawn is not read.
  assert.deepEqual(await scanOf('en', '<select data-content><option>อายุรศาสตร์</option></select><select><option>All</option><option data-content>ผศ. วิชัย</option></select><select hidden><option>แพทย์</option></select>'), []);
});

// Master's DomainScorer note: the Thai half names Latin terms (transcript, reflection, PLE), and the English
// half follows in a child. Thai is whatever holds Thai script, so this is a stacked pair like the pure-Thai one.
test('#559 Thai scan: a Thai half that names Latin terms, then English in a child, is a stacked pair', async () => {
  const stacked = await scanOf('th', '<p>ให้คะแนนเฉพาะหลักฐานใน transcript/reflection ของ PLE นี้<span class="mt-1 block">Score only the evidence in THIS PLE\'s transcript and reflection.</span></p>');
  assert.equal(stacked.length, 1, JSON.stringify(stacked));
  assert.match(stacked[0], /ของ PLE นี้.*<span> Score only/);
  // The same split over text nodes: `{th} · {en}` with Latin terms in the Thai half.
  const split = () => { document.querySelector('#anchor').append('ให้คะแนนจาก transcript', ' · ', 'Score from the transcript'); };
  assert.equal((await scanOf('th', '<p id="anchor"></p>', split)).length, 1);
  // One language: the Thai sentence alone, and Thai that goes on to name a value after a space or a colon.
  assert.deepEqual(await scanOf('th', '<p>ให้คะแนนเฉพาะหลักฐานใน transcript/reflection ของ PLE นี้</p><p>โมเดล local ที่ใช้: <span>qwen-2.5-72b</span></p><p>ข้อผิดพลาดที่ระบบรายงาน: <span>connect ECONNREFUSED</span></p>'), []);
});

// ---- #559: the tab title and the description follow the language from the first paint ----
// checks/dashboard-language.mjs metaFindings, on what the gate recorded at 245d39d3 and on a correct page.
test('#559 tab title: a Thai title before scripts run, or a second description, fails an English reader', async () => {
  const { metaFindings } = await import('./checks/dashboard-language.mjs');
  const EN = { titles: ['CLICS Audit Dashboard'], descriptions: ['CLICS — Case-based Learning Intelligence Credit System'] };
  const TH = { titles: ['CLICS แดชบอร์ดตรวจประเมิน'], descriptions: ['CLICS — ระบบเครดิตการเรียนรู้จากกรณีศึกษาด้วย AI'] };
  assert.deepEqual(metaFindings('en', EN), []);
  assert.deepEqual(metaFindings('th', TH), []);
  // 245d39d3: the HTML's Thai title showed until hydration, and React put it back once more.
  const flashed = metaFindings('en', { ...EN, titles: [...TH.titles, ...EN.titles, ...TH.titles, ...EN.titles] });
  assert.equal(flashed.length, 1, JSON.stringify(flashed));
  assert.match(flashed[0], /the tab title was "CLICS แดชบอร์ดตรวจประเมิน" while loading in English/);
  // 245d39d3: an English cold load left the rewritten description and a second, Thai one.
  const twice = metaFindings('en', { ...EN, descriptions: [...EN.descriptions, ...TH.descriptions] });
  assert.equal(twice.length, 1, JSON.stringify(twice));
  assert.match(twice[0], /2 meta\[name=description\] tags, not one/);
  assert.match(metaFindings('en', { ...EN, descriptions: TH.descriptions })[0], /the description is not in English/);
  assert.match(metaFindings('th', EN)[0], /while loading in Thai/);
  assert.match(metaFindings('en', { titles: [], descriptions: [] })[0], /no title/);
});

// ---- #559: the content marker is never on text the server wrote ----
test('#559 content marker: a server-written sentence inside data-content is reported; stored content is not', async () => {
  const { markedServerText, serverWritten } = await import('./checks/dashboard-language.mjs');
  const { FIXTURES } = await import('./fixtures/dashboard.mjs');
  const sentences = serverWritten(FIXTURES);
  const DIM = 'provider "local" returns 1024 dimensions; the document corpus is 1536. Re-embed the corpus before switching, or set RAG_EMBED_DIM.';
  // The fixtures carry rimpl's and the backend's own sentences; a stored note is not one of them.
  for (const s of [DIM, 'connect ECONNREFUSED 10.0.0.5:8000', 'Invite rows carrying the invitee email address.']) assert.ok(sentences.includes(s), s);
  assert.ok(!sentences.some((s) => s.includes('แจ้งผู้ดูแลเครือข่ายแล้ว')));
  const read = async (html) => {
    const page = await browser.newPage();
    try {
      await page.setContent(`<!doctype html><body>${html}</body>`);
      return await page.evaluate(markedServerText, sentences);
    } finally {
      await page.close();
    }
  };
  // 245d39d3 /admin/ai-readiness: the sentence drawn as sent, in a marked element.
  const marked = await read(`<p class="mt-2 text-sm" data-content>${DIM}</p>`);
  assert.equal(marked.length, 1, JSON.stringify(marked));
  assert.match(marked[0], /provider "local" returns 1024 dimensions/);
  assert.equal((await read('<p data-content><span>connect ECONNREFUSED 10.0.0.5:8000</span></p>')).length, 1);
  // The same text unmarked, and stored content that is marked.
  assert.deepEqual(await read(`<p>${DIM}</p><p><span data-server-detail>connect ECONNREFUSED 10.0.0.5:8000</span></p><span data-content>นพ. สมชาย ใจดี</span><span data-content>local</span>`), []);
});
