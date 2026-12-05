#!/bin/bash
# Exercise db/migration-profile-console.sql against a REAL, throwaway PostgreSQL (#564, #565, ADR 0007). Nothing
# here touches any shared database.
#
#   scripts/db/profile-console-test.sh            # needs initdb/pg_ctl/psql on PATH (or PG_BIN)
#
# Builds Supabase-shaped stand-ins whose default ACLs GRANT every new table to anon and authenticated, so it is the
# migration's own revoke that closes profile_photos, and a professionals table in its post-migration-postgrest-closed
# state (no client grant). Applies the migration twice, then asserts: the column and the table exist; anon and
# authenticated hold no privilege on profile_photos or on professionals.display_name (has_table_privilege,
# information_schema.role_table_grants, information_schema.column_privileges); RLS is on; service_role reads and
# writes; the mime check refuses an unknown type; deleting the account cascades to its photo; and the migration
# adds no column but professionals.display_name and the four profile_photos columns.
set -euo pipefail
export LC_ALL=C LANG=C
export PGOPTIONS="-c client_min_messages=warning"

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="${MIG:-$ROOT/db/migration-profile-console.sql}"   # MIG=<file> runs the same checks on another copy
PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl || echo /opt/homebrew/opt/postgresql@17/bin/pg_ctl)")}"
DIR="$(mktemp -d "${TMPDIR:-/tmp}/profile-console.XXXXXX")"
trap '"$PG_BIN/pg_ctl" -D "$DIR/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT

"$PG_BIN/initdb" -D "$DIR/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
# TCP only: a socket path under a long TMPDIR exceeds the 103-byte Unix-socket limit on macOS. The first free port
# from PORT (default 55481) up.
START="${PORT:-55481}"
PORT=""
for p in $(seq "$START" $((START + 20))); do
  if "$PG_BIN/pg_ctl" -D "$DIR/data" -o "-p $p -c unix_socket_directories='' -c listen_addresses=127.0.0.1" \
       -l "$DIR/log" -w start >/dev/null 2>&1; then PORT="$p"; break; fi
done
[ -n "$PORT" ] || { echo "could not start PostgreSQL on ports $START..$((START + 20))"; cat "$DIR/log"; exit 1; }
echo "postgres $("$PG_BIN/postgres" --version | awk '{print $3}') on 127.0.0.1:$PORT"

