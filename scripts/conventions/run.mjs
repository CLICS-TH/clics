#!/usr/bin/env node
/*
 * Convention checklist runner (#546). Reads docs/convention-checklist.md, checks that every row has a check,
 * every check has a row and every pending row names its ticket, then runs each active row's check against the
 * Portal (served hermetically by lib/portal.mjs) and the audit-dashboard (lib/dashboard.mjs) in the bundled
 * Chromium, headless. Exits non-zero on any mismatch or failed check.
 *
 *   npm run test:conventions                         every active row
 *   node scripts/conventions/run.mjs --checklist <path> --validate-only
 *                                                    the step-keeping rules alone, on any copy of the checklist
 *   node scripts/conventions/run.mjs --only <id>     one row's check
 *
 *   node scripts/conventions/run.mjs --checks <dir> the check files in <dir> instead of checks/ (the selftest)
 *
 * From the repo root; ~15 s. A check is `async ({ portal, dashboard }) => {}` and throws to fail. `portal` is
 * lib/portal.mjs; `dashboard` is lib/dashboard.mjs, a built audit-dashboard served on :3002 (DASH_URL), which
 * the runner reaches only when a check opens a dashboard page.
 */
import { parseArgs } from 'node:util';
import { readChecklist, loadRegistry, validate, parseState, CHECKLIST, CHECKS_DIR, PENDING } from './lib/checklist.mjs';
import { startPortal, pageListErrors } from './lib/portal.mjs';
import { startDashboard } from './lib/dashboard.mjs';

const { values: args } = parseArgs({ options: { checklist: { type: 'string', default: CHECKLIST }, 'validate-only': { type: 'boolean' }, only: { type: 'string' }, checks: { type: 'string', default: CHECKS_DIR } } });

const rows = await readChecklist(args.checklist);
const { registry, errors: loadErrors } = await loadRegistry(args.checks);
const errors = [...loadErrors, ...validate(rows, registry), ...(await pageListErrors())];
if (errors.length) {
  for (const e of errors) console.log('FAIL ' + e);
  console.log(`\n${errors.length} checklist error(s)`);
  process.exit(1);
}
const pending = rows.filter((r) => parseState(r.state).pending);
console.log(`checklist: ${rows.length} rows, ${rows.length - pending.length} active, ${pending.length} pending (${[...new Set(pending.map((r) => parseState(r.state).ticket))].join(', ')})`);
if (args['validate-only']) process.exit(0);

const active = rows.filter((r) => registry[r.check] !== PENDING && (!args.only || r.check === args.only));
if (args.only && !active.length) { console.log(`FAIL no active row ${args.only}`); process.exit(1); }

const portal = await startPortal();
const dashboard = await startDashboard(portal.browser);
const failed = [];
try {
  for (const r of active) {
    const t0 = Date.now();
    try {
      await registry[r.check]({ portal, dashboard });
      console.log(`PASS ${r.check} (${Date.now() - t0} ms)`);
    } catch (e) {
      failed.push(r.check);
      console.log(`FAIL ${r.check}: ${e.message.split('\n')[0]}`);
    } finally {
      for (const ctx of portal.browser.contexts()) await ctx.close();
      portal.setApi(null);
      dashboard.setApi(null);
    }
  }
} finally {
  await dashboard.close();
  await portal.close();
}
console.log(`\n${active.length - failed.length}/${active.length} active checks passed`);
process.exit(failed.length ? 1 : 0);
