-- Profile console (#564, ticket #565): a physician's display name and profile photo.
--
-- Apply this BEFORE the backend deploy: the backend's GET /auth/me reads profile_photos on every call, and
-- PATCH /auth/me/profile writes professionals.display_name. Additive only. Idempotent.
-- Applied to production on 2026-12-06 by the deploy ticket (#567); docs/deploys/2026-12-06-spec-564-profile-console.md.
--
-- display_name is the name the Portal shows its owner. It is NOT the registered name: full_name_th / full_name_en stay
-- the legal names the licence check, the payout export and the purge confirmation read. The display name never
-- reaches the AI (ADR 0017), an auditor, or an admin screen built for it.
--
-- profile_photos holds the photo outside the account row, because verifyJwt reads that row whole on every request.
-- Its primary key is the account id itself (a 1:1 extension of professionals), named `id` so the erase procedure
-- (backend/src/services/retention.js) counts and deletes it like every other identity table. Deleting the account
-- (the superadmin purge deletes the auth user, which cascades to professionals) deletes the photo.
--
-- Erased by the retention procedure: display_name is nulled, the photo row deleted.
-- Owed to the on-prem database move's schema artefact (#423, #432): the new column and the new table.
-- Tested against a throwaway PostgreSQL by scripts/db/profile-console-test.sh.

alter table public.professionals add column if not exists display_name text;

comment on column public.professionals.display_name is
  'The name the physician chose for the Portal to show them (1-60 code points, trimmed, no control characters; '
  'checked by the backend). Null = show the registered name. Never sent to the AI (ADR 0017); erased by retention.';

create table if not exists public.profile_photos (
  id uuid primary key references public.professionals(id) on delete cascade,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes bytea not null,
  updated_at timestamptz not null default now()
);

-- DENY-ALL (RLS on, no policy; ADR 0007): only the backend's service role reads or writes a photo.
alter table public.profile_photos enable row level security;
revoke all on public.profile_photos from public, anon, authenticated;

comment on table public.profile_photos is
  'A physician''s own profile photo (#564): mime detected from the bytes, at most 200 KB and 512 px a side, no EXIF '
  '(checked by the backend). Owner-only: no auditor or admin route returns it. Deleted with the account and by the '
  'retention procedure.';
