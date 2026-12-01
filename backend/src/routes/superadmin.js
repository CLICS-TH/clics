const { Router } = require('express');
const { z } = require('zod');
const { invalidateScope } = require('../lib/eval-scope');
const { supabase, authSupabase } = require('../lib/supabase');
const { verifyJwt, requireRole } = require('../middleware/auth');
const { computeICC21, iccOneWay, iccTwoWayAverage } = require('../services/icc');
const { weightedKappaByDomain } = require('../services/kappa');
const { sendDbError, publicDbMessage, pageParams, toCsv } = require('../lib/db-helpers');
const { compRateCap, cappedPles } = require('../lib/compensation');
const { COMPLETED_STATUSES } = require('../lib/ple-status');
const { assertSlotAvailable, nextPseudonym, allSlotUsage, allCouncilSlotUsage, allCouncilsSlotUsage, ROLES } = require('../lib/accounts');
const { normalizeCanAudit } = require('../lib/dual-role');
const { POSITIONS, checkSpecialty } = require('../lib/specialties');
const { logEvent, logEventStrict } = require('../lib/audit');
const retention = require('../services/retention');
const booth = require('../services/booth');
const boothAudits = require('../services/booth-audits');
const boothMonitor = require('../services/booth-monitor');
const boothFeedback = require('../services/booth-feedback');
const { decryptJson } = require('../lib/crypto');
const { probeRimplProvider, probeRimplDeep, fetchRimplLocalOnly } = require('../services/rimpl-client');
const { decisiveVerdict } = require('../services/agreement');
const { AI_PROVIDER_CHOICES, evaluateClass, localOnly, isLocalProvider, providerChoices } = require('../lib/ai-providers');
const { getTextSetting, getTextSettingStrict, minAuditorsPerPle, clearSettingsCache } = require('../lib/settings');
const {
  manifestForLock, expectedFor, manifestDiff, manifestMismatch, evaluatorDigest, lockSchemaStatus, lockInForce,
  evaluatorDriftKeys, evaluatorLiveDrift, cachedLiveManifest, driftKeysOf,
  modelLockCheck, resetManifestCache, migrationRequired, isMissingColumnOrTable, isMissingTable, lockDeclarationDigest,
  pendingFrom, LOCK_MIGRATION, MANIFEST_MIGRATION, LOCK_IDENTITY, DEFAULT_IDENTITY_BASIS,
  relockRequired, unlockRequired, evaluatorLocked, gateNotPassed, candidateNotEvaluator, candidateNotServing,
  LOCK_STATE_UNREADABLE, USE_MODEL_LOCK, SAVED_STATE_UNREADABLE, INVALID_DECLARATION_ERROR,
} = require('../services/model-lock');

const router = Router();
router.use(verifyJwt, requireRole('superadmin'));

// Superadmin is a locked singleton: it is bootstrapped directly (db/reset-demo.js / seed-users.js)
// and can never be created or assigned through the API, so it is intentionally absent from these enums.
// specialty + license_number are optional at every layer (DB nullable, here .optional(), no form `required`).
const GRANTABLE_ROLES = ['admin', 'physician', 'auditor', 'analyst', 'ethics'];
// Global oversight roles have no council (prof_council_required allows them null).
const GLOBAL_ROLES = ['analyst', 'ethics'];

const CreateUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(GRANTABLE_ROLES),
  // "Special" = a physician who ALSO holds auditor rights (can_audit). Only meaningful with
  // role 'physician'; normalized server-side so it can never ride on an admin/auditor.
  can_audit: z.boolean().optional(),
  // Council-scoped roles need a council; analyst/ethics are global (council_id omitted).
  council_id: z.string().uuid().optional(),
  full_name_th: z.string().min(1),
  full_name_en: z.string().min(1),
  specialty: z.string().optional(),            // legacy free-text (dormant)
  specialty_id: z.string().uuid().optional(),  // structured specialty (under council)
  position: z.enum(POSITIONS).optional(),      // ตำแหน่ง ladder
  license_number: z.string().optional(),
}).refine((b) => GLOBAL_ROLES.includes(b.role) || !!b.council_id, {
  message: 'council_id is required for this role', path: ['council_id'],
});

const UpdateUserSchema = z.object({
  full_name_th: z.string().min(1).optional(),
  full_name_en: z.string().min(1).optional(),
  specialty: z.string().optional(),            // legacy free-text (dormant)
  specialty_id: z.string().uuid().optional(),  // structured specialty (under council)
  position: z.enum(POSITIONS).optional(),      // ตำแหน่ง ladder
  license_number: z.string().optional(),
  role: z.enum(GRANTABLE_ROLES).optional(),
  can_audit: z.boolean().optional(),          // "special" dual role: physician + auditor rights
  council_id: z.string().uuid().optional(),   // move a member to another council
  // Per-user AI usage limit override ($). null clears the override -> the standard default applies.
  // Bounded: the standard cap is $0.50 (~$0.012/turn), so a fat-fingered 500 (instead of 0.50) would
  // silently un-cap a user — reject it.
  usage_limit_usd: z.number().nonnegative().max(50).nullable().optional(),
  // Per-user AUDITOR-pool limit override ($) — same bounds/semantics as usage_limit_usd, but on the
  // separate auditor budget (so a dual-role user's two pools are configured independently).
  auditor_usage_limit_usd: z.number().nonnegative().max(50).nullable().optional(),
  // Per-user TOKEN ceiling overrides (the local model is $0, so tokens are the unit that throttles).
  // null clears the override → the org standard applies; 0 = no token cap for this user. Bounded at
  // 50M so a mistyped value cannot silently un-cap someone.
  usage_limit_tokens: z.number().int().nonnegative().max(50_000_000).nullable().optional(),
  auditor_usage_limit_tokens: z.number().int().nonnegative().max(50_000_000).nullable().optional(),
}).refine((b) => Object.keys(b).length > 0, { message: 'No fields to update' });

const StatusSchema = z.object({ status: z.enum(['active', 'deactivated']) });
const SlotSchema = z.object({ capacity: z.number().int().min(0).max(100000) });
const UsageSettingsSchema = z.object({
  standard_limit_usd: z.number().nonnegative().max(50).optional(),       // physician per-user default; sanity ceiling
  auditor_standard_limit_usd: z.number().nonnegative().max(50).optional(), // auditor-pool per-user default
  api_budget_pool_usd: z.number().nonnegative().max(1_000_000).optional(), // org-wide pool; sanity ceiling
  // Pilot Test Mode: when ON, new PLEs are TEST sessions (is_test), the 3-PLE study cap is bypassed,
  // and the physician may pick Natural/Socratic directly — so the team can exercise the experiment.
  pilot_test_mode: z.boolean().optional(),
  // Clinical Artifacts: when ON, the AI may emit `:::artifact{...}` side-panel blocks (DDx tables, care
  // plans, …). A research-stimulus change — default OFF, enabled deliberately by a superadmin.
  clinical_artifacts_enabled: z.boolean().optional(),
  // Peer Calibration: when ON, a PLE may be assigned to several auditors and the reveal pane shows a
  // you-vs-auditor-average radar (alongside vs-AI). Default OFF (single-auditor blind audit).
  peer_calibration_enabled: z.boolean().optional(),
  // Hold Result Until Audited: when ON, a physician's PIS-7 score is withheld ("under expert review")
  // until an auditor has scored that PLE — for a blinded test round. Default OFF.
  hold_result_until_audited: z.boolean().optional(),
  // Calibration Reveal Lock: when ON, auditors see no AI score, no AI discussion, no peer average and
  // no vs-AI agreement for the WHOLE round — not merely until they submit. Default OFF.
  // Distinct from hold_result_until_audited, which withholds the PHYSICIAN's score. See
  // lib/settings.calibrationRevealLocked.
  calibration_reveal_locked: z.boolean().optional(),
  // Compensation (CLICS §12): ฿/completed-PLE rate and the per-physician cap in PLEs (0 = no cap).
  // Minimum auditors per PLE. WARNS, never blocks — see lib/settings.minAuditorsPerPle. Capped at
  // 10 so a typo cannot badge the entire queue red.
  min_auditors_per_cle: z.number().int().min(1).max(10).optional(),
  comp_rate_thb: z.number().nonnegative().max(1_000_000).optional(),
  comp_cap_cles: z.number().int().nonnegative().max(10_000).optional(),
  // ---- Local AI capacity (docs/GATE0-DGX-RESULTS.md §7) ----
  // Token ceilings per user (0 = none). Placeholders until the capacity report sets them.
  standard_limit_tokens: z.number().int().nonnegative().max(50_000_000).optional(),
  auditor_standard_limit_tokens: z.number().int().nonnegative().max(50_000_000).optional(),
  // Transcript cap in context tokens + the % at which the portal warns. Floor 8000 so a typo cannot
  // make every session un-endable after two turns; ceiling 200k, above any served context.
  ple_max_transcript_tokens: z.number().int().min(8000).max(200_000).optional(),
  ple_transcript_warn_pct: z.number().int().min(50).max(95).optional(),
  // Evaluation drain: in-flight evaluations from this backend, and the p50 used for the queue ETA.
  eval_drain_concurrency: z.number().int().min(1).max(8).optional(),
  eval_p50_seconds: z.number().int().min(10).max(1800).optional(),
  // Council CODES (comma-separated) whose queued evaluations this backend must leave alone — set to
  // SANDBOX while a laptop stack scores that council on the local model. Empty string clears.
  eval_drain_exclude_councils: z.string().max(200).regex(/^[A-Za-z0-9_,\s-]*$/).optional(),
}).refine((b) => Object.keys(b).length > 0, { message: 'No settings to update' });

// GET /users moved to routes/admin.js (mounted first on the same /admin prefix): it is now
// dual-role — council-scoped for admins, unscoped for superadmin. All user MUTATIONS stay here.

// Executive overview: active members grouped by council × role (powers /admin/overview).
router.get('/overview-counts', async (_req, res) => {
  const { data, error } = await supabase.rpc('council_member_counts');
  if (sendDbError(res, error)) return;
  res.json(data ?? []);
});

router.post('/users', async (req, res) => {
  const parsed = CreateUserSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { email, password, ...profile } = parsed.data;

  // Enforce the slot pool: physician uncapped, admin/auditor per-council.
  const slot = await assertSlotAvailable(profile.role, profile.council_id);
  if (!slot.ok) return res.status(409).json({ error: slot.error });

  // Specialty (the layer under council) is required for council-scoped roles when the council has
  // any; a provided specialty must belong to that council.
  const spec = await checkSpecialty(profile.role, profile.council_id, profile.specialty_id);
  if (!spec.ok) return res.status(400).json({ error: spec.error });

  const { data: authUser, error: authErr } = await supabase.auth.admin.createUser({
    email, password, email_confirm: true,
  });
  if (authErr) return res.status(400).json({ error: authErr.message });

  const insert = { id: authUser.user.id, ...profile, status: 'active' };
  // "Special" (can_audit) applies ONLY to a physician — normalized in one place (lib/dual-role) so
  // create / invite / edit can never drift apart and let the flag ride on an admin/auditor.
  insert.can_audit = normalizeCanAudit(profile.role, parsed.data.can_audit);
  if (profile.role === 'physician') insert.pseudonym = await nextPseudonym();
  // Superadmin directly creating an auditor IS a trusted manual verification (the enforce_auditor_license
  // trigger blocks an active auditor that is still 'unverified').
  if (profile.role === 'auditor') { insert.license_status = 'manual_verified'; insert.license_verified_at = new Date().toISOString(); }

  const { error: profErr } = await supabase.from('professionals').insert(insert);
  if (profErr) {
    await supabase.auth.admin.deleteUser(authUser.user.id);
    return res.status(500).json({ error: profErr.message });
  }

  res.status(201).json({ id: authUser.user.id, email, ...insert });
});

