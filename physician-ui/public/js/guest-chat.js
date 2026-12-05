// Guest mode chat — ephemeral. The token lives only in this page's memory (never
// localStorage), the history is held client-side and replayed each turn, and the
// server enforces a hard 2-prompt cap. Nothing is persisted anywhere.
let guestToken = null;
let promptsRemaining = 2;
let ended = false;
const history = []; // [{ role: 'physician'|'assistant', content }]

const messagesEl = document.getElementById('messages');
const inputEl = document.getElementById('input');
const sendBtn = document.getElementById('sendBtn');
const remainingEl = document.getElementById('remaining');
const hintEl = document.getElementById('hint');

// Interface copy written here is a pair (js/lang.js), so it follows the language switch while it is on screen;
// pick() is for the announcer, which speaks once. What the guest typed and what the AI answered is content:
// shown as it came and marked data-content. A sentence the server sent with a refusal is neither: it is never
// shown, and its line comes from GUEST_REFUSALS below or from serverCopy (js/api.js).
const pair = (th, en) => window.clicsLang.pair(th, en);
const pick = (th, en) => window.clicsLang.pick(th, en);
function srOnly(th, en) {
  const who = document.createElement('span');
  who.className = 'sr-only';
  who.innerHTML = pair(th, en);
  return who;
}
function nearBottom() { return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 80; }
function scrollToBottom() { messagesEl.scrollTop = messagesEl.scrollHeight; }
function contentSpan(text) {
  const s = document.createElement('span');
  s.setAttribute('data-content', '');
  s.textContent = text;
  return s;
}

// opts.system marks a CLIENT-generated notice (could not start, server error): not model output, so no AI chip.
// Neutral .msg-system style and an sr-only "ระบบ:" (System:); announced once through #chatLive (no role=status on
// the bubble, which would announce it a second time). Same contract as js/ple-chat.js. opts.notice = [th, en]
// is the notice's line; without it `content` is the AI's reply.
function renderMessage(role, content, refs, socratic, opts) {
  opts = opts || {};
  const div = document.createElement('div');
  div.className = role === 'physician' ? 'msg-physician' : 'msg-assistant' + (opts.system ? ' msg-system' : '');
  let spoken = '';   // what #chatLive says: content only
  if (role === 'physician') {
    div.appendChild(contentSpan(content));
  } else if (opts.notice) {
    div.innerHTML = pair(opts.notice[0], opts.notice[1]);
    spoken = pick(opts.notice[0], opts.notice[1]);
  } else {
    // The reply's text sits in its own element marked data-content (.msg-body), as in js/ple-chat.js: the
    // bubble also holds the AI chip, which is interface text.
    const body = document.createElement('div');
    body.className = 'msg-body';
    body.setAttribute('data-content', '');
    div.appendChild(body);
    const main = (content || '').replace(/\n❓[^\n]*$/, '').trim();
    // AI output is untrusted HTML once marked.parse runs it. markdownFragment (js/ui.js) sanitises and hardens
    // it; null means the libs did not load, and then we fail SAFE to plain text.
    const mdFrag = markdownFragment(main);
    if (mdFrag) body.appendChild(mdFrag); else body.textContent = main;
    spoken = plainTextOf(body) + (socratic ? ' ' + socratic : '');
    if (refs?.length) {
      const r = document.createElement('div');
      r.className = 'msg-refs';
      r.insertAdjacentHTML('beforeend', icon('paperclip', 14));
      r.append(' ');
      refs.forEach((ref, i) => {
        if (i) r.append(' · ');
        const em = document.createElement('em');
        em.setAttribute('data-content', '');
        em.textContent = ref.source ?? ref.title ?? ref;
        r.appendChild(em);
      });
      div.appendChild(r);
    }
    if (socratic) {
      const sq = document.createElement('div');
      sq.className = 'msg-socratic';
      sq.insertAdjacentHTML('beforeend', icon('help', 16));
      const sqt = document.createElement('span');
      sqt.setAttribute('data-content', '');
      sqt.textContent = ' ' + socratic;
      sq.appendChild(sqt);
      div.appendChild(sq);
    }
  }
  // Speaker label — same as the signed-in chat (js/ple-chat.js): sr-only for the physician, the visible
  // AI chip (also the screen-reader label) for the assistant. One fixed label, see AI_LABEL in js/ui.js.
  if (role === 'physician') {
    div.insertBefore(srOnly('คุณ: ', 'You: '), div.firstChild);
  } else if (opts.system) {
    div.insertBefore(srOnly('ระบบ: ', 'System: '), div.firstChild);
  } else {
    div.insertBefore(aiChip(), div.firstChild);
  }
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  // Every assistant bubble here is new (the guest chat has no stored history): announce speaker + text only.
  if (role !== 'physician') announceChat(opts.system ? pick('ระบบ', 'System') : aiSpeakerLabel(), spoken, opts.notice ? undefined : { content: true });
  return div;
}

