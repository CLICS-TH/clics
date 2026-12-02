// Invite acceptance. Reads ?token=, looks up the invite (email + role + council bound to it),
// then lets the invitee finish via Google (OAuth) OR a password (two-step OTP).
// Backend: GET /auth/invite/:token  →  POST /auth/invite/:token/accept.
//  - password step1 (no otp) → 202 otp_sent;  step2 (with otp) → 201 active
//    Step 2 re-sends the password: the server sets it only after the emailed code verifies.
//  - google → 201 active
// An accepted invite is always 'active' immediately — physicians AND auditors. There is
// no license gate and no 'pending_license_review' state.

const loadingCard = document.getElementById('loadingCard');
const invalidCard = document.getElementById('invalidCard');
const acceptCard = document.getElementById('acceptCard');
const otpCard = document.getElementById('otpCard');
const doneCard = document.getElementById('doneCard');

const params = new URLSearchParams(location.search);
const token = params.get('token') || '';

let invite = null; // { email, role, council }

function show(card) {
  for (const c of [loadingCard, invalidCard, acceptCard, otpCard, doneCard]) c.style.display = 'none';
  card.style.display = 'block';
}
// Copy written here is a pair (js/lang.js), so it follows the language switch while it is on screen. A sentence
// the server sent is shown as it came, marked as content.
const pair = (th, en) => window.clicsLang.pair(th, en);
function setPair(el, th, en) { el.removeAttribute('data-content'); el.innerHTML = pair(th, en); }
function showInvalid(th, en) { setPair(document.getElementById('invalidMsg'), th, en); show(invalidCard); }
function showErr(el, th, en) { setPair(el, th, en); el.style.display = 'block'; }
function showSentence(el, text) { el.setAttribute('data-content', ''); el.textContent = text; el.style.display = 'block'; }
function hideErr(el) { el.style.display = 'none'; }

// The server's refusal: its own sentence when it sent one, else the page's line.
function showBodyErr(el, body) {
  if (!body) return showErr(el, 'เกิดข้อผิดพลาด กรุณาลองใหม่', 'Something went wrong. Please try again.');
  if (typeof body.error === 'string') return showSentence(el, body.error);
  const first = body.error?.fieldErrors ? Object.values(body.error.fieldErrors).flat()[0] : null;
  if (first) return showSentence(el, first);
  showErr(el, 'กรุณาตรวจสอบข้อมูล', 'Please check what you entered.');
}

const ROLES = {
  auditor: { th: 'ผู้ตรวจประเมิน', en: 'Auditor' },
  physician: { th: 'แพทย์', en: 'Physician' },
  admin: { th: 'ผู้ดูแลสภา', en: 'Council admin' },
};

// ---- Load the invite ----
(async () => {
  if (!token) { showInvalid('ไม่พบรหัสคำเชิญในลิงก์', 'This link has no invitation code.'); return; }
  const res = await api.getInvite(token);
  if (res.status === 410) { showInvalid('คำเชิญนี้หมดอายุแล้ว กรุณาติดต่อผู้ดูแลเพื่อขอคำเชิญใหม่', 'This invitation has expired. Ask an administrator for a new one.'); return; }
  if (!res.ok || !res.body) { showInvalid('ไม่พบคำเชิญนี้', 'Invitation not found.'); return; }

  invite = res.body;
  // Escape server-provided values before innerHTML (defense-in-depth: email passes zod and council
  // names are superadmin-set, but this is the one spot interpolating API data into markup).
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  // Stored names are content: each language's half shows the name stored for it (the other one when it is empty).
  const c = invite.council;
  const councilName = c
    ? `<span data-lang="th" data-content>${esc(c.name_th || c.name_en)}</span><span data-lang="en" data-content>${esc(c.name_en || c.name_th)}</span>`
    : '—';
  const role = ROLES[invite.role];
  document.getElementById('inviteMeta').innerHTML =
    `${pair('คุณได้รับเชิญในบทบาท', "You're invited as:")}<br/><strong>${role ? pair(role.th, role.en) : esc(invite.role)}</strong><br/>` +
    `${pair('อีเมล', 'Email')}: <strong data-content>${esc(invite.email)}</strong><br/>` +
    `${pair('สภาวิชาชีพ', 'Council')}: <strong>${councilName}</strong>`;

  show(acceptCard);
})();

// ---- Google method (only when Supabase is configured) ----
function withClient(cb) {
  if (typeof window.CLICS_SUPABASE_CONFIGURED === 'boolean') { cb(); return; }
  window.addEventListener('clics:sbready', () => cb(), { once: true });
}

