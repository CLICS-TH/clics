#!/bin/bash
# shellcheck disable=SC2001 # sed indents multi-line output
# Exercise deploy/vm1/db-move/move.sh and roles.sql against two REAL, throwaway PostgreSQL clusters (#432,
# ADR 0012), after scripts/db/postgrest-surface-test.sh (ADR 0007). Nothing here touches a shared database.
#
#   scripts/db/db-move-test.sh            # needs initdb/pg_ctl/psql/pg_dump on PATH (or PG_BIN), and openssl
#
# A "source" cluster stands in for Supabase: TLS on (a throwaway self-signed certificate, so the script's
# sslmode=require rule is met, not bypassed), the API roles, an auth schema, the audit_log hash chain from
# db/migration-audit-log-chain.sql, ADR 0007's db/migration-postgrest-closed.sql, the three booth tables,
# identity tables, sequences and an extension. A "target" cluster stands in for the data host: the same
# roles, and an auth schema "GoTrue" made with its columns in another order plus one more.
#
# Asserts: the preflight refuses a source without TLS, a missing data host, a target that is not empty or
# whose GoTrue has not run, and an unchained source unless AUDIT_CHAIN=checksum; the restore guard refuses a
# source whose load would run more than IMMUTABLE built-ins as the superuser (a CHECK, a domain's CHECK, an
# index expression or predicate, a generated column, a statistic's expression, a row comparison or an
# operator calling a VOLATILE or STABLE built-in or the source's own function, a function in another
# language, an operator class, base or range type of its own, a materialized view, a foreign table, a
# partitioned table and its partition, an extension outside RESTORE_EXTENSIONS); the schema pin `schema`
# prints is stable, and preflight refuses a source without one, with a malformed one, or whose function,
# function body or column default changed after it; load refuses a COPY other than FROM stdin, a psql
# meta-command, TO PROGRAM mid-line and a server file function, before psql runs the line and with nothing
# left behind, psql's restricted mode refuses a meta-command later on a line, pg_dump's \restrict lines
# load, and a row that only reads like a COPY loads as data; `move` checks the guard and the pin again in
# its snapshot, restores and its
# verify report passes, listing the three booth tables, every sequence, the anchored chain and an empty
# postgrest_exposure; the CONTROL: the same rows laid into a schema that already carries the chain trigger
# with triggers ON fail audit_log_verify against the source head, and the same path with the script's
# session_replication_role passes; the report fails on a source row written after the move, a target
# sequence set lower, a missing table, and an owner, grant, default privilege, row level security flag or
# policy that differs from the source's (a privilege from two grantors counts once; roles.sql's own grants
# are named, not failed, and only those its allow list makes, whose copy in move.sh must match roles.sql's;
# a report without the privileges fails); dump refuses a file; report + check round-trip (the backup drill);
# roles.sql leaves no app role a superuser, gives clics_analyst reads but no writes, no identity table or
# column, no auth, no SECURITY DEFINER call, and postgrest_exposure() still lists nothing; definers.sql
# refuses a SECURITY DEFINER function it does not name, a membership of clics_definer and a column it could
# read through PUBLIC, gives get_my_role() and audit_log_chain() to clics_definer (no login, column reads
# only), after which get_my_role() still reads through RLS and an audit insert still chains (the CONTROL:
# without BYPASSRLS it does not), verify counts its owners and grants and fails any other, and a backup's
# drill restores the owners. The data host's
# password on stdin (CLICS_DATA_PASSWORD=stdin) passes when right, is refused when wrong or absent, and never
# opens the source; run-move.sh, driven at a real terminal (python3's pty) with a stand-in docker, runs
# preflight and verify, echoes neither secret, puts neither in docker's argv, runs the container without a
# log, checks the data host against the CA certificate it mounts read-only (and refuses a server that CA did
# not sign), and refuses a pipe, another command, a file or directory others could change (db-move.conf,
# move.sh, the kit's directory, docker's directory, the CA's directory), a symlinked move.sh, and a
# db-move.conf line it does not know.
set -euo pipefail
export LC_ALL=C LANG=C
export PGOPTIONS="-c client_min_messages=warning"

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MOVE="$ROOT/deploy/vm1/db-move/move.sh"
ROLES="$ROOT/deploy/vm1/db-move/roles.sql"
PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl || echo /opt/homebrew/opt/postgresql@17/bin/pg_ctl)")}"
export PG_BIN
DIR="$(mktemp -d "${TMPDIR:-/tmp}/db-move-test.XXXXXX")"
# shellcheck disable=SC2154 # c is the loop variable inside the trap string
trap 'for c in src dst plain; do "$PG_BIN/pg_ctl" -D "$DIR/$c" stop -m fast >/dev/null 2>&1 || true; done; rm -rf "$DIR"' EXIT

# TCP only: a socket path under a long TMPDIR exceeds the 103-byte Unix-socket limit on macOS. The first
# free port from START up: a port in use makes the postmaster exit, and we try the next.
start_cluster() { # start_cluster <name> <first port> [extra -c options] -> prints the port
  local name=$1 start=$2 extra=${3:-} p
  "$PG_BIN/initdb" -D "$DIR/$name" -U postgres -A trust -E UTF8 --locale=C >/dev/null
  [ -z "${CERT:-}" ] || { cp "$DIR/server.crt" "$DIR/server.key" "$DIR/$name/"; chmod 600 "$DIR/$name/server.key"; }
  for p in $(seq "$start" $((start + 20))); do
    if "$PG_BIN/pg_ctl" -D "$DIR/$name" -o "-p $p -c unix_socket_directories='' -c listen_addresses=127.0.0.1 $extra" \
         -l "$DIR/$name.log" -w start >/dev/null 2>&1; then echo "$p"; return; fi
  done
  echo "could not start $name on ports $start..$((start + 20))" >&2; cat "$DIR/$name.log" >&2; exit 1
}
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=localhost" \
  -keyout "$DIR/server.key" -out "$DIR/server.crt" >/dev/null 2>&1
export CERT=1
SPORT=$(start_cluster src "${PORT:-55471}" "-c ssl=on")
DPORT=$(start_cluster dst $((SPORT + 21)) "-c ssl=on")
echo "postgres $("$PG_BIN/postgres" --version | awk '{print $3}'): source 127.0.0.1:$SPORT, target 127.0.0.1:$DPORT (both TLS)"

S() { local db=$1; shift; "$PG_BIN/psql" -h 127.0.0.1 -p "$SPORT" -U postgres -d "$db" -v ON_ERROR_STOP=1 -X -q -At -P pager=off "$@"; }
D() { local db=$1; shift; "$PG_BIN/psql" -h 127.0.0.1 -p "$DPORT" -U postgres -d "$db" -v ON_ERROR_STOP=1 -X -q -At -P pager=off "$@"; }
src_url() { echo "postgresql://postgres:unused@127.0.0.1:$SPORT/${1:-src}?sslmode=${2:-require}"; }
# The data host, as move.sh reads it. An empty pgpass file: trust auth needs no password, and the variable
# must still point somewhere, as on vm1.
: > "$DIR/pgpass"; chmod 600 "$DIR/pgpass"
export CLICS_DATA_HOST=127.0.0.1 CLICS_DATA_PORT=$DPORT CLICS_DATA_USER=supabase_admin PGPASSFILE="$DIR/pgpass"
# The source keeps pg_trgm in public (this PostgreSQL has no pgvector); the restore guard's default allows
# only vector, so the move here allows pg_trgm. run-move.sh passes no RESTORE_EXTENSIONS: on vm1 it is vector.
export RESTORE_EXTENSIONS=pg_trgm
pin_of() { # pin_of <source db> -> the schema pin `schema` prints for it (empty when the guard refuses)
  { src_url "$1" | bash "$MOVE" schema 2>/dev/null || true; } | sed -n 's/^-- Schema pin (RESTORE_SCHEMA_PIN): //p'
}
# The schema pin of the source as it is now, as if CME had just reviewed it, unless the caller sets one.
mv_() { # mv_ <target db> <source db> <args...>   (the source URL on stdin, as on vm1)
  local tdb=$1 sdb=$2 pin; shift 2
  pin=${RESTORE_SCHEMA_PIN-$(pin_of "$sdb")}
  src_url "$sdb" | CLICS_DATA_DB=$tdb RESTORE_SCHEMA_PIN=$pin bash "$MOVE" "$@"
}

FAIL=0
expect() { # expect <label> <want> <got>
  if [ "$2" == "$3" ]; then echo "  ok   $1"; else echo "  FAIL $1: want [$2] got [$3]"; FAIL=1; fi
}
has() { # has <label> <needle> <haystack>
  if grep -qF -- "$2" <<< "$3"; then echo "  ok   $1"; else echo "  FAIL $1: [$2] not in:"; sed 's/^/         /' <<< "$3"; FAIL=1; fi
}
rc() { "$@" >/dev/null 2>&1 && echo 0 || echo $?; }

# ---- the roles both clusters have (supabase/postgres makes them) ----------------------------------------
ROLES_SQL="
create role supabase_admin superuser login;
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login noinherit; create role supabase_auth_admin login createrole;
grant anon, authenticated, service_role to authenticator;"
S postgres -c "$ROLES_SQL"
D postgres -c "$ROLES_SQL"

