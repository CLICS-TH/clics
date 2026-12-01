// AiProviderPanel chooses which model serves each AI purpose. What has to be RIGHT here: every choice
// the backend offers is rendered (chat and discuss offer THREE since the on-prem tutor, the rest two),
// the selected radio is the one the API reports and moves only when a PATCH echoes the new value back,
// the evaluator never changes without the typed phrase, and a locked evaluator cannot be clicked at
// all. The response shape mirrors readAiProviders() in backend/src/routes/superadmin.js.
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';

const apiFetch = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { AiProviderPanel } from '@/components/AiProviderPanel';

const CHOICES = {
  chat: ['anthropic', 'local', 'local-tutor'],
  evaluate: ['anthropic', 'local'],
  criteria: ['anthropic', 'local'],
  discuss: ['anthropic', 'local', 'local-tutor'],
  embed: ['openai', 'local'],
};
const PROVIDERS = { chat: 'anthropic', evaluate: 'anthropic', criteria: 'anthropic', discuss: 'anthropic', embed: 'openai' };
const PHRASES = { change_evaluator: 'CHANGE EVALUATOR', unlock_evaluator: 'UNLOCK EVALUATOR', switch_unfit: 'SWITCH ANYWAY', replace_lock: 'REPLACE THE LOCK' };
type Lock = { locked: boolean; record: 'found' | 'none' | 'migration_pending' | 'unreadable' | null; manifest_bound: boolean | null };
type Shape = { providers: typeof PROVIDERS; choices: Record<string, string[]>; evaluator_locked_at: string | null; evaluator_lock?: Lock; confirm_phrases: typeof PHRASES };
const shape = (over: Partial<Shape> = {}): Shape => ({ providers: { ...PROVIDERS }, choices: CHOICES, evaluator_locked_at: null, confirm_phrases: PHRASES, ...over });

// GET answers with `get`; a PATCH answers with `patch(body)` (default: echo the change, as the backend does).
function wire(get: unknown = shape(), patch?: (b: Record<string, unknown>) => unknown) {
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, opts?: RequestInit) => {
    if (path !== '/admin/ai-providers') return Promise.resolve({ error: `unexpected ${path}` });
    if (opts?.method !== 'PATCH') return Promise.resolve(get);
    const body = JSON.parse(String(opts.body));
    if (patch) return Promise.resolve(patch(body));
    const s = shape();
    if (body.purpose) (s.providers as Record<string, string>)[body.purpose] = body.provider;
    return Promise.resolve(s);
  });
}
// A purpose's radiogroup, by the purpose's name in Thai (the default language): ai.provider.radiogroup.
const group = (purpose: string) => screen.getByRole('radiogroup', { name: `ผู้ให้บริการของ${purpose}` });
const radios = (purpose: string) => within(group(purpose)).getAllByRole('radio');
const checked = (purpose: string) => within(group(purpose)).getByRole('radio', { checked: true });
const patches = () => apiFetch.mock.calls.filter(([, o]) => o?.method === 'PATCH').map(([, o]) => JSON.parse(o.body));
const loaded = () => screen.findByRole('radiogroup', { name: 'ผู้ให้บริการของบทสนทนากับแพทย์' });

beforeEach(() => wire());

// A Thai phrase followed by " / " and an English word: the stacked pair a one-language screen never shows.
const STACKED = /[\u0E00-\u0E7F][^/]* \/ [^/\u0E00-\u0E7F]*[A-Za-z]{3,}/;

