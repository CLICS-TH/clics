// /admin/evaluator-lock — the Model Lock declaration (CCME R2, GitHub #75). The shapes mirror GET/POST
// /admin/evaluator-lock in backend/src/routes/superadmin.js and services/model-lock.js (PR 6b).
//
// What has to be RIGHT here:
//   - a load that failed (503 / 500 / 403 / 401 / a shape it cannot read) is an ERROR, never rendered
//     as "gate not passed" or as an empty, unlocked screen;
//   - every blocker the backend sends is its own reason, with what it needs to act on it;
//   - the form pre-fills what the manifest states, marks it, and says before sending when a value
//     would be refused as a manifest mismatch;
//   - validation repeats the server's rules, so the form never offers a submit the API would 400;
//   - a refusal stays on the page (not only in the 4.5 s toast), a 401 is a failure, and a
//     re-declaration needs the typed phrase.
// The screen shows one language at a time (#551): Thai by default, which most of this suite reads; the
// last describe renders the main states in English.
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';

const apiFetch = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
const toast = jest.fn();
jest.mock('@/components/Overlays', () => ({ toast: (msg: unknown, ...a: unknown[]) => toast(jest.requireActual('./fixtures/worded-toast').worded(msg), ...a) }));

import EvaluatorLockPage from '@/app/admin/evaluator-lock/page';
import { emptyForm, validate, buildBody, decodingValue, manifestValue, fmtValue, fmtDate, shortSha, differsFromManifest, postOutcome, classifyDrift, TIMEOUT_CODE } from '@/lib/evaluator-lock';
import { ai } from '@/lib/i18n/messages/ai';

const PV = 'pis7-prompt-59561c29+local-c5ffe572aa81';
const RV = 'pis7-weights-08b0cb1a';
const MV = 'CCME_LLM_v8.0+qwen-2.5-72b';
const MSHA = 'f'.repeat(64);
const ESHA = 'e'.repeat(64);
const DIGEST = 'a'.repeat(64);
const PHRASE = 'REPLACE THE LOCK';
const T = '2026-10-15T03:00:00.000Z';
// Any Thai letter; and a Thai phrase followed by " / " and an English one: a stacked pair.
const THAI = /[฀-๿]/;
const STACKED = /[฀-๿][^/]* \/ [^/฀-๿]*[A-Za-z]{3,}/;

const CANDIDATE = { provider: 'local', model_version: MV, prompt_version: PV, rubric_versions: [RV] };
const GATE = {
  state: 'pass', threshold: 0.75, icc: 0.82, lower: 0.77, upper: 0.9, n: 60, why: 'the whole interval is at or above 0.75',
  groups: [
    { provider: 'local', model_version: MV, prompt_version: PV, rows: 60, rubric_versions: [RV], latest: T },
    { provider: 'local', model_version: MV, prompt_version: null, rows: 4, rubric_versions: [null], latest: null },
  ],
};
const MANIFEST = {
  ok: true, sha256: MSHA, file: 'present', code_match: true, drift_keys: [],
  expected_for_candidate: {
    prompt_version: PV, rubric_version: RV, model_version: MV, provider_declared: 'local',
    decoding: { max_tokens: { default: 1500, env: 'EVAL_MAX_TOKENS' }, temperature: 0 },
    declared: { engine: 'vllm', model: 'qwen-2.5-72b' }, evaluator_sha256: ESHA,
  },
};
type State = Record<string, unknown>;
const state = (over: State = {}): State => ({
  locked_at: null, current: null, in_force: false, candidate: CANDIDATE, serving_provider: 'local',
  can_declare: true, blockers: [], blocker_detail: {}, gate: GATE, manifest: MANIFEST, manifest_diff: [],
  migrations_pending: [], confirm_phrases: { replace_lock: PHRASE }, ...over,
});
const RECORD = {
  id: 'r1', locked_at: T, provider: 'local', model_version: MV, weights_sha256: DIGEST, inference_engine: 'vllm 0.21.1',
  quantization: 'Q8_0', system_prompt_version: 'sys-v3', evaluator_prompt_version: PV, rubric_version: RV,
  decoding: { temperature: 0, top_p: 1, max_tokens: 1500, seed: null }, environment: { os: 'ubuntu 24.04', cuda: '12.4' },
  note: 'first freeze', manifest_sha256: MSHA, evaluator_sha256: ESHA,
};
const OK = { ok: true, locked_at: T, record: RECORD, manifest_sha256: MSHA, evaluator_sha256: ESHA };

// GET answers with `get` (a value, or a function of the call number); POST with `post(body)`.
let gets = 0;
type Get = ((n: number) => unknown) | Record<string, unknown> | undefined;
function wire(get: Get = state(), post?: (b: Record<string, unknown>) => unknown) {
  gets = 0;
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, opts?: RequestInit) => {
    if (path !== '/admin/evaluator-lock') return Promise.resolve({ error: `unexpected ${path}` });
    if (opts?.method === 'POST') return Promise.resolve(post ? post(JSON.parse(String(opts.body))) : OK);
    gets++;
    return Promise.resolve(typeof get === 'function' ? get(gets) : get);
  });
}
const posts = () => apiFetch.mock.calls.filter(([, o]) => o?.method === 'POST').map(([, o]) => JSON.parse(o.body));
const getCount = () => apiFetch.mock.calls.filter(([, o]) => o?.method !== 'POST').length;
const formReady = () => screen.findByRole('form', { name: /บันทึกค่าที่ระบบอ่านเองไม่ได้/ });
const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: RegExp, value: string) => fireEvent.change(field(label), { target: { value } });
const submitBtn = () => screen.getByRole('button', { name: /ล็อกค่าโมเดล|แทนที่การล็อก|กำลังบันทึก/ });
// Field labels, as the Thai screen reads them.
const WEIGHTS = /SHA-256 ของไฟล์น้ำหนักโมเดล/;
const ENGINE = /โปรแกรมให้บริการโมเดลและรุ่น/;
const QUANT = /การบีบอัดโมเดล/;
const SYSPROMPT = /เวอร์ชัน system prompt/;
const EVALPROMPT = /เวอร์ชัน prompt ผู้ให้คะแนน/;
const RUBRIC = /เวอร์ชันเกณฑ์ PIS-7/;
const TEMP = /อุณหภูมิ/;
const TOPP = /ค่า top-p/;
const MAXTOK = /จำนวนโทเคนสูงสุด/;
const SEED = /^ค่า seed/;
const NOTE = /^หมายเหตุ/;
const CONFIRM = /เพื่อยืนยัน/;
const BLOCKERS = /ทำไมยังล็อกไม่ได้/;
const LOCKED_SINCE = /ล็อกอยู่ตั้งแต่/;
const fillRequired = () => {
  type(WEIGHTS, DIGEST);
  type(SYSPROMPT, 'sys-v3');
};

beforeEach(() => { wire(); toast.mockReset(); });

