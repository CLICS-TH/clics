const BASE = window.CLICS_API_URL || 'http://localhost:3001';
// A hard client timeout so a hung request (RIMPL/Claude stall, dropped connection) surfaces as a
// recoverable error instead of freezing the chat forever. Slightly above the backend chat ceiling
// (~100s) so the server's own timeout normally fires first.
const REQUEST_TIMEOUT_MS = 130000;

// ---- What the server said, in the reader's language (#550) ----
// A sentence the backend or rimpl wrote (an error, a refusal, a status line) is interface text, not stored
// data: it is never shown as it came and never marked data-content. serverCopy.line() turns an answer into
// one line of copy, { th, en }, which the page renders as a pair so it follows a live language switch:
//   0. the maintenance window's line, when the answer says `maintenance: true` (backend/src/lib/maintenance.js:
//      a 503 with no code, on every route), whatever the page was doing
//   1. the page's own line for the answer's code (`own`), when the page has one
//   2. the line below for the code (backend routes/*.js and middleware/auth.js `code:` values)
//   3. the line below for the exact sentence (their `error:` strings, and the rate limiters' in index.js),
//      or for a sentence that carries a value (SERVER_PATTERNS)
//   4. a validation object (zod's { formErrors, fieldErrors }): the page's validation line; its field names
//      are not prose and are not shown
//   5. anything else, in any language: the page's generic line. A generic line says what did not happen
//      ("Could not save"), never why: the cause of an answer no table names is not known here.
// Every literal sentence and code a route the Portal calls can send has a line here:
// scripts/conventions/portal-refusals.test.mjs reads them from the backend source and fails on one without.
// `pending` has no line by code: two refusals share it (the account is not approved yet; the auditor request
// is already made), and the sentence tells them apart.
const SERVER_CODES = {
  network_error: { th: 'เครือข่ายขัดข้อง กรุณาลองใหม่', en: 'Network error — please try again.' },
  bad_response: { th: 'เซิร์ฟเวอร์ขัดข้องชั่วคราว กรุณาลองใหม่', en: 'Server error — please try again.' },
  deactivated: { th: 'บัญชีนี้ถูกปิดการใช้งาน — ติดต่อผู้ดูแลระบบ', en: 'This account has been deactivated — contact an administrator.' },
  budget_exceeded: { th: 'ถึงขีดจำกัดการใช้งาน AI แล้ว — ติดต่อผู้ดูแลระบบ', en: 'AI usage limit reached — contact an administrator.' },
  invalid_national_id: { th: 'เลขประจำตัวประชาชนไม่ถูกต้อง', en: 'That national ID number is not valid.' },
  license_required: { th: 'กรุณากรอกเลขที่ใบอนุญาต', en: 'Enter your licence number.' },
  national_id_already_used: { th: 'เลขนี้ถูกใช้กับบัญชีอื่นแล้ว กรุณาติดต่อผู้ดูแล', en: 'That number is already registered to another account. Please contact an administrator.' },
  council_required: { th: 'เลือกสภาวิชาชีพ', en: 'Pick your professional council.' },
  position_required: { th: 'เลือกระดับการฝึกอบรม', en: 'Pick your medical training level.' },
  specialty_required: { th: 'เลือกความเชี่ยวชาญ', en: 'Pick your specialty.' },
  consent_record_failed: { th: 'บันทึกความยินยอมไม่สำเร็จ กรุณาลองใหม่', en: 'Could not record consent. Please try again.' },
  deidentify_unavailable: { th: 'ระบบไม่พร้อมชั่วคราว กรุณาลองใหม่อีกครั้ง', en: 'The service is temporarily unavailable. Please try again.' },
  ai_unavailable: { th: 'ระบบ AI ไม่พร้อมใช้งานชั่วคราว เซสชันของคุณบันทึกไว้แล้ว', en: 'AI temporarily unavailable. Your session is saved.' },
  // routes/auth.js
  revoke_failed: { th: 'ปิดเซสชันบนเซิร์ฟเวอร์ไม่สำเร็จ', en: 'Could not end the session on the server.' },
  already_auditor: { th: 'คุณมีสิทธิ์ผู้ตรวจอยู่แล้ว', en: 'You already have auditor rights.' },
  invalid_input: { th: 'กรุณากรอกเลขประจำตัวประชาชนและเลขที่ใบอนุญาต', en: 'Enter your national ID number and your licence number.' },
  // routes/auth.js: the profile console (spec #564); the wording matches js/profile-edit.js (#566)
  display_name_too_long: { th: 'ชื่อที่แสดงยาวได้ไม่เกิน 60 ตัวอักษร', en: 'The display name can be at most 60 characters.' },
  display_name_invalid: { th: 'ชื่อที่แสดงต้องอยู่ในบรรทัดเดียว และไม่มีอักขระควบคุม', en: 'The display name must be one line, with no control characters.' },
  avatar_type: { th: 'รูปต้องเป็นไฟล์ JPEG, PNG หรือ WebP', en: 'The photo must be a JPEG, PNG or WebP file.' },
  avatar_too_large: { th: 'รูปที่ย่อแล้วยังใหญ่เกินไป กรุณาเลือกรูปอื่น', en: 'The resized photo is still too large. Please choose another photo.' },
  avatar_dimensions: { th: 'ขนาดภาพกว้างหรือสูงเกินกว่าที่รับได้ กรุณาเลือกรูปอื่น', en: 'The photo is too wide or too tall. Please choose another photo.' },
  avatar_exif: { th: 'รูปยังมีข้อมูลกล้องหรือตำแหน่งติดอยู่ กรุณาเลือกรูปอื่น', en: 'The photo still carries camera or location data. Please choose another photo.' },
  avatar_not_found: { th: 'ยังไม่มีรูปโปรไฟล์', en: 'No profile photo yet.' },
  avatar_unreadable: { th: 'อ่านรูปโปรไฟล์ไม่ได้ กรุณาอัปโหลดใหม่', en: 'Could not read your profile photo. Please upload it again.' },
  // index.js: a body over the 1 MB cap (413)
  body_too_large: { th: 'ข้อมูลที่ส่งมีขนาดใหญ่เกินไป', en: 'What you sent is too large.' },
  // services/identity.js, sent by POST /auth/identity/national-id with a 500
  submit_failed: { th: 'ส่งไม่สำเร็จ กรุณาลองใหม่', en: 'Could not submit. Please try again.' },
  // routes/ples.js: starting a PLE
  consent_required: { th: 'ต้องให้ความยินยอมเข้าร่วมโครงการก่อน', en: 'Informed consent is needed first.' },
  identity_verification_required: { th: 'ต้องได้รับการยืนยันตัวตนวิชาชีพก่อนจึงจะเริ่มบทเรียนได้', en: 'Your professional identity must be verified before you can start an episode.' },
  identity_check_unavailable: { th: 'ขณะนี้ตรวจสอบตัวตนไม่ได้ กรุณาลองใหม่อีกครั้ง', en: 'We could not check your identity just now. Please try again.' },
  ple_limit_reached: { th: 'คุณทำครบทุกบทเรียนของโครงการแล้ว ขอบคุณที่เข้าร่วม', en: 'You have completed every episode for this study. Thank you for taking part.' },
  // routes/ples.js: a turn
  ple_not_active: { th: 'เซสชันนี้จบแล้ว', en: 'This session has already ended.' },
  transcript_limit_reached: { th: 'บทสนทนานี้ยาวถึงขีดจำกัดแล้ว กรุณาจบเซสชันเพื่อส่งประเมิน', en: 'This conversation has reached its length limit. Please end the session to submit it.' },
  ai_busy: { th: 'ระบบ AI กำลังทำงานหนัก กรุณาลองใหม่อีกครั้งในอีกสักครู่', en: 'The AI is busy. Please try again shortly.' },
  rimpl_unavailable: { th: 'เชื่อมต่อระบบ AI ไม่สำเร็จ กรุณาลองใหม่', en: 'Could not reach the AI service. Please try again.' },
  turn_id_reused: { th: 'ส่งข้อความนี้ไม่สำเร็จ กรุณาส่งอีกครั้ง', en: 'This message could not be sent. Please send it again.' },
  turn_incomplete: { th: 'ข้อความนี้ถูกบันทึกแล้ว แต่ยังไม่มีคำตอบ', en: 'This message was saved without a reply.' },
  turn_lookup_failed: { th: 'ตรวจสอบสถานะของข้อความนี้ไม่สำเร็จ กรุณาลองใหม่', en: 'Could not check the status of this message. Please try again.' },
  turn_claim_failed: { th: 'เริ่มส่งข้อความนี้ไม่สำเร็จ ยังไม่มีอะไรถูกบันทึก กรุณาลองใหม่', en: 'Could not start sending this message, and nothing was saved. Please try again.' },
  turn_repair_failed: { th: 'บันทึกคำตอบของข้อความนี้ไม่สำเร็จ กรุณาลองใหม่', en: 'Could not save the reply to this message. Please try again.' },
  // routes/ples.js: reporting a reply, ending, the reflection, the questionnaire (codes: lib/acceptability.js)
  report_rate_limited: { th: 'รายงานถี่เกินไป กรุณารอสักสองสามนาที', en: 'Too many reports. Please wait a few minutes.' },
  report_limit_reached: { th: 'เซสชันนี้มีรายงานครบจำนวนสูงสุดแล้ว', en: 'This session already has the maximum number of reports.' },
  not_ai_reply: { th: 'รายงานได้เฉพาะคำตอบของ AI', en: 'Only an AI reply can be reported.' },
  turn_in_flight: { th: 'AI ยังตอบข้อความอยู่ กรุณารอคำตอบก่อนแล้วจึงจบเซสชัน', en: 'A message is still being answered. Wait for the reply, then end the session.' },
  not_awaiting_reflection: { th: 'เซสชันนี้ไม่ได้อยู่ในขั้นรอการสะท้อนคิด', en: 'This session is not waiting for a reflection.' },
  no_completed_ple: { th: 'ต้องทำบทเรียนให้เสร็จอย่างน้อยหนึ่งครั้งก่อน', en: 'Complete an episode first.' },
  answers_not_an_object: { th: 'คำตอบไม่ถูกต้อง', en: 'Invalid answers.' },
  unknown_item: { th: 'คำตอบไม่ถูกต้อง: มีข้อที่ไม่อยู่ในแบบสอบถาม', en: 'Invalid answers: one is for an item that is not in the questionnaire.' },
  out_of_scale: { th: 'คำตอบไม่ถูกต้อง: มีคำตอบที่อยู่นอกช่วงคะแนน', en: 'Invalid answers: one is outside the scale.' },
};
// A sentence the server sends with no code, where another answer for the same thing has one: the page treats
// the two alike (its own entry for the code, its lock, its action).
const SENTENCE_CODES = {
  'PLE not active': 'ple_not_active',
};
const EXPIRED = { th: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง', en: 'Session expired. Please sign in again.' };
const SLOW_DOWN = { th: 'ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', en: 'Too many requests. Please wait a moment and try again.' };
const GUEST_EXPIRED = { th: 'เซสชันผู้เยี่ยมชมหมดอายุแล้ว กรุณารีเฟรชเพื่อเริ่มใหม่', en: 'This guest session has expired. Refresh to start a new one.' };
const SIGNUP_RETIRED = { th: 'ระบบไม่รับสมัครด้วยวิธีนี้แล้ว กรุณาเข้าสู่ระบบด้วย Google หรือใช้ลิงก์คำเชิญ', en: 'Self-service sign-up is retired. Sign in with Google or use an invitation link.' };
// A sentence that carries a value (a role, a count, a limit, an upstream error): matched by its fixed start.
const SERVER_PATTERNS = [
  [/^Role ".*" is full/, { th: 'บทบาทนี้ในสภาวิชาชีพนี้รับครบจำนวนแล้ว กรุณาติดต่อผู้ดูแลระบบ', en: 'This role is full for this council. Please contact an administrator.' }],
  [/^A council is required to assign /, { th: 'ต้องระบุสภาวิชาชีพสำหรับบทบาทนี้', en: 'A council is required for this role.' }],
  [/^Requires role: /, { th: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานส่วนนี้', en: 'This account does not have access to this.' }],
  [/^RIMPL unavailable: /, { th: 'เชื่อมต่อระบบ AI ไม่สำเร็จ กรุณาลองใหม่', en: 'Could not reach the AI service. Please try again.' }],
  [/^AI usage limit reached \(/, { th: 'ถึงขีดจำกัดการใช้งาน AI แล้ว — ติดต่อผู้ดูแลระบบ', en: 'AI usage limit reached — contact an administrator.' }],
  [/^Guest session ended \(/, { th: 'ครบจำนวนคำถามของผู้เยี่ยมชมแล้ว', en: "You've used every guest question." }],
];
const SERVER_SENTENCES = {
  // middleware/auth.js, index.js
  'Missing authorization header': EXPIRED,
  'Invalid token': EXPIRED,
  'Not found': { th: 'ไม่พบรายการนี้', en: 'This item could not be found.' },
  'Invalid request body': { th: 'คำขอไม่ถูกต้อง', en: 'The request was not valid.' },
  'Internal server error': { th: 'เซิร์ฟเวอร์ขัดข้องชั่วคราว กรุณาลองใหม่', en: 'Server error — please try again.' },
  'Too many reset requests — try again later.': { th: 'ขอลิงก์ตั้งรหัสผ่านบ่อยเกินไป กรุณาลองใหม่ภายหลัง', en: 'Too many reset requests. Please try again later.' },
  'Too many guest sessions — slow down.': SLOW_DOWN,
  'Guest limit reached — slow down.': SLOW_DOWN,
  // routes/auth.js
  'Email not confirmed': { th: 'อีเมลนี้ยังไม่ได้ยืนยัน', en: 'This email has not been confirmed yet.' },
  'Your request is already pending.': { th: 'คำขอของคุณอยู่ระหว่างรออนุมัติ', en: 'Your request is already pending.' },
  'Only physicians can request auditor rights.': { th: 'เฉพาะแพทย์เท่านั้นที่ขอสิทธิ์ผู้ตรวจได้', en: 'Only physicians can request auditor rights.' },
  'Payment details are for physicians only.': { th: 'ข้อมูลการรับเงินใช้ได้เฉพาะบัญชีแพทย์', en: 'Payment details are for physicians only.' },
  'Could not load verification status.': { th: 'โหลดสถานะการยืนยันตัวตนไม่สำเร็จ', en: 'Could not load verification status.' },
  'Could not submit.': { th: 'ส่งไม่สำเร็จ', en: 'Could not submit.' },
  'Self-service requests are retired — sign in with Google or use an invite link.': SIGNUP_RETIRED,
  'Self-service signup is retired — sign in with Google or use an invite link.': SIGNUP_RETIRED,
  // The request carried no Google token. The server gives no cause, so neither does the line.
  'access_token is required.': { th: 'ไม่พบเซสชันจาก Google กรุณาลองใหม่', en: 'No Google session was found. Please try again.' },
  'Password is required.': { th: 'กรุณากรอกรหัสผ่าน', en: 'Please enter a password.' },
  'Could not start your sign-up. Please try again.': { th: 'เริ่มการสมัครไม่สำเร็จ กรุณาลองใหม่', en: 'Could not start your sign-up. Please try again.' },
  'Could not set your password. Please try again.': { th: 'ตั้งรหัสผ่านไม่สำเร็จ กรุณาลองใหม่', en: 'Could not set your password. Please try again.' },
  'Could not sign you in. Please try again.': { th: 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่', en: 'Could not sign you in. Please try again.' },
  // routes/ples.js
  'Invalid answers.': { th: 'คำตอบไม่ถูกต้อง', en: 'Invalid answers.' },
  'Could not save your answers. Please try again.': { th: 'บันทึกคำตอบไม่สำเร็จ กรุณาลองใหม่', en: 'Could not save your answers. Please try again.' },
  'Failed to save the message. Please try again.': { th: 'บันทึกข้อความไม่สำเร็จ กรุณาลองใหม่', en: 'Could not save the message. Please try again.' },
  'Could not save your report. Please try again.': { th: 'บันทึกรายงานไม่สำเร็จ กรุณาลองใหม่', en: 'Could not save your report. Please try again.' },
  'Could not save your reflection. Please try again.': { th: 'บันทึกการสะท้อนคิดไม่สำเร็จ กรุณาลองใหม่', en: 'Could not save your reflection. Please try again.' },
  // routes/guest.js
  'Guest session invalid or expired. Start a new one.': GUEST_EXPIRED,
  'Guest session expired. Start a new one.': GUEST_EXPIRED,
  'Guest trial is busy right now — please try again later or request an account.': { th: 'ระบบทดลองใช้งานไม่ว่างขณะนี้ กรุณาลองใหม่ภายหลัง', en: 'The trial is busy right now. Please try again later.' },
  'Account pending approval': { th: 'บัญชีของคุณอยู่ระหว่างรอการอนุมัติ', en: 'Your account is waiting for approval.' },
  'Invalid login credentials': { th: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', en: 'Invalid email or password.' },
  // The server says the Google session is not valid and gives no cause, so neither does the line.
  'Invalid Google session.': { th: 'เซสชันจาก Google ไม่ถูกต้อง กรุณาลองใหม่', en: 'The Google session is not valid. Please try again.' },
  'Google sign-in is not available.': { th: 'Google ยังไม่เปิดใช้งานในระบบนี้', en: 'Google sign-in is not available on this system.' },
  'Social sign-in is not available.': { th: 'Google ยังไม่เปิดใช้งานในระบบนี้', en: 'Google sign-in is not available on this system.' },
  'Invite not found.': { th: 'ไม่พบคำเชิญนี้', en: 'Invitation not found.' },
  'This invite has already been used.': { th: 'คำเชิญนี้ถูกใช้ไปแล้ว', en: 'This invitation has already been used.' },
  'This account already exists.': { th: 'มีบัญชีนี้อยู่แล้ว กรุณาเข้าสู่ระบบ', en: 'This account already exists. Please sign in.' },
  'This email is already registered. Sign in instead.': { th: 'อีเมลนี้ลงทะเบียนแล้ว กรุณาเข้าสู่ระบบ', en: 'This email is already registered. Sign in instead.' },
  'Your Google email must match the invited email.': { th: 'อีเมลของบัญชี Google ต้องตรงกับอีเมลที่ได้รับเชิญ', en: 'Your Google email must match the invited email.' },
  'Google sign-in is required to accept this invite.': { th: 'ต้องเข้าสู่ระบบด้วย Google เพื่อรับคำเชิญนี้', en: 'Google sign-in is required to accept this invitation.' },
  'Google sign-in is required to create an account.': { th: 'ต้องเข้าสู่ระบบด้วย Google เพื่อสร้างบัญชี', en: 'Google sign-in is required to create an account.' },
  'Google sign-in is required.': { th: 'ต้องเข้าสู่ระบบด้วย Google', en: 'Google sign-in is required.' },
  'This Google account is registered separately and cannot be linked. Sign in with Google directly, or contact an administrator.': { th: 'บัญชี Google นี้ลงทะเบียนแยกไว้แล้ว จึงเชื่อมไม่ได้ กรุณาเข้าสู่ระบบด้วย Google โดยตรง หรือติดต่อผู้ดูแลระบบ', en: 'This Google account is registered separately and cannot be linked. Sign in with Google directly, or contact an administrator.' },
  'Invalid or expired code.': { th: 'รหัสไม่ถูกต้องหรือหมดอายุ', en: 'That code is invalid or has expired.' },
  'Name is required.': { th: 'กรุณากรอกชื่อ–สกุล', en: 'Please enter your full name in both fields.' },
  'Could not send the verification code. Please try again.': { th: 'ส่งรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่', en: 'Could not send the verification code. Please try again.' },
  'Could not send the verification code.': { th: 'ส่งรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่', en: 'Could not send the verification code. Please try again.' },
  'Unknown or inactive council.': { th: 'ไม่พบสภาวิชาชีพนี้ กรุณาเลือกใหม่', en: 'That council is not available. Please choose again.' },
  'Specialty does not belong to the selected council.': { th: 'ความเชี่ยวชาญนี้ไม่อยู่ในสภาวิชาชีพที่เลือก', en: 'That specialty does not belong to the selected council.' },
  'Too many requests — slow down.': { th: 'ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', en: 'Too many requests. Please wait a moment and try again.' },
  'Too many login attempts — wait a minute.': { th: 'พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอหนึ่งนาที', en: 'Too many sign-in attempts. Please wait a minute.' },
  'Too many invite attempts — slow down.': { th: 'ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', en: 'Too many requests. Please wait a moment and try again.' },
  'Too many reports — please wait a few minutes.': { th: 'รายงานถี่เกินไป กรุณารอสักสองสามนาที', en: 'Too many reports. Please wait a few minutes.' },
  'Folder not found': { th: 'ไม่พบโฟลเดอร์นี้', en: 'That folder was not found.' },
  'This invite has expired.': { th: 'คำเชิญนี้หมดอายุแล้ว กรุณาติดต่อผู้ดูแลเพื่อขอคำเชิญใหม่', en: 'This invitation has expired. Ask an administrator for a new one.' },
};

const serverCopy = {
  // The fallbacks a page may leave out.
  GENERIC: { th: 'เกิดข้อผิดพลาด กรุณาลองใหม่', en: 'Something went wrong. Please try again.' },
  VALIDATION: { th: 'กรุณาตรวจสอบข้อมูล', en: 'Please check what you entered.' },
  MAINTENANCE: { th: 'ระบบปิดปรับปรุงชั่วคราว กรุณากลับมาใหม่ภายหลัง', en: 'CLICS is closed for maintenance. Please come back later.' },
  // res: the answer's body ({ error, code }), or null. opts: { own: { code: { th, en } }, validation: { th, en } }.
  // Returns { th, en, known }: `known` is false when the line is a fallback.
  line(res, generic, opts = {}) {
    const code = serverCopy.codeOf(res);
    const error = res ? res.error : null;
    const has = (table, key) => !!table && Object.prototype.hasOwnProperty.call(table, key);
    if (res && res.maintenance === true) return { ...serverCopy.MAINTENANCE, known: true };
    if (code && has(opts.own, code)) return { ...opts.own[code], known: true };
    if (code && has(SERVER_CODES, code)) return { ...SERVER_CODES[code], known: true };
    if (typeof error === 'string') {
      const sentence = error.trim();
      if (has(SERVER_SENTENCES, sentence)) return { ...SERVER_SENTENCES[sentence], known: true };
      const hit = SERVER_PATTERNS.find(([re]) => re.test(sentence));
      if (hit) return { ...hit[1], known: true };
    }
    if (error && typeof error === 'object') return { ...(opts.validation || serverCopy.VALIDATION), known: false };
    return { ...(generic || serverCopy.GENERIC), known: false };
  },
  // The answer's code: the one it carries, or the one its code-less sentence stands for (SENTENCE_CODES).
  codeOf(res) {
    if (!res) return null;
    if (typeof res.code === 'string') return res.code;
    const sentence = typeof res.error === 'string' ? res.error.trim() : '';
    return Object.prototype.hasOwnProperty.call(SENTENCE_CODES, sentence) ? SENTENCE_CODES[sentence] : null;
  },
  // Can the same request succeed if it is sent again as it is? Not after a refusal the server decided on
  // (a 4xx), except where the status itself says "later" (408, 429). No status at all (the request never got
  // an answer) and any 5xx may.
  mayRetry(res) {
    const status = res ? Number(res.httpStatus) : NaN;
    return !(status >= 400 && status < 500) || status === 408 || status === 429;
  },
  // One line of copy as the pair js/lang.js shows one half of, written as text (never parsed as HTML).
  pair(copy) {
    const f = document.createDocumentFragment();
    for (const l of ['th', 'en']) {
      const s = document.createElement('span');
      s.setAttribute('data-lang', l);
      s.textContent = copy[l];
      f.appendChild(s);
    }
    return f;
  },
  // The line for an answer, written into `el` as a pair. Returns the line.
  into(el, res, generic, opts) {
    const line = serverCopy.line(res, generic, opts);
    el.removeAttribute('data-content');
    el.replaceChildren(serverCopy.pair(line));
    return line;
  },
};
window.serverCopy = serverCopy;

function getToken() { return localStorage.getItem('clics_token'); }

// A chat page keeps the key of an unsettled turn in sessionStorage ('clics_turn_<pleId>', js/ple-chat.js)
// so a reload can resume it. Signing out (or a dead session) must not hand it to the next sign-in in this tab.
function clearChatTurnState() {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith('clics_turn_')) sessionStorage.removeItem(k);
    }
  } catch {}
}
window.clearChatTurnState = clearChatTurnState;

// Display prefs (theme, view, language, and the collapsed sidebar of the Portal and of the dashboard, which
// shares this origin's storage) survive the wipe: ending a session shouldn't reset a dark-mode user to light.
// clics_dash_sidebar is the dashboard's key; its own sign-out keeps it too (audit-dashboard/lib/auth.ts KEPT_PREFS).
function clearPortalSession() {
  clearChatTurnState();
  try {
    const keep = ['clics_theme', 'clics_view', 'clics_manual_lang', 'clics_lang', 'clics_sidebar_collapsed', 'clics_dash_sidebar']
      .map(k => [k, localStorage.getItem(k)]).filter(([, v]) => v);
    localStorage.clear();
    keep.forEach(([k, v]) => localStorage.setItem(k, v));
  } catch {}
}

// Why the reader lands on /login, by name: the sign-in page holds the line for each (login.html AUTH_NOTICES)
// and shows it as a pair, so it is in the language being read there.
function expireSession(why = 'expired') {
  try { sessionStorage.setItem('clics_auth_msg', why); } catch {}
  clearPortalSession();
  window.location.replace('/login');
}
window.expireSession = expireSession;

// The one Sign out for every Portal page. The dashboard shares this origin's storage, so the wipe
// signs it out too.
// The revoke starts before the wipe (apiFetch reads the token synchronously) and gets a short wait,
// so a slow or failing backend never keeps the session.
async function clicsSignOut() {
  let revoke;
  try { revoke = window.api.logout(); } catch {}
  clearPortalSession();
  await Promise.race([Promise.resolve(revoke).catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
  // A 401 on the revoke runs expireSession, whose "session expired" notice is wrong after a Sign out.
  try { sessionStorage.removeItem('clics_auth_msg'); } catch {}
  location.replace('/login');
}
window.clicsSignOut = clicsSignOut;

function timeoutSignal() {
  try { return AbortSignal.timeout(REQUEST_TIMEOUT_MS); } catch { return undefined; } // older browsers: no timeout
}

async function apiFetch(path, options = {}) {
  const token = getToken();
  const { onEvent, ...init } = options;
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal ?? timeoutSignal(),
    });
  } catch {
    // Network rejection OR timeout abort — return the same { error } shape callers already branch on,
    // so awaited buttons re-enable instead of staying disabled forever.
    // `code` lets a caller tell "the request never got an answer" (the server may still have acted on it,
    // and a chat turn is the case that matters) from a definite server refusal. Additive: callers that
    // only read `.error` are unaffected. What a page shows for either code is serverCopy's line, a pair.
    return { error: 'network_error', code: 'network_error' };
  }
  // Session-expiry handling — ONLY when a token was attached. An unauthenticated 401
  // (e.g. a wrong password on /auth/login) must fall through so the page shows the
  // error inline instead of bouncing through the "session expired" redirect.
  if (res.status === 401 && token) { expireSession(); return; }
  if (res.status === 204) return null;
  // A streamed reply (server-sent events): pieces go to onEvent, and the result is the final `done`
  // event's body — the same object a plain JSON answer would have been.
  if (onEvent && /text\/event-stream/i.test(res.headers.get('content-type') || '')) return readEventStream(res, onEvent);
  // Guard the body parse: Proxy or host edge 502/503 (and proxy error pages) return non-JSON HTML, which
  // would throw here and leave the caller's awaited button dead/disabled. Return the { error } shape
  // callers already branch on.
  try {
    return withHttpStatus(await res.json(), res.status);
  } catch {
    const bad = { error: 'bad_response', code: 'bad_response' };
    // Only a 413 keeps its status here: a proxy's HTML 413 is "too large to send" (js/profile-edit.js). Any
    // other non-JSON answer stays status-less, so serverCopy.mayRetry still offers Retry on it.
    return res.status === 413 ? withHttpStatus(bad, 413) : bad;
  }
}

// The HTTP status of an answer, readable as `body.httpStatus` so a caller can tell a refusal from a reply
// whatever the body holds. For a streamed turn it is the status the `done` event carries: the stream itself
// is always 200, and the route's real status travels in the event (backend/src/lib/sse.js). Not enumerable,
// so the body still spreads, serialises and compares exactly as the server sent it.
function withHttpStatus(body, status) {
  if (body && typeof body === 'object' && Number.isFinite(status)) {
    try { Object.defineProperty(body, 'httpStatus', { value: status, enumerable: false, configurable: true }); } catch {}
  }
  return body;
}

// Read a server-sent event stream: every named event but `done` (`delta` / `replace` / `status`) goes to
// onEvent in order, and the final `done` event ({ status, body }) resolves with its body, the event's status
// on it as `httpStatus` (a refusal after the stream opened arrives this way). A stream that
// breaks off before `done` is the same "no answer came back" as a dropped request (code network_error):
// the turn may or may not have been stored, and the caller settles it the same way.
async function readEventStream(res, onEvent) {
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) return { error: 'bad_response', code: 'bad_response' };
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const name = (/^event: ?(.*)$/m.exec(block) || [])[1];
        const raw = (/^data: ?(.*)$/m.exec(block) || [])[1];
        if (!name || raw == null) continue;
        let data;
        try { data = JSON.parse(raw); } catch { continue; }
        if (name === 'done') {
          try { reader.cancel(); } catch {}
          if (data && data.body) return withHttpStatus(data.body, Number(data.status));
          return { error: 'bad_response', code: 'bad_response' };
        }
        try { onEvent(name, data); } catch {}   // a rendering slip must never lose the turn's outcome
      }
    }
  } catch { /* the connection dropped mid-reply */ }
  return { error: 'network_error', code: 'network_error' };
}

