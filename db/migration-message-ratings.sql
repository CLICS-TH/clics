-- db/migration-message-ratings.sql
-- Reply rating (#545, #547): a physician's thumbs up or thumbs down on an AI reply.
--
-- WHAT.
--   public.message_ratings: one row per (assistant message, physician), rating 'up' or 'down', with created and
--   updated times. The backend writes it through PUT / DELETE /ples/:id/messages/:messageId/rating (only the
--   physician who owns the PLE, only on an assistant message of that PLE) and reads it back for GET /ples/:id,
--   for the calling physician only. A rating is not part of the transcript: the evaluator's transcript builder,
--   /end, the auditor routes, the admin routes and the exports never read this table. A message deleted (with
--   its PLE) takes its ratings with it.
--
-- ORDER: CODE FIRST IS SAFE. Before this is applied the backend's GET /ples/:id reads every rating as null and
-- logs the missing table (throttled); PUT and DELETE answer 500 until it is applied. Applied to production
-- 2026-12-05 by the deploy ticket (#552); scaletest was paused and was skipped. Prerequisites: public.messages,
-- public.professionals.
--
-- GRANTS (ADR 0007): RLS on with no policy, and nothing for the PostgREST client roles; only the backend's
-- service role reaches the table.
--
-- Safe to re-run (idempotent): CREATE ... IF NOT EXISTS, and the revoke / grant / comment converge.
-- Checked against a throwaway PostgreSQL by scripts/db/message-ratings-test.sh (CI job message-ratings).
-- ===========================================================================

begin;

create table if not exists public.message_ratings (
  message_id   uuid not null references public.messages(id) on delete cascade,
  physician_id uuid not null references public.professionals(id) on delete cascade,
  rating       text not null check (rating in ('up', 'down')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (message_id, physician_id)
);

-- DENY-ALL (RLS on, no policy): only the backend's service role reaches the table.
alter table public.message_ratings enable row level security;
revoke all on table public.message_ratings from public, anon, authenticated;
grant select, insert, update, delete on table public.message_ratings to service_role;

comment on table public.message_ratings is
  'Reply rating (#547): one physician''s up/down on one assistant message. Not part of the transcript; read only '
  'by GET /ples/:id for the physician who gave it.';

commit;