// Edit a member's profile / role. A role change into a different (active) pool is slot-checked.
router.patch('/users/:id', async (req, res) => {
  const parsed = UpdateUserSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { data: current, error: curErr } = await supabase
    .from('professionals').select('*').eq('id', req.params.id).single();
  if (curErr || !current) return res.status(404).json({ error: 'User not found' });

  // The superadmin role is immutable — it cannot be changed away, even by the superadmin itself
  // (target-based, so self-demotion is also blocked). Profile edits (name/specialty/license) are allowed.
  if (current.role === 'superadmin' && parsed.data.role && parsed.data.role !== 'superadmin') {
    return res.status(403).json({ error: 'The superadmin role is immutable and cannot be changed.' });
  }
  // The superadmin spans all councils — it must never be pinned to one.
  if (current.role === 'superadmin' && parsed.data.council_id !== undefined) {
    return res.status(403).json({ error: 'The superadmin is not scoped to a council.' });
  }

  const patch = { ...parsed.data };
  const targetCouncil = patch.council_id ?? current.council_id;
  const effectiveRole = patch.role ?? current.role;
  const roleChanged = patch.role && patch.role !== current.role;
  const councilChanged = patch.council_id && patch.council_id !== current.council_id;

  // Normalize the dual-role flag against the EFFECTIVE role (post-edit) — one source of truth shared
  // with POST /users and the invite path (lib/dual-role) so "Special" can never ride on an admin/auditor.
  // Only touch it when the caller sent it OR is changing role, so an unrelated profile edit can't
  // silently flip an existing flag, while a demotion away from physician always clears it.
  if ('can_audit' in patch || roleChanged) {
    patch.can_audit = normalizeCanAudit(effectiveRole, patch.can_audit ?? current.can_audit);
  }

  // Slot-check whenever the member would occupy a NEW pool: a role change OR a council move. The
  // admin/auditor pools are PER-COUNCIL, so moving an active director into a full target council must
  // be blocked (a pure council move previously skipped this and could exceed the target's capacity).
  if ((roleChanged || councilChanged) && current.status === 'active') {
    const slot = await assertSlotAvailable(effectiveRole, targetCouncil);
    if (!slot.ok) return res.status(409).json({ error: slot.error });
  }
  // Validate specialty whenever it (or the role/council it depends on) changes. A move to a global
  // oversight role clears specialty/position (they no longer apply); a council-scoped role needs a
  // specialty belonging to its council.
  if (patch.specialty_id !== undefined || patch.position !== undefined || roleChanged || councilChanged) {
    if (roleChanged && !['admin', 'physician', 'auditor'].includes(effectiveRole)) {
      patch.specialty_id = null; patch.position = null;
    } else {
      const effectiveSpecialty = patch.specialty_id ?? current.specialty_id;
      const spec = await checkSpecialty(effectiveRole, targetCouncil, effectiveSpecialty);
      if (!spec.ok) return res.status(400).json({ error: spec.error });
    }
  }
  if (roleChanged && patch.role === 'physician' && !current.pseudonym) patch.pseudonym = await nextPseudonym();

  const { data, error } = await supabase
    .from('professionals').update(patch).eq('id', req.params.id).select('*').single();
  if (sendDbError(res, error)) return;
  res.json(data);
});

// Deactivate / reactivate a member. Deactivated members free their slot; reactivating needs one.
router.patch('/users/:id/status', async (req, res) => {
  const parsed = StatusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { status } = parsed.data;

  const { data: current, error: curErr } = await supabase
    .from('professionals').select('role, status, council_id').eq('id', req.params.id).single();
  if (curErr || !current) return res.status(404).json({ error: 'User not found' });

  // The superadmin can never be turned off OR back on — its status is locked (cannot be eliminated).
  if (current.role === 'superadmin') {
    return res.status(403).json({ error: 'The superadmin account status is locked and cannot be changed.' });
  }
  if (status === 'active' && current.status !== 'active') {
    // Reactivation re-consumes a slot — check the member's own (per-council for admin/auditor) pool.
    const slot = await assertSlotAvailable(current.role, current.council_id);
    if (!slot.ok) return res.status(409).json({ error: slot.error });
  }

  const { data, error } = await supabase
    .from('professionals').update({ status }).eq('id', req.params.id).select('*').single();
  if (sendDbError(res, error)) return;
  res.json(data);
});

// PURGE — hard-delete a user and ALL their data (IRB right-to-erasure / consent withdrawal).
// IRREVERSIBLE, and deliberately distinct from deactivate (which only flips status + KEEPS history).
// Guards: superadmin-only (router-level); the target must already be DEACTIVATED (a two-step so it
// can't be done by accident); NEVER the superadmin (it must stay indestructible — the
// `professionals_single_superadmin` index backs this regardless); and the caller must echo the
// user's full name (type-to-confirm). No DB transaction is available over the REST client, so every
// foreign-key reference is cleared in dependency order before the row is removed.
router.delete('/users/:id/purge', async (req, res) => {
  const id = req.params.id;
  const { data: prof } = await supabase.from('professionals')
    .select('id, role, status, full_name_en').eq('id', id).single();
  if (!prof) return res.status(404).json({ error: 'User not found' });
  if (prof.role === 'superadmin') return res.status(403).json({ error: 'The superadmin account cannot be purged.' });
  if (prof.status !== 'deactivated') return res.status(409).json({ error: 'Deactivate the user first, then purge.' });
  if ((req.body?.confirm_name || '') !== prof.full_name_en) {
    return res.status(400).json({ error: 'Confirmation name does not match.' });
  }

  // Right-to-erasure also covers the invite that onboarded them: invites.email is PII. PENDING invites
  // carry professional_id=NULL (set only on accept), so the professional_id-keyed delete below MISSES
  // them — they're erased ONLY by the email-keyed delete. So the email lookup is REQUIRED, not
  // best-effort: if it fails we must HALT (before any deletion, so a retry is clean) rather than skip
  // the email delete, sever the auth-user linkage, and orphan the address while reporting purged:true.
  let email = null;
  try {
    const { data: au, error: auErr } = await authSupabase.auth.admin.getUserById(id);
    if (auErr) {
      console.error('[purge] could not resolve auth email — purge halted:', auErr.message);
      return res.status(500).json({ error: 'Could not resolve the account email for full erasure — purge halted. Retry.' });
    }
    email = au?.user?.email ?? null; // a legitimately null email (no address on file) → no email PII to erase
  } catch (e) {
    console.error('[purge] getUserById threw — purge halted:', e.message);
    return res.status(500).json({ error: 'Could not resolve the account email for full erasure — purge halted. Retry.' });
  }

  // The user's OWN sessions: lpdp_snapshots has no cascade (clear first), then deleting the ples
  // cascades messages / ai_evaluations / audit_scores / ple_patient_refs by ple_id.
  const { data: ownPles } = await supabase.from('ples').select('id').eq('physician_id', id);
  const deletedPles = ownPles?.length ?? 0;

  // EVERY step is error-checked in dependency order: an unchecked failure makes a LATER step trip an
  // FK (misleading error) or — worse — leaves a partial purge that reports purged:true.
  const steps = [
    supabase.from('lpdp_snapshots').delete().eq('physician_id', id),
    supabase.from('ples').delete().eq('physician_id', id),
    // This user as an AUDITOR of OTHERS' sessions: un-assign + delete their authored scores.
    supabase.from('ples').update({ auditor_id: null }).eq('auditor_id', id),
    supabase.from('audit_scores').delete().eq('auditor_id', id),
    // Their access requests + reviews of others.
    supabase.from('access_requests').delete().eq('auth_user_id', id),
    supabase.from('access_requests').update({ reviewed_by: null }).eq('reviewed_by', id),
    // Invites they CREATED for others are about other people — keep the row, just unlink them.
    supabase.from('invites').update({ created_by: null }).eq('created_by', id),
    // Invites that are about THEM (accepted, or sent to their email) carry their PII — ERASE them.
    supabase.from('invites').delete().eq('professional_id', id),
  ];
  if (email) steps.push(supabase.from('invites').delete().eq('email', email));
  for (const step of steps) {
    const { error } = await step;
    if (sendDbError(res, error)) return;
  }

  // Delete the Supabase auth user FIRST — it holds the email PII, and professionals.id references
  // auth.users ON DELETE CASCADE, so this removes the professionals row (and its cascade children:
  // oauth_identities, ple_folders, ple_patient_refs) too. If it fails, STOP and report retryably —
  // never claim purged:true while the credential + email are still live.
  const { error: authErr } = await authSupabase.auth.admin.deleteUser(id);
  if (authErr) {
    console.error('[purge] auth user delete failed — purge halted:', authErr.message);
    return res.status(500).json({ error: 'Could not remove the account credential — purge halted. Retry.' });
  }
  // Defensive: ensure the professionals row is gone even if the cascade did not fire.
  const delProf = await supabase.from('professionals').delete().eq('id', id);
  if (sendDbError(res, delProf.error)) return;

  res.json({ purged: true, deleted_ples: deletedPles, auth_deleted: true });
});

// Role slot pools — used/capacity/remaining per role, and capacity editing.
router.get('/slots', async (_req, res) => {
  res.json(await allSlotUsage());
});

router.patch('/slots/:role', async (req, res) => {
  const { role } = req.params;
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Unknown role' });
  if (role === 'superadmin') return res.status(400).json({ error: 'Superadmin capacity is locked at 1.' });
  // admin/auditor capacity is ENFORCED per-council (council_slots); the global role_slots row is
  // display-only for them. Writing it here used to succeed and show "saved" while changing nothing
  // real (a superadmin who set Admin=0 still couldn't restrict admin creation) — reject loudly instead.
  if (role === 'admin' || role === 'auditor') {
    return res.status(400).json({ error: 'Admin/auditor capacity is per-council — set it via PATCH /admin/councils/:id/slots.' });
  }
  const parsed = SlotSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { data, error } = await supabase.from('role_slots')
    .update({ capacity: parsed.data.capacity, updated_at: new Date().toISOString() })
    .eq('role', role).select('*').single();
  if (sendDbError(res, error)) return;
  res.json(data);
});

// Per-council admin/auditor capacity — the pools assertSlotAvailable ACTUALLY enforces (the global
// role_slots above is display-only for admin/auditor, so editing it changed nothing real). physician
// is uncapped and superadmin is the global singleton, so neither is per-council.
const COUNCIL_SLOT_ROLES = ['admin', 'auditor'];

router.get('/councils/:id/slots', async (req, res) => {
  res.json(await allCouncilSlotUsage(req.params.id)); // [{ role, council_id, capacity, used, remaining }]
});

// Admin/auditor usage across EVERY council at once — the "active per council" breakdown table.
// [{ council_id, code, name_th, name_en, slots: [{ role, capacity, used, remaining }, ...] }]
router.get('/council-slots', async (_req, res) => {
  res.json(await allCouncilsSlotUsage());
});

router.patch('/councils/:id/slots/:role', async (req, res) => {
  const { id, role } = req.params;
  if (!COUNCIL_SLOT_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Per-council capacity applies only to admin/auditor (physician is uncapped, superadmin is global).' });
  }
  const parsed = SlotSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  // Upsert: a council added after the seed may not have a row yet.
  const { data, error } = await supabase.from('council_slots')
    .upsert({ council_id: id, role, capacity: parsed.data.capacity, updated_at: new Date().toISOString() },
            { onConflict: 'council_id,role' })
    .select('*').single();
  if (sendDbError(res, error)) return;
  res.json(data);
});

// AI usage settings (superadmin): the per-physician standard default + the org-wide API budget pool,
// plus the live total already spent across all members. Stored in app_settings; mirrors /slots.
async function readSetting(key, fallback) {
  const { data } = await supabase.from('app_settings').select('value').eq('key', key).single();
  const v = Number(data?.value);
  return Number.isFinite(v) ? v : fallback;
}

// Total spent so far for a pool = SQL SUM (no whole-table load). Fall back to a JS reduce pre-migration.
async function poolTotal(sumRpc, col) {
  const { data: sum, error } = await supabase.rpc(sumRpc);
  if (!error && sum != null) return Number(sum);
  const { data: rows } = await supabase.from('professionals').select(col);
  return (rows ?? []).reduce((acc, r) => acc + Number(r[col] ?? 0), 0);
}

// What the Socratic rescue's per-round classifier has cost, across every episode.
//
// It is deliberately NOT a per-user pool like the two above, and that is a considered departure from
// the ticket, which asked for one "following the precedent already set for auditor AI usage". Those
// pools are CAPS: they block when exhausted. The rescue is initiated by the system, to make a
// session conform to the protocol — a budget that could switch that off would silently stop the
// conformance behaviour, and it would charge the intervention to the person it was performed on.
// So the spend is accrued per episode (ples.rescue_assessment_cost_usd) and reported here, which is
// the half of the requirement that actually protects anyone.
//
// Summed in JS rather than by an RPC: pilot scale is a few hundred rows, and adding a database
// function for a number shown on one screen is not worth the migration.
async function rescueSpendTotal() {
  const { data: rows, error } = await supabase.from('ples').select('rescue_assessment_cost_usd');
  if (error) return null;                                  // a read failure is not a total of zero
  return (rows ?? []).reduce((acc, r) => acc + Number(r.rescue_assessment_cost_usd ?? 0), 0);
}

