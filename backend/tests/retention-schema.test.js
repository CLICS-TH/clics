// The erase procedure (services/retention.js execute) run against the REAL schema's rules, not the shared mock.
//
// The shared Supabase mock accepts any column, so it once passed an erase whose single professionals update named a
// column that does not exist (`email`) beside two NOT NULL ones. PostgreSQL refuses such a statement whole
// (42703 / 23502), so the display name added to it was never cleared. This double reads db/schema.sql plus
// db/migration-profile-console.sql, keeps one stored row per table, and answers each statement the way PostgreSQL
// does: an unknown table or column, or a null into a NOT NULL column, fails the whole statement and changes nothing.
//
// The registered-name update (full_name_th, full_name_en, email, license_number) still fails on the real schema; it
// did on master before the profile console, and it is not asserted either way here.
const fs = require('fs');
const path = require('path');

const DB = path.join(__dirname, '..', '..', 'db');
const FILES = ['schema.sql', 'migration-profile-console.sql'];

// Split a CREATE TABLE body on top-level commas: `check (x in ('a','b'))` carries commas of its own.
function splitTopLevel(body) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}
const NOT_COLUMNS = new Set(['constraint', 'primary', 'unique', 'foreign', 'check', 'exclude', 'like']);

// A missing file is listed and asserted on below, so it fails a test rather than the whole file's load.
const MISSING = FILES.filter((f) => !fs.existsSync(path.join(DB, f)));

/** @returns {Record<string, Record<string, { nullable: boolean }>>} table -> column -> nullability */
function readSchema() {
  const tables = {};
  for (const f of FILES.filter((x) => !MISSING.includes(x))) {
    const sql = fs.readFileSync(path.join(DB, f), 'utf8').toLowerCase().replace(/--[^\n]*/g, '');
    for (const m of sql.matchAll(/create table (?:if not exists )?public\.([a-z_]+)\s*\(([\s\S]*?)\n\);/g)) {
      const cols = (tables[m[1]] = tables[m[1]] || {});
      for (const seg of splitTopLevel(m[2])) {
        const def = seg.trim().replace(/\s+/g, ' ');
        const c = def.match(/^([a-z_][a-z0-9_]*) /);
        if (!c || NOT_COLUMNS.has(c[1])) continue;
        cols[c[1]] = { nullable: !/ not null\b/.test(def) && !/ primary key\b/.test(def) };
      }
    }
    for (const m of sql.matchAll(/alter table (?:only )?public\.([a-z_]+)([\s\S]*?);/g)) {
      for (const a of m[2].matchAll(/add column (?:if not exists )?([a-z_][a-z0-9_]*)([^,]*)/g)) {
        const cols = (tables[m[1]] = tables[m[1]] || {});
        if (!cols[a[1]]) cols[a[1]] = { nullable: !/ not null\b/.test(a[2]) };
      }
      for (const a of m[2].matchAll(/alter column ([a-z_][a-z0-9_]*) (set|drop) not null/g)) {
        if (tables[m[1]]?.[a[1]]) tables[m[1]][a[1]].nullable = a[2] === 'drop';
      }
    }
  }
  return tables;
}
const SCHEMA = readSchema();

const ROW = {
  id: '00000000-0000-0000-0000-0000000000a1', role: 'physician', full_name_th: 'สมชาย ใจดี', full_name_en: 'Somchai Jaidee',
  display_name: 'หมอนก', license_number: 'L-1', pseudonym: 'P-001',
};
let db;

// The double: only what retention.js calls (select count head, delete().not(), update().not()).
const pgError = (code, message) => ({ code, message });
function mockFrom(table) {
  const cols = SCHEMA[table];
  const missing = () => pgError('42P01', `relation "public.${table}" does not exist`);
  return {
    select: async () => (cols ? { count: (db[table] || []).length, error: null } : { count: null, error: missing() }),
    delete: () => ({ not: async () => {
      if (!cols) return { error: missing() };
      db[table] = [];
      return { error: null };
    } }),
    update: (payload) => ({ not: async () => {
      if (!cols) return { error: missing() };
      for (const [c, v] of Object.entries(payload)) {
        if (!cols[c]) return { error: pgError('42703', `column "${c}" of relation "${table}" does not exist`) };
        if (v === null && !cols[c].nullable) {
          return { error: pgError('23502', `null value in column "${c}" of relation "${table}" violates not-null constraint`) };
        }
      }
      db[table] = (db[table] || []).map((r) => ({ ...r, ...payload }));
      return { error: null };
    } }),
  };
}

