// Populated bodies for the dashboard walk's stub API (checks/dashboard-shell.mjs shellApi): one per data-heavy
// endpoint, keyed by pathname without the query string. Stored values (names, councils, specialties, notes,
// complaints, transcript turns, booth teasers and comments) are Thai, so a page that prints one outside
// data-content shows Thai to an English reader and fails dashboard-language/one-language. Server-written
// English (interpretation, gate.why, inter_auditor_note, check warning / error, embedding.reason, retention why)
// is worded as backend/src and rimpl/src word it. Every name and address is invented.
//
// `/auth/me` is left out on purpose: the walk's /login view needs it to answer {}.

const T = '2026-11-24T07:05:00.000Z';
const D = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'];
const perDomain = (fn) => Object.fromEntries(D.map((d, i) => [d, fn(i)]));
const stat = (icc, n = 24, interpretation = icc >= 0.95 ? 'Excellent' : icc >= 0.85 ? 'Very Good' : icc >= 0.75 ? 'Good' : 'Below target (< 0.75)') =>
  ({ icc, lower: Number((icc - 0.1).toFixed(3)), upper: Number((icc + 0.05).toFixed(3)), n, interpretation });
const FLAT = { icc: null, lower: null, upper: null, n: 6, interpretation: 'Insufficient variance (identical scores)' };

// ---- councils, specialties, people -------------------------------------------------------------------------
const COUNCILS = [
  { id: 'c1', code: 'TMC', name_th: 'แพทยสภา', name_en: 'Medical Council of Thailand', active: true },
  { id: 'c2', code: 'TNMC', name_th: 'สภาการพยาบาล', name_en: 'Nursing and Midwifery Council', active: true },
];
const SPECIALTIES = [
  { id: 's1', council_id: 'c1', code: 'MED', name_th: 'อายุรศาสตร์', name_en: 'Internal Medicine' },
  { id: 's2', council_id: 'c1', code: 'SURG', name_th: 'ศัลยศาสตร์', name_en: 'Surgery' },
  { id: 's3', council_id: 'c2', code: 'NUR', name_th: 'การพยาบาลผู้ใหญ่', name_en: 'Adult Nursing' },
];
const SLOTS = [
  { role: 'admin', capacity: 5, used: 2, remaining: 3 },
  { role: 'auditor', capacity: 20, used: 6, remaining: 14 },
  { role: 'physician', capacity: 100, used: 31, remaining: 69 },
];
const USERS = [
  { id: 'u1', role: 'physician', full_name_th: 'นพ. สมชาย ใจดี', full_name_en: 'Somchai Jaidee', status: 'active', pseudonym: 'P-001',
    council_id: 'c1', specialty_id: 's1', position: 'resident', license_number: 'ว.00001', specialties: SPECIALTIES[0],
    usage_cost_usd: 0.21, usage_limit_usd: null, usage_input_tokens: 120000, usage_output_tokens: 64000, usage_limit_tokens: null, can_audit: false },
  { id: 'u2', role: 'physician', full_name_th: 'พญ. สุดา รักเรียน', full_name_en: 'Suda Rakrian', status: 'active', pseudonym: 'P-002',
    council_id: 'c1', specialty_id: 's2', position: 'staff', specialties: SPECIALTIES[1], usage_cost_usd: 0.4, usage_limit_usd: 1,
    auditor_usage_cost_usd: 0.1, auditor_usage_limit_usd: 0.5, auditor_usage_input_tokens: 30000, auditor_usage_output_tokens: 9000, can_audit: true },
  { id: 'u3', role: 'auditor', full_name_th: 'ผศ. วิชัย ตรวจสอบ', full_name_en: 'Wichai Truatsop', status: 'active', pseudonym: null,
    council_id: 'c1', specialty_id: 's1', position: 'staff', specialties: SPECIALTIES[0], auditor_usage_cost_usd: 0.05, auditor_usage_limit_usd: null },
  { id: 'u4', role: 'admin', full_name_th: 'คุณมานี ดูแล', full_name_en: 'Manee Dulae', status: 'deactivated', pseudonym: null,
    council_id: 'c2', specialty_id: 's3', position: null, specialties: SPECIALTIES[2] },
];
const USAGE_SETTINGS = {
  standard_limit_usd: 0.5, auditor_standard_limit_usd: 0.5, api_budget_pool_usd: 10, total_used_usd: 2.5,
  auditor_total_used_usd: 0.4, rescue_total_used_usd: 0.1, pilot_test_mode: false, clinical_artifacts_enabled: false,
  peer_calibration_enabled: true, hold_result_until_audited: true, calibration_reveal_locked: false,
  comp_rate_thb: 500, comp_cap_cles: 3, min_auditors_per_cle: 3, standard_limit_tokens: 300000,
  auditor_standard_limit_tokens: 0, ple_max_transcript_tokens: 64000, ple_transcript_warn_pct: 80,
  eval_drain_concurrency: 2, eval_p50_seconds: 120, eval_drain_exclude_councils: 'SANDBOX',
};
const INVITES = [
  { id: 'i1', email: 'somsri@conventions.test', role: 'physician', council_id: 'c1', status: 'pending', expires_at: '2026-12-20T00:00:00Z', accepted_at: null, created_at: '2026-11-20T03:00:00Z', email_sent_at: '2026-11-20T03:00:05Z', can_audit: true },
  { id: 'i2', email: 'wichai@conventions.test', role: 'auditor', council_id: 'c1', status: 'accepted', expires_at: '2026-12-01T00:00:00Z', accepted_at: '2026-11-21T02:00:00Z', created_at: '2026-11-19T03:00:00Z' },
  { id: 'i3', email: 'manee@conventions.test', role: 'admin', council_id: 'c2', status: 'revoked', expires_at: null, accepted_at: null, created_at: '2026-11-18T03:00:00Z' },
  { id: 'i4', email: 'old@conventions.test', role: 'physician', council_id: 'c2', status: 'expired', expires_at: '2026-11-01T00:00:00Z', accepted_at: null, created_at: '2026-10-18T03:00:00Z' },
];

