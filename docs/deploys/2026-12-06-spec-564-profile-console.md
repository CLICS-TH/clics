# Deploy record: profile console (spec #564, ticket #567), 2026-12-06

The profile console (display name, profile photo, usage ring) is live on production: the Supabase database,
the Railway backend and both Vercel front-ends. Every gate below passed. The owner approved each production
write in the session before it ran (migration, backend, front-ends).

## What was deployed

- **Commit:** master `995c037a` ("Portal profile console, usage ring, rail avatar and Edit profile; dashboard
  profile menu (#566) (#571)"). CI on it: all seven jobs `success` (fast-checks, test (backend), rimpl,
  audit-dashboard, responsive, manuals + portal-browser, deploy-vm1).
- **#564's PRs:** #568 (ticket #565, backend + migration + ADR 0017, `38d387f4`) and #571 (ticket #566, Portal +
  dashboard, `995c037a`).
- **Merged PRs it also carries:**
  - Backend: none. The only `backend/` commit after the previous backend deploy (`d8389775`, 2026-12-05 15:36) is
    #568.
  - Portal: none. The previous Portal build (`physician-1anhz3qqe`) came from an overlay on `d8389775`, which
    already holds #563. After `d8389775`, only #571 touches `physician-ui/`.
  - RIMPL only: #570 and #573 (Thai reply and citation in the first call) change `rimpl/`, docs and scripts, not
    `backend/` or `physician-ui/`. RIMPL was not deployed (out of scope); whether it already runs them is not
    checked here.

## 1. Migration (`db/migration-profile-console.sql`)

Before: production had neither the column nor the table (read 2026-12-06, `count` 0 and 0).

Applied once, through the Supabase MCP (`execute_sql`, project `rgwnnexokstctugwtwub`), as one transaction:
the file's statements verbatim, with its comment lines removed (file sha256 at `995c037a`:
`f06e81321ccb1fab6cdf26c02319d52d16a7cb870c6b150ea0c7c2e2bc43f57b`). This PR changes only the header comment.

Gate queries (`docs/deployment.md`, "Profile console"), output at 2026-12-06 02:42 UTC:

| Gate | Result |
|---|---|
| `professionals.display_name` exists | `display_name` |
| `to_regclass('public.profile_photos')` | `profile_photos` |
| grants to `anon`, `authenticated`, `PUBLIC` on `profile_photos` (must be none) | none |
| RLS on `profile_photos` | `true`, 0 policies |
| `service_role` select, insert, update, delete | `true` |
| rows in `profile_photos` | 0 |

## 2. Backend (Railway)

From a `git archive 995c037a backend` scratch tree:

```bash
railway up . --path-as-root --project 5563b68b-cad2-4599-a042-6c1d220a8d87 --environment production --service backend --ci
```

- New deployment `abec3fb7-3133-4a01-9e71-6ff73dc54d2e`, `SUCCESS`, 2026-12-06 09:42 +07:00. Image digest
  `sha256:c39a2e206940191fd3012883f0281de81dd1c3d2dc4641d286f7c1d0717d9520`.
- **Roll back to:** `a80f62b7-886e-4b88-9e54-7ee6f0268aa0` (2026-12-05 15:36, now `REMOVED`). That old code
  ignores the new column and table, so the migration can stay.
- `/health/deep`: `"status":"ok","service":"backend"`. It has no commit field. The commit is tied to the
  deployment id above, and to the routes below, which only `38d387f4` and later have.

Signed-out probes on `https://backend-production-c12e4.up.railway.app` (before the deploy, the four new routes
answered 404):

| Route | Status |
|---|---|
| `GET /auth/me` | 401 |
| `PATCH /auth/me/profile` | 401 |
| `PUT /auth/me/avatar` | 401 |
| `GET /auth/me/avatar` | 401 |
| `DELETE /auth/me/avatar` | 401 |

CORS preflight for `PATCH /auth/me/profile` from `https://physician-ui.vercel.app`: `allow-methods
GET,POST,PUT,PATCH,DELETE,OPTIONS`, `allow-origin https://physician-ui.vercel.app`.

## 3. Front-ends (Vercel, pre-cutover overlay)

Master's front-ends are the vm1 one-origin app (#429), which cannot sign in on Vercel. The scratch tree was
`git worktree add --detach 995c037a` plus a cherry-pick of the local-only overlay commit `7d616b3e` (the one the
2026-12-05 deploy used, which was never pushed). It applied with no conflict. The overlay changes these 17 files and
nothing else (`git diff --name-only 995c037a HEAD`):