# ---- the source: Supabase-shaped ------------------------------------------------------------------------
source_db() { # source_db <name> <chain: yes|no>
  S postgres -c "create database $1"
  S "$1" <<'SQL'
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
create table auth.users (instance_id uuid, id uuid primary key, email text, encrypted_password text,
  created_at timestamptz not null default now());
create table auth.identities (id uuid primary key, user_id uuid not null references auth.users(id), provider text);
create table auth.refresh_tokens (id bigserial primary key, token text, user_id text);
create table auth.schema_migrations (version text primary key);
insert into auth.schema_migrations values ('hosted-1'), ('hosted-2');
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create extension pg_trgm schema public;

create table public.councils (id uuid primary key default gen_random_uuid(), name_th text, name_en text);
create table public.professionals (id uuid primary key references auth.users(id) on delete cascade,
  role text not null, full_name_th text, full_name_en text, email text, pseudonym text);
create table public.ple_pii_map (ple_id uuid primary key, map_encrypted text);
create table public.oauth_identities (id uuid primary key, identity_encrypted text);
create table public.ples (id uuid primary key default gen_random_uuid(), physician_id uuid references public.professionals(id),
  code text, chief_complaint text, score numeric, ended_at timestamptz, flags jsonb, blob bytea, tags text[]);
create table public.booth_plays (id bigserial primary key, case_id text, tier int, transcript jsonb,
  started_at timestamptz default now());
create table public.booth_sort_memos (id bigint generated always as identity primary key, memo text);
create table public.booth_event_purges (id uuid primary key default gen_random_uuid(), purged int);
create sequence public.pseudonym_seq;
create function public.next_pseudonym() returns text language sql security definer as $$
  select 'P-' || lpad(nextval('public.pseudonym_seq')::text, 3, '0') $$;
alter table public.professionals enable row level security;
alter table public.ples enable row level security;
create policy "ples: own" on public.ples for select using (physician_id = auth.uid());
-- production's (db/schema.sql): a SECURITY DEFINER function that reads a table with RLS on, for a policy
create function public.get_my_role() returns text language sql stable security definer set search_path to 'public'
  as $$ select role from public.professionals where id = auth.uid() $$;
revoke all on function public.get_my_role() from public, anon, authenticated;
grant execute on function public.get_my_role() to service_role;
create policy "prof: superadmin write" on public.professionals for insert with check (public.get_my_role() = 'superadmin');
SQL
  S "$1" -f "$ROOT/db/migration-audit-log.sql"
  S "$1" <<'SQL'
insert into auth.users (id, email, encrypted_password, created_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.invalid', '$2a$10$hash-a', '2026-10-01 01:02:03.456789+00'),
  ('00000000-0000-0000-0000-0000000000a2', 'b@example.invalid', '$2a$10$hash-b', '2026-10-02 01:02:03+00');
insert into auth.identities values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1', 'google');
insert into auth.refresh_tokens (token, user_id) select 't' || g, 'a1' from generate_series(1, 7) g;
insert into public.councils (name_th, name_en) values ('แพทยสภา', 'Medical Council');
insert into public.professionals values
  ('00000000-0000-0000-0000-0000000000a1', 'physician', 'นายแพทย์ ก', 'Dr A', 'a@example.invalid', 'P-001'),
  ('00000000-0000-0000-0000-0000000000a2', 'superadmin', 'นายแพทย์ ข', 'Dr B', 'b@example.invalid', 'P-002');
insert into public.ple_pii_map values ('00000000-0000-0000-0000-0000000000c1', 'enc:xyz');
insert into public.ples (physician_id, code, chief_complaint, score, ended_at, flags, blob, tags) values
  ('00000000-0000-0000-0000-0000000000a1', 'PLE-001', 'เจ็บหน้าอก 2 ชม.', 3.14159265358979, '2026-10-03 12:00:00.5+07',
   '{"b": 2, "a": [1, null]}', '\x00ff10', '{x,"y z"}'),
  ('00000000-0000-0000-0000-0000000000a1', 'PLE-002', null, 0.1, null, null, null, null);
insert into public.booth_plays (case_id, tier, transcript) select 'case-' || g, g % 3, jsonb_build_object('n', g) from generate_series(1, 25) g;
insert into public.booth_sort_memos (memo) values ('m1'), ('m2'), ('m3');
insert into public.booth_event_purges (purged) values (4);
select public.next_pseudonym() from generate_series(1, 5);
-- audit rows dated in the past, as production's are
insert into public.audit_log (actor_id, actor_role, action, metadata, created_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'physician', 'ple.create', '{"b": 2, "a": "x"}', now() - interval '3 day'),
  (null, null, 'consent', null, now() - interval '2 day'),
  ('00000000-0000-0000-0000-0000000000a2', 'superadmin', 'export', '{"k": 1}', now() - interval '1 day');
SQL
  if [ "$2" = yes ]; then
    S "$1" -f "$ROOT/db/migration-audit-log-chain.sql"
    S "$1" -c "insert into public.audit_log (action, target_type) select 'after-chain', 'n' || g from generate_series(1, 4) g;"
  fi
  S "$1" -f "$ROOT/db/migration-postgrest-closed.sql" >/dev/null
  # supabase_admin's own default privileges, as production keeps them: there the migration above may not
  # change them (postgres is not a member of supabase_admin), so anon and authenticated stay in them.
  S "$1" -c "alter default privileges for role supabase_admin in schema public grant all on tables to anon, authenticated, service_role;
             alter default privileges for role supabase_admin in schema public grant all on sequences to anon, authenticated, service_role;
             alter default privileges for role supabase_admin in schema public grant all on functions to anon, authenticated, service_role;"
  S "$1" -c "revoke all on function public.next_pseudonym() from public;"
}
source_db src yes
source_db nochain no
expect "source: chain installed, verifies" "t|7" "$(S src -c "select ok, checked from public.audit_log_verify()")"
expect "source: postgrest_exposure lists nothing" "0" "$(S src -c "select count(*) from public.postgrest_exposure()")"

# ---- the target: the data host, GoTrue already migrated ---------------------------------------------------
target_db() { # target_db <name>
  local T=${TCL:-D}   # TCL=S builds it in the source cluster, which has no clics_analyst role
  $T postgres -c "create database $1"
  $T "$1" <<'SQL'
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
-- GoTrue's own migrations: columns in another order, and one the hosted project lacks.
create table auth.users (id uuid primary key, is_sso_user boolean not null default false, email text,
  created_at timestamptz not null default now(), encrypted_password text, instance_id uuid);
create table auth.identities (id uuid primary key, user_id uuid not null references auth.users(id), provider text);
create table auth.refresh_tokens (id bigserial primary key, token text, user_id text);
create table auth.schema_migrations (version text primary key);
insert into auth.schema_migrations values ('gotrue-v2.197.0');
grant usage on schema auth, public to anon, authenticated, service_role;
-- the image's extensions schema, which PostgREST searches
create schema extensions;
-- the image's default grants to the API roles, which the restore stream revokes before it creates a table
alter default privileges for role supabase_admin in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on functions to anon, authenticated, service_role;
SQL
}
for t in t1 t2 t3 t4 t5; do target_db "$t"; done

echo "preflight refusals"
expect "a source without TLS (sslmode=disable)" "1" \
  "$(rc bash -c "src_url() { :; }; echo 'postgresql://postgres:x@127.0.0.1:$SPORT/src?sslmode=disable' | CLICS_DATA_DB=t1 bash '$MOVE' preflight")"
has "  → says why" "must carry sslmode=require" \
  "$(echo "postgresql://postgres:x@127.0.0.1:$SPORT/src?sslmode=disable" | CLICS_DATA_DB=t1 bash "$MOVE" preflight 2>&1 || true)"
expect "no CLICS_DATA_HOST" "1" "$(rc bash -c "src_url | env -u CLICS_DATA_HOST CLICS_DATA_DB=t1 bash '$MOVE' preflight")"
D postgres -c "create database nogotrue"
has "a target GoTrue has not migrated" "start GoTrue against it once" "$(mv_ nogotrue src preflight 2>&1 || true)"
D t5 -c "create table public.stray (id int)"
has "a target whose public schema is not empty" "public schema is not empty" "$(mv_ t5 src preflight 2>&1 || true)"
has "an unchained source, AUDIT_CHAIN=required (the default)" "audit_chain=not_installed" "$(mv_ t3 nochain preflight 2>&1 || true)"
has "a plaintext data-host hop (CLICS_DATA_SSLMODE=prefer)" "lets the data host hop run in clear" \
  "$(src_url src | CLICS_DATA_DB=t1 CLICS_DATA_SSLMODE=prefer bash "$MOVE" preflight 2>&1 || true)"
S postgres -c "create role dashboard_user nologin"
S src -c "grant select on public.councils to dashboard_user"
has "a role the source grants to and the target lacks" "the target lacks what the restore or PostgREST needs: role dashboard_user" \
  "$(mv_ t1 src preflight 2>&1 || true)"
S src -c "revoke all on public.councils from dashboard_user"; S postgres -c "drop role dashboard_user"
S src -c "alter table auth.users add column dedicated_scope text"
has "a source auth column the target's GoTrue lacks (an older GoTrue)" "auth column users.dedicated_scope" \
  "$(mv_ t1 src preflight 2>&1 || true)"
S src -c "alter table auth.users drop column dedicated_scope"
D t1 -c "alter function auth.uid() rename to uid_x"
has "a target without auth.uid()" "function auth.uid()" "$(mv_ t1 src preflight 2>&1 || true)"
D t1 -c "alter function auth.uid_x() rename to uid"
has "a passing preflight" "preflight ok" "$(mv_ t1 src preflight 2>&1)"

echo "the restore guard: what the restore would run as the data host's superuser"
# Each hazard is planted on the source, refused by the preflight, then removed, so later tests see the
# same source.
guard() { # guard <label> <words of the refusal> <sql that plants it> <sql that removes it>
  S src -c "$3"
  has "$1" "$2" "$(mv_ t1 src preflight 2>&1 || true)"
  S src -c "$4"
}
guard "a CHECK that calls a VOLATILE built-in" "constraint g_vol on public.councils calls random() (not IMMUTABLE)" \
  "alter table public.councils add constraint g_vol check (random() >= 0) not valid" \
  "alter table public.councils drop constraint g_vol"
guard "a domain's CHECK that calls a VOLATILE built-in" "constraint g_dom on public.g_dom calls random() (not IMMUTABLE)" \
  "create domain public.g_dom as int constraint g_dom check (value > random())" "drop domain public.g_dom"
guard "a CHECK that calls the source's own function" \
  "constraint g_own on public.booth_plays calls public.g_fn(integer) (neither built in nor an extension's)" \
  "create function public.g_fn(int) returns int language sql immutable as 'select \$1';
   alter table public.booth_plays add constraint g_own check (public.g_fn(tier) >= 0)" \
  "alter table public.booth_plays drop constraint g_own; drop function public.g_fn(int)"
guard "an index expression on the source's own function" "index public.g_idx calls public.g_fn(integer)" \
  "create function public.g_fn(int) returns int language sql immutable as 'select \$1';
   create index g_idx on public.booth_plays (public.g_fn(tier))" \
  "drop index public.g_idx; drop function public.g_fn(int)"
guard "an operator of the source's own, in a CHECK" "constraint g_op on public.booth_plays calls public.g_eq(integer,integer)" \
  "create function public.g_eq(int, int) returns boolean language sql immutable as 'select \$1 = \$2';
   create operator public.=== (leftarg = int, rightarg = int, function = public.g_eq);
   alter table public.booth_plays add constraint g_op check (tier operator(public.===) tier)" \
  "alter table public.booth_plays drop constraint g_op; drop operator public.=== (int, int); drop function public.g_eq(int, int)"
guard "a function in a language other than sql or plpgsql" "function public.g_int(integer) is written in internal" \
  "create function public.g_int(int) returns int language internal immutable strict as 'int4abs'" \
  "drop function public.g_int(int)"
guard "a materialized view" "materialized view public.g_mv" \
  "create materialized view public.g_mv as select 1 x" "drop materialized view public.g_mv"
guard "a generated column on the source's own function" "generated column public.booth_plays.g_gen calls public.g_fn(integer)" \
  "create function public.g_fn(int) returns int language sql immutable as 'select \$1';
   alter table public.booth_plays add column g_gen int generated always as (public.g_fn(tier)) stored" \
  "alter table public.booth_plays drop column g_gen; drop function public.g_fn(int)"
guard "an index predicate on the source's own function" "index public.g_pred calls public.g_fn(integer)" \
  "create function public.g_fn(int) returns int language sql immutable as 'select \$1';
   create index g_pred on public.booth_plays (tier) where public.g_fn(tier) > 0" \
  "drop index public.g_pred; drop function public.g_fn(int)"
guard "an extended statistic's expression on the source's own function" "statistics g_st calls public.g_fn(integer)" \
  "create function public.g_fn(int) returns int language sql immutable as 'select \$1';
   create statistics public.g_st on (public.g_fn(tier)), case_id from public.booth_plays" \
  "drop statistics public.g_st; drop function public.g_fn(int)"
# A row comparison keeps its operators in a list (:opnos); timestamptz > date is STABLE (it reads TimeZone).
guard "a row comparison whose operator is not IMMUTABLE" \
  "constraint g_row on public.booth_plays calls timestamptz_gt_date(timestamp with time zone,date) (not IMMUTABLE)" \
  "alter table public.booth_plays add constraint g_row check ((started_at, tier) > ('2020-01-01'::date, 0)) not valid" \
  "alter table public.booth_plays drop constraint g_row"
guard "an index operator class of the source's own" "index public.g_ocx uses operator class public.g_oc" \
  "create operator class public.g_oc for type int4 using btree as operator 1 <, operator 2 <=, operator 3 =,
     operator 4 >=, operator 5 >, function 1 btint4cmp(int4, int4);
   create index g_ocx on public.booth_plays (tier public.g_oc)" \
  "drop index public.g_ocx; drop operator family public.g_oc using btree"
guard "a base type of the source's own" "type public.g_base is a base type with its own functions" \
  "create type public.g_base;
   create function public.g_base_in(cstring) returns public.g_base language internal immutable strict as 'int4in';
   create function public.g_base_out(public.g_base) returns cstring language internal immutable strict as 'int4out';
   create type public.g_base (input = public.g_base_in, output = public.g_base_out, like = int4)" \
  "drop type public.g_base cascade"
guard "a range type of the source's own" "type public.g_rng is a range type with its own functions" \
  "create type public.g_rng as range (subtype = int4)" "drop type public.g_rng"
guard "a foreign table" "foreign table public.g_ft" \
  "create foreign data wrapper g_fdw; create server g_srv foreign data wrapper g_fdw;
   create foreign table public.g_ft (a int) server g_srv" \
  "drop foreign table public.g_ft; drop server g_srv; drop foreign data wrapper g_fdw"
# COPY into a partition evaluates the partition key on every row, so a key on the source's own function
# would run it as the superuser in the middle of the load.
guard "a partitioned table" "partitioned table public.g_pt" \
  "create table public.g_pt (a int) partition by range (a);
   create table public.g_pt1 partition of public.g_pt for values from (0) to (10)" \
  "drop table public.g_pt"
guard "  → and its partition" "partition public.g_pt1" \
  "create table public.g_pt (a int) partition by range (a);
   create table public.g_pt1 partition of public.g_pt for values from (0) to (10)" \
  "drop table public.g_pt"
has "an extension outside RESTORE_EXTENSIONS" "extension pg_trgm (the restore creates only: vector)" \
  "$(RESTORE_EXTENSIONS=vector mv_ t1 src preflight 2>&1 || true)"
has "  → and the source passes again" "preflight ok" "$(mv_ t1 src preflight 2>&1)"

echo "the schema pin: the source is the schema CME reviewed"
PIN0="$(pin_of src)"
expect "schema prints a sha256 pin" "1" "$(grep -cE '^[0-9a-f]{64}$' <<< "$PIN0" || true)"
expect "  → the same on a second read" "$PIN0" "$(pin_of src)"
has "preflight without RESTORE_SCHEMA_PIN is refused" "RESTORE_SCHEMA_PIN is not set" \
  "$(RESTORE_SCHEMA_PIN='' mv_ t1 src preflight 2>&1 || true)"
has "  → and with one that is not a sha256" "RESTORE_SCHEMA_PIN is not a sha256" \
  "$(RESTORE_SCHEMA_PIN=abc mv_ t1 src preflight 2>&1 || true)"
S src -c "create function public.g_after() returns int language sql as 'select 1'"
has "a function made after the review is refused" "the source's public schema is not the one reviewed" \
  "$(RESTORE_SCHEMA_PIN=$PIN0 mv_ t1 src preflight 2>&1 || true)"
PIN1="$(pin_of src)"
S src -c "create or replace function public.g_after() returns int language sql as 'select 2'"
has "  → and a function body changed after the review" "the source's public schema is not the one reviewed" \
  "$(RESTORE_SCHEMA_PIN=$PIN1 mv_ t1 src preflight 2>&1 || true)"
S src -c "drop function public.g_after()"
S src -c "alter table public.booth_plays alter column case_id set default 'x'"
has "  → and a column default changed after the review" "the source's public schema is not the one reviewed" \
  "$(RESTORE_SCHEMA_PIN=$PIN0 mv_ t1 src preflight 2>&1 || true)"
S src -c "alter table public.booth_plays alter column case_id drop default"
has "  → undone, the reviewed pin passes again" "preflight ok" "$(RESTORE_SCHEMA_PIN=$PIN0 mv_ t1 src preflight 2>&1)"
# pg_get_functiondef reads the live catalog, not the snapshot pg_dump copies: a body switched after the
# snapshot, to the reviewed one, would match the pin while the dump carried the other. Held open here as
# the move holds its own.
S src -c "create function public.g_race() returns int language sql as 'select 1'"
mkfifo "$DIR/snap.in"
S src < "$DIR/snap.in" > "$DIR/snap.out" 2>&1 &
SNAP_HOLDER=$!
exec 5> "$DIR/snap.in"
echo "begin isolation level repeatable read read only; select pg_catalog.pg_export_snapshot();" >&5
for _ in $(seq 1 100); do [ -s "$DIR/snap.out" ] && break; sleep 0.1; done
HELD="$(head -1 "$DIR/snap.out")"
S src -c "create or replace function public.g_race() returns int language sql as 'select 2'"
PIN2="$(pin_of src)"
has "a function changed after the move's snapshot is refused, though the live pin matches" \
  "changed after the move's snapshot was taken" "$(SNAPSHOT=$HELD RESTORE_SCHEMA_PIN=$PIN2 mv_ t1 src preflight 2>&1 || true)"
echo "commit;" >&5; exec 5>&-; wait "$SNAP_HOLDER" || true
S src -c "drop function public.g_race()"
expect "  → the source's pin is the reviewed one again" "$PIN0" "$(pin_of src)"

echo "move.sh move (stream, restore with triggers off, sequences, verify)"
OUT="$(mv_ t1 src move 2>&1)" || true
echo "$OUT" | sed 's/^/       | /'
has "verify passes" "VERIFY: PASS" "$OUT"
has "  → the guard and the pin ran again in the dump's snapshot" "restore guard and schema pin hold in the snapshot" "$OUT"
for t in public.booth_plays public.booth_sort_memos public.booth_event_purges auth.users public.audit_log; do
  has "  → $t compared and the same" "same" "$(grep -E "^$t " <<< "$OUT")"
done
has "  → auth.schema_migrations left to GoTrue (not compared)" "" "$(grep -c '^auth.schema_migrations ' <<< "$OUT" | sed 's/^0$//')"
has "  → every sequence compared, none lower" "sequences: 4 compared, 0 lower" "$OUT"
has "  → the chain verifies, anchored at the source head" "audit_log_verify passes on the target, 7 rows, anchored at the source head seq 7" "$OUT"
has "  → postgrest_exposure lists nothing" "postgrest_exposure: lists nothing on the target" "$OUT"
expect "target: a row keeps its created_at and hash" \
  "$(S src -c "select created_at, encode(row_hash, 'hex') from public.audit_log where seq = 2")" \
  "$(D t1 -c "select created_at, encode(row_hash, 'hex') from public.audit_log where seq = 2")"
has "target: the chain trigger is back on and refuses an UPDATE" "append-only" \
  "$(D t1 -c "update public.audit_log set action = 'x' where seq = 1" 2>&1 || true)"
expect "target: a new audit row chains onto the source head" "t|8" \
  "$(D t1 -c "insert into public.audit_log (action) values ('after-move'); select ok, checked from public.audit_log_verify()" | tail -1)"
expect "target: nextval continues past the source (pseudonym)" "P-006" "$(D t1 -c "select public.next_pseudonym()")"
expect "target: identity column continues" "4" "$(D t1 -c "insert into public.booth_sort_memos (memo) values ('m4') returning id")"
expect "target: GoTrue's session state not moved (refresh_tokens empty, 7 on the source)" "0|7" \
  "$(D t1 -c "select count(*) from auth.refresh_tokens")|$(S src -c "select count(*) from auth.refresh_tokens")"
expect "target: GoTrue's own schema_migrations kept" "gotrue-v2.197.0" "$(D t1 -c "select string_agg(version, ',') from auth.schema_migrations")"
expect "target: no default grant to anon on a restored table" "f|f" \
  "$(D t1 -c "select has_table_privilege('anon', 'public.ples', 'SELECT'), has_table_privilege('authenticated', 'public.booth_plays', 'INSERT')")"
# undo the two writes above so t1 equals the source again for the checks that follow
D t1 -c "set session_replication_role = replica; delete from public.audit_log where seq = 8;
         delete from public.booth_sort_memos where id = 4;"
D t1 -c "select setval('public.pseudonym_seq', 5)" >/dev/null

echo "the CONTROL: the same rows into a schema that already has the chain trigger"
# The path the ADR's 'triggers off' guards against: the schema laid first (as running db/migration-*.sql on
# the data host would), then the data. pg_dump's own stream creates triggers after the data, so the
# control lays the schema first itself; the two legs differ in the session_replication_role line only.
control() { # control <target db> <replica: on|off>
  { echo "begin;"
    [ "$2" = on ] && echo "set session_replication_role = replica;"
    "$PG_BIN/pg_dump" -h 127.0.0.1 -p "$SPORT" -U postgres -d src --no-owner --no-privileges --data-only --schema=auth --exclude-table=auth.schema_migrations
    "$PG_BIN/pg_dump" -h 127.0.0.1 -p "$SPORT" -U postgres -d src --no-owner --schema-only --schema=public | sed '/^CREATE SCHEMA public;$/d'
    echo "commit;"; } | D "$1" >/dev/null
  { echo "begin;"
    [ "$2" = on ] && echo "set session_replication_role = replica;"
    "$PG_BIN/pg_dump" -h 127.0.0.1 -p "$SPORT" -U postgres -d src --no-owner --data-only --schema=public
    echo "commit;"; } | D "$1" >/dev/null
}
control t2 off
OUT="$(mv_ t2 src verify 2>&1)" || true
has "triggers ON: the report fails" "VERIFY: FAIL" "$OUT"
has "  → audit_log_verify fails against the source head" "audit_log_verify FAILS on the target" "$OUT"
has "  → audit_log rows differ (re-dated, re-hashed)" "DIFFERS" "$(grep '^public.audit_log ' <<< "$OUT")"
expect "  → the trigger re-stamped created_at" "f" \
  "$(D t2 -c "select bool_and(created_at < now() - interval '1 hour') from public.audit_log where action <> 'after-chain'")"
control t4 on
OUT="$(mv_ t4 src verify 2>&1)" || true
has "triggers OFF (the script's session_replication_role): the same path passes" "VERIFY: PASS" "$OUT"
has "  → anchored at the source head" "anchored at the source head seq 7" "$OUT"

echo "the report fails when it should"
S src -c "insert into public.booth_plays (case_id, tier) values ('late', 1)"
OUT="$(mv_ t1 src verify 2>&1)" || true
has "a row written to the source after the move" "DIFFERS" "$(grep '^public.booth_plays ' <<< "$OUT")"
has "  → and the booth table is named" "required table public.booth_plays: NOT EQUAL ON THE TARGET" "$OUT"
S src -c "delete from public.booth_plays where case_id = 'late'; select setval('public.booth_plays_id_seq', 25)" >/dev/null
expect "  → undone: passes again" "VERIFY: PASS" "$(mv_ t1 src verify 2>&1 | tail -1)"
D t1 -c "select setval('auth.refresh_tokens_id_seq', 2)" >/dev/null
has "a target sequence lower than the source" "sequence auth.refresh_tokens_id_seq: target next 3 is LOWER than the source next 8" \
  "$(mv_ t1 src verify 2>&1 || true)"
D t1 -c "select setval('auth.refresh_tokens_id_seq', 7)" >/dev/null
D t1 -c "alter table public.booth_event_purges rename to booth_event_purges_x"
has "a table missing on the target" "public.booth_event_purges" "$(mv_ t1 src verify 2>&1 | grep 'MISSING ON TARGET' || true)"
D t1 -c "alter table public.booth_event_purges_x rename to booth_event_purges"
expect "  → undone: passes again" "VERIFY: PASS" "$(mv_ t1 src verify 2>&1 | tail -1)"

echo "the report fails on a privilege difference (grants, default privileges, row level security, policies)"
has "a passing report compares them" ", 0 differ" "$(mv_ t1 src verify 2>&1 | grep '^privileges: ')"
drift() { # drift <label> <the report line> <sql that makes the difference on t1> <sql that undoes it>
  D t1 -c "$3" >/dev/null
  has "$1" "$2" "$(mv_ t1 src verify 2>&1 || true)"
  D t1 -c "$4" >/dev/null
}
drift "a table grant the source lacks" "grant on table public.councils to authenticator: NOT ON THE SOURCE (SELECT on the target)" \
  "grant select on public.councils to authenticator" "revoke select on public.councils from authenticator"
# MAINTAIN sits between INSERT and REFERENCES from PostgreSQL 17 on, so the line is matched at its two ends.
D t1 -c "revoke update on public.ples from service_role"
OUT="$(mv_ t1 src verify 2>&1 | grep '^grant on table public.ples to service_role: ' || true)"
has "a grant narrower than the source's" "UPDATE on the source, DELETE,INSERT," "$OUT"
has "  → names what the target holds" ",TRUNCATE on the target" "$OUT"
D t1 -c "grant update on public.ples to service_role"
drift "a column grant the source lacks" "grant on column public.councils.name_th to authenticator: NOT ON THE SOURCE (SELECT on the target)" \
  "grant select (name_th) on public.councils to authenticator" "revoke select (name_th) on public.councils from authenticator"
drift "a function grant the source lacks" "grant on function public.next_pseudonym() to authenticator: NOT ON THE SOURCE (EXECUTE on the target)" \
  "grant execute on function public.next_pseudonym() to authenticator" "revoke execute on function public.next_pseudonym() from authenticator"
drift "a grant option the source lacks" ",SELECT*,TRIGGER," \
  "grant select on public.councils to service_role with grant option" "revoke grant option for select on public.councils from service_role"
drift "a default privilege the source lacks" \
  "default privileges of postgres on tables to authenticator: NOT ON THE SOURCE (SELECT on the target)" \
  "alter default privileges for role postgres in schema public grant select on tables to authenticator" \
  "alter default privileges for role postgres in schema public revoke select on tables from authenticator"
drift "row level security off" "row level security on public.ples: enabled on the source, disabled on the target" \
  "alter table public.ples disable row level security" "alter table public.ples enable row level security"
drift "row level security forced" "row level security on public.ples: enabled on the source, enabled and forced on the target" \
  "alter table public.ples force row level security" "alter table public.ples no force row level security"
drift "a policy missing" 'policy "ples: own" on public.ples: MISSING ON TARGET' \
  'drop policy "ples: own" on public.ples' 'create policy "ples: own" on public.ples for select using (physician_id = auth.uid())'
drift "a policy with another expression" 'policy "ples: own" on public.ples: DIFFERS (its command, roles or expressions)' \
  'alter policy "ples: own" on public.ples using (true)' 'alter policy "ples: own" on public.ples using (physician_id = auth.uid())'
drift "a policy for other roles" 'policy "ples: own" on public.ples: DIFFERS (its command, roles or expressions)' \
  'alter policy "ples: own" on public.ples to authenticated' 'alter policy "ples: own" on public.ples to public'
drift "a policy the source lacks" "policy open on public.ples: NOT ON THE SOURCE" \
  "create policy open on public.ples for select using (true)" "drop policy open on public.ples"
# The owner holds every privilege and bypasses RLS: a table or a function handed to an app role is a difference.
drift "a table owned by an app role" "owner of table public.councils: admin on the source, authenticator on the target" \
  "alter table public.councils owner to authenticator" "alter table public.councils owner to supabase_admin"
drift "a function owned by an app role" \
  "owner of function public.next_pseudonym(): admin on the source, service_role on the target" \
  "alter function public.next_pseudonym() owner to service_role" \
  "alter function public.next_pseudonym() owner to supabase_admin; grant execute on function public.next_pseudonym() to service_role"
expect "  → undone: passes again" "VERIFY: PASS" "$(mv_ t1 src verify 2>&1 | tail -1)"
# One privilege from two grantors counts once: the source's SELECT to authenticator comes from the owner and
# from supabase_auth_admin (given the grant option), the target's from the owner only.
S src -c "grant select on public.councils to supabase_auth_admin with grant option" \
      -c "grant select on public.councils to authenticator" \
      -c "set role supabase_auth_admin" -c "grant select on public.councils to authenticator"
D t1 -c "grant select on public.councils to supabase_auth_admin with grant option" -c "grant select on public.councils to authenticator"
expect "a privilege from two grantors on the source" "2" \
  "$(S src -c "select count(*) from pg_class c, aclexplode(c.relacl) x where c.oid = 'public.councils'::regclass and x.grantee = 'authenticator'::regrole")"
expect "  → counts once: passes" "VERIFY: PASS" "$(mv_ t1 src verify 2>&1 | tail -1)"
for c in S D; do db=src; [ "$c" = D ] && db=t1
  $c "$db" -c "revoke select on public.councils from authenticator" -c "revoke select on public.councils from supabase_auth_admin cascade"
done
expect "  → undone: passes again" "VERIFY: PASS" "$(mv_ t1 src verify 2>&1 | tail -1)"

echo "AUDIT_CHAIN=checksum (option b) on an unchained source"
PIN="$(pin_of nochain)"
OUT="$(src_url nochain | CLICS_DATA_DB=t3 AUDIT_CHAIN=checksum RESTORE_SCHEMA_PIN=$PIN bash "$MOVE" move 2>&1)" || true
has "passes, saying what replaced the chain" "replaced by public.audit_log row checksum, equal (AUDIT_CHAIN=checksum)" "$OUT"
has "  → VERIFY: PASS" "VERIFY: PASS" "$OUT"
expect "the same report with AUDIT_CHAIN=required fails" "1" "$(rc mv_ t3 nochain verify)"

echo "dump, report, check (the backup and the restore drill)"
expect "dump refuses a file" "1" "$(rc bash -c "src_url | bash '$MOVE' dump > '$DIR/plain.sql'")"
SCHEMA="$(src_url src | bash "$MOVE" schema 2>/dev/null)"
has "schema prints the public DDL the restore runs, for review" "CREATE TABLE public.ples" "$SCHEMA"
has "  → says the restore guard passed" "Restore guard (README.md, What the restore runs): nothing refused" "$SCHEMA"
has "  → and gives the schema pin of what it printed" "-- Schema pin (RESTORE_SCHEMA_PIN): $PIN0" "$SCHEMA"
# CME's check: the file restored into a scratch database gives the same pin (booth_plays has a dropped
# column on the source, from the guard tests, and none in the copy).
target_db pinchk
D pinchk -c "create extension if not exists pg_trgm with schema public"
printf '%s\n' "$SCHEMA" | D pinchk >/dev/null
expect "  → which the file, restored into a scratch database, gives too (move.sh pin)" "$PIN0" \
  "$(SRC_FROM=data-host CLICS_DATA_DB=pinchk bash "$MOVE" pin 2>&1)"
expect "  → and carries no row" "0" "$(grep -c -e 'PLE-001' -e '^COPY ' <<< "$SCHEMA" || true)"
S src -c "create materialized view public.g_mv as select 1 x"
expect "  → and prints nothing when the guard refuses" "" "$(src_url src | bash "$MOVE" schema 2>/dev/null || true)"
S src -c "drop materialized view public.g_mv"
expect "  → and wrote nothing into it" "0" "$(wc -c < "$DIR/plain.sql" | tr -d ' ')"
src_url | CLICS_DATA_DB=t1 bash "$MOVE" report target > "$DIR/t1.report" 2>/dev/null
expect "a report holds no row: no email, no transcript text" "0" "$(grep -cE 'example.invalid|เจ็บ|case-' "$DIR/t1.report" || true)"
grep -v '^priv|' "$DIR/t1.report" > "$DIR/old.report"
has "check fails a report without privileges (an older move.sh's)" "privileges: NOT IN THE REPORT" \
  "$(CLICS_DATA_DB=t1 bash "$MOVE" check "$DIR/old.report" 2>&1 || true)"
# A fresh data host, GoTrue migrated, as the drill starts from: in the other cluster, so it lacks the
# clics_analyst role that roles.sql made on the data host (a real restore target lacks it too).
TCL=S target_db drill
expect "the drill's cluster has no clics_analyst role" "0" "$(S postgres -c "select count(*) from pg_roles where rolname = 'clics_analyst'")"
# roles.sql has run on the data host before any nightly backup (the window's order), so the dump carries
# grants to clics_analyst and clics_backup.
D t1 -f "$ROLES" >/dev/null
# the nightly backup: the data host is the source, read in one exported snapshot, its report inside, as
# clics_backup (not a superuser), the login backup.env names
CLICS_DATA_DB=t1 CLICS_DATA_USER=clics_backup bash "$MOVE" backup < /dev/null | cat > "$DIR/backup.sql"
expect "backup runs as clics_backup, not a superuser" "f" "$(D postgres -c "select rolsuper from pg_roles where rolname = 'clics_backup'")"
expect "backup carries roles.sql's grants to clics_analyst" "t" \
  "$(grep -q 'TO clics_analyst;' "$DIR/backup.sql" && echo t || echo f)"
expect "  → and to clics_backup (the drill makes both roles)" "t" \
  "$(grep -q 'TO clics_backup;' "$DIR/backup.sql" && echo t || echo f)"
expect "  → and every auth row (RLS hides none from clics_backup)" "t" \
  "$(grep -q "^-- clics-report table|auth.users|$(D t1 -c 'select count(*) from auth.users')|" "$DIR/backup.sql" && echo t || echo f)"
expect "backup carries its report as SQL comments" "t" \
  "$(grep -q '^-- clics-report table|public.booth_plays|25|' "$DIR/backup.sql" && echo t || echo f)"
expect "  → and the anchored chain head" "t" "$(grep -q '^-- clics-report audit_head|7|' "$DIR/backup.sql" && echo t || echo f)"
expect "  → and its source's PostgreSQL version (pg_dump's header)" "t" \
  "$(grep -q '^-- Dumped from database version [0-9]' "$DIR/backup.sql" && echo t || echo f)"
# A backup from a newer major than the drill database's (PostgreSQL 18's data host into a 17 drill): refused
# before its first row, and the load's transaction never commits.
EXTS="$(S drill -c "select count(*) from pg_extension")"
OUT="$(sed 's/^-- Dumped from database version [0-9]*/-- Dumped from database version 99/' "$DIR/backup.sql" |
  CLICS_DATA_PORT=$SPORT CLICS_DATA_DB=drill bash "$MOVE" drill 2>&1)" && RC=0 || RC=$?