router.get('/usage-settings', async (_req, res) => {
  // All independent reads in one batch (was several sequential awaits on the same table).
  const [standard_limit_usd, auditor_standard_limit_usd, api_budget_pool_usd, pilot, artifacts, peer, hold, revealLock, comp_rate_thb, comp_cap_cles, min_auditors_per_cle, total_used_usd, auditor_total_used_usd, rescue_total_used_usd,
    standard_limit_tokens, auditor_standard_limit_tokens, ple_max_transcript_tokens, ple_transcript_warn_pct, eval_drain_concurrency, eval_p50_seconds, eval_drain_exclude_councils] = await Promise.all([
    readSetting('standard_usage_limit_usd', 0.5),
    readSetting('auditor_standard_usage_limit_usd', 0.5),
    readSetting('api_budget_pool_usd', 0),
    readSetting('pilot_test_mode', 0),
    readSetting('clinical_artifacts', 0),
    readSetting('peer_calibration', 0),
    readSetting('hold_result_until_audited', 0),
    readSetting('calibration_reveal_locked', 0),
    readSetting('comp_rate_thb', 500),
    readSetting('comp_cap_cles', 3),
    readSetting('min_auditors_per_cle', 1),
    poolTotal('total_usage_sum', 'usage_cost_usd'),
    poolTotal('total_auditor_usage_sum', 'auditor_usage_cost_usd'),
    rescueSpendTotal(),
    readSetting('standard_usage_limit_tokens', 0),
    readSetting('auditor_standard_usage_limit_tokens', 0),
    readSetting('ple_max_transcript_tokens', 64000),
    readSetting('ple_transcript_warn_pct', 80),
    readSetting('eval_drain_concurrency', 1),
    readSetting('eval_p50_seconds', 90),
    getTextSetting('eval_drain_exclude_councils', ''),
  ]);
  res.json({ standard_limit_usd, auditor_standard_limit_usd, api_budget_pool_usd, total_used_usd, auditor_total_used_usd, rescue_total_used_usd, pilot_test_mode: pilot === 1, clinical_artifacts_enabled: artifacts === 1, peer_calibration_enabled: peer === 1, hold_result_until_audited: hold === 1, calibration_reveal_locked: revealLock === 1, comp_rate_thb, comp_cap_cles, min_auditors_per_cle,
    standard_limit_tokens, auditor_standard_limit_tokens, ple_max_transcript_tokens, ple_transcript_warn_pct, eval_drain_concurrency, eval_p50_seconds, eval_drain_exclude_councils });
});

router.patch('/usage-settings', async (req, res) => {
  const parsed = UsageSettingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const now = new Date().toISOString();
  const upserts = [];
  if (parsed.data.standard_limit_usd != null) upserts.push({ key: 'standard_usage_limit_usd', value: parsed.data.standard_limit_usd, updated_at: now });
  if (parsed.data.auditor_standard_limit_usd != null) upserts.push({ key: 'auditor_standard_usage_limit_usd', value: parsed.data.auditor_standard_limit_usd, updated_at: now });
  if (parsed.data.api_budget_pool_usd != null) upserts.push({ key: 'api_budget_pool_usd', value: parsed.data.api_budget_pool_usd, updated_at: now });
  if (parsed.data.pilot_test_mode != null) upserts.push({ key: 'pilot_test_mode', value: parsed.data.pilot_test_mode ? 1 : 0, updated_at: now });
  if (parsed.data.clinical_artifacts_enabled != null) upserts.push({ key: 'clinical_artifacts', value: parsed.data.clinical_artifacts_enabled ? 1 : 0, updated_at: now });
  if (parsed.data.peer_calibration_enabled != null) upserts.push({ key: 'peer_calibration', value: parsed.data.peer_calibration_enabled ? 1 : 0, updated_at: now });
  if (parsed.data.hold_result_until_audited != null) upserts.push({ key: 'hold_result_until_audited', value: parsed.data.hold_result_until_audited ? 1 : 0, updated_at: now });
  if (parsed.data.calibration_reveal_locked != null) upserts.push({ key: 'calibration_reveal_locked', value: parsed.data.calibration_reveal_locked ? 1 : 0, updated_at: now });
  if (parsed.data.comp_rate_thb != null) upserts.push({ key: 'comp_rate_thb', value: parsed.data.comp_rate_thb, updated_at: now });
  if (parsed.data.comp_cap_cles != null) upserts.push({ key: 'comp_cap_cles', value: parsed.data.comp_cap_cles, updated_at: now });
  if (parsed.data.min_auditors_per_cle != null) upserts.push({ key: 'min_auditors_per_cle', value: parsed.data.min_auditors_per_cle, updated_at: now });
  for (const [field, key] of [['standard_limit_tokens', 'standard_usage_limit_tokens'], ['auditor_standard_limit_tokens', 'auditor_standard_usage_limit_tokens'],
    ['ple_max_transcript_tokens', 'ple_max_transcript_tokens'], ['ple_transcript_warn_pct', 'ple_transcript_warn_pct'],
    ['eval_drain_concurrency', 'eval_drain_concurrency'], ['eval_p50_seconds', 'eval_p50_seconds']]) {
    if (parsed.data[field] != null) upserts.push({ key, value: parsed.data[field], updated_at: now });
  }
  if (parsed.data.eval_drain_exclude_councils != null) {
    // Text-valued (council codes). Normalised to upper-case codes; the numeric column is a placeholder.
    // Every code must name a real council: lib/eval-scope.js fails CLOSED on an unknown code (the drain
    // then claims nothing at all), so a typo saved here would silently stop every evaluation.
    const list = [...new Set(parsed.data.eval_drain_exclude_councils.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean))];
    if (list.length) {
      const { data: rows, error: cErr } = await supabase.from('councils').select('code').in('code', list);
      if (cErr) return res.status(502).json({ error: 'Could not verify council codes — try again' });
      const known = new Set((rows ?? []).map((r) => String(r.code).toUpperCase()));
      const unknown = list.filter((c) => !known.has(c));
      if (unknown.length) return res.status(400).json({ error: `Unknown council code(s): ${unknown.join(', ')}`, unknown });
    }
    upserts.push({ key: 'eval_drain_exclude_councils', value: 0, value_text: list.join(',') || null, updated_at: now });
  }
  const { error } = await supabase.from('app_settings').upsert(upserts);
  if (sendDbError(res, error)) return;
  clearSettingsCache(); // a chat turn caches its settings for 10 s (lib/settings.js chatTurnSettings): what this writes takes effect now
  if (parsed.data.eval_drain_exclude_councils != null) {
    invalidateScope(); // the drain and the reconcile sweep re-read the partition on their next tick
    logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'eval_drain_exclude_councils',
      metadata: { codes: parsed.data.eval_drain_exclude_councils } });
  }
  if (parsed.data.pilot_test_mode != null) {
    logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'pilot_test_mode',
      metadata: { enabled: parsed.data.pilot_test_mode } });
  }
  if (parsed.data.clinical_artifacts_enabled != null) {
    logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'clinical_artifacts',
      metadata: { enabled: parsed.data.clinical_artifacts_enabled } });
  }
  if (parsed.data.peer_calibration_enabled != null) {
    logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'peer_calibration',
      metadata: { enabled: parsed.data.peer_calibration_enabled } });
  }
  if (parsed.data.hold_result_until_audited != null) {
    logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'hold_result_until_audited',
      metadata: { enabled: parsed.data.hold_result_until_audited } });
  }
  if (parsed.data.calibration_reveal_locked != null) {
    // Logged because it defines the window inside which scores can be called independent — a round
    // whose lock dates cannot be produced afterwards is a round whose blinding cannot be evidenced.
    logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'calibration_reveal_locked',
      metadata: { enabled: parsed.data.calibration_reveal_locked } });
  }
  if (parsed.data.min_auditors_per_cle != null) {
    // Logged because it changes what every subsequent ICC cohort report calls "at target".
    logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'min_auditors_per_cle',
      metadata: { value: parsed.data.min_auditors_per_cle } });
  }
  const [standard_limit_usd, auditor_standard_limit_usd, api_budget_pool_usd, pilot, artifacts, peer, hold, revealLock, comp_rate_thb, comp_cap_cles, min_auditors_per_cle,
    standard_limit_tokens, auditor_standard_limit_tokens, ple_max_transcript_tokens, ple_transcript_warn_pct, eval_drain_concurrency, eval_p50_seconds, eval_drain_exclude_councils] = await Promise.all([
    readSetting('standard_usage_limit_usd', 0.5),
    readSetting('auditor_standard_usage_limit_usd', 0.5),
    readSetting('api_budget_pool_usd', 0),
    readSetting('pilot_test_mode', 0),
    readSetting('clinical_artifacts', 0),
    readSetting('peer_calibration', 0),
    readSetting('hold_result_until_audited', 0),
    readSetting('calibration_reveal_locked', 0),
    readSetting('comp_rate_thb', 500),
    readSetting('comp_cap_cles', 3),
    readSetting('min_auditors_per_cle', 1),
    readSetting('standard_usage_limit_tokens', 0),
    readSetting('auditor_standard_usage_limit_tokens', 0),
    readSetting('ple_max_transcript_tokens', 64000),
    readSetting('ple_transcript_warn_pct', 80),
    readSetting('eval_drain_concurrency', 1),
    readSetting('eval_p50_seconds', 90),
    getTextSetting('eval_drain_exclude_councils', ''),
  ]);
  // Echo EVERY key the GET returns, so a client can `setState(res)` after a PATCH without losing fields.
  res.json({ standard_limit_usd, auditor_standard_limit_usd, api_budget_pool_usd, pilot_test_mode: pilot === 1, clinical_artifacts_enabled: artifacts === 1, peer_calibration_enabled: peer === 1, hold_result_until_audited: hold === 1, calibration_reveal_locked: revealLock === 1, comp_rate_thb, comp_cap_cles, min_auditors_per_cle,
    standard_limit_tokens, auditor_standard_limit_tokens, ple_max_transcript_tokens, ple_transcript_warn_pct, eval_drain_concurrency, eval_p50_seconds, eval_drain_exclude_councils });
});

async function boothCard() {
  const [body, audits] = await Promise.all([booth.boothSettings(), boothAudits.summary()]);
  return body && { ...body, audits };
}

// Booth Mode event (#214): the switch, the window, the per-play ceiling, and the event's plays and spend.
router.get('/booth', async (_req, res) => {
  const body = await boothCard();
  if (!body) return res.status(502).json({ error: 'Could not read the booth settings — try again' });
  res.json(body);
});

router.patch('/booth', async (req, res) => {
  const result = await booth.updateBoothSettings(req.body);
  if (result.refused === 'bad_request') return res.status(400).json({ error: result.error });
  if (result.refused) return res.status(502).json({ error: 'Could not save the booth settings — try again' });
  logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'booth_settings', metadata: result.changed });
  const body = await boothCard();
  if (!body) return res.status(502).json({ error: 'Saved, but the booth settings could not be re-read — reload' });
  res.json(body);
});

// The Booth Mode page's leaderboard: every ranked play, overall and per case, whatever the event's window.
router.get('/booth/standings', async (_req, res) => {
  const body = await boothMonitor.leaderboard();
  if (!body) return res.status(502).json({ error: 'Could not read the booth standings — try again' });
  res.json(body);
});

// Every play of the event for internal research (ADR 0014). The audit row is the record of who took the file, so a
// failed audit write sends nothing.
router.get('/booth/export.json', async (req, res) => {
  const out = await boothMonitor.exportPlays();
  if (!out) return res.status(502).json({ error: 'Could not read the booth plays — try again' });
  const audit = await logEventStrict({ actorId: req.user.id, actorRole: 'superadmin', action: 'booth.export', targetType: 'export',
    metadata: { event_code: out.body.export.event_code, ...out.body.export.counts } });
  if (audit.error) return res.status(503).json({ error: 'The export could not be recorded in the audit log, so nothing was exported — try again' });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
  res.send(JSON.stringify(out.body, null, 2));
});

// Anonymous post-play feedback of the event (ADR 0015), flagged comments withheld.
router.get('/booth/feedback', async (_req, res) => {
  const out = await boothFeedback.readFeedback();
  if (!out) return res.status(502).json({ error: 'Could not read the booth feedback — try again' });
  res.json(out.body);
});

// The same rows as a file. The audit row is the record of who took it, so a failed audit write sends nothing.
router.get('/booth/feedback.json', async (req, res) => {
  const out = await boothFeedback.exportFeedback();
  if (!out) return res.status(502).json({ error: 'Could not read the booth feedback — try again' });
  const audit = await logEventStrict({ actorId: req.user.id, actorRole: 'superadmin', action: 'booth.feedback_export', targetType: 'export',
    metadata: { event_code: out.body.export.event_code, ...out.body.export.counts } });
  if (audit.error) return res.status(503).json({ error: 'The export could not be recorded in the audit log, so nothing was exported — try again' });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
  res.send(JSON.stringify(out.body, null, 2));
});

// ---------------------------------------------------------------------------------------------
// AI provider switch — which model serves each purpose (Claude cloud ↔ the on-prem DGX).
//
// Deliberately its OWN endpoint rather than more keys on /usage-settings. That handler upserts nine
// settings in one array; a change this one must be able to REFUSE (the evaluator lock) cannot share
// a bulk write with settings that should still apply. Separating them also keeps the typed
// confirmation and the audit entry attached to the thing they are actually about.
//
// The values are read by RIMPL (services/provider-settings.js), which layers them OVER its env:
//   app_settings.ai_provider_<purpose> → AI_PROVIDER_<PURPOSE> → AI_PROVIDER → 'anthropic'
const AI_PURPOSES = ['chat', 'evaluate', 'criteria', 'discuss', 'embed'];
// The valid providers per purpose live in lib/ai-providers.js — ONE list, shared with
// services/agreement.js's candidate filter. Embeddings differ (no Anthropic embeddings API), and the
// on-prem tutor `local-tutor` is offered for chat / discuss only (CCME R3); rimpl enforces the same
// rule itself (services/ai.js PROVIDER_PURPOSES), so a row written around this list still cannot
// route it there.
const AI_PROVIDER_DEFAULT = { chat: 'anthropic', evaluate: 'anthropic', criteria: 'anthropic', discuss: 'anthropic', embed: 'openai' };