// ---- PLE rows and transcripts ------------------------------------------------------------------------------
const PASS = { c1_pass: true, c2_pass: true, c3_pass: true, c4_pass: true, c5_pass: false, c6_pass: true };
const PLES = [
  { id: 'conv', status: 'evaluated', turn_count: 8, token_count: 5200, started_at: '2026-11-20T02:00:00Z', ended_at: '2026-11-20T02:40:00Z',
    council_id: 'c1', auditor_id: 'u3', assignment_count: 2, is_test: false, ple_code: 'PLE-0001', specialty_id: 's1', specialties: SPECIALTIES[0],
    professionals: { full_name_th: 'นพ. สมชาย ใจดี', full_name_en: 'Somchai Jaidee', pseudonym: 'P-001' }, privacy_review_status: 'passed', ...PASS },
  { id: 'ple-2', status: 'ple_flag_t2', turn_count: 6, token_count: 3100, started_at: '2026-11-21T02:00:00Z', ended_at: '2026-11-21T02:30:00Z',
    council_id: 'c1', auditor_id: null, assignment_count: 0, is_test: true, ple_code: 'PLE-0002', specialty_id: 's2', specialties: SPECIALTIES[1],
    professionals: { full_name_th: 'พญ. สุดา รักเรียน', full_name_en: 'Suda Rakrian', pseudonym: 'P-002' }, privacy_review_status: 'pending', ...PASS },
  { id: 'ple-3', status: 'active', turn_count: 2, token_count: 900, started_at: '2026-11-22T02:00:00Z', ended_at: null,
    council_id: 'c2', auditor_id: null, assignment_count: 0, is_test: false, ple_code: null, professionals: null, ...PASS },
];
const AI_REPLY = [
  '## การวินิจฉัยแยกโรค',
  '',
  'จากประวัติ **เจ็บหน้าอกมา 2 ชั่วโมง** ควรนึกถึงโรคต่อไปนี้',
  '',
  '| โรค | ข้อสนับสนุน | ข้อค้าน |',
  '|---|---|---|',
  '| กล้ามเนื้อหัวใจขาดเลือด | เจ็บแน่นร้าวไปแขนซ้าย | คลื่นไฟฟ้าหัวใจครั้งแรกปกติ |',
  '| ลิ่มเลือดอุดกั้นในปอด | หายใจเร็ว | ไม่มีขาบวม |',
  '',
  '```',
  'ลำดับการตรวจ: ECG -> Troponin -> CXR',
  '```',
  '',
  '> ทบทวนสัญญาณชีพซ้ำทุก 15 นาที',
  '',
  '- ให้ออกซิเจนเมื่อ SpO2 ต่ำกว่า 94%',
  '',
  '❓ ถ้า Troponin ครั้งแรกปกติ คุณจะทำอย่างไรต่อ',
].join('\n');
const MESSAGES = [
  { role: 'physician', content: 'ผู้ป่วยชายอายุ 58 ปี เจ็บหน้าอกมา 2 ชั่วโมง ร้าวไปแขนซ้าย' },
  { role: 'assistant', content: AI_REPLY, refs: [{ source: 'แนวทางเวชปฏิบัติโรคหัวใจขาดเลือด พ.ศ. 2563', title: 'ACS guideline' }, { source: 'UpToDate' }],
    socratic_question: 'ถ้า Troponin ครั้งแรกปกติ คุณจะทำอย่างไรต่อ' },
  { role: 'physician', content: 'ตรวจ Troponin ซ้ำที่ 3 ชั่วโมง และเฝ้าดูคลื่นไฟฟ้าหัวใจต่อเนื่อง' },
  { role: 'assistant', content: 'ถูกต้อง การตรวจซ้ำช่วยลดโอกาสพลาดการวินิจฉัย' },
  { role: 'reflection', content: 'สิ่งที่ได้เรียนรู้คือไม่ควรตัดโรคหัวใจขาดเลือดออกจากผลตรวจครั้งเดียว' },
];
const SCORES = { d1: 4, d2: 3, d3: 4, d4: 2, d5: 3, d6: 4, d7: 3 };
const AI_SCORES = { d1: 4, d2: 4, d3: 3, d4: 3, d5: 3, d6: 4, d7: 4 };