P() { "$PG_BIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -d t -v ON_ERROR_STOP=1 -X -q -At -P pager=off "$@"; }
"$PG_BIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -X -q -c "create database t;"

FAIL=0
expect() { # expect <label> <want> <got>
  if [ "$2" == "$3" ]; then echo "  ok   $1"; else echo "  FAIL $1: want [$2] got [$3]"; FAIL=1; fi
}
denied() { # denied <sql> → "denied <kind>" for a privilege refusal, else "ok" or the error's SQLSTATE
  local out
  if out="$(P -v VERBOSITY=verbose -c "$1" 2>&1)"; then echo ok
  elif echo "$out" | grep -q '^ERROR: *42501: permission denied for'; then
    echo "denied $(echo "$out" | sed -n 's/^ERROR: *42501: permission denied for \([a-z]*\).*/\1/p' | head -1)"
  else echo "$out" | sed -n 's/^ERROR: *\([0-9A-Z]\{5\}\):.*/\1/p' | head -1; fi
}

A='00000000-0000-0000-0000-0000000000a1'
B='00000000-0000-0000-0000-0000000000a2'

P <<SQL
create role anon; create role authenticated; create role service_role bypassrls;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase's defaults: every new table arrives granted to the client roles. The migration must close its own.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

create table public.professionals (id uuid primary key, role text not null, full_name_th text, full_name_en text);
alter table public.professionals enable row level security;
-- The post-migration-postgrest-closed state: no client privilege on professionals at all.
revoke all on public.professionals from public, anon, authenticated;
insert into public.professionals (id, role, full_name_th, full_name_en)
  values ('$A', 'physician', 'สมชาย ใจดี', 'Somchai Jaidee'), ('$B', 'physician', 'สมหญิง รักดี', 'Somying Rakdee');
SQL

snapshot() { # every grant and every column in public, to show the migration adds only what it says
  P -c "select string_agg(table_name || '.' || column_name, ',' order by table_name, column_name)
          from information_schema.columns where table_schema = 'public'"
}
expect "control: a table created here arrives granted to anon (the defaults are Supabase's)" "t" \
  "$(P -c "create table public.control_t (id int); select has_table_privilege('anon', 'public.control_t', 'SELECT'); drop table public.control_t;" | tail -1)"
BEFORE_COLS="$(snapshot)"

echo "migration"
RUNS=""
for n in 1 2; do if P -f "$MIG" >/dev/null; then RUNS="$RUNS ok"; else RUNS="$RUNS fail"; fi; done
expect "applies twice (idempotent)" " ok ok" "$RUNS"
WANT_COLS="$(printf '%s\n' $(echo "$BEFORE_COLS" | tr ',' ' ') professionals.display_name profile_photos.bytes profile_photos.id \
  profile_photos.mime profile_photos.updated_at | sort | paste -sd, -)"
expect "adds exactly professionals.display_name and the four profile_photos columns" "$WANT_COLS" "$(snapshot)"
expect "display_name is a nullable text column" "text|YES" \
  "$(P -c "select data_type, is_nullable from information_schema.columns where table_name = 'professionals' and column_name = 'display_name'")"
expect "the registered names are untouched" "สมชาย ใจดี|Somchai Jaidee|" \
  "$(P -c "select full_name_th, full_name_en, coalesce(display_name, '') from public.professionals where id = '$A'")"
expect "profile_photos has RLS on and no policy" "t|0" \
  "$(P -c "select c.relrowsecurity, (select count(*) from pg_policy where polrelid = c.oid) from pg_class c where c.oid = 'public.profile_photos'::regclass")"
expect "its key is the account id, referencing professionals ON DELETE CASCADE" "id|id|professionals|c" \
  "$(P -c "select (select string_agg(attname, ',') from pg_attribute a join pg_index i on i.indrelid = a.attrelid and a.attnum = any(i.indkey)
                    where i.indrelid = 'public.profile_photos'::regclass and i.indisprimary),
                  (select attname from pg_attribute where attrelid = c.conrelid and attnum = c.conkey[1]),
                  c.confrelid::regclass, c.confdeltype
             from pg_constraint c where c.conrelid = 'public.profile_photos'::regclass and c.contype = 'f'")"

echo "grant query: anon and authenticated (expect no rows, all f)"
P -c "select 'role_table_grants', grantee, table_name, privilege_type from information_schema.role_table_grants
        where table_schema = 'public' and table_name in ('profile_photos', 'professionals') and grantee in ('anon', 'authenticated', 'PUBLIC')
      union all
      select 'column_privileges', grantee, table_name || '.' || column_name, privilege_type from information_schema.column_privileges
        where table_schema = 'public' and (table_name = 'profile_photos' or (table_name = 'professionals' and column_name = 'display_name'))
          and grantee in ('anon', 'authenticated', 'PUBLIC')" | sed 's/^/    /'
P -c "select r, t, has_table_privilege(r, t, 'SELECT'), has_table_privilege(r, t, 'INSERT'), has_table_privilege(r, t, 'UPDATE'),
             has_table_privilege(r, t, 'DELETE')
        from unnest(array['anon', 'authenticated']) r, unnest(array['public.profile_photos', 'public.professionals']) t order by r, t" \
  | sed 's/^/    has_table_privilege /'
P -c "select r, has_column_privilege(r, 'public.professionals', 'display_name', 'SELECT'), has_column_privilege(r, 'public.professionals', 'display_name', 'UPDATE')
        from unnest(array['anon', 'authenticated']) r order by r" | sed 's/^/    has_column_privilege display_name /'
expect "no table or column grant to anon, authenticated or PUBLIC" "0" \
  "$(P -c "select (select count(*) from information_schema.role_table_grants
                    where table_schema = 'public' and table_name in ('profile_photos', 'professionals') and grantee in ('anon', 'authenticated', 'PUBLIC'))
               + (select count(*) from information_schema.column_privileges
                    where table_schema = 'public' and (table_name = 'profile_photos' or (table_name = 'professionals' and column_name = 'display_name'))
                      and grantee in ('anon', 'authenticated', 'PUBLIC'))")"
expect "has_table_privilege false for every client role and privilege" "0" \
  "$(P -c "select count(*) from unnest(array['anon', 'authenticated']) r, unnest(array['public.profile_photos', 'public.professionals']) t,
             unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p where has_table_privilege(r, t, p)")"
expect "has_column_privilege false on display_name" "0" \
  "$(P -c "select count(*) from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p
            where has_column_privilege(r, 'public.professionals', 'display_name', p)")"
for who in anon authenticated; do
  expect "$who SELECT profile_photos" "denied table" "$(denied "set role $who; select bytes from public.profile_photos")"
  expect "$who INSERT profile_photos" "denied table" \
    "$(denied "set role $who; insert into public.profile_photos (id, mime, bytes) values ('$A', 'image/png', '\\x00')")"
  expect "$who SELECT professionals.display_name" "denied table" "$(denied "set role $who; select display_name from public.professionals")"
  expect "$who UPDATE professionals.display_name" "denied table" "$(denied "set role $who; update public.professionals set display_name = 'x'")"
done

echo "service_role"
expect "upserts a photo" "ok" "$(denied "set role service_role;
  insert into public.profile_photos (id, mime, bytes) values ('$A', 'image/png', '\\x89504e47')
  on conflict (id) do update set mime = excluded.mime, bytes = excluded.bytes, updated_at = now()")"
expect "reads it back" "image/png|\\x89504e47" "$(P -c "set role service_role; select mime, bytes from public.profile_photos where id = '$A'" | tail -1)"
# PostgREST encodes a row with to_json: bytea crosses as the "\x…" hex string lib/profile.js byteaFromHex reads.
expect "crosses JSON as \\x hex" '"\\x89504e47"' "$(P -c "select to_json(bytes) from public.profile_photos where id = '$A'")"
expect "updated_at defaults to now" "t" "$(P -c "select updated_at > now() - interval '1 minute' from public.profile_photos where id = '$A'")"
expect "sets a display name" "ok" "$(denied "set role service_role; update public.professionals set display_name = 'หมอนก' where id = '$A'")"
expect "an unknown mime is refused by the check" "23514" \
  "$(denied "set role service_role; insert into public.profile_photos (id, mime, bytes) values ('$B', 'image/gif', '\\x47494638')")"
expect "a photo needs an account" "23503" \
  "$(denied "set role service_role; insert into public.profile_photos (id, mime, bytes) values ('00000000-0000-0000-0000-0000000000ff', 'image/png', '\\x00')")"
expect "one photo per account (the key)" "23505" \
  "$(denied "set role service_role; insert into public.profile_photos (id, mime, bytes) values ('$A', 'image/jpeg', '\\xffd8ff')")"

echo "erase"
P -c "insert into public.profile_photos (id, mime, bytes) values ('$B', 'image/jpeg', '\\xffd8ff')"
P -c "delete from public.professionals where id = '$B'"
expect "deleting the account cascades to its photo" "1|0" \
  "$(P -c "select count(*), count(*) filter (where id = '$B') from public.profile_photos")"
expect "a re-run keeps the data" "หมอนก|1" \
  "$(P -f "$MIG" >/dev/null && P -c "select (select display_name from public.professionals where id = '$A'), (select count(*) from public.profile_photos)")"

if [ "$FAIL" = 0 ]; then echo "ALL PASS"; else echo "FAILURES"; exit 1; fi