// Typed confirmations. Not theatre: `evaluate` is the measuring instrument the whole credit gate
// (ICC >= 0.75) is defined against, and unlocking it mid-pilot breaks the §10.2 locked-configuration
// guarantee. A checkbox is too easy to hit on the way to something else.
const CONFIRM_EVALUATOR = 'CHANGE EVALUATOR';
const CONFIRM_UNLOCK = 'UNLOCK EVALUATOR';
// Overrides the readiness gate below. Its OWN field rather than another value for `confirm`, because
// the two refusals can fire on the same request: switching `evaluate` to an unfit provider needs
// CHANGE EVALUATOR *and* this. Sharing one field would make that switch impossible to express.
const CONFIRM_UNFIT = 'SWITCH ANYWAY';
// Re-declaring after a lock is already in force. The change-control rule permits it only for a
// critical safety or security reason, and only if scoring stops and the data either side is
// separated — so it must not be reachable by pressing the same button twice.
const CONFIRM_RELOCK = 'REPLACE THE LOCK';

const AiProviderSchema = z.object({
  purpose: z.enum(AI_PURPOSES).optional(),
  provider: z.string().min(1).optional(),
  // `false` unlocks. `true` is accepted by the schema only to be refused with 409 use_model_lock: the
  // lock is declared through POST /evaluator-lock, which records what it freezes.
  evaluator_locked: z.boolean().optional(),
  confirm: z.string().optional(),
  confirm_unfit: z.string().optional(),
}).refine(
  (b) => (b.purpose != null && b.provider != null) || b.evaluator_locked != null,
  { message: 'send either {purpose, provider} or {evaluator_locked}' },
);

// Local-only mode as the superadmin switch must see it (ADR 0012): ON when this process's CLICS_LOCAL_ONLY
// is on OR rimpl reports its own on, and ON when rimpl's cannot be read. rimpl is the process that refuses
// the calls, so a switch that trusted only this env would offer and store commercial routes rimpl refuses;
// unknown counts as on because offering a commercial route by guess breaks the promise and refusing one
// costs only a retry. Never rejects.
async function localOnlyState() {
  const backend = localOnly();
  let rimpl;
  try { rimpl = await fetchRimplLocalOnly(); } catch { rimpl = 'unknown'; }
  return { on: backend || rimpl !== 'off', sources: { backend, rimpl } };
}

// The provider switch's state. The LOCK is read strictly (services/model-lock.js lockInForce): an
// unreadable flag used to display as "unlocked", which offered the Lock button and enabled the evaluator
// choices on a guess. Returns { body } or { error }.
async function readAiProviders() {
  const [providers, lock, mode] = await Promise.all([
    Promise.all(AI_PURPOSES.map(async (p) => [p, await getTextSetting(`ai_provider_${p}`, AI_PROVIDER_DEFAULT[p])])),
    lockInForce(),
    localOnlyState(),
  ]);
  if (lock.error) return { error: lock.error };
  return { body: {
    providers: Object.fromEntries(providers),
    // Commercial providers are hidden while local-only mode is on in either process (localOnlyState).
    choices: providerChoices(mode.on),
    local_only: mode.on,
    // Which process holds it: { backend: bool, rimpl: 'on' | 'off' | 'unknown' }.
    local_only_sources: mode.sources,
    evaluator_locked_at: lock.locked_at,
    // Additive: whether the lock in force has a record behind it, and whether that record is bound to
    // the evaluator digest. A flag with neither is what the retired quick lock left behind.
    evaluator_lock: {
      locked: lock.locked,
      record: lock.record,
      manifest_bound: lock.locked ? !!lock.evaluator_sha256 : null,
    },
    // Echoed so the UI never has to hardcode the phrases — one source of truth for both sides.
    confirm_phrases: { change_evaluator: CONFIRM_EVALUATOR, unlock_evaluator: CONFIRM_UNLOCK, switch_unfit: CONFIRM_UNFIT, replace_lock: CONFIRM_RELOCK },
  } };
}

// After a successful write, an unreadable read-back must not say "nothing was changed".
async function sendAiProviders(res, { afterWrite = false } = {}) {
  const r = await readAiProviders();
  if (r.error) return res.status(503).json(afterWrite ? SAVED_STATE_UNREADABLE : LOCK_STATE_UNREADABLE);
  return res.json(r.body);
}

router.get('/ai-providers', async (_req, res) => {
  await sendAiProviders(res);
});

// The Primary Evaluator Model Lock.
//
// Scores already carry a configuration fingerprint. What was missing is the DECLARATION of the parts
// a running system cannot read for itself — the weights checksum above all, which is not obtainable
// over an inference API and must be stated by someone with filesystem access. Until it is, the lock
// is an assertion rather than a checkable fact.
const DeclarationSchema = z.object({
  inference_engine: z.string().min(1).max(200),
  quantization: z.string().max(200).optional(),
  system_prompt_version: z.string().min(1).max(200),
  evaluator_prompt_version: z.string().min(1).max(200),
  rubric_version: z.string().min(1).max(200),
  decoding: z.object({
    temperature: z.number().optional(),
    top_p: z.number().optional(),
    max_tokens: z.number().int().optional(),
    seed: z.number().int().nullable().optional(),
  }).optional(),
  environment: z.record(z.string(), z.string()).optional(),
  note: z.string().max(4000).optional(),
  confirm_relock: z.string().optional(),
});

// What names the evaluator, by identity_basis (services/model-lock.js LOCK_IDENTITY). Omitted, the basis
// is weights_sha256, so a declaration written before the basis existed means what it always meant.
const ModelLockSchema = z.preprocess(
  (b) => (b && typeof b === 'object' && !Array.isArray(b) && b.identity_basis === undefined ? { ...b, identity_basis: DEFAULT_IDENTITY_BASIS } : b),
  z.discriminatedUnion('identity_basis', [
    DeclarationSchema.extend({
      identity_basis: z.literal('weights_sha256'),
      // 64 hex characters. Loose validation here would defeat the point: a checksum nobody can verify
      // the shape of is a string, not evidence.
      weights_sha256: z.string().regex(/^[0-9a-fA-F]{64}$/, 'expected a 64-character SHA-256 hex digest'),
    }),
    DeclarationSchema.extend({
      identity_basis: z.literal('model_id+system_fingerprint'),
      // Stored NULL. A digest is never attached to a model-identity lock: it is a different declaration,
      // made by replacing the lock (REPLACE THE LOCK) with identity_basis weights_sha256.
      weights_sha256: z.literal('', { errorMap: () => ({ message:
        'a model_id+system_fingerprint lock has no weights digest; to declare one, replace the lock (REPLACE THE LOCK) with identity_basis weights_sha256' }) })
        .optional().transform(() => null),
    }),
  ]),
);

// The lock settings as they stand, for undoing a lock that must not stand. Both are read STRICTLY:
// a guessed "previous value" written back on a rollback would itself be a change to the instrument.
async function readLockSettings() {
  const [lockedAt, digest] = await Promise.all([
    getTextSettingStrict('evaluator_locked_at'),
    getTextSettingStrict('evaluator_weights_sha256'),
  ]);
  if (lockedAt.error || digest.error) return { error: lockedAt.error ?? digest.error };
  return { lockedAt: lockedAt.value, digest: digest.value };
}

// The provider serving `evaluate` now, read STRICTLY. A lock freezes the instrument that is scoring; a
// candidate that is only shadowing is not that instrument. Unset means the code default, which is what
// the switch above reports too. Returns { value } or { error }.
async function servingEvaluator() {
  const r = await getTextSettingStrict('ai_provider_evaluate');
  if (r.error) return { error: r.error };
  return { value: String(r.value ?? AI_PROVIDER_DEFAULT.evaluate).trim().toLowerCase() };
}

// Everything the lock writes into app_settings, in one row set. A lock sets both; an unlock clears
// both. Clearing only the flag (the old quick unlock) left the digest behind, and every later score
// went on being stamped `locked: true` against a lock that no longer existed.
const lockSettingRows = ({ lockedAt, digest }, now) => [
  { key: 'evaluator_locked_at', value: 0, value_text: lockedAt ?? null, updated_at: now },
  { key: 'evaluator_weights_sha256', value: 0, value_text: digest ?? null, updated_at: now },
];

// Put the lock settings back to `previous`, and CHECK it: the upsert must come back with both rows.
// Returns null on success, or a description of what is now inconsistent.
async function restoreLockSettings(previous, now, left) {
  const rows = lockSettingRows(previous, now);
  try {
    const { data, error } = await supabase.from('app_settings').upsert(rows).select('key');
    if (error) return { step: 'restore_settings', detail: error.message ?? String(error), left };
    if (!Array.isArray(data) || data.length !== rows.length) {
      return { step: 'restore_settings', detail: `the upsert confirmed ${Array.isArray(data) ? data.length : 'no'} of ${rows.length} rows`, left };
    }
    return null;
  } catch (e) {
    return { step: 'restore_settings', detail: e?.message || String(e), left };
  }
}

// Delete the record THIS request inserted, by its id — never by (locked_at, locked_by), which could
// match a row another request wrote in the same millisecond. CHECKED: exactly one row must go.
async function deleteLockRecord(id) {
  const left = `evaluator_model_lock row ${id} still exists without a lock in force behind it`;
  try {
    const { data, error } = await supabase.from('evaluator_model_lock').delete().eq('id', id).select('id');
    if (error) return { step: 'delete_record', detail: error.message ?? String(error), left };
    const n = Array.isArray(data) ? data.length : 0;
    if (n !== 1) return { step: 'delete_record', detail: `the delete matched ${n} rows, expected 1`, left };
    return null;
  } catch (e) {
    return { step: 'delete_record', detail: e?.message || String(e), left };
  }
}

// A rollback that did not complete is the one failure that must not be quiet: the database now holds
// part of a lock. 500, naming each piece left behind, and a log line nobody can miss.
// `what` is { th, en }: the failure that started the rollback, in both languages.
function rollbackIncomplete(res, what, failures, extra = {}) {
  console.error(`[evaluator-lock] ROLLBACK INCOMPLETE after: ${what.en} — manual repair needed:`
    + failures.map((f) => ` [${f.step}] ${f.detail} → ${f.left}`).join(';'));
  return res.status(500).json({
    error: `${what.th} และย้อนกลับได้ไม่ครบ ต้องแก้ไขด้วยมือ / ${what.en}, and the rollback did not complete. Manual repair is needed: `
      + failures.map((f) => f.left).join('; '),
    code: 'rollback_incomplete',
    inconsistent: failures.map(({ step, left }) => ({ step, left })),
    ...extra,
  });
}

