# physician-ui — physician portal

The patient-facing portal and the **single login point for everyone** (physicians use it directly;
admins/auditors/superadmins sign in here and are handed to the dashboard via `/login?token=`). Static
HTML/CSS/JS, **phone-first**, Thai or English one language at a time, **no build step**. Served on **Vercel**
(`vercel.json`: `outputDirectory: public`, `cleanUrls: true`); locally via `serve` on port **3000**.

## Run

```bash
npm install
npm run dev      # npx serve public -l 3000 --cors
```

No `.env` — `public/js/config.js` auto-targets `localhost:3001` (backend) / `localhost:3002` (dashboard)
when on localhost, and the prod URLs otherwise.

## Pages (`public/*.html`)

`login.html` (sign-in, served at `/login`) · `index.html` (public Landing page; signed-in visitors are forwarded by `js/forward.js`; keeps the
[ADR 0003](../docs/adr/0003-portal-root-keeps-auth-rescue.md) head scripts) ·
`dashboard.html` (the start screen: greeting, chief-complaint box, example frames, consent dialog and the
server's refusals) · `ple-new.html` (a redirect to `/dashboard`, kept for old links) · `ple-chat.html` (chat) · `ple-result.html` (PIS-7 result) ·
`lpdp.html` (longitudinal trend) · `guest-chat.html` (anonymous trial) · `invite.html` (accept invite) ·
`forgot.html` / `reset.html` (password reset).

## JS modules (`public/js/`)

- **Shared infra:** `config.js` (runtime URLs), `api.js` (fetch wrapper), `auth.js` (token/role guard),
  `boot.js` (theme + viewport toggles), `labels.js` (`cssVar` + shared status labels), `lang.js` (`window.clicsLang`: the interface language),
  `supabase-client.js`. **`icons.js`** (`icon(name, size)` → inline-SVG line icons) and **`ui.js`**
  (`toast()` / `confirmModal()`) are the shared design-system primitives — added in the 2026-06 design
  audit; prefer them over native `alert`/`confirm` and emoji.
- **Sidebar shell:** `shell.js` + `css/shell.css` draw the left sidebar on every signed-in page (new PLE,
  search, history by folder, and the profile button with avatar, shown name and usage ring; the collapsed
  rail keeps an avatar button). The button opens the profile console: email, profile header, Edit profile
  (`profile-edit.js`, loaded on demand), the section links, theme, layout view, language, usage, Link Google,
  the auditor-role request and sign out.
  A page opts in with the head snippet that sets `html[data-shell]`, the `shell.css` link and one
  `<main id="main">`; no signed-in page has its own `<nav>`.
- **Shared Portal copy:** `portal-copy.js` (`window.portalCopy`: `bi()`, which is `clicsLang.pair()`, the refusal lines the start screen
  and the chat share, `readRefusal()`), loaded after `ui.js` on every signed-in page. Portal only: Booth
  does not load it, and `ui.js` stays free of Portal copy.
- **Live reply:** `live-reply.js` (`window.liveReply`), the streamed-reply bubble and its thinking and
  refining lines, shared by `ple-chat.js` and `guest-chat.js`.
- **Per-page logic:** `dashboard.js`, `ple-chat.js`, `guest-chat.js`, `invite.js`, `reset.js`,
  `forgot.js`, `oauth-callback.js`.

## Conventions

- **The `<head>` is intentionally duplicated** across pages (no-FOUC theme snippet + the `/css/fonts.css` link).
  With no build there's no include mechanism, and the boot snippet must be inline to run before first
  paint. When you add a page, copy the `<head>` from an existing one.
- **Design tokens** live in `public/css/main.css` as CSS custom properties (cream canvas, coral
  `--coral-active` for CTAs, etc.). Full system: [../DESIGN.md](../DESIGN.md).
- **One language at a time** (every page but Booth; Thai by default, the choice stored under `clics_lang`,
  which the audit-dashboard also reads). `js/lang.js` loads synchronously in `<head>` and sets `<html lang>`;
  one rule in `css/main.css` hides the other language. To add a label:
  - in markup, write the pair `<span data-lang="th">…</span><span data-lang="en">…</span>`;
  - in a script, `clicsLang.pair(th, en)` (HTML, for static copy only); `clicsLang.pick(th, en)` only for text
    that cannot be a pair and is set again each time (a toast, `confirm()`);
  - for an attribute, give both values and `lang.js` writes the current one: `data-label-th/-en` (aria-label),
    `data-placeholder-th/-en`, `data-alt-th/-en`, `data-title-th/-en` (on `<html>`: the tab title);
  - stored data (a PLE title, a message, a name) is shown as stored inside `data-content`, never translated;
  - a line of protected text (consent, Privacy, acceptability survey, reflection questions) carries
    `data-protected="<line id>"` on each language's span, and `physician-ui/protected-text.json` must name that
    id. The file is generated: `node scripts/conventions/protected-text.mjs --check` compares it with master's
    wording. No new English is written for a protected line.
  `node scripts/conventions/run.mjs --only portal-language/one-language` scans every page in both languages.
- **Auth:** the stored `clics_token` *is* the Supabase session token — never call `auth.signOut()` after
  storing it.

## Booth loop files

The booth's idle screen (`/booth`) plays the files listed in `public/booth-loop/manifest.json`, in order:

```json
{ "items": [
  { "type": "image", "src": "/booth-loop/forum-results.png", "seconds": 10 },
  { "type": "video", "src": "/booth-loop/promo.mp4", "board": false },
  { "type": "board", "seconds": 15 }
] }
```

- Drop the file in `public/booth-loop/` and list it in the manifest. An image needs `seconds` (1 to 120); a
  video plays to its end. File names may have spaces and Thai; write them as named. Anything else, or a `src`
  outside `/booth-loop/`, is skipped with a `booth loop: skipped manifest item` warning in the console.
- The leaderboard panel shows over the bottom of every file unless the item says `"board": false`. The promo
  says so, because its own captions reach the bottom of the frame. A `{ "type": "board", "seconds": N }` item
  shows the board alone over the CLICS wordmark for N seconds (1 to 120), so the board stays in the loop.
- Portrait 1080×1920. Videos are H.264 MP4 with no sound track (the booth plays them muted).
- The booth caches loop files and keeps playing them offline. Each time it reads the manifest online it asks
  the server whether each cached file changed (ETag), so a file replaced under the same name plays from the next
  pass of the loop; a file taken out of the manifest is dropped from the cache.
- The booth also keeps the case of the last play started. Offline it still plays the loop, under the offline bar
  with no Tap-to-try: a play needs the server to start and to score, so none starts until the network is back.
- Deploy before the event freeze: the booth only sees files that are live on the origin it runs from. Until the
  vm1 cutover that is Vercel, deployed from a pre-#429 ref (from #429 on, `vercel.json` is a redirect to
  `https://clics.ccme.or.th`); after it, vm1, and the kiosk URL becomes `https://clics.ccme.or.th/booth`.

Deploy: after the vm1 cutover, `deploy/vm1/deploy.sh` builds the Portal image (`deploy/vm1/portal.Dockerfile`)
with the backend. From #429 on, `vercel.json` here is a redirect to `https://clics.ccme.or.th`, so
`vercel --prod --yes` from this tree moves every user there: before the cutover, deploy to Vercel only from a
pre-#429 ref (one before #472, whose `config.js` already names the vm1 origin: `deploy/vm1/README.md` §5), and
the owner deploys this tree's redirect at cutover step 4. See [../docs/deployment.md](../docs/deployment.md).