describe('AiProviderPanel — choices', () => {
  it('shows a skeleton, then every choice the API offers: three for chat and discuss, two elsewhere', async () => {
    const { container } = render(<AiProviderPanel />);
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
    await loaded();
    expect(radios('บทสนทนากับแพทย์')).toHaveLength(3);
    expect(radios('ผู้ช่วยสอบเทียบผู้ตรวจ')).toHaveLength(3);
    expect(radios('ตัวคัดกรอง C1–C6')).toHaveLength(2);
    expect(radios('ผู้ให้คะแนน PIS-7')).toHaveLength(2);
    expect(radios('ค้นคืนเอกสารอ้างอิง (RAG)')).toHaveLength(2);
    // The tutor is offered where the backend offers it, and nowhere else.
    expect(within(group('บทสนทนากับแพทย์')).getByRole('radio', { name: /โมเดลผู้สอนในองค์กร.*on-premise tutor/ })).toBeInTheDocument();
    expect(within(group('ผู้ช่วยสอบเทียบผู้ตรวจ')).getByRole('radio', { name: /on-premise tutor/ })).toBeInTheDocument();
    expect(within(group('ผู้ให้คะแนน PIS-7')).queryByRole('radio', { name: /tutor/ })).not.toBeInTheDocument();
    expect(within(group('ตัวคัดกรอง C1–C6')).queryByRole('radio', { name: /tutor/ })).not.toBeInTheDocument();
  });

  it('labels each option with WHERE the data goes, as its own text (not only a tooltip)', async () => {
    render(<AiProviderPanel />);
    await loaded();
    const tutor = within(group('บทสนทนากับแพทย์')).getByRole('radio', { name: /on-premise tutor/ });
    expect(within(tutor).getByText('โมเดลผู้สอนในองค์กร')).toBeInTheDocument();
    expect(within(tutor).getByText('on-premise tutor')).toBeInTheDocument();
    expect(tutor).toHaveAttribute('title', 'โมเดลผู้สอนในองค์กร — on-premise tutor');
    expect(checked('บทสนทนากับแพทย์')).toHaveAccessibleName(/Claude/);
    expect(checked('ค้นคืนเอกสารอ้างอิง (RAG)')).toHaveAccessibleName(/OpenAI/);
  });

  it('marks the provider the API reports as selected, including the tutor', async () => {
    wire(shape({ providers: { ...PROVIDERS, discuss: 'local-tutor' } }));
    render(<AiProviderPanel />);
    await loaded();
    expect(checked('ผู้ช่วยสอบเทียบผู้ตรวจ')).toHaveAccessibleName(/on-premise tutor/);
    expect(radios('ผู้ช่วยสอบเทียบผู้ตรวจ').filter(r => r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
  });

  it('renders a provider it has no copy for by its key rather than dropping it', async () => {
    wire(shape({ choices: { ...CHOICES, criteria: ['anthropic', 'mystery'] } }));
    render(<AiProviderPanel />);
    await loaded();
    const m = within(group('ตัวคัดกรอง C1–C6')).getByRole('radio', { name: /mystery/ });
    expect(m).toHaveAttribute('title', 'mystery — mystery');
  });

  // jsdom cannot measure a layout, so this pins the classes that the browser measurement depends on.
  // With three choices, a `shrink-0` group pushed the options 300–370px past the card on 320–390px
  // phones and squeezed the description beside it to ~30px at 768px. A wrapping group of nowrap
  // labels measured clean at 320/375/390/768/1280, light and dark.
  it('lets the options wrap instead of overflowing, and never splits a label', async () => {
    render(<AiProviderPanel />);
    await loaded();
    const g = group('บทสนทนากับแพทย์');
    expect(g).toHaveClass('flex-wrap');
    expect(g).not.toHaveClass('shrink-0');
    expect(g).not.toHaveClass('overflow-hidden');   // it clipped the focus outline
    for (const r of radios('บทสนทนากับแพทย์')) {
      r.querySelectorAll('span').forEach(s => expect(s).toHaveClass('whitespace-nowrap'));
    }
  });

  it('every option is a real button, so it is reachable by Tab and activates on Enter/Space', async () => {
    render(<AiProviderPanel />);
    await loaded();
    for (const r of radios('บทสนทนากับแพทย์')) {
      expect(r.tagName).toBe('BUTTON');
      expect(r).not.toHaveAttribute('tabindex', '-1');
      expect(r).toBeEnabled();
    }
  });
});

describe('AiProviderPanel — operational switches', () => {
  it('switches chat to the tutor with one PATCH and moves the selection only once the API echoes it', async () => {
    let release: (v: unknown) => void = () => {};
    wire(shape(), (b) => new Promise(res => { release = () => res({ ...shape(), providers: { ...PROVIDERS, chat: b.provider as string } }); }));
    render(<AiProviderPanel />);
    await loaded();
    const tutor = within(group('บทสนทนากับแพทย์')).getByRole('radio', { name: /on-premise tutor/ });
    tutor.focus();
    fireEvent.click(tutor);
    expect(patches()).toEqual([{ purpose: 'chat', provider: 'local-tutor' }]);
    // In flight: this purpose's options are aria-disabled, NOT disabled — a disabled button blurs, and
    // a keyboard user would land back on <body>. The old choice is still the selected one.
    radios('บทสนทนากับแพทย์').forEach(r => { expect(r).toHaveAttribute('aria-disabled', 'true'); expect(r).toBeEnabled(); });
    expect(tutor).toHaveFocus();
    expect(radios('ตัวคัดกรอง C1–C6')[0]).not.toHaveAttribute('aria-disabled');
    expect(checked('บทสนทนากับแพทย์')).toHaveAccessibleName(/Claude/);
    // A second press while the first save is in flight sends nothing.
    fireEvent.click(within(group('บทสนทนากับแพทย์')).getByRole('radio', { name: /DGX/ }));
    expect(patches()).toHaveLength(1);
    release(null);
    await waitFor(() => expect(checked('บทสนทนากับแพทย์')).toHaveAccessibleName(/on-premise tutor/));
  });

  it('does nothing when the already-selected option is pressed', async () => {
    render(<AiProviderPanel />);
    await loaded();
    fireEvent.click(checked('บทสนทนากับแพทย์'));
    expect(patches()).toEqual([]);
  });

  it('keeps the old selection and shows the API error when a switch is refused', async () => {
    wire(shape(), () => ({ error: '"local-tutor" cannot serve criteria.', code: 'invalid_provider' }));
    render(<AiProviderPanel />);
    await loaded();
    fireEvent.click(within(group('ผู้ช่วยสอบเทียบผู้ตรวจ')).getByRole('radio', { name: /on-premise tutor/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot serve criteria');
    expect(checked('ผู้ช่วยสอบเทียบผู้ตรวจ')).toHaveAccessibleName(/Claude/);
  });

  it('falls back to a generic message when a failed save carries no error text', async () => {
    wire(shape(), () => undefined);
    render(<AiProviderPanel />);
    await loaded();
    fireEvent.click(within(group('บทสนทนากับแพทย์')).getByRole('radio', { name: /DGX/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('บันทึกไม่สำเร็จ');
  });
});

describe('AiProviderPanel — loading failures', () => {
  it('shows the API error instead of an endless skeleton', async () => {
    wire({ error: 'superadmin only' });
    render(<AiProviderPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('superadmin only');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('shows a generic message when the load resolves to nothing (a 401 resolves to undefined)', async () => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue(undefined);   // not wire(undefined): that would take the default fixture
    render(<AiProviderPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('โหลดค่าไม่สำเร็จ');
  });

  it('shows the generic message if the request itself rejects', async () => {
    apiFetch.mockReset();
    apiFetch.mockRejectedValue(new Error('boom'));
    render(<AiProviderPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('โหลดค่าไม่สำเร็จ');
  });
});

describe('AiProviderPanel — the evaluator', () => {
  it('asks for the typed phrase before changing the evaluator, and sends it with the change', async () => {
    render(<AiProviderPanel />);
    await loaded();
    fireEvent.click(within(group('ผู้ให้คะแนน PIS-7')).getByRole('radio', { name: /DGX/ }));
    expect(patches()).toEqual([]);
    expect(screen.getByText('เปลี่ยนผู้ให้คะแนน PIS-7 เป็น DGX ในองค์กร?')).toBeInTheDocument();
    // One language at a time (#551): no "ไทย / English" pair anywhere in the panel or the confirmation.
    expect(document.body.textContent).not.toMatch(STACKED);
    const confirm = screen.getByRole('button', { name: 'ยืนยัน' });
    expect(confirm).toBeDisabled();
    const input = screen.getByLabelText('พิมพ์ CHANGE EVALUATOR เพื่อยืนยัน');
    fireEvent.change(input, { target: { value: 'change evaluator' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(input, { target: { value: 'CHANGE EVALUATOR' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(checked('ผู้ให้คะแนน PIS-7')).toHaveAccessibleName(/DGX/));
    expect(patches()).toEqual([{ purpose: 'evaluate', provider: 'local', confirm: 'CHANGE EVALUATOR' }]);
    expect(screen.queryByLabelText(/เพื่อยืนยัน/)).not.toBeInTheDocument();
  });

  it('names an unknown evaluator provider by its key in the confirmation', async () => {
    wire(shape({ choices: { ...CHOICES, evaluate: ['anthropic', 'mystery'] } }));
    render(<AiProviderPanel />);
    await loaded();
    fireEvent.click(within(group('ผู้ให้คะแนน PIS-7')).getByRole('radio', { name: /mystery/ }));
    expect(screen.getByText('เปลี่ยนผู้ให้คะแนน PIS-7 เป็น mystery?')).toBeInTheDocument();
  });

  it('Cancel drops the pending change without a PATCH', async () => {
    render(<AiProviderPanel />);
    await loaded();
    fireEvent.click(within(group('ผู้ให้คะแนน PIS-7')).getByRole('radio', { name: /DGX/ }));
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(screen.queryByLabelText(/เพื่อยืนยัน/)).not.toBeInTheDocument();
    expect(patches()).toEqual([]);
    expect(checked('ผู้ให้คะแนน PIS-7')).toHaveAccessibleName(/Claude/);
  });

  // Locking moved to the Model Lock declaration (POST /admin/evaluator-lock): the backend answers
  // PATCH { evaluator_locked: true } with 409 use_model_lock, so the panel must never send it.
  it('offers locking only as a link to Model Lock, and sends no PATCH', async () => {
    render(<AiProviderPanel />);
    await loaded();
    const link = screen.getByRole('link', { name: /ล็อกผู้ให้คะแนน/ });
    expect(link).toHaveAttribute('href', '/admin/evaluator-lock');
    // Styled itself, not a Button nested inside an <a>.
    expect(link.querySelector('button')).toBeNull();
    expect(link.closest('button')).toBeNull();
    expect(screen.queryByRole('button', { name: /ล็อกผู้ให้คะแนน/ })).not.toBeInTheDocument();
    // jsdom cannot navigate; stop the default so the click exercises only the panel's own handlers.
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(patches()).toEqual([]);
    expect(screen.getByText(/เปิดหน้า Model Lock/)).toBeInTheDocument();
  });

  // jsdom cannot measure, so this pins what the browser measurement depends on. The label is one nowrap
  // line in the reader's language (#551; it used to stack Thai over English), and the link is capped at
  // its container so it never outgrows the card.
  it('the lock link is one nowrap line in the reader\'s language and never outgrows its card', async () => {
    render(<AiProviderPanel />);
    await loaded();
    const link = screen.getByRole('link', { name: /ล็อกผู้ให้คะแนน/ });
    expect(link).toHaveClass('max-w-full');
    expect(link).not.toHaveClass('whitespace-nowrap');
    const lines = [...link.querySelectorAll('span')];
    expect(lines.map((l) => l.textContent)).toEqual(['ล็อกผู้ให้คะแนน']);
    lines.forEach((l) => expect(l).toHaveClass('min-w-0', 'whitespace-nowrap'));
  });

  it('a lock with a manifest-bound record shows no binding warning', async () => {
    wire(shape({ evaluator_locked_at: '2026-10-14T03:00:00Z', evaluator_lock: { locked: true, record: 'found', manifest_bound: true } }));
    render(<AiProviderPanel />);
    await loaded();
    expect(screen.queryByText(/ไม่ได้ผูกกับ model manifest/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /ล็อกผู้ให้คะแนน/ })).not.toBeInTheDocument();
  });

  it.each([
    ['none', /ล็อกไว้ด้วยปุ่มเดิมหรือด้วยมือ/],
    ['found', /ทำก่อนผูกกับ model manifest/],
    ['migration_pending', /ยังไม่ได้ migrate จึงยังผูกกับ manifest ไม่ได้/],
    ['unreadable', /จึงบอกไม่ได้ว่าผูกกับ manifest หรือไม่/],
    [null, /จึงบอกไม่ได้ว่าผูกกับ manifest หรือไม่/],
  ] as const)('a lock not bound to the manifest (record %s) says why, and links to Model Lock', async (record, why) => {
    wire(shape({ evaluator_locked_at: '2026-10-14T03:00:00Z', evaluator_lock: { locked: true, record, manifest_bound: false } }));
    render(<AiProviderPanel />);
    await loaded();
    const warning = screen.getByText('ไม่ได้ผูกกับ model manifest').closest('[role="status"]') as HTMLElement;
    expect(warning).toBeInTheDocument();
    expect(within(warning).getByText(why)).toBeInTheDocument();
    expect(within(warning).getByRole('link', { name: 'แทนที่ที่หน้า Model Lock' })).toHaveAttribute('href', '/admin/evaluator-lock');
    // Unlock is still there, unchanged.
    expect(screen.getByRole('button', { name: 'ปลดล็อก…' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(STACKED);
  });

  it('says nothing about binding when the backend predates it, or when unlocked', async () => {
    wire(shape({ evaluator_locked_at: '2026-10-14T03:00:00Z' }));
    const first = render(<AiProviderPanel />);
    await loaded();
    expect(screen.queryByText(/ไม่ได้ผูกกับ model manifest/)).not.toBeInTheDocument();
    first.unmount();

    wire(shape({ evaluator_lock: { locked: false, record: null, manifest_bound: null } }));
    render(<AiProviderPanel />);
    await loaded();
    expect(screen.queryByText(/ไม่ได้ผูกกับ model manifest/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /ล็อกผู้ให้คะแนน/ })).toBeInTheDocument();
  });

  it('once locked, the evaluator options are disabled and unlocking needs its own phrase', async () => {
    wire(shape({ evaluator_locked_at: '2026-10-14T03:00:00Z' }),
      () => shape());
    render(<AiProviderPanel />);
    await loaded();
    radios('ผู้ให้คะแนน PIS-7').forEach(r => expect(r).toBeDisabled());
    // Locking the evaluator does not freeze the operational purposes.
    radios('บทสนทนากับแพทย์').forEach(r => expect(r).toBeEnabled());
    fireEvent.click(radios('ผู้ให้คะแนน PIS-7')[1]);
    expect(screen.queryByLabelText(/เพื่อยืนยัน/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'ปลดล็อก…' }));
    expect(screen.getByText('ปลดล็อกผู้ให้คะแนน PIS-7?')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('พิมพ์ UNLOCK EVALUATOR เพื่อยืนยัน'), { target: { value: 'UNLOCK EVALUATOR' } });
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยัน' }));
    await waitFor(() => expect(radios('ผู้ให้คะแนน PIS-7')[1]).toBeEnabled());
    expect(patches()).toEqual([{ evaluator_locked: false, confirm: 'UNLOCK EVALUATOR' }]);
  });
});

describe('AiProviderPanel — in English', () => {
  beforeAll(() => document.documentElement.setAttribute('lang', 'en'));
  afterAll(() => document.documentElement.removeAttribute('lang'));
  const enGroup = (purpose: string) => screen.getByRole('radiogroup', { name: `${purpose} provider` });

  it('names every purpose, option and control in English, with no Thai on screen', async () => {
    render(<AiProviderPanel />);
    await screen.findByRole('radiogroup', { name: 'Physician chat provider' });
    expect(screen.getByRole('heading', { name: 'AI provider' })).toBeInTheDocument();
    expect(screen.getByText('Operational purposes')).toBeInTheDocument();
    expect(screen.getByText('Measuring instrument')).toBeInTheDocument();
    expect(within(enGroup('Physician chat')).getAllByRole('radio')).toHaveLength(3);
    expect(within(enGroup('Auditor calibration tutor')).getAllByRole('radio')).toHaveLength(3);
    expect(within(enGroup('C1–C6 screening')).getAllByRole('radio')).toHaveLength(2);
    expect(within(enGroup('PIS-7 evaluator')).getAllByRole('radio')).toHaveLength(2);
    expect(within(enGroup('Reference retrieval (RAG)')).getAllByRole('radio')).toHaveLength(2);
    const tutor = within(enGroup('Physician chat')).getByRole('radio', { name: /On-prem tutor model.*on-premise tutor/ });
    expect(tutor).toHaveAttribute('title', 'On-prem tutor model — on-premise tutor');
    expect(within(enGroup('Physician chat')).getByRole('radio', { checked: true })).toHaveAccessibleName(/Claude.*cloud/);
    const link = screen.getByRole('link', { name: 'Lock the evaluator' });
    expect(link).toHaveAttribute('href', '/admin/evaluator-lock');
    expect(screen.getByText(/Opens Model Lock/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/[\u0E00-\u0E7F]/);

    fireEvent.click(within(enGroup('PIS-7 evaluator')).getByRole('radio', { name: /On-prem DGX/ }));
    expect(screen.getByText('Change the PIS-7 evaluator to On-prem DGX?')).toBeInTheDocument();
    expect(screen.getByLabelText('Type CHANGE EVALUATOR to confirm')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/[\u0E00-\u0E7F]/);
  });

  it.each([
    ['none', /retired quick-lock switch or by hand/],
    ['found', /declared before locks were bound/],
    ['migration_pending', /has not been migrated yet/],
    ['unreadable', /could not be read, so whether it is bound to the manifest is unknown/],
    [null, /could not be read, so whether it is bound to the manifest is unknown/],
  ] as const)('a locked evaluator not bound to the manifest (record %s) is explained in English', async (record, why) => {
    wire(shape({ evaluator_locked_at: '2026-10-14T03:00:00Z', evaluator_lock: { locked: true, record, manifest_bound: false } }));
    render(<AiProviderPanel />);
    await screen.findByRole('radiogroup', { name: 'Physician chat provider' });
    expect(screen.getByText('🔒 locked')).toBeInTheDocument();
    expect(screen.getByText(/Locked since/)).toHaveTextContent(/swapping it mid-cohort would confound the outcome with the instrument/);
    const warning = screen.getByText('Not bound to the model manifest').closest('[role="status"]') as HTMLElement;
    expect(within(warning).getByText(why)).toBeInTheDocument();
    expect(within(warning).getByRole('link', { name: 'Replace it on Model Lock' })).toHaveAttribute('href', '/admin/evaluator-lock');
    expect(screen.getByRole('button', { name: 'Unlock…' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/[\u0E00-\u0E7F]/);
  });

  it('falls back to English generic messages when a load or a save carries no error text', async () => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue(undefined);
    const first = render(<AiProviderPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load provider settings.');
    first.unmount();

    wire(shape(), () => undefined);
    render(<AiProviderPanel />);
    fireEvent.click(within(await screen.findByRole('radiogroup', { name: 'Physician chat provider' })).getByRole('radio', { name: /On-prem DGX/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save.');
  });
});
