// The profile console's backend (#564 API contract, ticket #565): display name + profile photo on the
// caller's OWN account, the two new /auth/me fields, and the erase procedure.
//
// Driven through the REAL app (src/index.js), so the /auth mount, the 1mb body cap and its 413 are the
// ones production serves. The database is the shared mock, backed here by two small stores (accounts and
// photos) so a write can be read back and two accounts can be told apart.
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost/stub';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'stub';

const request = require('supertest');
const { __mock: m } = require('../src/lib/supabase');
const { PHYSICIAN, PHYSICIAN_B, SUPERADMIN } = require('./helpers/roles');
const { png, jpeg, padTo, b64 } = require('./helpers/image-fixtures');
const retention = require('../src/services/retention');
const { schemaFromSql } = require('./helpers/sql-schema');
const app = require('../src/index');

let accounts;   // id -> professionals row (the caller object IS the row, so a write shows on the next request)
let photos;     // id -> profile_photos row, bytes as PostgREST sends bytea: '\x' + hex
let failOn;     // `${table}:${kind}` -> an error to answer with

const pick = (row, selectArgs) => {
  const cols = (selectArgs?.[0] ?? '*').split(',').map((c) => c.trim());
  return cols.includes('*') ? { ...row } : Object.fromEntries(cols.filter((c) => c in row).map((c) => [c, row[c]]));
};

function as(id) { m.state.caller = accounts[id]; }

beforeEach(() => {
  m.reset();
  accounts = {
    [PHYSICIAN.id]: { ...PHYSICIAN, full_name_th: 'สมชาย ใจดี', full_name_en: 'Somchai Jaidee', display_name: null },
    [PHYSICIAN_B.id]: { ...PHYSICIAN_B, full_name_th: 'สมหญิง รักดี', full_name_en: 'Somying Rakdee', display_name: null },
  };
  photos = {};
  failOn = {};
  as(PHYSICIAN.id);
  m.state.resolve = (table, kind, ctx) => {
    const err = failOn[`${table}:${kind}`];
    if (err) return { data: null, error: err };
    if (table === 'professionals' && kind === 'update') {
      const row = accounts[ctx.id()];
      if (row) Object.assign(row, ctx.payload);
      return { data: null, error: null };
    }
    if (table === 'profile_photos') {
      if (kind === 'upsert') { photos[ctx.payload.id] = { ...ctx.payload }; return { data: null, error: null }; }
      if (kind === 'delete') { delete photos[ctx.id()]; return { data: null, error: null }; }
      if (kind === 'maybeSingle') { const row = photos[ctx.id()]; return { data: row ? pick(row, ctx.selectArgs) : null, error: null }; }
    }
    return undefined;
  };
});

const authed = (r) => r.set('Authorization', 'Bearer test');
const me = () => authed(request(app).get('/auth/me'));
const patchName = (display_name) => authed(request(app).patch('/auth/me/profile')).send({ display_name });
const putPhoto = (image) => authed(request(app).put('/auth/me/avatar')).send({ image });
const getPhoto = () => authed(request(app).get('/auth/me/avatar')).buffer(true).parse((res, cb) => {
  const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
});
const delPhoto = () => authed(request(app).delete('/auth/me/avatar'));

// Every row has three entries: a shorter row would make jest pass `done` as the body.
const NEW_ROUTES = [
  ['PATCH', '/auth/me/profile', { display_name: 'x' }],
  ['PUT', '/auth/me/avatar', { image: b64(png(8, 8)) }],
  ['GET', '/auth/me/avatar', undefined],
  ['DELETE', '/auth/me/avatar', undefined],
];

describe('every new route needs a valid token', () => {
  test.each(NEW_ROUTES)('%s %s without a token is 401 and touches nothing', async (method, path, body) => {
    const res = await request(app)[method.toLowerCase()](path).send(body);
    expect(res.status).toBe(401);
    expect(m.all('profile_photos')).toHaveLength(0);
    expect(m.all('professionals', 'update')).toHaveLength(0);
  });

  test.each(NEW_ROUTES)('%s %s with an invalid token is 401', async (method, path, body) => {
    m.state.caller = null;   // auth.getUser rejects the token
    const res = await authed(request(app)[method.toLowerCase()](path)).send(body);
    expect(res.status).toBe(401);
    expect(m.all('profile_photos')).toHaveLength(0);
  });
});