expect "restore drill refuses a backup from a newer PostgreSQL than its own" "3" "$RC"
has "  → says which versions" "comes from PostgreSQL 99 and this drill database runs" "$OUT"
expect "  → and leaves the drill database as it was" "0|$EXTS|0" \
  "$(S drill -c "select (select count(*) from pg_class where relnamespace = 'public'::regnamespace), (select count(*) from pg_extension), (select count(*) from auth.users)")"
OUT="$(CLICS_DATA_PORT=$SPORT CLICS_DATA_DB=drill bash "$MOVE" drill < "$DIR/backup.sql" 2>&1)" || true
has "restore drill: the backup restores and passes its own report" "VERIFY: PASS" "$OUT"
D t1 -c "insert into public.booth_sort_memos (memo) values ('after the backup')"
expect "check against an older report fails once the data host moved on" "1" \
  "$(rc env CLICS_DATA_DB=t1 bash "$MOVE" check "$DIR/t1.report")"
D t1 -c "delete from public.booth_sort_memos where memo = 'after the backup'"
expect "backup refuses a file" "1" "$(rc env CLICS_DATA_DB=t1 bash "$MOVE" backup)"
rm -f "$DIR/backup.sql"

echo "load: the stream's shape, checked before psql runs a line"
target_db tg
ld() { CLICS_DATA_DB=tg bash "$MOVE" load 2>&1; }
OUT="$(printf 'begin;\ncreate table public.g_h (x int);\ncopy (select 1) to program %s;\ncommit;\n' "'touch $DIR/pwned'" | ld)" && RC=0 || RC=$?
expect "COPY ... TO PROGRAM is refused" "4" "$RC"
has "  → says which line" "a COPY that is not a load from stdin at line 3" "$OUT"
expect "  → the program never ran" "no" "$([ -e "$DIR/pwned" ] && echo yes || echo no)"
expect "  → and nothing stays (the transaction never commits)" "" "$(D tg -c "select pg_catalog.to_regclass('public.g_h')")"
has "a psql meta-command is refused" "a psql meta-command at line 2" \
  "$(printf 'begin;\n\\! touch %s\ncommit;\n' "$DIR/pwned2" | ld || true)"
