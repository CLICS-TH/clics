// Password reset. The recovery link from Supabase lands here with the recovery tokens in the URL
// hash. The page head lifts that hash into window.CLICS_RECOVERY_HASH and strips it from history
// (the #185 pattern), so Back never replays the token; we hand the tokens to supabase-js with
// setSession(), collect a new password and call sbClient.auth.updateUser({ password }).
// No backend call — Supabase owns the password here.

const loadingCard = document.getElementById('loadingCard');
const formCard = document.getElementById('formCard');
const invalidCard = document.getElementById('invalidCard');
const successCard = document.getElementById('successCard');
const loadingMsg = document.getElementById('loadingMsg');

function show(card) {
  for (const c of [loadingCard, formCard, invalidCard, successCard]) c.style.display = 'none';
  card.style.display = 'block';
}

// Copy written here is a pair (js/lang.js), so it follows the language switch while it is on screen. A sentence
// Supabase sent is never shown: a refused save reads as this page's line for its error code (GOTRUE_REFUSALS),
// else as the page's generic line.
function setPair(el, th, en) { el.removeAttribute('data-content'); el.innerHTML = window.clicsLang.pair(th, en); }

// What Supabase Auth (GoTrue) refuses a new password with, by its error_code. The list this page can receive
// is held by scripts/conventions/portal-refusals.test.mjs, which fails when one has no line here.
const LINK_EXPIRED = { th: 'ลิงก์ตั้งรหัสผ่านหมดอายุแล้ว กรุณาขอลิงก์ใหม่', en: 'This reset link has expired. Please request a new one.' };
const GOTRUE_REFUSALS = {
  same_password: { th: 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม', en: 'The new password must be different from the old one.' },
  // GoTrue sends this code for every password rule (length, character classes, a leaked password), so the
  // line names no one rule.
  weak_password: { th: 'รหัสผ่านนี้ไม่ผ่านเกณฑ์ความปลอดภัย กรุณาตั้งรหัสผ่านอื่น', en: 'That password does not meet the security requirements. Please choose another.' },
  over_request_rate_limit: { th: 'ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', en: 'Too many requests. Please wait a moment and try again.' },
};
// The recovery session this link gave is gone (the link was used in another tab, or it ran out), so no save
// from this page can succeed. supabase-js (auth-js) reports that as an AuthSessionMissingError whose `code`
// is empty: for GoTrue's 403 `session_not_found`, and when it holds no session at all. The name is what tells.
// A refresh token that is gone or was already used (auth-js renews the session before it saves) is the same
// dead link, and those answers do carry their code.
const DEAD_LINK_CODES = ['session_not_found', 'session_expired', 'refresh_token_not_found', 'refresh_token_already_used'];
function linkIsDead(error) {
  return !!error && (error.name === 'AuthSessionMissingError' || DEAD_LINK_CODES.includes(error.code));
}

function showInvalid(th, en) {
  setPair(document.getElementById('invalidMsg'), th, en);
  show(invalidCard);
}

// sbClient is created by the module script; it may or may not have run yet when this
// synchronous script executes. withClient resolves once we know the answer either way.
function withClient(cb) {
  if (typeof window.CLICS_SUPABASE_CONFIGURED === 'boolean') { cb(); return; }
  let called = false;
  const run = () => { if (called) return; called = true; cb(); };
  window.addEventListener('clics:sbready', () => run(), { once: true });
  // Watchdog: if the pinned esm.sh module never loads (CDN unreachable/blocked), proceed
  // anyway — window.sbClient stays undefined and the page shows its "not configured" error
  // instead of waiting forever on loadingCard.
  setTimeout(run, 8000);
}

withClient(async () => {
  if (!window.sbClient) {
    showInvalid('ลิงก์ตั้งรหัสผ่านยังไม่ถูกตั้งค่าในระบบนี้', 'Password reset is not set up on this system.');
    return;
  }

  const lifted = new URLSearchParams(window.CLICS_RECOVERY_HASH || '');
  window.CLICS_RECOVERY_HASH = null;
  // Trust only the session these tokens yield. getSession() would fall back to a stale sb-*
  // session left on this browser — possibly another person's — and let it set a new password.
  let session = null;
  if (lifted.get('access_token') && lifted.get('refresh_token')) {
    const { data, error } = await window.sbClient.auth.setSession({
      access_token: lifted.get('access_token'),
      refresh_token: lifted.get('refresh_token'),
    });
    if (!error) session = data?.session;
  }
  if (!session) {
    try { for (const k of Object.keys(localStorage)) if (k.indexOf('sb-') === 0) localStorage.removeItem(k); } catch {}
    showInvalid('ลิงก์ไม่ถูกต้องหรือหมดอายุ กรุณาขอลิงก์ใหม่', 'This reset link is invalid or has expired. Please request a new one.');
    return;
  }
  show(formCard);
  document.getElementById('password').focus();
});

// ---- Save the new password ----
const saveBtn = document.getElementById('saveBtn');
const formErr = document.getElementById('formErr');

saveBtn.addEventListener('click', async () => {
  formErr.style.display = 'none';
  const password = document.getElementById('password').value;
  const confirm = document.getElementById('confirm').value;
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    setPair(formErr, 'รหัสผ่านต้องยาว ≥ 10 ตัว และมีทั้งตัวอักษรและตัวเลข', 'Your password needs 10 or more characters, with a letter and a number.');
    formErr.style.display = 'block';
    return;
  }
  if (password !== confirm) {
    setPair(formErr, 'รหัสผ่านไม่ตรงกัน', 'The passwords do not match.');
    formErr.style.display = 'block';
    return;
  }
  saveBtn.disabled = true; setPair(saveBtn, 'กำลังบันทึก...', 'Saving…');
  const { error } = await window.sbClient.auth.updateUser({ password });
  saveBtn.disabled = false; setPair(saveBtn, 'บันทึกรหัสผ่านใหม่', 'Save new password');
  if (error) {
    if (linkIsDead(error)) {
      // Nothing typed here can be saved: the page says so, and offers a new link in place of the form.
      try { for (const k of Object.keys(localStorage)) if (k.indexOf('sb-') === 0) localStorage.removeItem(k); } catch {}
      showInvalid(LINK_EXPIRED.th, LINK_EXPIRED.en);
      return;
    }
    window.serverCopy.into(formErr, { code: error.code }, { th: 'ไม่สามารถบันทึกได้ กรุณาลองใหม่', en: 'Could not save. Please try again.' }, { own: GOTRUE_REFUSALS });
    formErr.style.display = 'block';
    return;
  }
  // Don't leave a half-authenticated recovery session lying around.
  await window.sbClient.auth.signOut().catch(() => {});
  show(successCard);
});

document.getElementById('confirm').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveBtn.click(); });
