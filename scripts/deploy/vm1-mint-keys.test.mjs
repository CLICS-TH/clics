// deploy/vm1/mint-role-keys.sh (#432): the sudo entry that mints the anon and service-role keys from GoTrue's
// JWT secret and writes them into backend.env and rimpl.env. Hermetic: a stand-in docker runs
// auth-role-keys.cjs with this node, and records its argv and stdin. Package-free:
// `node --test scripts/deploy/*.test.mjs`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHmac, createHash } from 'node:crypto';
import {
  readFileSync, writeFileSync, mkdtempSync, mkdirSync, copyFileSync, chmodSync, rmSync, statSync,
  readdirSync, symlinkSync, renameSync, lstatSync, chownSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VM1 = path.join(ROOT, 'deploy', 'vm1');
const SECRET = 'test-jwt-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const CANARY = 'smtp-canary-pass-77';
const IMAGE = `stand-in/node:test@sha256:${'ab'.repeat(32)}`;

const STUB = `#!/bin/bash
set -euo pipefail
printf '%s\\n' "$@" > "$STUB_ARGV"
[ "\${1:-}" = run ] || { echo "stand-in docker: run only" >&2; exit 2; }
shift
tool=''
while [ $# -gt 0 ]; do
  case "$1" in
    --rm|-i|--read-only) shift ;;
    --log-driver|--network|--cap-drop|--security-opt|--pids-limit|--user) shift 2 ;;
    -v) case "$2" in *:/tool/auth-role-keys.cjs:ro) tool=\${2%%:*} ;; *) echo "unexpected mount $2" >&2; exit 2 ;; esac; shift 2 ;;
    -*) echo "stand-in docker: unknown flag $1" >&2; exit 2 ;;
    *) break ;;
  esac
done
shift
[ "\${1:-}" = node ] && [ "\${2:-}" = /tool/auth-role-keys.cjs ] || { echo "unexpected command" >&2; exit 2; }
cat > "$STUB_STDIN"
# A user who can write the env directory swaps an env file for a symlink while the key is minted (after the
# secret's line has been read, as a real attacker would, so the test does not race the script).
if [ -n "\${STUB_SWAP:-}" ]; then rm -f "$STUB_SWAP"; ln -s "$STUB_SWAP_TO" "$STUB_SWAP"; fi
"$STUB_NODE" "$tool" < "$STUB_STDIN"
`;

function kit({ secretLines = [`GOTRUE_JWT_SECRET=${SECRET}`], backendExtra = [], conf } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mint-keys-'));
  const k = path.join(dir, 'kit');
  const bin = path.join(dir, 'bin');
  const env = path.join(dir, 'env');
  for (const d of [k, bin, env]) mkdirSync(d, { mode: 0o755 });
  copyFileSync(path.join(VM1, 'mint-role-keys.sh'), path.join(k, 'mint-role-keys.sh'));
  chmodSync(path.join(k, 'mint-role-keys.sh'), 0o755);
  copyFileSync(path.join(VM1, 'auth-role-keys.cjs'), path.join(k, 'auth-role-keys.cjs'));
  chmodSync(path.join(k, 'auth-role-keys.cjs'), 0o644);
  writeFileSync(path.join(k, 'mint-role-keys.conf'),
    conf ?? `# CME writes this file; no secret in it\nCLICS_NODE_IMAGE=${IMAGE}\nCLICS_ENV_DIR=${env}\n`, { mode: 0o644 });
  chmodSync(path.join(k, 'mint-role-keys.conf'), 0o644);
  writeFileSync(path.join(bin, 'docker'), STUB, { mode: 0o755 });
  chmodSync(path.join(bin, 'docker'), 0o755);
  const write = (name, lines) => {
    writeFileSync(path.join(env, name), `${lines.join('\n')}\n`, { mode: 0o600 });
    chmodSync(path.join(env, name), 0o600);
  };
  write('gotrue.env', ['GOTRUE_DB_DATABASE_URL=postgres://u:p@h/db', ...secretLines, `GOTRUE_SMTP_PASS=${CANARY}`]);
  write('backend.env', ['# backend', 'SUPABASE_URL=http://supabase-gw:8080', 'SUPABASE_SERVICE_ROLE_KEY=',
    'SUPABASE_ANON_KEY=', 'INTERNAL_TOKEN=keep-me', ...backendExtra]);
  write('rimpl.env', ['SUPABASE_URL=http://supabase-gw:8080', 'INTERNAL_TOKEN=keep-me-too']);
  return { dir, k, bin, env, argv: path.join(dir, 'argv'), stdin: path.join(dir, 'stdin') };
}

function run(t, args = [], extraEnv = {}) {
  const r = spawnSync('bash', [path.join(t.k, 'mint-role-keys.sh'), ...args], {
    encoding: 'utf8',
    env: { PATH: `${t.bin}:/usr/bin:/bin`, STUB_ARGV: t.argv, STUB_STDIN: t.stdin, STUB_NODE: process.execPath, ...extraEnv },
  });
  return { code: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
}
const envOf = (t, name) => readFileSync(path.join(t.env, name), 'utf8');
const valueOf = (text, name) => text.split('\n').filter((l) => l.startsWith(`${name}=`)).map((l) => l.slice(name.length + 1));
function verify(jwt) { // -> the payload, after checking the HS256 signature with SECRET
  const [h, p, s] = jwt.split('.');
  assert.equal(createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url'), s, 'signed with GoTrue\'s secret');
  return JSON.parse(Buffer.from(p, 'base64url').toString());
}
const leftovers = (t) => readdirSync(t.env).filter((f) => f.startsWith('.mint-role-keys'));

// As a user, the files' owner is the user running the test: owners are checked in the root test below.
test('mints both keys into the env files, keeps every other line and the mode, and shows no secret', () => {
  const t = kit();
  try {
    const r = run(t);
    assert.equal(r.code, 0, r.all);
    const backend = envOf(t, 'backend.env');
    const rimpl = envOf(t, 'rimpl.env');
    const [anon] = valueOf(backend, 'SUPABASE_ANON_KEY');
    const services = valueOf(backend, 'SUPABASE_SERVICE_ROLE_KEY');
    assert.equal(services.length, 1, 'one service-role line in backend.env');
    assert.equal(verify(anon).role, 'anon');
    assert.equal(verify(services[0]).role, 'service_role');
    assert.equal(verify(services[0]).iss, 'supabase');
    assert.deepEqual(valueOf(rimpl, 'SUPABASE_SERVICE_ROLE_KEY'), services, 'rimpl.env gets the same service-role key');
    assert.deepEqual(valueOf(rimpl, 'SUPABASE_ANON_KEY'), [], 'and no anon key');
    assert.deepEqual(backend.split('\n').filter((l) => !l.startsWith('SUPABASE_') || l.startsWith('SUPABASE_URL')),
      ['# backend', 'SUPABASE_URL=http://supabase-gw:8080', 'INTERNAL_TOKEN=keep-me', ''], 'every other line, in order');
    assert.match(rimpl, /^SUPABASE_URL=http:\/\/supabase-gw:8080\nINTERNAL_TOKEN=keep-me-too\n/);
    for (const f of ['backend.env', 'rimpl.env']) assert.equal(statSync(path.join(t.env, f)).mode & 0o777, 0o600, `${f} stays 600`);
    assert.equal(r.out, `${anon}\n`, 'stdout is the anon key, a public value');
    assert.ok(!r.all.includes(services[0]), 'the service-role key is never printed');
    assert.ok(r.err.includes(`sha256 begins ${createHash('sha256').update(services[0]).digest('hex').slice(0, 12)}`),
      'its sha256 prefix is');
    assert.ok(!r.all.includes(SECRET) && !r.all.includes(CANARY), 'no secret of gotrue.env is printed');
    const argv = readFileSync(t.argv, 'utf8').split('\n');
    assert.ok(!argv.some((a) => a.includes(SECRET)), 'the secret is in no docker argument');
    for (const [flag, value] of [['--log-driver', 'none'], ['--network', 'none'], ['--user', '48432:48432']]) {
      assert.equal(argv[argv.indexOf(flag) + 1], value, `${flag} ${value}`);
    }
    assert.ok(argv.includes('--read-only'), '--read-only');
    assert.equal(readFileSync(t.stdin, 'utf8'), `GOTRUE_JWT_SECRET=${SECRET}\n`, 'the container gets the secret\'s line only');
    assert.deepEqual(leftovers(t), [], 'no temporary file is left');
  } finally { rmSync(t.dir, { recursive: true, force: true }); }
});

test('refuses to overwrite keys already there, and --replace replaces them in place', () => {
  const t = kit();
  try {
    assert.equal(run(t).code, 0);
    const before = envOf(t, 'backend.env');
    const r = run(t);
    assert.equal(r.code, 1);
    assert.match(r.err, /already holds SUPABASE_ANON_KEY .*--replace/);
    assert.equal(envOf(t, 'backend.env'), before, 'unchanged');
    const again = run(t, ['--replace']);
    assert.equal(again.code, 0, again.all);
    const backend = envOf(t, 'backend.env');
    assert.equal(valueOf(backend, 'SUPABASE_ANON_KEY').length, 1);
    assert.equal(valueOf(backend, 'SUPABASE_SERVICE_ROLE_KEY').length, 1);
    assert.equal(valueOf(envOf(t, 'rimpl.env'), 'SUPABASE_SERVICE_ROLE_KEY').length, 1);
    assert.equal(verify(valueOf(backend, 'SUPABASE_SERVICE_ROLE_KEY')[0]).role, 'service_role');
  } finally { rmSync(t.dir, { recursive: true, force: true }); }
});

test('refusals: they write nothing and print no secret', () => {
  const cases = [
    ['two secret lines in gotrue.env', { secretLines: [`GOTRUE_JWT_SECRET=${SECRET}`, 'GOTRUE_JWT_SECRET=other-secret-xxxxxxxxxxxxxxxxxxxxxxxxx'] },
      [], /exactly one GOTRUE_JWT_SECRET= line/],
    ['a secret the tool refuses (shorter than 32)', { secretLines: ['GOTRUE_JWT_SECRET=short-secret'] }, [], /auth-role-keys.cjs failed/],
    ['two service-role lines in backend.env', { backendExtra: ['SUPABASE_SERVICE_ROLE_KEY='] }, ['--replace'], /has 2 SUPABASE_SERVICE_ROLE_KEY= lines/],
    ['a conf line it does not know', { conf: `CLICS_NODE_IMAGE=stand-in/node:test\nPGPASSWORD=${CANARY}\n` }, [], /line 2: not one of the names/],
    ['an argument other than --replace', {}, ['--force'], /mint-role-keys.sh/],
    ['an image by tag, not digest', { conf: 'CLICS_NODE_IMAGE=node:22-slim\n' }, [], /pinned by digest/],
  ];
  for (const [label, opts, args, want] of cases) {
    const t = kit(opts);
    try {
      const before = envOf(t, 'backend.env') + envOf(t, 'rimpl.env');
      const r = run(t, args);
      assert.notEqual(r.code, 0, `${label}: refused`);
      assert.match(r.err, want, label);
      assert.equal(envOf(t, 'backend.env') + envOf(t, 'rimpl.env'), before, `${label}: wrote nothing`);
      assert.ok(!r.all.includes(SECRET) && !r.all.includes(CANARY), `${label}: printed no secret`);
      assert.deepEqual(leftovers(t), [], `${label}: left no temporary file`);
    } finally { rmSync(t.dir, { recursive: true, force: true }); }
  }
});

test('refuses a kit others could change, and an env file that is a symlink', () => {
  const t = kit();
  try {
    chmodSync(t.k, 0o775);
    assert.match(run(t).err, /kit can be changed by its group/);
    chmodSync(t.k, 0o755);
    chmodSync(path.join(t.k, 'auth-role-keys.cjs'), 0o666);
    assert.match(run(t).err, /auth-role-keys.cjs can be changed by its group/);
    chmodSync(path.join(t.k, 'auth-role-keys.cjs'), 0o644);
    chmodSync(t.bin, 0o777);
    assert.match(run(t).err, /bin can be changed by its group/);
    chmodSync(t.bin, 0o755);
    renameSync(path.join(t.env, 'backend.env'), path.join(t.dir, 'elsewhere.env'));
    symlinkSync(path.join(t.dir, 'elsewhere.env'), path.join(t.env, 'backend.env'));
    assert.match(run(t).err, /backend.env is a symlink/);
    assert.ok(!readFileSync(path.join(t.dir, 'elsewhere.env'), 'utf8').includes('eyJ'), 'the file it points to is untouched');
    rmSync(path.join(t.env, 'backend.env'));
    renameSync(path.join(t.dir, 'elsewhere.env'), path.join(t.env, 'backend.env'));
    chmodSync(t.env, 0o770);
    assert.match(run(t).err, /env can be changed by its group or by other users/);
    chmodSync(t.env, 0o755);
    assert.equal(run(t).code, 0, 'and with all of it put back, it runs');
  } finally { rmSync(t.dir, { recursive: true, force: true }); }
});

// The swap lands before env_files checks the files; the root test below shows the drop holds without that check.
test('an env file swapped for a symlink while the key is minted is refused, and what it points to is untouched', () => {
  const t = kit();
  try {
    const target = path.join(t.dir, 'not-an-env-file');
    writeFileSync(target, 'root:not-for-clics\n', { mode: 0o600 });
    const r = run(t, [], { STUB_SWAP: path.join(t.env, 'backend.env'), STUB_SWAP_TO: target });
    assert.notEqual(r.code, 0, 'refused');
    assert.match(r.err, /backend.env is a symlink/);
    assert.equal(readFileSync(target, 'utf8'), 'root:not-for-clics\n', 'the target is untouched');
    assert.ok(lstatSync(path.join(t.env, 'backend.env')).isSymbolicLink(), 'no copy of the target took backend.env\'s place');
    assert.ok(!envOf(t, 'rimpl.env').includes('eyJ'), 'rimpl.env is not written either');
    assert.ok(!r.all.includes('root:not-for-clics') && !r.all.includes(SECRET), 'printed neither');
    assert.deepEqual(leftovers(t), [], 'no temporary file is left');
  } finally { rmSync(t.dir, { recursive: true, force: true }); }
});

// The setpriv path: root runs it, the env directory is another user's. Runs only as root on Linux (a
// container); everywhere else it is skipped.
const asRoot = process.platform === 'linux' && process.getuid?.() === 0;
test('as root, it reads and writes the env files as their directory\'s owner', { skip: !asRoot && 'needs root on Linux' }, () => {
  const t = kit();
  try {
    chmodSync(t.dir, 0o755);
    for (const f of ['', 'gotrue.env', 'backend.env', 'rimpl.env']) chownSync(path.join(t.env, f), 65534, 65534);
    const r = run(t);
    assert.equal(r.code, 0, r.all);
    for (const f of ['backend.env', 'rimpl.env']) {
      const s = statSync(path.join(t.env, f));
      assert.deepEqual([s.uid, s.gid, s.mode & 0o777], [65534, 65534, 0o600], `${f}: written by its owner, mode kept`);
    }
    assert.equal(verify(valueOf(envOf(t, 'backend.env'), 'SUPABASE_SERVICE_ROLE_KEY')[0]).role, 'service_role');
    assert.equal(readFileSync(t.stdin, 'utf8'), `GOTRUE_JWT_SECRET=${SECRET}\n`, 'the container got the secret\'s line only');
    // gotrue.env made unreadable to its owner: root would still read it; the owner cannot.
    chmodSync(path.join(t.env, 'gotrue.env'), 0o000);
    const closed = run(t, ['--replace']);
    assert.notEqual(closed.code, 0, 'root does not read the env files for their owner');
    assert.ok(!closed.all.includes(SECRET), 'printed no secret');
    chmodSync(path.join(t.env, 'gotrue.env'), 0o600);
    // The drop holds on its own: a copy without the symlink and owner checks, with backend.env linked to a
    // file only root can read. Its owner cannot read the file, so nothing of it is read or written.
    const script = path.join(t.k, 'mint-role-keys.sh');
    const lax = readFileSync(script, 'utf8').split('\n')
      .filter((l) => !/^\s*\[ (! -L|-O) "\$f" \] \|\| fail /.test(l));
    assert.equal(lax.length, readFileSync(script, 'utf8').split('\n').length - 2, 'both checks taken out of the copy');
    writeFileSync(script, lax.join('\n'), { mode: 0o755 });
    const rootOnly = path.join(t.dir, 'root-only');
    writeFileSync(rootOnly, 'SUPABASE_SERVICE_ROLE_KEY=root-only-canary\n', { mode: 0o600 });
    rmSync(path.join(t.env, 'backend.env'));
    symlinkSync(rootOnly, path.join(t.env, 'backend.env'));
    const lr = run(t, ['--replace']);
    assert.notEqual(lr.code, 0, 'refused');
    assert.match(lr.err, /cannot read backend.env/);
    assert.ok(!lr.all.includes('root-only-canary'), 'nothing of it printed');
    const s = statSync(rootOnly);
    assert.deepEqual([readFileSync(rootOnly, 'utf8'), s.uid, s.mode & 0o777],
      ['SUPABASE_SERVICE_ROLE_KEY=root-only-canary\n', 0, 0o600], 'and it is unchanged');
  } finally { rmSync(t.dir, { recursive: true, force: true }); }
});