// ---- agreement statistics ----------------------------------------------------------------------------------
const VERDICT = { state: 'pass', threshold: 0.75, icc: 0.82, lower: 0.77, upper: 0.9, n: 60, why: 'the whole interval is at or above 0.75' };
const UNDECIDED = { state: 'insufficient', threshold: 0.75, icc: 0.71, lower: 0.52, upper: 0.84, n: 24, why: 'the interval spans 0.75 — more pairs are needed to decide' };
const ICC = {
  overall: stat(0.82, 30),
  per_domain: perDomain((i) => stat(Number((0.86 - 0.03 * i).toFixed(3)), 30)),
  per_council: {
    c1: { council: COUNCILS[0], overall: stat(0.84, 22), n: 22 },
    c2: { council: COUNCILS[1], overall: stat(0.7, 8), n: 8 },
  },
  n: 30, min_auditors: 3, auditors_per_cle: { 1: 4, 2: 6, 3: 20 }, n_at_target: 20, n_below_target: 10,
  overall_at_target: stat(0.85, 20),
  inter_auditor: { ...stat(0.78, 26), model: 'ICC(1,1)', n_ratings: 72, k0: 2.77 },
  inter_auditor_average: { ...stat(0.91, 20), model: 'ICC(A,3)', model_alt: 'ICC(2,3)', k: 3 },
  inter_auditor_note: 'ICC(1,1) assumes auditors are drawn per PLE (rater nested in subject) and is the conservative reading. ICC(A,k) assumes a fixed panel scoring every PLE. Report the one matching how assignment actually ran, and say which.',
  inter_auditor_per_domain: { ...perDomain((i) => ({ ...stat(Number((0.8 - 0.02 * i).toFixed(3)), 26), model: 'ICC(1,1)' })), d2: { ...FLAT, model: 'ICC(1,1)' }, d7: null },
  weighted_kappa: {
    pooled: { kappa: 0.66, n: 182, n_excluded: 0, weights: 'quadratic', scale: [0, 5], exact_agreement: 0.58, interpretation: 'Substantial' },
    domains: perDomain((i) => ({ kappa: Number((0.7 - 0.04 * i).toFixed(3)), n: 26, weights: 'quadratic', scale: [0, 5], exact_agreement: 0.6, interpretation: i < 3 ? 'Substantial' : 'Moderate' })),
  },
};
const RATER_SPREAD = {
  ok: true, n_scores: 7, n_episodes: 5, n_auditors: 2, n_multi_rated_episodes: 2,
  between_episodes: { sd: 2.44, min: 74, max: 80, range: 6 },
  comparison_on_shared: { n: 5, human_sd: 2.44, ai_sd: 9.84, human_range: 6, ai_range: 20 },
  gate: { measurable: true, why: null, sd_error: 2.69, sd_between_observed: 2.44, sd_between_required: 4.66, meets: false },
  scale_use: { min: 73, max: 80, span_pct_of_scale: 7 },
  per_domain: perDomain(() => ({ n: 7, sd: 0.8, modal_value: 4, modal_share: 0.6, distinct: 3 })),
  anchor_clarity: perDomain((i) => ({ answered: 7, unanswered: 0, clear: 4, moderate: 2, ambiguous: 1, ambiguous_share: i === 3 ? 0.43 : 0.14 })),
  scored_between: { first: '2026-11-07T00:00:00Z', last: '2026-11-15T00:00:00Z' },
  per_auditor: [
    { auditor_id: 'a6a5ba01-2bad-42c2-85f3-e2bb5620b0d0', n: 5, mean: 76.6, sd: 3.21, min: 73, max: 80 },
    { auditor_id: '7c66abf6-0755-4ec6-8bae-4127e8fa0528', n: 2, mean: 75, sd: 0, min: 75, max: 75 },
  ],
};
const arm = (icc, verdict) => ({ overall: stat(icc), per_domain: perDomain((i) => stat(Number((icc - 0.01 * (i + 1)).toFixed(3)))), n: 24, verdict });
const THREE_WAY = {
  arms: { ai_vs_human: arm(0.82, { ...VERDICT, n: 24 }), shadow_vs_human: arm(0.71, UNDECIDED), ai_vs_shadow: arm(0.91, null) },
  coverage: { ples_with_human: 30, ples_with_ai: 40, ples_with_shadow: 26, ples_all_three: 24, shadow_failed: 2, shadow_contract_rate: 0.92,
    shadow_scored_corpus: 58, shadow_failed_corpus: 4, shadow_contract_rate_corpus: 0.935 },
  shadow: { available: true, provider: 'local', model_version: 'qwen-2.5-72b' },
};