expect "  → it never ran" "no" "$([ -e "$DIR/pwned2" ] && echo yes || echo no)"
has "TO PROGRAM in the middle of a line is refused" "TO/FROM PROGRAM at line 2" \
  "$(printf "begin;\nselect 1; copy public.x to program 'true';\ncommit;\n" | ld || true)"
has "a server file function is refused" "a server file or program function at line 2" \
  "$(printf "begin;\nselect pg_read_file('postgresql.conf');\ncommit;\n" | ld || true)"
printf 'begin;\ncreate table public.g_ok (t text);\nCOPY public.g_ok (t) FROM stdin;\nCOPY x TO PROGRAM y\n\\.\ncommit;\n' | ld >/dev/null
expect "a row that reads like a COPY loads as data" "COPY x TO PROGRAM y" "$(D tg -c "select t from public.g_ok")"
# A meta-command after SQL on the same line passes the line filter; psql, in the restricted mode load puts
# it in, refuses it.
OUT="$(printf 'begin;\ncreate table public.g_m (x int);\nselect 1; \\! touch %s\ncommit;\n' "$DIR/pwned3" | ld)" && RC=0 || RC=$?
expect "a meta-command later on a line is refused by psql" "yes" "$([ "$RC" != 0 ] && echo yes || echo no)"
has "  → in restricted mode" "restrict" "$OUT"
expect "  → it never ran" "no" "$([ -e "$DIR/pwned3" ] && echo yes || echo no)"
expect "  → and nothing stays" "" "$(D tg -c "select pg_catalog.to_regclass('public.g_m')")"
printf '\\restrict abc123\nbegin;\ncreate table public.g_r (x int);\ncommit;\n\\unrestrict abc123\n' | ld >/dev/null
expect "pg_dump's own \\restrict and \\unrestrict lines load" "g_r" "$(D tg -c "select pg_catalog.to_regclass('public.g_r')")"