withClient(() => {
  if (!window.sbClient) return; // OAuth not configured → password-only (Google block stays hidden)
  document.getElementById('googleWrap').style.display = '';
  const googleBtn = document.getElementById('googleBtn');
  const acceptErr = document.getElementById('acceptErr');
  // The marker tells /auth/callback to accept the invite instead of running the normal signup.
  clicsGoogleSignIn(googleBtn, {
    flow: 'invite',
    marker: { kind: 'invite', token },
    // The message is one string in the reader's language, set again each time it shows (js/google-signin.js).
    onError: (message) => { acceptErr.removeAttribute('data-content'); acceptErr.textContent = message; acceptErr.style.display = 'block'; },
  });
  googleBtn.addEventListener('click', () => hideErr(acceptErr));
});

// ---- Password method, step 1: create + send OTP ----
const passwordBtn = document.getElementById('passwordBtn');
const acceptErr = document.getElementById('acceptErr');

passwordBtn.addEventListener('click', async () => {
  hideErr(acceptErr);
  const full_name_th = document.getElementById('th').value.trim();
  const full_name_en = document.getElementById('en').value.trim();
  const password = document.getElementById('password').value;

  if (!full_name_th || !full_name_en) { showErr(acceptErr, 'กรุณากรอกชื่อ–สกุล', 'Please enter your full name in both fields.'); return; }
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    showErr(acceptErr, 'รหัสผ่านต้องยาว ≥ 10 ตัว และมีทั้งตัวอักษรและตัวเลข', 'Your password needs 10 or more characters, with a letter and a number.');
    return;
  }

  passwordBtn.disabled = true; setPair(passwordBtn, 'กำลังส่ง...', 'Sending…');
  const res = await api.acceptInvite(token, {
    method: 'password', password, full_name_th, full_name_en,
  });
  passwordBtn.disabled = false; setPair(passwordBtn, 'ตั้งรหัสผ่านและส่งรหัส', 'Set password and send code');

  if (res.status === 202 && res.body?.status === 'otp_sent') {
    document.getElementById('otpEmail').textContent = res.body.email || invite.email;
    show(otpCard);
    document.getElementById('otp').focus();
  } else {
    showBodyErr(acceptErr, res.body);
  }
});

// ---- Password method, step 2: verify OTP + provision ----
const verifyBtn = document.getElementById('verifyBtn');
const otpErr = document.getElementById('otpErr');
const otpInput = document.getElementById('otp');

verifyBtn.addEventListener('click', async () => {
  hideErr(otpErr);
  const otp = otpInput.value.trim();
  if (!/^\d{4,10}$/.test(otp)) { showErr(otpErr, 'กรอกรหัสที่ได้รับทางอีเมล', 'Enter the code from your email.'); return; }

  verifyBtn.disabled = true; setPair(verifyBtn, 'กำลังยืนยัน...', 'Verifying…');
  const res = await api.acceptInvite(token, {
    method: 'password', otp,
    password: document.getElementById('password').value,
    full_name_th: document.getElementById('th').value.trim(),
    full_name_en: document.getElementById('en').value.trim(),
  });
  verifyBtn.disabled = false; setPair(verifyBtn, 'ยืนยันและเข้าร่วม', 'Verify and join');

  if (res.status === 201 || res.status === 202) {
    finishAccept(res.body);
  } else {
    showBodyErr(otpErr, res.body);
  }
});

otpInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') verifyBtn.click(); });

// ---- Done: an accepted invite is always active (physician or auditor) ----
function finishAccept(body) {
  const cta = document.getElementById('doneCta');

  // Active → store session + route by role.
  localStorage.setItem('clics_token', body.access_token);
  if (body.user) localStorage.setItem('clics_user', JSON.stringify(body.user));
  const role = body.user?.role || invite.role;
  document.getElementById('doneMsg').innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg> <strong>' + pair('เข้าร่วมเรียบร้อย', "You're in.") + '</strong><br/>' + pair('บัญชีของคุณพร้อมใช้งานแล้ว', 'Your account is ready.');
  if (role === 'physician') {
    cta.innerHTML = pair('ไปที่แดชบอร์ด', 'Go to dashboard') + ' →';
    cta.href = '/dashboard';
  } else {
    cta.innerHTML = pair('ไปที่คอนโซล', 'Go to console') + ' →';
    cta.href = '/login';
  }
  // The session is read at click time: Back after Sign out restores this page from the bfcache, and the
  // stored session may be gone (or another user's) by then.
  cta.onclick = (e) => {
    e.preventDefault();
    const token = localStorage.getItem('clics_token');
    if (!token) return location.replace('/login');
    let current = null;
    try { current = JSON.parse(localStorage.getItem('clics_user') || 'null'); } catch {}
    if ((current?.role || role) === 'physician') return location.assign('/dashboard');
    location.assign((window.CLICS_DASHBOARD_URL || '/audit') + '/login');
  };
  show(doneCard);
}

// Expose for the OAuth callback to reuse the same "done" rendering if it ever lands back here.
window.clicsFinishAccept = finishAccept;
