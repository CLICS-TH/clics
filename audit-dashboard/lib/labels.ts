// Single source of truth for status/role labels and the PIS-7 weighting,
// shared across the admin and auditor pages.
import { CHART_LIGHT, type ChartPalette } from './chart-colors';
import { common } from './i18n/messages/common';
import type { Msg } from './i18n/types';

// Labels are dictionary entries (lib/i18n/messages/common.ts): draw one with t(STATUS_MAP[status]).
export const STATUS_MAP: Record<string, Msg> = common.status;

export const ROLE_LABELS: Record<string, Msg> = common.role;

// "special" is a UI-only role value = a physician who ALSO holds auditor rights (can_audit).
// These two helpers are the single home for that virtual-role encoding, so the rule can't drift
// across the invites + users admin pages.
export function roleToWire(uiRole: string): { role: string; can_audit: boolean } {
  return uiRole === 'special' ? { role: 'physician', can_audit: true } : { role: uiRole, can_audit: false };
}
export function roleToUi(role: string, can_audit?: boolean | null): string {
  return role === 'physician' && can_audit ? 'special' : role;
}

// Medical training level (formerly "position"), mirroring backend lib/specialties POSITIONS.
// 'gp' = General Practitioner is admin-only (not offered in self-signup onboarding).
export const POSITION_OPTIONS: { key: string; label: Msg }[] = Object.entries(common.position).map(([key, label]) => ({ key, label }));
export const positionLabel = (key?: string | null): Msg | null => POSITION_OPTIONS.find(p => p.key === key)?.label ?? null;
// The compact wording, for the sidebar's identity line.
export const POSITION_COMPACT: Record<string, Msg> = common.positionCompact;

// Account lifecycle (NOT the same as PLE status above).
export const ACCOUNT_STATUS_MAP: Record<string, Msg> = common.accountStatus;

// Invite lifecycle (POST/GET /admin/invites).
export const INVITE_STATUS_MAP: Record<string, Msg> = common.inviteStatus;

// PIS-7 domain weights (must mirror backend/src/services/ple-gate.js).
export const WEIGHTS: Record<string, number> = {
  d1: 0.15, d2: 0.20, d3: 0.15, d4: 0.15, d5: 0.15, d6: 0.10, d7: 0.10,
};

// PIS-7 domain keys + abbreviated labels, positionally aligned (ICC dashboard + executive overview).
export const DOMAIN_KEYS = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'];
export const DOMAIN_LABELS = ['CQI', 'RD', 'CI', 'II', 'CA', 'RS', 'ALPS'];

// Headline PLE cards from GET /admin/stats. Covers EVERY status so the cards reconcile to the
// total (Evaluated + Awaiting QA + Did-not-pass + In-progress = Total) — ple_fail_t1 once had no
// card and the numbers never added up. key '' = all; in_progress = active+ended+ple_pass (the
// same UI bucket the PLEs page filters by).
export function pleStatusCards(stats: Record<string, number> | null | undefined) {
  const s = stats ?? {};
  const inProgress = (s.active ?? 0) + (s.ended ?? 0) + (s.ple_pass ?? 0);
  const c = common.pleCard;
  return [
    { label: c.total, value: s.total ?? 0, key: '' },
    { label: c.evaluated, value: s.evaluated ?? 0, key: 'evaluated' },
    { label: c.awaitingQa, value: s.ple_flag_t2 ?? 0, key: 'ple_flag_t2' },
    { label: c.didNotPass, value: s.ple_fail_t1 ?? 0, key: 'ple_fail_t1' },
    { label: c.inProgress, value: inProgress, key: 'in_progress' },
  ] satisfies { label: Msg; value: number; key: string }[];
}

// Org API-budget meter tone — one set of thresholds everywhere (amber ≥75%, red ≥90%).
// Colors come from the shared chart palette so the meter, charts, and --chart-* tokens never drift.
// Pass the palette for the active theme (useChartColors()); the light set is the default.
export function budgetToneHex(fraction: number, palette: ChartPalette = CHART_LIGHT): string {
  return fraction >= 0.9 ? palette.fail : fraction >= 0.75 ? palette.warn : palette.pass;
}

// Token counts, two ways. `fmtTokens` is the SETTINGS figure (300,000 — a number an operator types and
// checks digit by digit); `fmtTokensK` is the METER figure (184k / 300k — two numbers in one narrow
// cell, so a single unit with no decimals keeps them comparable at a glance). null/undefined → "—":
// the callers decide what an absent ceiling MEANS (no cap) before they format it.
export function fmtTokens(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Math.round(Number(n)).toLocaleString('en-US');
}
export function fmtTokensK(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  if (Math.abs(v) < 1000) return String(Math.round(v));
  return `${Math.round(v / 1000).toLocaleString('en-US')}k`;
}

// 0–5 domain scores → 0–100 composite (max = 5 × 1.0 × 20).
export function computeComposite(scores: Record<string, number>): number {
  return Object.entries(WEIGHTS).reduce((a, [k, w]) => a + (scores[k] ?? 0) * w, 0) * 20;
}

// Coarse clinical topic from a chief complaint, used to group a user's sessions "by case type". The complaint is
// stored text in either language; the Thai keywords are written as escapes (this file holds no Thai script):
// breathe, fever, cough, stomach ache, headache (two spellings).
export function caseCategory(chief?: string | null): Msg {
  const c = (chief || '').toLowerCase();
  const k = common.caseCategory;
  if (/chest pain|substernal|angina|acs/.test(c)) return k.chestPain;
  if (/dyspn|breathless|short(ness)? of breath|\bsob\b|\u0e2b\u0e32\u0e22\u0e43\u0e08/.test(c)) return k.dyspnea;
  if (/fever|cough|pneumonia|sepsis|\u0e44\u0e02\u0e49|\u0e44\u0e2d/.test(c)) return k.feverCough;
  if (/abdom|\brlq\b|appendic|\u0e1b\u0e27\u0e14\u0e17\u0e49\u0e2d\u0e07/.test(c)) return k.abdominal;
  if (/headache|occipital|thunderclap|\u0e1b\u0e27\u0e14\u0e2b\u0e31\u0e27|\u0e1b\u0e27\u0e14\u0e28\u0e35\u0e23\u0e29\u0e30/.test(c)) return k.headache;
  return k.other;
}