echo "roles.sql"
RUNS=""
for _ in 1 2; do if D t1 -f "$ROLES" >/dev/null; then RUNS="$RUNS ok"; else RUNS="$RUNS fail"; fi; done
expect "applies twice (idempotent)" " ok ok" "$RUNS"
expect "no app role, nor the analyst, is a superuser" "0" \
  "$(D t1 -c "select count(*) from pg_roles where rolsuper and rolname in ('authenticator','supabase_auth_admin','service_role','anon','authenticated','clics_analyst')")"
expect "clics_analyst: login, bypassrls, no create/replication" "t|t|f|f|f" \
  "$(D t1 -c "select rolcanlogin, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication from pg_roles where rolname = 'clics_analyst'")"
A() { D t1 -c "set role clics_analyst; $1" 2>&1 | head -1; }
expect "analyst reads ples (RLS on) and booth_plays" "2|25" "$(A "select (select count(*) from public.ples), (select count(*) from public.booth_plays)")"
expect "analyst reads professionals.role" "physician" "$(A "select role from public.professionals where pseudonym = 'P-001'")"
has "analyst cannot read professionals.email" "permission denied" "$(A "select email from public.professionals")"
has "analyst cannot read free text (ples.chief_complaint)" "permission denied" "$(A "select chief_complaint from public.ples")"
has "analyst cannot read a text column outside the allow list (ples.code)" "permission denied" "$(A "select code from public.ples")"
has "analyst cannot read jsonb (booth_plays.transcript)" "permission denied" "$(A "select transcript from public.booth_plays")"
has "analyst cannot read text arrays (ples.tags)" "permission denied" "$(A "select tags from public.ples")"
expect "analyst reads numbers and times (ples.score, booth_plays.tier)" "t" \
  "$(A "select (select count(score) from public.ples) >= 0 and (select count(tier) from public.booth_plays) >= 0")"
has "analyst cannot read professionals.full_name_th" "permission denied" "$(A "select full_name_th from public.professionals")"
has "analyst cannot read ple_pii_map" "permission denied" "$(A "select * from public.ple_pii_map")"
has "analyst cannot read oauth_identities" "permission denied" "$(A "select id from public.oauth_identities")"
has "analyst cannot read auth.users" "permission denied" "$(A "select count(*) from auth.users")"
has "analyst cannot insert" "permission denied" "$(A "set transaction read write; insert into public.booth_plays (case_id) values ('x')")"
has "analyst cannot update" "permission denied" "$(A "set default_transaction_read_only = off; update public.ples set score = 0")"
has "analyst cannot call nextval" "permission denied" "$(A "select nextval('public.pseudonym_seq')")"
has "analyst cannot call the SECURITY DEFINER function" "permission denied" "$(A "select public.next_pseudonym()")"
expect "postgrest_exposure still lists nothing" "0" "$(D t1 -c "select count(*) from public.postgrest_exposure()")"
expect "clics_backup: login, bypassrls, no superuser/create/replication, reads all data" "t|t|f|f|f|f|t" \
  "$(D t1 -c "select rolcanlogin, rolbypassrls, rolsuper, rolcreatedb, rolcreaterole, rolreplication,
                     pg_has_role(oid, 'pg_read_all_data', 'USAGE') from pg_roles where rolname = 'clics_backup'")"