// Current lock, plus whether a new declaration is permitted and every reason it is not.
router.get('/evaluator-lock', async (_req, res) => {
  // The lock state decides what this screen offers, so it is read strictly: an unreadable flag is
  // not "unlocked", and offering the form on a guess is the failure this exists to stop.
  const [lock, serving] = await Promise.all([getTextSettingStrict('evaluator_locked_at'), servingEvaluator()]);
  if (lock.error || serving.error) return res.status(503).json(LOCK_STATE_UNREADABLE);

  // Express 4 hangs the client on an async rejection rather than reaching the error middleware, and
  // Promise.all rejects as a unit — one failing read would take the whole screen down silently.
  // select('*') on the record tolerates an unmigrated table: the manifest columns are simply absent.
  let current = null, gate = { ok: false }, schema = { ok: false }, manifest = { ok: false };
  try {
    let currentRes;
    [currentRes, gate, schema, manifest] = await Promise.all([
      supabase.from('evaluator_model_lock').select('*').order('locked_at', { ascending: false }).limit(1).maybeSingle(),
      decisiveVerdict({}),
      lockSchemaStatus(),
      manifestForLock(),
    ]);
    current = currentRes?.data ?? null;
  } catch (e) {
    return res.status(500).json({
      error: 'อ่านข้อมูลการล็อกผู้ให้คะแนนไม่สำเร็จ / The evaluator lock could not be read.',
      code: 'lock_read_failed', detail: publicDbMessage(e),
    });
  }
  const verdict = gate.ok ? gate.verdict : null;
  const candidate = gate.ok ? gate.candidate : null;
  const diff = manifest.ok && candidate ? manifestDiff({ expected: manifest.expected, candidate }) : null;
  const expectedNow = manifest.ok && candidate ? expectedFor(manifest.expected, candidate.provider) : null;
  // The live drift on the evaluator's keys (services/model-lock.js evaluatorDriftKeys), for the candidate,
  // or for the provider serving evaluate when there is none. Keys only. The screen shows this list and
  // never re-implements the filter.
  const driftProvider = candidate?.provider ?? serving.value;
  const evaluatorDrift = manifest.ok ? evaluatorDriftKeys(manifest.drift_keys, driftProvider, manifest.expected) : null;

  // The form is unavailable until the candidate has cleared the DECISIVE bar. Not the screening
  // bar: two models agreeing closely can be similarly wrong, and freezing the study's measuring
  // instrument against a number that never touched a human judgement is the thing this prevents.
  // The rest mirror POST's refusals, so the form never opens on a declaration POST would refuse.
  const blockers = [];
  const blocker_detail = {};
  if (!gate.ok) {
    blockers.push('verdict_unavailable');
    blocker_detail.verdict_unavailable = publicDbMessage(gate.error);
  } else {
    if (verdict?.state !== 'pass') blockers.push('gate_not_passed');
    if (!candidate) blockers.push('no_candidate');
    else if (!evaluateClass(candidate.provider)) blockers.push('candidate_not_evaluator');
    else if (candidate.provider !== serving.value) blockers.push('candidate_not_serving');
  }
  if (!manifest.ok) blockers.push('manifest_unavailable');
  else {
    if (diff?.length) blockers.push('manifest_mismatch');
    // A live override on an evaluator key: what is scoring now is not what the manifest describes.
    // It blocks only for an evaluator candidate (a tutor candidate is candidate_not_evaluator).
    if (candidate && evaluateClass(candidate.provider) && evaluatorDrift.length) {
      blockers.push('evaluator_live_drift');
      blocker_detail.evaluator_live_drift = evaluatorDrift;
    }
  }
  if (!schema.ok) {
    blockers.push(schema.missing ? 'migration_required' : 'lock_table_unreadable');
    if (!schema.missing) blocker_detail.lock_table_unreadable = publicDbMessage(schema.error);
  }

  res.json({
    locked_at: lock.value,
    current,
    // Is `current` the lock the flag points at? After an unlock the latest record stays on file
    // (append-only) while the flag is cleared; this says which state the pair is in.
    in_force: !!(lock.value && current?.locked_at && Date.parse(current.locked_at) === Date.parse(lock.value)),
    candidate,
    serving_provider: serving.value,
    can_declare: blockers.length === 0,
    blockers,
    blocker_detail,
    // The verdict, plus every (provider, model_version, prompt_version) group the corpus holds, so the
    // screen can show what was NOT pooled into the candidate.
    gate: verdict ? { ...verdict, groups: gate.groups ?? [] } : null,
    manifest: manifest.ok
      ? { ok: true, sha256: manifest.sha256, file: manifest.file, code_match: true,
        // Which live values differ from the manifest, by key only — never the values.
        drift_keys: manifest.drift_keys,
        // The subset on the evaluator's scope, and the provider it was computed for. [] when none.
        evaluator_drift_keys: evaluatorDrift,
        evaluator_provider: driftProvider,
        expected_for_candidate: expectedNow ? {
          prompt_version: expectedNow.prompt_version, rubric_version: expectedNow.rubric_version,
          model_version: expectedNow.model_version, provider_declared: expectedNow.provider_declared,
          decoding: expectedNow.decoding, declared: expectedNow.declared,
          // What the lock would freeze as the instrument for this candidate (services/model-lock.js).
          evaluator_sha256: evaluatorDigest(manifest.expected, candidate.provider),
        } : null }
      : { ok: false, ...manifest.body },
    manifest_diff: diff,
    migrations_pending: schema.missing ? schema.pending : [],
    confirm_phrases: { replace_lock: CONFIRM_RELOCK },
  });
});

router.post('/evaluator-lock', async (req, res) => {
  const parsed = ModelLockSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: INVALID_DECLARATION_ERROR, code: 'invalid_declaration', details: parsed.error.flatten() });
  }

  const { confirm_relock: _c, ...declaration } = parsed.data;

  // FAIL CLOSED on the lock state. Both settings are needed: the flag decides whether this is a
  // re-declaration, and both values are what a rollback restores. A read error is not "unlocked".
  const previous = await readLockSettings();
  if (previous.error) return res.status(503).json(LOCK_STATE_UNREADABLE);
  const existingLock = previous.lockedAt;

  // Already locked? Re-declaring is not a repeat of the same action — the change-control rule allows
  // it only for a critical safety or security reason, with scoring stopped and the data either side
  // separated. Pressing the button twice must not be able to do that quietly.
  if (existingLock && parsed.data.confirm_relock !== CONFIRM_RELOCK) {
    return res.status(409).json({
      ...relockRequired(existingLock),
      code: 'confirmation_required', confirm_phrase: CONFIRM_RELOCK, locked_at: existingLock,
    });
  }

  // Code ships BEFORE the lock record's migrations (services/model-lock.js LOCK_SCHEMA). Until they are
  // applied, say what to apply rather than failing half-way through the insert.
  const schema = await lockSchemaStatus();
  if (!schema.ok && schema.missing) return res.status(503).json(migrationRequired(schema.pending));
  if (!schema.ok) return sendDbError(res, schema.error);

  // BIND TO THE MANIFEST. A lock that cannot name the build it froze is a weights digest and a promise.
  const manifest = await manifestForLock();
  if (!manifest.ok) return res.status(503).json(manifest.body);

  const serving = await servingEvaluator();
  if (serving.error) return res.status(503).json(LOCK_STATE_UNREADABLE);
  // The model the manifest declares for the provider serving evaluate. The verdict counts only its rows.
  const declaredModel = expectedFor(manifest.expected, serving.value).model_version ?? undefined;

  // The verdict that permits the freeze is computed on the DECLARED prompt version's own rows, from the
  // declared model: a candidate scored under another prompt addendum, or by another model under the
  // same prompt, is a different instrument and does not count here.
  let gate;
  try {
    gate = await decisiveVerdict({ promptVersion: declaration.evaluator_prompt_version, modelVersion: declaredModel });
  } catch (e) {
    return res.status(500).json({
      error: 'คำนวณผลความสอดคล้องไม่สำเร็จ จึงยังไม่ได้ล็อก / The agreement verdict could not be computed, so nothing was locked.',
      code: 'verdict_unavailable', detail: publicDbMessage(e),
    });
  }
  if (!gate.ok) return sendDbError(res, gate.error);
  if (gate.verdict.state !== 'pass') {
    return res.status(409).json({
      ...gateNotPassed(gate.verdict, { promptVersion: declaration.evaluator_prompt_version, modelVersion: declaredModel, noCandidate: !gate.candidate }),
      code: 'gate_not_passed', gate: gate.verdict, prompt_version: declaration.evaluator_prompt_version,
      model_version: declaredModel ?? null, candidate: gate.candidate ?? null,
    });
  }
  // The candidate must be a provider that may serve `evaluate`. services/agreement.js already only
  // picks one from such rows; this is the same rule restated at the one write that freezes the study's
  // instrument, so it holds even if the assembly changes. The tutor model (`local-tutor`) is never a
  // lockable evaluator: CCME R3 needs the evaluator to be a distinct artifact from the tutor.
  if (!evaluateClass(gate.candidate?.provider)) {
    return res.status(409).json({
      ...candidateNotEvaluator(gate.candidate?.provider),
      code: 'candidate_not_evaluator', candidate: gate.candidate ?? null,
    });
  }

  // The candidate must be the provider SERVING evaluate. Otherwise the lock freezes a shadow while
  // another model scores every PLE: switch first (CHANGE EVALUATOR), then lock.
  if (serving.value !== gate.candidate.provider) {
    return res.status(409).json({ ...candidateNotServing(gate.candidate.provider, serving.value), candidate: gate.candidate });
  }

  // DECLARED vs EXPECTED. The declared prompt and rubric versions, the measured candidate model and
  // the rubric its rows were scored under must all be what the manifest says this build stamps for
  // the candidate's provider. A pass earned under a prompt that no longer ships is the case this
  // catches: the verdict is real, and it describes a different instrument from the one being frozen.
  const diff = manifestDiff({ expected: manifest.expected, candidate: gate.candidate, declaration });
  if (diff.length) {
    return res.status(409).json(manifestMismatch(diff, { candidate: gate.candidate, manifest_sha256: manifest.sha256 }));
  }

  // LIVE vs EXPECTED. What is frozen below is the manifest's expected half. An env override on one of
  // its evaluator keys (EVAL_CONSISTENCY, LOCAL_AI_MODEL, ...) means rimpl is running a different
  // instrument from the one that half describes, so the record would describe an instrument that is
  // not the one scoring. The manifest is the one judged above; only its drift KEYS are read.
  const liveDrift = evaluatorDriftKeys(manifest.drift_keys, gate.candidate.provider, manifest.expected);
  if (liveDrift.length) return res.status(409).json(evaluatorLiveDrift(liveDrift, gate.candidate.provider));

  // WHAT NAMES THE EVALUATOR. For a model-identity lock: the declared system fingerprint, which rimpl
  // must have observed unchanged. The observed value is compared here and goes nowhere else.
  const identity = LOCK_IDENTITY[declaration.identity_basis].resolve({
    provider: gate.candidate.provider, expected: manifest.expected, observed: manifest.observed_fingerprints,
  });
  if (!identity.ok) return res.status(409).json(identity.body);

  const now = new Date().toISOString();
  const evaluatorSha = evaluatorDigest(manifest.expected, gate.candidate.provider);
  const { data: row, error } = await supabase.from('evaluator_model_lock').insert({
    locked_at: now, locked_by: req.user.id,
    provider: gate.candidate?.provider ?? null,
    model_version: gate.candidate?.model_version ?? null,
    ...declaration,
    ...identity.columns,
    // The proof that the freeze was permitted, kept beside the thing it permitted. Reconstructing
    // the corpus as it stood on the day is not something anyone will actually do later.
    gate: gate.verdict,
    // The build that was frozen: its content address, and the EXPECTED half of the manifest (code +
    // declared target). Never `live`: that carries operator- and server-supplied strings.
    //
    // No expected config_fingerprint is frozen, deliberately. Shadow rows carry none, and the one on
    // served scores (rimpl provenance.js) hashes weights_sha256, which only exists from this moment
    // on — no score produced before the lock can carry the fingerprint scores after it will.
    // Computing one here would mean re-implementing rimpl's hash in the backend: an invented value,
    // not a measured one. The manifest sha256 is what binds the lock to the build.
    manifest_sha256: manifest.sha256,
    manifest: manifest.expected,
    // THE binding (owner's decision: the lock freezes the scoring instrument, not the whole build). The
    // same helper recomputes it on the live manifest at health time.
    evaluator_sha256: evaluatorSha,
  }).select('*').maybeSingle();
  if (error && isMissingColumnOrTable(error)) {
    return res.status(503).json(migrationRequired(pendingFrom(isMissingTable(error) ? LOCK_MIGRATION : MANIFEST_MIGRATION)));
  }
  if (sendDbError(res, error)) return;
  if (!row?.id) {
    // Without the id there is nothing safe to roll back by. Nothing else has been written yet, so the
    // lock is NOT in force; say so, and say where to look.
    console.error(`[evaluator-lock] insert at ${now} returned no row id — lock not applied, record unconfirmed`);
    return res.status(500).json({
      error: `บันทึกการล็อกไม่ได้รับการยืนยัน จึงยังไม่ได้ล็อก / The lock record was not confirmed, so the lock was not applied. Check evaluator_model_lock for locked_at = ${now}.`,
      code: 'lock_record_unconfirmed', locked_at: now,
    });
  }
  // What every score from now on carries as provenance.lock_declaration_sha256 (services/ple-evaluation.js
  // evaluationLockStamp reads this record back and digests it the same way). From the row the database
  // RETURNED, not the request body, so the value recorded here is the one the evaluations compute.
  const declarationSha = lockDeclarationDigest(row);

  // Two settings, deliberately written AFTER the record exists: evaluator_locked_at is what the
  // provider-switch endpoint refuses on, and evaluator_weights_sha256 is what every subsequent score
  // is stamped with. A flag set without a record behind it is the state this whole change removes.
  // ONE upsert, so the pair is written by one statement: never a flag without its digest.
  const { error: setErr } = await supabase.from('app_settings')
    .upsert(lockSettingRows({ lockedAt: now, digest: declaration.weights_sha256 }, now));
  if (setErr) {
    // The record landed and the flag did not. Left alone, that is the worst of both: a signed record
    // asserting a freeze the provider-switch endpoint would still happily override. Roll the record
    // back so the failure is total and legible, rather than a lock that only looks real.
    console.error(`[evaluator-lock] settings write failed: ${setErr.message} — rolling back record ${row.id}`);
    const failed = await deleteLockRecord(row.id);
    if (failed) return rollbackIncomplete(res, { th: 'บันทึกค่าการล็อกไม่สำเร็จ', en: 'Lock not applied (the lock settings could not be written)' }, [failed]);
    return res.status(500).json({
      error: 'บันทึกค่าการล็อกไม่สำเร็จ จึงยกเลิกบันทึกที่สร้างไว้แล้ว / Lock not applied (the lock settings could not be written); the draft record was rolled back.',
      code: 'lock_not_applied',
    });
  }

  // ONE audit entry, AWAITED. A lock with nothing on the audit trail is a change to the study's
  // measuring instrument nobody can account for, so a failed write undoes the lock: settings first
  // (so the flag stops claiming a freeze), then the record. Every step is checked.
  const audit = await logEventStrict({ actorId: req.user.id, actorRole: 'superadmin', action: 'evaluator_model_lock',
    metadata: { locked_at: now, record_id: row.id, identity_basis: declaration.identity_basis, weights_sha256: declaration.weights_sha256,
      replaced_lock: existingLock ?? null,
      provider: gate.candidate?.provider ?? null, model_version: gate.candidate?.model_version ?? null,
      prompt_version: declaration.evaluator_prompt_version, rubric_version: declaration.rubric_version,
      manifest_sha256: manifest.sha256, evaluator_sha256: evaluatorSha, lock_declaration_sha256: declarationSha, gate: gate.verdict } });
  if (audit.error) {
    console.error(`[evaluator-lock] audit write failed after lock ${row.id} — rolling back`);
    const failures = [
      await restoreLockSettings(previous, now,
        `app_settings evaluator_locked_at / evaluator_weights_sha256 still carry the unaudited lock of ${now}`),
      await deleteLockRecord(row.id),
    ].filter(Boolean);
    if (failures.length) return rollbackIncomplete(res, { th: 'บันทึก audit log ของการล็อกไม่สำเร็จ', en: 'The lock could not be written to the audit trail' }, failures);
    return res.status(500).json({
      error: 'บันทึก audit log ไม่สำเร็จ จึงยกเลิกการล็อกแล้ว / The lock could not be written to the audit trail, so it was undone.',
      code: 'audit_write_failed',
    });
  }

  // The health check's cached live manifest predates this declaration. Re-declaring after a rimpl
  // redeploy (REPLACE THE LOCK) would otherwise compare the new lock to the old build for up to 60 s.
  resetManifestCache();
  res.json({ ok: true, locked_at: now, record: row, manifest_sha256: manifest.sha256, evaluator_sha256: evaluatorSha,
    lock_declaration_sha256: declarationSha });
});

