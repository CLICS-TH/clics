// The chat-turn settings (lib/settings.js): `chat_streaming` reads ON when no value is stored, and the five
// reads a chat turn makes before the model call (chat_streaming, clinical_artifacts, chat_evidence_marker,
// chat_router_enabled, transcriptCap) are cached for SETTINGS_CACHE_TTL_MS. Pinned here:
//   - the default, and a stored 0 still winning (the setting stays the kill switch);
//   - a changed value shows within the TTL bound, and at once when written through PATCH /superadmin/usage-settings;
//   - a failed read is not cached;
//   - budget and usage reads never go through this cache.
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());

const request = require('supertest');
const express = require('express');
const { __mock: m } = require('../src/lib/supabase');
const settings = require('../src/lib/settings');
const usage = require('../src/lib/usage');

// app_settings as a key → value map; an upsert writes into it, as the table would.
let store, failKeys;
beforeEach(() => {
  m.reset();
  settings.clearSettingsCache();
  usage._resetCaches();
  store = {};
  failKeys = new Set();
  m.state.caller = { id: 'sa-1', role: 'superadmin', status: 'active' };
  m.state.resolve = (table, kind, ctx) => {
    if (table !== 'app_settings') return undefined;
    if (kind === 'upsert') {
      for (const row of [].concat(ctx.payload)) store[row.key] = row.value;
      return { data: null, error: null };
    }
    const key = ctx.id('key');
    if (key !== undefined) {
      if (failKeys.has(key)) return { data: null, error: { code: '57014', message: 'statement timeout' } };
      return key in store ? { value: store[key] } : undefined;
    }
    const inKeys = (ctx.ins.find((i) => i[0] === 'key') || [])[1] || [];
    if (inKeys.some((k) => failKeys.has(k))) return { data: null, error: { code: '57014', message: 'statement timeout' } };
    return inKeys.filter((k) => k in store).map((k) => ({ key: k, value: store[k] }));
  };
});
afterEach(() => jest.restoreAllMocks());

const settingReads = (key) => m.all('app_settings').filter((q) => q.op === 'select' && q.eqs.some(([c, v]) => c === 'key' && v === key)).length;

describe('chat_streaming default', () => {
  test('no stored value → ON', async () => {
    expect(await settings.chatStreamingEnabled()).toBe(true);
  });

  test('a stored 0 → OFF (the stored value wins)', async () => {
    store.chat_streaming = 0;
    expect(await settings.chatStreamingEnabled()).toBe(false);
  });

  test('a stored 1 → ON', async () => {
    store.chat_streaming = 1;
    expect(await settings.chatStreamingEnabled()).toBe(true);
  });
});

describe('settings cache (SETTINGS_CACHE_TTL_MS)', () => {
  test('the bound is stated, and is at most 30 s', () => {
    expect(settings.SETTINGS_CACHE_TTL_MS).toBe(10_000);
    expect(settings.SETTINGS_CACHE_TTL_MS).toBeLessThanOrEqual(30_000);
  });

  test('a change to chat_streaming shows once the TTL has passed; inside it the old value may show', async () => {
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    store.chat_streaming = 1;
    expect(await settings.chatStreamingEnabled()).toBe(true);
    store.chat_streaming = 0;                       // a direct DB write (no admin route for this key)
    now += settings.SETTINGS_CACHE_TTL_MS - 1;
    expect(await settings.chatStreamingEnabled()).toBe(true);   // still inside the bound
    expect(settingReads('chat_streaming')).toBe(1);
    now += 1;
    expect(await settings.chatStreamingEnabled()).toBe(false);  // at the bound: re-read
    expect(settingReads('chat_streaming')).toBe(2);
  });

  test('each of the five chat-turn reads is cached', async () => {
    store = { chat_streaming: 0, clinical_artifacts: 1, chat_evidence_marker: 1, chat_router_enabled: 1, ple_max_transcript_tokens: 32000, ple_transcript_warn_pct: 70 };
    const readAll = () => Promise.all([settings.chatStreamingEnabled(), settings.clinicalArtifactsEnabled(),
      settings.chatEvidenceMarkerEnabled(), settings.chatRouterEnabled(), settings.transcriptCap()]);
    const first = await readAll();
    const n = m.all('app_settings').length;
    expect(await readAll()).toEqual(first);
    expect(first).toEqual([false, true, true, true, { limit: 32000, warnPct: 70 }]);
    expect(m.all('app_settings').length).toBe(n);   // the second round asked the database nothing
  });

  test('a failed streaming read answers off (the kill switch never fails open) and is not cached', async () => {
    failKeys.add('chat_streaming');
    expect(await settings.chatStreamingEnabled()).toBe(false);
    failKeys.clear();
    expect(await settings.chatStreamingEnabled()).toBe(true);    // no stored value: the default, on
    expect(settingReads('chat_streaming')).toBe(2);
  });

  test('a failed read of another flag is not cached: its default applies and the next read asks again', async () => {
    failKeys.add('chat_router_enabled');
    expect(await settings.chatRouterEnabled()).toBe(false);
    failKeys.clear();
    store.chat_router_enabled = 1;
    expect(await settings.chatRouterEnabled()).toBe(true);
    expect(settingReads('chat_router_enabled')).toBe(2);
  });

  test('a failed transcriptCap read is not cached either', async () => {
    failKeys.add('ple_max_transcript_tokens');
    expect(await settings.transcriptCap()).toEqual({ limit: 64000, warnPct: 80 });
    failKeys.clear();
    store.ple_max_transcript_tokens = 1000;
    expect((await settings.transcriptCap()).limit).toBe(1000);
  });

  test('a write through PATCH /superadmin/usage-settings is seen at once', async () => {
    const app = express();
    app.use(express.json());
    app.use('/superadmin', require('../src/routes/superadmin'));
    store.clinical_artifacts = 0;
    store.ple_max_transcript_tokens = 64000;
    expect(await settings.clinicalArtifactsEnabled()).toBe(false);
    expect((await settings.transcriptCap()).limit).toBe(64000);
    const r = await request(app).patch('/superadmin/usage-settings').set('Authorization', 'Bearer t')
      .send({ clinical_artifacts_enabled: true, ple_max_transcript_tokens: 20000 });
    expect(r.status).toBe(200);
    expect(await settings.clinicalArtifactsEnabled()).toBe(true);
    expect((await settings.transcriptCap()).limit).toBe(20000);
  });

  test('budget and usage reads never go through it', async () => {
    store.standard_usage_limit_usd = 0.5;
    const user = { id: 'doc1', usage_cost_usd: 0.4 };
    await settings.chatStreamingEnabled();   // the settings cache is warm
    expect((await usage.budgetState(user)).limit).toBe(0.5);
    store.standard_usage_limit_usd = 0.3;
    usage._resetCaches();                    // usage.js's own standard-limit cache, which this ticket leaves alone
    const b = await usage.budgetState(user);
    expect(b.limit).toBe(0.3);
    expect(b.over).toBe(true);
    // A cached-settings hit would not have queried: the budget path asked the database both times.
    expect(settingReads('standard_usage_limit_usd')).toBe(2);
  });
});