B() { D t1 -c "set role clics_backup; $1" 2>&1 | head -1; }
expect "backup reads auth.users and the identity tables, every row" \
  "$(D t1 -c "select (select count(*) from auth.users), (select count(*) from public.ple_pii_map)")" \
  "$(B "select (select count(*) from auth.users), (select count(*) from public.ple_pii_map)")"
expect "backup reads the chain head" "7" "$(B "select head_seq from public.audit_log_head()")"
has "backup cannot insert" "permission denied" "$(B "set transaction read write; insert into public.booth_plays (case_id) values ('x')")"
has "backup cannot update" "permission denied" "$(B "set default_transaction_read_only = off; update public.ples set score = 0")"
has "backup cannot call the SECURITY DEFINER function" "permission denied" "$(B "select public.next_pseudonym()")"
D t1 -c "grant insert on public.ples to clics_backup"
has "roles.sql refuses a clics_backup that can write" "clics_backup can write to public.ples" "$(D t1 -f "$ROLES" 2>&1 || true)"
D t1 -c "revoke insert on public.ples from clics_backup; grant service_role to clics_backup"
has "roles.sql refuses a clics_backup holding another role" "clics_backup is a member of service_role" "$(D t1 -f "$ROLES" 2>&1 || true)"
D t1 -c "revoke service_role from clics_backup"
expect "  → and passes again once that is undone" "0" "$(rc D t1 -f "$ROLES")"
D t1 -c "grant execute on function public.next_pseudonym() to public"
has "roles.sql refuses a SECURITY DEFINER function the analyst could call" "can execute SECURITY DEFINER functions" \
  "$(D t1 -f "$ROLES" 2>&1 || true)"
D t1 -c "revoke execute on function public.next_pseudonym() from public; alter role authenticator superuser"
has "roles.sql refuses an app role that is a superuser" "role authenticator is a superuser" "$(D t1 -f "$ROLES" 2>&1 || true)"
D t1 -c "alter role authenticator nosuperuser; grant select on public.ples to anon"
has "roles.sql refuses a schema whose postgrest_exposure lists a grant" "ADR 0007 wants none" "$(D t1 -f "$ROLES" 2>&1 || true)"

echo "plain PostgreSQL target (prepare-plain-pg.sql, database clics_mentor, superuser postgres)"
# A cluster with none of the image's roles: what CME's plain PostgreSQL starts as.
PPORT=$(start_cluster plain $((DPORT + 21)) "-c ssl=on")
P() { local db=$1; shift; "$PG_BIN/psql" -h 127.0.0.1 -p "$PPORT" -U postgres -d "$db" -v ON_ERROR_STOP=1 -X -q -At -P pager=off "$@"; }
P postgres -c "create database clics_mentor"
mvp() {
  local pin
  pin=${RESTORE_SCHEMA_PIN-$(pin_of src)}
  src_url src | CLICS_DATA_PORT=$PPORT CLICS_DATA_DB=clics_mentor CLICS_DATA_USER=postgres RESTORE_SCHEMA_PIN=$pin bash "$MOVE" "$@"
}
RUNS=""
for _ in 1 2; do if P clics_mentor -f "$ROOT/deploy/vm1/db-move/prepare-plain-pg.sql" >/dev/null; then RUNS="$RUNS ok"; else RUNS="$RUNS fail"; fi; done
expect "prepare-plain-pg.sql applies twice (idempotent)" " ok ok" "$RUNS"
expect "  → the image's roles, none a superuser, supabase_admin without login" "6|0|f" \
  "$(P postgres -c "select count(*), count(*) filter (where rolsuper), bool_or(rolcanlogin and rolname = 'supabase_admin') from pg_roles
                    where rolname in ('anon','authenticated','service_role','authenticator','supabase_auth_admin','supabase_admin')")"
expect "  → auth is supabase_auth_admin's; authenticator can switch to service_role" "supabase_auth_admin|t" \
  "$(P clics_mentor -c "select nspowner::regrole, pg_has_role('authenticator', 'service_role', 'MEMBER') from pg_namespace where nspname = 'auth'")"
expect "  → the extensions schema PostgREST searches, usable by service_role; no default privileges yet" "t|0" \
  "$(P clics_mentor -c "select has_schema_privilege('service_role', 'extensions', 'USAGE'), (select count(*) from pg_default_acl)")"
has "preflight before GoTrue ran" "start GoTrue against it once" "$(mvp preflight 2>&1 || true)"
# GoTrue's first start, as supabase_auth_admin (it owns auth): its tables and functions.
P clics_mentor <<'SQL'
set role supabase_auth_admin;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
create table auth.users (id uuid primary key, is_sso_user boolean not null default false, email text,
  created_at timestamptz not null default now(), encrypted_password text, instance_id uuid);
create table auth.identities (id uuid primary key, user_id uuid not null references auth.users(id), provider text);
create table auth.refresh_tokens (id bigserial primary key, token text, user_id text);
create table auth.schema_migrations (version text primary key);
insert into auth.schema_migrations values ('gotrue-v2.197.0');
SQL
P clics_mentor -c "drop schema extensions"
has "preflight stops on a target without the extensions schema" "schema extensions (PostgREST searches it)" \
  "$(mvp preflight 2>&1 || true)"
P clics_mentor -f "$ROOT/deploy/vm1/db-move/prepare-plain-pg.sql" >/dev/null

# The data host's password on stdin, the line after the URL (CLICS_DATA_PASSWORD=stdin): how run-move.sh hands
# it over, so no file on vm1 holds it. A superuser that must give its password; the clusters trust the rest.
P postgres -c "create role mover superuser login password 'mover-test-pw'"
{ echo 'hostssl all mover 127.0.0.1/32 scram-sha-256'; cat "$DIR/plain/pg_hba.conf"; } > "$DIR/hba"
mv "$DIR/hba" "$DIR/plain/pg_hba.conf"
P postgres -c "select pg_reload_conf()" >/dev/null
mvs() { # mvs <the line after the URL, or -none> <args...>
  local pw=$1 pin; shift
  pin=${RESTORE_SCHEMA_PIN-$(pin_of src)}
  { src_url src; [ "$pw" = -none ] || echo "$pw"; } |
    CLICS_DATA_PORT=$PPORT CLICS_DATA_DB=clics_mentor CLICS_DATA_USER=mover CLICS_DATA_PASSWORD=stdin \
    RESTORE_SCHEMA_PIN=$pin bash "$MOVE" "$@"
}
has "password on stdin: the right one passes the preflight" "preflight ok" "$(mvs mover-test-pw preflight 2>&1 || true)"
has "  → a wrong one is refused by the data host" 'password authentication failed for user "mover"' \
  "$(mvs wrong-pw preflight 2>&1 || true)"
has "  → none after the URL stops before any connection" "no data host password on the stdin line" \
  "$(mvs -none preflight 2>&1 || true)"
# The source's own login, with the data host's password: the URL's (wrong) password must be the one tried.
S postgres -c "create role srcmover login password 'mover-test-pw'"
{ echo 'hostssl all srcmover 127.0.0.1/32 scram-sha-256'; cat "$DIR/src/pg_hba.conf"; } > "$DIR/hba"
mv "$DIR/hba" "$DIR/src/pg_hba.conf"
S postgres -c "select pg_reload_conf()" >/dev/null
has "  → the data host's password never opens the source" 'password authentication failed for user "srcmover"' \
  "$(printf 'postgresql://srcmover:wrong-pw@127.0.0.1:%s/src?sslmode=require\nmover-test-pw\n' "$SPORT" |
     CLICS_DATA_PORT=$PPORT CLICS_DATA_DB=clics_mentor CLICS_DATA_USER=mover CLICS_DATA_PASSWORD=stdin \
     bash "$MOVE" preflight 2>&1 || true)"
has "  → a command that reads no URL refuses it" "works with preflight, move, verify" \
  "$(CLICS_DATA_PASSWORD=stdin bash "$MOVE" report target 2>&1 < /dev/null || true)"
OUT="$(CLICS_DATA_PASSWORD=pw-canary-77 bash "$MOVE" preflight 2>&1 < /dev/null || true)"
has "  → a value other than 'stdin' is refused" "names where the password comes from" "$OUT"
expect "  → and not printed" "0" "$(grep -c pw-canary-77 <<< "$OUT" || true)"

echo "run-move.sh: the move under CME's rules (sudo runs it; both secrets typed at a terminal, never a file)"
KIT="$DIR/kit"
mkdir -m 755 "$KIT" "$DIR/bin"
cp "$ROOT/deploy/vm1/db-move/run-move.sh" "$MOVE" "$KIT/"
chmod 755 "$KIT/run-move.sh" "$KIT/move.sh"
cat > "$KIT/db-move.conf" <<EOF
# CME writes this file; no secret in it
CLICS_PG_IMAGE=stand-in/postgres:test
CLICS_DATA_HOST=127.0.0.1
CLICS_DATA_PORT=$PPORT
CLICS_DATA_DB=clics_mentor
CLICS_DATA_USER=mover
CLICS_DATA_SSLMODE=require
RESTORE_SCHEMA_PIN=$(pin_of src)
EOF
chmod 644 "$KIT/db-move.conf"
# A stand-in for `docker run`: records its argv, then runs the mounted move.sh here with only the environment
# the container would get. An unknown flag fails, so a change to the wrapper's docker line shows here.
cat > "$DIR/bin/docker" <<'STUB'
#!/bin/bash
set -euo pipefail
printf '%s\n' "$@" > "$STUB_ARGV"
[ "${1:-}" = run ] || { echo "stand-in docker: run only" >&2; exit 2; }
shift
envs=() script='' ca=''
while [ $# -gt 0 ]; do
  case "$1" in
    --rm|-i|--read-only) shift ;;
    --log-driver|--network|--tmpfs|--cap-drop|--security-opt|--pids-limit|--entrypoint) shift 2 ;;
    -e) envs+=("$2"); shift 2 ;;
    -v) case "$2" in
          *:/db-move/move.sh:ro) script=${2%%:*} ;;
          *:/run/data-ca.crt:ro) ca=${2%%:*} ;;
          *) echo "stand-in docker: unexpected mount $2" >&2; exit 2 ;;
        esac; shift 2 ;;
    -*) echo "stand-in docker: unknown flag $1" >&2; exit 2 ;;
    *) break ;;
  esac
