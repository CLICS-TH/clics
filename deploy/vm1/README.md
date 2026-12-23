# vm1 runbook: CLICS on the CME host (Topology B)

**Status: prepared, not live. Until the cutover below is run, production stays on Railway.** Nothing in
this directory changes Railway, Vercel or DNS. The decision and its risks are in
[ADR 0002](../../docs/adr/0002-vm1-topology-b.md).

vm1 is a **shared production host** (ccme.or.th, WordPress, superset, three other teams' CI runners). It
is administered by the CME team. We own `/opt/clics` and the `clics` compose project, and nothing else on
it.

**One origin (#429).** Everything CLICS serves is on `https://clics.ccme.or.th`:

| Path | Service | Loopback port |
|---|---|---|
| `/` | `portal`: physician-ui, static, in its own nginx | 3103 |
| `/audit/` | `dashboard`: audit-dashboard, a Next standalone server with `basePath: '/audit'` | 3104 |
| `/api/` | `backend` (nginx strips `/api`) | 3101 |
| `/auth/v1/` | `gotrue`, once self-hosted sign-in is switched on | 3102 |

The Portal and the dashboard share the origin, so they share `localStorage`: the dashboard reads the
session the Portal's sign-in stored, and no token travels in a URL. The Vercel projects become redirects
to this origin (cutover step 4).

| File | What it is |
|---|---|
| `docker-compose.yml` | Project `clics`: `backend` (loopback 3101), `rimpl` (no host port), `portal` (loopback 3103) and `dashboard` (loopback 3104), all hardened |
| `portal.Dockerfile`, `portal.nginx.conf` (+ `.dockerignore`) | The Portal image: `physician-ui/public` in nginx-unprivileged, with the clean URLs, `cle-*` redirects and headers `physician-ui/vercel.json` used to carry |
| `dashboard.Dockerfile` (+ `.dockerignore`) | The dashboard image: `next build` with `NEXT_PUBLIC_API_URL=/api`, run as Next's standalone server |
| `backend.Dockerfile` (+ `.dockerignore`) | The backend image. Deliberately **not** `backend/Dockerfile`, which Railway would detect |
| `backend.env.example`, `rimpl.env.example` | Variable **names** only, each marked same / changes on vm1 / Railway-only |
| `nginx/clics.ccme.or.th.conf` | The vhost, installed by hand at a time agreed with CME (section 2): TLS with clics's own Let's Encrypt certificate, and the one-origin routing above (the chat turn's SSE unbuffered) |
| `deploy.sh` | Run on the Mac: ship a git ref over Tailscale SSH, build, gate, start, flip `current`; `--attach` re-follows the last activation |
| `remote/*.sh` | The steps `deploy.sh` runs on vm1: preflight, launch (starts activate detached, then follows it), activate, attach. `lib.sh` is prepended to each |
| `health-gate.cjs` | The two health gates, run inside the backend image on the compose network |
| `docker-compose.auth.yml` | Self-hosted sign-in, built and not switched on: `gotrue` (loopback 3102), `postgrest` and `supabase-gw` (no host port). See *Self-hosted sign-in* |
| `gotrue.env.example`, `postgrest.env.example`, `auth-role-keys.cjs` | Their env names, and the tool that mints the anon and service-role keys from GoTrue's JWT secret |
| `mint-role-keys.sh` | The key tool's entry under CME's rules: sudo runs it, it mints both keys in a container with no network and no log and writes them into `backend.env` and `rimpl.env`, printing only the anon key (public) and a sha256 prefix of the service-role key |
| `supabase-gw.conf`, `auth-templates/` | The internal gateway (`/auth/v1`, `/rest/v1`) and GoTrue's mail templates |
| `rehearsal/` | The sign-in rehearsal: hermetic in CI, and on vm1 against a copy of production (`rehearsal/README.md`) |

Rimpl is built from `rimpl/Dockerfile` unchanged.

## Under CME's rules (25 Nov 2026)

CME's reply on #432 changes who may do what on vm1. Where a section below says "as root on vm1", this
section wins.

- **The CLICS operator's account** has no root, is not in the `docker` group (that group is root by another
  name), and may not run `bash`, `sudo -s`, `docker run`, `docker exec` or `find -exec` through sudo. sudo
  runs only the commands CME lists, each with its path and arguments fixed.
- **Certificates** come from CME's own locked script: it proves the domain over port 443 (TLS-ALPN-01), keeps
  the key in `/etc/letsencrypt` (root only) and reloads only the clics block. Port 80 stays closed, so
  section 2's one-off port-80 server and `certbot --webroot` are not used. **Open with CME:** nginx holds
  443 for every site on vm1, so how does the script's client answer the TLS-ALPN-01 challenge there (an
  `ssl_preread` route for the `acme-tls/1` protocol, or a short stop of nginx)?
- **DNS** is CME's request to GDCC; users reach vm1 through the WAF (section 2's open question 3 then needs
  the WAF's ranges for `real_ip`).
- **CME installs the vhost** (`nginx/clics.ccme.or.th.conf`) from the reviewed main. `nginx -t` is on the
  operator's sudo list.

**The integrity condition.** Anything sudo runs as root must be a file the operator cannot change: owned
by root, writable by root only, in directories only root can write, installed by CME from the reviewed
main. That includes the files a root `docker compose` reads: a compose file the operator could edit can
mount `/` into a container, which makes the operator root. `/opt/clics/releases/` and `current` are written
by `deploy.sh` today, so under these rules they must be written by root only, through a deploy CME controls.

**The sudo entries the kit needs** (a proposal for CME; OPERATOR is the CLICS operator's account):

| Entry | For | When |
|---|---|---|
| `/usr/local/lib/clics-db-move/run-move.sh preflight`, `... move`, `... verify`, tagged `NOLOG_INPUT` and `NOLOG_OUTPUT` | the database move (`db-move/README.md`, *Before the window*, 3) | the window only; CME removes it after |
| `/usr/sbin/nginx -t` | checking the vhost | always |
| `/usr/bin/docker compose -p clics ... ps` and `... logs` for the `clics` project | reading the services' state and logs | always |
| the deploy entry (below) | shipping a release | always |

`/usr/local/lib/clics-db-move/backup.sh` runs from root's cron, so it needs no sudo entry. The two tags
keep the move out of sudo's own I/O log (`log_input`, `log_output`): without `NOLOG_INPUT` it would keep the
typed password, and without `NOLOG_OUTPUT` the move's output, where a psql error can quote a row. They
govern sudo's log only. A session recorder outside sudo (one that records the operator's whole terminal)
still sees the keystrokes; the password is then limited by what it opens: the data host's superuser, for
the window only, taken away by `setup.sh lock` when the window closes.

**Deploying under these rules.** `deploy.sh` cannot run as written: it logs in as root over Tailscale SSH,
unpacks the release and starts `remote/activate.sh` with `systemd-run`. The steps it runs on vm1
(`remote/*.sh`) need no change; what changes is who starts them. Two ways, CME's choice:

1. **A deploy entry CME installs**, root-owned like `run-move.sh`: given a commit that is on the reviewed
   main, it fetches that commit, unpacks it as root under `/opt/clics/releases/`, and runs the same
   preflight and activate. The operator runs it through sudo with the commit as its one argument, which the
   entry checks is a full sha on main.
2. **CME runs each deploy** from a ref the CLICS team names, with `deploy.sh` as it is.

Until CME chooses, nothing is deployed to vm1 from this side.

## Layout on vm1

```
/opt/clics/
  releases/<sha>/      one immutable release per commit (git archive of backend/ rimpl/ physician-ui/
                       audit-dashboard/ deploy/vm1/ deploy/data-host/, the last for the restore drill)
  current -> releases/<sha>    the live release (moves only after both gates pass)
  previous -> releases/<sha>   the one before it
  env/                 owner clics, mode 700
    backend.env        owner clics, mode 600, filled in by a human
    rimpl.env          owner clics, mode 600, filled in by a human
  runs/<run>/          one per activation, root-only: activate.sh (as staged), log, status (exit code;
                       a second line when a signal interrupted it)
  runs/latest -> <run> the most recent activation (what `deploy.sh --attach` follows)
  deploys.log          one line per successful activation
```

## 1. One-time host setup (a human, as root on vm1)

```bash
# The service user: no home, no login shell. Containers run as its uid.
useradd --system --user-group --no-create-home --shell /usr/sbin/nologin clics

# Code is root-owned and world-readable; env is clics-only.
install -d -o root -g root -m 755 /opt/clics /opt/clics/releases
install -d -o clics -g clics -m 700 /opt/clics/env

# Create the env files EMPTY, at the right owner and mode, before any secret goes in.
install -o clics -g clics -m 600 /dev/null /opt/clics/env/backend.env
install -o clics -g clics -m 600 /dev/null /opt/clics/env/rimpl.env
```

Then **a human** fills the two files in with an editor on vm1, one `NAME=value` per line, using the
names in `backend.env.example` and `rimpl.env.example`:

- Take the values marked `[same]` from Railway, from the dashboard or from
  `railway variables --service backend --kv` in a private terminal on the Mac. Never paste a value
  into a chat, a ticket, a commit or a command line (shell history).
- `INTERNAL_TOKEN` is new for the vm1 pair. Run `openssl rand -base64 48` once, and put the **same**
  value in both files, written the same way (unquoted, one line each). The preflight compares the two
  lines byte for byte (by sha256, so it never prints them) and refuses any difference. Write it
  **unquoted**, even though quoting both lines alike passes the preflight. Compose strips the quotes, so
  the running backend's line then never matches `rimpl.env`'s, and every activation reads that as a
  token change: it stops the backend and starts it again only after gate 1.
- `IDENTITY_ENC_KEY` must be **byte-identical** to Railway's. It decrypts rows already in the database.
- Keep `RECONCILE_INTERVAL_MS=0` in `backend.env`, as the example ships it (see *Parallel run*). A blank
  `RECONCILE_INTERVAL_MS=` is **not** 0: the backend reads it as every 6 hours. The preflight refuses a
  blank, non-numeric or non-zero value until cutover step 6.
- Leave out `TS_AUTHKEY`, `LOCAL_AI_HTTP_PROXY`, `LOCAL_TUTOR_AI_HTTP_PROXY`, `PORT`, `NODE_ENV`, `RIMPL_URL` and every
  `RAILWAY_*`. The preflight refuses the first three.
- Delete optional lines you do not need. A blank `NAME=` sets the variable to an empty string.
- If a value contains `$`, `#` or a space, wrap it in single quotes. Compose interpolates unquoted
  values.

## 2. The site: access from CME, then our steps

Under CME's rules (above), CME installs the site and issues the certificate with its own script, over port
443; port 80 and step 1 below are not used. The rest stays as the record of what the site needs.

We do the work; CME gives the access and the go-ahead. From CME:

1. **DNS:** an A record `clics.ccme.or.th` pointing to vm1's public IPv4 (we add it if given access to
   the zone).