// ---- model lock and AI readiness ---------------------------------------------------------------------------
const PV = 'pis7-prompt-59561c29+local-c5ffe572aa81';
const RV = 'pis7-weights-08b0cb1a';
const MV = 'CCME_LLM_v8.0+qwen-2.5-72b';
const MSHA = 'f'.repeat(64);
const ESHA = 'e'.repeat(64);
const LOCK_RECORD = {
  id: 'r1', locked_at: T, locked_by: 'u-super', provider: 'local', model_version: MV, weights_sha256: 'a'.repeat(64), inference_engine: 'vllm 0.21.1',
  quantization: 'Q8_0', system_prompt_version: 'sys-v3', evaluator_prompt_version: PV, rubric_version: RV,
  decoding: { temperature: 0, top_p: 1, max_tokens: 1500, seed: null }, environment: { os: 'ubuntu 24.04', cuda: '12.4' },
  note: 'ล็อกครั้งแรกก่อนเริ่มรอบนำร่อง ตรวจค่าน้ำหนักโมเดลกับผู้ดูแลเครื่องแล้ว', gate: VERDICT, manifest_sha256: MSHA, evaluator_sha256: ESHA,
};
const EVALUATOR_LOCK = {
  locked_at: T, current: LOCK_RECORD, in_force: true,
  candidate: { provider: 'local', model_version: MV, prompt_version: PV, rubric_versions: [RV] }, serving_provider: 'local',
  can_declare: true, blockers: [], blocker_detail: {},
  gate: { ...VERDICT, groups: [
    { provider: 'local', model_version: MV, prompt_version: PV, rows: 60, rubric_versions: [RV], latest: T },
    { provider: 'local', model_version: MV, prompt_version: null, rows: 4, rubric_versions: [null], latest: null },
  ] },
  manifest: { ok: true, sha256: MSHA, file: 'present', code_match: true, drift_keys: [], evaluator_drift_keys: [], evaluator_provider: 'local',
    expected_for_candidate: { prompt_version: PV, rubric_version: RV, model_version: MV, provider_declared: 'local',
      decoding: { max_tokens: { default: 1500, env: 'EVAL_MAX_TOKENS' }, temperature: 0 }, declared: { engine: 'vllm', model: 'qwen-2.5-72b' }, evaluator_sha256: ESHA } },
  manifest_diff: [], migrations_pending: [], confirm_phrases: { replace_lock: 'REPLACE THE LOCK' },
};
const AI_READINESS = {
  reachable: true,
  checks: {
    anthropic: { status: 'up', model: 'claude-sonnet-4-5', context_length: 200000, min_context: 16384 },
    local: { status: 'up', model: 'qwen-2.5-72b', context_length: 8192, min_context: 16384 },
    // rimpl/src/services/ai.js readiness(): the wording of each warning and error.
    r3_distinct_models: { status: 'warn', warning: 'local-tutor is configured to the same endpoint and model as local (the evaluator): LOCAL_TUTOR_AI_BASE_URL + LOCAL_TUTOR_AI_MODEL equal LOCAL_AI_BASE_URL + LOCAL_AI_MODEL, so the tutor and the evaluator are one model artifact (CCME R3 requires two)' },
    chat_failover: { status: 'warn', warning: 'CHAT_FAILOVER_PROVIDER="anthropic" is refused by local-only mode: chat never fails over to it' },
    embed_routing: { status: 'down', error: '"local-tutor" cannot serve "embed" — it serves only chat, discuss' },
    openai_provider: { status: 'down', error: 'unknown provider "openai-compat"' },
    // rimpl/src/services/manifest.js health(), the providers' ready(), and one exception's own text: the page
    // words the first three from the dictionary and shows the last as sent, behind its label, never marked as
    // stored content (audit-dashboard/__tests__/server-sentences.test.tsx collects every such sentence).
    manifest: { status: 'warn', warning: 'model manifest: 3 live value(s) differ from the manifest (declared target or code defaults) — see manifest.drift' },
    openai_embeddings: { status: 'down', error: 'OPENAI_API_KEY not set (RAG retrieval disabled)' },
    anthropic_serving: { status: 'down', error: 'API key rejected (401) — 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}' },
    local_tutor_ai: { status: 'down', error: 'connect ECONNREFUSED 10.0.0.5:8000' },
  },
  models: { chat: { provider: 'anthropic', model: 'claude-sonnet-4-5' }, evaluate: { provider: 'local', model: 'qwen-2.5-72b' },
    criteria: { provider: 'anthropic', model: 'claude-haiku-4-5' }, discuss: { provider: 'anthropic', model: 'claude-sonnet-4-5' }, embed: { provider: 'openai', model: 'text-embedding-3-small' } },
  routing: { source: 'app_settings', evaluator_locked_at: T },
  embedding: { provider: 'local', model: 'bge-m3', fit: false, dimension: 1024, required: 1536,
    reason: 'provider "local" returns 1024 dimensions; the document corpus is 1536. Re-embed the corpus before switching, or set RAG_EMBED_DIM.' },
  manifest: { sha256: MSHA, claimed_sha256: MSHA, file: 'present', code_match: true, drift: [{ key: 'EVAL_MAX_TOKENS' }], evaluator_drift_keys: [], evaluator_provider: 'local' },
  model_lock: { status: 'up', locked: true, locked_at: T, provider: 'local', manifest_sha256: MSHA, evaluator_sha256: ESHA, live_sha256: MSHA, live_evaluator_sha256: ESHA, match: true },
};
const CHOICES = { chat: ['anthropic', 'local', 'local-tutor'], evaluate: ['anthropic', 'local'], criteria: ['anthropic', 'local'], discuss: ['anthropic', 'local', 'local-tutor'], embed: ['openai', 'local'] };

// ---- booth -------------------------------------------------------------------------------------------------
// A teaser is stored in both languages; the English one here is Thai too, so an unmarked teaser fails in English.
const CAP = { th: 'ชายวัย 52 ปี มีไข้และไอมา 3 วัน', en: 'ชายวัย 52 ปี มีไข้และไอมา 3 วัน (en)' };
const STROKE = { th: 'หญิงวัย 78 ปี แขนขาซีกขวาอ่อนแรง', en: 'หญิงวัย 78 ปี แขนขาซีกขวาอ่อนแรง (en)' };
const standing = (rank, tag, score, raw, case_id, tier_path) => ({ rank, tag, score, raw, tier_path, case_id, case_version: 'v3', scored_at: T });
const PLAY = { id: 'conv', played_on: '2026-11-24', case: { case_id: 'cap-adult', teaser: CAP } };

