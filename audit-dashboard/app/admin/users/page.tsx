'use client';
import { useT } from '@/lib/i18n/use-t';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { apiFetch, apiFetchPaged } from '@/lib/api';
import { getUser } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageIntro } from '@/components/PageIntro';
import { useIsMobile, useIsTableCompact } from '@/components/ViewportProvider';
import { useChartColors } from '@/lib/chart-colors';
import { ROLE_LABELS, ACCOUNT_STATUS_MAP, budgetToneHex, roleToUi, roleToWire, POSITION_OPTIONS, positionLabel, fmtTokens } from '@/lib/labels';
import { type ApiResult, type UsageSettings, formatApiError } from '@/lib/types';
import { UsageMeter } from '@/components/UsageMeter';
import { confirmDialog } from '@/components/Overlays';
import { BarChart3, RotateCcw, Pencil, Power, Trash2, Building2, Eye, EyeOff, Stethoscope } from 'lucide-react';
import { dateLocale, pickStored } from '@/lib/i18n/format';
import { people } from '@/lib/i18n/messages/people';
import { shell } from '@/lib/i18n/messages/shell';
import type { Lang, Msg } from '@/lib/i18n/types';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';
import { lt, type Text } from '@/lib/i18n/text';

const m = people.users;
const sh = people.shared;

// A one-placeholder message with its stored value (a name) marked as content.
const marked = (text: string, value: string, lang: Lang) => {
  const [before, after = ''] = text.split(/\{\w+\}/);
  return <>{before}<span {...contentProps(value, lang)}>{value}</span>{after}</>;
};

const PAGE_SIZE = 50;

type User = {
  id: string; role: string; full_name_th: string; full_name_en: string;
  specialty?: string | null; license_number?: string | null;
  specialty_id?: string | null; position?: string | null;
  specialties?: { name_th: string; name_en: string; code?: string } | null;  // embedded for display
  status?: string; pseudonym?: string | null; council_id?: string | null;
  usage_cost_usd?: number | null; usage_limit_usd?: number | null;
  // Separate AUDITOR budget pool (auditors + dual-role "Special"); independent of the physician meter.
  auditor_usage_cost_usd?: number | null; auditor_usage_limit_usd?: number | null;
  // Token meters (input + output accumulate per pool) and the per-user TOKEN ceiling override:
  // null = the org ceiling applies, 0 = no cap for this user (backend/src/lib/usage.js effectiveTokenLimit).
  usage_input_tokens?: number | null; usage_output_tokens?: number | null; usage_limit_tokens?: number | null;
  auditor_usage_input_tokens?: number | null; auditor_usage_output_tokens?: number | null; auditor_usage_limit_tokens?: number | null;
  can_audit?: boolean | null;          // "Special" dual role: physician + auditor rights
};

// Per-user token override as typed → what PATCH /admin/users/:id receives. '' clears (null → the org
// ceiling), 0 = no cap for this user; anything else must be a whole number the backend will accept
// (≤ 50,000,000 — the same bound that keeps a mistyped value from silently un-capping someone).
// `false` = invalid. Exported for nothing; module-level so it is not re-created per render.
const MAX_TOKEN_OVERRIDE = 50_000_000;
const parseTokenOverride = (raw: string): number | null | false => {
  const t = raw.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 0 && n <= MAX_TOKEN_OVERRIDE ? n : false;
};
type Slot = { role: string; capacity: number; used: number; remaining: number };
type Council = { id: string; code: string; name_th: string; name_en: string };
// Per-council admin/auditor usage (the "active per council" breakdown from /admin/council-slots).
type CouncilSlots = { council_id: string; code: string; name_th: string; name_en: string; slots: Slot[] };
type Specialty = { id: string; council_id: string; code: string; name_th: string; name_en: string };

// Council-scoped roles carry a specialty (after roleToWire, 'special' → physician); global roles don't.
const roleNeedsSpecialty = (role: string) => ['admin', 'physician', 'auditor', 'special'].includes(role);
type AuditorRequest = {
  id: string; email?: string | null; created_at: string;
  full_name_th?: string | null; full_name_en?: string | null;
};

// Account-status filter chips (server-side ?status= on /admin/users; '' = all).
const STATUS_FILTERS: { key: string; label: Msg }[] = [
  { key: 'active', label: ACCOUNT_STATUS_MAP.active },
  { key: 'deactivated', label: ACCOUNT_STATUS_MAP.deactivated },
  { key: '', label: m.all },
];

// Edit-panel role options — 'special' is a UI-only value that maps to {role:'physician', can_audit:true}.
const EDIT_ROLE_OPTIONS: { key: string; label: Msg }[] = [
  { key: 'admin', label: shell.roleName.admin },
  { key: 'physician', label: ROLE_LABELS.physician },
  { key: 'auditor', label: ROLE_LABELS.auditor },
  { key: 'special', label: sh.roleSpecial },
];

// Role filter chips (admin + superadmin; server-side ?role= on /admin/users, council-scoped for
// admins; '' = all). Reuses the EDIT_ROLE_OPTIONS labels (incl. 'special' = physician + can_audit)
// and adds Superadmin (the Superadmin chip is shown only to superadmin — see render).
const ROLE_FILTERS: { key: string; label: Msg }[] = [
  { key: '', label: m.allRoles },
  ...EDIT_ROLE_OPTIONS,
  { key: 'superadmin', label: ROLE_LABELS.superadmin },
];