2. **Port 80** open from the internet to vm1: Let's Encrypt's HTTP-01 challenge, for the first certificate
   and every renewal. Whether users reach vm1 directly or through CME's WAF; with the WAF, its address
   ranges, for `real_ip` (open question 3 below).
3. **A time** to edit the shared nginx: it also serves ccme.or.th, headscale and score, so a reload happens
   only at an agreed time and only after `nginx -t` passes.
4. **SSH:** password authentication off on the public SSH port (key-only, or SSH only from the tailnet or
   LAN). This is CME's change. We do not make it.

Then, at the agreed time, as root on vm1:

1. **The first certificate.** A one-off port-80 server answers the challenge, then goes:
   ```bash
   apt-get install -y certbot
   install -d -m 755 /var/www/letsencrypt
   cat > /etc/nginx/sites-enabled/clics-acme-once.conf <<'EOF'
   server {
       listen 80;
       server_name clics.ccme.or.th;
       location ^~ /.well-known/acme-challenge/ { root /var/www/letsencrypt; default_type text/plain; }
       location / { return 404; }
   }
   EOF
   nginx -t && systemctl reload nginx
   certbot certonly --webroot -w /var/www/letsencrypt -d clics.ccme.or.th \
     --deploy-hook 'nginx -t && systemctl reload nginx'
   rm /etc/nginx/sites-enabled/clics-acme-once.conf
   ```
   The key stays under `/etc/letsencrypt` (root only). Never `/home/ssl`: that directory is writable by
   another group.