describe('PATCH /auth/me/profile', () => {
  test('stores the trimmed name on the caller\'s row only and returns it', async () => {
    const res = await patchName('  หมอสมชาย  ');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ display_name: 'หมอสมชาย' });
    const upd = m.find('professionals', 'update');
    // The registered names are untouched: the payload carries the display name and nothing else.
    expect(Object.keys(upd.payload)).toEqual(['display_name']);
    expect(upd.eqs).toEqual([['id', PHYSICIAN.id]]);
    expect(accounts[PHYSICIAN.id]).toMatchObject({ display_name: 'หมอสมชาย', full_name_th: 'สมชาย ใจดี', full_name_en: 'Somchai Jaidee' });
  });

  test('a registered-name field in the body is ignored', async () => {
    await authed(request(app).patch('/auth/me/profile')).send({ display_name: 'A', full_name_th: 'แฮก', full_name_en: 'Hack', role: 'superadmin' });
    expect(Object.keys(m.find('professionals', 'update').payload)).toEqual(['display_name']);
    expect(accounts[PHYSICIAN.id]).toMatchObject({ full_name_th: 'สมชาย ใจดี', full_name_en: 'Somchai Jaidee', role: 'physician' });
  });

  test('60 code points is stored, 61 is 400 display_name_too_long', async () => {
    expect((await patchName('ก'.repeat(60))).status).toBe(200);
    const res = await patchName('ก'.repeat(61));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'display_name_too_long', error: expect.any(String) });
  });

  test('a Thai name with vowels and tone marks counts by code points', async () => {
    const sixty = 'นายแพทย์ผู้เชี่ยวชาญ'.repeat(3);   // 60 code points, 180 UTF-8 bytes
    expect((await patchName(sixty)).body).toEqual({ display_name: sixty });
    expect((await patchName(sixty + '่')).body.code).toBe('display_name_too_long');
  });

  test.each([['a line break', 'Som\nchai'], ['a tab', 'Som\tchai'], ['a control character', 'Som\u0007chai']])(
    '%s is 400 display_name_invalid and nothing is written', async (_l, name) => {
      const res = await patchName(name);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'display_name_invalid', error: expect.any(String) });
      expect(m.all('professionals', 'update')).toHaveLength(0);
    });

  test.each([['blank', ''], ['whitespace-only', '   '], ['null', null]])('%s clears the name to null', async (_l, v) => {
    accounts[PHYSICIAN.id].display_name = 'Old';
    const res = await patchName(v);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ display_name: null });
    expect(accounts[PHYSICIAN.id].display_name).toBeNull();
  });

  test('a missing display_name is 400 display_name_invalid', async () => {
    const res = await authed(request(app).patch('/auth/me/profile')).send({});
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('display_name_invalid');
  });

  test('a database error is a 500, not a silent success', async () => {
    failOn['professionals:update'] = { message: 'boom' };
    expect((await patchName('A')).status).toBe(500);
  });
});

describe('PUT /auth/me/avatar', () => {
  test('a PNG with no type hint is accepted by its magic number and stored on the caller\'s row', async () => {
    const res = await putPhoto(b64(png(256, 256)));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ avatar_updated_at: expect.any(String) });
    expect(new Date(res.body.avatar_updated_at).toISOString()).toBe(res.body.avatar_updated_at);
    const up = m.find('profile_photos', 'upsert');
    expect(up.payload).toEqual({ id: PHYSICIAN.id, mime: 'image/png', bytes: '\\x' + png(256, 256).toString('hex'), updated_at: res.body.avatar_updated_at });
  });

  test('a JPEG without EXIF is accepted as image/jpeg', async () => {
    expect((await putPhoto(b64(jpeg(256, 256)))).status).toBe(200);
    expect(photos[PHYSICIAN.id].mime).toBe('image/jpeg');
  });

  test.each([
    ['a text file', 'avatar_type', () => b64(Buffer.from('just some text\n'))],
    ['over 200 KB', 'avatar_too_large', () => b64(padTo(png(64, 64), 200 * 1024 + 1))],
    ['513 px wide', 'avatar_dimensions', () => b64(png(513, 100))],
    ['a JPEG with EXIF', 'avatar_exif', () => b64(jpeg(256, 256, { exif: true }))],
    ['no image field', 'avatar_type', () => undefined],
  ])('%s is 400 %s and nothing is stored', async (_l, code, make) => {
    const res = await putPhoto(make());
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code, error: expect.any(String) });
    expect(m.all('profile_photos', 'upsert')).toHaveLength(0);
  });

  test('exactly 200 KB is accepted', async () => {
    expect((await putPhoto(b64(padTo(png(64, 64), 200 * 1024)))).status).toBe(200);
  });

  test('a body over the 1mb cap is the server\'s 413', async () => {
    const res = await putPhoto('A'.repeat(1024 * 1024 + 10));
    expect(res.status).toBe(413);
    expect(m.all('profile_photos')).toHaveLength(0);
  });

  test('a database error is a 500', async () => {
    failOn['profile_photos:upsert'] = { message: 'boom' };
    expect((await putPhoto(b64(png(8, 8)))).status).toBe(500);
  });
});

