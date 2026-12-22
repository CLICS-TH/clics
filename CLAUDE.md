# CLAUDE.md

Guidance for Claude Code working in this repository. This file is an **index** — detailed docs live in [`docs/`](docs/). Read the relevant doc before changing that area.

**CLICS** (Case-based Learning Intelligence Credit System) is an AI-mediated platform that scores physician clinical reasoning from physician–AI dialogue sessions (**PLEs** — Professional Learning Episodes), replacing attendance-based CME/CPD credit. On-premise pilot for a Thai medical licensing body; **the pilot has not started** and the published July–September 2026 schedule is superseded — see [docs/pilot-timeline.md](docs/pilot-timeline.md).

**New here (human dev)?** Start with [README.md](README.md), then [CONTRIBUTING.md](CONTRIBUTING.md) (local setup + conventions) and [docs/HANDOFF.md](docs/HANDOFF.md) (current state + what to work on next). Each layer also has its own README: [backend](backend/README.md) · [rimpl](rimpl/README.md) · [physician-ui](physician-ui/README.md) · [audit-dashboard](audit-dashboard/README.md). The 2026-06 design audit added shared front-end primitives — physician-ui `js/{icons,ui}.js`; audit-dashboard `components/{BiLabel,Overlays,Markdown,DomainScorer}.tsx` + `lib/{chart-colors,pis7-rubric}.ts` (`pis7-rubric.ts` mirrors `rimpl/src/lib/prompts.js`).

## Critical rules (read before changing anything)