export default function UsersPage() {
  const { lang, t, show } = useT();
  const posText = (key?: string | null) => { const label = positionLabel(key); return label ? t(label) : null; };
  const CHART = useChartColors();
  const [users, setUsers] = useState<User[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [cap, setCap] = useState<Record<string, string>>({});
  // Per-council admin/auditor capacity (the pool actually enforced — the global admin/auditor row is
  // display-only). Editing was impossible via any API before /admin/councils/:id/slots.
  const [slotCouncil, setSlotCouncil] = useState('');
  const [councilSlots, setCouncilSlots] = useState<Slot[]>([]);
  const [ccap, setCcap] = useState<Record<string, string>>({});
  // Admin/auditor usage for EVERY council at once — the read-only "active per council" breakdown.
  const [councilSlotsAll, setCouncilSlotsAll] = useState<CouncilSlots[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [showPw, setShowPw] = useState(false);                 // create-form password reveal (eye icon)
  const [councils, setCouncils] = useState<Council[]>([]);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);  // all specialties; filtered per council in the dropdowns
  const [form, setForm] = useState({ email:'', password:'', role:'physician', council_id:'', full_name_th:'', full_name_en:'', specialty_id:'', position:'', license_number:'' });
  const [err, setErr] = useState<Text>('');
  const [msg, setMsg] = useState<Text>('');
  const [editing, setEditing] = useState<User | null>(null);
  const [editLimit, setEditLimit] = useState('');           // per-user usage limit override ($), '' = standard
  const [editAuditorLimit, setEditAuditorLimit] = useState(''); // per-user AUDITOR-pool override ($), '' = standard
  const [editTokens, setEditTokens] = useState('');            // per-user TOKEN ceiling override, '' = org ceiling, '0' = no cap
  const [editAuditorTokens, setEditAuditorTokens] = useState(''); // same, for the auditor pool
  const [stdLimit, setStdLimit] = useState('');             // org standard usage limit ($)
  const [auditorStdLimit, setAuditorStdLimit] = useState(''); // org standard AUDITOR usage limit ($)
  const [stdTokens, setStdTokens] = useState(0);              // org token ceiling per physician (0 = no cap); set on /admin/settings
  const [auditorStdTokens, setAuditorStdTokens] = useState(0); // org token ceiling per auditor (0 = no cap)
  const [poolLimit, setPoolLimit] = useState('');           // total API budget pool ($)
  const [totalUsed, setTotalUsed] = useState(0);            // total spent across all members ($)
  const [auditorTotalUsed, setAuditorTotalUsed] = useState(0); // total auditor-pool spend across members ($)
  const [total, setTotal] = useState(0);                    // total user count (X-Total-Count)
  const [loadingMore, setLoadingMore] = useState(false);
  const [creating, setCreating] = useState(false);          // create-user request in flight
  const [saving, setSaving] = useState(false);              // edit-panel save in flight
  const [statusFilter, setStatusFilter] = useState('active'); // default hides deactivated; '' = all
  const [roleFilter, setRoleFilter] = useState('');           // server-side ?role= (superadmin only); '' = all
  const [councilFilter, setCouncilFilter] = useState('');     // server-side ?council= (superadmin only); '' = all
  const [specialtyFilter, setSpecialtyFilter] = useState<string[]>([]); // server-side ?specialty= (superadmin only), multi-select; [] = all
  const [positionFilter, setPositionFilter] = useState<string[]>([]);   // server-side ?position= medical-training-level (superadmin only), multi-select; [] = all
  const [q, setQ] = useState('');             // search box (live value)
  const [searchQ, setSearchQ] = useState(''); // debounced value sent as ?q= (server-side filter)
  const [requests, setRequests] = useState<AuditorRequest[]>([]); // pending auditor-role requests
  const mobile = useIsMobile();
  // The dense 8-column users list needs the card fallback through tablet/iPad (≤1024px), not just
  // phones — otherwise 768/812px side-scroll it. Other table↔card switches stay on `mobile` (≤767px).
  const tableAsCards = useIsTableCompact();

  // Admins get a read-only view (the dual-role GET /admin/users is council-scoped for them);
  // all mutations + /admin/slots + /admin/usage-settings remain superadmin-only.
  const isSuper = getUser()?.role === 'superadmin';

  // Query string for /admin/users — server-side status filter (omitted for All) + name/email
  // search (?q=, omitted when empty) + pagination. URLSearchParams handles the encoding.
  const usersQS = (limit: number, offset: number) => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (statusFilter) qs.set('status', statusFilter);
    if (searchQ) qs.set('q', searchQ);
    if (roleFilter) qs.set('role', roleFilter);
    if (councilFilter) qs.set('council', councilFilter);
    if (specialtyFilter.length) qs.set('specialty', specialtyFilter.join(','));
    if (positionFilter.length) qs.set('position', positionFilter.join(','));
    return qs.toString();
  };

  // Monotonic request token: rapid filter/search changes (and a Load-more mid-change) fire overlapping
  // GETs; if an earlier/slower one resolves last it would overwrite the current filter's list with
  // stale rows. Only the most recently-issued request is allowed to apply its result.
  const reqSeq = useRef(0);

  // The Add-User form renders BELOW the slot/budget admin panels, so on a superadmin screen it opens
  // off-screen — clicking "+ Add User" at the top looked like nothing happened. Scroll it into view.
  const addFormRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showForm) addFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [showForm]);

  // Fetch one page (newest-first) and append, or replace from offset 0.
  const loadUsersPage = (offset: number) => {
    const my = ++reqSeq.current;
    return apiFetchPaged<User>(`/admin/users?${usersQS(PAGE_SIZE, offset)}`).then(({ items, total }) => {
      if (my !== reqSeq.current) return; // a newer filter/search superseded this response — drop it
      setTotal(total);
      setUsers(prev => (offset === 0 ? items : [...prev, ...items]));
    });
  };

  // Reload the currently-loaded range from the top so mutations don't drop rows
  // (used by create/edit/status/reset handlers below).
  const loadUsers = () => {
    const my = ++reqSeq.current;
    const count = Math.min(Math.max(users.length, PAGE_SIZE), 200);
    return apiFetchPaged<User>(`/admin/users?${usersQS(count, 0)}`).then(({ items, total }) => {
      if (my !== reqSeq.current) return;
      setTotal(total);
      setUsers(items);
    });
  };

  const loadMore = async () => {
    setLoadingMore(true);
    try { await loadUsersPage(users.length); }
    finally { setLoadingMore(false); }
  };
  const loadSlots = () => Promise.all([
    apiFetch<Slot[]>('/admin/slots'),
    apiFetch<CouncilSlots[]>('/admin/council-slots'),  // per-council breakdown, refreshed with the pools
  ]).then(([s, cs]) => {
    setSlots(s ?? []);
    setCap(Object.fromEntries((s ?? []).map(x => [x.role, String(x.capacity)])));
    setCouncilSlotsAll(Array.isArray(cs) ? cs : []);
  });
  const loadUsageSettings = () => apiFetch<UsageSettings>('/admin/usage-settings')
    .then(d => {
      setStdLimit(d?.standard_limit_usd != null ? String(d.standard_limit_usd) : '');
      setAuditorStdLimit(d?.auditor_standard_limit_usd != null ? String(d.auditor_standard_limit_usd) : '');
      setPoolLimit(d?.api_budget_pool_usd ? String(d.api_budget_pool_usd) : '');
      setTotalUsed(Number(d?.total_used_usd ?? 0));
      setAuditorTotalUsed(Number(d?.auditor_total_used_usd ?? 0));
      // Token ceilings: absent/0 = no cap. Edited on /admin/settings (Local AI capacity), read here for the meters.
      setStdTokens(Math.max(0, Number(d?.standard_limit_tokens ?? 0) || 0));
      setAuditorStdTokens(Math.max(0, Number(d?.auditor_standard_limit_tokens ?? 0) || 0));
    });
  const loadCouncils = () => apiFetch<Council[]>('/admin/councils').then(d => setCouncils(Array.isArray(d) ? d : []));
  // All specialties (every council) — filtered per-council in each dropdown; small set, fetched once.
  const loadSpecialties = () => apiFetch<Specialty[]>('/admin/specialties').then(d => setSpecialties(Array.isArray(d) ? d : []));
  // Pending auditor-role requests (admin: own council; superadmin: all) — section hides when empty.
  const loadRequests = () => apiFetch<AuditorRequest[]>('/admin/auditor-requests').then(d => setRequests(Array.isArray(d) ? d : []));
  useEffect(() => {
    loadCouncils(); loadSpecialties(); loadRequests();
    // Slot pools and usage settings are superadmin-only endpoints — skip for admins.
    if (isSuper) { loadSlots(); loadUsageSettings(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounce the search box (~350ms) into searchQ, which drives the refetch below.
  useEffect(() => {
    const t = setTimeout(() => setSearchQ(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  // (Re)load page 0 whenever the status filter or the (debounced) search changes (incl. on
  // mount) — resets pagination to offset 0.
  // (Changing the council filter clears the specialty selection at the chip onClick — see the Council
  // filter row — so selected specialties can never outlive their council.)
  useEffect(() => { loadUsersPage(0); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [statusFilter, searchQ, roleFilter, councilFilter, specialtyFilter.join(','), positionFilter.join(',')]);

  // Edit modal a11y: Escape closes it (the overlay is role=dialog/aria-modal; backdrop click already
  // closes). Keyboard users could otherwise only reach Cancel by tabbing the whole form.
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setEditing(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing]);

  const councilName = (id?: string | null) => {
    const c = councils.find(x => x.id === id);
    return (c && pickStored(lang, c.name_th, c.name_en)) || '—';
  };
  // Active specialties belonging to a council (drives the cascading dropdowns).
  const specialtiesFor = (cid?: string | null) => specialties.filter(s => s.council_id === cid);

  function openEdit(u: User) {
    setEditing(u);
    setEditLimit(u.usage_limit_usd != null ? String(u.usage_limit_usd) : '');
    setEditAuditorLimit(u.auditor_usage_limit_usd != null ? String(u.auditor_usage_limit_usd) : '');
    setEditTokens(u.usage_limit_tokens != null ? String(u.usage_limit_tokens) : '');
    setEditAuditorTokens(u.auditor_usage_limit_tokens != null ? String(u.auditor_usage_limit_tokens) : '');
  }

  // Effective limit shown in the list: per-user override if set, else the org standard (per pool).
  const effLimit = (u: User) => u.usage_limit_usd != null ? u.usage_limit_usd : (parseFloat(stdLimit) || 0);
  const effAuditorLimit = (u: User) => u.auditor_usage_limit_usd != null ? u.auditor_usage_limit_usd : (parseFloat(auditorStdLimit) || 0);
  // Effective TOKEN ceiling per pool: the per-user override if set (0 = no cap), else the org ceiling
  // (0 = no cap). Mirrors backend/src/lib/usage.js effectiveTokenLimit — 0 here means "uncapped",
  // and the meter draws no bar for it. Not in the list payload, so computed client-side.
  const effTokens = (u: User) => u.usage_limit_tokens != null ? Math.max(0, Number(u.usage_limit_tokens) || 0) : stdTokens;
  const effAuditorTokens = (u: User) => u.auditor_usage_limit_tokens != null ? Math.max(0, Number(u.auditor_usage_limit_tokens) || 0) : auditorStdTokens;
  const tokensUsed = (u: User) => (Number(u.usage_input_tokens) || 0) + (Number(u.usage_output_tokens) || 0);
  const auditorTokensUsed = (u: User) => (Number(u.auditor_usage_input_tokens) || 0) + (Number(u.auditor_usage_output_tokens) || 0);

  async function createUser() {
    setErr('');
    if (!form.council_id) { setErr(lt(sh.errSelectCouncil)); return; }
    // Specialty is required for council-scoped roles when the council has any (matches the backend).
    if (roleNeedsSpecialty(form.role) && specialtiesFor(form.council_id).length > 0 && !form.specialty_id) {
      setErr(lt(sh.errSelectSpecialty)); return;
    }
    setCreating(true);
    try {
      // 'special' is a UI-only role value; roleToWire turns it into {role:'physician', can_audit:true}.
      // Empty specialty_id/position would fail the uuid/enum schema — omit them.
      const body: Record<string, unknown> = { ...form, ...roleToWire(form.role) };
      if (!body.specialty_id) delete body.specialty_id;
      if (!body.position) delete body.position;
      const res = await apiFetch<ApiResult<User>>('/admin/users', { method:'POST', body: JSON.stringify(body) });
      if (res?.id) {
        setShowForm(false); setShowPw(false);
        // Reset the WHOLE form — leaving email/password/names behind pre-filled the next "+ Add User"
        // with the previous person's credentials (incl. their password).
        setForm({ email:'', password:'', role:'physician', council_id:'', full_name_th:'', full_name_en:'', specialty_id:'', position:'', license_number:'' });
        loadUsers(); loadSlots();
      }
      else setErr(formatApiError(res?.error, lt(m.errCreate)));
    } finally { setCreating(false); }
  }

  async function saveEdit() {
    if (!editing) return;
    setMsg('');
    // PATCH /admin/users/:id body — name/specialty/license always; role/council/can_audit only for
    // non-superadmins; usage_limit_usd is a number (cap) or null (clear → standard default).
    const body: {
      full_name_th: string; full_name_en: string; specialty: string; license_number: string;
      role?: string; council_id?: string | null; can_audit?: boolean; usage_limit_usd?: number | null;
      auditor_usage_limit_usd?: number | null; specialty_id?: string; position?: string;
      usage_limit_tokens?: number | null; auditor_usage_limit_tokens?: number | null;
    } = {
      full_name_th: editing.full_name_th, full_name_en: editing.full_name_en,
      specialty: editing.specialty ?? '', license_number: editing.license_number ?? '',
    };
    // The superadmin role is immutable — never send a role change for it (backend rejects it too).
    // can_audit travels with the role: 'Special' = {role:'physician', can_audit:true}; any other role clears it.
    if (editing.role !== 'superadmin') {
      body.role = editing.role; body.council_id = editing.council_id; body.can_audit = editing.can_audit === true;
      // Specialty/position only apply to council-scoped roles. Empty → omitted (JSON.stringify drops
      // undefined), so an unrelated edit never clears them; the backend clears them on a move to a global role.
      if (['admin', 'physician', 'auditor'].includes(editing.role)) {
        if (specialtiesFor(editing.council_id).length > 0 && !editing.specialty_id) {
          setMsg(lt(sh.errSelectSpecialty)); return;
        }
        body.specialty_id = editing.specialty_id || undefined;
        body.position = editing.position || undefined;
      }
    }
    // Usage limit override: a number sets a per-user cap; empty clears it (null => standard default).
    const trimmed = editLimit.trim();
    body.usage_limit_usd = trimmed === '' ? null : Number(trimmed);
    if (body.usage_limit_usd != null && (!Number.isFinite(body.usage_limit_usd) || body.usage_limit_usd < 0)) {
      setMsg(lt(m.errLimit)); return;
    }
    // Token ceiling override — same nullable shape: blank clears (null → org ceiling), 0 = no cap.
    const tok = parseTokenOverride(editTokens);
    if (tok === false) { setMsg(lt(m.errTokens)); return; }
    body.usage_limit_tokens = tok;
    // Auditor-pool override — only meaningful for auditors / dual-role "Special"; same number-or-clear rule.
    if (editing.role === 'auditor' || editing.can_audit === true) {
      const at = editAuditorLimit.trim();
      body.auditor_usage_limit_usd = at === '' ? null : Number(at);
      if (body.auditor_usage_limit_usd != null && (!Number.isFinite(body.auditor_usage_limit_usd) || body.auditor_usage_limit_usd < 0)) {
        setMsg(lt(m.errAuditorLimit)); return;
      }
      const atok = parseTokenOverride(editAuditorTokens);
      if (atok === false) { setMsg(lt(m.errAuditorTokens)); return; }
      body.auditor_usage_limit_tokens = atok;
    }
    setSaving(true);
    try {
      const res = await apiFetch<ApiResult<User>>(`/admin/users/${editing.id}`, { method:'PATCH', body: JSON.stringify(body) });
      if (res?.id) { setEditing(null); setMsg(lt(sh.saved)); loadUsers(); loadSlots(); }
      // res.error can be a zod-flatten OBJECT — rendering an object in JSX throws, so stringify it.
      else setMsg(formatApiError(res?.error, lt(m.updateFailed)));
    } finally { setSaving(false); }
  }

  async function saveStdLimit() {
    setMsg('');
    const v = parseFloat(stdLimit);
    if (!Number.isFinite(v) || v < 0) { setMsg(lt(m.errStdLimit)); return; }
    const res = await apiFetch<ApiResult<{ standard_limit_usd: number }>>('/admin/usage-settings', { method:'PATCH', body: JSON.stringify({ standard_limit_usd: v }) });
    if (res?.standard_limit_usd != null) { setMsg(lt(m.stdLimitSaved)); loadUsageSettings(); loadUsers(); }
    else setMsg(formatApiError(res?.error, lt(sh.saveFailed)));
  }

  async function saveAuditorStdLimit() {
    setMsg('');
    const v = parseFloat(auditorStdLimit);
    if (!Number.isFinite(v) || v < 0) { setMsg(lt(m.errAuditorStd)); return; }
    const res = await apiFetch<ApiResult<{ auditor_standard_limit_usd: number }>>('/admin/usage-settings', { method:'PATCH', body: JSON.stringify({ auditor_standard_limit_usd: v }) });
    if (res?.auditor_standard_limit_usd != null) { setMsg(lt(m.auditorStdSaved)); loadUsageSettings(); loadUsers(); }
    else setMsg(formatApiError(res?.error, lt(sh.saveFailed)));
  }

  async function savePool() {
    setMsg('');
    const v = parseFloat(poolLimit);
    if (!Number.isFinite(v) || v < 0) { setMsg(lt(m.errPool)); return; }
    const res = await apiFetch<ApiResult<{ api_budget_pool_usd: number }>>('/admin/usage-settings', { method:'PATCH', body: JSON.stringify({ api_budget_pool_usd: v }) });
    if (res?.api_budget_pool_usd != null) { setMsg(lt(m.poolSaved)); loadUsageSettings(); }
    else setMsg(formatApiError(res?.error, lt(sh.saveFailed)));
  }

  async function resetUsage(u: User) {
    // Reset every AI pool the member holds — same split as the usage meters: a physician/"Special"
    // owns the physician pool, an auditor/"Special" owns the auditor pool. A dual-role "Special"
    // (role=physician + can_audit) carries BOTH, so both meters reset together.
    const resetPhysician = u.role === 'physician';                 // includes "Special" (role=physician)
    const resetAuditor = u.role === 'auditor' || u.can_audit === true;
    const ok = await confirmDialog({
      title: t(m.resetTitle),
      body: marked(t(m.resetBody), u.full_name_en, lang),
      confirmLabel: t(m.reset),
    });
    if (!ok) return;
    setMsg('');
    const endpoints: string[] = [];
    if (resetPhysician) endpoints.push(`/admin/users/${u.id}/reset-usage`);
    if (resetAuditor) endpoints.push(`/admin/users/${u.id}/reset-auditor-usage`);
    const results = await Promise.all(endpoints.map(e => apiFetch<ApiResult<User>>(e, { method:'POST', body: JSON.stringify({}) })));
    loadUsers();                                                   // refresh from the server either way
    if (results.length > 0 && results.every(r => r?.id)) setMsg(lt(m.resetDone));
    else setMsg(formatApiError(results.find(r => !r?.id)?.error, lt(m.resetFailed)));
  }

  async function toggleStatus(u: User) {
    const next = u.status === 'deactivated' ? 'active' : 'deactivated';
    const deact = next === 'deactivated';
    const ok = await confirmDialog({
      title: t(deact ? m.deactivateTitle : m.reactivateTitle),
      body: t(deact ? m.deactivateBody : m.reactivateBody),
      danger: deact, confirmLabel: t(deact ? m.deactivate : m.reactivate),
    });
    if (!ok) return;
    setMsg('');
    const res = await apiFetch<ApiResult<User>>(`/admin/users/${u.id}/status`, { method:'PATCH', body: JSON.stringify({ status: next }) });
    if (res?.id) { setMsg(lt(m.statusUpdated)); loadUsers(); loadSlots(); }
    else setMsg(formatApiError(res?.error, lt(m.statusFailed)));
  }

  // PURGE — irreversibly delete a deactivated user and ALL their data (IRB right-to-erasure /
  // consent withdrawal). Distinct from deactivate (which keeps history). Two safety gates: the
  // backend requires the user to be deactivated first, and here the superadmin must type the
  // person's exact name to confirm.
  async function purgeUser(u: User) {
    // Native prompt is kept ONLY here: a typed-name match is a deliberate high-friction gate for an
    // irreversible IRB erasure (superadmin-only, rare). Routine confirms use the themed dialog.
    const typed = window.prompt(`${t(m.purgePrompt)}\n\n${u.full_name_en}`);
    if (typed == null) return; // cancelled
    if (typed.trim() !== u.full_name_en) { setMsg(lt(m.purgeMismatch)); return; }
    setMsg('');
    const res = await apiFetch<ApiResult<{ purged: boolean; deleted_ples: number }>>(`/admin/users/${u.id}/purge`, { method: 'DELETE', body: JSON.stringify({ confirm_name: u.full_name_en }) });
    if (res?.purged) {
      setUsers(s => s.filter(x => x.id !== u.id));
      setMsg(lt(m.purged, { n: res.deleted_ples ?? 0 }));
      loadSlots();
    } else setMsg(formatApiError(res?.error, lt(m.purgeFailed)));
  }

  // Approve/reject a pending auditor-role request, then refresh both the section and the
  // users list (approve flips can_audit on the professional, so the Special chip appears).
  async function decideRequest(r: AuditorRequest, action: 'approve' | 'reject') {
    setMsg('');
    const res = await apiFetch<ApiResult<{ ok: boolean }>>(`/admin/auditor-requests/${r.id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
    if (res?.ok) {
      setMsg(lt(action === 'approve' ? m.requestApproved : m.requestRejected));
      loadRequests(); loadUsers();
    } else setMsg(formatApiError(res?.error, lt(m.requestFailed)));
  }

  const loadCouncilSlots = (cid: string) => {
    if (!cid) { setCouncilSlots([]); setCcap({}); return; }
    apiFetch<Slot[]>(`/admin/councils/${cid}/slots`).then(d => {
      const arr = Array.isArray(d) ? d : [];
      setCouncilSlots(arr);
      setCcap(Object.fromEntries(arr.map(s => [s.role, String(s.capacity)])));
    }).catch(() => { setCouncilSlots([]); setCcap({}); });
  };

  async function saveCouncilCap(role: string) {
    const capacity = parseInt(ccap[role] ?? '', 10);
    if (!slotCouncil) return;
    if (!Number.isFinite(capacity) || capacity < 0) { setMsg(lt(m.errCapacity)); return; }
    const res = await apiFetch<ApiResult<Slot>>(`/admin/councils/${slotCouncil}/slots/${role}`, { method:'PATCH', body: JSON.stringify({ capacity }) });
    if (res?.role) { setMsg(lt(m.councilCapSaved)); loadCouncilSlots(slotCouncil); loadUsers(); }
    else setMsg(formatApiError(res?.error, lt(sh.saveFailed)));
  }

  async function saveCap(role: string) {
    setMsg('');
    const capacity = parseInt(cap[role] ?? '', 10);
    if (!Number.isFinite(capacity) || capacity < 0) { setMsg(lt(m.errCapacity)); return; }
    const res = await apiFetch<ApiResult<Slot>>(`/admin/slots/${role}`, { method:'PATCH', body: JSON.stringify({ capacity }) });
    if (res?.role) { setMsg(lt(m.capSaved)); loadSlots(); }
    else setMsg(formatApiError(res?.error, lt(sh.saveFailed)));
  }

  const StatusBadge = ({ s }: { s?: string }) => (
    <span className={`text-xs px-2 py-0.5 rounded-full ${s === 'deactivated' ? 'bg-muted text-muted-foreground' : 'bg-[var(--chart-pass)]/20 text-foreground'}`}>
      {ACCOUNT_STATUS_MAP[s ?? 'active'] ? t(ACCOUNT_STATUS_MAP[s ?? 'active']) : s}
    </span>
  );

  // Dual-role marker: a physician who also holds auditor rights (professionals.can_audit).
  const SpecialChip = () => (
    <span title={t(m.specialTitle)}
      className="text-xs px-1.5 py-0.5 rounded-full border border-primary/40 bg-primary/10 text-foreground whitespace-nowrap">
      {t(sh.special)}
    </span>
  );

  // AI usage: physician rows show the physician pool; auditor rows show the SEPARATE auditor pool; a
  // dual-role "Special" (role=physician + can_audit) holds BOTH budgets, so show both stacked + labelled.
  // Each pool has a $ meter (cloud spend) and a token meter (the ceiling that throttles the $0-priced
  // local model) — components/UsageMeter.tsx; admins (no /admin/usage-settings) get used-only figures.
  const UsageCell = ({ u }: { u: User }) => {
    const showPhysician = u.role === 'physician';            // includes "Special" (role=physician)
    const showAuditor = u.role === 'auditor' || u.can_audit === true;
    if (!showPhysician && !showAuditor) return <span className="text-xs text-muted-foreground">—</span>;
    const both = showPhysician && showAuditor;               // label each pool only when both are present
    return (
      <div className="min-w-[120px] space-y-1.5">
        {showPhysician && <>
          <UsageMeter used={Number(u.usage_cost_usd ?? 0)} limit={effLimit(u)} hasOverride={u.usage_limit_usd != null} label={both ? t(m.meterUser) : undefined} showLimit={isSuper} />
          <UsageMeter unit="tokens" used={tokensUsed(u)} limit={effTokens(u)} hasOverride={u.usage_limit_tokens != null} label={t(m.meterTokens)} showLimit={isSuper} />
        </>}
        {showAuditor && <>
          <UsageMeter used={Number(u.auditor_usage_cost_usd ?? 0)} limit={effAuditorLimit(u)} hasOverride={u.auditor_usage_limit_usd != null} label={both ? t(m.meterAuditor) : undefined} showLimit={isSuper} />
          <UsageMeter unit="tokens" used={auditorTokensUsed(u)} limit={effAuditorTokens(u)} hasOverride={u.auditor_usage_limit_tokens != null} label={t(m.meterTokens)} showLimit={isSuper} />
        </>}
      </div>
    );
  };

  // Compact square icon button for dense table rows (the tooltip carries the label).
  const IconBtn = ({ icon, title, onClick, disabled, href }: { icon: React.ReactNode; title: string; onClick?: () => void; disabled?: boolean; href?: string }) => {
    const cls = 'w-8 h-8 inline-flex items-center justify-center border border-border rounded-md leading-none hover:bg-secondary disabled:opacity-40 disabled:hover:bg-transparent [&_svg]:size-4';
    return href
      ? <Link href={href} title={title} aria-label={title} className={cls}>{icon}</Link>
      : <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled} className={cls}>{icon}</button>;
  };

  // Inline row actions, shared by the desktop table and the mobile cards.
  const RowActions = ({ u }: { u: User }) => (
    <div className="inline-flex items-center gap-1.5">
      {u.role === 'physician' && <IconBtn icon={<BarChart3 />} title={t(m.actScores)} href={`/admin/lpdp/${u.id}`} />}
      {isSuper && (u.role === 'physician' || u.role === 'auditor') && <IconBtn icon={<RotateCcw />} title={t(m.actReset)} onClick={() => resetUsage(u)} />}
      {isSuper && <IconBtn icon={<Pencil />} title={t(m.edit)} onClick={() => openEdit(u)} />}
      {isSuper && <IconBtn icon={<Power />} title={t(u.status === 'deactivated' ? m.actActivate : m.actDeactivate)}
        disabled={u.role === 'superadmin'} onClick={() => toggleStatus(u)} />}
      {/* Purge appears ONLY on already-deactivated, non-superadmin users — a deliberate second step. */}
      {isSuper && u.status === 'deactivated' && u.role !== 'superadmin' &&
        <IconBtn icon={<Trash2 />} title={t(m.actPurge)} onClick={() => purgeUser(u)} />}
    </div>
  );

  const FIELD_PLACEHOLDERS: Record<string, string> = {
    full_name_th: t(m.nameTh), full_name_en: t(m.nameEn),
    email: t(m.email), password: t(m.password),
    license_number: t(m.licenseNo),
  };

  const poolPctNum = parseFloat(poolLimit);
  const poolHasValue = Number.isFinite(poolPctNum) && poolPctNum > 0;
  const poolPct = poolHasValue ? Math.min(100, Math.round((totalUsed / poolPctNum) * 100)) : 0;
  const poolToneColor = budgetToneHex(poolPct / 100, CHART); // shared thresholds/colors (lib/labels.ts)

  return (
    <div className="p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
        action={isSuper ? <Button onClick={() => setShowForm(v => !v)}>{t(m.addUser)}</Button> : undefined}
      />

      {/* Role slot pools — superadmin-only (admins can't read /admin/slots). Columns track the CONTAINER
          (@container on AppShell), not the viewport — so this is correct in real-phone, auto, AND the
          forced-mobile 460px frame without needing the JS mobile flag (a container query, unlike md:,
          shrinks with the frame). One column below a 400px container: two cards across a 320px phone left
          the capacity field 43px wide, which clipped "100" behind its spinner. */}
      {isSuper && (<>
      <div className="grid grid-cols-1 gap-3 mb-6 @min-[400px]:grid-cols-2 @min-[768px]:grid-cols-4">
        {slots.map(s => {
          // admin/auditor capacity is enforced PER-COUNCIL (council_slots). The card now shows the
          // truthful aggregate: used = cross-council count, capacity = SUM of every council's pool
          // (backend slotUsage), e.g. 16/36 instead of the old 16/5. There's nothing to edit globally
          // for them (the backend rejects it) — so we drop the input and point at the per-council panel.
          const perCouncil = s.role === 'admin' || s.role === 'auditor';
          const locked = s.role === 'superadmin';              // physician editable; superadmin = fixed singleton
          const full = !perCouncil && s.remaining <= 0;
          return (
            <div key={s.role} className="rounded-xl border border-border p-4">
              <p className="text-sm font-medium">{ROLE_LABELS[s.role] ? t(ROLE_LABELS[s.role]) : s.role}</p>
              <p className={`text-2xl font-semibold tabular-nums mt-1 ${full ? 'text-destructive' : ''}`}>{s.used}<span className="text-muted-foreground text-base">/{s.capacity}</span></p>
              <p className="text-xs text-muted-foreground">
                {perCouncil
                  ? t(m.slotsLeftAll, { n: s.remaining })
                  : t(m.slotsLeft, { n: s.remaining })}
              </p>
              {perCouncil ? (
                <p className="text-xs text-muted-foreground mt-2">{t(m.setPerCouncil)}</p>
              ) : (
                // Every input + button row on this page shares one height (self-stretch, or an
                // items-stretch pair where a label wraps): the text-sm field and the text-xs button
                // differ below 1280px, and on touch the 44px floor grows the button. min-w-19 (4.75rem)
                // holds four digits plus the spinner at the 16px touch font (measured 74px).
                <div className="flex items-center gap-1.5 mt-2">
                  <input type="number" min={0} disabled={locked}
                    className="flex-1 min-w-19 self-stretch border rounded-md px-2 py-1 text-sm bg-background disabled:opacity-50"
                    value={cap[s.role] ?? ''} onChange={e => setCap(c => ({ ...c, [s.role]: e.target.value }))} />
                  <Button variant="outline" className="text-xs px-2 py-1 h-auto shrink-0 self-stretch" disabled={locked} onClick={() => saveCap(s.role)}>
                    {locked ? '🔒' : t(m.set)}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Per-council admin/auditor capacity — the pool actually enforced (the global admin/auditor
          card above is display-only). Pick a council to edit its real capacity. */}
      <div className="rounded-xl border border-border p-4 mb-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-sm font-medium">{t(m.perCouncilCap)}</p>
          <select className="border rounded-md px-2 py-1 text-sm bg-background"
            value={slotCouncil} onChange={e => { setSlotCouncil(e.target.value); loadCouncilSlots(e.target.value); }}>
            <option value="">{t(m.selectCouncilShort)}</option>
            {councils.map(c => <option key={c.id} value={c.id} {...contentProps(pickStored(lang, c.name_th, c.name_en), lang)}>{pickStored(lang, c.name_th, c.name_en)}</option>)}
          </select>
        </div>

        {/* Read-only breakdown: how many admins/auditors are ACTIVE in each council (used/capacity). */}
        {councilSlotsAll.length > 0 && mobile && (
          <div className="mt-3 space-y-2">
            {councilSlotsAll.map(c => {
              const cell = (role: string) => {
                const s = c.slots.find(x => x.role === role);
                if (!s) return '—';
                return <span className={s.remaining <= 0 ? 'text-danger' : ''}>{s.used}<span className="text-muted-foreground">/{s.capacity}</span></span>;
              };
              return (
                <div key={c.council_id} className="rounded-lg border border-border p-3 text-sm">
                  <p {...contentProps(pickStored(lang, c.name_th, c.name_en), lang)}><span className="font-medium">{c.code}</span> <span className="text-xs text-muted-foreground">{pickStored(lang, c.name_th, c.name_en)}</span></p>
                  <div className="mt-1 flex gap-5 text-xs tabular-nums">
                    <span className="text-muted-foreground">{t(m.slotAdmin)}: <span className="text-foreground">{cell('admin')}</span></span>
                    <span className="text-muted-foreground">{t(m.slotAuditor)}: <span className="text-foreground">{cell('auditor')}</span></span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {councilSlotsAll.length > 0 && !mobile && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground text-left">
                  <th className="font-medium py-1 pr-3">{t(sh.colCouncil)}</th>
                  <th className="font-medium py-1 px-2 text-right">{t(m.slotAdmin)}</th>
                  <th className="font-medium py-1 px-2 text-right">{t(m.slotAuditor)}</th>
                </tr>
              </thead>
              <tbody>
                {councilSlotsAll.map(c => {
                  const cell = (role: string) => {
                    const s = c.slots.find(x => x.role === role);
                    if (!s) return <span className="text-muted-foreground">—</span>;
                    return <span className={s.remaining <= 0 ? 'text-danger' : ''}>{s.used}<span className="text-muted-foreground">/{s.capacity}</span></span>;
                  };
                  return (
                    <tr key={c.council_id} className="border-t border-border">
                      <td className="py-1.5 pr-3" {...contentProps(pickStored(lang, c.name_th, c.name_en), lang)}><span className="font-medium">{c.code}</span> <span className="text-xs text-muted-foreground">{pickStored(lang, c.name_th, c.name_en)}</span></td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{cell('admin')}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{cell('auditor')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {slotCouncil && (
          <div className="grid grid-cols-1 gap-3 mt-3 @min-[520px]:grid-cols-2">
            {councilSlots.map(s => {
              const full = s.remaining <= 0;
              return (
                <div key={s.role} className="rounded-lg border border-border p-3">
                  <p className="text-sm font-medium">{ROLE_LABELS[s.role] ? t(ROLE_LABELS[s.role]) : s.role}</p>
                  <p className={`text-xl font-semibold tabular-nums mt-1 ${full ? 'text-danger' : ''}`}>{s.used}<span className="text-muted-foreground text-base">/{s.capacity}</span></p>
                  <p className="text-xs text-muted-foreground">{t(m.slotsLeft, { n: s.remaining })}</p>
                  <div className="flex items-center gap-1.5 mt-2">
                    <input type="number" min={0}
                      className="flex-1 min-w-19 self-stretch border rounded-md px-2 py-1 text-sm bg-background"
                      value={ccap[s.role] ?? ''} onChange={e => setCcap(c => ({ ...c, [s.role]: e.target.value }))} />
                    <Button variant="outline" className="text-xs px-2 py-1 h-auto shrink-0 self-stretch" onClick={() => saveCouncilCap(s.role)}>{t(m.set)}</Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Total API budget pool — the org-wide Anthropic key allocation; tracks total spend vs pool. */}
      <div className="rounded-xl border border-border p-4 mb-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-sm font-medium">{t(m.poolTitle)}</p>
          <a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noopener noreferrer"
            className="text-xs px-2 py-1 border rounded-lg inline-flex items-center hover:bg-secondary">
            {t(m.consoleLink)}
          </a>
        </div>
        <p className="text-sm text-muted-foreground mt-0.5">
          {t(m.poolDesc)}
        </p>
        {/* Say what it DOES. Until 2026-09-07 this field was stored, rendered here, and enforced
            nowhere — an operator who typed 12 believed spend stopped at $12 while the only real
            ceiling was the Anthropic balance. It now pauses the evaluation drain, which is the
            largest single spend; per-turn chat keeps its own per-user ceilings. Saying so matters
            because pausing scoring is a consequence someone should choose deliberately. */}
        <p className="text-sm text-muted-foreground mt-1">
          {t(m.poolPauseA)}<strong>{t(m.poolPauseB)}</strong>{t(m.poolPauseC)}<span className="font-mono">/health/deep</span>{t(m.poolPauseD)}<span className="font-mono">0</span>{t(m.poolPauseE)}
        </p>
        <div className="flex items-baseline justify-between gap-2 mt-2">
          <span className="text-sm text-muted-foreground">{t(m.used)}</span>
          <span className={`text-lg font-semibold tabular-nums ${poolPct >= 90 ? 'text-danger' : ''}`}>
            ${totalUsed.toFixed(4)}{poolHasValue ? <span className="text-muted-foreground text-sm"> / ${poolPctNum.toFixed(2)} ({poolPct}%)</span> : null}
          </span>
        </div>
        {poolHasValue && (
          <div className="h-2 mt-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full" style={{ width: `${poolPct}%`, backgroundColor: poolToneColor }} /></div>
        )}
        <div className="flex items-center gap-2 mt-3">
          <span className="text-sm text-muted-foreground">{t(m.setPool)}</span>
          {/* Its own pair: this label wraps on a phone, and a row-level stretch would pull the
              field and button up to the label's three lines. */}
          <div className="flex items-stretch gap-2">
            <input type="number" min={0} step="1"
              className="w-28 border rounded-md px-2 py-1 text-sm bg-background"
              placeholder={t(m.poolPlaceholder)} value={poolLimit} onChange={e => setPoolLimit(e.target.value)} />
            <Button variant="outline" className="text-xs px-3 py-1 h-auto" onClick={savePool}>{t(common.ui.save)}</Button>
          </div>
        </div>
        <p className="text-sm text-muted-foreground mt-1.5">
          {t(m.poolFootnote)}
        </p>
      </div>

      {/* Standard AI usage limit — default budget per physician (per-user overrides set in Edit). */}
      <div className="rounded-xl border border-border p-4 mb-4">
        <p className="text-sm font-medium">{t(m.stdTitle)}</p>
        <p className="text-sm text-muted-foreground mt-0.5">{t(m.stdDesc)}</p>
        <div className="flex items-center gap-2 mt-2">
          <span className="text-sm text-muted-foreground">$</span>
          <input type="number" min={0} step="0.05"
            className="w-24 self-stretch border rounded-md px-2 py-1 text-sm bg-background"
            value={stdLimit} onChange={e => setStdLimit(e.target.value)} />
          <Button variant="outline" className="text-xs px-3 py-1 h-auto self-stretch" onClick={saveStdLimit}>{t(common.ui.save)}</Button>
        </div>
      </div>

      {/* Standard AUDITOR AI usage limit — the separate auditor pool's default (per-user overrides in Edit).
          Auditors get their own $0.50 credit for the AI discussion chat, independent of physician spend. */}
      <div className="rounded-xl border border-border p-4 mb-6">
        <p className="text-sm font-medium">{t(m.auditorStdTitle)}</p>
        <p className="text-sm text-muted-foreground mt-0.5">
          {t(m.auditorStdDesc, { total: auditorTotalUsed.toFixed(4) })}
        </p>
        <div className="flex items-center gap-2 mt-2">
          <span className="text-sm text-muted-foreground">$</span>
          <input type="number" min={0} step="0.05"
            className="w-24 self-stretch border rounded-md px-2 py-1 text-sm bg-background"
            value={auditorStdLimit} onChange={e => setAuditorStdLimit(e.target.value)} />
          <Button variant="outline" className="text-xs px-3 py-1 h-auto self-stretch" onClick={saveAuditorStdLimit}>{t(common.ui.save)}</Button>
        </div>
      </div>
      </>)}

      {msg && <p className="mb-4 text-sm rounded-lg border border-border bg-secondary px-3 py-2">{show(msg)}</p>}

      {isSuper && showForm && (
        <div ref={addFormRef} className="border rounded-xl p-5 mb-6 space-y-4">
          {(['full_name_th','full_name_en','email'] as const).map(f => (
            <input key={f} className="w-full border rounded-lg px-3 py-2 text-sm"
              placeholder={FIELD_PLACEHOLDERS[f]} value={form[f]}
              type="text"
              onChange={e => setForm(s => ({ ...s, [f]: e.target.value }))} />
          ))}
          {/* Password with an eye toggle so the superadmin can verify what they typed before creating. */}
          <div className="relative">
            <input className="w-full border rounded-lg px-3 py-2 pr-10 text-sm"
              placeholder={FIELD_PLACEHOLDERS.password} value={form.password}
              type={showPw ? 'text' : 'password'}
              onChange={e => setForm(s => ({ ...s, password: e.target.value }))} />
            <button type="button" onClick={() => setShowPw(v => !v)}
              title={t(showPw ? m.hidePassword : m.showPassword)}
              aria-label={t(showPw ? m.hidePassword : m.showPassword)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground [&_svg]:size-4">
              {showPw ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <input className="w-full border rounded-lg px-3 py-2 text-sm"
            placeholder={FIELD_PLACEHOLDERS.license_number} value={form.license_number} type="text"
            onChange={e => setForm(s => ({ ...s, license_number: e.target.value }))} />
          {/* Same options as the edit panel — 'special' (User+Auditor) maps to physician+can_audit via roleToWire. */}
          <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background"
            value={form.role} onChange={e => setForm(s => ({ ...s, role: e.target.value }))}>
            {EDIT_ROLE_OPTIONS.map(o => <option key={o.key} value={o.key}>{t(o.label)}</option>)}
          </select>
          {/* Council → specialty cascade: changing council clears the (now-foreign) specialty. */}
          <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background"
            value={form.council_id} onChange={e => setForm(s => ({ ...s, council_id: e.target.value, specialty_id: '' }))}>
            <option value="">{t(sh.selectCouncil)}</option>
            {councils.map(c => <option key={c.id} value={c.id} {...contentProps(pickStored(lang, c.name_th, c.name_en), lang)}>{pickStored(lang, c.name_th, c.name_en)}</option>)}
          </select>
          <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background disabled:opacity-50"
            value={form.specialty_id} disabled={!form.council_id || specialtiesFor(form.council_id).length === 0}
            onChange={e => setForm(s => ({ ...s, specialty_id: e.target.value }))}>
            <option value="">{t(sh.selectSpecialty)}</option>
            {specialtiesFor(form.council_id).map(s => <option key={s.id} value={s.id} {...contentProps(pickStored(lang, s.name_th, s.name_en), lang)}>{pickStored(lang, s.name_th, s.name_en)}</option>)}
          </select>
          <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background"
            value={form.position} onChange={e => setForm(s => ({ ...s, position: e.target.value }))}>
            <option value="">{t(sh.selectTrainingLevel)}</option>
            {POSITION_OPTIONS.map(p => <option key={p.key} value={p.key}>{t(p.label)}</option>)}
          </select>
          {err && <p className="text-danger text-sm">{show(err)}</p>}
          <Button className="w-full" onClick={createUser} disabled={creating}>
            {creating ? t(sh.creating) : t(m.createUser)}
          </Button>
        </div>
      )}

      {/* Edit panel — a centered modal overlay so it's always in view (the ✎ button can be far
          down a long table; an inline panel would open above the fold and look like it did nothing).
          Click the backdrop or Cancel to close. */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4"
          onClick={() => setEditing(null)}>
        <div role="dialog" aria-modal="true" aria-labelledby="edit-user-title"
          className="w-full max-w-lg my-8 border rounded-xl bg-card p-5 space-y-3 shadow-xl animate-in fade-in zoom-in-95 duration-150"
          onClick={e => e.stopPropagation()}>
          <p id="edit-user-title" className="font-medium">{t(m.edit)} — <span {...contentProps(editing.full_name_en, lang)}>{editing.full_name_en}</span></p>
          <input data-content className="w-full border rounded-lg px-3 py-2 text-sm" value={editing.full_name_th}
            placeholder={t(m.nameTh)} onChange={e => setEditing(u => u && ({ ...u, full_name_th: e.target.value }))} />
          <input data-content className="w-full border rounded-lg px-3 py-2 text-sm" value={editing.full_name_en}
            placeholder={t(m.nameEn)} onChange={e => setEditing(u => u && ({ ...u, full_name_en: e.target.value }))} />
          <input data-content className="w-full border rounded-lg px-3 py-2 text-sm" value={editing.license_number ?? ''}
            placeholder={t(m.licenseNo)} onChange={e => setEditing(u => u && ({ ...u, license_number: e.target.value }))} />
          {/* Per-user ceilings, $ beside tokens. grid-cols-1 first: a bare `grid` overflows a phone. */}
          {editing.role === 'physician' && (
            <div className="grid grid-cols-1 gap-3 @min-[520px]:grid-cols-2">
              <div>
                <label htmlFor="edit-limit-usd" className="block text-xs text-muted-foreground mb-1">{t(m.limitLabel)}</label>
                <input id="edit-limit-usd" className="w-full border rounded-lg px-3 py-2 text-sm" type="number" min={0} step="0.05"
                  value={editLimit}
                  placeholder={t(m.limitPlaceholder)}
                  onChange={e => setEditLimit(e.target.value)} />
                <p className="text-xs text-muted-foreground mt-1">{t(m.limitHint, { std: parseFloat(stdLimit) || 0 })}</p>
              </div>
              <div>
                <label htmlFor="edit-limit-tokens" className="block text-xs text-muted-foreground mb-1">{t(m.tokenLabel)}</label>
                <input id="edit-limit-tokens" className="w-full border rounded-lg px-3 py-2 text-sm tabular-nums" type="number" inputMode="numeric" min={0} max={MAX_TOKEN_OVERRIDE} step={1}
                  value={editTokens}
                  placeholder={t(m.tokenPlaceholder)}
                  onChange={e => setEditTokens(e.target.value)} />
                <p className="text-xs text-muted-foreground mt-1">
                  {t(m.tokenHint, { org: stdTokens > 0 ? fmtTokens(stdTokens) : t(shell.ui.noCap) })}
                </p>
              </div>
            </div>
          )}
          {(editing.role === 'auditor' || editing.can_audit === true) && (
            <div className="grid grid-cols-1 gap-3 @min-[520px]:grid-cols-2">
              <div>
                <label htmlFor="edit-auditor-limit-usd" className="block text-xs text-muted-foreground mb-1">{t(m.auditorLimitLabel)}</label>
                <input id="edit-auditor-limit-usd" className="w-full border rounded-lg px-3 py-2 text-sm" type="number" min={0} step="0.05"
                  value={editAuditorLimit}
                  placeholder={t(m.auditorLimitPlaceholder)}
                  onChange={e => setEditAuditorLimit(e.target.value)} />
                <p className="text-xs text-muted-foreground mt-1">{t(m.auditorLimitHint, { std: parseFloat(auditorStdLimit) || 0 })}</p>
              </div>
              <div>
                <label htmlFor="edit-auditor-limit-tokens" className="block text-xs text-muted-foreground mb-1">{t(m.auditorTokenLabel)}</label>
                <input id="edit-auditor-limit-tokens" className="w-full border rounded-lg px-3 py-2 text-sm tabular-nums" type="number" inputMode="numeric" min={0} max={MAX_TOKEN_OVERRIDE} step={1}
                  value={editAuditorTokens}
                  placeholder={t(m.tokenPlaceholder)}
                  onChange={e => setEditAuditorTokens(e.target.value)} />
                <p className="text-xs text-muted-foreground mt-1">
                  {t(m.tokenHint, { org: auditorStdTokens > 0 ? fmtTokens(auditorStdTokens) : t(shell.ui.noCap) })}
                </p>
              </div>
            </div>
          )}
          {editing.role === 'superadmin' ? (
            <input className="w-full border rounded-lg px-3 py-2 text-sm bg-muted text-muted-foreground"
              value={t(m.superLocked)} disabled readOnly />
          ) : (
            <>
              {/* 'special' is UI-only — roleToUi/roleToWire (lib/labels) encode the physician+can_audit pair. */}
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background"
                value={roleToUi(editing.role, editing.can_audit)}
                onChange={e => setEditing(u => u && ({ ...u, ...roleToWire(e.target.value) }))}>
                {EDIT_ROLE_OPTIONS.map(o => <option key={o.key} value={o.key}>{t(o.label)}</option>)}
              </select>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background"
                value={editing.council_id ?? ''} onChange={e => setEditing(u => u && ({ ...u, council_id: e.target.value, specialty_id: '' }))}>
                <option value="">{t(sh.selectCouncil)}</option>
                {councils.map(c => <option key={c.id} value={c.id} {...contentProps(pickStored(lang, c.name_th, c.name_en), lang)}>{pickStored(lang, c.name_th, c.name_en)}</option>)}
              </select>
              {/* Specialty + position apply only to council-scoped roles (not analyst/ethics). */}
              {['admin', 'physician', 'auditor'].includes(editing.role) && (<>
                <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background disabled:opacity-50"
                  value={editing.specialty_id ?? ''} disabled={!editing.council_id || specialtiesFor(editing.council_id).length === 0}
                  onChange={e => setEditing(u => u && ({ ...u, specialty_id: e.target.value }))}>
                  <option value="">{t(sh.selectSpecialty)}</option>
                  {specialtiesFor(editing.council_id).map(s => <option key={s.id} value={s.id} {...contentProps(pickStored(lang, s.name_th, s.name_en), lang)}>{pickStored(lang, s.name_th, s.name_en)}</option>)}
                </select>
                <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background"
                  value={editing.position ?? ''} onChange={e => setEditing(u => u && ({ ...u, position: e.target.value }))}>
                  <option value="">{t(sh.selectTrainingLevel)}</option>
                  {POSITION_OPTIONS.map(p => <option key={p.key} value={p.key}>{t(p.label)}</option>)}
                </select>
              </>)}
            </>
          )}
          <div className="flex gap-2">
            <Button onClick={saveEdit} disabled={saving}>{saving ? t(common.ui.saving) : t(common.ui.save)}</Button>
            <Button variant="outline" onClick={() => setEditing(null)}>{t(shell.overlay.cancel)}</Button>
          </div>
        </div>
        </div>
      )}

      {/* Pending auditor-role requests — admin (council-scoped) + superadmin; renders nothing when empty. */}
      {requests.length > 0 && (
        <div className="border rounded-xl p-4 mb-6">
          <p className="text-sm font-medium">{t(m.requestsTitle)} <span className="text-muted-foreground font-normal">({requests.length})</span></p>
          <div className="mt-2 space-y-2">
            {requests.map(r => (
              <div key={r.id} className="flex items-center justify-between gap-3 flex-wrap border-t border-border pt-2 first:border-t-0 first:pt-0">
                <div className="min-w-0">
                  <p className="text-sm" {...contentProps(r.full_name_th || r.full_name_en, lang)}>
                    {r.full_name_th || r.full_name_en || '—'}
                    {r.full_name_th && r.full_name_en ? <span className="text-xs text-muted-foreground"> · {r.full_name_en}</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground"><span {...contentProps(r.email ?? '—', lang)}>{r.email ?? '—'}</span> · {new Date(r.created_at).toLocaleDateString(dateLocale(lang))}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {/* Admins see pending requests read-only; only superadmin can decide them. */}
                  {isSuper ? (
                    <>
                      <Button size="sm" onClick={() => decideRequest(r, 'approve')}>{t(m.approve)}</Button>
                      <Button size="sm" variant="outline" onClick={() => decideRequest(r, 'reject')}>{t(m.reject)}</Button>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t(m.awaitingSuper)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Name search — debounced server-side ?q= (professionals carries no email column);
          composes with the status chips below. */}
      <input
        className="w-full max-w-sm border rounded-lg px-3 py-2 text-sm mb-3 bg-background"
        placeholder={t(m.search)}
        value={q} onChange={e => setQ(e.target.value)} />

      {/* Account-status filter (server-side; default hides deactivated members). */}
      <div className="flex gap-2 mb-2 flex-wrap">
        {STATUS_FILTERS.map(f => (
          <Button key={f.key} variant={statusFilter === f.key ? 'default' : 'outline'} size="sm" onClick={() => setStatusFilter(f.key)}>
            {t(f.label)}
          </Button>
        ))}
      </div>

      {/* Role filter — admin + superadmin. Backend ?role= is council-scoped for admins (admin.js),
          so an admin filters within their own council; superadmin filters across all. The Superadmin
          chip is hidden for admins (a council-scoped query never returns the global superadmin). All
          filter rows compose server-side, so "Showing X of Y" stays correct. */}
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <span className="mr-1 text-xs text-muted-foreground">{t(sh.colRole)}</span>
        {(isSuper ? ROLE_FILTERS : ROLE_FILTERS.filter(f => f.key !== 'superadmin')).map(f => (
          <Button key={f.key || 'all'} variant={roleFilter === f.key ? 'default' : 'outline'} size="sm" onClick={() => setRoleFilter(f.key)}>
            {t(f.label)}
          </Button>
        ))}
      </div>

      {/* Council filter — superadmin only (admins are already pinned to one council). Changing council
          clears the specialty filter (its options are council-scoped). */}
      {isSuper && (
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <span className="mr-1 text-xs text-muted-foreground">{t(sh.colCouncil)}</span>
          <Button variant={councilFilter === '' ? 'default' : 'outline'} size="sm" onClick={() => { setCouncilFilter(''); setSpecialtyFilter([]); }}>{t(m.allCouncils)}</Button>
          {councils.map(c => (
            <Button key={c.id} variant={councilFilter === c.id ? 'default' : 'outline'} size="sm" onClick={() => { setCouncilFilter(c.id); setSpecialtyFilter([]); }}>
              <span {...contentProps(pickStored(lang, c.name_th, c.name_en), lang)}>{pickStored(lang, c.name_th, c.name_en)}</span>
            </Button>
          ))}
        </div>
      )}

      {/* Specialty filter — superadmin only (the layer under council). Lists the selected council's
          specialties, or all when no council is chosen. */}
      {isSuper && (councilFilter ? specialtiesFor(councilFilter) : specialties).length > 0 && (
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <span className="mr-1 text-xs text-muted-foreground">{t(m.filterSpecialty)}</span>
          <Button variant={specialtyFilter.length === 0 ? 'default' : 'outline'} size="sm" onClick={() => setSpecialtyFilter([])}>{t(m.all)}</Button>
          {(councilFilter ? specialtiesFor(councilFilter) : specialties).map(s => (
            <Button key={s.id} variant={specialtyFilter.includes(s.id) ? 'default' : 'outline'} size="sm"
              onClick={() => setSpecialtyFilter(f => f.includes(s.id) ? f.filter(x => x !== s.id) : [...f, s.id])}>
              <span {...contentProps(pickStored(lang, s.name_th, s.name_en), lang)}>{pickStored(lang, s.name_th, s.name_en)}</span>
            </Button>
          ))}
        </div>
      )}

      {/* Medical Training Level filter — superadmin only. Includes gp (admin-set accounts can be GPs). */}
      {isSuper && (
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <span className="mr-1 text-xs text-muted-foreground">{t(m.filterTrainingLevel)}</span>
          <Button variant={positionFilter.length === 0 ? 'default' : 'outline'} size="sm" onClick={() => setPositionFilter([])}>{t(m.all)}</Button>
          {POSITION_OPTIONS.map(p => (
            <Button key={p.key} variant={positionFilter.includes(p.key) ? 'default' : 'outline'} size="sm"
              onClick={() => setPositionFilter(f => f.includes(p.key) ? f.filter(x => x !== p.key) : [...f, p.key])}>
              {t(p.label)}
            </Button>
          ))}
        </div>
      )}

      {/* Loaded-vs-total count for the user list (respects the active status filter). */}
      <p className="mb-3 text-xs text-muted-foreground">
        {t(common.ui.showing, { shown: users.length, total })}
      </p>

      {tableAsCards ? (
        <div className="space-y-3">
          {users.map(u => (
            <div key={u.id} className="rounded-xl border border-border p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium" {...contentProps(u.full_name_th, lang)}>{u.full_name_th}{u.pseudonym ? ` · ${u.pseudonym}` : ''}</p>
                <span className="inline-flex items-center gap-1.5 shrink-0">
                  <Badge variant="outline">{ROLE_LABELS[u.role] ? t(ROLE_LABELS[u.role]) : u.role}</Badge>
                  {u.can_audit && <SpecialChip />}
                </span>
              </div>
              <p className="text-sm text-muted-foreground" {...contentProps(u.full_name_en, lang)}>{u.full_name_en}</p>
              {u.role !== 'superadmin' && <p className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Building2 className="size-3.5" /> <span {...contentProps(councilName(u.council_id), lang)}>{councilName(u.council_id)}</span></p>}
              {u.specialties?.name_th && <p className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Stethoscope className="size-3.5" /> <span {...contentProps(pickStored(lang, u.specialties.name_th, u.specialties.name_en), lang)}>{pickStored(lang, u.specialties.name_th, u.specialties.name_en)}</span>{u.position ? ` · ${posText(u.position)}` : ''}</p>}
              {(u.role === 'physician' || u.role === 'auditor' || u.can_audit) && <div className="pt-1"><UsageCell u={u} /></div>}
              <div className="flex items-center justify-between pt-1">
                <StatusBadge s={u.status} />
                <RowActions u={u} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        // Natural auto-layout table: every header and cell is whitespace-nowrap (one line, full text, no
        // truncation), so each column sizes to its content. The page is full-width (no max-w cap) so wide
        // monitors show the whole table without scrolling; the overflow-x-auto wrapper lets laptops too
        // narrow to fit all 8 columns scroll horizontally instead of wrapping. (≤767px uses the cards above.)
        <div className="border rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-secondary"><tr>
              <th className="px-3 py-3 text-left whitespace-nowrap">{t(m.colNameTh)}</th>
              <th className="px-3 py-3 text-left whitespace-nowrap">{t(m.colNameEn)}</th>
              <th className="px-3 py-3 text-left whitespace-nowrap">{t(sh.colRole)}</th>
              <th className="px-3 py-3 text-left whitespace-nowrap">{t(sh.colCouncil)}</th>
              <th className="px-3 py-3 text-left whitespace-nowrap">{t(m.filterSpecialty)}</th>
              <th className="px-3 py-3 text-left whitespace-nowrap">{t(m.colUsage)}</th>
              <th className="px-3 py-3 text-left whitespace-nowrap">{t(sh.colStatus)}</th>
              <th className="px-3 py-3 text-right whitespace-nowrap">{t(sh.colActions)}</th>
            </tr></thead>
            <tbody>{users.map(u => (
              <tr key={u.id} className="border-t hover:bg-secondary/60">
                <td className="px-3 py-3 whitespace-nowrap" {...contentProps(u.full_name_th, lang)}>{u.full_name_th}{u.pseudonym ? <span className="text-muted-foreground text-xs"> · {u.pseudonym}</span> : ''}</td>
                <td className="px-3 py-3 text-muted-foreground whitespace-nowrap" {...contentProps(u.full_name_en, lang)}>{u.full_name_en}</td>
                <td className="px-3 py-3 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <Badge variant="outline">{ROLE_LABELS[u.role] ? t(ROLE_LABELS[u.role]) : u.role}</Badge>
                    {u.can_audit && <SpecialChip />}
                  </span>
                </td>
                <td className="px-3 py-3 text-muted-foreground whitespace-nowrap">{u.role === 'superadmin' ? t(m.allCouncilsCell) : <span {...contentProps(councilName(u.council_id), lang)}>{councilName(u.council_id)}</span>}</td>
                <td className="px-3 py-3 text-muted-foreground whitespace-nowrap">
                  <span {...contentProps(pickStored(lang, u.specialties?.name_th, u.specialties?.name_en) || '—', lang)}>{pickStored(lang, u.specialties?.name_th, u.specialties?.name_en) || '—'}</span>{u.position ? <span className="text-xs"> · {posText(u.position)}</span> : ''}
                </td>
                <td className="px-3 py-3 whitespace-nowrap"><UsageCell u={u} /></td>
                <td className="px-3 py-3 whitespace-nowrap"><StatusBadge s={u.status} /></td>
                <td className="px-3 py-3 text-right whitespace-nowrap"><RowActions u={u} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {users.length < total && (
        <div className="mt-5 flex justify-center">
          <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? t(common.ui.loading) : t(common.ui.loadMore)}
          </Button>
        </div>
      )}
    </div>
  );
}