describe('GET and DELETE /auth/me/avatar', () => {
  test('returns the exact stored bytes with the detected type and Cache-Control: private, no-store', async () => {
    const img = png(120, 80);
    await putPhoto(b64(img));
    const res = await getPhoto();
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(res.body, img)).toBe(0);
    expect(m.all('profile_photos').filter((q) => q.op === 'select').at(-1).eqs).toEqual([['id', PHYSICIAN.id]]);
  });

  test('a JPEG is served as image/jpeg', async () => {
    await putPhoto(b64(jpeg(64, 64)));
    expect((await getPhoto()).headers['content-type']).toBe('image/jpeg');
  });

  test('with no photo, 404', async () => {
    const res = await authed(request(app).get('/auth/me/avatar'));
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'avatar_not_found', error: expect.any(String) });
  });

  test('DELETE is 204 with a photo, then GET is 404 and avatar_updated_at is null', async () => {
    await putPhoto(b64(png(8, 8)));
    expect((await me()).body.user.avatar_updated_at).toEqual(expect.any(String));
    const del = await delPhoto();
    expect(del.status).toBe(204);
    expect(m.find('profile_photos', 'delete').eqs).toEqual([['id', PHYSICIAN.id]]);
    expect((await authed(request(app).get('/auth/me/avatar'))).status).toBe(404);
    expect((await me()).body.user.avatar_updated_at).toBeNull();
  });

  test('DELETE is 204 with no photo too', async () => {
    expect((await delPhoto()).status).toBe(204);
  });

  test('a database error is a 500 on read and on delete', async () => {
    failOn['profile_photos:maybeSingle'] = { message: 'boom' };
    expect((await authed(request(app).get('/auth/me/avatar'))).status).toBe(500);
    failOn = { 'profile_photos:delete': { message: 'boom' } };
    expect((await delPhoto()).status).toBe(500);
  });
});

describe('GET /auth/me', () => {
  test('reports display_name and avatar_updated_at, and never the photo bytes', async () => {
    await patchName('หมอนก');
    const put = await putPhoto(b64(png(32, 32)));
    const res = await me();
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ display_name: 'หมอนก', avatar_updated_at: put.body.avatar_updated_at, email: PHYSICIAN.email });
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(png(32, 32).toString('hex'));
    expect(body).not.toContain(b64(png(32, 32)));
    expect(res.body.user).not.toHaveProperty('bytes');
    expect(res.body.user).not.toHaveProperty('mime');
    // The photo read for /auth/me asks for its time only.
    const photoReads = m.all('profile_photos').filter((q) => q.op === 'select');
    expect(photoReads.at(-1).selectArgs).toEqual(['updated_at']);
  });

  test('with neither set, both are null', async () => {
    const res = await me();
    expect(res.body.user.display_name).toBeNull();
    expect(res.body.user.avatar_updated_at).toBeNull();
  });

  test('the account row every request reads carries no photo', async () => {
    // verifyJwt reads professionals whole on every request, so the photo must live in its own table:
    // the migrations give professionals the display name and no image column, and profile_photos the bytes.
    const schema = schemaFromSql();
    expect(schema.professionals.has('display_name')).toBe(true);
    expect([...schema.professionals].filter((c) => /photo|avatar|bytes|image|mime/.test(c))).toEqual([]);
    expect([...schema.profile_photos].sort()).toEqual(['bytes', 'id', 'mime', 'updated_at']);
    // Storing a photo writes only profile_photos, never the account row.
    expect((await putPhoto(b64(png(32, 32)))).status).toBe(200);
    expect(m.find('professionals', 'update')).toBeUndefined();
    expect(m.find('professionals', 'upsert')).toBeUndefined();
  });

  test('a photo read error is surfaced, not swallowed', async () => {
    failOn['profile_photos:maybeSingle'] = { message: 'boom' };
    expect((await me()).status).toBe(500);
  });
});