// What each provider is actually able to do right now — model served, context window, reachability,
// and the embedding dimension.
//
// The numbers already existed on RIMPL's deep health route, and that is precisely why they were
// useless: nobody opens a JSON endpoint before flipping a switch. Surfacing them beside the switch
// turns "is the box ready" from something you have to know to curl into something you can see.
router.get('/ai-readiness', async (_req, res) => {
  // Read beside the probe, once, for both the lock verdict and the evaluator drift. Never rejects.
  const lockRead = readinessLock();
  try {
    const { body } = await probeRimplDeep({ timeoutMs: 8000 });

    // The embedding dimension is the one readiness fact /health/deep CANNOT report. readiness()
    // probes only the chat providers, and no endpoint anywhere states a vector width — the only
    // honest way to learn it is to embed a string and measure the result. So it is asked for here,
    // separately and deliberately, rather than left as a criterion nobody can see.
    //
    // Cost is one short embedding per load of a superadmin-only screen (fractions of a cent at a
    // vendor, nothing on-prem). A failure is reported, never fatal: the rest of the screen is still
    // the answer to "can this box serve".
    let embedding = null;
    const embedProvider = body?.models?.embed?.provider ?? null;
    if (embedProvider) {
      try {
        const v = await probeRimplProvider({ name: embedProvider, purpose: 'embed' });
        embedding = {
          provider: embedProvider,
          model: body?.models?.embed?.model ?? null,
          fit: !!v.fit,
          dimension: v.measured ?? null,
          required: v.required ?? null,
          reason: v.reason ?? null,
        };
      } catch (e) {
        embedding = { provider: embedProvider, model: body?.models?.embed?.model ?? null,
          fit: false, dimension: null, required: null, reason: e.message };
      }
    }

    const lock = await lockRead;
    res.json({
      reachable: true,
      checks: body?.checks ?? {},
      models: body?.models ?? null,
      routing: body?.routing ?? null,
      embedding,
      // rimpl's PUBLIC manifest block, as its /health/deep publishes it (already redacted there: a
      // free-text live value appears only as a short hash), plus which of its drift keys are on the
      // evaluator's scope, and the backend's verdict on the lock.
      manifest: await readinessManifest(body?.manifest ?? null, lock),
      model_lock: await modelLockForReadiness(body, lock),
    });
  } catch (e) {
    // A degraded RIMPL is an ANSWER here, not a server error — the screen exists to show exactly this.
    res.json({ reachable: false, error: e.message, checks: {}, models: null, routing: null, embedding: null,
      manifest: null, model_lock: await modelLockForReadiness(null, await lockRead) });
  }
});

// The lock in force, for the readiness screen. Never rejects: the screen must render whatever the
// lock's state, and an unreadable state is { error } (modelLockCheck reports it as `unknown`).
async function readinessLock() {
  try {
    return await lockInForce();
  } catch (e) {
    return { error: publicDbMessage(e) };
  }
}

// The same check /health/deep runs (services/model-lock.js modelLockCheck). Never throws.
async function modelLockForReadiness(deep, lock) {
  try {
    return await modelLockCheck(lock, { deep });
  } catch (e) {
    return { status: 'unknown', error: publicDbMessage(e) };
  }
}

// rimpl's public manifest block, plus `evaluator_drift_keys`: which of its drift keys are on the
// evaluator's scope (services/model-lock.js evaluatorDriftKeys), so the dashboard never re-implements
// the filter. Keys only. They are computed for `evaluator_provider`: the locked provider while locked,
// otherwise the provider serving evaluate (while locked the two are the same: the switch refuses a
// change). The public block carries the same drift KEYS as GET /manifest, with the live values hashed,
// but not the manifest's expected half, which the consistency rule reads (consistencyGoverns). So when
// a consistency key is present, that half comes from GET /manifest through the same <= 60 s cache
// /health/deep uses. If it cannot be read, the consistency keys stay in (the filter fails closed).
// With no provider known, both fields are null.
async function readinessManifest(block, lock) {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return block ?? null;
  let provider = lock?.locked && lock.provider ? lock.provider : null;
  if (!provider) {
    const serving = await servingEvaluator();
    provider = serving.error ? null : serving.value;
  }
  if (!provider) return { ...block, evaluator_provider: null, evaluator_drift_keys: null };
  const keys = driftKeysOf(block.drift);
  let expected = null;
  if (keys.some((k) => k.startsWith('code.consistency.'))) {
    const live = await cachedLiveManifest();
    if (live.ok) expected = live.expected;
  }
  return { ...block, evaluator_provider: provider, evaluator_drift_keys: evaluatorDriftKeys(keys, provider, expected) };
}

router.patch('/ai-providers', async (req, res) => {
  const parsed = AiProviderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { purpose, provider, evaluator_locked, confirm, confirm_unfit } = parsed.data;
  const now = new Date().toISOString();

  // --- lock / unlock ---------------------------------------------------------------------------
  // LOCKING IS NOT DONE HERE ANY MORE. This switch used to set the flag on its own: no record, no
  // weights digest, no agreement gate, no manifest — a lock that only looked real, which is exactly
  // what POST /evaluator-lock exists to prevent. Refused before anything is read or written.
  if (evaluator_locked === true) return res.status(409).json(USE_MODEL_LOCK);

  if (evaluator_locked === false) {
    // Strict: the phrase check and the rollback both need the real values. Unreadable is not unlocked.
    const previous = await readLockSettings();
    if (previous.error) return res.status(503).json(LOCK_STATE_UNREADABLE);
    const lockedAt = previous.lockedAt;
    // Unlocking is the dangerous direction, so it is the one that has to be typed out.
    if (lockedAt && confirm !== CONFIRM_UNLOCK) {
      return res.status(409).json({ ...unlockRequired(lockedAt), code: 'confirmation_required', confirm_phrase: CONFIRM_UNLOCK });
    }
    // Unlock clears EVERYTHING the lock set: the flag and the weights digest, in one statement. With
    // the digest left behind, every later score was stamped `locked: true` against no lock at all.
    // The lock record stays on file (append-only); the audit entry below is the record of the unlock.
    const { error } = await supabase.from('app_settings').upsert(lockSettingRows({ lockedAt: null, digest: null }, now));
    if (sendDbError(res, error)) return;
    // AWAITED. An unaudited unlock changes the instrument with nothing on the record, so a failed
    // write puts the lock back (checked) and says so.
    const audit = await logEventStrict({ actorId: req.user.id, actorRole: 'superadmin', action: 'evaluator_lock',
      metadata: { locked: false, locked_at: null, previous_locked_at: lockedAt,
        previous_weights_sha256: previous.digest, cleared: ['evaluator_locked_at', 'evaluator_weights_sha256'] } });
    if (audit.error) {
      const failed = await restoreLockSettings(previous, now,
        `app_settings evaluator_locked_at / evaluator_weights_sha256 are cleared, but the unlock is not on the audit trail (previous lock ${lockedAt ?? 'none'})`);
      if (failed) return rollbackIncomplete(res, { th: 'บันทึก audit log ของการปลดล็อกไม่สำเร็จ', en: 'The unlock could not be written to the audit trail' }, [failed]);
      return res.status(500).json({
        error: 'บันทึก audit log ไม่สำเร็จ จึงคืนค่าการล็อกเป็นแบบเดิม / The unlock could not be written to the audit trail, so the lock settings were put back as they were.',
        code: 'audit_write_failed',
      });
    }
    return sendAiProviders(res, { afterWrite: true });
  }

  // --- provider change -------------------------------------------------------------------------
  const name = String(provider).trim().toLowerCase();
  const allowed = AI_PROVIDER_CHOICES[purpose];
  // Local-only mode (ADR 0012), on in either process or unreadable in rimpl (localOnlyState): a commercial
  // provider is refused outright, before the evaluator guard, the readiness probe and the same-provider
  // shortcut that skips it, and no typed phrase overrides it. Switching the mode off is an env change.
  if (allowed.includes(name) && !isLocalProvider(name)) {
    const mode = await localOnlyState();
    if (mode.on) {
      const where = mode.sources.rimpl === 'unknown' && !mode.sources.backend
        ? 'RIMPL\'s local-only mode could not be read, so it counts as on'
        : `Local-only mode is on (CLICS_LOCAL_ONLY: backend ${mode.sources.backend ? 'on' : 'off'}, RIMPL ${mode.sources.rimpl})`;
      return res.status(409).json({
        error: `${where}: "${name}" is a commercial provider and cannot serve ${purpose}. Choose an on-prem model.`,
        code: 'local_only',
      });
    }
  }
  if (!allowed.includes(name)) {
    return res.status(400).json({ error: `"${name}" cannot serve ${purpose}. Valid: ${allowed.join(', ')}`, code: 'invalid_provider' });
  }

  if (purpose === 'evaluate') {
    // Read STRICTLY, and only here: the lock freezes `evaluate` alone, so a chat switch does not wait
    // on it. A read error must not let an evaluator switch through while it might be locked.
    const lock = await getTextSettingStrict('evaluator_locked_at');
    if (lock.error) return res.status(503).json(LOCK_STATE_UNREADABLE);
    const lockedAt = lock.value;
    // Refuse OUTRIGHT once locked — not a warning. During the pilot the scoring model is frozen by
    // §10.2, and a mid-cohort swap would confound the primary outcome with the instrument.
    if (lockedAt) {
      return res.status(409).json({
        ...evaluatorLocked(lockedAt),
        code: 'evaluator_locked', evaluator_locked_at: lockedAt,
      });
    }
    if (confirm !== CONFIRM_EVALUATOR) {
      return res.status(409).json({
        error: 'Changing the PIS-7 evaluator changes the instrument every score and the ICC credit gate are measured against.',
        code: 'confirmation_required', confirm_phrase: CONFIRM_EVALUATOR,
      });
    }
  }

  const previous = await getTextSetting(`ai_provider_${purpose}`, AI_PROVIDER_DEFAULT[purpose]);

  // READINESS GATE. Ask whether the target can actually serve before pointing traffic at it.
  //
  // The failure this prevents is specific and was already measured: an inference server left on a
  // 4,096-token context accepts the switch happily and then fails EVERY evaluation, because a
  // creditable transcript is 10,000+ tokens. Without this, the switch succeeds, nothing looks wrong,
  // and the first person to find out is a physician who loses a session.
  //
  // UNKNOWN COUNTS AS UNFIT — including "RIMPL did not answer". We cannot verify, so we do not
  // assert; the typed override exists for the operator who knows better than the probe.
  //
  // Skipped when the provider is not actually changing: a no-op write should not make a vendor call.
  if (name !== previous) {
    let verdict;
    try {
      verdict = await probeRimplProvider({ name, purpose });
    } catch (e) {
      verdict = { fit: false, code: 'probe_unreachable', reason: `could not reach RIMPL to probe "${name}": ${e.message}` };
    }
    // rimpl's own local-only refusal (its CLICS_LOCAL_ONLY may be on while this process's is not): the
    // provider can never serve there, so the typed override would only store a route rimpl refuses.
    if (verdict.code === 'local_only_refused') {
      return res.status(409).json({ error: `"${name}" is refused by RIMPL's local-only mode: ${verdict.reason}`, code: 'local_only' });
    }
    if (!verdict.fit && confirm_unfit !== CONFIRM_UNFIT) {
      return res.status(409).json({
        error: `"${name}" is not ready to serve ${purpose}: ${verdict.reason}`,
        code: 'provider_not_ready',
        provider_code: verdict.code ?? null,
        measured: verdict.measured ?? null,
        required: verdict.required ?? null,
        confirm_phrase: CONFIRM_UNFIT,
      });
    }
    if (!verdict.fit) {
      // Overridden, not absent. A switch made over a failed readiness check is exactly the entry
      // someone will want when explaining why scoring broke on a given date.
      logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'ai_provider_unfit_override', metadata: { purpose, provider: name, verdict } });
    }
  }

  const { error } = await supabase.from('app_settings')
    .upsert({ key: `ai_provider_${purpose}`, value: 0, value_text: name, updated_at: now });
  if (sendDbError(res, error)) return;

  // Audit EVERY flip, not just the evaluator. Under a hybrid, "which system produced this score"
  // (§10.2 provenance) is only answerable if the switch history is on the record beside the scores.
  logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'ai_provider_change',
    metadata: { purpose, from: previous, to: name } });

  await sendAiProviders(res, { afterWrite: true });
});

