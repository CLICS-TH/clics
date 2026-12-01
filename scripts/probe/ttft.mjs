#!/usr/bin/env node
// Time to first token (TTFT) and tokens per second of a streamed chat turn, end to end through the backend
// and RIMPL (#547).
//
//   node scripts/probe/ttft.mjs [--turns 5] [--db-delay-ms 20] [--first-ms 1500] [--tokens 60] [--rate 30] [--router]
//     HERMETIC (the default). One process: the real backend ples router on the shared supabase double
//     (backend/tests/helpers/supabase-mock.js, every read, write, rpc and auth call delayed by --db-delay-ms),
//     and the real RIMPL app with its AI seam (services/ai callAI) replaced by a fake provider that admits the
//     call at once (as providers/runtime.js does with a free slot: `onStart`, so RIMPL sends `status accepted`),
//     is silent for --first-ms, then sends --tokens pieces at --rate per second; RIMPL's supabase and RAG are
//     stubbed.
//     The backend reaches RIMPL over HTTP on 127.0.0.1, as in production. No network beyond 127.0.0.1, no
//     database, no AI spend, no .env read. --router turns the chat router setting on (RIMPL then sends its own
//     `status thinking`).
//
//   CLICS_TOKEN=... node scripts/probe/ttft.mjs --live --origin https://clics.ccme.or.th/api --ple <ple id>
//     LIVE. One streamed turn against the named backend (the API base: /api on vm1), on an active PLE the
//     token's physician owns. It stores one turn in that PLE and spends one AI turn. For the deploy ticket.
//
// Printed per turn and as median / max: TTFT to the first `status` event and to the first `delta`, both from
// the moment the request leaves; tokens/s = the reply's output tokens over the first-to-last delta time.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LIVE_MESSAGE = 'Hypothetical case: what is the first test you would order, and why?';

function parseArgs(argv) {
  const opts = { live: false, router: false, turns: 5, dbDelayMs: 20, firstMs: 1500, tokens: 60, rate: 30, origin: null, ple: null, message: LIVE_MESSAGE };
  const num = (name, v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${name} needs a number >= 0, got ${v}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === '--live') opts.live = true;
    else if (a === '--router') opts.router = true;
    else if (a === '--origin') opts.origin = v();
    else if (a === '--ple') opts.ple = v();
    else if (a === '--message') opts.message = v();
    else if (a === '--turns') opts.turns = Math.max(1, Math.round(num(a, v())));
    else if (a === '--db-delay-ms') opts.dbDelayMs = num(a, v());
    else if (a === '--first-ms') opts.firstMs = num(a, v());
    else if (a === '--tokens') opts.tokens = Math.max(1, Math.round(num(a, v())));
    else if (a === '--rate') opts.rate = Math.max(0.1, num(a, v()));
    else throw new Error(`unknown flag ${a}`);
  }
  opts.ple ??= process.env.CLICS_PLE ?? null;
  return opts;
}

// ---- one streamed turn, timed ---------------------------------------------------------------------------
// POST the turn and read the body as it arrives: { status, type, events: [{ event, data, at }] }, `at` in ms
// since the request left.
async function timedTurn(url, token, body) {
  const t0 = performance.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const type = res.headers.get('content-type') || '';
  if (!/text\/event-stream/.test(type)) {
    return { status: res.status, type, events: [], body: await res.text() };
  }
  const events = [];
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    const at = performance.now() - t0;
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = /^data: (.+)$/m.exec(block)?.[1];
      events.push({ event: /^event: (.+)$/m.exec(block)?.[1], data: data ? JSON.parse(data) : null, at });
    }
  }
  return { status: res.status, type, events };
}

function measure(turn) {
  const first = (name) => turn.events.find((e) => e.event === name);
  const deltas = turn.events.filter((e) => e.event === 'delta');
  const done = first('done');
  if (!turn.events.length) console.error(`turn refused: HTTP ${turn.status} ${String(turn.body).slice(0, 300)}`);
  const outTokens = Number(done?.data?.body?.output_tokens) || deltas.length;
  const span = deltas.length > 1 ? deltas.at(-1).at - deltas[0].at : 0;
  return {
    http: turn.status,
    done: done?.data?.status ?? null,
    ttft_status_ms: first('status') ? Math.round(first('status').at) : null,
    ttft_delta_ms: deltas.length ? Math.round(deltas[0].at) : null,
    deltas: deltas.length,
    out_tokens: outTokens,
    tokens_per_s: span > 0 ? +(outTokens / (span / 1000)).toFixed(1) : null,
  };
}

function stat(values, fn) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  return fn === 'max' ? v.at(-1) : (v.length % 2 ? v[(v.length - 1) / 2] : +((v[v.length / 2 - 1] + v[v.length / 2]) / 2).toFixed(1));
}

function report(title, rows) {
  const cols = ['turn', 'http', 'done', 'ttft_status_ms', 'ttft_delta_ms', 'deltas', 'out_tokens', 'tokens_per_s'];
  const summary = (fn) => ({ turn: fn, http: '', done: '', ...Object.fromEntries(cols.slice(3).map((c) => [c, stat(rows.map((r) => r[c]), fn)])) });
  const all = [...rows.map((r, i) => ({ turn: i + 1, ...r })), summary('median'), summary('max')];
  const w = cols.map((c) => Math.max(c.length, ...all.map((r) => String(r[c] ?? '-').length)));
  const line = (r) => cols.map((c, i) => String(r[c] ?? '-').padStart(w[i])).join('  ');
  console.log(`\n${title}`);
  console.log(cols.map((c, i) => c.padStart(w[i])).join('  '));
  for (const r of all) console.log(line(r));
}