export const FIXTURES = Object.freeze({
  // /admin/users (paged), /admin/invites, /admin/ples, /admin/overview: the lists they share.
  '/admin/users': USERS,
  '/admin/councils': COUNCILS,
  '/admin/specialties': SPECIALTIES,
  '/admin/slots': SLOTS,
  '/admin/council-slots': COUNCILS.map((c, i) => ({ council_id: c.id, code: c.code, name_th: c.name_th, name_en: c.name_en,
    slots: [{ role: 'admin', capacity: 2, used: 1, remaining: 1 }, { role: 'auditor', capacity: 10, used: 3 + i, remaining: 7 - i }] })),
  '/admin/auditor-requests': [
    { id: 'ar1', email: 'suda@conventions.test', created_at: '2026-11-22T03:00:00Z', full_name_th: 'พญ. สุดา รักเรียน', full_name_en: 'Suda Rakrian' },
    { id: 'ar2', email: null, created_at: '2026-11-23T03:00:00Z', full_name_th: 'นพ. ประเสริฐ มั่นคง', full_name_en: null },
  ],
  '/admin/usage-settings': USAGE_SETTINGS,
  '/admin/invites': INVITES,
  '/admin/auditors': [
    { id: 'u3', full_name_th: 'ผศ. วิชัย ตรวจสอบ', specialty_id: 's1', specialties: SPECIALTIES[0] },
    { id: 'u5', full_name_th: 'รศ. อรุณี พิจารณา', specialty_id: 's2', specialties: SPECIALTIES[1] },
  ],
  '/auth/pilot-mode': { peer_calibration: true },

  // /admin/ples (paged), /admin/flagged, /admin/ples/[id], /admin/privacy.
  '/admin/ples': PLES,
  '/admin/ples/flagged': [PLES[1], { ...PLES[2], id: 'ple-4', status: 'ple_flag_t2', professionals: null, c4_pass: false }],
  '/admin/ples/conv/transcript': {
    ple: { title: 'เจ็บหน้าอกในชายวัยกลางคน', chief_complaint: 'เจ็บหน้าอกมา 2 ชั่วโมง', status: 'evaluated', turn_count: 8,
      professionals: { full_name_th: 'นพ. สมชาย ใจดี', full_name_en: 'Somchai Jaidee', pseudonym: 'P-001', specialty: 'อายุรศาสตร์' }, specialties: SPECIALTIES[0] },
    messages: MESSAGES,
  },
  '/admin/privacy-queue': { ples: [
    { ...PLES[0], privacy_review_status: 'pending', privacy_concern_open: true, privacy_concern_by: 'u3', privacy_concern_at: '2026-11-23T04:00:00Z',
      privacy_concern_note: 'พบเลขประจำตัวผู้ป่วยในข้อความรอบที่ 2' },
    { ...PLES[1], id: 'ple-5', is_test: true, privacy_review_status: 'redacted', privacy_reviewed_at: '2026-11-22T04:00:00Z',
      privacy_review_note: 'ลบชื่อโรงพยาบาลออกแล้ว' },
  ] },

  // /admin/lpdp/[id].
  '/admin/physicians/conv/profile': {
    physician: { full_name_th: 'นพ. สมชาย ใจดี', full_name_en: 'Somchai Jaidee', pseudonym: 'P-001', specialty: 'อายุรศาสตร์' },
    sessions: [
      { id: 'conv', status: 'evaluated', chief_complaint: 'เจ็บหน้าอกมา 2 ชั่วโมง', folder_name: 'เวรดึก', started_at: '2026-11-20T02:00:00Z', turn_count: 8,
        ai: { composite_score: 72.5 }, audits: [{ composite_score: 70, auditor_name: 'ผศ. วิชัย ตรวจสอบ' }, { composite_score: '68.5', auditor_name: null }] },
      { id: 'ple-6', status: 'ple_fail_t1', chief_complaint: 'ไข้ ไอ หอบเหนื่อย 3 วัน', folder_name: null, started_at: '2026-11-21T02:00:00Z', turn_count: 3, ai: null, audits: [] },
      { id: 'ple-7', status: 'active', chief_complaint: null, folder_name: 'เวรดึก', started_at: '2026-11-22T02:00:00Z', turn_count: 1 },
    ],
    lpdp: [{ composite_score: 61 }, { composite_score: '66.5' }, { composite_score: 72.5 }],
  },

  // /home and /auditor/queue.
  '/auditor/queue': [
    { id: 'conv', ended_at: '2026-11-20T02:40:00Z', turn_count: 8, token_count: 5200, scored: false, pseudonym: 'P-001', title: 'เจ็บหน้าอกในชายวัยกลางคน', chief_complaint: 'เจ็บหน้าอกมา 2 ชั่วโมง' },
    { id: 'ple-8', ended_at: '2026-11-21T02:30:00Z', turn_count: 6, token_count: 3100, scored: true, pseudonym: 'P-002', title: null, chief_complaint: 'ปวดท้องน้อยด้านขวา' },
  ],
  '/auditor/calibration': { n: 4, auditor: SCORES, ai: AI_SCORES, peer: { d1: 3.5, d2: 3.5, d3: 4, d4: 2.5, d5: 3, d6: 3.5, d7: 3 }, locked: false },
  '/auditor/icc': { icc: 0.81, n: 4 },
  '/admin/stats': { total: 42, evaluated: 18, ple_flag_t2: 3, ple_fail_t1: 4, active: 9, ended: 5, ple_pass: 3 },

  // /auditor/ples/[id]: the blind scoring view (SCORED_PLE below is the same PLE after the score is in).
  '/auditor/ples/conv': { messages: MESSAGES },
  '/auditor/ples/conv/discussion': [
    { role: 'auditor', content: 'ทำไม AI ให้คะแนนหมวดการวินิจฉัยแยกโรคสูงกว่าผม' },
    { role: 'assistant', content: 'AI ให้น้ำหนักกับ**ตารางการวินิจฉัยแยกโรค**ในรอบที่ 2\n\n| หมวด | AI | คุณ |\n|---|---|---|\n| D2 | 4 | 3 |\n\n```\nผลต่าง = 1\n```' },
  ],
  '/auth/consent': { ok: true },

  // /admin/overview.
  '/admin/overview-counts': [
    { council_id: 'c1', role: 'physician', n: 24 }, { council_id: 'c1', role: 'auditor', n: 5 }, { council_id: 'c1', role: 'admin', n: 1 },
    { council_id: 'c2', role: 'physician', n: 7 }, { council_id: 'c2', role: 'auditor', n: 1 }, { council_id: 'c2', role: 'admin', n: 1 },
  ],

  // /admin/icc, /admin/stats, /analyst.
  '/admin/icc': ICC,
  '/oversight/icc': { overall: ICC.overall, per_domain: ICC.per_domain, n: 30 },
  '/oversight/stats': { counts: { ple_pass: 3, ple_fail_t1: 4, ple_flag_t2: 3, evaluated: 18, ended: 5, active: 9 }, total: 42 },
  '/oversight/rater-spread': RATER_SPREAD,
  '/oversight/icc/three-way': THREE_WAY,

  // /admin/settings: the provider panel and the capacity card.
  '/admin/ai-providers': {
    providers: { chat: 'anthropic', evaluate: 'local', criteria: 'anthropic', discuss: 'anthropic', embed: 'openai' }, choices: CHOICES,
    evaluator_locked_at: T, evaluator_lock: { locked: true, record: 'found', manifest_bound: true },
    confirm_phrases: { change_evaluator: 'CHANGE EVALUATOR', unlock_evaluator: 'UNLOCK EVALUATOR', switch_unfit: 'SWITCH ANYWAY', replace_lock: 'REPLACE THE LOCK' },
  },
  '/health/deep': { status: 'ok', service: 'backend', checks: { eval_queue: {
    queued: 2, scoring: 1, oldest_wait_s: 40, oldest_claimable_wait_s: 40, stuck_after_s: 600, status: 'up', reasons: [], stuck: false,
    drain: { running: true, in_flight: 1, last_tick_at: T, last_error: null, scope: { exclude_codes: ['SANDBOX'], include_codes: [], failed_closed: null } },
  } } },

  // /admin/evaluator-lock (a lock in force, with a Thai note) and /admin/ai-readiness.
  '/admin/evaluator-lock': EVALUATOR_LOCK,
  '/admin/ai-readiness': AI_READINESS,

  // /admin/governance. Every row and every `why` exactly as backend/src/services/retention.js sends them
  // (audit-dashboard/__tests__/server-text.test.tsx pins each against that file), the `professionals` sentence
  // with its Thai quotation from the consent form included: the page must not print it, in either language.
  '/admin/retention': {
    project_end_date: '2027-03-31', retention_years: 5, due_at: '2032-03-31', due: false, confirm_phrase: 'DE-IDENTIFY THE DATASET',
    targets: [
      { table: 'oauth_identities', action: 'delete', rows: 31,
        why: 'The on-prem identity vault: encrypted real name, email, and provider id. Nothing in the research dataset needs it once the study is closed.' },
      { table: 'identity_verifications', action: 'delete', rows: 12,
        why: 'National ID (encrypted + blind index) and licence number. The strongest link that exists; CREC082 ICF §4 keeps it separate from the research data precisely so it can be removed on its own.' },
      { table: 'ple_pii_map', action: 'delete', rows: 140,
        why: 'The reversible token→raw map RIMPL builds during de-identification. Its entire purpose is re-linkage, so it cannot survive a de-identification pass.' },
      { table: 'ple_patient_refs', action: 'delete', rows: null,
        why: 'Patient identifiers the physician supplied on-prem. Third-party PII — the most sensitive class here and the least defensible to keep.' },
      { table: 'license_verifications', action: 'delete', rows: 0,
        why: 'Licence-lookup evidence from the retired TMC gate: licence number, the name queried, and the encrypted scrape.' },
      { table: 'access_requests', action: 'delete', rows: 3,
        why: 'Sign-up requests carrying a real name and email; no research value at all.' },
      { table: 'invites', action: 'delete', rows: 4, why: 'Invite rows carrying the invitee email address.' },
      { table: 'profile_photos', action: 'delete', rows: 9,
        why: 'The profile photo a physician chose for the Portal: a picture of their face, with no research value.' },
      { table: 'professionals', action: 'nullify', columns: ['full_name_th', 'full_name_en', 'display_name', 'email', 'license_number'],
        updates: [['full_name_th', 'full_name_en', 'email', 'license_number'], ['display_name']], rows: 38,
        why: 'The row itself STAYS: pseudonym, council, specialty and position are research variables, and deleting it would cascade the PLEs it owns. Only the name/display name/email/licence columns are cleared, which is exactly "ทำให้ไม่สามารถเชื่อมโยงกลับได้" — the pseudonym remains, and there is no longer anything it maps to.' },
    ],
    excluded: [
      { table: 'payment_info', why: 'Financial record. §8 keeps it under accounting rules and separate from the research dataset — a different clock, not this one.' },
      { table: 'payouts', why: 'Financial ledger of what was actually paid. Also a financial record under §8, kept to its own accounting clock rather than this one.' },
      { table: 'audit_log', why: 'The accountability record, including the record of this very operation. Erasing the log as part of a compliance step would defeat it.' },
    ],
  },
  '/admin/security-reviews': { reviews: [
    { id: 'sr1', period_month: '2026-11-01', reviewed_at: '2026-11-30T03:00:00Z', incidents_found: true,
      access_review: 'ตรวจบัญชีผู้ดูแลทั้งหมดแล้ว ปิดบัญชีที่ไม่ใช้งาน 1 บัญชี', audit_review: 'ไม่พบการเข้าถึงนอกเวลาทำการ',
      incident_review: 'พบการพยายามเข้าสู่ระบบผิดพลาดซ้ำ 12 ครั้งจากที่อยู่เดียว', notes: 'แจ้งผู้ดูแลเครือข่ายแล้ว' },
    { id: 'sr2', period_month: '2026-10-01', reviewed_at: '2026-10-31T03:00:00Z', incidents_found: false,
      access_review: 'ไม่มีการเปลี่ยนแปลงสิทธิ์', audit_review: null, incident_review: null, notes: null },
  ] },

  // /admin/integrity: a measured signal with its genre counters, a register shift, and two reply reports
  // (a known reason with a Thai note, and a reason code the dashboard has no label for).
  '/admin/integrity-queue': { ples: [
    { id: 'conv', ple_code: 'PLE-0001', status: 'evaluated', ended_at: '2026-11-20T02:40:00Z', turn_count: 8, token_count: 5200, is_test: false, flags: [
      { signal: 'F3_PASTE_BURST', severity: 'medium', created_at: '2026-11-20T02:41:00Z',
        evidence: { turn: 3, chars: 1840, seconds: 4, genre: { clinical_density: 6.2, discourse_density: 0.4, markdown_marks: 0 }, excerpt: 'ผู้ป่วยชายอายุ 58 ปี' } },
      { signal: 'F6_REGISTER_DISCONTINUITY', severity: 'low', created_at: '2026-11-20T02:41:00Z',
        evidence: { turn: 5, shifted_features: [{ feature: 'discourse', value: 3.21, z: 4.4 }, { feature: 'sentence_length', value: 31.5, z: 3.1 }] } },
      { signal: 'S1_PHYSICIAN_REPORTED_REPLY', severity: 'high', created_at: '2026-11-20T02:45:00Z', evidence: { reports: [
        { message_id: 'm-0002', reason: 'wrong_fact', note: 'ขนาดยาที่ AI แนะนำสูงกว่าที่ควรสิบเท่า', turn: 2, provider: 'anthropic', model: 'claude-sonnet-4-5', prompt_version: 'tutor-v12', reported_at: '2026-11-20T02:44:00Z' },
        { message_id: 'm-0004', reason: 'tone_problem', note: null, turn: 4, provider: null, model: null, prompt_version: null, reported_at: '2026-11-20T02:45:00Z' },
      ] } },
    ] },
    { id: 'ple-2', ple_code: null, status: 'ple_flag_t2', ended_at: null, turn_count: 6, token_count: 3100, is_test: true, flags: [
      { signal: 'F2_CROSS_SESSION_REUSE', severity: 'low', created_at: '2026-11-21T02:31:00Z', evidence: { other_ple_id: '7c66abf6-0755-4ec6-8bae-4127e8fa0528', similarity: 0.97 } },
    ] },
  ] },

  // /admin/identity.
  '/admin/identity-queue': { verifications: [
    { id: 'v1', professional_id: 'u1', method: 'national_id_license', status: 'pending', national_id_last4: '1234', license_number: 'ว.00001',
      license_check_status: 'name_mismatch', license_check_source: 'tmc', submitted_at: '2026-11-22T03:00:00Z',
      professionals: { full_name_th: 'นพ. สมชาย ใจดี', full_name_en: 'Somchai Jaidee', pseudonym: 'P-001' } },
    { id: 'v2', professional_id: 'u2', method: 'thaid', status: 'rejected', national_id_last4: null, license_number: null,
      license_check_status: 'unavailable', license_check_source: null, submitted_at: '2026-11-20T03:00:00Z', decided_at: '2026-11-21T03:00:00Z',
      reject_reason: 'ชื่อในใบอนุญาตไม่ตรงกับบัตรประชาชน', professionals: { full_name_th: 'พญ. สุดา รักเรียน', full_name_en: null, pseudonym: 'P-002' } },
  ] },

  // /admin/compensation: the pseudonymous report, and the real-name payout pipeline (superadmin).
  '/admin/compensation': { rate_thb_per_cle: 500, cap_cles: 3, n: 2, total_thb: 2500, recipients: [
    { physician: 'P-001', completed_cles: 3, amount_thb: 1500 }, { physician: 'P-002', completed_cles: 2, amount_thb: 1000 },
  ] },
  '/admin/payouts': { rate_thb_per_cle: 500, cap_cles: 3, n: 2, recipients: [
    { physician_id: 'u1', name: 'นพ. สมชาย ใจดี', pseudonym: 'P-001', completed_cles: 3, owed_thb: 1500, paid_thb: 500, outstanding_thb: 1000, has_payment_info: true, account_masked: 'ธนาคารกรุงไทย •••• 4321' },
    { physician_id: 'u2', name: null, pseudonym: 'P-002', completed_cles: 2, owed_thb: 1000, paid_thb: 0, outstanding_thb: 1000, has_payment_info: false, account_masked: null },
  ] },

  // /ethics: known roles, one role with no label, the log's own action codes.
  '/oversight/audit-log': { total: 5, events: [
    { id: 'e1', created_at: '2026-11-24T03:00:00Z', actor_role: 'superadmin', action: 'evaluator_model_lock', target_type: 'app_settings', target_id: 'evaluator_locked_at' },
    { id: 'e2', created_at: '2026-11-24T02:00:00Z', actor_role: 'admin', action: 'ple.assign', target_type: 'ple', target_id: 'conv' },
    { id: 'e3', created_at: '2026-11-24T01:00:00Z', actor_role: 'auditor', action: 'audit.score', target_type: 'ple', target_id: 'conv' },
    { id: 'e4', created_at: '2026-11-23T03:00:00Z', actor_role: 'physician', action: 'consent', target_type: null, target_id: null },
    { id: 'e5', created_at: '2026-11-23T02:00:00Z', actor_role: 'ผู้ช่วยวิจัย', action: 'export.xlsx', target_type: 'council', target_id: 'แพทยสภา' },
  ] },

  // /admin/booth: the settings card, the leaderboard, the feedback; /auditor/booth (paged) and one play.
  '/admin/booth': {
    event_code: 'NFCME-2026', enabled: true, opens_at: '2026-11-24T09:00:00+07:00', closes_at: '2026-11-26T17:00:00+07:00', ceiling_usd: 25,
    state: 'open', plays: 14, scored: 12, spend_usd: 3.42,
    cases: [
      { case_id: 'cap-adult', teaser: CAP, version: 'v3', admitted_on: '2026-11-20', plays: 9, on: true },
      { case_id: 'stroke-elder', teaser: STROKE, version: 'v1', admitted_on: '2026-11-21', plays: null, on: false },
    ],
    audits: { audits: 6, auditors: 2, plays: 4, mean_gap: { d1: 0.5, d2: -0.25, d3: 0, d4: 1, d5: -0.5, d6: 0.25, d7: 0 } },
  },
  '/admin/booth/standings': {
    event_code: 'NFCME-2026', steps: 5, generated_at: T, total: 3,
    overall: [standing(1, 42, 87.4, 61.2, 'cap-adult', 'BBRBW'), standing(2, 120, 71.6, 54, 'cap-adult', 'BRRWW'), standing(3, 7, 71.6, 54, 'dka-teen', null)],
    cases: [
      { case_id: 'cap-adult', version: 'v3', teaser: CAP, rows: [standing(1, 42, 87.4, 61.2, 'cap-adult', 'BBRBW'), standing(2, 120, 71.6, 54, 'cap-adult', 'BRRWW')] },
      { case_id: 'dka-teen', version: null, teaser: null, rows: [standing(1, 7, 71.6, 54, 'dka-teen', null)] },
      { case_id: 'stroke-elder', version: 'v1', teaser: STROKE, rows: [] },
    ],
  },
  '/admin/booth/feedback': {
    event_code: 'NFCME-2026', form: 'booth-feedback-v1', counts: { answers: 3, comments: 2, comments_withheld: 1 },
    rows: [
      { date: '2026-11-24', case_id: 'cap-adult', answers: { role: 'physician', mood: 'enjoyed', felt_like: ['real_patient', 'game'], easy: 4, real: 5, fair: 4, use: 9 }, comment: 'สนุกมาก อยากให้มีเคสเด็กด้วย' },
      { date: '2026-11-24', case_id: 'cap-adult', answers: { role: 'resident', mood: 'stressed', felt_like: ['exam'], easy: 2, real: 4, fair: 3, use: 6 }, comment: null, withheld: 'flagged' },
      { date: '2026-11-25', case_id: null, answers: { role: 'student', mood: 'neutral', felt_like: ['textbook', 'other'], easy: 3, real: 3, fair: 5, use: 7 }, comment: null },
    ],
  },
  '/auditor/booth': [
    { ...PLAY, audited: false },
    { id: 'play-2', played_on: '2026-11-25', case: { case_id: 'stroke-elder', teaser: STROKE }, audited: true },
  ],
  '/auditor/booth/conv': { state: 'blind', play: PLAY, messages: [
    { role: 'physician', content: 'ขอซักประวัติเพิ่มเรื่องไข้และเสมหะ' },
    { role: 'assistant', content: 'ผู้ป่วยมีไข้สูง 39 องศา เสมหะสีเหลืองข้น\n\n| สัญญาณชีพ | ค่า |\n|---|---|\n| ชีพจร | 110 |' },
    { role: 'physician', content: 'ส่งตรวจภาพรังสีทรวงอกและเริ่มยาปฏิชีวนะ' },
  ] },
});