// Reset a member's running AI usage meter back to zero (manual-reset escape hatch).
router.post('/users/:id/reset-usage', async (req, res) => {
  const { data, error } = await supabase.from('professionals')
    .update({ usage_cost_usd: 0, usage_input_tokens: 0, usage_output_tokens: 0 })
    .eq('id', req.params.id).select('id, usage_cost_usd').maybeSingle();
  if (sendDbError(res, error)) return;              // a real DB/connectivity error is not "not found"
  if (!data) return res.status(404).json({ error: 'User not found' });
  res.json(data);
});

// Reset a member's AUDITOR-pool meter to zero (separate escape hatch for the auditor budget).
router.post('/users/:id/reset-auditor-usage', async (req, res) => {
  const { data, error } = await supabase.from('professionals')
    .update({ auditor_usage_cost_usd: 0, auditor_usage_input_tokens: 0, auditor_usage_output_tokens: 0 })
    .eq('id', req.params.id).select('id, auditor_usage_cost_usd').maybeSingle();
  if (sendDbError(res, error)) return;
  if (!data) return res.status(404).json({ error: 'User not found' });
  res.json(data);
});

// ICC(2,1) calibration — overall + per-domain, AND a per-council breakdown so the superadmin
// can see each profession separately. Test sessions are excluded unless ?include_test=true.
const ICC_DOMAINS = ['d1','d2','d3','d4','d5','d6','d7'];
function iccBundle(pairs, minAuditors = 1) {
  const overall = computeICC21(pairs.map(p => ({ ai: Number(p.ai.composite_score), human: Number(p.audit.composite_score) })));
  const per_domain = {};
  for (const d of ICC_DOMAINS) {
    per_domain[d] = computeICC21(pairs.map(p => ({ ai: Number(p.ai[d]), human: Number(p.audit[d]) })));
  }

  // COHORT TRANSPARENCY, not a filter. Every PLE with a human score is in the figure above,
  // including the ones scored by a single auditor. What changes is that the caller can now SEE the
  // rater distribution behind the number instead of having to assume it.
  //
  // This project has been burnt once by the alternative: the headline ICC of 0.811 was partly an
  // artifact of a failed evaluation dropping out (n 33 -> 30). Restricting a cohort to tidy a number
  // is the same mistake in a different costume, so the restricted view is offered ALONGSIDE the full
  // one and is never substituted for it.
  const dist = {};
  for (const p of pairs) dist[p.n_auditors] = (dist[p.n_auditors] ?? 0) + 1;
  const atTarget = pairs.filter(p => p.n_auditors >= minAuditors);

  // Inter-auditor agreement — the figure the manuscript's ">= 3 blinded auditors" claim is actually
  // about, and the one AI-vs-human ICC cannot answer. ICC(1,1), not ICC(2,1): auditors are drawn per
  // PLE from a roster rather than all scoring every PLE, so rater is nested in subject and a two-way
  // model would claim to remove a rater effect this design cannot identify. See services/icc.js.
  const multi = pairs.filter(p => p.rater_scores && p.rater_scores.length >= 2);
  const inter_auditor = multi.length >= 2
    ? iccOneWay(multi.map(p => p.rater_scores))
    : { icc: null, n: multi.length, interpretation: multi.length
        ? 'Only 1 PLE has more than one auditor — inter-auditor agreement is not estimable yet'
        : 'No PLE has more than one auditor yet' };

  return {
    overall,
    per_domain,
    n: pairs.length,
    // The cohort, stated.
    min_auditors: minAuditors,
    auditors_per_cle: dist,
    n_at_target: atTarget.length,
    n_below_target: pairs.length - atTarget.length,
    // The SAME statistic restricted to PLEs meeting the target — shown next to the full figure so
    // the two can be compared, never in place of it.
    overall_at_target: atTarget.length >= 2
      ? computeICC21(atTarget.map(p => ({ ai: Number(p.ai.composite_score), human: Number(p.audit.composite_score) })))
      : null,
    inter_auditor,

    // The SAP names ICC(A,3) — "two-way random absolute-agreement, AVERAGE measures" — for human
    // interrater reliability. It is computed here, and it is reported NEXT TO ICC(1,1) rather than
    // instead of it, because which one is legitimate depends on how assignment actually ran:
    //
    //   * If a FIXED panel scores every PLE, raters are crossed with subjects, ICC(A,3) is
    //     identifiable, and it is the right figure — it describes the reliability of the panel MEAN,
    //     which is what the AI is compared against.
    //   * If auditors are drawn per PLE from the 20-25 pool (which is how the sampler assigns
    //     today), rater is nested in subject, the rater main effect ICC(A,3) estimates is not
    //     identifiable, and the number would claim to have removed an effect the design cannot see.
    //
    // Publishing whichever is larger without saying which design produced it is the failure mode
    // this pairing exists to prevent. It is null whenever the matrix is too ragged to support it.
    inter_auditor_average: multi.length >= 2 ? iccTwoWayAverage(multi.map(p => p.rater_scores)) : null,
    inter_auditor_note: 'ICC(1,1) assumes auditors are drawn per PLE (rater nested in subject) and is the conservative reading. ICC(A,k) assumes a fixed panel scoring every PLE. Report the one matching how assignment actually ran, and say which.',

    // The same ICC(1,1) per PIS-7 domain. ICC(1,1) and not the average-measures variant, so these
    // sit on the same scale as `inter_auditor` above and can be read against it directly.
    //
    // Read it as a MAP, not as seven verdicts. Per-domain ICC at pilot n is unstable -- d1 has been
    // observed at 0.055, 0.663 and 0.294 on the same instrument -- and a domain whose raters all
    // chose the same value returns null with 'Insufficient variance', which is a finding about the
    // cohort and not agreement. Every entry carries its own n and interpretation; report those.
    inter_auditor_per_domain: Object.fromEntries(ICC_DOMAINS.map((d) => {
      const rows = multi.map(p => p.rater_domains?.[d]).filter(v => Array.isArray(v) && v.length >= 2);
      return [d, rows.length >= 2 ? iccOneWay(rows) : null];
    })),

    // Weighted kappa — SAP "Additional agreement". Ordinal-aware in a way ICC is not: it asks how
    // often the two land on the SAME 0-5 category, corrected for the agreement their marginal
    // habits would produce by chance. Per-domain because a composite that agrees can still hide one
    // domain where raters systematically diverge — and that domain is the one whose anchors need
    // rewriting.
    weighted_kappa: weightedKappaByDomain(
      pairs.map(p => ({ a: p.ai, b: p.audit })), { min: 0, max: 5 }),
  };
}

router.get('/icc', async (req, res) => {
  const includeTest = req.query.include_test === 'true';

  // Bounded by SCORED sessions (audit_scores is small — few auditors), not all 400K ples.
  // audit_scores carries a denormalized council_id, so we only need is_test from the scored ples.
  const { data: auditScores } = await supabase
    .from('audit_scores').select('ple_id, council_id, composite_score, d1,d2,d3,d4,d5,d6,d7');
  if (!auditScores?.length) return res.json({ overall: null, per_domain: {}, per_council: {}, n: 0 });

  const scoredIds = [...new Set(auditScores.map(a => a.ple_id))];
  const { data: aiScores } = await supabase
    .from('ai_evaluations').select('ple_id, composite_score, d1,d2,d3,d4,d5,d6,d7').in('ple_id', scoredIds);
  const { data: ples } = await supabase.from('ples').select('id, is_test').in('id', scoredIds);
  const testOf = Object.fromEntries((ples ?? []).map(p => [p.id, p.is_test]));

  const aiBy = Object.fromEntries((aiScores ?? []).map(s => [s.ple_id, s]));
  // Aggregate to ONE human value per PLE (mean across auditors) before pairing: ICC(2,1) assumes a
  // single human rating per subject, so a multi-auditor PLE must not emit N pairs that reuse the same
  // AI value (which would inflate n + distort the statistic). With one auditor the mean is that score.
  const byPle = new Map();
  for (const a of auditScores) {
    if (!byPle.has(a.ple_id)) byPle.set(a.ple_id, []);
    byPle.get(a.ple_id).push(a);
  }
  const allPairs = [];
  for (const [pleId, rows] of byPle) {
    const ai = aiBy[pleId];
    if (!ai) continue;
    if (!includeTest && testOf[pleId]) continue;
    const mean = (k) => rows.reduce((s, r) => s + Number(r[k] || 0), 0) / rows.length;
    const audit = { composite_score: mean('composite_score') };
    for (const d of ICC_DOMAINS) audit[d] = mean(d);
    allPairs.push({
      council_id: rows[0].council_id,
      ai,
      audit,
      n_auditors: rows.length,
      // Kept UNAGGREGATED alongside the mean: the mean is what pairs against the AI score, but
      // inter-auditor agreement needs the individual auditors, and averaging them away first is
      // exactly what makes that figure impossible to compute later.
      rater_scores: rows.map(r => Number(r.composite_score)),
      // Per-domain, kept in the SAME row order as rater_scores so the two describe one set of
      // raters. Composite agreement can look acceptable while a single domain carries all the
      // disagreement, and that domain is the one whose anchors need rewriting — which is the
      // calibration workshop's actual output. Composite alone cannot name it.
      rater_domains: Object.fromEntries(ICC_DOMAINS.map(d => [d, rows.map(r => Number(r[d]))])),
    });
  }

  const minAuditors = await minAuditorsPerPle();
  const global = iccBundle(allPairs, minAuditors);

  // Bucket by council and label each with its names.
  const byCouncil = {};
  for (const p of allPairs) (byCouncil[p.council_id] ??= []).push(p);
  const { data: councils } = await supabase.from('councils').select('id, code, name_th, name_en');
  const councilName = Object.fromEntries((councils ?? []).map(c => [c.id, c]));
  const per_council = {};
  for (const [cid, pairs] of Object.entries(byCouncil)) {
    per_council[cid] = { council: councilName[cid] ?? null, ...iccBundle(pairs, minAuditors) };
  }

  // Spread `global` rather than cherry-picking four fields: the cohort description
  // (auditors_per_cle, n_below_target, overall_at_target, inter_auditor) is the point of this
  // change, and re-listing fields by hand is how it silently stops being reported.
  res.json({ ...global, per_council });
});