2. **The site:**
   ```bash
   cp clics.ccme.or.th.conf /etc/nginx/sites-available/clics.ccme.or.th.conf
   ln -s /etc/nginx/sites-available/clics.ccme.or.th.conf /etc/nginx/sites-enabled/
   nginx -t && systemctl reload nginx
   certbot renew --dry-run
   ```
   `nginx -t` fails until the certificate exists. That is deliberate. Renewals go through the site's own
   port-80 server (its `/.well-known/acme-challenge/` location), and the deploy hook reloads nginx.
   The site proxies four loopback ports (3101 backend, 3102 GoTrue, 3103 Portal, 3104 dashboard). If
   the site is already installed from an earlier version of this file (which sent `/` to the backend),
   replace it with this one before cutover step 3. If a Vercel front end already calls
   `https://clics.ccme.or.th` at its root (a deploy of #426's `config.js`), the swap breaks it, so make
   the swap in the same sitting as step 4 instead.

### Open questions for CME

1. Who is in the `docker` group, and which users run the three self-hosted GitHub runners? Is any of
   them root or in `docker`? (Either means our secrets and in-flight PII are readable. ADR 0002, risks 1–2.)
2. Is Ubuntu Pro / ESM enabled? Is there a plan to move off 20.04?
3. Is anything in front of nginx (CDN, GDCC load balancer, WAF)? If so, nginx needs `real_ip`. Without
   it every user shares one client address and the backend's login limit (10/min per IP) locks
   everyone out.
4. (Settled: clics has its own Let's Encrypt certificate, section 2, not one from CME's cert-manager.)
5. Does the nginx install use `sites-enabled/` or `conf.d/`? Which nginx version is it?
6. Is egress filtered? Builds need Docker Hub, `deb.debian.org`, `registry.npmjs.org` and
   `pkgs.tailscale.com`. At runtime the services need Supabase, Anthropic and Resend on 443.
7. Does Trend Micro scan or quarantine files under `/var/lib/docker` or `/opt/clics`? Are exclusions
   needed?
8. Which tailnet is vm1's `tailscale0` on? Is node-key expiry disabled (deploys depend on Tailscale
   SSH)? For later: will the model host accept vm1's tailnet or LAN address, and on which port?
9. Which private ranges are used on the GDCC LAN or advertised as tailnet subnet routes? Docker gives
   the `clics` network a range from its default pool, and that range must not overlap them.
10. Where do host backups go? `/opt/clics/env` holds secrets.
11. Optional: would CME accept a `DOCKER-USER` rule so that only the host's nginx reaches the `clics`
    bridge? (ADR 0002, risk 5.)

## 3. Deploying

Under CME's rules (above), this does not run as written: it logs in as root. What follows is what the
deploy does on vm1, whoever starts it.

From the Mac, in a checkout of this repo. Replace `VM1_TAILNET_NAME` with vm1's tailnet host name (the
Tailscale node ADR 0002 names), without brackets or quotes. The name is not a secret; it is passed in
rather than written into `deploy/vm1/` so that nothing in the kit is tied to one host.

On macOS, `tailscale ssh` needs the **Standalone** Tailscale app (the "macsys" download from
tailscale.com); the Mac App Store variant does not have it.

```bash
git fetch origin
VM1_HOST=VM1_TAILNET_NAME deploy/vm1/deploy.sh --dry-run    # prints every remote step, sends nothing
VM1_HOST=VM1_TAILNET_NAME deploy/vm1/deploy.sh              # origin/master
VM1_HOST=VM1_TAILNET_NAME deploy/vm1/deploy.sh --attach     # follow the last activation again (read-only)
```

What happens on vm1:

1. **preflight** (read-only): x86_64, docker + compose + systemd-run present, user `clics` exists, both
   env files exist at mode 600 owned by `clics`, the required names have values, each file has exactly
   one `INTERNAL_TOKEN=` line and the two lines are byte-identical, no Railway-only names, no purpose
   routed to an on-prem model and the evaluator and tutor distinct (see *On-prem model block*),
   `RECONCILE_INTERVAL_MS` is an explicit 0 (or `CLICS_CUTOVER_DONE=1` is set), ports 3101, 3103 and
   3104 free or CLICS's own, the compose project name `clics` is not used by anyone else, and `current` (if any)
   points at a release that is on the host.
2. **upload**: the tarball is unpacked to `/opt/clics/releases/<sha>`. A sha already there is not
   unpacked again.
3. **stage + launch**: the activate script is written to `/opt/clics/runs/<run>/activate.sh` and
   started **detached**, as a systemd transient unit (`clics-activate-<run>`). `deploy.sh` then prints
   its log as it grows and exits with its result. If the connection drops (the Mac sleeps), only the
   printing stops: the activation carries on, and `deploy.sh --attach` prints its log from the first
   line to its result.
4. **activate**: repeat the env checks, build both images (`clics-backend:<sha>`, `clics-rimpl:<sha>`),
   then start **rimpl**. **Gate 1** runs inside the backend image: rimpl `/health/deep` must be 200, and
   `GET /manifest` must accept the backend's `INTERNAL_TOKEN`. The token is asked even when
   `/health/deep` is not 200, so a refused token (exit 3) is never mistaken for a degraded rimpl
   (exit 2). Only after exit 0 does the **backend** start: a deploy never makes a degraded rimpl
   `current`. **Gate 2**: `/health/deep` must say `service: backend`, rimpl up and Supabase up, and port
   3101 must listen on loopback only. Then the **portal** and **dashboard** start; each must answer
   (`/login`, `/audit/login`) and listen on loopback only. Then `current` flips.
5. **On a failure** the previously live release is put back in the same order: its rimpl, gate 1,
   then its backend. If its rimpl accepts the token but is **degraded** (gate 1 exit 2: Supabase, the
   Anthropic balance or a local box is down), its backend starts again, as it ran before this run, and
   the last log line reads `restored; rimpl degraded: <checks>`. The activation still reports failure.
   If its rimpl does not come up or does not accept the token, the backend is **stopped** and stays
   stopped, and the last log line says so. On a first deploy, CLICS's containers are stopped instead.
   The Portal and the dashboard of the previous release are started again if it had them; if it did
   not, this run's are stopped. Nothing is ever removed (`down` is never run).
6. **A signal does not restore.** If the activation is stopped by a signal (`systemctl stop
   clics-activate-<run>`, or vm1 shutting down), it records exit 143 (TERM) or 129 (HUP), and its
   `status` and last log line say `interrupted by signal`. It does **not** put the previous release
   back: systemd would kill a restore that outran its stop timeout, and after a reboot docker restarts
   what was running. What it had reached stays as it is (it never starts a backend before gate 1), and
   the last log line says where `current` points. If it had stopped the backend for a token change, the
   backend stays stopped. Check `docker ps`, then `deploy.sh --rollback` the sha `current` names.

Gate 1 comes first because the backend's evaluation drain claims real queued PLEs the moment it boots,
and a 401 from rimpl sends each claimed PLE straight to manual QA. For the same reason, when
`INTERNAL_TOKEN` is being changed, the running backend is stopped before rimpl is recreated.

Tailscale SSH in "check" mode may open a browser to re-authenticate on the first call.

## 4. Cutover (in this order)

**Before:** section 2 is done (`clics.ccme.or.th` resolves, the certificate is issued, the site
is enabled), all env files are filled in, `RECONCILE_INTERVAL_MS=0` is set on vm1, `ALLOWED_ORIGINS` and
`SITE_URL` in `backend.env` are `https://clics.ccme.or.th`, and you are deploying the commit Railway runs.

1. **Deploy beside Railway.** Run `deploy.sh`. Production is still Railway and the Vercel front ends;
   nothing points at vm1 yet. From this moment vm1's drain also claims queued evaluations, which is safe
   (see *Parallel run*).

