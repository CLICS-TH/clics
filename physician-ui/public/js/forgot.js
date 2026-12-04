// Forgot-password request. Backend POST /auth/forgot-password returns 200 { ok:true } whether or not the
// account exists (it never reveals that), so a request that went through always shows the same neutral
// success. One that did not (the limiter's 429, the maintenance window, a 5xx, no answer at all) says so:
// "check your email" would be false.
// The reset link itself lands on /reset (handled by reset.js via the Supabase recovery session).

const formCard = document.getElementById('formCard');
const successCard = document.getElementById('successCard');
const sendBtn = document.getElementById('sendBtn');
const emailInput = document.getElementById('email');
const formErr = document.getElementById('formErr');

// Copy written here is a pair (js/lang.js), so it follows the language switch while it is on screen.
function setPair(el, th, en) { el.innerHTML = window.clicsLang.pair(th, en); }

function showForm() {
  formCard.style.display = 'none';
  successCard.style.display = 'block';
}

async function submit() {
  if (sendBtn.disabled) return; // request in flight — Enter must not fire a duplicate send
  formErr.style.display = 'none';
  const email = emailInput.value.trim();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    setPair(formErr, 'กรุณากรอกอีเมลที่ถูกต้อง', 'Please enter a valid email.');
    formErr.style.display = 'block';
    return;
  }
  sendBtn.disabled = true; setPair(sendBtn, 'กำลังส่ง...', 'Sending…');
  const res = await api.forgotPassword(email);
  sendBtn.disabled = false; setPair(sendBtn, 'ส่งลิงก์ตั้งรหัสผ่าน', 'Send reset link');
  if (!res || !res.ok) {
    // What the server said is never shown as it came: js/api.js (serverCopy) holds the line for each known answer.
    const answer = res && res.body && typeof res.body === 'object' ? res.body : {};
    window.serverCopy.into(formErr, answer, { th: 'ส่งคำขอไม่สำเร็จ กรุณาลองใหม่', en: 'Could not send the request. Please try again.' },
      { validation: { th: 'กรุณากรอกอีเมลที่ถูกต้อง', en: 'Please enter a valid email.' } });
    formErr.style.display = 'block';
    return;
  }
  showForm();
}

sendBtn.addEventListener('click', submit);
emailInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