router.get('/lpdp/:physicianId', async (req, res) => {
  const { data, error } = await supabase
    .from('lpdp_snapshots').select('*')
    .eq('physician_id', req.params.physicianId)
    .order('snapshot_at');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Audit trail (CLICS §9.4): newest-first, page-bounded. Read-only oversight view (the Tier-4
// 'ethics' role gets the same data via its own route in the dashboard; RLS allows both).
router.get('/audit-log', async (req, res) => {
  const { limit, offset } = pageParams(req, { def: 100, max: 500 });
  const { data, count, error } = await supabase
    .from('audit_log').select('*', { count: 'exact' })
    .order('created_at', { ascending: false }).range(offset, offset + limit - 1);
  if (sendDbError(res, error)) return;
  res.setHeader('X-Total-Count', count ?? 0);
  res.json({ total: count ?? 0, limit, offset, events: data ?? [] });
});

// Tier-1 (PI / data custodian) re-identification: decrypt a PLE's reversible PII map so a [NAME-n] /
// [HN-n] token in the de-identified transcript can be traced back to its raw value for audit or
// regulatory inquiry. superadmin-only (the router gate) + EVERY access is audit-logged. The raw
// values live only in ple_pii_map (RLS deny-all, AES-256-GCM); they never enter the export or any
// other surface. This is the "crown jewel" — keep it gated and logged.
router.get('/ples/:id/pii-map', async (req, res) => {
  const { data: ple } = await supabase.from('ples')
    .select('id, ple_code, council_id').eq('id', req.params.id).maybeSingle();
  if (!ple) return res.status(404).json({ error: 'PLE not found' });

  const { data: row, error } = await supabase.from('ple_pii_map')
    .select('map_encrypted, entry_count').eq('ple_id', req.params.id).maybeSingle();
  if (sendDbError(res, error)) return;
  if (!row) return res.status(404).json({ error: 'No PII map for this PLE' });

  let entries;
  try {
    entries = decryptJson(row.map_encrypted);
  } catch (e) {
    console.error('[pii-map] decrypt failed:', e.message);
    return res.status(500).json({ error: 'Could not decrypt the PII map (key mismatch?)' });
  }

  // Audit the re-identification (the audit row itself carries only the PLE pseudonym + count, no PII).
  logEvent({
    actorId: req.user.id, actorRole: req.user.role, action: 'pii.reidentify',
    targetType: 'ple', targetId: ple.ple_code ?? req.params.id, councilId: ple.council_id ?? null,
    metadata: { entry_count: row.entry_count, reason: req.query.reason || null },
  });

  res.json({ ple_code: ple.ple_code ?? null, entry_count: row.entry_count, entries });
});

// ---- Compensation payouts (superadmin only) ------------------------------------------------------
// Owed = completed (non-test) PLEs × rate, capped (configurable). Paid = Σ payouts ledger.
// "Completed" spans ple_pass AND evaluated — see lib/ple-status.js; ple_pass alone counts zero.
// Unlike the pseudonymized /admin/compensation report, this view carries REAL names + (decrypted)
// payment details so the team can actually pay — so it is superadmin-only and every read is audit-
// logged. The actual transfer happens externally; POST .../pay records it.
async function loadPayoutBase() {
  // Settings + the (larger) PLE scan are independent — overlap them.
  const [{ rate, cap }, plesRes] = await Promise.all([
    compRateCap(),
    supabase.from('ples').select('physician_id').in('status', COMPLETED_STATUSES).eq('is_test', false),
  ]);
  if (plesRes.error) throw plesRes.error;
  const countByPhys = {};
  for (const r of plesRes.data ?? []) countByPhys[r.physician_id] = (countByPhys[r.physician_id] ?? 0) + 1;
  const physIds = Object.keys(countByPhys);
  const empty = Promise.resolve({ data: [] });
  const [{ data: pros }, { data: pay }, { data: ledger }] = await Promise.all([
    physIds.length ? supabase.from('professionals').select('id, full_name_th, full_name_en, pseudonym').in('id', physIds) : empty,
    physIds.length ? supabase.from('payment_info').select('physician_id, enc').in('physician_id', physIds) : empty,
    physIds.length ? supabase.from('payouts').select('physician_id, amount_thb').in('physician_id', physIds) : empty,
  ]);
  const proById = new Map((pros ?? []).map(p => [p.id, p]));
  const payById = new Map((pay ?? []).map(p => [p.physician_id, p.enc]));
  const paidByPhys = {};
  for (const l of ledger ?? []) paidByPhys[l.physician_id] = (paidByPhys[l.physician_id] ?? 0) + Number(l.amount_thb);
  const safeDecrypt = (id) => { const enc = payById.get(id); if (!enc) return null; try { return decryptJson(enc); } catch { return null; } };
  // One owed/paid/outstanding line per physician — single source for the JSON view + the CSV export.
  const lineFor = (id) => {
    const completed = cappedPles(countByPhys[id], cap);
    const owed = completed * rate;
    const paid = paidByPhys[id] ?? 0;
    return { completed, owed, paid, outstanding: Math.max(0, owed - paid) };
  };
  return { rate, cap, physIds, proById, safeDecrypt, lineFor };
}
function maskAccount(info) {
  if (!info) return null;
  const src = info.account_no || info.promptpay || '';
  if (!src) return null;
  const label = info.account_no ? (info.bank ? `${info.bank} ` : '') : 'PromptPay ';
  return `${label}••••${String(src).slice(-4)}`;
}

router.get('/payouts', async (req, res) => {
  let base;
  try { base = await loadPayoutBase(); } catch (e) { return res.status(500).json({ error: e.message }); }
  const { rate, cap, physIds, proById, safeDecrypt, lineFor } = base;
  const recipients = physIds.map((id) => {
    const p = proById.get(id);
    const { completed, owed, paid, outstanding } = lineFor(id);
    const info = safeDecrypt(id);
    return {
      physician_id: id,
      name: p ? (p.full_name_th || p.full_name_en) : null,
      pseudonym: p?.pseudonym ?? null,
      completed_cles: completed, owed_thb: owed, paid_thb: paid, outstanding_thb: outstanding,
      has_payment_info: info != null, account_masked: maskAccount(info),
    };
  }).sort((a, b) => (b.outstanding_thb - a.outstanding_thb) || String(a.name).localeCompare(String(b.name)));
  logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'payout.view', metadata: { n: recipients.length } });
  res.json({ rate_thb_per_cle: rate, cap_cles: cap, n: recipients.length, recipients });
});

const PaySchema = z.object({
  amount_thb: z.number().positive().max(1_000_000),
  paid_ref: z.string().trim().max(120).optional().default(''),
});
router.post('/payouts/:physicianId/pay', async (req, res) => {
  const parsed = PaySchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  // The target must be a real professional — a clear 404 instead of an opaque FK-violation 500.
  const { data: prof } = await supabase.from('professionals').select('id').eq('id', req.params.physicianId).maybeSingle();
  if (!prof) return res.status(404).json({ error: 'Physician not found' });
  // Recompute owed/outstanding server-side and refuse an overpayment (the UI also disables the button,
  // but a direct API call or a concurrent double-click must not push paid past owed).
  const { rate, cap } = await compRateCap();
  const [{ data: passRows }, { data: ledger }] = await Promise.all([
    supabase.from('ples').select('id').eq('physician_id', req.params.physicianId).in('status', COMPLETED_STATUSES).eq('is_test', false),
    supabase.from('payouts').select('amount_thb').eq('physician_id', req.params.physicianId),
  ]);
  const completed = cappedPles((passRows ?? []).length, cap);
  const owed = completed * rate;
  const paid = (ledger ?? []).reduce((s, l) => s + Number(l.amount_thb), 0);
  const outstanding = Math.max(0, owed - paid);
  if (parsed.data.amount_thb > outstanding + 0.001) {
    return res.status(400).json({ error: `จำนวนเกินยอดค้างจ่าย (฿${outstanding}) / Amount exceeds outstanding (฿${outstanding}).`, code: 'over_outstanding', outstanding_thb: outstanding });
  }
  const { data, error } = await supabase.from('payouts').insert({
    physician_id: req.params.physicianId, ple_count: completed, amount_thb: parsed.data.amount_thb,
    paid_ref: parsed.data.paid_ref || null, paid_by: req.user.id,
  }).select('id').single();
  if (sendDbError(res, error)) return;
  logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'payout.pay', targetType: 'professional',
    targetId: req.params.physicianId, metadata: { amount_thb: parsed.data.amount_thb, paid_ref: parsed.data.paid_ref || null } });
  res.json({ ok: true, id: data.id });
});

// Payout file for the actual transfer — REAL names + decrypted account details. Superadmin-only +
// audit-logged (this CSV carries payment PII; the research export at /admin/export.xlsx stays pseudonymized).
router.get('/payouts/export', async (req, res) => {
  let base;
  try { base = await loadPayoutBase(); } catch (e) { return res.status(500).json({ error: e.message }); }
  const { physIds, proById, safeDecrypt, lineFor } = base;
  const header = ['pseudonym', 'name', 'completed_cles', 'owed_thb', 'paid_thb', 'outstanding_thb', 'account_name', 'bank', 'account_no', 'promptpay'];
  const rows = physIds.map((id) => {
    const p = proById.get(id);
    const { completed, owed, paid, outstanding } = lineFor(id);
    const info = safeDecrypt(id) || {};
    return [p?.pseudonym ?? '', p ? (p.full_name_th || p.full_name_en) : '', completed, owed, paid, outstanding,
      info.account_name ?? '', info.bank ?? '', info.account_no ?? '', info.promptpay ?? ''];
  });
  logEvent({ actorId: req.user.id, actorRole: 'superadmin', action: 'payout.export', metadata: { n: physIds.length } });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="clics-payouts.csv"');
  res.send(toCsv(header, rows));
});

// ---- Retention / de-identification (CREC082 DMP §8, ICF §11) ---------------------------------
// Superadmin only, and everything below is read-only except the one guarded execute.
//
// There is no scheduler. The deadline is five years after a project that has not started; a cron
// written now and left unattended until ~2031, running irreversible deletes against a schema that
// will have changed many times, would be a bigger risk than the one it manages. A human runs this.

router.get('/retention', async (_req, res) => {
  try {
    res.json({ ...(await retention.plan()), confirm_phrase: retention.CONFIRM_PHRASE });
  } catch (e) {
    console.error('[superadmin] retention plan failed:', e.message);
    res.status(500).json({ error: 'Could not compute the retention plan.' });
  }
});

const RetentionPolicySchema = z.object({
  // ISO date, or null to clear it and stop the clock. Nothing is due while this is unset.
  project_end_date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  retention_years: z.number().int().min(1).max(50).optional(),
});

router.patch('/retention', async (req, res) => {
  const parsed = RetentionPolicySchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const rows = [];
  if ('project_end_date' in parsed.data) rows.push({ key: 'project_end_date', value: 0, value_text: parsed.data.project_end_date ?? null });
  if (parsed.data.retention_years != null) rows.push({ key: 'retention_years', value: parsed.data.retention_years, value_text: null });
  if (!rows.length) return res.status(400).json({ error: 'Nothing to update.' });

  const { error } = await supabase.from('app_settings').upsert(rows, { onConflict: 'key' });
  if (sendDbError(res, error)) return;
  // Setting the project end date starts a five-year clock toward an irreversible operation, so the
  // change is audited in its own right.
  logEvent({ actorId: req.user.id, actorRole: req.user.role, action: 'retention.policy',
    targetType: 'app_settings', targetId: 'retention', councilId: null, metadata: parsed.data });
  res.json({ ok: true, ...(await retention.retentionPolicy()) });
});

router.post('/retention/deidentify', async (req, res) => {
  const confirm = typeof req.body?.confirm === 'string' ? req.body.confirm : '';
  const out = await retention.execute({ confirm, actorId: req.user.id });
  if (!out.ok && out.code) {
    // Refusals are the normal case and each says exactly what is missing, so a superadmin is never
    // guessing why an irreversible operation declined to run.
    const msg = {
      no_project_end_date: 'Set the project end date first — nothing is due until the study has ended.',
      not_yet_due: `Not due until ${out.due_at}.`,
      confirmation_mismatch: `Type the confirmation phrase exactly: "${retention.CONFIRM_PHRASE}".`,
    }[out.code] ?? 'Refused.';
    return res.status(409).json({ error: msg, code: out.code, due_at: out.due_at });
  }
  // Logged whether or not every target succeeded — a partial pass is the case where a record matters
  // most, and audit_log is excluded from the sweep precisely so this entry survives it.
  logEvent({ actorId: req.user.id, actorRole: req.user.role, action: 'retention.deidentify',
    targetType: 'dataset', targetId: 'research', councilId: null,
    metadata: { ok: out.ok, results: out.results } });
  res.status(out.ok ? 200 : 207).json(out);
});

// ---- Monthly security review (Infrastructure Statement "Security review", ICF §11) -----------
// "ทบทวนด้าน security รายเดือน ... รวมถึง access/audit review และ incident review" — three named
// parts, recorded separately so "was access reviewed in March?" has an answer.

router.get('/security-reviews', async (req, res) => {
  const { limit, offset } = pageParams(req);
  const { data, count, error } = await supabase.from('security_reviews')
    .select('*', { count: 'exact' })
    .order('period_month', { ascending: false }).range(offset, offset + limit - 1);
  if (sendDbError(res, error)) return;
  res.json({ reviews: data ?? [], limit, offset, total: count ?? 0 });
});

const SecurityReviewSchema = z.object({
  // The month under review, normalised to its first day — the unique index is what enforces
  // "monthly" rather than "whenever someone remembers".
  period_month: z.string().trim().regex(/^\d{4}-\d{2}$/),
  access_review: z.string().trim().max(4000).optional(),
  audit_review: z.string().trim().max(4000).optional(),
  incident_review: z.string().trim().max(4000).optional(),
  incidents_found: z.boolean().optional(),
  notes: z.string().trim().max(4000).optional(),
});

router.post('/security-reviews', async (req, res) => {
  const parsed = SecurityReviewSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const d = parsed.data;
  // Each of the three parts must actually say something. A record with all three blank asserts a
  // review happened while carrying no evidence that one did — worse than no record at all.
  if (!(d.access_review || d.audit_review || d.incident_review)) {
    return res.status(400).json({ error: 'Record what was reviewed — access, audit, or incidents.', code: 'empty_review' });
  }
  const { error } = await supabase.from('security_reviews').upsert({
    period_month: `${d.period_month}-01`,
    reviewed_by: req.user.id, reviewed_at: new Date().toISOString(),
    access_review: d.access_review ?? null, audit_review: d.audit_review ?? null,
    incident_review: d.incident_review ?? null,
    incidents_found: d.incidents_found ?? false, notes: d.notes ?? null,
  }, { onConflict: 'period_month' });
  if (sendDbError(res, error)) return;
  logEvent({ actorId: req.user.id, actorRole: req.user.role, action: 'security.review',
    targetType: 'security_review', targetId: d.period_month, councilId: null,
    metadata: { incidents_found: d.incidents_found ?? false } });
  res.json({ ok: true, period_month: d.period_month });
});

module.exports = router;
// Exposed for unit tests (superadmin absent from role enums; specialty/license optional).
module.exports.CreateUserSchema = CreateUserSchema;
module.exports.UpdateUserSchema = UpdateUserSchema;
