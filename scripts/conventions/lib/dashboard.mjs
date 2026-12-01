// The audit-dashboard as the checks see it: a production build (`next build` then `next start -p 3002`), served
// by the caller, opened in the runner's bundled Chromium, headless, with a stored session and a stub API that
// each check answers itself. Nothing reaches production: the build is made against a stub API origin, every
// request to it (or to the dashboard's own /api) is answered by the stub below, and any other outside request is
// refused. The token is a fake string; no backend ever checks it.
//
// CI: the "manuals + portal-browser" job builds the dashboard once with NEXT_PUBLIC_API_URL=http://localhost:3001
// and serves it on :3002 before it runs the checklist. Locally, the same:
//   cd audit-dashboard && NEXT_PUBLIC_API_URL=http://localhost:3001 npm run build && npx next start -p 3002
// DASH_URL (default http://127.0.0.1:3002/audit) and DASH_API_URL (the build's NEXT_PUBLIC_API_URL, default
// http://localhost:3001) point elsewhere. The dashboard is reached only when a check opens a page, so while
// every dashboard row is pending the runner needs no dashboard served.
import { createServer } from 'node:http';
import { whileOpen } from './route.mjs';

export const DASH_URL = (process.env.DASH_URL || 'http://127.0.0.1:3002/audit').replace(/\/$/, '');
const DASH_ORIGIN = new URL(DASH_URL).origin;
const API_ORIGIN = new URL(process.env.DASH_API_URL || 'http://localhost:3001').origin;

// The stored users a check can sign in as (`open(path, { role })`): what the Portal stores in clics_user.
export const DASH_USERS = Object.freeze({
  auditor: { id: 'u-auditor', email: 'auditor@conventions.test', role: 'auditor', full_name_th: 'ผู้ตรวจ ทดสอบ', full_name_en: 'Conventions Auditor', council_id: 'c1' },
  admin: { id: 'u-admin', email: 'admin@conventions.test', role: 'admin', full_name_th: 'ผู้ดูแล ทดสอบ', full_name_en: 'Conventions Admin', council_id: 'c1' },
  superadmin: { id: 'u-super', email: 'super@conventions.test', role: 'superadmin', full_name_th: 'ซูเปอร์ ทดสอบ', full_name_en: 'Conventions Superadmin' },
});

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};

// `browser` is the runner's Chromium. `api(req, res, path)` answers every API request the way a Portal check's
// does (lib/portal.mjs: json(), stream()); the default answers {} so a page renders with no data.
export async function startDashboard(browser) {
  let api = defaultApi;
  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') return res.writeHead(204, CORS).end();
      let body = '';
      for await (const c of req) body += c;
      req.body = body ? JSON.parse(body) : null;
      for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
      return await api(req, res, new URL(req.url, 'http://x').pathname.replace(/^\/api(?=\/)/, ''));
    } catch (e) { if (!res.headersSent) res.writeHead(500); res.end(String(e)); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const stub = `http://127.0.0.1:${server.address().port}`;
  let served = null;

  return {
    url: DASH_URL,
    setApi(fn) { api = fn || defaultApi; },
    // A dashboard page (`path` without the /audit base path) in a fresh context, signed in as `role` unless
    // `signedIn` is false. `phone` emulates a touch phone at 375x667.
    async open(path, { phone = false, signedIn = true, role = 'auditor' } = {}) {
      served ??= fetch(`${DASH_URL}/login`, { signal: AbortSignal.timeout(10000) }).then((r) => r.ok, () => false);
      if (!(await served)) throw new Error(`dashboard: nothing serves ${DASH_URL}/login; build audit-dashboard and serve it on :3002 (scripts/conventions/lib/dashboard.mjs)`);
      if (signedIn && !DASH_USERS[role]) throw new Error(`dashboard: no stored user for role ${role}`);
      const ctx = await browser.newContext({
        viewport: phone ? { width: 375, height: 667 } : { width: 1280, height: 900 },
        ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
      });
      await ctx.route(() => true, whileOpen(ctx, async (r) => {
        const u = new URL(r.request().url());
        const toApi = u.origin === API_ORIGIN || (u.origin === DASH_ORIGIN && u.pathname.startsWith('/api/'));
        if (toApi) {
          if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
          return r.fulfill({ response: await r.fetch({ url: stub + u.pathname.replace(/^\/api(?=\/)/, '') + u.search }) });
        }
        if (u.origin === DASH_ORIGIN) return r.continue();
        return r.abort();
      }));
      if (signedIn) {
        await ctx.addInitScript((user) => {
          try { localStorage.setItem('clics_token', 'conventions'); localStorage.setItem('clics_user', JSON.stringify(user)); } catch {}
        }, DASH_USERS[role]);
      }
      const page = await ctx.newPage();
      await page.goto(DASH_URL + path, { waitUntil: 'load' });
      return page;
    },
    async close() { server.close(); },
  };
}

function defaultApi(req, res) {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end('{}');
}