// ---- hermetic: backend + RIMPL in this process ------------------------------------------------------------
function stubModule(req, file, exports) {
  const Module = req('module');
  const m = new Module(file);
  m.filename = file;
  m.loaded = true;
  m.exports = exports;
  req.cache[file] = m;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function startHermetic(opts) {
  // RIMPL's index runs dotenv.config() against the working directory: run from an empty one, so no .env (the
  // local ones point at production) is ever read.
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'ttft-probe-')));
  process.env.INTERNAL_TOKEN = randomUUID();
  for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ANTHROPIC_API_KEY', 'LOCAL_AI_BASE_URL']) delete process.env[k];

  // RIMPL: the fake provider at the AI seam; supabase and RAG stubbed (as rimpl/tests/chat-stream.test.js does).
  const rreq = createRequire(path.join(ROOT, 'rimpl/package.json'));
  const fakeCallAI = async ({ onDelta, onReasoning, onStart, signal }) => {
    onStart?.();
    await sleep(opts.firstMs);
    onReasoning?.();
    const pieces = Array.from({ length: opts.tokens }, (_, i) => (i === opts.tokens - 1 ? '(BTS, 2019).' : `word${i} `));
    for (let i = 0; i < pieces.length; i++) {
      if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      if (i > 0) await sleep(1000 / opts.rate);
      onDelta?.(pieces[i]);
    }
    return { text: pieces.join(''), tokenCount: 50 + opts.tokens, inputTokens: 50, outputTokens: opts.tokens, provider: 'local', model: 'probe-fake' };
  };
  stubModule(rreq, rreq.resolve('./src/services/ai.js'), {
    callAI: fakeCallAI,
    providerSupportsThinking: async () => false,
    supportsThinking: () => false,
    isProviderDown: () => false,
    resolveProviderName: async () => 'local',
  });
  stubModule(rreq, rreq.resolve('./src/services/rag.js'), { ragLookup: async () => [] });
  stubModule(rreq, rreq.resolve('./src/lib/supabase.js'), {
    supabase: { from: () => ({}), rpc: async () => ({ data: [], error: null }) },
  });
  const rimpl = await listen(rreq('./src/index.js'));
  process.env.RIMPL_URL = rimpl.origin;   // read by backend/src/services/rimpl-client.js when it loads

  // Backend: the shared supabase double, every call delayed by --db-delay-ms.
  const breq = createRequire(path.join(ROOT, 'backend/package.json'));
  const { makeSupabaseMock, STORE_FN_ABSENT } = breq('./tests/helpers/supabase-mock.js');
  const double = makeSupabaseMock();
  stubModule(breq, breq.resolve('./src/lib/supabase.js'), double);
  const m = double.__mock;
  m.state.delayMs = opts.dbDelayMs;
  m.state.caller = { id: 'probe-doc', role: 'physician', status: 'active', consented_at: '2026-01-01T00:00:00Z', usage_limit_usd: 1000, usage_cost_usd: 0 };
  const settings = { chat_streaming: 1, chat_router_enabled: opts.router ? 1 : 0 };
  m.state.resolve = (table, kind, ctx) => {
    if (table === 'app_settings' && kind === 'maybeSingle') return { value: settings[ctx.id('key')] ?? 0 };
    if (table === 'ples' && kind === 'single') {
      return { id: 'ple1', status: 'active', physician_id: 'probe-doc', turn_count: 0, token_count: 0, input_tokens: 0, output_tokens: 0,
        chief_complaint: 'exertional chest pain', context_tokens: 0 };
    }
    if (table === 'messages' && kind === 'list') return [];
    if (table === 'messages' && kind === 'single') return { id: randomUUID() };
    return undefined;
  };
  // The reservation succeeds (data true); store_chat_turn is "not deployed", so the turn is stored row by row.
  double.supabase.rpc = (name) => m.later(name === 'store_chat_turn' ? STORE_FN_ABSENT : { data: true, error: null });
  const express = breq('express');
  const app = express();
  app.use(express.json());
  app.use('/ples', breq('./src/routes/ples.js'));
  const backend = await listen(app);

  return {
    url: `${backend.origin}/ples/ple1/message`,
    token: 'probe',
    close: () => Promise.all([backend, rimpl].map(({ server }) => new Promise((r) => server.close(r)))),
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.live) {
    const token = process.env.CLICS_TOKEN;
    if (!opts.origin || !opts.ple || !token) throw new Error('--live needs --origin <API base>, --ple <id> (or CLICS_PLE) and CLICS_TOKEN');
    const base = opts.origin.trim().replace(/\/+$/, '');
    const turn = await timedTurn(`${base}/ples/${encodeURIComponent(opts.ple)}/message`, token,
      { message: opts.message, language: 'en', stream: true, client_turn_id: randomUUID() });
    if (!turn.events.length) throw new Error(`not a stream: HTTP ${turn.status} ${turn.type} ${String(turn.body).slice(0, 200)}`);
    report(`live ${base}  ple ${opts.ple}`, [measure(turn)]);
    return;
  }
  const env = await startHermetic(opts);
  try {
    const rows = [];
    for (let i = 0; i < opts.turns; i++) {
      rows.push(measure(await timedTurn(env.url, env.token,
        { message: 'First-line antibiotic for community-acquired pneumonia?', language: 'en', stream: true, client_turn_id: randomUUID() })));
    }
    report(`hermetic  db delay ${opts.dbDelayMs} ms/round trip, first chunk ${opts.firstMs} ms, ${opts.tokens} tokens at ${opts.rate}/s, router ${opts.router ? 'on' : 'off'}`, rows);
  } finally {
    await env.close();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
