// Reply rating (#545 contract, #547): a physician's thumbs up / thumbs down on an AI reply.
//
//   PUT    /ples/:id/messages/:messageId/rating   { "rating": "up" | "down" }  → 200 { rating }
//   DELETE /ples/:id/messages/:messageId/rating                               → 204
//   Only the physician who owns the PLE, only on an assistant message of that PLE; anything else is 404.
//   An invalid body is 400.
//   GET /ples/:id carries `rating: "up" | "down" | null` on each assistant message, for that physician only.
//
// message_ratings is modelled in memory below (keyed on message_id + physician_id, as the table is).
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());
jest.mock('../src/services/rimpl-client', () => ({ rimplChat: jest.fn() }));

const request = require('supertest');
const express = require('express');
const { __mock: m } = require('../src/lib/supabase');
const { clearSettingsCache } = require('../src/lib/settings');

const app = express();
app.use(express.json());
app.use('/ples', require('../src/routes/ples'));

const DOC = { id: 'doc1', role: 'physician', status: 'active', consented_at: '2026-06-07T00:00:00Z', usage_limit_usd: 0.5, usage_cost_usd: 0 };
const OTHER_DOC = 'doc2';
const A1 = 'a1a1a1a1-0000-4000-8000-000000000001';   // assistant, ple1
const A2 = 'a1a1a1a1-0000-4000-8000-000000000002';   // assistant, ple1
const P1 = 'b1b1b1b1-0000-4000-8000-000000000001';   // physician, ple1
const B1 = 'c1c1c1c1-0000-4000-8000-000000000001';   // assistant, ple2 (also doc1's)
const X1 = 'd1d1d1d1-0000-4000-8000-000000000001';   // assistant, ple9 (someone else's PLE)
const PLES = { ple1: 'doc1', ple2: 'doc1', ple9: 'doc2' };
const MESSAGES = [
  { id: P1, ple_id: 'ple1', role: 'physician', content: 'q1', created_at: '2026-01-01T00:00:00Z', client_turn_id: null },
  { id: A1, ple_id: 'ple1', role: 'assistant', content: 'r1', created_at: '2026-01-01T00:00:01Z', client_turn_id: null },
  { id: A2, ple_id: 'ple1', role: 'assistant', content: 'r2', created_at: '2026-01-01T00:00:02Z', client_turn_id: null },
  { id: B1, ple_id: 'ple2', role: 'assistant', content: 'other session', created_at: '2026-01-01T00:00:03Z', client_turn_id: null },
  { id: X1, ple_id: 'ple9', role: 'assistant', content: 'not yours', created_at: '2026-01-01T00:00:04Z', client_turn_id: null },
];

let ratings, ratingsReadError;
const eqv = (ctx, col) => (ctx.eqs.find(([c]) => c === col) || [])[1];
beforeEach(() => {
  m.reset();
  clearSettingsCache();
  ratings = new Map();   // `${message_id}|${physician_id}` → { rating, created_at, updated_at }
  ratingsReadError = null;
  m.state.caller = DOC;
  m.state.resolve = (table, kind, ctx) => {
    if (table === 'ples' && kind === 'single') {
      const id = eqv(ctx, 'id');
      return PLES[id] && PLES[id] === eqv(ctx, 'physician_id') ? { id, status: 'active', physician_id: PLES[id], context_tokens: 0 } : undefined;
    }
    if (table === 'messages' && kind === 'maybeSingle') {
      return MESSAGES.find((x) => x.id === eqv(ctx, 'id') && x.ple_id === eqv(ctx, 'ple_id'));
    }
    if (table === 'messages' && kind === 'list') return MESSAGES.filter((x) => x.ple_id === eqv(ctx, 'ple_id'));
    if (table === 'message_ratings') {
      if (kind === 'upsert') {
        const { message_id, physician_id, rating, updated_at } = ctx.payload;
        const k = `${message_id}|${physician_id}`;
        ratings.set(k, { rating, created_at: ratings.get(k)?.created_at ?? updated_at, updated_at });
        return { data: null, error: null };
      }
      if (kind === 'delete') {
        ratings.delete(`${eqv(ctx, 'message_id')}|${eqv(ctx, 'physician_id')}`);
        return { data: null, error: null };
      }
      if (kind === 'list') {
        if (ratingsReadError) return { data: null, error: ratingsReadError };
        const ids = (ctx.ins.find(([c]) => c === 'message_id') || [])[1] || [];
        const who = eqv(ctx, 'physician_id');
        return [...ratings].map(([k, v]) => ({ message_id: k.split('|')[0], physician_id: k.split('|')[1], ...v }))
          .filter((r) => ids.includes(r.message_id) && (who === undefined || r.physician_id === who))
          .map((r) => (who === undefined ? r : { message_id: r.message_id, rating: r.rating }));
      }
    }
    return undefined;
  };
});
afterEach(() => jest.restoreAllMocks());

