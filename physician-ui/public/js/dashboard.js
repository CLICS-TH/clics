// The start screen (/dashboard): a greeting, one box for the chief complaint, and three sentence frames.
// Sending creates the PLE and opens its chat. The history, the folders and the account controls live in the
// sidebar shell (js/shell.js).
const user = auth.guardRole('physician'); // throws (and heals storage) when the session is unusable
const MAX_COMPLAINT = 500;                // backend CreateCleSchema: chief_complaint 1..500
const BLANK = '___';                      // the blank in a sentence frame (dashboard.html .start-chip)

const box = document.getElementById('complaint');
const sendBtn = document.getElementById('startBtn');
const countEl = document.getElementById('startCount');
const errEl = document.getElementById('startError');
const pilotBlock = document.getElementById('pilotBlock');

const { bi, REFUSAL_COPY, readRefusal } = window.portalCopy;   // js/portal-copy.js
const lang = window.clicsLang;                                   // js/lang.js

// The greeting: the page's word, then the shown name (js/shell.js shownName): the display name the physician
// chose, else the registered name in the reader's language. Stored data, never translated. It follows a saved
// profile (`clics:profile`), the /auth/me answer and a switch of language, without a reload.
const greeting = document.getElementById('greeting');
greeting.innerHTML = bi('สวัสดี, ', 'Hello, ');
const greetingName = document.createElement('span');
greetingName.setAttribute('data-content', '');
greeting.append(greetingName);
// Without the shell (js/shell.js failed to load), the registered name the session holds, as before #564.
const shell = window.clicsShell;
function greet() {
  greetingName.textContent = shell ? shell.shownName(shell.user())
    : lang.pick(user.full_name_th || user.full_name_en || '', user.full_name_en || user.full_name_th || '');
}
greet();
if (shell) shell.me.then(greet);
window.addEventListener('clics:profile', greet);
window.addEventListener('clics:langchange', greet);