// The same two pages after the score is in: the AI score, the peer average and the discussion are shown.
// A check that wants them answers these in place of FIXTURES for the same path.
export const SCORED_FIXTURES = Object.freeze({
  '/auditor/ples/conv': {
    messages: MESSAGES,
    audit_score: { ...SCORES, notes: 'ซักประวัติครบ แต่ยังไม่ได้ประเมินความเสี่ยงเลือดออกก่อนให้ยา', d1_anchor: 'clear', d2_anchor: 'moderate', d3_anchor: 'clear',
      d4_anchor: 'ambiguous', d5_anchor: 'clear', d6_anchor: 'clear', d7_anchor: 'moderate', attestations: {} },
    ai_evaluation: { composite_score: 72.5, ...AI_SCORES,
      domain_rationale: { d1: 'ซักประวัติอาการเจ็บหน้าอกครบถ้วน', d4: 'ยังไม่ได้กล่าวถึงข้อห้ามของยาต้านเกล็ดเลือด' },
      provenance: { consistency: { method: 'adaptive', rule: 'first-of-agreeing-pair', calls: 2, max_delta: 1.5 } } },
    peer_avg: { d1: 3.5, d2: 3.5, d3: 4, d4: 2.5, d5: 3, d6: 3.5, d7: 3 }, peer_n: 2, reveal_locked: false,
  },
  '/auditor/booth/conv': {
    state: 'revealed', play: PLAY, messages: [{ role: 'physician', content: 'ขอซักประวัติเพิ่มเรื่องไข้และเสมหะ' }, { role: 'assistant', content: 'ผู้ป่วยมีไข้สูง 39 องศา' }],
    audit: { ...SCORES, composite: 61.43, created_at: '2026-11-25T08:00:00Z' }, demo: { ...AI_SCORES, composite: 68.57 },
  },
});

// apiFetchPaged (audit-dashboard/lib/api.ts) reads X-Total-Count and falls back to the page's length without
// it. The dashboard calls the API cross-origin, so the header is readable only when it is exposed.
const paged = (total) => ({ 'X-Total-Count': String(total), 'Access-Control-Expose-Headers': 'X-Total-Count' });
export const FIXTURE_HEADERS = Object.freeze({
  '/admin/users': paged(USERS.length),
  '/admin/ples': paged(PLES.length),
  '/auditor/booth': paged(2),
});