- Dashboard: `app/login/page.tsx` (reads `?token=`, stores it before `/auth/me`), `lib/base-path.ts`
  (`BASE_PATH = ''`), `lib/portal.ts` (default `https://physician-ui.vercel.app`), `next.config.ts` (no basePath,
  standalone or images), `vercel.json` deleted.
- Portal: `js/config.js` (Railway API URL, the Vercel dashboard URL, `CLICS_BOOTH_FEEDBACK = true` kept),
  `js/shell.js` (auditor link carries `?token=`), `booth-feedback.html` (CSP adds the Railway host),
  `privacy.html` (processor Railway), `vercel.json` (no redirect to vm1), and `booth-sw.js`, `js/api.js`,
  `js/forward.js`, `js/google-config.js`, `js/invite.js`, `js/oauth-callback.js`, `login.html` (the pre-#429
  cross-origin forms of each).

None of #566's new code needed a further overlay change. The photo is fetched from `${BASE}/auth/me/avatar`
(the Railway URL in both apps), and the Portal's CSP sets no `img-src`, so the blob URL loads.

### Portal

`vercel --prod --yes` in `physician-ui/`. It ran twice by mistake, from the same tree a few seconds apart:
`physician-ocye9e0nu` and then `physician-r3sy05pyt` (`dpl_9nHWs7LGR36gmw24KeeWV3gsC8ke`, aliased to
`physician-ui.vercel.app`). **Roll back to:** `physician-1anhz3qqe`.
Only from the overlay tree, which undoes #429's redirect to `https://clics.ccme.or.th` as a pre-#429 ref would; after the vm1 cutover the front ends deploy to vm1 only.

- **Hash check:** every file under the tree's `physician-ui/public/` (152) was fetched from
  `https://physician-ui.vercel.app` by its clean URL and compared by sha256: **152 match, 0 mismatch**. That covers
  `js/shell.js`, `js/profile-edit.js`, `js/usage.js`, `css/shell.css` and `js/api.js`.
- **Signed-out pages** (headless Chromium, `clics_lang` set before load):

  | Page | Thai | English |
  |---|---|---|
  | `/` | 200, `lang=th`, 0 console errors | 200, `lang=en`, 0 errors |
  | `/login` | 200, `lang=th`, 0 errors | 200, `lang=en`, 0 errors |
  | `/forgot` | 200, `lang=th`, 0 errors | 200, `lang=en`, 0 errors |
  | `/privacy` | 200, heading "ความเป็นส่วนตัวของข้อมูล" | 200, heading "Privacy" |
  | `/manual` | 200, heading "คู่มือแพทย์ผู้ใช้งาน" | 200, visible heading "Physician user manual" |

- Signed-out `/dashboard` ends at `/login`.

### Dashboard

`vercel --prod --yes` in `audit-dashboard/`: `audit-dashboard-am6196s8v` (`dpl_AiPDrG2UM1wwHVNQUEQwDRw5FNTv`),
aliased to `audit-dashboard-rouge.vercel.app`. **Roll back to:** `audit-dashboard-jr00cn6cv`.
Only from the overlay tree, which undoes #429's redirect to `https://clics.ccme.or.th` as a pre-#429 ref would; after the vm1 cutover the front ends deploy to vm1 only.

- The chunks loaded by `/login` and `/home` (15) contain the Railway host (1), `/auth/me/avatar` (1, the profile
  menu's photo fetch, `lib/api.ts` `fetchAvatar`) and `physician-ui.vercel.app` (1). None contains
  `clics.ccme.or.th`.
- **Token handoff, signed out:** `/login?token=probe-not-a-session` sent `GET /auth/me` to Railway with
  `Authorization: Bearer probe-not-a-session`, got 401, and ended at `https://physician-ui.vercel.app/login`. So the
  page reads the Portal's URL token. `/login` with no token and no session also ends at the Portal's `/login`.

## Owed

- **To the owner, signed in on production:** open the profile console, save a display name, upload a photo and
  remove it, and check that the dashboard's profile menu shows the name and photo. No agent enters a password, and
  the prod demo passwords are rotated.
- **To the on-prem database move (#423, #432):** `professionals.display_name` and `public.profile_photos` are not
  yet in the schema artefact. `deploy/vm1/db-move/roles.sql` `deny_tables` does not list `profile_photos`.
- **To the owner before participant 1:** the Privacy page's line on the profile photo.
- **vm1:** it gets the migration and this code at its next deploy (`deploy/vm1/deploy.sh`), migration first.