function setRemaining(n) {
  promptsRemaining = n;
  // Visible countdown in the pill.
  n = Number(n) || 0;
  remainingEl.innerHTML = pair(`เหลือ ${n} คำถาม`, n === 1 ? '1 question left' : `${n} questions left`);
}

// What POST /guest/message refuses with, by its `reason` (backend routes/guest.js).
const GUEST_REFUSALS = {
  ended: { th: 'ครบ 2 คำถามแล้ว', en: "You've used both guest questions." },
  expired: { th: 'เซสชันผู้เยี่ยมชมหมดอายุแล้ว กรุณารีเฟรชเพื่อเริ่มใหม่', en: 'This guest session has expired. Refresh to start a new one.' },
  global_cap: { th: 'ระบบทดลองใช้งานไม่ว่างขณะนี้ กรุณาลองใหม่ภายหลัง', en: 'The trial is busy right now. Please try again later.' },
};
// The line for a refused guest turn, as [th, en].
function refusalNotice(body) {
  const line = window.serverCopy.line(body ? { error: body.error, code: body.code || body.reason, maintenance: body.maintenance } : null,
    { th: 'เกิดข้อผิดพลาด กรุณาลองใหม่', en: 'Something went wrong. Please try again.' }, { own: GUEST_REFUSALS });
  return [line.th, line.en];
}

// `notice` is the line that says why, [th, en].
function endSession(notice) {
  ended = true;
  inputEl.disabled = true;
  sendBtn.disabled = true;
  remainingEl.innerHTML = pair('ครบแล้ว', 'Done');
  if (notice) hintEl.innerHTML = pair(notice[0], notice[1]);
  // A designed "you're out" moment — show what signing up unlocks (the whole point of the trial).
  const cta = document.getElementById('guestCta');
  if (cta && !cta.childElementCount) {
    cta.innerHTML = `
      <div class="card" style="margin-bottom:0">
        <p class="eyebrow">${pair('พร้อมไปต่อ?', 'Ready for more?')}</p>
        <h2 style="font-family:var(--font-display);font-size:25px;font-weight:600;margin-bottom:4px">${pair('สมัครเพื่อปลดล็อกการเรียนรู้เต็มรูปแบบ', 'Sign up to unlock the full experience')}</h2>
        <div style="display:flex;flex-direction:column;gap:14px;margin:18px 0;">
          <div class="consent-point">${icon('folder', 22)}<div><b>${pair('บันทึกประวัติการเรียนรู้', 'Saved learning history')}</b><p>${pair('เก็บทุก Episode จัดเป็นโฟลเดอร์ กลับมาทบทวนได้', 'Keep every episode, sorted into folders, and come back to it.')}</p></div></div>
          <div class="consent-point">${icon('shield', 22)}<div><b>${pair('เครดิต CPD / CME', 'CPD / CME credit')}</b><p>${pair('คะแนน PIS-7 ที่นับเป็นหน่วยกิตการศึกษาต่อเนื่อง', 'PIS-7 scores that count toward continuing-education credit.')}</p></div></div>
          <div class="consent-point">${icon('checkCircle', 22)}<div><b>${pair('ติดตามความก้าวหน้า', 'Track your progress')}</b><p>${pair('ดูพัฒนาการการให้เหตุผลทางคลินิกของคุณตามเวลา', 'Watch your clinical reasoning improve over time.')}</p></div></div>
        </div>
        <a href="/login" class="btn btn-primary btn-lg" style="width:100%">${pair('สมัครด้วย Google', 'Sign up with Google')}</a>
      </div>`;
    cta.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }
}