describe('Model Lock — a load that failed is an error, never a verdict', () => {
  const noVerdict = () => {
    expect(screen.queryByText(/ผ่านเกณฑ์ \(≥/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ยังตัดสินไม่ได้/)).not.toBeInTheDocument();
    expect(screen.queryByText(BLOCKERS)).not.toBeInTheDocument();
    expect(screen.queryByText(/ยังไม่ถูกล็อก|ยังไม่ได้ล็อก/)).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  };

  it('shows a loading state first', () => {
    apiFetch.mockReset();
    apiFetch.mockReturnValue(new Promise(() => {}));
    render(<EvaluatorLockPage />);
    expect(screen.getByRole('status')).toHaveTextContent('กำลังโหลดสถานะการล็อก');
  });

  it('503 lock_state_unreadable: says the state could not be read, and Retry re-reads it', async () => {
    const msg = 'อ่านสถานะการล็อกผู้ให้คะแนนไม่ได้ในขณะนี้ / The evaluator lock state could not be read, so nothing was changed. Please try again.';
    wire((n) => (n === 1 ? { error: msg, code: 'lock_state_unreadable', httpStatus: 503 } : state()));
    render(<EvaluatorLockPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('อ่านสถานะการล็อกไม่ได้');
    expect(alert).toHaveTextContent(msg);
    expect(alert).toHaveTextContent('ยังไม่แสดงว่าล็อกหรือไม่จนกว่าจะอ่านสถานะได้');
    noVerdict();
    fireEvent.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));
    await formReady();
    expect(getCount()).toBe(2);
  });

  it.each([
    [{ error: 'อ่านข้อมูลการล็อกผู้ให้คะแนนไม่สำเร็จ / The evaluator lock could not be read.', code: 'lock_read_failed', detail: 'connection reset', httpStatus: 500 },
      'อ่านข้อมูลการล็อกไม่สำเร็จ', /could not be read\. — connection reset/],
    [{ error: 'superadmin only', httpStatus: 403 }, 'สำหรับผู้ดูแลระดับสูงสุดเท่านั้น', /superadmin only/],
    [{ error: 'Not found', httpStatus: 404 }, 'โหลดหน้านี้ไม่สำเร็จ', /Not found/],
    [{ error: 'เครือข่ายขัดข้อง กรุณาลองใหม่ / Network error. Please try again.' }, 'โหลดหน้านี้ไม่สำเร็จ', /Network error/],
    [{ locked_at: null }, 'โหลดหน้านี้ไม่สำเร็จ', /เซิร์ฟเวอร์ตอบกลับในรูปแบบที่หน้านี้อ่านไม่ได้/],
    [{ error: { fieldErrors: { x: ['bad'] } }, httpStatus: 400 }, 'โหลดหน้านี้ไม่สำเร็จ', /\{"x":\["bad"\]\}/],
  ])('%j → %s', async (body, title, message) => {
    wire(body);
    render(<EvaluatorLockPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent(message);
    expect(alert).not.toHaveTextContent('[object Object]');
    noVerdict();
  });

  it('a 401 (apiFetch resolves undefined) is a session error, not an empty screen', async () => {
    wire(undefined);
    apiFetch.mockImplementation(() => Promise.resolve(undefined));
    render(<EvaluatorLockPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('เซสชันหมดอายุ');
    noVerdict();
  });

  it('a rejected request is a network error', async () => {
    apiFetch.mockReset();
    apiFetch.mockRejectedValue(new Error('boom'));
    render(<EvaluatorLockPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('เครือข่ายขัดข้อง');
    noVerdict();
  });
});

describe('Model Lock — every blocker is its own reason', () => {
  const blocked = (blockers: string[], over: State = {}) => state({ can_declare: false, blockers, ...over });
  const item = (b: string) => document.querySelector(`[data-blocker="${b}"]`) as HTMLElement;

  it('closes the form and lists each blocker with its detail', async () => {
    wire(blocked(['gate_not_passed', 'no_candidate', 'manifest_unavailable', 'migration_required'], {
      candidate: null,
      gate: { ...GATE, state: 'insufficient', icc: 0.7, lower: 0.41, upper: 0.88, n: 8, why: 'the interval spans 0.75 — more pairs are needed to decide', groups: [] },
      manifest: { ok: false, code: 'manifest_unavailable', reason: 'code_mismatch', file: 'present', code_match: false,
        error: 'model manifest ไม่ตรงกับโค้ด / The committed model manifest is not what the running RIMPL code generates, so the evaluator cannot be locked (code_match: false).' },
      migrations_pending: ['db/migration-evaluator-model-lock.sql', 'db/migration-evaluator-lock-manifest.sql'],
    }));
    render(<EvaluatorLockPage />);
    expect(await screen.findByRole('heading', { name: /ทำไมยังล็อกไม่ได้ \(4\)/ })).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.getByText(/แบบฟอร์มจะเปิดเมื่อไม่มีเหตุขัดข้องข้างต้นเหลืออยู่/)).toBeInTheDocument();

    // insufficient is "not yet decidable" — never worded as a failure.
    expect(item('gate_not_passed')).toHaveTextContent('ผู้ท้าชิงยังไม่ผ่านเกณฑ์ตัดสินเทียบกับผู้ตรวจที่เป็นมนุษย์');
    expect(item('gate_not_passed')).toHaveTextContent('ยังตัดสินไม่ได้: ช่วงความเชื่อมั่นคร่อมค่า 0.75 ต้องมีคู่คะแนนเพิ่มจึงจะตัดสินได้ (ICC 0.700, 95% CI [0.410, 0.880], n = 8)');
    expect(screen.queryByText(/ไม่ผ่านเกณฑ์ \(≥/)).not.toBeInTheDocument();
    expect(item('no_candidate')).toHaveTextContent('ยังไม่มีโมเดลผู้ท้าชิงที่ให้คะแนนคู่ขนานไว้');
    expect(screen.getByText('ยังไม่มี')).toBeInTheDocument();
    expect(item('manifest_unavailable')).toHaveTextContent('is not what the running RIMPL code generates');
    expect(item('manifest_unavailable')).toHaveTextContent('reason: code_mismatch · file: present');
    const files = within(item('migration_required')).getAllByRole('listitem').map((li) => li.textContent);
    expect(files).toEqual(['db/migration-evaluator-model-lock.sql', 'db/migration-evaluator-lock-manifest.sql']);
  });

  it('verdict_unavailable and lock_table_unreadable carry the backend detail', async () => {
    wire(blocked(['verdict_unavailable', 'lock_table_unreadable'], {
      gate: null, blocker_detail: { verdict_unavailable: 'shadow_evaluations: timeout', lock_table_unreadable: 'permission denied' },
    }));
    render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    expect(item('verdict_unavailable')).toHaveTextContent('คำนวณผลความสอดคล้องกับผู้ตรวจไม่ได้');
    expect(item('verdict_unavailable')).toHaveTextContent('shadow_evaluations: timeout');
    expect(item('lock_table_unreadable')).toHaveTextContent('permission denied');
    // No verdict: no gate panel, and nothing claims the gate failed.
    expect(document.querySelector('[data-gate]')).toBeNull();
  });

  it('candidate_not_evaluator names the provider', async () => {
    wire(blocked(['candidate_not_evaluator'], { candidate: { ...CANDIDATE, provider: 'local-tutor' } }));
    render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    expect(item('candidate_not_evaluator')).toHaveTextContent('ผู้ให้บริการของผู้ท้าชิง: local-tutor');
    expect(item('candidate_not_evaluator')).toHaveTextContent('โมเดลผู้สอน (local-tutor) เป็นผู้ให้คะแนนไม่ได้');
  });

  it('candidate_not_serving shows candidate vs serving, and links to the switch', async () => {
    wire(blocked(['candidate_not_serving'], { serving_provider: 'anthropic' }));
    render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    expect(item('candidate_not_serving')).toHaveTextContent('ผู้ท้าชิง local · ให้คะแนนอยู่ anthropic');
    expect(within(item('candidate_not_serving')).getByRole('link', { name: /ไปที่ตัวสลับผู้ให้บริการ AI/ }))
      .toHaveAttribute('href', '/admin/settings#ai-provider');
    expect(screen.getByText(/ไม่ใช่ผู้ท้าชิง/)).toHaveClass('text-danger');
  });

  it('manifest_mismatch shows the diff: field, measured value, what the manifest expects, where, and the source', async () => {
    wire(blocked(['manifest_mismatch'], { manifest_diff: [
      { field: 'model_version', source: 'candidate', value: 'CCME_LLM_v8.0+old', expected: MV, manifest_path: 'expected.code.model_version_prefix + expected.declared.local.model' },
      { field: 'candidate_rubric_versions', source: 'candidate', value: [RV, null], expected: RV, manifest_path: 'expected.code.evaluator.rubric_version' },
      { field: 'provider', source: 'odd', value: null, expected: null, manifest_path: 'expected.declared.providers.evaluate' },
    ] }));
    render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    const table = within(item('manifest_mismatch')).getByRole('region', { name: /ความต่างจาก model manifest/ });
    const rows = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));
    expect(rows[0]).toEqual(['model_version', 'CCME_LLM_v8.0+old', `${MV}expected.code.model_version_prefix + expected.declared.local.model`, 'วัดจากผู้ท้าชิง']);
    expect(rows[1]).toEqual(['candidate_rubric_versions', `${RV}, null`, `${RV}expected.code.evaluator.rubric_version`, 'วัดจากผู้ท้าชิง']);
    expect(rows[2]).toEqual(['provider', '— (ไม่มี)', '— (ไม่มี)expected.declared.providers.evaluate', 'odd']);
  });

  it('a blocker with nothing to add renders only its reason; an unknown blocker is named by its key', async () => {
    wire(blocked(['gate_not_passed', 'manifest_mismatch', 'migration_required', 'manifest_unavailable', 'lock_table_unreadable', 'future_blocker'], {
      gate: null, manifest_diff: null, migrations_pending: [], blocker_detail: {},
    }));
    render(<EvaluatorLockPage />);
    await screen.findByText(/ทำไมยังล็อกไม่ได้ \(6\)/);
    for (const b of ['gate_not_passed', 'manifest_mismatch', 'migration_required', 'manifest_unavailable', 'lock_table_unreadable']) {
      expect(item(b).querySelectorAll('p')).toHaveLength(1);
    }
    expect(item('future_blocker')).toHaveTextContent('เหตุขัดข้องที่หน้านี้ไม่รู้จัก: future_blocker');
  });

  it('a manifest_unavailable body without its optional fields still renders', async () => {
    wire(blocked(['manifest_unavailable'], { manifest: { ok: false } }));
    render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    expect(item('manifest_unavailable')).toHaveTextContent('reason: — · file: —');
  });
});

describe('Model Lock — the candidate, the gate and the manifest', () => {
  it('shows candidate vs serving, the verdict, the corpus groups and the manifest the lock would freeze', async () => {
    wire(state({ manifest: { ...MANIFEST, drift_keys: ['declared.providers.chat', 'declared.providers.evaluate'], evaluator_drift_keys: [], evaluator_provider: 'local' } }));
    render(<EvaluatorLockPage />);
    await formReady();
    const panel = screen.getByRole('region', { name: /ผู้ท้าชิงและผู้ให้คะแนนตอนนี้/ });
    expect(panel).toHaveTextContent(`local · ${MV}`);
    expect(panel).toHaveTextContent(PV);
    expect(within(panel).getByText(/ตรงกับผู้ท้าชิง/)).toHaveClass('text-ok');
    expect(within(panel).getByText(/ผ่านเกณฑ์/)).toHaveTextContent('ผ่านเกณฑ์ (≥ 0.75)');
    expect(panel).toHaveTextContent('ICC 0.820 · 95% CI [0.770, 0.900] · n = 60');
    expect(within(panel).getByText(/กลุ่มในคลังข้อมูล \(2\)/)).toBeInTheDocument();
    expect(panel).toHaveTextContent(`local · ${MV} · — · 4 แถว`);

    const m = screen.getByRole('region', { name: 'Model manifest' });
    expect(within(m).getByText(`${MSHA.slice(0, 12)}…`)).toHaveAttribute('title', MSHA);
    expect(within(m).getByText(`${ESHA.slice(0, 12)}…`)).toHaveAttribute('title', ESHA);
    expect(m).toHaveTextContent('ตรงกับโค้ดที่รันอยู่');
    expect(m).toHaveTextContent('ค่าที่ประกาศต่างจากที่รันอยู่ 2 รายการ');
    expect(m).toHaveTextContent('คาดว่าจะต่างขณะ production ใช้ Claude ทุกงาน');
    // Deployment-target drift only: no evaluator-scope warning.
    expect(screen.queryByRole('region', { name: /ค่าที่รันอยู่ของเครื่องมือวัด/ })).not.toBeInTheDocument();
  });

  it('a failed gate reads as failed; an unknown state by its name; missing numbers as dashes', async () => {
    wire(state({ can_declare: false, blockers: ['gate_not_passed'], serving_provider: null,
      candidate: { provider: null, model_version: null, prompt_version: null, rubric_versions: [] },
      gate: { ...GATE, state: 'fail', icc: null, lower: null, upper: null, groups: undefined },
      manifest: { ...MANIFEST, expected_for_candidate: null } }));
    const first = render(<EvaluatorLockPage />);
    expect(await screen.findByText(/ไม่ผ่านเกณฑ์ \(≥ 0.75\)/)).toHaveClass('text-danger');
    expect(screen.getByText(/ICC — · 95% CI \[—, —\]/)).toBeInTheDocument();
    expect(screen.queryByText(/กลุ่มในคลังข้อมูล/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ตรงกับผู้ท้าชิง|ไม่ใช่ผู้ท้าชิง/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^จะล็อก$/)).not.toBeInTheDocument();
    first.unmount();

    wire(state({ gate: { ...GATE, state: 'mystery' } }));
    render(<EvaluatorLockPage />);
    expect(await screen.findByText(/mystery \(≥ 0.75\)/)).toBeInTheDocument();
  });
});

describe('Model Lock — the form: pre-fill and validation', () => {
  it('pre-fills what the manifest states, marks it, and leaves the rest blank', async () => {
    render(<EvaluatorLockPage />);
    await formReady();
    expect(field(EVALPROMPT).value).toBe(PV);
    expect(field(RUBRIC).value).toBe(RV);
    expect(field(ENGINE).value).toBe('vllm');
    expect(field(TEMP).value).toBe('0');
    expect(field(MAXTOK).value).toBe('1500');
    expect(field(TOPP).value).toBe('');
    expect(field(SEED).value).toBe('');
    expect(field(WEIGHTS).value).toBe('');
    // Each pre-filled field says so, under the input and wired to it — not in the label, where the chip
    // wrapped and put two inputs side by side at different heights.
    expect(screen.getAllByText('จาก manifest')).toHaveLength(5);
    const prompt = field(EVALPROMPT);
    const marker = document.getElementById(prompt.getAttribute('aria-describedby')!.split(' ')[1])!;
    expect(marker).toHaveTextContent(`จาก manifest${PV}`);
    expect(prompt.closest('div')!.querySelector('label')).not.toHaveTextContent('จาก manifest');
    // The engine is pre-filled but never compared: editing it drops its marker and never warns.
    type(ENGINE, 'vllm 0.21.1');
    expect(screen.getAllByText('จาก manifest')).toHaveLength(4);
    expect(screen.getByText('ค่าจาก manifest: vllm')).toBeInTheDocument();
    expect(screen.queryByText(/ต่างจาก manifest \(/)).not.toBeInTheDocument();
    // A value equal to the manifest's numerically still carries the marker; a cleared one says what the manifest holds.
    type(TEMP, '0.0');
    expect(screen.getAllByText('จาก manifest')).toHaveLength(4);
    type(TEMP, '');
    expect(screen.getByText('ค่าจาก manifest: 0')).toBeInTheDocument();
  });

  it('warns before sending when a compared value differs from the manifest', async () => {
    render(<EvaluatorLockPage />);
    await formReady();
    type(EVALPROMPT, 'pis7-prompt-old');
    const warn = screen.getByText(`ต่างจาก manifest (${PV}) ระบบจะไม่ยอมล็อก`);
    expect(warn).toHaveClass('text-warn');
    expect(field(EVALPROMPT).getAttribute('aria-describedby')).toContain(warn.id);
    // Numerically: 0.0 is the manifest's 0, 2048 is not its 1500.
    type(TEMP, '0.0');
    type(MAXTOK, '2048');
    expect(screen.getAllByText(/ต่างจาก manifest \(/)).toHaveLength(2);
  });

  it('every control has a label, required ones say so, and hints are wired with aria-describedby', async () => {
    render(<EvaluatorLockPage />);
    await formReady();
    for (const l of [WEIGHTS, ENGINE, SYSPROMPT, EVALPROMPT, RUBRIC]) {
      expect(field(l)).toBeRequired();
      expect(field(l)).toHaveAttribute('aria-required', 'true');
      expect(field(l).getAttribute('aria-describedby')).toMatch(/-hint-0/);
      expect(field(l).closest('div')!.querySelector('label')).toHaveTextContent('(จำเป็น)');
    }
    expect(field(QUANT)).not.toBeRequired();
    expect(field(QUANT).closest('div')).toHaveTextContent('(ไม่บังคับ)');
    expect(field(TEMP)).toHaveAttribute('inputmode', 'decimal');
    expect(field(MAXTOK)).toHaveAttribute('inputmode', 'numeric');
    // Inputs come from ui/input (border-field, WCAG 1.4.11), never a bare `border`.
    for (const el of screen.getByRole('form').querySelectorAll('input:not([type=checkbox]), textarea')) {
      expect(el).toHaveAttribute('data-slot', expect.stringMatching(/^(input|textarea)$/));
    }
    // One language at a time: no "ไทย / English" pair left anywhere on the open form.
    expect(document.body.textContent).not.toMatch(STACKED);
  });

  it('keeps submit closed until the required fields are there, and names what is missing', async () => {
    render(<EvaluatorLockPage />);
    await formReady();
    expect(submitBtn()).toBeDisabled();
    expect(submitBtn()).toHaveTextContent('ล็อกค่าโมเดล');
    const hint = screen.getByText(/ยังขาดหรือไม่ถูกต้อง/);
    expect(hint).toHaveTextContent('ยังขาดหรือไม่ถูกต้อง 2 ช่อง: SHA-256 ของไฟล์น้ำหนักโมเดล, เวอร์ชัน system prompt');
    expect(submitBtn()).toHaveAttribute('aria-describedby', hint.id);
    fillRequired();
    expect(submitBtn()).toBeEnabled();
    expect(screen.getByText(/ระบบจะตรวจผลความสอดคล้องและ manifest อีกครั้งก่อนบันทึก/)).toBeInTheDocument();
  });

  it('validates the weights digest as 64 hex characters', async () => {
    render(<EvaluatorLockPage />);
    await formReady();
    type(WEIGHTS, 'abc');
    expect(screen.getByText('ต้องมี 64 ตัว ตอนนี้มี 3 ตัว')).toHaveClass('text-danger');
    expect(field(WEIGHTS)).toHaveAttribute('aria-invalid', 'true');
    expect(field(WEIGHTS).getAttribute('aria-describedby')).toContain('lock-weights_sha256-error');
    type(WEIGHTS, `${'g'.repeat(64)}`);
    expect(screen.getByText(/มีอักขระที่ไม่ใช่เลขฐานสิบหก/)).toBeInTheDocument();
    type(WEIGHTS, DIGEST.toUpperCase());
    expect(screen.queryByText(/ไม่ใช่เลขฐานสิบหก|ต้องมี 64 ตัว/)).not.toBeInTheDocument();
    expect(field(WEIGHTS)).not.toHaveAttribute('aria-invalid');
  });

  it.each([
    [TEMP, 'abc', 'ต้องเป็นตัวเลข', 'อุณหภูมิ'],
    [TEMP, '-1', 'ต้องไม่ติดลบ', 'อุณหภูมิ'],
    [TOPP, '1.5', 'ต้องอยู่ระหว่าง 0 ถึง 1', 'ค่า top-p'],
    [TOPP, '-0.1', 'ต้องอยู่ระหว่าง 0 ถึง 1', 'ค่า top-p'],
    [MAXTOK, '0', 'ต้องมากกว่า 0', 'จำนวนโทเคนสูงสุด'],
    [MAXTOK, '1.5', 'ต้องเป็นจำนวนเต็ม', 'จำนวนโทเคนสูงสุด'],
    [SEED, '99999999999999999999', 'ตัวเลขใหญ่เกินไป', 'ค่า seed'],
    [SEED, 'x', 'ต้องเป็นจำนวนเต็ม', 'ค่า seed'],
  ])('decoding %s = %j → %s', async (label, value, msg, name) => {
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    type(label, value);
    expect(screen.getByText(new RegExp(msg.replace(/[.]/g, '\\.')))).toHaveClass('text-danger');
    expect(submitBtn()).toBeDisabled();
    // The hint names the field that is invalid, not only the ones still empty.
    expect(screen.getByText(/ยังขาดหรือไม่ถูกต้อง/)).toHaveTextContent(`ยังขาดหรือไม่ถูกต้อง 1 ช่อง: ${name}`);
  });

  it('validates environment rows, the note length and the 200-character text limit', async () => {
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    type(/ค่า 1/, 'ubuntu');
    expect(screen.getByText(/ใส่ชื่อของรายการนี้/)).toBeInTheDocument();
    expect(field(/ชื่อ 1/)).toHaveAttribute('aria-invalid', 'true');
    type(/ชื่อ 1/, 'os');
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มรายการ' }));
    type(/ชื่อ 2/, 'os');
    expect(screen.getByText(/ชื่อซ้ำกับรายการก่อนหน้า/)).toBeInTheDocument();
    type(/ชื่อ 2/, 'cuda');
    expect(submitBtn()).toBeEnabled();

    type(QUANT, 'q'.repeat(201));
    expect(screen.getByText(/ยาวเกิน 200 ตัวอักษร/)).toBeInTheDocument();
    type(QUANT, '');
    fireEvent.change(screen.getByLabelText(NOTE), { target: { value: 'n'.repeat(4001) } });
    expect(screen.getByText(/ยาวเกิน 4,000 ตัวอักษร/)).toBeInTheDocument();
    expect(screen.getByText(/ใช้ไป 4,001 จาก 4,000 ตัวอักษร/)).toBeInTheDocument();
    type(/ชื่อ 2/, 'os');
    expect(screen.getByText(/ยังขาดหรือไม่ถูกต้อง/)).toHaveTextContent('ยังขาดหรือไม่ถูกต้อง 2 ช่อง: สภาพแวดล้อม, หมายเหตุ');
    expect(submitBtn()).toBeDisabled();
  });

  it('"No seed is set" disables the seed and is sent as a stated null', async () => {
    wire(state(), () => OK);
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    type(SEED, 'x');
    fireEvent.click(screen.getByLabelText(/ไม่ได้ตั้ง seed/));
    expect(field(SEED)).toBeDisabled();
    expect(field(SEED).value).toBe('');
    expect(screen.queryByText(/ต้องเป็นจำนวนเต็ม/)).not.toBeInTheDocument();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].decoding).toEqual({ temperature: 0, max_tokens: 1500, seed: null });
  });
});

describe('Model Lock — declaring', () => {
  it('sends the declaration, keeps the success on the page, resets the form and re-reads the state', async () => {
    let release: (v: unknown) => void = () => {};
    wire((n) => (n === 1 ? state() : state({ locked_at: T, current: RECORD, in_force: true })),
      () => new Promise((r) => { release = r; }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    type(QUANT, ' Q8_0 ');
    type(TOPP, '1');
    type(SEED, '7');
    type(/ชื่อ 1/, 'os');
    type(/ค่า 1/, 'ubuntu 24.04');
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มรายการ' }));
    type(/ชื่อ 2/, 'scratch');
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มรายการ' }));
    type(/ชื่อ 3/, 'cuda');
    type(/ค่า 3/, '12.4');
    fireEvent.click(screen.getByRole('button', { name: 'ลบ 2' }));
    fireEvent.change(screen.getByLabelText(NOTE), { target: { value: '  first freeze  ' } });

    fireEvent.click(submitBtn());
    expect(submitBtn()).toHaveTextContent('กำลังบันทึก…');
    expect(submitBtn()).toBeDisabled();
    fireEvent.submit(screen.getByRole('form'));   // a second submit while in flight sends nothing
    expect(posts()).toEqual([{
      weights_sha256: DIGEST, inference_engine: 'vllm', quantization: 'Q8_0', system_prompt_version: 'sys-v3',
      evaluator_prompt_version: PV, rubric_version: RV,
      decoding: { temperature: 0, top_p: 1, max_tokens: 1500, seed: 7 },
      environment: { os: 'ubuntu 24.04', cuda: '12.4' }, note: 'first freeze',
    }]);
    release(OK);

    const done = await screen.findByText(`ล็อกแล้วเมื่อ ${new Date(T).toLocaleString('th-TH')}`);
    const panel = done.closest('[data-slot="state-message"]') as HTMLElement;
    expect(panel).toHaveTextContent(`manifest ${MSHA.slice(0, 12)}… · evaluator ${ESHA.slice(0, 12)}…`);
    expect(panel.parentElement).toHaveFocus();
    expect(toast).toHaveBeenCalledWith('ล็อกเรียบร้อย', 'success');
    await waitFor(() => expect(getCount()).toBe(2));
    // The re-read shows the lock in force, and the form is empty again apart from the manifest pre-fill.
    expect(await screen.findByRole('heading', { name: LOCKED_SINCE })).toBeInTheDocument();
    expect(field(WEIGHTS).value).toBe('');
    expect(field(EVALPROMPT).value).toBe(PV);
    expect(screen.getByLabelText(CONFIRM)).toBeInTheDocument();
  });

  it('a 401 on submit is a failure that stays on the page, not a success', async () => {
    wire(state(), () => undefined);
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('เซสชันหมดอายุ: ยังไม่ได้ล็อก');
    expect(toast).not.toHaveBeenCalled();
    expect(getCount()).toBe(1);
    expect(field(WEIGHTS).value).toBe(DIGEST);
  });

  it('a 400 shows the bilingual error (never [object Object]) and each field the server named', async () => {
    const INVALID = 'ข้อมูลที่ประกาศไม่ครบหรือไม่ถูกต้อง ดูรายละเอียดใน details / The declaration is incomplete or malformed; see details.';
    wire(state(), () => ({ error: INVALID, code: 'invalid_declaration', httpStatus: 400, details: {
      fieldErrors: { weights_sha256: ['expected a 64-character SHA-256 hex digest'], decoding: ['Expected number'], environment: ['Expected string'], note: ['Too long'], quantization: [] },
      formErrors: ['Unrecognized key: "x"'],
    } }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    // The title on its own (the server's text below starts with the same words).
    expect(within(alert).getByText('ข้อมูลที่ประกาศไม่ครบหรือไม่ถูกต้อง')).toBeInTheDocument();
    expect(alert).toHaveTextContent(INVALID);
    expect(alert).not.toHaveTextContent('[object Object]');
    expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'weights_sha256: expected a 64-character SHA-256 hex digest', 'decoding: Expected number', 'environment: Expected string', 'note: Too long',
    ]);
    expect(alert).toHaveTextContent('Unrecognized key: "x"');
    // …and beside the fields themselves.
    const form = screen.getByRole('form');
    expect(field(WEIGHTS)).toHaveAttribute('aria-invalid', 'true');
    expect(within(form).getByText('expected a 64-character SHA-256 hex digest')).toHaveClass('text-danger');
    expect(within(form).getByText('Expected number')).toHaveClass('text-danger');
    expect(within(form).getByText('Expected string')).toHaveClass('text-danger');
    expect(within(form).getByText('Too long')).toHaveClass('text-danger');
    // A 400 is about the request, not the state: no re-read.
    expect(getCount()).toBe(1);
  });

  it('a validation error from an older backend (a zod object in `error`) is still readable', async () => {
    wire(state(), () => ({ error: { fieldErrors: { rubric_version: ['Required'] } }, httpStatus: 400 }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ล็อกไม่สำเร็จ');
    expect(alert).toHaveTextContent('{"rubric_version":["Required"]}');
    expect(alert).not.toHaveTextContent('[object Object]');
  });

  it('409 manifest_mismatch shows the diff inline, re-reads the state and keeps what was typed', async () => {
    wire(state(), () => ({
      error: 'ค่าที่จะล็อกไม่ตรงกับ model manifest 1 รายการ / The configuration being frozen does not match the model manifest: decoding.max_tokens: declared 2048, manifest expects 1500.',
      code: 'manifest_mismatch', httpStatus: 409,
      diff: [{ field: 'decoding.max_tokens', source: 'declaration', value: 2048, expected: 1500, manifest_path: 'expected.code.decoding.evaluate.max_tokens' }],
    }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    type(MAXTOK, '2048');
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ค่าที่ประกาศไม่ตรงกับ model manifest');
    const table = within(alert).getByRole('region', { name: /ความต่างจาก model manifest/ });
    expect(within(table).getAllByRole('cell').map((c) => c.textContent))
      .toEqual(['decoding.max_tokens', '2048', '1500expected.code.decoding.evaluate.max_tokens', 'ที่ประกาศ']);
    await waitFor(() => expect(getCount()).toBe(2));
    expect(field(MAXTOK).value).toBe('2048');
    expect(field(WEIGHTS).value).toBe(DIGEST);
    expect(toast).not.toHaveBeenCalled();
  });

  it.each([
    ['migration_required', { migrations: ['db/migration-evaluator-lock-manifest.sql'] }, 'ต้องรัน migration ก่อน', 'db/migration-evaluator-lock-manifest.sql'],
    ['manifest_unavailable', { reason: 'unreachable' }, 'อ่าน model manifest ไม่ได้', 'reason: unreachable'],
    ['rollback_incomplete', { inconsistent: [{ step: 'delete_record', left: 'evaluator_model_lock row 9 still exists' }] }, 'ย้อนกลับได้ไม่ครบ ต้องแก้ไขด้วยมือ', 'delete_record: evaluator_model_lock row 9 still exists'],
    ['lock_record_unconfirmed', { locked_at: T }, 'บันทึกการล็อกไม่ได้รับการยืนยัน', `locked_at = ${T}`],
    ['verdict_unavailable', { detail: 'timeout' }, 'คำนวณผลความสอดคล้องไม่ได้', 'timeout'],
    ['gate_not_passed', {}, 'ผู้ท้าชิงยังไม่ผ่านเกณฑ์ จึงยังไม่ได้ล็อก', 'insufficient'],
    ['candidate_not_serving', {}, 'ผู้ท้าชิงไม่ได้ให้คะแนนอยู่', 'Switch evaluate'],
    ['audit_write_failed', {}, 'บันทึก audit log ไม่สำเร็จ', 'undone'],
    ['some_new_code', {}, 'ล็อกไม่สำเร็จ', 'new failure'],
  ])('%s keeps its detail on the page', async (code, extra, title, detail) => {
    const message = {
      gate_not_passed: 'The candidate has not cleared the decisive threshold (insufficient).',
      candidate_not_serving: 'The candidate (local) is not the provider serving evaluate (anthropic). Switch evaluate to local first.',
      audit_write_failed: 'The lock could not be written to the audit trail, so it was undone.',
      some_new_code: 'A new failure.',
    }[code] ?? `failed: ${code}`;
    wire(state(), () => ({ error: message, code, httpStatus: 500, ...extra }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent(detail);
    expect(alert.parentElement).toHaveFocus();
    await waitFor(() => expect(getCount()).toBe(2));
  });

  it('a JSON 500 with no code is still the backend saying no: definite, and the state is re-read', async () => {
    wire(state(), () => ({ error: 'database connection reset', httpStatus: 500 }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ล็อกไม่สำเร็จ');
    expect(alert).toHaveTextContent('database connection reset');
    expect(alert).not.toHaveTextContent('ไม่ทราบผล');
    await waitFor(() => expect(getCount()).toBe(2));
  });
});

describe('Model Lock — replacing a lock', () => {
  it('a lock in force: the banner says what was frozen, and replacing it needs the exact phrase', async () => {
    wire(state({ locked_at: T, current: RECORD, in_force: true }));
    render(<EvaluatorLockPage />);
    const banner = await screen.findByRole('region', { name: LOCKED_SINCE });
    expect(banner).toHaveTextContent(`ล็อกอยู่ตั้งแต่ ${new Date(T).toLocaleString('th-TH')}`);
    for (const t of ['local', MV, `${MSHA.slice(0, 12)}…`, `${ESHA.slice(0, 12)}…`, `${DIGEST.slice(0, 12)}…`, 'vllm 0.21.1', 'Q8_0', 'sys-v3',
      'temperature 0 · top_p 1 · max_tokens 1500 · seed ไม่ได้ตั้ง', 'os = ubuntu 24.04', 'cuda = 12.4', 'first freeze']) {
      expect(banner).toHaveTextContent(t);
    }
    expect(within(banner).getByText(`${ESHA.slice(0, 12)}…`)).toHaveAttribute('title', ESHA);
    expect(banner).not.toHaveTextContent(/ไม่ได้ผูกกับ model manifest/);

    fillRequired();
    expect(submitBtn()).toHaveTextContent('แทนที่การล็อก');
    expect(submitBtn()).toBeDisabled();
    expect(screen.getByText('พิมพ์วลียืนยันให้ตรงก่อน')).toBeInTheDocument();
    const confirm = screen.getByLabelText(CONFIRM);
    expect(document.querySelector('label[for="lock-relock-confirm"]')).toHaveTextContent(`พิมพ์ ${PHRASE} เพื่อยืนยัน`);
    expect(confirm).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByText(PHRASE)).toHaveClass('font-mono');
    fireEvent.change(confirm, { target: { value: 'replace the lock' } });
    expect(submitBtn()).toBeDisabled();
    fireEvent.change(confirm, { target: { value: PHRASE } });
    expect(submitBtn()).toBeEnabled();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].confirm_relock).toBe(PHRASE);
  });

  it('409 confirmation_required (a lock landed after the page loaded) opens the confirmation and resends with it', async () => {
    let n = 0;
    wire((g) => (g === 1 ? state() : state({ locked_at: T, current: RECORD, in_force: true })),
      (b) => (++n === 1
        ? { error: 'The evaluator was locked on 2026-10-15. Replacing that lock means stopping scoring.', code: 'confirmation_required', confirm_phrase: 'REPLACE IT NOW', locked_at: T, httpStatus: 409 }
        : (b.confirm_relock === 'REPLACE IT NOW' ? OK : { error: 'wrong phrase', code: 'confirmation_required', httpStatus: 409 })));
    render(<EvaluatorLockPage />);
    await formReady();
    expect(screen.queryByLabelText(CONFIRM)).not.toBeInTheDocument();
    fillRequired();
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ต้องยืนยันการแทนที่การล็อก');
    expect(alert).toHaveTextContent('พิมพ์วลียืนยันในแบบฟอร์มด้านล่างแล้วส่งอีกครั้ง');
    // The phrase is the one the 409 sent, not a hard-coded copy.
    expect(screen.getByText('REPLACE IT NOW')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(CONFIRM), { target: { value: 'REPLACE IT NOW' } });
    fireEvent.click(submitBtn());
    await screen.findByText(/ล็อกแล้วเมื่อ/);
    expect(posts()[1].confirm_relock).toBe('REPLACE IT NOW');
    expect(posts()[0].confirm_relock).toBeUndefined();
  });

  it('a 409 without its own phrase falls back to the one GET published', async () => {
    wire(state(), () => ({ error: 'locked', code: 'confirmation_required', httpStatus: 409 }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    await screen.findByRole('alert');
    expect(await screen.findByLabelText(CONFIRM)).toBeInTheDocument();
    expect(screen.getByText(PHRASE)).toBeInTheDocument();
  });

  it('a lock taken before manifest binding is flagged in the banner', async () => {
    wire(state({ locked_at: T, current: { ...RECORD, evaluator_sha256: null, manifest_sha256: null, quantization: null, note: null, decoding: null, environment: null }, in_force: true }));
    render(<EvaluatorLockPage />);
    const banner = await screen.findByRole('region', { name: LOCKED_SINCE });
    expect(banner).toHaveTextContent('การล็อกนี้ไม่ได้ผูกกับ model manifest ต้องแทนที่ด้วยการประกาศใหม่ด้านล่าง');
    expect(within(banner).getAllByText('ไม่ได้ประกาศ')).toHaveLength(2);
    expect(banner).not.toHaveTextContent('Quantization');
  });

  it('a legacy hand-set lock (flag, no record) warns that it must be replaced, and asks for the phrase', async () => {
    wire(state({ locked_at: T, current: null, in_force: false }));
    const first = render(<EvaluatorLockPage />);
    const warn = await screen.findByText('ล็อกไว้โดยไม่มีบันทึกรองรับ');
    const box = warn.closest('[role="status"]') as HTMLElement;
    expect(box).toHaveTextContent('แต่ไม่มีบันทึกการล็อกที่ตรงกัน');
    expect(box).toHaveTextContent('จึงไม่มีอะไรบอกว่าล็อกค่าใดไว้');
    expect(box).not.toHaveTextContent('บันทึกล่าสุดที่มี');
    expect(screen.queryByRole('region', { name: LOCKED_SINCE })).not.toBeInTheDocument();
    expect(screen.getByLabelText(CONFIRM)).toBeInTheDocument();
    first.unmount();

    // …and when an older record exists, it is not mistaken for the lock in force.
    wire(state({ locked_at: T, current: { ...RECORD, locked_at: '2026-09-01T00:00:00Z' }, in_force: false }));
    render(<EvaluatorLockPage />);
    expect(await screen.findByText(/บันทึกล่าสุดที่มี/)).toHaveTextContent(new Date('2026-09-01T00:00:00Z').toLocaleString('th-TH'));
  });

  it('unlocked: says so, with or without an earlier record on file; an unparseable date is shown as sent', async () => {
    wire(state({ current: { ...RECORD, locked_at: 'yesterday' } }));
    const first = render(<EvaluatorLockPage />);
    expect(await screen.findByText(/ยังไม่ได้ล็อก บันทึกล่าสุด \(yesterday\) ถูกปลดล็อกแล้วแต่ยังเก็บไว้/)).toBeInTheDocument();
    expect(screen.queryByLabelText(CONFIRM)).not.toBeInTheDocument();
    first.unmount();

    wire(state());
    render(<EvaluatorLockPage />);
    expect(await screen.findByText('ผู้ให้คะแนนยังไม่ถูกล็อก')).toBeInTheDocument();
  });
});

describe('Model Lock — sparse records and missing optional fields', () => {
  it('a lock in force whose record carries almost nothing renders dashes, not blanks or crashes', async () => {
    wire(state({
      locked_at: T, in_force: true, confirm_phrases: undefined,
      current: { locked_at: T },
      candidate: { provider: 'local', model_version: null, prompt_version: null, rubric_versions: [] },
      gate: { ...GATE, groups: [{ provider: null, model_version: null, prompt_version: null, rows: 1, rubric_versions: [], latest: null }] },
    }));
    render(<EvaluatorLockPage />);
    const banner = await screen.findByRole('region', { name: LOCKED_SINCE });
    const values = within(banner).getAllByRole('definition').map((dd) => dd.textContent);
    expect(values.slice(0, 6)).toEqual(['—', '—', '—', '—', '—', '—']);
    expect(screen.getByText(/^สำหรับ/)).toHaveTextContent(/สำหรับ local\s*$/);
    expect(screen.getByRole('region', { name: /ผู้ท้าชิงและผู้ให้คะแนน/ })).toHaveTextContent('— · — · — · 1 แถว');
    // Locked, but GET published no phrase: no confirmation block until a 409 supplies one.
    expect(screen.queryByLabelText(CONFIRM)).not.toBeInTheDocument();
    expect(submitBtn()).toHaveTextContent('ล็อกค่าโมเดล');
  });

  it('a 409 with no phrase anywhere leaves the form as it was', async () => {
    wire(state({ confirm_phrases: undefined }), () => ({ error: 'locked', code: 'confirmation_required', httpStatus: 409 }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    await screen.findByRole('alert');
    expect(screen.queryByLabelText(CONFIRM)).not.toBeInTheDocument();
  });

  it('blocker details tolerate a missing candidate, serving provider and an unknown gate state', async () => {
    wire(state({ can_declare: false, blockers: ['gate_not_passed', 'candidate_not_serving', 'candidate_not_evaluator'],
      candidate: null, serving_provider: null, gate: { ...GATE, state: 'mystery', why: 'w' } }));
    render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    const item = (b: string) => document.querySelector(`[data-blocker="${b}"]`) as HTMLElement;
    // A reason the page has no wording for is never printed as sent: the reader gets the fallback line.
    expect(item('gate_not_passed')).toHaveTextContent('mystery: เซิร์ฟเวอร์ส่งคำอธิบายที่หน้านี้ยังไม่มีคำแปล');
    expect(item('candidate_not_serving')).toHaveTextContent('ผู้ท้าชิง — · ให้คะแนนอยู่ —');
    expect(item('candidate_not_evaluator')).toHaveTextContent('ผู้ให้บริการของผู้ท้าชิง: —');
  });
});

describe('Model Lock — the pure helpers', () => {
  it('decodingValue reads a number or the default of an env-tunable value', () => {
    expect(decodingValue(0)).toBe(0);
    expect(decodingValue({ default: 1500, env: 'X' })).toBe(1500);
    expect(decodingValue({ env: 'X' })).toBeNull();
    expect(decodingValue(null)).toBeNull();
    expect(decodingValue(undefined)).toBeNull();
  });

  it('manifestValue is null without a usable manifest or for a key the manifest does not state', () => {
    expect(manifestValue(null, 'rubric_version')).toBeNull();
    expect(manifestValue({ ok: false }, 'rubric_version')).toBeNull();
    const m = { ...MANIFEST, expected_for_candidate: { ...MANIFEST.expected_for_candidate, decoding: null, declared: null, prompt_version: null, rubric_version: null } } as never;
    expect(manifestValue(m, 'decoding.temperature')).toBeNull();
    expect(manifestValue(m, 'inference_engine')).toBeNull();
    expect(manifestValue(m, 'evaluator_prompt_version')).toBeNull();
    expect(manifestValue(m, 'rubric_version')).toBeNull();
    expect(manifestValue(MANIFEST as never, 'decoding.top_p')).toBeNull();
    expect(manifestValue(MANIFEST as never, 'system_prompt_version')).toBeNull();
    const nullDefault = { ...MANIFEST, expected_for_candidate: { ...MANIFEST.expected_for_candidate, decoding: { temperature: { env: 'T' } } } } as never;
    expect(manifestValue(nullDefault, 'decoding.temperature')).toBeNull();
  });

  it('buildBody omits every blank optional value and never sends an empty decoding/environment', () => {
    const f = emptyForm();
    expect(buildBody(f)).toEqual({});
    f.env.push({ id: 9, key: '  ', value: 'orphan' });
    expect(buildBody(f, null)).toEqual({});
    expect(validate(f, 'th').errors['env.9.key']).toBe('ใส่ชื่อของรายการนี้');
    expect(validate(f, 'en').errors['env.9.key']).toBe('Name this entry.');
  });

  it('differsFromManifest ignores blank values and fields the server does not compare', () => {
    expect(differsFromManifest('rubric_version', '', RV)).toBe(false);
    expect(differsFromManifest('rubric_version', 'x', null)).toBe(false);
    expect(differsFromManifest('inference_engine', 'tgi', 'vllm')).toBe(false);
    expect(differsFromManifest('decoding.temperature', '0.00', '0')).toBe(false);
  });

  it('formatters', () => {
    expect(shortSha(null)).toBe('—');
    expect(fmtDate(null, 'th')).toBe('—');
    expect(fmtValue([], 'th')).toBe('— (ไม่มี)');
    expect(fmtValue(null, 'en')).toBe('— (none)');
    expect(fmtValue(3, 'th')).toBe('3');
  });
});

// apiFetch never rejects: a dropped connection, a timeout or a gateway's HTML page all arrive as an
// envelope with no `code`. The handler may still have finished and written the lock, so none of them may
// be reported as "not applied" — the reviewer reproduced exactly that: a lock written, a 502 back, and the
// page saying "not applied" beside a "Locked since…" banner with the form ready to send it again.
describe('Model Lock — a POST whose outcome is unknown', () => {
  const NET = { error: 'เครือข่ายขัดข้อง กรุณาลองใหม่ / Network error. Please try again.' };
  const HTML_502 = { error: 'เซิร์ฟเวอร์ไม่ตอบสนอง กรุณาลองใหม่ / The server did not respond. Please try again.', httpStatus: 502, unreadableBody: true };
  // Every definite refusal title the screen has, in Thai: none of them may describe an unknown outcome.
  const REFUSALS = [...Object.values(ai.postError), ai.lockResult.fallbackTitle, ai.lockResult.sessionTitle].map((m) => m.th);
  const send = async () => { await formReady(); fillRequired(); fireEvent.click(submitBtn()); return screen.findByRole('alert'); };
  const neverDefinite = (alert: HTMLElement) => {
    expect(alert).toHaveTextContent('ไม่ทราบผล');
    expect(alert).toHaveTextContent('การล็อกอาจถูกบันทึกแล้วหรือไม่ก็ได้');
    for (const r of REFUSALS) expect(alert).not.toHaveTextContent(r);
    expect(within(alert).queryByRole('button', { name: /Retry|ลองใหม่/ })).not.toBeInTheDocument();
    expect(alert).not.toHaveTextContent(/try again|ลองใหม่/i);
  };

  it('a 502 after the lock was written: says a lock is now in force and may be this one, and clears the form', async () => {
    const locked = state({ locked_at: T, current: RECORD, in_force: true });
    wire((n) => (n === 1 ? state() : locked), () => HTML_502);
    render(<EvaluatorLockPage />);
    const alert = await send();
    neverDefinite(alert);
    expect(alert).toHaveTextContent('คำตอบไม่ใช่ข้อมูลจากเซิร์ฟเวอร์ (HTTP 502)');
    expect(await within(alert).findByText(/ซึ่งอาจเป็นการล็อกที่เพิ่งส่ง/)).toHaveTextContent(
      `ตอนนี้มีการล็อกที่มีผลอยู่ (ตั้งแต่ ${new Date(T).toLocaleString('th-TH')}) ซึ่งอาจเป็นการล็อกที่เพิ่งส่ง ตรวจแถบสถานะด้านบนก่อนส่งอะไรอีก`);
    expect(alert).toHaveTextContent('แบบฟอร์มถูกล้างแล้ว');
    expect(screen.getByRole('region', { name: LOCKED_SINCE })).toBeInTheDocument();
    // Nothing typed survives to be re-sent on top: the digest is gone, the relock phrase is empty.
    expect(field(WEIGHTS).value).toBe('');
    expect(field(SYSPROMPT).value).toBe('');
    expect((screen.getByLabelText(CONFIRM) as HTMLInputElement).value).toBe('');
    expect(submitBtn()).toBeDisabled();
    expect(posts()).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it('a relock whose answer was lost: a NEW locked_at is a new lock, the old one is not', async () => {
    const OLD = '2026-09-01T00:00:00.000Z';
    wire((n) => (n === 1 ? state({ locked_at: OLD, current: { ...RECORD, locked_at: OLD }, in_force: true })
      : state({ locked_at: T, current: RECORD, in_force: true })), () => NET);
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.change(screen.getByLabelText(CONFIRM), { target: { value: PHRASE } });
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    expect(await within(alert).findByText(/ซึ่งอาจเป็นการล็อกที่เพิ่งส่ง/)).toBeInTheDocument();
    expect(posts()[0].confirm_relock).toBe(PHRASE);
  });

  it('a lost answer with no new lock on re-read: says so, and to wait and reload before sending again; the form is kept', async () => {
    let release: (v: unknown) => void = () => {};
    wire((n) => (n === 1 ? state() : new Promise((r) => { release = r; })), () => ({ error: 'หมดเวลารอการตอบกลับ / The request timed out.', code: 'timeout' }));
    render(<EvaluatorLockPage />);
    const alert = await send();
    neverDefinite(alert);
    // While the state is re-read, it says that is what is happening.
    expect(alert).toHaveTextContent('กำลังอ่านสถานะการล็อกอีกครั้ง…');
    release(state());
    expect(await within(alert).findByText(/อ่านสถานะอีกครั้งแล้วยังไม่พบการล็อกใหม่/)).toHaveTextContent('รอสักครู่แล้วโหลดหน้าใหม่ก่อนส่งอีกครั้ง');
    expect(alert).not.toHaveTextContent('กำลังอ่านสถานะการล็อกอีกครั้ง');
    expect(field(WEIGHTS).value).toBe(DIGEST);
  });

  it('a lost answer and an unreadable re-read: the outcome stays on screen above the load error', async () => {
    wire((n) => (n === 1 ? state() : { error: 'unreadable', code: 'lock_state_unreadable', httpStatus: 503 }), () => NET);
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    expect(await screen.findByText(/อ่านสถานะการล็อกอีกครั้งไม่ได้/)).toBeInTheDocument();
    const alerts = screen.getAllByRole('alert');
    expect(alerts[0]).toHaveTextContent('ไม่ทราบผล');
    expect(alerts[1]).toHaveTextContent('อ่านสถานะการล็อกไม่ได้');
  });

  it.each([
    ['a network error (no status at all)', NET, 'ไม่ได้รับคำตอบ (เครือข่าย)'],
    ['a timeout', { error: 'timed out', code: 'timeout' }, 'หมดเวลารอคำตอบ'],
    ['a gateway HTML page', HTML_502, 'คำตอบไม่ใช่ข้อมูลจากเซิร์ฟเวอร์ (HTTP 502)'],
    ['a JSON 504 with no code', { error: 'Gateway Timeout', httpStatus: 504 }, 'HTTP 504 ไม่มีรหัสผล'],
    ['a non-JSON 500', { error: 'did not respond', httpStatus: 500, unreadableBody: true }, 'คำตอบไม่ใช่ข้อมูลจากเซิร์ฟเวอร์ (HTTP 500)'],
    ['an empty answer', { unreadableBody: true }, 'คำตอบไม่ใช่ข้อมูลจากเซิร์ฟเวอร์'],
    ['a 200 that is not { ok: true }', { locked_at: T }, 'คำตอบไม่ได้ยืนยันการล็อก'],
  ])('%s is an unknown outcome, never "not applied"', async (_what, res, cause) => {
    wire(state(), () => res);
    render(<EvaluatorLockPage />);
    const alert = await send();
    neverDefinite(alert);
    expect(alert).toHaveTextContent(cause);
    await screen.findByText(/อ่านสถานะอีกครั้งแล้วยังไม่พบการล็อกใหม่/);
  });

  it('postOutcome, branch by branch', () => {
    expect(postOutcome(undefined)).toBe('session');
    expect(postOutcome({ ok: true, locked_at: T })).toBe('success');
    expect(postOutcome({ ok: true, error: 'odd' })).toBe('unknown');
    expect(postOutcome({ error: 'x', code: 'gate_not_passed', httpStatus: 409 })).toBe('refused');
    expect(postOutcome({ error: 'x', code: 'some_new_code' })).toBe('refused');
    expect(postOutcome({ error: 'x', httpStatus: 400 })).toBe('refused');
    expect(postOutcome({ error: 'x', httpStatus: 500 })).toBe('refused');
    expect(postOutcome({ error: 'x', httpStatus: 500, unreadableBody: true })).toBe('unknown');
    expect(postOutcome({ error: 'x', httpStatus: 502 })).toBe('unknown');
    expect(postOutcome({ error: 'x', code: 'timeout' })).toBe('unknown');
    expect(postOutcome({ error: 'x' })).toBe('unknown');
  });

  it("the timeout code is lib/api's", () => {
    expect(TIMEOUT_CODE).toBe(jest.requireActual('@/lib/api').REQUEST_TIMEOUT_CODE);
  });
});

describe('Model Lock — environment rows keep keyboard focus', () => {
  it('Add focuses the new row; Remove focuses the previous row, the row that moved up, or Add when none are left', async () => {
    render(<EvaluatorLockPage />);
    await formReady();
    const add = screen.getByRole('button', { name: 'เพิ่มรายการ' });
    fireEvent.click(add);
    expect(field(/ชื่อ 2/)).toHaveFocus();
    fireEvent.click(add);
    expect(field(/ชื่อ 3/)).toHaveFocus();
    // Remove the middle row: focus goes to the row before it.
    fireEvent.click(screen.getByRole('button', { name: 'ลบ 2' }));
    expect(screen.getByRole('button', { name: 'ลบ 1' })).toHaveFocus();
    // Remove the first row: the row that moved into its place takes focus.
    fireEvent.click(screen.getByRole('button', { name: 'ลบ 1' }));
    const last = screen.getByRole('button', { name: 'ลบ 1' });
    expect(last).toHaveFocus();
    // Remove the only row left: focus goes to Add, never to <body>.
    fireEvent.click(last);
    expect(screen.queryByRole('button', { name: /^ลบ \d+$/ })).not.toBeInTheDocument();
    expect(add).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });
});

describe('Model Lock — live drift in the evaluator scope is never "expected"', () => {
  // Which keys are the evaluator's is the BACKEND's answer (manifest.evaluator_drift_keys, from
  // services/model-lock.js isEvaluatorDriftKey). The screen only splits the rest. These lists are
  // deliberately ones a front-end rule would get wrong (num_ctx IN for an on-prem evaluator; a
  // consistency key OUT), so a re-implemented rule here would fail.
  const DRIFT = ['declared.providers.evaluate', 'declared.local-tutor.model', 'code.decoding.num_ctx.local',
    'code.decoding.evaluate.temperature', 'code.consistency.json_retries', 'declared.local.model', 'code.models.anthropic'];
  const EVAL = ['code.decoding.num_ctx.local', 'code.decoding.evaluate.temperature', 'declared.local.model'];
  const withDrift = (m: State = {}, over: State = {}) => state({ manifest: { ...MANIFEST, drift_keys: DRIFT, evaluator_drift_keys: EVAL, evaluator_provider: 'local', ...m }, ...over });
  const list = (name: RegExp) => within(screen.getAllByRole('list', { name })[0]).getAllByRole('listitem').map((li) => li.textContent);
  const EVAL_BOX = /ค่าที่รันอยู่ของเครื่องมือวัดต่างจาก manifest/;
  const EVAL_LIST = /ค่าในขอบเขตเครื่องมือวัดที่ต่างไป/;
  const UNCLASSIFIED = /จัดประเภทค่าที่ต่างไปไม่ได้/;
  const LIVE_DRIFT_TITLE = 'การตั้งค่าที่ผู้ให้คะแนนใช้งานอยู่จริงต่างจาก model manifest จึงยังไม่ได้ล็อก';

  it('lists the backend’s evaluator-scope keys in a warning before the form, and calls only the remaining declared drift expected', async () => {
    wire(withDrift());
    render(<EvaluatorLockPage />);
    const form = await formReady();
    const box = screen.getByRole('region', { name: EVAL_BOX });
    expect(within(box).getByRole('heading')).toHaveClass('text-warn');
    expect(box).toHaveTextContent('ผู้ให้คะแนน: local');
    expect(list(EVAL_LIST)).toEqual(EVAL);
    expect(box).toHaveTextContent('แก้ให้ตรงก่อนล็อก');
    expect(box.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const m = screen.getByRole('region', { name: 'Model manifest' });
    expect(m).toHaveTextContent('ค่าในขอบเขตเครื่องมือวัดต่างจาก manifest 3 รายการ ดูด้านล่าง');
    // declared.local.model is the evaluator's, so it is NOT in the expected group.
    expect(list(/ค่าที่ประกาศที่ต่างไป/)).toEqual(['declared.providers.evaluate', 'declared.local-tutor.model']);
    expect(list(/ค่าอื่นที่ต่างไป/)).toEqual(['code.consistency.json_retries', 'code.models.anthropic']);
    const expected = within(m).getByText(/คาดว่าจะต่างขณะ production ใช้ Claude ทุกงาน/);
    expect(expected.parentElement).not.toHaveTextContent('declared.local.model');
    expect(screen.queryByText(UNCLASSIFIED)).not.toBeInTheDocument();
  });

  it('an empty evaluator list: no warning box, the declared keys are expected', async () => {
    wire(withDrift({ evaluator_drift_keys: [], evaluator_provider: undefined }));
    render(<EvaluatorLockPage />);
    await formReady();
    expect(screen.queryByRole('region', { name: EVAL_BOX })).not.toBeInTheDocument();
    expect(list(/ค่าที่ประกาศที่ต่างไป/)).toEqual(['declared.providers.evaluate', 'declared.local-tutor.model', 'declared.local.model']);
  });

  it('no evaluator list from the backend: "could not classify", every key listed as it is, none called expected', async () => {
    wire(withDrift({ evaluator_drift_keys: undefined }));
    render(<EvaluatorLockPage />);
    const form = await formReady();
    const box = screen.getByRole('region', { name: UNCLASSIFIED });
    expect(within(box).getByRole('heading')).toHaveClass('text-warn');
    expect(list(/ค่าที่ต่างไป ยังไม่จัดประเภท/)).toEqual(DRIFT);
    expect(box).toHaveTextContent('จึงไม่ถือว่ารายการใดเป็นเรื่องที่คาดไว้');
    expect(box.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Model manifest' })).toHaveTextContent('ค่าที่รันอยู่ต่างจาก manifest 7 รายการ และจัดประเภทไม่ได้ ดูด้านล่าง');
    expect(screen.queryByText(/คาดว่าจะต่างขณะ production/)).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: /ค่าที่ประกาศที่ต่างไป|ค่าในขอบเขตเครื่องมือวัดที่ต่างไป/ })).not.toBeInTheDocument();
  });

  it('no drift and no list: nothing to classify, nothing shown', async () => {
    render(<EvaluatorLockPage />);
    await formReady();
    expect(screen.queryByText(/จัดประเภทค่าที่ต่างไปไม่ได้|ค่าที่รันอยู่ของเครื่องมือวัดต่างจาก manifest/)).not.toBeInTheDocument();
  });

  it('an evaluator_live_drift blocker (GET, #160) names its keys and replaces the separate warning', async () => {
    wire(withDrift({}, { can_declare: false, blockers: ['evaluator_live_drift'],
      blocker_detail: { evaluator_live_drift: ['code.decoding.evaluate.temperature', 'declared.local.engine'] } }));
    render(<EvaluatorLockPage />);
    await screen.findByText(/ทำไมยังล็อกไม่ได้ \(1\)/);
    const item = document.querySelector('[data-blocker="evaluator_live_drift"]') as HTMLElement;
    expect(item).toHaveTextContent('การตั้งค่าที่ผู้ให้คะแนนใช้งานอยู่จริงต่างจาก model manifest');
    expect(within(item).getByRole('list', { name: EVAL_LIST })).toBeInTheDocument();
    expect(within(item).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['code.decoding.evaluate.temperature', 'declared.local.engine']);
    expect(item).toHaveTextContent('ผู้ให้คะแนนที่ทำงานอยู่ไม่ใช่ค่าที่ manifest ระบุ');
    expect(item).not.toHaveTextContent('ไม่รู้จัก');
    expect(item).not.toHaveTextContent('evaluator_live_drift');
    expect(screen.queryByRole('region', { name: EVAL_BOX })).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  // POST /admin/evaluator-lock re-reads the live manifest and can refuse on drift that appeared after the
  // page loaded (services/model-lock.js evaluatorLiveDrift): a 409 with `keys` and `provider`.
  const LIVE_DRIFT_ERROR = 'ค่าที่ RIMPL ใช้งานอยู่จริงไม่ตรงกับ model manifest ในส่วนของผู้ให้คะแนน 2 รายการ (code.decoding.evaluate.temperature, declared.local.model) จึงยังล็อกไม่ได้ / '
    + 'The live RIMPL configuration differs from the model manifest on 2 evaluator key(s) (code.decoding.evaluate.temperature, declared.local.model), so the instrument scoring now is not the one a lock would record.';
  const LIVE_KEYS = ['code.decoding.evaluate.temperature', 'declared.local.model'];

  it('a POST refused with 409 evaluator_live_drift: its title, the bilingual error, the keys as a list, and the re-read blocker', async () => {
    wire((n) => (n === 1 ? state() : withDrift({}, { can_declare: false, blockers: ['evaluator_live_drift'], blocker_detail: { evaluator_live_drift: LIVE_KEYS } })),
      () => ({ error: LIVE_DRIFT_ERROR, code: 'evaluator_live_drift', keys: LIVE_KEYS, provider: 'local', httpStatus: 409 }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(LIVE_DRIFT_TITLE)).toBeInTheDocument();
    expect(alert).toHaveTextContent(LIVE_DRIFT_ERROR);
    expect(alert).toHaveTextContent('ผู้ให้คะแนน: local');
    const keys = within(alert).getByRole('list', { name: EVAL_LIST });
    expect(within(keys).getAllByRole('listitem').map((li) => li.textContent)).toEqual(LIVE_KEYS);
    expect(alert).not.toHaveTextContent('ล็อกไม่สำเร็จ');
    expect(alert.parentElement).toHaveFocus();
    expect(toast).not.toHaveBeenCalled();
    // The state is re-read: the form closes on the blocker, which lists the same keys.
    await waitFor(() => expect(getCount()).toBe(2));
    await screen.findByText(/ทำไมยังล็อกไม่ได้ \(1\)/);
    const item = document.querySelector('[data-blocker="evaluator_live_drift"]') as HTMLElement;
    expect(within(item).getAllByRole('listitem').map((li) => li.textContent)).toEqual(LIVE_KEYS);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    // The refusal stays on the page above the closed form.
    expect(screen.getByRole('alert')).toHaveTextContent(LIVE_DRIFT_TITLE);
  });

  it('a 409 evaluator_live_drift with no keys and no provider: the title and the error, and no empty list', async () => {
    wire(state(), () => ({ error: LIVE_DRIFT_ERROR, code: 'evaluator_live_drift', keys: [], provider: null, httpStatus: 409 }));
    const first = render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    let alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(LIVE_DRIFT_TITLE);
    expect(within(alert).queryByRole('list')).not.toBeInTheDocument();
    expect(alert).not.toHaveTextContent('ผู้ให้คะแนน:');
    first.unmount();

    wire(state(), () => ({ error: LIVE_DRIFT_ERROR, code: 'evaluator_live_drift', keys: LIVE_KEYS, httpStatus: 409 }));
    render(<EvaluatorLockPage />);
    await formReady();
    fillRequired();
    fireEvent.click(submitBtn());
    alert = await screen.findByRole('alert');
    expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual(LIVE_KEYS);
    expect(alert).not.toHaveTextContent('ผู้ให้คะแนน:');
  });

  it('without a key list on the blocker, it lists the manifest’s evaluator keys; a string detail is shown as written; with neither, only the reason', async () => {
    wire(withDrift({}, { can_declare: false, blockers: ['evaluator_live_drift'] }));
    const first = render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    let item = document.querySelector('[data-blocker="evaluator_live_drift"]') as HTMLElement;
    expect(within(item).getAllByRole('listitem').map((li) => li.textContent)).toEqual(EVAL);
    first.unmount();

    wire(state({ can_declare: false, blockers: ['evaluator_live_drift'], blocker_detail: { evaluator_live_drift: 'temperature 0.7 is live, 0 is frozen' }, manifest: { ok: false } }));
    const second = render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    item = document.querySelector('[data-blocker="evaluator_live_drift"]') as HTMLElement;
    expect(item).toHaveTextContent('temperature 0.7 is live, 0 is frozen');
    second.unmount();

    wire(withDrift({ evaluator_drift_keys: undefined }, { can_declare: false, blockers: ['evaluator_live_drift'] }));
    render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    item = document.querySelector('[data-blocker="evaluator_live_drift"]') as HTMLElement;
    expect(within(item).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('an unknown blocker with a key list renders the list; an empty or odd detail renders nothing extra', async () => {
    wire(state({ can_declare: false, blockers: ['future_a', 'future_b', 'future_c'],
      blocker_detail: { future_a: ['k.one', 'k.two'], future_b: [], future_c: '' } }));
    render(<EvaluatorLockPage />);
    await screen.findByText(BLOCKERS);
    const a = document.querySelector('[data-blocker="future_a"]') as HTMLElement;
    expect(a).toHaveTextContent('เหตุขัดข้องที่หน้านี้ไม่รู้จัก: future_a');
    expect(within(a).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['k.one', 'k.two']);
    for (const b of ['future_b', 'future_c']) {
      const el = document.querySelector(`[data-blocker="${b}"]`) as HTMLElement;
      expect(el.querySelectorAll('li, p')).toHaveLength(1);
    }
  });

  it('classifyDrift splits around the backend’s list, and refuses to classify without one', () => {
    expect(classifyDrift(['declared.a.x', 'code.b', 'code.c'], ['code.c']))
      .toEqual({ classified: true, evaluator: ['code.c'], expected: ['declared.a.x'], other: ['code.b'] });
    expect(classifyDrift(['declared.a.x'], null)).toEqual({ classified: false, all: ['declared.a.x'] });
    expect(classifyDrift(['declared.a.x'], undefined)).toEqual({ classified: false, all: ['declared.a.x'] });
  });
});

// The same screen with <html lang="en">: every interface string is the English side, and only it.
describe('Model Lock — in English', () => {
  beforeAll(() => document.documentElement.setAttribute('lang', 'en'));
  afterAll(() => document.documentElement.removeAttribute('lang'));

  const formReadyEn = () => screen.findByRole('form', { name: /Declare what the system cannot read for itself/ });
  const submitEn = () => screen.getByRole('button', { name: /Freeze it|Replace the lock|Saving/ });
  const fillRequiredEn = () => {
    type(/Weights SHA-256/, DIGEST);
    type(/System prompt version/, 'sys-v3');
  };
  const item = (b: string) => document.querySelector(`[data-blocker="${b}"]`) as HTMLElement;

  it('loading', () => {
    apiFetch.mockReset();
    apiFetch.mockReturnValue(new Promise(() => {}));
    render(<EvaluatorLockPage />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the lock state…');
  });

  it('a load error says what failed, that unreadable is not unlocked, and Retry re-reads it', async () => {
    wire((n) => (n === 1 ? { error: 'The evaluator lock state could not be read.', code: 'lock_state_unreadable', httpStatus: 503 } : state()));
    render(<EvaluatorLockPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The lock state could not be read');
    expect(alert).toHaveTextContent('Nothing is shown as locked or unlocked until the state can be read: unreadable is not unlocked.');
    expect(document.body.textContent).not.toMatch(THAI);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await formReadyEn();
    expect(getCount()).toBe(2);
  });

  it('a rejected request is a network error', async () => {
    apiFetch.mockReset();
    apiFetch.mockRejectedValue(new Error('boom'));
    render(<EvaluatorLockPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This page could not be loaded');
    expect(alert).toHaveTextContent('Network error.');
  });

  it('blockers: the form is closed, each reason in English, an unknown one by its key, and no Thai', async () => {
    wire(state({ can_declare: false, blockers: ['gate_not_passed', 'candidate_not_evaluator', 'future_blocker'],
      candidate: { ...CANDIDATE, provider: 'local-tutor' },
      gate: { ...GATE, state: 'insufficient', icc: 0.7, lower: 0.41, upper: 0.88, n: 8, why: 'the interval spans 0.75 — more pairs are needed to decide', groups: [] } }));
    render(<EvaluatorLockPage />);
    expect(await screen.findByRole('heading', { name: 'Why the lock cannot be declared yet (3)' })).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.getByText(/The form opens once none of the reasons above remains/)).toBeInTheDocument();
    expect(item('gate_not_passed')).toHaveTextContent('The candidate has not cleared the decisive threshold against the human auditors.');
    expect(item('gate_not_passed')).toHaveTextContent('Not yet decidable: the interval spans 0.75, so more pairs are needed to decide (ICC 0.700, 95% CI [0.410, 0.880], n = 8)');
    expect(item('candidate_not_evaluator')).toHaveTextContent('Candidate provider: local-tutor');
    expect(item('candidate_not_evaluator')).toHaveTextContent('can never be the evaluator (CCME R3)');
    expect(item('future_blocker')).toHaveTextContent('A reason this screen does not know: future_blocker');
    expect(document.body.textContent).not.toMatch(THAI);
  });

  it('the open form: heading, labels, required and optional markers, the submit hint and button, and no Thai', async () => {
    render(<EvaluatorLockPage />);
    await formReadyEn();
    for (const l of [/Weights SHA-256/, /Inference engine/, /System prompt version/, /Evaluator prompt version/, /PIS-7 rubric version/]) {
      expect(field(l)).toBeRequired();
      expect(field(l).closest('div')!.querySelector('label')).toHaveTextContent('(required)');
    }
    expect(field(/Quantization/).closest('div')).toHaveTextContent('(optional)');
    for (const l of [/Temperature/, /Top-p/, /Max tokens/, /^Seed/, /^Note/, /Name 1/, /Value 1/, /No seed is set/]) {
      expect(screen.getByLabelText(l)).toBeInTheDocument();
    }
    expect(screen.getAllByText('from manifest')).toHaveLength(5);
    expect(submitEn()).toHaveTextContent('Freeze it');
    expect(submitEn()).toBeDisabled();
    expect(screen.getByText(/still missing or invalid/))
      .toHaveTextContent('2 field(s) still missing or invalid: Weights SHA-256, System prompt version.');
    expect(document.body.textContent).not.toMatch(THAI);
    fillRequiredEn();
    expect(submitEn()).toBeEnabled();
    expect(screen.getByText('Ready. The server re-checks the verdict and the manifest before it writes anything.')).toBeInTheDocument();
  });

  it('the lock banner, and replacing the lock needs the typed phrase', async () => {
    wire(state({ locked_at: T, current: RECORD, in_force: true }));
    render(<EvaluatorLockPage />);
    const banner = await screen.findByRole('region', { name: /Locked since/ });
    expect(banner).toHaveTextContent(`Locked since ${new Date(T).toLocaleString('en-GB')}`);
    expect(banner).toHaveTextContent('Provider');
    expect(banner).toHaveTextContent('temperature 0 · top_p 1 · max_tokens 1500 · seed none');
    expect(banner).toHaveTextContent('Changing this after the freeze means stopping scoring');
    expect(submitEn()).toHaveTextContent('Replace the lock');
    expect(document.querySelector('label[for="lock-relock-confirm"]')).toHaveTextContent(`Type ${PHRASE} to confirm`);
    expect(screen.getByLabelText(/Type .* to confirm/)).toHaveAttribute('autocomplete', 'off');
  });

  it('a lock taken before manifest binding, and a legacy hand-set lock, say what the English adds', async () => {
    wire(state({ locked_at: T, current: { ...RECORD, evaluator_sha256: null, manifest_sha256: null }, in_force: true }));
    const first = render(<EvaluatorLockPage />);
    const banner = await screen.findByRole('region', { name: /Locked since/ });
    expect(banner).toHaveTextContent('This lock was taken before it could be bound to the model manifest');
    first.unmount();

    wire(state({ locked_at: T, current: null, in_force: false }));
    render(<EvaluatorLockPage />);
    const box = (await screen.findByText('Locked, with no record behind it')).closest('[role="status"]') as HTMLElement;
    expect(box).toHaveTextContent('retired quick-lock switch or by hand');
    expect(box).toHaveTextContent('no weights digest, no agreement verdict, no manifest');
  });

  it('a successful submit: "Locked at …" stays on the page and the toast says the configuration is frozen', async () => {
    wire((n) => (n === 1 ? state() : state({ locked_at: T, current: RECORD, in_force: true })));
    render(<EvaluatorLockPage />);
    await formReadyEn();
    fillRequiredEn();
    fireEvent.click(submitEn());
    expect(await screen.findByText(`Locked at ${new Date(T).toLocaleString('en-GB')}`)).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith('Configuration frozen.', 'success');
    expect(await screen.findByRole('heading', { name: /Locked since/ })).toBeInTheDocument();
  });

  it('an unknown outcome is never "not applied"', async () => {
    wire(state(), () => ({ error: 'The server did not respond.', httpStatus: 502, unreadableBody: true }));
    render(<EvaluatorLockPage />);
    await formReadyEn();
    fillRequiredEn();
    fireEvent.click(submitEn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Outcome unknown');
    expect(alert).toHaveTextContent('the lock may or may not have been written');
    expect(alert).toHaveTextContent('The answer was not the server’s JSON (HTTP 502)');
    expect(await within(alert).findByText(/A fresh read shows no new lock yet/)).toHaveTextContent('Wait a minute and reload this page before sending again.');
    expect(alert).not.toHaveTextContent(/was not applied|Not locked/);
    expect(document.body.textContent).not.toMatch(THAI);
  });
});
