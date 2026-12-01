#!/bin/bash
# Exercise db/migration-message-ratings.sql against a REAL, throwaway PostgreSQL: backend/tests/message-rating.test.js
# plays message_ratings with the shared supabase double; this checks the SQL itself. Nothing here touches any shared
# database.
#
#   scripts/db/message-ratings-test.sh            # needs initdb/pg_ctl/psql on PATH (or PG_BIN)
#
# Loads stand-in Supabase roles (with Supabase's default grants to anon and authenticated) and minimal professionals /
# ples / messages, applies the migration twice, and asserts: exactly its columns, the (message_id, physician_id) key,
# RLS on and no policy; the CHECK refuses any rating but up / down; an upsert replaces the rating; deleting the message
# removes its ratings; anon and authenticated can neither read nor write it, and service_role can upsert and delete;
# db/schema.sql declares the same table.
set -euo pipefail
export LC_ALL=C LANG=C
export PGOPTIONS="-c client_min_messages=warning"

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$ROOT/db/migration-message-ratings.sql"
PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl || echo /opt/homebrew/opt/postgresql@17/bin/pg_ctl)")}"
DIR="$(mktemp -d "${TMPDIR:-/tmp}/message-ratings.XXXXXX")"
trap '"$PG_BIN/pg_ctl" -D "$DIR/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT

"$PG_BIN/initdb" -D "$DIR/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
# TCP only: a socket path under a long TMPDIR exceeds the 103-byte Unix-socket limit on macOS. The first
# free port from PORT (default 55521) up: a port in use makes the postmaster exit, and we try the next.
START="${PORT:-55521}"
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
sqlstate() { # sqlstate <sql> → the SQLSTATE it raised, or "ok"
  local out
  if out="$(P -v VERBOSITY=verbose -c "$1" 2>&1)"; then echo ok; else
    echo "$out" | sed -n 's/^ERROR: *\([0-9A-Z]\{5\}\):.*/\1/p' | head -1; fi
}

# Supabase-shaped stand-ins: the three API roles (service_role bypasses RLS, as on Supabase), each granted every new
# object by default, as Supabase does until migration-postgrest-closed.sql; and the three tables the key points at.
P <<'SQL'
create role anon; create role authenticated; create role service_role bypassrls;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
grant usage on schema public to service_role, anon, authenticated;
create table public.professionals (id uuid primary key);
create table public.ples (id uuid primary key, physician_id uuid not null references public.professionals(id));
create table public.messages (id uuid primary key, ple_id uuid not null references public.ples(id) on delete cascade,
  role text not null check (role in ('physician', 'assistant')), content text not null);
insert into public.professionals values ('00000000-0000-4000-8000-0000000000d1'), ('00000000-0000-4000-8000-0000000000d2');
insert into public.ples values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1');
insert into public.messages values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000e1', 'assistant', 'reply one'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000e1', 'assistant', 'reply two');
SQL

M1="'00000000-0000-4000-8000-0000000000a1'"
M2="'00000000-0000-4000-8000-0000000000a2'"
D1="'00000000-0000-4000-8000-0000000000d1'"
D2="'00000000-0000-4000-8000-0000000000d2'"
SR() { echo "set role service_role; $1"; }
UPSERT() { # UPSERT <message> <physician> <rating> → the backend's write (PostgREST upsert on the key)
  echo "$(SR "insert into message_ratings (message_id, physician_id, rating, updated_at) values ($1, $2, '$3', now())
    on conflict (message_id, physician_id) do update set rating = excluded.rating, updated_at = excluded.updated_at")"
}
ROWS() { P -c "select count(*) from message_ratings"; }

echo "migration"
RUNS=""
for _ in 1 2; do
  if P -f "$MIG" >/dev/null; then RUNS="$RUNS ok"; else RUNS="$RUNS fail"; fi
done
expect "applied twice" " ok ok" "$RUNS"
expect "exactly its columns" "created_at,message_id,physician_id,rating,updated_at" \
  "$(P -c "select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_name = 'message_ratings'")"
expect "the key is (message_id, physician_id)" "message_id,physician_id" \
  "$(P -c "select string_agg(a.attname, ',' order by k.n) from pg_constraint c cross join lateral unnest(c.conkey) with ordinality k(attnum, n)
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum where c.conrelid = 'message_ratings'::regclass and c.contype = 'p'")"
expect "the times are not null and default to now()" "created_at|NO|now()
updated_at|NO|now()" \
  "$(P -c "select column_name, is_nullable, column_default from information_schema.columns where table_name = 'message_ratings' and column_name like '%_at' order by 1")"