1. **Data boundary:** PII never leaves the on-premise RIMPL layer; only de-identified JSON reaches cloud AI. See [docs/architecture.md](docs/architecture.md).
2. **No secrets in git:** live keys live only in gitignored `backend/.env` / `rimpl/.env` and platform env vars. Never `git add -A` blindly. See [docs/constraints.md](docs/constraints.md).
3. **Railway deploys need `railway up . --path-as-root --service backend|rimpl --ci`** (plain `railway up` builds but never promotes; without `--service` a directory linked to the wrong service deploys over it, which replaced the backend with rimpl on 2026-10-14); on vm1 (#429) the Portal, the dashboard (`/audit`) and the backend (`/api`) share the origin `https://clics.ccme.or.th` and deploy together with `deploy/vm1/deploy.sh`; the Vercel projects are redirects to it. See [docs/deployment.md](docs/deployment.md).
4. **audit-dashboard is Next.js 16** — newer than training data; read `audit-dashboard/node_modules/next/dist/docs/` before touching Next APIs.
5. **One login portal:** everyone signs in at **physician-ui** (Google or email+password); admins/auditors/superadmins go on to the audit-dashboard at `/audit`, on the same origin, which reads the session the Portal stored in `localStorage` (`clics_token`). No token travels in a URL: the dashboard's `/audit/login` drops a `?token=` unread, and without a stored session sends the visit to the Portal's `/login`. Locally, use `http://localhost:3080` (`npm run dev`'s one-origin proxy) for the handoff. The **CLICS token IS the Supabase session access token** (`verifyJwt` validates it via `auth.getUser`) — NEVER call `sbClient.auth.signOut()` after storing it (gotrue `/logout` revokes the session → every API call 401s). Onboarding = Google self-signup + invites; License No./TMC verification was retired. See [docs/roles.md](docs/roles.md).
6. **Invite email goes via the Resend HTTPS API** (`RESEND_API_KEY`), not SMTP — Railway egress blocks outbound SMTP. Sandbox delivers only to the account owner's address until a sending domain is verified; everyone else gets the copy-link fallback.

## Commands (repo root; not an npm workspace)

```bash
npm run install:all   # every layer's deps
npm run dev           # backend :3001, rimpl :3003, portal :3000, dashboard :3002 (also .claude/launch.json)
                      # ⚠ local .env = the PROD Supabase; the backend's eval drain runs unless NODE_ENV=test
                      #   (backend/src/index.js:133) → it scores queued PLEs (DB writes + AI spend). Read-only
                      #   driving: .claude/skills/verify-clics/bin/verify-clics launch
npm run test:all      # hermetic: backend, rimpl, license-verifier, dashboard jest
# dashboard blocking gates: cd audit-dashboard && npx tsc --noEmit && npm run lint
```

## Team Orchestration Rules (subagents)

Five CLICS-tuned subagents live in `.claude/agents/`. Prefer them over generic agents (`Explore`, `general-purpose`, `code-reviewer`) — each has the 4 layers, the critical rules, and the exact test/deploy commands baked in. Claude auto-delegates on match, or invoke by name. Each may spawn up to 3 sonnet helpers for a large task (nesting verified 2026-10-26) and keeps a project memory in `.claude/agent-memory/<agent>/MEMORY.md`; for an exhaustive multi-agent fan-out use `/code-review ultra` or a top-level Workflow instead.

| Agent | Use for | Access |
|-------|---------|--------|
| **clics-explorer** | Understand/trace how something works; "where does X live / how does Y flow" | read-only |
| **clics-reviewer** | Review a diff / PR / file — bugs, security, a11y + contrast, PII-leak, token drift | read-only |
| **clics-verifier** | Run the hermetic suites + `tsc` + `lint` + responsive gates → green/red matrix | read-only |
| **clics-rimpl** | Any change to the rimpl PII/AI boundary, PII filter, Claude relay, or PIS-7 prompts/rubric | edits + tests |
| **clics-frontend** | Feature / UI work in physician-ui (no-build portal) or audit-dashboard (Next 16) | edits + tests |

**Routing:** understand-first → `clics-explorer`. rimpl / PII / rubric change → `clics-rimpl`. Front-end change → `clics-frontend`. Backend-only change → edit directly (no layer specialist). After any change lands → `clics-reviewer`, then `clics-verifier`.

**Default feature pipeline:** `clics-explorer` (scope it) → implement (`clics-rimpl` / `clics-frontend` / direct) → `clics-reviewer` (audit the diff) → `clics-verifier` (prove green). Don't skip the review→verify tail before declaring done.

**Guardrails:** the three read-only agents never edit. `clics-verifier` never runs the money-spending / prod-mutating live smokes (`scripts/smoke/go-live-smoke.js`, role-chain, e2e) unless explicitly told. `clics-rimpl` must run `cd rimpl && npm test` (adversarial PII-leak suite) after any change and keep the dual-source PIS-7 rubric in sync (`rimpl/src/lib/prompts.js` ↔ `audit-dashboard/lib/pis7-rubric.ts`).

> These subagents are **local** Claude Code tooling in the gitignored `.claude/agents/` — not committed to the repo. If your checkout lacks them, ask Claude to recreate them from this section.

## Subagents in the feature loop
poteto-agent writes the code. Repo agents join at fixed points:
- review: after verify and before `gh pr create`, and in /jjstack:doublej. Sort what it finds by Ticket scope in Feature loop.
- spec: during /jjstack:jjflow, ask it the domain-fact questions the grill needs.
- verify: run it during verify, next to the verify skill.
The verify skill here is `.claude/skills/verify-clics/` (read-only scope). Booth Mode facts live in the `clics-booth` skill, preloaded by clics-frontend, clics-rimpl and clics-reviewer.
Effort: picked per task and passed as the Agent call's `effort`; no agent file sets it. `low` to look something up or make a change a check proves; `medium` for ordinary review, verify and build work; `high` when the task touches auth, roles, secrets or other security, PII, consent, money, a schema or migration, or concurrency, or its answer settles a design choice. A skill that names an effort for the call wins.

| Agent | Role | Covers |
|---|---|---|
| clics-reviewer | review | every diff: bugs, security, PII leak, rubric drift, blinding, a11y/contrast, Thai type, tokens, Booth Mode |
| clics-explorer | spec | cross-layer "where/how/why" questions, doc-vs-code drift |
| clics-rimpl | spec | rimpl, PII, PIS-7 rubric, provider routing, calibration provenance, booth turns: `rimpl/`, `audit-dashboard/lib/pis7-rubric.ts` |
| clics-frontend | spec | portal + dashboard conventions, booth kiosk: `physician-ui/`, `audit-dashboard/` |
| clics-verifier | verify | hermetic suites, tsc, lint, responsive/readability gates |

## Learning loop
/jjstack:doublej reflects once per spec, when the spec closes, and only when its gates left evidence (a FAIL, a fix round,
a parked or BLOCKED PR, a correction from me). The same steps run whenever I correct an agent (a ticket session does not
reflect: doublej sees what its review caught):
1. Draft lessons from the record (the gate's state file and posted comments, or my correction), never from a whole transcript.
   Steps 2-4 decide where a lesson lands and how it ships; nothing under `plugins/cache/` is edited.
2. Agents propose lessons in their final reports and never write their own memory. Route a lesson about a
   repo agent's domain to that agent's memory in `.claude/agent-memory/<agent>/`; you, the parent, write it
   on step 4's branch. Edit the agent file itself only when its role or scope changes.
   A lesson about how to gate, verify, fix or ship (not a domain fact) goes to `.claude/skills/lessons/`,
   one file per lesson, by jjstack's `lessons` skill; jjstack's own skills are never edited from here.
   A lesson that recurs, or that more than one agent needs, moves to the domain skill's `references/` and
   leaves memory in the same edit. A lesson that would push a file over the budgets in jjstack's
   agent-architecture standard lands in a `references/` file, with an index line.
3. Prune as you add: read the whole file a lesson lands in and cut, in the same edit, lines it replaces
   or contradicts, repeats, and lines stale against the code. The PR body shows the additions and cuts together,
   each as exact text: my merge is the approval.
4. Ship them as one small `chore(agents): lessons from #<spec>` PR cut from origin/main, never on a ticket branch:
   lessons on parallel ticket branches collide in the same `.claude/**` files. No gate reviews or merges that PR: I do.
   A lesson whose file an open PR also edits waits for that PR to merge.
   **CLICS exception:** `.claude/` is gitignored here, so agent files, skills and memory are local-only. There is no PR:
   show the additions and cuts together as exact text, wait for my approval, back up `.claude/agents/`,
   `.claude/agent-memory/` and `.claude/skills/` before a batch edit, then apply them in place.

An agent that still has a `memory:` field can write into the checkout it runs in, despite step 2. After any
repo-agent run, list each write under `.claude/agent-memory/` (path plus one line) in your reply, and ship it
with the step-4 PR or name it as held for me.

A mistake made twice goes to /pstack:correct instead, which enforces it in the code.

## Repo lessons
`.claude/skills/lessons/` holds this repo's own lessons (R###): what its gates, fixes and my corrections taught about
this repo. Every session reads `.claude/skills/lessons/INDEX.md` before it starts work, and the lesson files whose line
bears on that work. A correction from me in any session (a ticket, a gate, a plain chat) becomes the next R### here,
shipped by step 4's PR. A lesson stays here by default: one repo's trouble is fixed in that repo, not in jjstack.
It goes up to jjstack only when the same rule is an R### in two or more repos (`/jjstack:doublej #<spec> promote`),
or when it proves a jjstack line false: then file it as an issue on jjnnaappaatt/jjstack, and never edit jjstack from here.

## Feature loop
1. /jjstack:jjflow <idea>: grill, spec issue, tickets. The grill asks me everything about the plan: its last answers set the slices and the spec's `Merge:` line. A question that comes up later reaches me in `Watch #<spec>`. jjflow then starts one session per ticket and one /jjstack:doublej gate for the spec.
2. A ticket session runs /pstack:poteto-mode implement #<ticket> and ends at its PR. From there /jjstack:doublej owns CI, review threads and fixes.
3. /jjstack:doublej #<spec> reviews each PR by its ticket's tier, fixes what fails (two rounds a ticket, then the PR is parked, open with a `jjstack gate: parked` comment; a PR too big to fix goes back to its ticket) and starts the tickets a merge unblocks.
4. Merges follow the spec's `Merge:` line: `auto` merges the PRs the gate proved clean, `auto-partial` also those proved only on a stand-in (their unproven lines listed in the verdict comment and the spec's closing notes); under `pick`, and for any PR that is not clean, I pick.
Ticket scope: one ticket, one PR. Fix in that PR only what fails today against the ticket's acceptance criteria or a repo invariant. A problem main already has is this PR's to fix when the PR copies it, moves it or newly reaches it, as the gate blocks on those; it is never "pre-existing" then. A repo invariant outranks an acceptance line: when a line (parity with main, the same output as before) would keep an invariant broken, fix the code, change that line's test, and name the conflict beside the line in the PR body. Hardening, a risk from some later edit, and any other finding, from any reviewer, go under a `Not in this PR` heading in the PR body, one line each with file and line; a ticket session files no issue for them. /jjstack:doublej fixes the small ones on the PR and lists the rest in the spec's closing comment; none becomes an issue. An acceptance line never goes there. A new session or PR starts only when I ask for one. A bug outside the ticket that cannot wait comes to me as a question, with its issue already filed. Judge "cannot wait" by naming every live path the bug or finding breaks, and whether it bites before the next /jjstack:jjflow round or a fixed field date. A broken sign-in, claim or token link always cannot wait.
Merge default: auto-partial
Lessons: see Learning loop. Repeated mistakes: /pstack:correct
Canary (/jjstack:setup 2026-11-29): verify-clics caught three planted portal faults (portal-forgot-link, portal-back-links, portal-signout) with two controls proven (`.claude/skills/verify-clics/CANARY.md`). The first run that day missed a forgot link to `/forgotten` (a substring match); the check now requires exactly `/forgot` and a 200, and sign-out no longer expects the pre-#429 dashboard hop. Only the portal stand-in runs in a worktree; the gate hook refuses `npx serve` in a verifier, so the parent starts it. The browser driver runs only outside the Bash sandbox, through its `excludedCommands` entry.

## Agent skills

Configuration the `mattpocock-skills` engineering skills read. Distinct from the CLICS subagents
above: those are project-local reviewers/verifiers, these are workflow skills (`to-tickets`,
`triage`, `to-spec`, `wayfinder`) that need to know where issues live.

### Issue tracker

GitHub Issues on `CLICS-TH/clics`, via the `gh` CLI. **Never put PII, IRB content, or manuscript
text in an issue.** See [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

The five canonical labels, unchanged. `wontfix` already exists in the repo and is reused.
See [docs/agents/triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Single-context: [`GLOSSARY.md`](GLOSSARY.md) (the glossary) + [`docs/adr/`](docs/adr/) (ADRs 0001–0017).
See [docs/agents/domain.md](docs/agents/domain.md).

## Documentation index

The per-doc table (state, architecture, roles, deployment, testing, booth runbooks) and the ADR list with its read-before cues are in [docs/agent-context/documentation-index.md](docs/agent-context/documentation-index.md). Read it to find the doc for an area, and before touching Booth Mode, sign-in, PostgREST grants or any backend→RIMPL network path: the ADRs it lists govern those.