async function start() {
  sendBtn.disabled = true;
  const res = await api.guestStart();
  if (res.ok && res.body?.token) {
    guestToken = res.body.token;
    setRemaining(res.body.max_prompts ?? 2);
    sendBtn.disabled = false;
    inputEl.focus();
  } else {
    // Don't dead-end with the send button stuck disabled and no session — tell the guest how to retry.
    const busy = res.status === 429 || res.status === 503;
    const closed = !!res.body && res.body.maintenance === true;
    renderMessage('assistant', '', null, null, { system: true, notice: closed ? refusalNotice(res.body) : busy
      ? ['ระบบทดลองใช้งานไม่ว่างขณะนี้ กรุณารีเฟรชเพื่อลองใหม่', 'The trial is busy right now. Please refresh to try again.']
      : ['ไม่สามารถเริ่มเซสชันผู้เยี่ยมชมได้ กรุณารีเฟรช', 'Could not start a guest session. Please refresh to try again.'] });
  }
}

async function send() {
  if (ended) return;
  const message = inputEl.value.trim();
  if (!message || !guestToken) return;
  sendBtn.disabled = true; inputEl.value = '';
  const bubble = renderMessage('physician', message);
  history.push({ role: 'physician', content: message });

  // Lock the box for the length of the turn (readOnly keeps focus): the failed text goes back on error and
  // nothing the guest types meanwhile can be overwritten. Always released, even if drawing the reply throws.
  inputEl.readOnly = true; inputEl.setAttribute('aria-busy', 'true');
  try {
    const language = /[฀-๿]/.test(message) ? 'th' : 'en';
    // The same typing bubble as /ple-chat (deliverTurn in js/ple-chat.js): the AI chip, the dots, and under them
    // the one "Thinking…" line, which liveReply (js/live-reply.js) draws and announces once.
    const loading = document.createElement('div');
    loading.className = 'msg-assistant';
    loading.appendChild(aiChip());
    loading.insertAdjacentHTML('beforeend', '<div class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></div>');
    messagesEl.appendChild(loading);
    const disarmSlow = armSlowNote(loading, scrollToBottom);
    // Streamed (backend setting chat_streaming): the bubble becomes the reply as it arrives. Whatever happens, the
    // final answer below is drawn exactly as a whole reply always was, from its content. A turn answered whole
    // (plain JSON) keeps the indicator until that answer arrives.
    const live = liveReply(loading, { disarmSlow, nearBottom, scrollToBottom });
    scrollToBottom();

    // Send all but the just-pushed message as history; the message goes in `message`.
    const priorHistory = history.slice(0, -1);
    const res = await api.guestMessage(guestToken, { message, language, history: priorHistory }, live.onEvent);
    disarmSlow();
    loading.remove();

    if (res.ok && res.body?.content) {
      renderMessage('assistant', res.body.content, res.body.refs, res.body.socratic_question);
      history.push({ role: 'assistant', content: res.body.content });
      setRemaining(res.body.prompts_remaining ?? 0);
      if (res.body.session_ended) {
        endSession(['ครบ 2 คำถามแล้ว', "You've used both guest questions."]);
      } else {
        sendBtn.disabled = false; inputEl.focus();
      }
    } else if (res.status === 403) {
      endSession(refusalNotice(res.body));
    } else {
      renderMessage('assistant', '', null, null, { system: true, notice: refusalNotice(res.body) });
      setRemaining(promptsRemaining); // unchanged display
      history.pop();                  // the turn failed — drop it so a retry doesn't duplicate the turn
      bubble.remove();                // ...and its bubble, so the re-send shows the question once (nothing is stored here)
      inputEl.value = message;        // restore the typed text so the guest can retry
      sendBtn.disabled = false;
    }
  } finally {
    inputEl.readOnly = false; inputEl.removeAttribute('aria-busy');
  }
}

sendBtn.addEventListener('click', send);
inputEl.addEventListener('keydown', e => {
  // Same rule as /ple-chat (enterSends in js/ui.js): desktop Enter sends; touch Enter is a newline, Send submits;
  // never during IME composition.
  if (enterSends(e)) { e.preventDefault(); send(); }
});

start();