done
shift   # the image
[ "${1:-}" = /db-move/move.sh ] || { echo "stand-in docker: unexpected command ${1:-}" >&2; exit 2; }
shift
# The container would see the CA at /run/data-ca.crt; here that is the host file the mount names.
for i in "${!envs[@]}"; do
  [ "${envs[$i]}" != CLICS_DATA_SSLROOTCERT=/run/data-ca.crt ] || envs[i]="CLICS_DATA_SSLROOTCERT=$ca"
done
# The real image sets no RESTORE_EXTENSIONS (move.sh's default, vector, applies) and run-move.sh passes none.
# This stand-in's PostgreSQL has pg_trgm, not pgvector, so the stand-in image carries the test's list.
exec env -i PATH="$PATH" PG_BIN="$PG_BIN" TMPDIR="${TMPDIR:-/tmp}" RESTORE_EXTENSIONS="${STUB_RESTORE_EXTENSIONS:-}" \
  "${envs[@]}" bash "$script" "$@"
STUB
chmod 755 "$DIR/bin/docker"
# A terminal: answers each "not shown): " prompt in turn, as a person would, then prints what the screen showed.
cat > "$DIR/pty.py" <<'PY'
import os, pty, select, sys, time
args = sys.argv[1:]
cut = args.index('--')
answers, cmd = args[:cut], args[cut + 1:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp(cmd[0], cmd)
out, sent, deadline = b'', 0, time.time() + 90
while time.time() < deadline:
    if not select.select([fd], [], [], 1)[0]:
        continue
    try:
        chunk = os.read(fd, 4096)
    except OSError:
        break
    if not chunk:
        break
    out += chunk
    while sent < len(answers) and out.count(b'not shown): ') > sent:
        time.sleep(0.5)  # a person types after the prompt, once read -s has turned echo off
        os.write(fd, answers[sent].encode() + b'\n')
        sent += 1
else:
    os.kill(pid, 9)
_, status = os.waitpid(pid, 0)
sys.stdout.write(out.decode(errors='replace').replace('\r\n', '\n'))
sys.exit(os.waitstatus_to_exitcode(status))
PY
export STUB_ARGV="$DIR/docker-argv" STUB_RESTORE_EXTENSIONS=pg_trgm
URL=$(src_url src)
wrap() { PATH="$DIR/bin:$PATH" python3 -I "$DIR/pty.py" "$@"; }   # wrap <answers...> -- <command...>
runm() { PATH="$DIR/bin:$PATH" bash "$KIT/run-move.sh" "$@" 2>&1 < /dev/null || true; }
# The terminal needs python3. The data-host image has none, so a run inside it skips these; CI must not.
PTY=1
if ! command -v python3 >/dev/null; then
  PTY=''
  if [ -n "${CI:-}" ]; then echo "  FAIL python3 is missing: CI runs the terminal checks"; FAIL=1
  else echo "  SKIP the terminal checks (no python3 here)"; fi
fi
if [ -n "$PTY" ]; then
  OUT="$(wrap "$URL" mover-test-pw -- bash "$KIT/run-move.sh" preflight 2>&1)" || true
  has "run-move.sh preflight, the URL and the password typed at a terminal" "preflight ok" "$OUT"
  has "  → it names the kit and image it ran" "[run-move] kit: run-move.sh " "$OUT"
  expect "  → neither secret is echoed" "0" "$(grep -cF -e mover-test-pw -e "$URL" <<< "$OUT" || true)"
  expect "  → nor in docker's argv" "0" "$(grep -cF -e mover-test-pw -e "$URL" -e unused "$STUB_ARGV" || true)"
  expect "  → the container keeps no log" "none" "$(grep -A1 -x -- --log-driver "$STUB_ARGV" | tail -1)"
  expect "  → and gets no RESTORE_EXTENSIONS (move.sh's default, vector, holds on vm1)" "0" \
    "$(grep -c RESTORE_EXTENSIONS "$STUB_ARGV" || true)"
fi
has "  → refuses secrets on a pipe" "stdin must be a terminal" \
  "$(printf '%s\nmover-test-pw\n' "$URL" | PATH="$DIR/bin:$PATH" bash "$KIT/run-move.sh" preflight 2>&1 || true)"
expect "  → refuses any other command" "64" "$(rc env PATH="$DIR/bin:$PATH" bash "$KIT/run-move.sh" dump)"
chmod 664 "$KIT/db-move.conf"
has "  → refuses a db-move.conf its group could change" "db-move.conf can be changed by its group" "$(runm preflight)"
chmod 644 "$KIT/db-move.conf"; chmod 757 "$KIT/move.sh"
has "  → and a move.sh anyone could change" "move.sh can be changed by its group" "$(runm preflight)"
chmod 755 "$KIT/move.sh"; chmod 777 "$KIT"
has "  → and a directory above them anyone could write" "/kit can be changed by its group" "$(runm preflight)"
chmod 755 "$KIT"; cp "$KIT/db-move.conf" "$DIR/conf.keep"; echo 'PGPASSWORD=conf-canary-5' >> "$KIT/db-move.conf"
OUT="$(runm preflight)"
has "  → refuses a db-move.conf line it does not know" "db-move.conf line 9: not one of the names" "$OUT"
expect "  → without printing it" "0" "$(grep -c conf-canary-5 <<< "$OUT" || true)"
mv "$DIR/conf.keep" "$KIT/db-move.conf"
mv "$KIT/move.sh" "$DIR/move-real.sh"; ln -s "$DIR/move-real.sh" "$KIT/move.sh"
has "  → refuses a move.sh that is a symlink" "move.sh is a symlink" "$(runm preflight)"
rm "$KIT/move.sh"; mv "$DIR/move-real.sh" "$KIT/move.sh"; chmod 777 "$DIR/bin"
has "  → refuses a docker in a directory anyone could write" "/bin can be changed by its group" "$(runm preflight)"
chmod 755 "$DIR/bin"
# The data host's CA (verify-ca here: the test certificate names localhost, the clusters listen on
# 127.0.0.1; verify-full adds only libpq's host-name check to the same file).
mkdir -m 755 "$DIR/ca"; cp "$DIR/server.crt" "$DIR/ca/data-ca.crt"; chmod 644 "$DIR/ca/data-ca.crt"
cp "$KIT/db-move.conf" "$DIR/conf.keep"
{ grep -v '^CLICS_DATA_SSLMODE=' "$DIR/conf.keep"
  echo CLICS_DATA_SSLMODE=verify-ca; echo "CLICS_DATA_SSLROOTCERT=$DIR/ca/data-ca.crt"; } > "$KIT/db-move.conf"
chmod 777 "$DIR/ca"
has "  → refuses a CA certificate in a directory anyone could write" "/ca can be changed by its group" "$(runm preflight)"
chmod 755 "$DIR/ca"
if [ -n "$PTY" ]; then
  has "  → verify-ca against the CA certificate CME installs" "preflight ok" \
    "$(wrap "$URL" mover-test-pw -- bash "$KIT/run-move.sh" preflight 2>&1 || true)"
  has "  → which goes into the container read-only" ":/run/data-ca.crt:ro" "$(cat "$STUB_ARGV")"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=localhost" \
    -keyout "$DIR/other.key" -out "$DIR/ca/data-ca.crt" >/dev/null 2>&1
  has "  → and a server the CA did not sign is refused" "certificate verify failed" \
    "$(wrap "$URL" mover-test-pw -- bash "$KIT/run-move.sh" preflight 2>&1 || true)"
fi
mv "$DIR/conf.keep" "$KIT/db-move.conf"

OUT="$(mvp move 2>&1)" || true
has "move into plain PostgreSQL: VERIFY: PASS" "VERIFY: PASS" "$OUT"
has "  → anchored at the source head" "anchored at the source head seq 7" "$OUT"
has "  → grants, default privileges, row level security and policies as on the source" ", 0 differ" \
  "$(grep '^privileges: ' <<< "$OUT")"
[ -z "$PTY" ] || has "  → run-move.sh verify, through the terminal, agrees" "VERIFY: PASS" \
  "$(wrap "$URL" mover-test-pw -- bash "$KIT/run-move.sh" verify 2>&1 || true)"
# The backend reads every table as service_role: the dump carries each table's grants, and, at its end, the
# source's default privileges, so a table a later migration makes is service_role's too.
expect "  → service_role holds the source's grants and default privileges" "t|t|t" \
  "$(P clics_mentor -c "select has_table_privilege('service_role', 'public.ples', 'SELECT,INSERT,UPDATE,DELETE'),
    has_table_privilege('service_role', 'public.audit_log', 'SELECT'),
    exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) a
             where d.defaclobjtype = 'r' and d.defaclnamespace = 'public'::regnamespace
               and pg_get_userbyid(d.defaclrole) = 'postgres' and a.grantee = 'service_role'::regrole)")"
expect "  → roles.sql then passes there" "0" "$(rc P clics_mentor -f "$ROLES")"
OUT="$(mvp verify 2>&1)" || true
has "  → verify after roles.sql passes" "VERIFY: PASS" "$OUT"
has "  → and names roles.sql's grants, which the source lacks" "more on the target are roles.sql's or definers.sql's (clics_analyst, clics_backup, clics_definer)" "$OUT"
P clics_mentor -c "grant insert on public.booth_plays to clics_analyst"
has "  → a write grant to clics_analyst is not roles.sql's: it fails" \
  "grant on table public.booth_plays to clics_analyst: NOT ON THE SOURCE (INSERT on the target)" "$(mvp verify 2>&1 || true)"
P clics_mentor -c "revoke insert on public.booth_plays from clics_analyst"
P clics_mentor -c "grant select (chief_complaint) on public.ples to clics_analyst"
has "  → nor is a free-text column roles.sql's list leaves out" \
  "grant on column public.ples.chief_complaint to clics_analyst: NOT ON THE SOURCE (SELECT on the target)" "$(mvp verify 2>&1 || true)"