expect "RLS on, no policy" "t|0" \
  "$(P -c "select relrowsecurity, (select count(*) from pg_policies where tablename = 'message_ratings') from pg_class where relname = 'message_ratings'")"

echo "ratings"
expect "up is kept" "ok" "$(sqlstate "$(UPSERT "$M1" "$D1" up)")"
expect "down is kept" "ok" "$(sqlstate "$(UPSERT "$M2" "$D1" down)")"
expect "'meh' is refused" "23514" "$(sqlstate "$(UPSERT "$M1" "$D2" meh)")"
expect "an empty rating is refused" "23514" "$(sqlstate "$(UPSERT "$M1" "$D2" "")")"
expect "a null rating is refused" "23502" \
  "$(sqlstate "$(SR "insert into message_ratings (message_id, physician_id, rating) values ($M1, $D2, null)")")"
expect "a message that does not exist is refused" "23503" \
  "$(sqlstate "$(UPSERT "'00000000-0000-4000-8000-0000000000ff'" "$D1" up)")"
P -c "update message_ratings set created_at = now() - interval '1 day', updated_at = now() - interval '1 day' where message_id = $M1"
expect "a second write replaces the rating" "ok" "$(sqlstate "$(UPSERT "$M1" "$D1" down)")"
expect "  → one row for (message, physician), now down, created kept, updated moved" "1|down|t|t" \
  "$(P -c "select count(*), max(rating), bool_and(created_at < now() - interval '1 hour'), bool_and(updated_at > now() - interval '1 hour')
    from message_ratings where message_id = $M1 and physician_id = $D1")"
expect "service_role can delete a rating" "ok" "$(sqlstate "$(SR "delete from message_ratings where message_id = $M2 and physician_id = $D1")")"
expect "  → one row left" "1" "$(ROWS)"
P -c "delete from messages where id = $M1"
expect "deleting the message removes its ratings" "0" "$(ROWS)"
P -c "insert into messages values ($M1, '00000000-0000-4000-8000-0000000000e1', 'assistant', 'reply one')"
P -c "$(UPSERT "$M1" "$D1" up)" >/dev/null
P -c "delete from ples where id = '00000000-0000-4000-8000-0000000000e1'"
expect "deleting the PLE (cascading to its messages) removes them too" "0" "$(ROWS)"

echo "privileges"
P -c "insert into ples values ('00000000-0000-4000-8000-0000000000e1', $D1); insert into messages values ($M1, '00000000-0000-4000-8000-0000000000e1', 'assistant', 'reply one')"
P -c "$(UPSERT "$M1" "$D1" up)" >/dev/null
for role in anon authenticated; do
  expect "$role cannot read message_ratings" "42501" "$(sqlstate "set role $role; select count(*) from message_ratings")"
  expect "$role cannot write message_ratings" "42501" \
    "$(sqlstate "set role $role; insert into message_ratings (message_id, physician_id, rating) values ($M1, $D2, 'up')")"
  expect "$role cannot change a rating" "42501" "$(sqlstate "set role $role; update message_ratings set rating = 'down'")"
  expect "$role cannot delete a rating" "42501" "$(sqlstate "set role $role; delete from message_ratings")"
done
expect "service_role can read it" "ok" "$(sqlstate "$(SR "select count(*) from message_ratings")")"
expect "service_role can upsert" "ok" "$(sqlstate "$(UPSERT "$M1" "$D1" down)")"
expect "  → still one row, down" "1|down" "$(P -c "select count(*), max(rating) from message_ratings")"

echo "db/schema.sql"
SCHEMA_DEF="$(awk '/^create table public.message_ratings \(/{f=1} f{print} f&&/^\);/{exit}' "$ROOT/db/schema.sql" | tr -s ' ')"
MIG_DEF="$(awk '/^create table if not exists public.message_ratings \(/{f=1} f{print} f&&/^\);/{exit}' "$MIG" | sed 's/ if not exists//' | tr -s ' ')"
expect "declares the same table as the migration" "$MIG_DEF" "$SCHEMA_DEF"
expect "enables RLS on it" "1" "$(grep -c '^alter table public.message_ratings enable row level security;' "$ROOT/db/schema.sql")"

if [ "$FAIL" = 0 ]; then echo "ALL PASS"; else echo "FAILURES"; exit 1; fi