// Public / unauthenticated calls (sign-up requests, OAuth, guest). These must NOT
// trigger the 401-redirect side effect, and they surface status so callers can show
// "pending" / "already requested" messages.
// With options.onEvent, a streamed answer (server-sent events, the guest turn) is read as apiFetch reads one:
// the pieces go to onEvent and the envelope carries the final `done` event, its status as `status`. A stream
// that breaks off before `done` is status 0 with { code: 'network_error' }, as a request that never got an answer.
async function publicFetch(path, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: timeoutSignal(),
    });
  } catch {
    // Network rejection — synthetic envelope (status 0) so callers' { ok, status, body }
    // branches fall through to their error display and re-enable their buttons.
    return { ok: false, status: 0, body: { error: 'network_error', code: 'network_error' } };
  }
  if (options.onEvent && /text\/event-stream/i.test(res.headers.get('content-type') || '')) {
    const body = await readEventStream(res, options.onEvent);
    const status = body && Number.isFinite(body.httpStatus) ? body.httpStatus : 0;
    return { ok: status >= 200 && status < 300, status, body };
  }
  let body = null;
  try { body = await res.json(); } catch { /* empty body */ }
  return { ok: res.ok, status: res.status, body };
}

// The signed-in user's own photo (spec #564: GET /auth/me/avatar, 200 bytes or 404) as a Blob: an <img src>
// cannot carry the bearer token. Resolves { status, blob }: 200 with the blob, 404 for no photo, any other status
// (0 when no answer came) for a failure the caller may try again. A 401 is not acted on: a photo is never worth
// a sign-out redirect, and the page's /auth/me meets an expired session anyway.
async function fetchAvatar() {
  const token = getToken();
  try {
    const res = await fetch(`${BASE}/auth/me/avatar`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store', signal: timeoutSignal() });
    return { status: res.status, blob: res.status === 200 ? await res.blob() : null };
  } catch {
    return { status: 0, blob: null };
  }
}

window.api = {
  login: (email, password) => apiFetch('/auth/login', { method: 'POST', body: { email, password } }),
  logout: () => { clearChatTurnState(); return apiFetch('/auth/logout', { method: 'POST' }); },
  me: () => apiFetch('/auth/me'),
  avatar: fetchAvatar,
  // Link a Google account to the signed-in (password/invited) user — posts the Google session token
  // with the user's existing CLICS bearer token. Returns { ok, linked_providers } or { error }.
  linkGoogle: (access_token) => apiFetch('/auth/link-google', { method: 'POST', body: { access_token } }),
  consent: (body) => apiFetch('/auth/consent', { method: 'POST', body }),
  // CREC082 ICF §4 identity verification. The national ID is sent once and never returned by any
  // endpoint — identityStatus() reports where a submission stands, not what was submitted.
  submitIdentity: (body) => apiFetch('/auth/identity/national-id', { method: 'POST', body }),
  identityStatus: () => apiFetch('/auth/identity/status'),
  pilotMode: () => apiFetch('/auth/pilot-mode'),
  // Compensation payment details (self-service): the physician's own bank/PromptPay info, stored
  // encrypted on-prem. getPaymentInfo → { payment_info, updated_at } | { payment_info: null }.
  getPaymentInfo: () => apiFetch('/auth/payment-info'),
  savePaymentInfo: (body) => apiFetch('/auth/payment-info', { method: 'POST', body }),
  createPle: (body) => apiFetch('/ples', { method: 'POST', body }),
  getPlEs: () => apiFetch('/ples'),
  getPle: (id) => apiFetch(`/ples/${id}`),
  updatePle: (id, body) => apiFetch(`/ples/${id}`, { method: 'PATCH', body }),
  deletePle: (id) => apiFetch(`/ples/${id}`, { method: 'DELETE' }),
  // With onEvent the turn asks to be streamed; the backend streams while the `chat_streaming` setting is on
  // (the default; a rescue turn arrives as status then done, with no delta), and otherwise answers in plain JSON.
  sendMessage: (id, body, onEvent) => apiFetch(`/ples/${id}/message`, { method: 'POST', body: onEvent ? { ...body, stream: true } : body, onEvent }),
  // Report an AI reply as wrong or unsafe (the CREC082 safety event log). body = { reason, note? }.
  // Resolves { ok: true } — deliberately nothing else; a repeat report answers the same.
  reportReply: (id, messageId, body) => apiFetch(`/ples/${id}/messages/${messageId}/report`, { method: 'POST', body }),
  // Reply rating (spec #545): one thumbs up or thumbs down per AI reply, changeable and removable.
  // rateReply -> 200 { rating }; clearReplyRating -> 204 (resolves null). Anything else is a failure.
  rateReply: (id, messageId, rating) => apiFetch(`/ples/${id}/messages/${messageId}/rating`, { method: 'PUT', body: { rating } }),
  clearReplyRating: (id, messageId) => apiFetch(`/ples/${id}/messages/${messageId}/rating`, { method: 'DELETE' }),
  endPle: (id, body) => apiFetch(`/ples/${id}/end`, { method: 'POST', body }),
  // CREC082 ICF §3 step 3. Submitting (or skipping) the reflection is what releases a session from
  // 'ended' into screening — the reflection is part of what gets screened.
  getReflection: (id) => apiFetch(`/ples/${id}/reflection`),
  submitReflection: (id, body) => apiFetch(`/ples/${id}/reflection`, { method: 'POST', body }),
  // ICF §3 step 4 — one per physician at the end of participation. The item wording comes from the
  // server so the portal never holds a second copy that could drift from the approved instrument.
  getAcceptability: () => apiFetch('/ples/acceptability'),
  submitAcceptability: (body) => apiFetch('/ples/acceptability', { method: 'POST', body }),
  getEvaluation: (id) => apiFetch(`/ples/${id}/evaluation`),
  // Longitudinal profile snapshots (ascending; last = most recent composite_score). Used by the
  // LPDP page and the dashboard hero's "latest score" stat.
  // ?held=1 asks for the { snapshots, held } shape. Without it the endpoint returns the bare
  // array it always has, so a cached copy of this file cannot be broken by a backend deploy.
  getLpdp: () => apiFetch('/ples/lpdp/me?held=1'),
  // Conversation folders
  getFolders: () => apiFetch('/ples/folders'),
  createFolder: (name) => apiFetch('/ples/folders', { method: 'POST', body: { name } }),
  renameFolder: (id, name) => apiFetch(`/ples/folders/${id}`, { method: 'PATCH', body: { name } }),
  deleteFolder: (id) => apiFetch(`/ples/folders/${id}`, { method: 'DELETE' }),

  // Active professional councils for the sign-up picker (public).
  councils: () => publicFetch('/auth/councils'),
  // Specialties (the layer under council) for the sign-up picker (public); ?council_id= scopes it.
  specialties: (council_id) => publicFetch('/auth/specialties' + (council_id ? `?council_id=${encodeURIComponent(council_id)}` : '')),

  // ---- Public auth flows (all return { ok, status, body }) ----
  // Public email-OTP self-signup was retired — physicians self-serve via Google
  // (oauthGoogleComplete below); A/B send invites for physicians + auditors.
  // Forgot password — ALWAYS 200 { ok:true } (never leaks whether the account exists).
  forgotPassword: (email) => publicFetch('/auth/forgot-password', { method: 'POST', body: { email } }),
  // Invite lookup → { email, role, council } (404 missing, 410 expired).
  getInvite: (token) => publicFetch(`/auth/invite/${encodeURIComponent(token)}`),
  // Accept an invite (password two-step OTP, or google). See backend contract.
  acceptInvite: (token, body) => publicFetch(`/auth/invite/${encodeURIComponent(token)}/accept`, { method: 'POST', body }),
  // Finish Google sign-in: post the Supabase session token (+ a chosen council for NEW users).
  // council_id is OMITTED when undefined — the backend zod schema rejects an explicit null,
  // and existing users must be able to complete without any council (404 if OAUTH disabled).
  oauthGoogleComplete: (access_token, council_id, specialty_id, position) => publicFetch('/auth/oauth/google/complete', {
    method: 'POST',
    body: council_id === undefined
      ? { access_token }
      : { access_token, council_id, ...(specialty_id ? { specialty_id } : {}), ...(position ? { position } : {}) },
  }),

  // ---- Dual-role: physician requests auditor rights (both return { ok, status, body }) ----
  // POST → 202 {status:'pending'} | 409 {code:'already_auditor'} | 409 {code:'pending'}.
  requestAuditor: () => publicFetch('/auth/request-auditor', { method: 'POST', token: getToken() }),
  // GET → { request: {status, reviewed_at} | null, can_audit: boolean } — drives the button state.
  getAuditorRequest: () => publicFetch('/auth/request-auditor', { token: getToken() }),

  // Guest mode (ephemeral; token is NOT stored in localStorage).
  guestStart: () => publicFetch('/guest/start', { method: 'POST' }),
  // With onEvent the turn asks to be streamed (backend routes/guest.js streams while `chat_streaming` is on, and
  // otherwise answers in plain JSON); the envelope is { ok, status, body } either way.
  guestMessage: (token, body, onEvent) => publicFetch('/guest/message', { method: 'POST', token, body: onEvent ? { ...body, stream: true } : body, onEvent }),
};
