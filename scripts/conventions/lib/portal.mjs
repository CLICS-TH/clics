// The Portal as the checks see it: physician-ui/public served on a test host, with a stub API under /api that
// each check answers itself, in the bundled Chromium, headless.
//
// The host is clics.localhost, not localhost: js/config.js sends a page on localhost or 127.0.0.1 to the API on
// :3001, while any other host uses its own origin's /api, as vm1 does. So the stub API is a real HTTP server
// that can stream a reply chunk by chunk with real delays, which a Playwright route cannot. Chromium resolves
// *.localhost to the loopback address and treats it as a secure context, so the clipboard works as on https.
import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { whileOpen } from './route.mjs';

// CONVENTIONS_PUBLIC serves another copy of physician-ui/public (an absolute path), such as master's exported with
// `git archive <ref> physician-ui scripts/conventions | tar -x -C <dir>`, to show a new check failing there.
export const PUBLIC = process.env.CONVENTIONS_PUBLIC
  ? normalize(process.env.CONVENTIONS_PUBLIC).replace(/[\\/]+$/, '')
  : fileURLToPath(new URL('../../../physician-ui/public', import.meta.url));
const NODE_MODULES = fileURLToPath(new URL('../../../node_modules/', import.meta.url));
// The chat page loads its markdown libraries from a CDN. The same files, pinned in the root package.json to the
// versions the CDN serves, are answered locally, so a reply renders as markdown exactly as in production.
const CDN = [
  [/^https:\/\/cdn\.jsdelivr\.net\/npm\/marked\/marked\.min\.js$/, 'marked/marked.min.js'],
  [/^https:\/\/cdn\.jsdelivr\.net\/npm\/dompurify@3\.1\.6\/dist\/purify\.min\.js$/, 'dompurify/dist/purify.min.js'],
];
const HOST = 'clics.localhost';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png' };

// Every Portal page file, by who may open it. A page file that is not listed here, or a listed page with no
// file, fails the run (pageListErrors): a check that walks "every signed-in page" walks this list.
export const PORTAL_PAGES = Object.freeze({
  'index.html': 'signed-out', 'login.html': 'signed-out', 'forgot.html': 'signed-out', 'reset.html': 'signed-out',
  'invite.html': 'signed-out', 'privacy.html': 'signed-out', 'guest-chat.html': 'signed-out', 'manual.html': 'signed-out',
  'workshop.html': 'signed-out',
  'dashboard.html': 'signed-in', 'ple-new.html': 'signed-in', 'ple-chat.html': 'signed-in', 'ple-result.html': 'signed-in',
  'ple-reflect.html': 'signed-in', 'identity.html': 'signed-in', 'payment.html': 'signed-in', 'lpdp.html': 'signed-in',
  'acceptability.html': 'signed-in',
  'booth.html': 'booth', 'booth-result.html': 'booth', 'booth-feedback.html': 'booth',
});

export async function pageListErrors() {
  const files = (await readdir(PUBLIC)).filter((f) => f.endsWith('.html'));
  return [
    ...files.filter((f) => !(f in PORTAL_PAGES)).map((f) => `Portal page ${f} is missing from PORTAL_PAGES (scripts/conventions/lib/portal.mjs)`),
    ...Object.keys(PORTAL_PAGES).filter((f) => !files.includes(f)).map((f) => `PORTAL_PAGES names ${f}, which does not exist`),
  ];
}

// `api(req, res, path)` answers every /api request; the default answers {} so a page renders with no data.
export async function startPortal() {
  let api = defaultApi;
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) {
        let body = '';
        for await (const c of req) body += c;
        req.body = body ? JSON.parse(body) : null;
        return await api(req, res, url.pathname.slice(4));
      }
      let p = decodeURIComponent(url.pathname);
      if (p === '/') p = '/index.html';
      let file = normalize(join(PUBLIC, p));
      if (!file.startsWith(PUBLIC + sep)) return res.writeHead(403).end();
      let s = await stat(file).catch(() => null);
      if (!s && !extname(file)) { file += '.html'; s = await stat(file).catch(() => null); }
      if (!s) return res.writeHead(404).end('not found');
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(await readFile(file));
    } catch (e) { res.writeHead(500).end(String(e)); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://${HOST}:${server.address().port}`;
  // Bundled Chromium only (never channel: 'chrome'), headless.
  const browser = await chromium.launch({ headless: true });
  return {
    origin,
    browser,
    setApi(fn) { api = fn || defaultApi; },
    // A signed-in page (a stored token) in a fresh context. `phone` emulates a touch phone at 375x667.
    // `holdCdn(url, page)` is awaited before a markdown library is answered, so a check can make one arrive late.
    async open(path, { phone = false, signedIn = true, holdCdn = null } = {}) {
      const ctx = await browser.newContext({
        viewport: phone ? { width: 375, height: 667 } : { width: 1280, height: 900 },
        ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
      });
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
      // Nothing leaves the test host: fonts are self-hosted, the markdown libraries come from node_modules, and any
      // other outside request is refused.
      await ctx.route((u) => !u.href.startsWith(origin), whileOpen(ctx, async (r) => {
        const hit = CDN.find(([re]) => re.test(r.request().url()));
        if (!hit) return r.abort();
        if (holdCdn) await holdCdn(r.request().url(), r.request().frame().page());
        return r.fulfill({ contentType: 'text/javascript', body: await readFile(NODE_MODULES + hit[1]) });
      }));
      if (signedIn) await ctx.addInitScript(() => { try { localStorage.setItem('clics_token', 'conventions'); } catch {} });
      const page = await ctx.newPage();
      await page.goto(origin + path, { waitUntil: 'load' });
      return page;
    },
    async close() { await browser.close(); server.close(); },
  };
}

function defaultApi(req, res) {
  json(res, 200, {});
}

export function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

// A streamed reply: `delta` events with a pause between them, then `done` with the turn's body.
export async function stream(res, pieces, done, gapMs) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  for (const text of pieces) {
    res.write(`event: delta\ndata: ${JSON.stringify({ text })}\n\n`);
    await new Promise((r) => setTimeout(r, gapMs));
  }
  res.end(`event: done\ndata: ${JSON.stringify({ status: 200, body: done })}\n\n`);
}
