-- deploy/vm1/db-move/definers.sql: the data host's SECURITY DEFINER functions run as clics_definer, a role that
-- can do what their bodies do and nothing more, not as the superuser that ran the restore (#432, ADR 0012).
--
-- Run on the data host as the move's superuser, right after roles.sql (window step 5), and again after any
-- later migration: a function a migration makes belongs to that migration's login, which on the data host
-- may be the superuser. Idempotent:
--
--   psql -X -v ON_ERROR_STOP=1 -d DBNAME -f definers.sql
--
-- Why. The restore sets no owner (pg_dump --no-owner), so the superuser that ran it owns every object, and a
-- SECURITY DEFINER function runs with its owner's rights. On Supabase these functions run as postgres, which
-- is not a superuser; on the data host they would run as one, and a superuser can read the server's files
-- and run programs. The schema pin holds their bodies to the reviewed schema at the move; a body a later
-- migration replaces is not held by it.
--
-- clics_definer may do exactly what the two bodies do:
--   get_my_role()      reads professionals.id and .role for auth.uid()      (the superadmin-write policies)
--   audit_log_chain()  reads audit_log.seq and .row_hash, and hashes with   (audit_log's BEFORE INSERT trigger)
--                      audit_log_genesis() and audit_log_row_hash()
-- It cannot log in, no role is a member of it and it is a member of none, and it owns nothing else. It
-- bypasses RLS, as their owner does on Supabase (there postgres owns both tables, and RLS does not apply to a
-- table's owner): without it get_my_role() finds no row, and the chain restarts at the genesis hash, so
-- every audit insert after the move fails. Its column grants, not RLS, are what limit it.
--
-- A SECURITY DEFINER function in public that this file does not name stops it: add the function to `owned`
-- below with the grants its body needs (by review), or make it SECURITY INVOKER. move.sh's verify keeps a
-- copy of `owned` and of the grants (it accepts them on the data host, where Supabase has none of them);
-- db-move-test.sh fails if the copies drift.

begin;
-- Every name below is schema-qualified; with pg_catalog alone on the path, the messages name each function
-- with its schema too.
set local search_path = pg_catalog;

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'clics_definer') then
    create role clics_definer;
  end if;
end $$;
alter role clics_definer with nologin nosuperuser nocreatedb nocreaterole noreplication bypassrls noinherit
  connection limit 0;

do $$
declare
  owned text[] := array['public.get_my_role()', 'public.audit_log_chain()'];
  f text;
  bad text;
begin
  -- Every function this file names must exist: a rename or a drop is a change to review here.
  foreach f in array owned || array['public.audit_log_genesis()',
      'public.audit_log_row_hash(bytea, bigint, uuid, timestamptz, uuid, text, text, text, text, uuid, jsonb)', 'auth.uid()'] loop
    if pg_catalog.to_regprocedure(f) is null then
      raise exception 'function % is missing: definers.sql names it', f;
    end if;
  end loop;

  -- Every SECURITY DEFINER function in public is one this file names.
  select string_agg(p.oid::regprocedure::text, ', ') into bad
    from pg_catalog.pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and p.oid <> all (select pg_catalog.to_regprocedure(x)::oid from unnest(owned) x)
     and not exists (select 1 from pg_catalog.pg_depend d
                      where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e');
  if bad is not null then
    raise exception 'SECURITY DEFINER function(s) not named in definers.sql: % (name each with the grants its body needs, or make it SECURITY INVOKER)', bad;
  end if;

  -- Its rights come from its own grants, never a role's: no membership either way.
  select string_agg(format('%s in %s', u.rolname, g.rolname), ', ') into bad
    from pg_catalog.pg_auth_members m
    join pg_catalog.pg_roles g on g.oid = m.roleid
    join pg_catalog.pg_roles u on u.oid = m.member
   where g.rolname = 'clics_definer' or u.rolname = 'clics_definer';
  if bad is not null then
    raise exception 'clics_definer has a membership (%): it must have none', bad;
  end if;
end $$;

-- Start from nothing on every run, so a grant given by hand does not survive a re-run.
revoke all on schema public, auth from clics_definer;
revoke all on table public.professionals, public.audit_log from clics_definer;
revoke all on function public.audit_log_genesis(),
  public.audit_log_row_hash(bytea, bigint, uuid, timestamptz, uuid, text, text, text, text, uuid, jsonb), auth.uid()
  from clics_definer;

grant usage on schema public, auth to clics_definer;
grant select (id, role) on table public.professionals to clics_definer;
grant select (seq, row_hash) on table public.audit_log to clics_definer;
grant execute on function public.audit_log_genesis(),
  public.audit_log_row_hash(bytea, bigint, uuid, timestamptz, uuid, text, text, text, text, uuid, jsonb), auth.uid()
  to clics_definer;

alter function public.get_my_role() owner to clics_definer;
alter function public.audit_log_chain() owner to clics_definer;

-- What it holds now, through any route (its grants or PUBLIC's): has_*_privilege sees them all.
do $$
declare bad text;
begin
  select string_agg(format('%I.%I', c.relnamespace::regnamespace, c.relname), ', ') into bad
    from pg_catalog.pg_class c
   where c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace) and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and pg_catalog.has_table_privilege('clics_definer', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE');
  if bad is not null then
    raise exception 'clics_definer can write to %: it must only read', bad;
  end if;

  select string_agg(format('%I.%I.%I', c.relnamespace::regnamespace, c.relname, a.attname), ', ') into bad
    from pg_catalog.pg_class c
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace) and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and pg_catalog.has_column_privilege('clics_definer', c.oid, a.attnum, 'SELECT')
     and format('%s.%s.%s', c.relnamespace::regnamespace, c.relname, a.attname)
         <> all (array['public.professionals.id', 'public.professionals.role', 'public.audit_log.seq', 'public.audit_log.row_hash']);
  if bad is not null then
    raise exception 'clics_definer can read %: it must read only professionals.id, .role, audit_log.seq and .row_hash', bad;
  end if;

  -- A SECURITY DEFINER function of another owner would run as that owner for it.
  select string_agg(p.oid::regprocedure::text, ', ') into bad
    from pg_catalog.pg_proc p
   where p.prosecdef and p.proowner <> 'clics_definer'::regrole
     and p.pronamespace not in ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     and pg_catalog.has_function_privilege('clics_definer', p.oid, 'EXECUTE');
  if bad is not null then
    raise exception 'clics_definer can execute SECURITY DEFINER function(s) of another owner: %', bad;
  end if;

  select string_agg(x, ', ') into bad from (
    select 'relation ' || c.oid::regclass::text x from pg_catalog.pg_class c where c.relowner = 'clics_definer'::regrole
    union all
    select 'function ' || p.oid::regprocedure::text from pg_catalog.pg_proc p
     where p.proowner = 'clics_definer'::regrole
       and p.oid not in ('public.get_my_role()'::regprocedure, 'public.audit_log_chain()'::regprocedure)
    union all
    select 'schema ' || n.nspname from pg_catalog.pg_namespace n where n.nspowner = 'clics_definer'::regrole
    union all
    select 'type ' || t.oid::regtype::text from pg_catalog.pg_type t where t.typowner = 'clics_definer'::regrole) o;
  if bad is not null then
    raise exception 'clics_definer owns %: it must own the two functions only', bad;
  end if;
end $$;

-- get_my_role(), called as the backend calls it (service_role), reads professionals and auth.uid() as
-- clics_definer: for a uuid no account has it returns no role, and a missing grant above is an error here.
set local role service_role;
do $$
begin
  perform pg_catalog.set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000"}', true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000000', true);
  if public.get_my_role() is not null then
    raise exception 'get_my_role() returned a role for a uuid no account has';
  end if;
end $$;
reset role;

commit;