2. **Let the new origin sign people in (owner, in each console).** Add, do not replace, so the Vercel
   origins keep working until step 4:
   - **Google Cloud console**, the OAuth client: `https://clics.ccme.or.th` under *Authorized JavaScript
     origins* (Google Identity Services checks the page's origin, ADR 0008), and
     `https://clics.ccme.or.th/auth/v1/callback` under *Authorized redirect URIs*: GoTrue's callback, used
     by the redirect fallback once sign-in runs on vm1 (#432). Google returns there, never to the Portal's
     `/auth/callback`; the in-page popup needs only the origin.
   - **Supabase**, Authentication → URL Configuration: `https://clics.ccme.or.th/**` under *Redirect
     URLs*. Leave *Site URL* on the Vercel Portal until step 4.

3. **Smoke the public origin.** One command checks the health, the manifest against Railway's, the
   Portal's `/login` and the dashboard's `/audit/login` as HTML, and that a bare `/audit` redirects to
   `/audit/`; add `--stream` for the streamed turn:
   ```bash
   node scripts/deploy/cutover-check.mjs
   curl -s https://clics.ccme.or.th/api/health/deep | python3 -m json.tool
   ```
   It must show `"service": "backend"`, `checks.rimpl.status` `"up"` and `checks.supabase.status`
   `"up"`. Compare `checks.rimpl.deep.manifest.sha256` with Railway's
   (`curl -s https://backend-production-c12e4.up.railway.app/health/deep`). They must be equal, or the
   two hosts are scoring with different evaluators. `node scripts/deploy/cutover-check.mjs --stream` (with
   `SMOKE_PHYS_EMAIL` and `SMOKE_PHYS_PW`) runs one streamed chat turn on a test account. It costs one AI
   turn and creates one PLE, and it is the only check that proves nginx is not buffering SSE: it fails when
   the frames arrive within 300 ms of each other. Then sign in at `https://clics.ccme.or.th/login` with a
   staff test account and open the dashboard from the Portal: it must open signed in.

4. **Move the users (owner).** Before you start, each of these must hold; if one does not, stop here:
   - **#487 is merged** (PR #491): the booth service worker skips same-origin `/api`. On this origin the
     booth API is `/api` on the kiosk's own origin, and the worker before #491 caches it, so an offline kiosk
     could read a stale `{open:true}` from `/api/booth/status`. The release vm1 runs (step 1, or a `deploy.sh`
     re-run since) must include it.
   - **The kiosk URL changes.** The kiosk opens `https://clics.ccme.or.th/booth` from now on; the #370 owner
     (the booth spec) has been told and changes the kiosk's start page in this sitting.
   - **The redirect period is set.** The owner has decided how long the two Vercel projects keep redirecting
     here before they are removed, and noted the end date.
   - **The front end is public on vm1** (the #429 addendum of 2026-11-11): the owner confirms that the Portal
     and the dashboard are served to the internet from vm1 at `https://clics.ccme.or.th` (physicians are not
     on the tailnet), and that only the database and the models stay private.

   In one sitting:
   - **Supabase** *Site URL*: `https://clics.ccme.or.th`.
   - **Vercel**: deploy both projects from the commit that carries their redirect `vercel.json`
     (`cd physician-ui && vercel --prod --yes`, then `cd audit-dashboard && vercel --prod --yes`). Every
     Portal path goes to the same path here, query string included (an invite link is
     `/invite.html?token=<invite>`); every dashboard path goes under `/audit/`, with any `?token=` blanked
     (it was a session). Both redirects are temporary (307), so a rollback is not stuck in browser caches.
     This is the one Vercel deploy of a #429-or-later tree: it ships the redirect to `https://clics.ccme.or.th`.
     Any Vercel deploy before this step came from a pre-#429 ref; from here on the front ends deploy to vm1.
   - Users sign in once more: `localStorage` belongs to an origin, so the Vercel sessions do not move.

5. **Watch** for the first day:
   - `curl -s https://clics.ccme.or.th/api/health/deep`. A `degraded` status names the failing check.
   - On vm1: `docker logs --tail 200 -f clics-backend-1`, `clics-rimpl-1`, `clics-portal-1` and
     `clics-dashboard-1`.
   - Chat replies stream word by word (if they arrive all at once, nginx is buffering). The evaluation
     queue drains. Logins do not hit "Too many login attempts" (if they do, every client shares one IP:
     see open question 3).
   - Railway's backend should go quiet apart from its drain and sweep ticks.

6. **Keep Railway as the rollback for 7 days.** Do not stop it or change its variables. On day 7,
   stopping Railway is a separate step. Once Railway's backend is stopped, and only then, hand the
   reconcile sweep to vm1. In vm1's `backend.env`:
   - add the line `CLICS_CUTOVER_DONE=1` (read by the preflight only; it records that Railway's backend
     is stopped), and
   - delete the `RECONCILE_INTERVAL_MS=0` line (the default is every 6 h), or set a positive interval.

   Then re-activate the current release (`deploy.sh --rollback CURRENT_SHA`). The preflight refuses a
   non-zero or missing `RECONCILE_INTERVAL_MS` without `CLICS_CUTOVER_DONE=1`, so the sweep cannot be
   switched on by accident while Railway's still runs.

## 5. Rollback

**To the previous vm1 release:**

```bash
VM1_HOST=VM1_TAILNET_NAME deploy/vm1/deploy.sh --rollback PREVIOUS_SHA
```
`PREVIOUS_SHA` is in `/opt/clics/deploys.log`, or `readlink /opt/clics/previous`. Its images are reused
if they still exist; otherwise they are rebuilt from the release directory.

**Back to Vercel and Railway (within the 7 days):** Railway was never changed, so only the front ends move
back, from a commit before #472 (the one Vercel ran before step 4; #472 already pointed `config.js` at
this origin's root, which after #429 is the Portal, not the backend).
1. Deploy that commit to both Vercel projects (`vercel --prod --yes` in `physician-ui` and in
   `audit-dashboard`). It is a pre-#429 ref, so its `vercel.json` files serve the apps again instead of
   redirecting to `https://clics.ccme.or.th` (the front ends on vm1 may keep running), and its
   `config.js` and the dashboard's `NEXT_PUBLIC_API_URL` point at Railway.
2. Set Supabase's *Site URL* back to the Vercel Portal.
3. vm1 may keep running (its drain is safe to leave on). If vm1 itself is the problem, stop it:
   `docker stop clics-backend-1 clics-rimpl-1 clics-portal-1 clics-dashboard-1` (with
   `restart: unless-stopped`, they stay stopped).

**Remove CLICS from vm1 entirely:** `docker rm -f clics-backend-1 clics-rimpl-1 clics-portal-1
clics-dashboard-1`, `docker network rm clics_clics`, `docker image rm` the `clics-*` images,
`rm -rf /opt/clics`. Then, at a time agreed with CME, remove the nginx site (`nginx -t` before the reload) and the
certificate (`certbot delete --cert-name clics.ccme.or.th`), and ask CME to remove the DNS record.

## On-prem model block (declared, never routed)

RIMPL on vm1 knows both on-prem models and routes no purpose to either (#424). The
evaluator is `local` (`LOCAL_AI_*`), the tutor `local-tutor` (`LOCAL_TUTOR_AI_*`). Fill both blocks in
`rimpl.env` from `rimpl.env.example`, on the host only: no address, key or tailnet name goes into the
repo, a ticket or a chat. Routing lives in `app_settings` (shared with Railway) and in env, and
this deploy adds no route.

The preflight, and activate again, refuse:
- any `AI_PROVIDER`, `AI_PROVIDER_<PURPOSE>`, `EMBED_PROVIDER`, `SHADOW_EVAL_PROVIDER` or
  `CHAT_FAILOVER_PROVIDER` line in `rimpl.env` that names `local` or `local-tutor`;
- an evaluator and a tutor that resolve to the same base URL and model (CCME R3);
- a second line for any of the four `BASE_URL` / `MODEL` names, or `#` or `$` in any of those
  values (compose would read a comment or a variable, not what the check saw);
- `LOCAL_TUTOR_AI_HTTP_PROXY`, like `LOCAL_AI_HTTP_PROXY` (Railway-only).

It logs whether each block is declared. A missing block is a warning, not a refusal, so the deploy
beside Railway does not wait on the tutor's details. The preflight cannot see `app_settings`: before
deploying, check that no `ai_provider_*` row names `local` or `local-tutor` (the superadmin AI provider switch).

**Reachability, from inside the RIMPL container** (owner-run on vm1, after the deploy):
```bash
cd /opt/clics/current/deploy/vm1
docker exec -i "$(docker ps -q --filter label=com.docker.compose.project=clics --filter label=com.docker.compose.service=rimpl)" node - < model-reach.cjs
```
For each endpoint it prints `GET /models` status and whether the model is listed, then one
`POST /chat/completions` status, finish reason and reply length. It prints no key, base URL or server
error text. Exit 0 means both answered 200 with a non-empty reply. Paste its output into the PR.

`/health/deep` on vm1 must then show `service: backend`, `checks.rimpl.status` `up` and the same
`checks.rimpl.deep.manifest.sha256` as Railway (cutover step 3). The sha is the build's manifest file,
so the same commit gives the same sha on both hosts. A declared model that differs from the manifest's
target shows under `manifest.drift`, which is expected until the manifest names it.

## Readiness command

The go/no-go for switching local-only mode on (ADR 0012, #431). One command, run inside the RIMPL
container, measures every scripted row and prints pass or fail with its evidence:
```bash
docker exec "$(docker ps -q --filter label=com.docker.compose.project=clics --filter label=com.docker.compose.service=rimpl)" \
  node scripts/readiness.js --out /tmp/readiness.json
```
`node scripts/readiness.js` is what `npm run readiness` runs; call it directly here, because the container's
filesystem is read-only and its uid has no home for npm's cache. `/tmp` is the one writable path.
It drives this RIMPL's own routes on a loopback port, with local-only on and routing pinned to the
on-prem pair inside that one process (chat and discuss to `local-tutor`, evaluate and criteria to
`local`). `app_settings` is not read for routing and no row is written: it is shared with Railway.
A loopback stand-in takes anything addressed to Anthropic and the report counts it
(`anthropic_requests`, which must be 0). Every prompt is a fictional case, `/evaluate` goes with
`shadow:false`, and the only database access is a read of the SANDBOX council's longest transcript,
whose text stays in the process.

| Row | Passes when |
|---|---|
| `reachability` | each model answers `/models` naming its pinned id, and one chat with a non-empty reply |
| `inference-shape` | chat (fast, and deep with thinking where the tutor supports it), criteria, discuss and evaluate each return content at their configured token ceiling. Control: a stand-in that answers empty must be reported as `empty_reply` |
| `context` | for each model, the longest SANDBOX transcript plus its prompt, counted by the server (`usage.prompt_tokens`), is at most 80% of the window vLLM reports as `max_model_len` on `/models`. Nothing else counts as the window: Ollama's `/api/show` context length is the model's trained maximum, not the `num_ctx` it serves, so an Ollama endpoint cannot be judged here and fails as `window_not_reported`. No sandbox transcript is a fail too |
| `failure-down` | with both endpoints refusing, and then answering 500, chat fails closed (`ai_unavailable`, no text) and evaluate answers a status the backend requeues, not one it sends to manual QA |
| `local-only` | a child RIMPL with the mode on refuses a chat routed to anthropic, and refuses while its settings store cannot be read (a cold cache), with nothing reaching the stand-in |
| `latency` | chat p95 < 15 s over 30 replies while a stand-in drain runs `/evaluate` back to back (`EVAL_DRAIN_CONCURRENCY` wide), and evaluate p95 <= 240 s over at least 10. p95 is nearest-rank, printed with n; fewer samples is a fail |
| `concurrency` | 10 sessions of 8 growing turns each plus the drain: deadline misses (late past 15 s, or lost) at most 5% on the 95% Wilson upper bound, and no turn lost. 80 turns because a run with no miss passes 5% only from 73. Control: the same judge must pass a clean stub run and fail one with a delay past the deadline |
| `decisive-icc`, `clinician-thai-read` | owner-gated, printed but not measured: candidate vs human ICC >= 0.75 (roadmap D18), and a clinician's recorded read of a Thai sample (QUALITY-GATES C-3) |

`--only <id,...>` runs some rows; `--json` prints JSON; `--out <file>` writes the JSON. The sample
and limit flags (`--chat-samples`, `--eval-samples`, `--chat-p95-ms`, `--eval-p95-ms`, `--sessions`,
`--deadline-ms`) take effect, are printed, and fail their row when weaker than the ticket. `--verbose`
sends the app's own log lines to stderr; they can name hosts, so never paste them.

Exit codes: **0** `verdict: GO`, a full run with every measured row passing (owner-gated rows do not
count); **1** `NO-GO`, a row failed; **2** bad usage; **3** the report was withheld, printed as the one
line `report withheld: contained <secret|host|address|fixture|transcript>`; **4** `verdict: PARTIAL`,
an `--only` selection whose rows all passed. A PARTIAL report lists `rows_not_run` (in the text and
the JSON) and is never a go-ahead: only a run of every row can be. A report that is printed has
already passed the withholding check and is safe to paste into the issue.

How long: on the DGX numbers (chat about 1 min a turn, decode-bound; evaluate p50 about 68 s) a full run
takes about 1 to 1.5 hours. Latency is about 30 min (30 sequential chats), concurrency 30 to 45 min (80
turns through `LOCAL_TUTOR_MAX_CONCURRENCY`, default 2), the rest a few minutes. At those numbers
`latency` and `concurrency` fail, which is the finding the rows exist to report. `rimpl.env.example`
sets `LOCAL_TUTOR_MAX_QUEUE_INTERACTIVE=8` (default 4) so the 2 running plus 8 queued admit the row's ten
concurrent sessions; at the default, the rest are refused `queue_full` and counted as lost, so keep the
line. Rehearse the rest quickly with
`--only reachability,inference-shape,context,failure-down,local-only` (a few minutes). That rehearsal
ends `verdict: PARTIAL` with exit 4 when its rows pass, listing latency, concurrency and the
owner-gated rows under `rows_not_run`; the cutover still needs one full run that exits 0.

## Self-hosted sign-in (built, not switched on)

`docker-compose.auth.yml` adds GoTrue and PostgREST to the `clics` project (#427, ADR 0012). Activation
never loads that file, so a deploy starts the backend and rimpl exactly as before. The database move (#432)
switches sign-in over. Until then the services run only in a rehearsal (`rehearsal/README.md`).

- **GoTrue** `supabase/gotrue:v2.198.0` is published on `127.0.0.1:3102` only. nginx publishes it at
  `/auth/v1` and refuses `/auth/v1/admin`. Its admin API is reached only by the backend, through
  `supabase-gw`.
- **PostgREST** `postgrest/postgrest:v14.18` has no host port and no nginx location (ADR 0007, as rimpl
  under R4).
- **supabase-gw** has no host port. `http://supabase-gw:8080` becomes `SUPABASE_URL` for the backend and
  rimpl at the move, routing `/auth/v1/` to GoTrue and `/rest/v1/` to PostgREST.
- All three merge the same `x-hardened` block as the backend (R1–R3, R7, R8), and declare no volume (R5).
  `scripts/deploy/vm1-auth.test.mjs` guards the text, and `rehearsal/run.sh hermetic` checks the running
  containers.

**Secrets (R6).** Create `gotrue.env` and `postgrest.env` the way section 1 creates the others (empty, owner
`clics`, mode 600), and fill them in from the examples on vm1:

```bash
openssl rand -base64 48    # once: GOTRUE_JWT_SECRET in gotrue.env AND PGRST_JWT_SECRET in postgrest.env, unquoted
cd /opt/clics/current/deploy/vm1
docker run --rm -i --log-driver none --network none node:22-slim node -e "$(cat auth-role-keys.cjs)" < /opt/clics/env/gotrue.env
```

The second command runs the key tool in the backend's base image (vm1's host has no node of its own) and
prints `SUPABASE_ANON_KEY=` and `SUPABASE_SERVICE_ROLE_KEY=` lines. `--log-driver none` matters: without it,
Docker also writes what a container prints into its log on vm1's disk, and the service-role key is a
credential. They go into
`backend.env` and `rimpl.env` **at the move (#432)**, not before: today those files still hold the hosted
project's keys.

Under CME's rules the CLICS operator has no `docker run`, so CME installs the tool as a sudo entry instead,
from the reviewed main, root-owned: `/usr/local/lib/clics-auth/` (root, 755) holding `mint-role-keys.sh`
(755), `auth-role-keys.cjs` (644) and `mint-role-keys.conf` (644: `CLICS_NODE_IMAGE=node:22-slim@sha256:...`,
and `CLICS_ENV_DIR` if not `/opt/clics/env`), with one sudoers line for the operator's account,
`NOPASSWD: NOLOG_OUTPUT: /usr/local/lib/clics-auth/mint-role-keys.sh, /usr/local/lib/clics-auth/mint-role-keys.sh --replace`.
`sudo /usr/local/lib/clics-auth/mint-role-keys.sh --replace` then writes both keys into the env files in
place (mode and every other line kept) and prints the anon key and the service-role key's sha256
prefix, never the key. Without `--replace` it refuses files that already hold a key. Root does nothing
inside `/opt/clics/env`, which `clics` can write: the script reads and rewrites the env files as the
directory's owner, through `setpriv` and `setsid` (util-linux), so a file swapped for a symlink reaches only
what `clics` could reach already, and that process never holds the operator's terminal. The image must be
pinned by digest (a tag is refused), and the container runs as uid 48432, which no account on vm1 may use
(`getent passwd 48432` prints nothing). `scripts/deploy/vm1-mint-keys.test.mjs` tests it (the `setpriv`
path runs only as root on Linux).

The preflight (and activate again) refuses:

- a GoTrue or PostgREST name in `backend.env` or `rimpl.env`;
- one service's name in the other's file;
- either file without the other, or at the wrong mode or owner;
- a required name left blank;
- a JWT secret shorter than 32 characters, quoted or holding anything but base64 characters, or different
  between the two files.

With neither file present it logs that sign-in is not configured, and the deploy goes on.

## 6. Operating it

| Task | Command (on vm1) |
|---|---|
| Status | `docker ps --filter label=com.docker.compose.project=clics` |
| Logs | `docker logs --tail 200 -f clics-backend-1` (or `clics-rimpl-1`, `clics-portal-1`, `clics-dashboard-1`) |
| Change an env value | Edit `/opt/clics/env/*.env`, then `deploy.sh --rollback CURRENT_SHA` from the Mac (recreates the containers with both gates) |
| Rotate `INTERNAL_TOKEN` | Write the same new value into **both** files, then `deploy.sh --rollback CURRENT_SHA`. The running backend is stopped before rimpl is recreated, and starts again only after gate 1. Editing one file alone is refused by the preflight, with nothing changed |
| Follow the last activation | `deploy.sh --attach` from the Mac. On vm1: `/opt/clics/runs/latest/log`, and `status` once it has finished |
| Backend left stopped by a failed restore | Only when rimpl did not come up or did not accept `INTERNAL_TOKEN`. Fix the env files, then `deploy.sh --rollback CURRENT_SHA`. Do not `docker start` it by hand: that skips gate 1 |
| Restore ended `restored; rimpl degraded: <checks>` | The backend runs, against a rimpl with a dependency down. **Fix it within hours, or stop the backend:** the drain retries each PLE's evaluation up to `EVAL_MAX_ATTEMPTS` (20, about 4 h of backoff), then flags it `exhausted` for manual QA. Fix the dependency (Supabase, the Anthropic balance, a local box), then `deploy.sh --rollback CURRENT_SHA` to re-activate |
| Activation `interrupted by signal` | Nothing was restored. `docker ps --filter label=com.docker.compose.project=clics` shows what runs; then `deploy.sh --rollback` the sha `readlink /opt/clics/current` names |
| Disk | Keep the two releases `current` and `previous` point at (`readlink -f /opt/clics/current /opt/clics/previous`): a failed activation restores `current` from its directory, and the preflight refuses to deploy while it is missing. Remove any other release by name: `rm -rf /opt/clics/releases/<sha>`, `docker image rm clics-backend:<sha> clics-rimpl:<sha> clics-portal:<sha> clics-dashboard:<sha>`. Old `runs/` directories can go too, except the one `runs/latest` points at while it runs |

## Parallel run (Railway and vm1 against one database)

Both backends run their evaluation drain and reconcile sweep in-process.

- **The drain is safe on both.** A claim is one SQL statement under a 600 s lease with
  `FOR UPDATE SKIP LOCKED` (`db/migration-local-ai-capacity.sql:38-66`), so the two drains claim
  disjoint rows. `UNIQUE(ple_id)` backs that up. Two drains can have twice as many evaluations in flight
  (`eval_drain_concurrency` is per process). Both rimpls must score with the same evaluator: compare
  the manifest sha in cutover step 3.
- **Only one reconcile sweep.** It re-runs tier-2 screening on sessions stuck at `ended` without a lease
  (`backend/src/services/reconcile.js:49-88`), so two sweeps could classify and meter one session twice.
  vm1 runs with `RECONCILE_INTERVAL_MS=0` until Railway's backend is stopped (cutover step 6), and the
  preflight enforces it: anything but an explicit `0` needs `CLICS_CUTOVER_DONE=1`.
- Rate limits and the guest counters are in-process memory, so a client split across both backends
  could get up to twice its allowance during the switch. That is harmless at pilot scale.

## trust proxy

The backend sets `app.set('trust proxy', 1)` (`backend/src/index.js:34`): it trusts exactly one proxy hop,
and takes the client address from the right-most `X-Forwarded-For` entry. On vm1 that hop is nginx,
which appends `$remote_addr` (`$proxy_add_x_forwarded_for`). Docker's loopback port publish is
TCP-level and adds no hop. So per-IP rate limiting works on vm1 with **no code change**, as it did
behind Railway's proxy. A guard test pins the setting at `1`; `true` would let a client spoof its
address. If anything is ever put in front of nginx, either nginx sets `real_ip` for it, or `trust proxy`
must count the extra hop.

## What deploy.sh never does

- Copy an env file. The tarball is a `git archive` of tracked files, and it is refused if it contains
  any env file other than an `*.env.example`.
- Need GitHub credentials on vm1. The code arrives as a tarball over Tailscale SSH.
- Touch Railway, Vercel, DNS, nginx or the host's configuration.
- Hard-code a host. It comes from `VM1_HOST`; a guard test keeps IP literals and tailnet domains out of
  `deploy/vm1/`.
- Run `docker compose down`, or start a backend before rimpl has passed gate 1.
