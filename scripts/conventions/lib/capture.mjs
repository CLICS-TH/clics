// What the pages of a failed check were doing, kept so a failure that happens once names its own cause.
//
// A timed-out wait says which locator it waited for, and nothing about why the element never came. This keeps
// the rest: for every page the check opened, its address, the errors on its console, the requests that failed
// or were answered with an error status, the requests still unanswered at the moment of failure, and a
// screenshot. All of it goes under the run's output folder as <name>.json and <name>-<n>.png:
//   test-results/conventions/ at the repo root (gitignored), or CONVENTIONS_OUT.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const outDir = () => process.env.CONVENTIONS_OUT || fileURLToPath(new URL('../../../test-results/conventions', import.meta.url));

const cut = (s, n = 300) => String(s).replace(/\s+/g, ' ').slice(0, n);

// Records every page `ctx` opens into `pages` (an array the caller keeps and empties between checks).
export function watchContext(ctx, pages) {
  const watch = (page) => {
    const rec = { page, url: page.url(), consoleErrors: [], failedRequests: [], errorResponses: [], pending: new Map() };
    pages.push(rec);
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) rec.url = f.url(); });
    page.on('console', (m) => { if (m.type() === 'error') rec.consoleErrors.push(cut(m.text())); });
    page.on('pageerror', (e) => rec.consoleErrors.push(`uncaught: ${cut(e && e.message ? e.message : e)}`));
    page.on('request', (r) => rec.pending.set(r, `${r.method()} ${r.url()}`));
    page.on('requestfinished', (r) => rec.pending.delete(r));
    page.on('requestfailed', (r) => { rec.pending.delete(r); rec.failedRequests.push(`${r.method()} ${r.url()} (${r.failure() ? r.failure().errorText : 'failed'})`); });
    page.on('response', (r) => { if (r.status() >= 400) rec.errorResponses.push(`${r.request().method()} ${r.url()} (HTTP ${r.status()})`); });
  };
  for (const page of ctx.pages()) watch(page);
  ctx.on('page', watch);
}

// Writes the capture of a failed check. Call it before the check's contexts are closed. Returns
// { file, pages: [{ url, closed, consoleErrors, failedRequests, errorResponses, pendingRequests, screenshot }] }.
export async function saveCapture(name, error, pages, dir = outDir()) {
  await mkdir(dir, { recursive: true });
  const slug = name.replace(/[^A-Za-z0-9._-]+/g, '-');
  const out = [];
  for (const [i, rec] of pages.entries()) {
    const closed = rec.page.isClosed();
    let screenshot = null;
    if (!closed) {
      const file = join(dir, `${slug}-${i + 1}.png`);
      try { await rec.page.screenshot({ path: file, fullPage: true, timeout: 8000 }); screenshot = file; } catch (e) { screenshot = `not taken: ${cut(e.message, 160)}`; }
    }
    out.push({ url: closed ? rec.url : rec.page.url(), closed, consoleErrors: rec.consoleErrors, failedRequests: rec.failedRequests, errorResponses: rec.errorResponses,
      pendingRequests: closed ? [] : [...rec.pending.values()], screenshot });
  }
  const file = join(dir, `${slug}.json`);
  await writeFile(file, JSON.stringify({ check: name, at: new Date().toISOString(), error: String(error && error.message ? error.message : error), stack: String((error && error.stack) || ''), pages: out }, null, 2));
  return { file, pages: out };
}

// The capture as lines for the run's log, so the cause is in the log even where the folder is not kept.
export function captureLines(capture) {
  const lines = [`captured: ${capture.file}`];
  capture.pages.forEach((p, i) => {
    lines.push(`page ${i + 1}${p.closed ? ' (closed by the check)' : ''}: ${p.url}`);
    for (const [what, list] of [['console error', p.consoleErrors], ['failed request', p.failedRequests], ['error response', p.errorResponses], ['pending request', p.pendingRequests]]) {
      for (const item of list.slice(0, 8)) lines.push(`  ${what}: ${item}`);
      if (list.length > 8) lines.push(`  … ${list.length - 8} more ${what}(s) in the file`);
    }
    if (p.screenshot) lines.push(`  screenshot: ${p.screenshot}`);
  });
  if (!capture.pages.length) lines.push('no page was open');
  return lines;
}