const auth = (r) => r.set('Authorization', 'Bearer t');
const put = (ple, msg, body) => auth(request(app).put(`/ples/${ple}/messages/${msg}/rating`)).send(body);
const del = (ple, msg) => auth(request(app).delete(`/ples/${ple}/messages/${msg}/rating`));
const load = () => auth(request(app).get('/ples/ple1'));
const ratingOf = (body, id) => body.messages.find((x) => x.id === id).rating;

describe('PUT / DELETE /ples/:id/messages/:messageId/rating', () => {
  test('PUT up → 200 { rating: "up" }, stored for this physician on this message', async () => {
    const r = await put('ple1', A1, { rating: 'up' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ rating: 'up' });
    const w = m.all('message_ratings', 'upsert');
    expect(w).toHaveLength(1);
    expect(w[0].payload).toMatchObject({ message_id: A1, physician_id: 'doc1', rating: 'up' });
    expect(Number.isNaN(Date.parse(w[0].payload.updated_at))).toBe(false);
    expect(ratings.get(`${A1}|doc1`).rating).toBe('up');
  });

  test('a second PUT replaces the rating (upsert on message_id + physician_id)', async () => {
    await put('ple1', A1, { rating: 'up' });
    const r = await put('ple1', A1, { rating: 'down' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ rating: 'down' });
    expect(m.all('message_ratings', 'upsert').map((q) => q.payload.rating)).toEqual(['up', 'down']);
    expect(ratings.size).toBe(1);
    expect((await load()).body.messages.find((x) => x.id === A1).rating).toBe('down');
  });

  test('DELETE → 204, and a later load shows null', async () => {
    await put('ple1', A1, { rating: 'up' });
    expect(ratingOf((await load()).body, A1)).toBe('up');
    const r = await del('ple1', A1);
    expect(r.status).toBe(204);
    expect(r.text).toBe('');
    const d = m.all('message_ratings', 'delete');
    expect(d).toHaveLength(1);
    expect(d[0].eqs).toEqual(expect.arrayContaining([['message_id', A1], ['physician_id', 'doc1']]));
    expect(ratingOf((await load()).body, A1)).toBeNull();
  });

  test('DELETE with no rating stored is still 204', async () => {
    expect((await del('ple1', A2)).status).toBe(204);
  });

  test.each([
    ['an empty object', {}],
    ['a rating outside up / down', { rating: 'meh' }],
    ['an extra key', { rating: 'up', x: 1 }],
    ['a rating that is not a string', { rating: 1 }],
    ['a null rating', { rating: null }],
  ])('400 for %s, and nothing written', async (_label, body) => {
    const r = await put('ple1', A1, body);
    expect(r.status).toBe(400);
    expect(m.all('message_ratings')).toHaveLength(0);
  });

  test('400 for a body that is not JSON', async () => {
    const r = await auth(request(app).put(`/ples/ple1/messages/${A1}/rating`)).set('Content-Type', 'text/plain').send('up');
    expect(r.status).toBe(400);
    expect(m.all('message_ratings')).toHaveLength(0);
  });

  test.each([
    ['a PLE the caller does not own', 'ple9', X1],
    ['a PLE that does not exist', 'nope', A1],
    ['a message in another PLE (the caller\'s own)', 'ple1', B1],
    ['a message that does not exist', 'ple1', 'e1e1e1e1-0000-4000-8000-000000000001'],
    ['a physician message', 'ple1', P1],
    ['a malformed message id', 'ple1', 'not-a-uuid'],
  ])('404 { error: "Not found" } for %s, on PUT and on DELETE, and nothing written', async (_label, ple, msg) => {
    const a = await put(ple, msg, { rating: 'up' });
    const b = await del(ple, msg);
    expect([a.status, b.status]).toEqual([404, 404]);
    expect(a.body).toEqual({ error: 'Not found' });
    expect(b.body).toEqual({ error: 'Not found' });
    expect(m.all('message_ratings').filter((q) => q.op !== 'select')).toHaveLength(0);
  });

  test('not behind the consent or budget gates: a physician over budget can still rate', async () => {
    m.state.caller = { ...DOC, consented_at: null, usage_cost_usd: 99 };
    expect((await put('ple1', A1, { rating: 'down' })).status).toBe(200);
    expect((await del('ple1', A1)).status).toBe(204);
  });

  test('a database error on the write → 500', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const resolve = m.state.resolve;
    m.state.resolve = (t, k, c) => (t === 'message_ratings' && (k === 'upsert' || k === 'delete')
      ? { data: null, error: { code: '57014', message: 'statement timeout' } } : resolve(t, k, c));
    expect((await put('ple1', A1, { rating: 'up' })).status).toBe(500);
    expect((await del('ple1', A1)).status).toBe(500);
  });
});