jest.mock('../src/lib/supabase', () => ({ supabase: { from: (t) => mockFrom(t) } }));
jest.mock('../src/lib/settings', () => ({
  getTextSetting: async (key, def) => (key === 'project_end_date' ? '2000-01-01' : def),
  getSetting: async (_key, def) => def,
}));

const retention = require('../src/services/retention');

beforeEach(() => {
  db = {
    professionals: [{ ...ROW }],
    profile_photos: [{ id: ROW.id, mime: 'image/png', bytes: '\\x89504e47' }],
  };
});

describe('the schema this double reads', () => {
  // Controls: if the reader drifts, the erase assertions below would pass or fail for the wrong reason.
  test('professionals as db/schema.sql and the migration declare it', () => {
    expect(MISSING).toEqual([]);
    const p = SCHEMA.professionals;
    expect(p.display_name).toEqual({ nullable: true });
    expect(p.license_number).toEqual({ nullable: true });
    expect(p.full_name_th).toEqual({ nullable: false });
    expect(p.full_name_en).toEqual({ nullable: false });
    expect(p.id).toEqual({ nullable: false });
    expect(p.email).toBeUndefined();
    expect(Object.keys(p).length).toBeGreaterThan(15);
  });

  test('profile_photos exists with its key', () => {
    expect(Object.keys(SCHEMA.profile_photos ?? {}).sort()).toEqual(['bytes', 'id', 'mime', 'updated_at']);
  });

  test('the double refuses a statement PostgreSQL refuses, and changes nothing', async () => {
    const { error } = await mockFrom('professionals').update({ display_name: null, email: null }).not('id', 'is', null);
    expect(error.code).toBe('42703');
    expect(db.professionals[0].display_name).toBe('หมอนก');
    expect((await mockFrom('professionals').update({ full_name_th: null }).not('id', 'is', null)).error.code).toBe('23502');
    expect((await mockFrom('professionals').update({ display_name: null }).not('id', 'is', null)).error).toBeNull();
  });
});

describe('the erase procedure on the real schema', () => {
  test('it clears the display name and deletes the photo row, and its report shows both steps succeeded', async () => {
    const out = await retention.execute({ confirm: retention.CONFIRM_PHRASE, actorId: 'superadmin-1' });

    expect(db.professionals[0].display_name).toBeNull();
    expect(db.profile_photos).toEqual([]);

    const nameStep = out.results.find((r) => r.table === 'professionals' && r.columns?.includes('display_name'));
    expect(nameStep).toEqual({ table: 'professionals', action: 'nullify', columns: ['display_name'], ok: true, error: null });
    expect(out.results.find((r) => r.table === 'profile_photos')).toEqual(
      { table: 'profile_photos', action: 'delete', ok: true, error: null });
  });

  test('every column a display-name step nulls exists and is nullable', () => {
    const prof = retention.IDENTITY_TARGETS.find((t) => t.table === 'professionals');
    const steps = (prof.updates ?? [prof.columns]).filter((g) => g.includes('display_name'));
    expect(steps).toHaveLength(1);
    for (const c of steps[0]) expect([c, SCHEMA.professionals[c]]).toEqual([c, { nullable: true }]);
  });

  test('the pseudonym and the registered-name row survive', async () => {
    await retention.execute({ confirm: retention.CONFIRM_PHRASE, actorId: 'superadmin-1' });
    expect(db.professionals).toHaveLength(1);
    expect(db.professionals[0].pseudonym).toBe('P-001');
  });
});