P clics_mentor -c "revoke select (chief_complaint) on public.ples from clics_analyst; grant select (ple_id) on public.ple_pii_map to clics_analyst"
has "  → nor a uuid column of an identity table" \
  "grant on column public.ple_pii_map.ple_id to clics_analyst: NOT ON THE SOURCE (SELECT on the target)" "$(mvp verify 2>&1 || true)"
P clics_mentor -c "revoke select (ple_id) on public.ple_pii_map from clics_analyst"
expect "  → undone: passes again" "VERIFY: PASS" "$(mvp verify 2>&1 | tail -1)"
# move.sh carries a copy of roles.sql's allow list (it runs where roles.sql is not): the two must not drift.
lst() { tr '\n' ' ' < "$1" | sed -E "s/.*$2.*/\\1/" | tr -d ' '; }
for n in deny_tables allow_text; do
  expect "move.sh's copy of roles.sql's $n is the same list" "$(lst "$ROLES" "$n text\[\] := array\[([^]]*)\]")" \
    "$(lst "$MOVE" "array\[([^]]*)\] $n")"
done
ty="typcategory in ([^)]*) or ty.oid = '[^']*'::regtype"
expect "  → and the same column types (uuid included)" "$(grep -o "$ty" "$ROLES" || echo 'not in roles.sql')" \
  "$(grep -o "$ty" "$MOVE" || echo 'not in move.sh')"
expect "  → and both drop the denied tables" "1|1" \
  "$(grep -c -E "relname <> all \(deny_tables\)" "$ROLES")|$(grep -c -E "relname <> all \(rule\.deny_tables\)" "$MOVE")"

echo "definers.sql: the SECURITY DEFINER functions run as clics_definer, not as the superuser that restored them"
DEFINERS="$ROOT/deploy/vm1/db-move/definers.sql"
owners() { P clics_mentor -c "select string_agg(proname || '=' || proowner::regrole::text, ',' order by proname) from pg_proc
                              where pronamespace = 'public'::regnamespace and prosecdef"; }
expect "after the restore the superuser owns them" "audit_log_chain=postgres,get_my_role=postgres,next_pseudonym=postgres" "$(owners)"
has "refuses a SECURITY DEFINER function it does not name" "not named in definers.sql: public.next_pseudonym()" \
  "$(P clics_mentor -f "$DEFINERS" 2>&1 || true)"
expect "  → and changed nothing (one transaction)" "audit_log_chain=postgres,get_my_role=postgres,next_pseudonym=postgres" "$(owners)"
# The test's own SECURITY DEFINER function; production has only the two definers.sql names.
P clics_mentor -c "alter function public.next_pseudonym() security invoker"
RUNS=""
for _ in 1 2; do if P clics_mentor -f "$DEFINERS" >/dev/null; then RUNS="$RUNS ok"; else RUNS="$RUNS fail"; fi; done
expect "applies twice (idempotent)" " ok ok" "$RUNS"
expect "  → clics_definer owns the two" "audit_log_chain=clics_definer,get_my_role=clics_definer" "$(owners)"
expect "  → clics_definer: no login, bypasses RLS, no superuser/create/replication, no membership either way" "f|t|f|f|f|f|0" \
  "$(P postgres -c "select rolcanlogin, rolbypassrls, rolsuper, rolcreatedb, rolcreaterole, rolreplication,
                    (select count(*) from pg_auth_members m where m.roleid = r.oid or m.member = r.oid) from pg_roles r where rolname = 'clics_definer'")"
expect "get_my_role(), called as the backend calls it, reads the caller's role through RLS" "superadmin" \
  "$(P clics_mentor -c "set role service_role; set request.jwt.claims = '{\"sub\": \"00000000-0000-0000-0000-0000000000a2\"}'; select public.get_my_role()")"
CHAIN_INSERT="begin; set local role service_role; insert into public.audit_log (action, target_type) values ('after-definers', 'n');
  select a.seq || '|' || v.ok || '|' || v.checked from public.audit_log a, public.audit_log_verify() v order by a.seq desc limit 1; rollback;"
expect "an audit insert as service_role still chains onto the last row (seq 8, the walk passes)" "8|true|8" \
  "$(P clics_mentor -c "$CHAIN_INSERT" 2>&1)"
P postgres -c "alter role clics_definer nobypassrls"
expect "  → CONTROL: without BYPASSRLS the trigger cannot see the last row, so the insert does not chain" "no" \
  "$([ "$(P clics_mentor -c "$CHAIN_INSERT" 2>&1)" = "8|true|8" ] && echo yes || echo no)"
P postgres -c "alter role clics_definer bypassrls"
DF() { P clics_mentor -c "set role clics_definer; $1" 2>&1 | head -1; }
has "clics_definer cannot read professionals.email" "permission denied" "$(DF "select email from public.professionals")"
has "  → nor auth.users" "permission denied" "$(DF "select count(*) from auth.users")"
has "  → nor write audit_log" "permission denied" "$(DF "insert into public.audit_log (action) values ('x')")"
OUT="$(mvp verify 2>&1)" || true
has "verify after definers.sql passes" "VERIFY: PASS" "$OUT"
has "  → and counts its owners and grants with roles.sql's" "definers.sql's (clics_analyst, clics_backup, clics_definer)" "$OUT"
P clics_mentor -c "grant select (email) on public.professionals to clics_definer"
has "  → a grant to clics_definer that definers.sql does not make fails" \
  "grant on column public.professionals.email to clics_definer: NOT ON THE SOURCE (SELECT on the target)" "$(mvp verify 2>&1 || true)"
P clics_mentor -f "$DEFINERS" >/dev/null
expect "  → and a re-run of definers.sql takes it back" "f" \
  "$(P clics_mentor -c "select has_column_privilege('clics_definer', 'public.professionals', 'email', 'SELECT')")"
P clics_mentor -c "alter function public.next_pseudonym() owner to clics_definer"
has "  → a function definers.sql does not name, given to clics_definer, fails" \
  "owner of function public.next_pseudonym(): admin on the source, clics_definer on the target" "$(mvp verify 2>&1 || true)"
has "  → and definers.sql refuses it" "clics_definer owns function public.next_pseudonym()" "$(P clics_mentor -f "$DEFINERS" 2>&1 || true)"
P clics_mentor -c "alter function public.next_pseudonym() owner to postgres"
P postgres -c "grant clics_definer to authenticator"
has "definers.sql refuses a role that is a member of clics_definer" "clics_definer has a membership (authenticator in clics_definer)" \
  "$(P clics_mentor -f "$DEFINERS" 2>&1 || true)"
P postgres -c "revoke clics_definer from authenticator"
P clics_mentor -c "grant select (email) on public.professionals to public"
has "definers.sql refuses a column clics_definer can read through PUBLIC" "clics_definer can read public.professionals.email" \
  "$(P clics_mentor -f "$DEFINERS" 2>&1 || true)"
P clics_mentor -c "revoke select (email) on public.professionals from public"
expect "  → undone: verify passes again" "VERIFY: PASS" "$(mvp verify 2>&1 | tail -1)"
expect "move.sh's copy of definers.sql's owned list is the same list" \
  "$(tr '\n' ' ' < "$DEFINERS" | sed -E 's/.*owned text\[\] := array\[([^]]*)\].*/\1/' | grep -o "'[^']*'" | tr '\n' ' ')" \
  "$(grep -E '^DEFINER_OWNED=' "$MOVE" | grep -o "'[^']*'" | tr '\n' ' ')"
# The nightly backup of the data host, restored by the drill into a fresh database: --no-owner would leave the
# functions with the drill's superuser; the stream gives them back to clics_definer.
TCL=S target_db drill2
CLICS_DATA_PORT=$PPORT CLICS_DATA_DB=clics_mentor CLICS_DATA_USER=clics_backup bash "$MOVE" backup < /dev/null | cat > "$DIR/backup2.sql"
expect "a backup after definers.sql gives both functions back to clics_definer" "2" \
  "$(grep -c -E '^alter function public\.(get_my_role|audit_log_chain)\(\) owner to clics_definer;$' "$DIR/backup2.sql" || true)"
expect "  → and carries clics_definer's BYPASSRLS (pg_dump carries no role attributes)" "1" \
  "$(grep -c -x 'alter role clics_definer with nologin noinherit bypassrls connection limit 0;' "$DIR/backup2.sql" || true)"
has "  → and its restore drill passes, owners included" "VERIFY: PASS" \
  "$(CLICS_DATA_PORT=$SPORT CLICS_DATA_DB=drill2 bash "$MOVE" drill < "$DIR/backup2.sql" 2>&1 || true)"
rm -f "$DIR/backup2.sql"
expect "  → in the restored copy an audit insert as service_role still chains (the drill's own walk runs no insert)" "8|true|8" \
  "$(S drill2 -c "$CHAIN_INSERT" 2>&1)"
S postgres -c "alter role clics_definer nobypassrls"
expect "  → CONTROL: with the role as the stream used to make it (no BYPASSRLS), it does not" "no" \
  "$([ "$(S drill2 -c "$CHAIN_INSERT" 2>&1)" = "8|true|8" ] && echo yes || echo no)"
S postgres -c "alter role clics_definer bypassrls"
expect "  → PUBLIC cannot connect; the CLICS logins, the analyst and the backup can" "f|t|t|t" \
  "$(P postgres -c "select has_database_privilege('anon', 'clics_mentor', 'CONNECT'), has_database_privilege('authenticator', 'clics_mentor', 'CONNECT'), has_database_privilege('clics_analyst', 'clics_mentor', 'CONNECT'), has_database_privilege('clics_backup', 'clics_mentor', 'CONNECT')")"
P postgres -c "create database clics_evaluator"
has "prepare-plain-pg.sql stops on a shared cluster whose roles exist" "may be another service's logins" \
  "$(P clics_mentor -f "$ROOT/deploy/vm1/db-move/prepare-plain-pg.sql" 2>&1 || true)"
expect "  → and goes on once the operator confirms (clics.shared_roles_ok=on)" "0" \
  "$(rc env PGOPTIONS='-c clics.shared_roles_ok=on' "$PG_BIN/psql" -h 127.0.0.1 -p "$PPORT" -U postgres -d clics_mentor -v ON_ERROR_STOP=1 -X -q -f "$ROOT/deploy/vm1/db-move/prepare-plain-pg.sql")"

if [ "$FAIL" = 0 ]; then echo "ALL PASS"; else echo "FAILURES"; exit 1; fi