describe('GET /ples/:id carries each assistant message\'s rating', () => {
  test('rating on assistant rows only, the caller\'s own, null where none', async () => {
    ratings.set(`${A1}|doc1`, { rating: 'up' });
    ratings.set(`${A2}|${OTHER_DOC}`, { rating: 'down' });   // someone else's rating of the same reply
    const r = await load();
    expect(r.status).toBe(200);
    const byId = Object.fromEntries(r.body.messages.map((x) => [x.id, x]));
    expect(byId[A1].rating).toBe('up');
    expect(byId[A2].rating).toBeNull();
    expect(byId[P1]).not.toHaveProperty('rating');
    const q = m.all('message_ratings');
    expect(q).toHaveLength(1);
    expect(q[0].ins).toEqual([['message_id', [A1, A2]]]);
    expect(q[0].eqs).toEqual([['physician_id', 'doc1']]);
  });

  test('no assistant message: no ratings read', async () => {
    const resolve = m.state.resolve;
    m.state.resolve = (t, k, c) => (t === 'messages' && k === 'list' ? MESSAGES.filter((x) => x.role === 'physician') : resolve(t, k, c));
    const r = await load();
    expect(r.status).toBe(200);
    expect(m.all('message_ratings')).toHaveLength(0);
  });

  test('table not there yet (migration unapplied): every rating null, logged once', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    ratingsReadError = { code: 'PGRST205', message: "Could not find the table 'public.message_ratings' in the schema cache" };
    const r1 = await load();
    const r2 = await load();
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(r1.body.messages.filter((x) => x.role === 'assistant').map((x) => x.rating)).toEqual([null, null]);
    expect(errSpy.mock.calls.filter((c) => /message_ratings.*migration-message-ratings\.sql/.test(String(c[0])))).toHaveLength(1);
  });

  test('any other read error → 500', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    ratingsReadError = { code: '57014', message: 'statement timeout' };
    expect((await load()).status).toBe(500);
  });
});