describe('owner only: two accounts', () => {
  test('neither account can read or change the other\'s name or photo', async () => {
    const imgA = png(40, 40);
    as(PHYSICIAN.id);
    await patchName('หมอเอ');
    await putPhoto(b64(imgA));

    // B sees nothing of A's.
    as(PHYSICIAN_B.id);
    const meB = await me();
    expect(meB.body.user).toMatchObject({ id: PHYSICIAN_B.id, display_name: null, avatar_updated_at: null });
    expect((await authed(request(app).get('/auth/me/avatar'))).status).toBe(404);

    // B's writes land on B's row; A's name and photo are unchanged.
    await patchName('หมอบี');
    const imgB = jpeg(50, 50);
    await putPhoto(b64(imgB));
    expect(Buffer.compare((await getPhoto()).body, imgB)).toBe(0);
    expect((await delPhoto()).status).toBe(204);
    expect(accounts[PHYSICIAN.id].display_name).toBe('หมอเอ');
    expect(accounts[PHYSICIAN_B.id].display_name).toBe('หมอบี');
    expect(photos[PHYSICIAN.id]).toBeDefined();
    expect(photos[PHYSICIAN_B.id]).toBeUndefined();

    // A still reads exactly A's.
    as(PHYSICIAN.id);
    const meA = await me();
    expect(meA.body.user).toMatchObject({ id: PHYSICIAN.id, display_name: 'หมอเอ', avatar_updated_at: expect.any(String) });
    expect(Buffer.compare((await getPhoto()).body, imgA)).toBe(0);

    // Every query on the two tables was keyed by the caller of its own request — never by a body field.
    const keyed = [...m.all('profile_photos'), ...m.all('professionals', 'update')];
    expect(keyed.length).toBeGreaterThan(8);
    for (const q of keyed) {
      const id = q.op === 'upsert' ? q.payload.id : (q.eqs.find((e) => e[0] === 'id') || [])[1];
      expect([PHYSICIAN.id, PHYSICIAN_B.id]).toContain(id);
    }
    expect(m.all('profile_photos', 'upsert').map((q) => q.payload.id)).toEqual([PHYSICIAN.id, PHYSICIAN_B.id]);
    expect(m.all('profile_photos', 'delete').map((q) => q.eqs)).toEqual([[['id', PHYSICIAN_B.id]]]);
  });

  test('an id in the body cannot redirect a write', async () => {
    await authed(request(app).put('/auth/me/avatar')).send({ image: b64(png(8, 8)), id: PHYSICIAN_B.id });
    await authed(request(app).patch('/auth/me/profile')).send({ display_name: 'x', id: PHYSICIAN_B.id });
    expect(m.find('profile_photos', 'upsert').payload.id).toBe(PHYSICIAN.id);
    expect(m.find('professionals', 'update').eqs).toEqual([['id', PHYSICIAN.id]]);
    expect(photos[PHYSICIAN_B.id]).toBeUndefined();
    expect(accounts[PHYSICIAN_B.id].display_name).toBeNull();
  });
});

describe('the erase procedure', () => {
  test('its list of erased personal fields names the display name and the photo', () => {
    const prof = retention.IDENTITY_TARGETS.find((t) => t.table === 'professionals');
    // The columns decide what is nulled; the reason a superadmin reads names it too.
    expect(prof.columns).toContain('display_name');
    expect(prof.why).toMatch(/display name/);
    const photo = retention.IDENTITY_TARGETS.find((t) => t.table === 'profile_photos');
    expect(photo).toMatchObject({ action: 'delete', why: expect.stringMatching(/photo/i) });
  });

  test('execute nulls display_name and deletes the profile_photos rows', async () => {
    m.state.caller = { ...SUPERADMIN };
    const settings = { project_end_date: { value: 0, value_text: '2000-01-01' }, retention_years: { value: 5, value_text: null } };
    m.state.resolve = (table, kind, ctx) => {
      if (table === 'app_settings') return settings[(ctx.eqs.find((e) => e[0] === 'key') || [])[1]] ?? null;
      return kind === 'list' ? { data: [], count: 0 } : {};
    };
    const out = await retention.execute({ confirm: retention.CONFIRM_PHRASE, actorId: SUPERADMIN.id });
    expect(out.ok).toBe(true);
    expect(m.all('professionals', 'update').map((u) => u.payload)).toContainEqual({ display_name: null });
    expect(out.results).toContainEqual({ table: 'professionals', action: 'nullify', columns: ['display_name'], ok: true, error: null });
    expect(m.find('profile_photos', 'delete')).toBeDefined();
    expect(out.results.find((r) => r.table === 'profile_photos')).toMatchObject({ action: 'delete', ok: true });
  });
});