// ---- Informed consent (human-subjects study): no PLE can be created until it is saved ----
// The wording below is the approved text, each line marked with its id in physician-ui/protected-text.json
// (the list `portal-language/protected-text` reads the dialog against). Its sizes live in css/shell.css
// (.consent-card).
const consentLine = (id, th, en) => `<span data-lang="th" data-protected="consent/${id}">${th}</span><span data-lang="en" data-protected="consent/${id}">${en}</span>`;
let consentOverlay = null;
function openConsent() {
  if (consentOverlay) return;
  const prevFocus = document.activeElement;
  const ov = consentOverlay = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <div class="modal-card consent-card" role="dialog" aria-modal="true" aria-labelledby="consentTitle">
      <p class="eyebrow">${consentLine('eyebrow', 'ยินดีต้อนรับสู่โครงการนำร่อง', 'Welcome')}</p>
      <h2 id="consentTitle">${consentLine('title', 'ก่อนเริ่ม มีสามเรื่องที่อยากให้มั่นใจ', 'Three things, before you begin')}</h2>
      <div class="consent-points">
        <div class="consent-point">${icon('shield', 22)}<div><b>${consentLine('point-1-head', 'ใช้เฉพาะเคสที่ไม่ระบุตัวตน', 'Use de-identified cases only')}</b><p>${consentLine('point-1-body', 'ไม่ต้องใส่ชื่อหรือรหัสผู้ป่วย — ระบบเก็บเฉพาะการให้เหตุผลของคุณ', 'No patient names or IDs — we keep only your reasoning.')}</p></div></div>
        <div class="consent-point">${icon('hourglass', 22)}<div><b>${consentLine('point-2-head', 'คะแนนระยะนี้เป็นการทดลอง', 'Scores are provisional for now')}</b><p>${consentLine('point-2-body', 'ยังไม่นับเป็นหน่วยกิต CME — ระยะนี้คือการปรับเทียบเครื่องมือ', 'Not yet CME credit — this phase calibrates the instrument.')}</p></div></div>
        <div class="consent-point">${icon('checkCircle', 22)}<div><b>${consentLine('point-3-head', 'บันทึกและตรวจโดย AI และผู้ตรวจประเมิน', 'Recorded &amp; reviewed by AI + auditors')}</b><p>${consentLine('point-3-body', 'เพื่อตรวจสอบความเที่ยงตรงและเป็นธรรมของการให้คะแนน', 'To validate that scoring is accurate and fair.')}</p></div></div>
      </div>
      <div id="consentChecks" class="consent-checks">
        <label class="consent-chk"><input type="checkbox" data-k="voluntary">${consentLine('check-voluntary', 'เข้าร่วมโดยสมัครใจ ถอนตัวได้ทุกเมื่อ', 'I take part voluntarily and may withdraw anytime.')}</label>
        <label class="consent-chk"><input type="checkbox" data-k="no_patient_data">${consentLine('check-no_patient_data', 'จะไม่กรอกข้อมูลที่ระบุตัวผู้ป่วย', 'I will not enter patient-identifiable data.')}</label>
        <label class="consent-chk"><input type="checkbox" data-k="research_only">${consentLine('check-research_only', 'เข้าใจว่าคะแนนเป็นข้อมูลวิจัย ไม่ใช้ตัดสินใบอนุญาต', 'Scores are research data, not used for licensure.')}</label>
        <label class="consent-chk"><input type="checkbox" data-k="ai_expert_review">${consentLine('check-ai_expert_review', 'ยินยอมให้ AI และผู้เชี่ยวชาญประเมินแบบไม่ระบุตัวตน', 'I consent to de-identified AI + expert evaluation.')}</label>
      </div>
      <p id="consentErr" class="error-msg" style="display:none;"></p>
      <button id="consentBtn" class="btn btn-primary" disabled>${consentLine('button', 'ยอมรับและเริ่มใช้งาน', "I consent — let's begin")}</button>
    </div>`;
  document.body.appendChild(ov);
  const btn = ov.querySelector('#consentBtn');
  const consentLabel = btn.innerHTML;
  // The button enables only when every required acknowledgement (Appendix 03) is ticked.
  const checks = [...ov.querySelectorAll('#consentChecks input[type=checkbox]')];
  const allChecked = () => checks.every(c => c.checked);
  checks.forEach(c => c.addEventListener('change', () => { btn.disabled = !allChecked(); }));
  // Tab stays inside the dialog; there is no Escape: the study needs an answer before a PLE starts.
  ov.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const stops = [...checks, btn].filter(el => !el.disabled);
    const i = stops.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); stops[stops.length - 1].focus(); }
    else if (!e.shiftKey && (i === -1 || i === stops.length - 1)) { e.preventDefault(); stops[0].focus(); }
  });
  ov.close = () => {
    ov.remove();
    consentOverlay = null;
    (prevFocus && document.contains(prevFocus) && prevFocus !== document.body ? prevFocus : box).focus();
  };
  btn.addEventListener('click', async () => {
    if (!allChecked()) return;
    btn.disabled = true; btn.innerHTML = bi('กำลังบันทึก…', 'Saving…');
    const checkboxes = Object.fromEntries(checks.map(c => [c.dataset.k, c.checked]));
    const r = await api.consent({ context: 'physician', version: 'physician-v1', checkboxes });
    if (r?.ok) {
      user.consented_at = r.consented_at;
      try { localStorage.setItem('clics_user', JSON.stringify({ ...auth.getUser(), consented_at: r.consented_at })); } catch {}
      showError(null);
      ov.close();
    } else {
      // A pair: the line js/api.js holds for the answer, else this page's own.
      const e = ov.querySelector('#consentErr');
      window.serverCopy.into(e, r, { th: 'บันทึกไม่สำเร็จ ลองใหม่', en: 'Could not save. Please try again.' });
      e.style.display = 'block';
      btn.disabled = false; btn.innerHTML = consentLabel;
    }
  });
  checks[0].focus();
}
if (!user.consented_at) openConsent();
// The cached user can be stale either way (consent given on another device, or withdrawn by the study team):
// /auth/me decides once it answers. An answer without the field decides nothing.
window.clicsShell.me.then((u) => {
  if (!u || !('consented_at' in u)) return;
  user.consented_at = u.consented_at;
  if (!u.consented_at) openConsent();
  else if (consentOverlay) consentOverlay.close();
});

// ---- The box ----
function autoGrow() {
  box.style.height = 'auto';
  box.style.height = Math.min(box.scrollHeight, 168) + 'px';
}
function syncCount() {
  const n = box.value.length;
  countEl.textContent = `${n}/${MAX_COMPLAINT}`;
  countEl.classList.toggle('is-over', n > MAX_COMPLAINT);
}
box.addEventListener('input', () => { autoGrow(); syncCount(); });

// Sentence frames: a click fills the box with the frame in the language shown and puts the caret on the first
// blank. It never sends.
document.querySelectorAll('.start-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    box.value = chip.querySelector(`[data-lang="${lang.get()}"]`).textContent;
    autoGrow(); syncCount(); showError(null);
    box.focus();
    const blank = box.value.indexOf(BLANK);
    if (blank !== -1) box.setSelectionRange(blank, blank + BLANK.length);
  });
});

// ---- Refusals: one entry per code POST /ples can answer with (backend routes/ples.js, middleware/auth.js).
// The server's sentences are written for an API client and are never shown: each code has its own line here, in
// both languages, and the ones a physician can act on carry the way to act. Any other answer reads as
// serverCopy's line (js/api.js). The codes the chat page can also get share
// their wording with it (REFUSAL_COPY, js/portal-copy.js); what follows is what each means on this page.
const REFUSALS = {
  consent_required: {
    message: bi(REFUSAL_COPY.consent_required.th + 'เริ่มบทเรียน', 'You must give informed consent before starting an episode.'),
    action: openConsent,
  },
  identity_verification_required: {
    message: bi('ต้องได้รับการยืนยันตัวตนวิชาชีพก่อนจึงจะเริ่มบทเรียนได้', 'Your professional identity must be verified before you can start an episode.'),
    href: '/identity', cta: bi('ตรวจสอบสถานะการยืนยันตัวตน', 'Check your verification status'),
  },
  identity_check_unavailable: {
    message: bi('ขณะนี้ตรวจสอบตัวตนไม่ได้ กรุณาลองใหม่อีกครั้ง', 'We could not check your identity just now. Please try again.'),
  },
  budget_exceeded: {
    message: bi(REFUSAL_COPY.budget_exceeded.th, REFUSAL_COPY.budget_exceeded.en),
  },
  // Not a fault: this physician has finished.
  ple_limit_reached: {
    message: bi('คุณทำครบทุกบทเรียนของโครงการแล้ว ขอบคุณที่เข้าร่วม', 'You have completed every episode for this study. Thank you for taking part.'),
    href: '/lpdp', cta: bi('ดูความก้าวหน้าของคุณ', 'See your progress'),
  },
  pending: {
    message: bi(REFUSAL_COPY.pending.th, REFUSAL_COPY.pending.en),
  },
  deactivated: {
    message: bi(REFUSAL_COPY.deactivated.th, REFUSAL_COPY.deactivated.en),
  },
};
const GENERIC = { th: 'เริ่มบทเรียนไม่สำเร็จ กรุณาลองใหม่', en: 'Could not start the episode. Please try again.' };
const NOT_ACCEPTED = { th: 'ข้อมูลที่ส่งไม่ผ่านการตรวจสอบ', en: 'The request was not accepted.' };

function showError(html) {
  errEl.innerHTML = html || '';   // static copy only: this file's, or a line of js/api.js's table
}
// The code's own line; else serverCopy's line for the answer; else, for a validation object or a sentence
// with no line, this page's.
function refuse(res) {
  const { entry } = readRefusal(REFUSALS, res);
  if (entry) {
    showError(entry.message + (entry.href ? ` <a href="${entry.href}">${entry.cta} →</a>` : ''));
    if (entry.action) entry.action();
  } else {
    window.serverCopy.into(errEl, res, GENERIC, { validation: NOT_ACCEPTED });
  }
}

// ---- Send ----
let sending = false;
async function start() {
  if (sending) return;
  const complaint = box.value.trim();
  if (!complaint) { showError(bi('กรุณากรอกอาการสำคัญ', 'Please enter a chief complaint.')); box.focus(); return; }
  if (complaint.length > MAX_COMPLAINT) {
    showError(bi(`อาการสำคัญยาวเกิน ${MAX_COMPLAINT} ตัวอักษร กรุณาย่อให้สั้นลง`, `The chief complaint is over ${MAX_COMPLAINT} characters. Please shorten it.`));
    box.focus();
    return;
  }
  // A sentence frame sent as it came from a chip says nothing about a case: every blank is filled first.
  const blank = box.value.indexOf(BLANK);
  if (blank !== -1) {
    showError(bi('ยังมีช่องว่าง ___ ที่ยังไม่ได้เติม กรุณาเติมให้ครบก่อนเริ่ม', 'There is still a ___ blank to fill in. Fill in every blank before you start.'));
    box.focus();
    box.setSelectionRange(blank, blank + BLANK.length);
    return;
  }
  if (!user.consented_at) { refuse({ code: 'consent_required' }); return; }
  showError(null);
  sending = true; sendBtn.disabled = true;
  // In Pilot Test Mode the chosen mode goes along, so the backend can create a Socratic or natural test session
  // directly (it ignores the field when pilot mode is off). No folder is sent: a new PLE starts uncategorised.
  const socratic = pilotBlock.hidden ? undefined : document.getElementById('pilotMode').value === 'socratic';
  const ple = await api.createPle({ chief_complaint: complaint, socratic });
  if (ple?.id) { window.location.href = `/ple-chat?id=${encodeURIComponent(ple.id)}`; return; }
  sending = false; sendBtn.disabled = false;
  refuse(ple);
}
document.getElementById('startForm').addEventListener('submit', (e) => { e.preventDefault(); start(); });
// enterSends (js/ui.js): desktop Enter sends and Shift+Enter is a newline; on touch only the button sends.
box.addEventListener('keydown', (e) => { if (enterSends(e)) { e.preventDefault(); start(); } });

api.pilotMode().then((pm) => { if (pm && pm.pilot_test_mode) pilotBlock.hidden = false; }).catch(() => {});
// An <option> holds text only, so it cannot carry a pair: its text is written from its two data attributes.
function labelPilotOptions() {
  for (const o of document.querySelectorAll('#pilotMode option')) o.textContent = o.getAttribute('data-text-' + lang.get());
}
labelPilotOptions();
window.addEventListener('clics:langchange', labelPilotOptions);

// CREC082 ICF §3 step 4: one brief questionnaire at the end of participation. A named SECONDARY
// OUTCOME in the SAP, so an unanswered one is a missing result — but it is also entirely voluntary,
// which is why this is a prompt on the start screen rather than a gate in front of anything.
//
// Rendered only when it is genuinely due: at least one completed PLE, and no response on file. The
// server decides both; asking it here keeps one definition of "due" rather than two.
(async function acceptabilityPrompt() {
  let d;
  try { d = await api.getAcceptability(); } catch { return; }
  if (!d || d.error || !d.eligible || d.response) return;
  // Stronger nudge once they have finished all three, since that is the protocol's expected moment.
  const done = d.completed_ples >= 3;
  document.getElementById('acceptabilityPrompt').innerHTML =
    `<div class="card">
       <div style="min-width:0">
         <p style="font-weight:600">${done ? bi('ท่านทำครบแล้ว — ขอความเห็นสักเล็กน้อย', "You've completed the study. A few questions before you go") : bi('ขอความเห็นเกี่ยวกับระบบ', 'Tell us how the system is working for you')}</p>
         <p class="sub" style="margin-top:.25rem">${bi('แบบสอบถามสั้น ๆ ครั้งเดียว ประมาณ 10 นาที · ตอบหรือไม่ตอบก็ได้', 'One short questionnaire, about 10 minutes. Entirely voluntary.')}</p>
       </div>
       <a href="/acceptability" class="btn ${done ? 'btn-primary' : 'btn-ghost'}">${bi('ตอบแบบสอบถาม', 'Start the questionnaire')}</a>
     </div>`;
})();

autoGrow();
syncCount();
