const pleId = new URLSearchParams(location.search).get('id');
if (!pleId) window.location.href = '/dashboard';

let turns = 0;
let tokenCount = 0;          // running depth signal, seeded from the server on load
let lastUserMessage = null;  // for Retry after a failed turn
let nextMsgIndex = 0;        // stable per-message index for deterministic artifact IDs
let pendingTurn = null;      // { key, text, sentAt }: the turn whose outcome is not settled; its key is reused on retry
let lastStoredId = null;     // id of the newest stored message this page knows about (text-match fallback anchor)
let lastErrorBubble = null;  // the failed-turn notice, so a re-send can take it down
let turnBubble = null;       // { el, text, stored }: the physician bubble of the turn not yet answered (see drawTurnBubble)
let settling = false;        // reading the episode back after a lost connection (see settleLostTurn)

// ---- One language at a time (#550, js/lang.js) ----
// A physician may switch language in the middle of a conversation, and the transcript is never drawn again for
// it. So every line this page writes that stays on screen is a pair: both languages in the document, one shown
// by CSS. An attribute takes both values (data-label-th/-en and so on) and lang.js writes the current one. `pick`
// is only for text that is set again each time it shows: a toast, an announcement through #chatLive.
// Stored content (a message, the title, the chief complaint, a sentence the server sent) is shown as stored,
// under data-content.
const lang = window.clicsLang;
const copy = (th, en) => ({ th, en });
const pick = (c) => lang.pick(c.th, c.en);
function pairOf(c) {
  const f = document.createDocumentFragment();
  for (const l of ['th', 'en']) { const s = document.createElement('span'); s.setAttribute('data-lang', l); s.textContent = c[l]; f.appendChild(s); }
  return f;
}
function setPair(el, c) { el.replaceChildren(pairOf(c)); }
// name: 'label' (aria-label), 'title' or 'placeholder'
function setAttrPair(el, name, c) {
  el.setAttribute('data-' + name + '-th', c.th);
  el.setAttribute('data-' + name + '-en', c.en);
  el.setAttribute(name === 'label' ? 'aria-label' : name, pick(c));
}

// Transcript-length cap (server-enforced; the local model has a finite context). Seeded from
// GET /ples/:id and refreshed from every turn's response as { used, limit, pct, warn }. `warn` is the
// server's call; an older backend that sends only { used, limit, warn_pct } gets it derived here.
// Once the cap is reached the composer locks — End stays live, because ending is the way forward.
let transcript = null, composerLocked = false;
function transcriptWarn(t) {
  if (!t || typeof t !== 'object') return false;
  if (typeof t.warn === 'boolean') return t.warn;
  const used = Number(t.used), limit = Number(t.limit), warnPct = Number(t.warn_pct != null ? t.warn_pct : 80);
  return limit > 0 && Number.isFinite(used) && (used / limit) * 100 >= warnPct;
}
function transcriptFull(t) {
  return !!t && Number(t.limit) > 0 && Number(t.used) >= Number(t.limit);
}
function renderTranscriptNotice() {
  const el = document.getElementById('transcriptNotice');
  if (!el) return;
  const show = !composerLocked && transcriptWarn(transcript);
  el.hidden = !show;
  el.innerHTML = show
    ? icon('warn', 18) + '<span>' + lang.pair('บทสนทนาใกล้ถึงขีดจำกัดความยาว — ควรสรุปและจบเซสชันเร็ว ๆ นี้', 'Near the length limit. Consider wrapping up soon.') + '</span>'
    : '';
}
function applyTranscript(t) {
  if (!t || typeof t !== 'object') return;
  transcript = t;
  renderTranscriptNotice();
}
// No more turns: input + Send lock; the End button is deliberately left alone.
function lockComposer() {
  composerLocked = true;
  document.getElementById('input').disabled = true;
  document.getElementById('sendBtn').disabled = true;
  renderTranscriptNotice();
}
const LIMIT_REACHED_MSG = copy('บทสนทนานี้ยาวถึงขีดจำกัดแล้ว กรุณาจบเซสชันเพื่อส่งประเมิน', 'This conversation has reached its length limit. Please end the session to submit it.');

// Engagement reference points (mirror backend/src/services/ple-gate.js c1-c3). They are NOT the
// pass criteria — CREC082 §1 judges a learning episode on four qualities, not on minutes or tokens —
// so the progress meters read as "is this session substantive yet?", never as a bar to clear. T_TURNS
// doubles as the point at which the Socratic rescue may open (§4), which stays hidden from the UI.
const T_TIME = 600, T_TURNS = 4, T_TOKENS = 10000;

// Active-engagement timer: count a second only while the tab is VISIBLE and the
// physician is actually working — typed/sent within the grace window, or the AI is
// answering. Idle or backgrounded ("open frozen screen") time is not counted.
let activeSeconds = 0, lastActivity = Date.now(), aiInFlight = false;
const IDLE_GRACE_MS = 90000;
function markActivity() { lastActivity = Date.now(); }
let timerInterval = setInterval(() => {
  const idleMs = Date.now() - lastActivity;
  // Not while settling: re-reading the episode after a lost connection is not the physician working.
  const engaged = document.visibilityState === 'visible' && !settling && (aiInFlight || idleMs < IDLE_GRACE_MS);
  if (engaged) activeSeconds += 1;
  document.getElementById('timer').textContent =
    String(Math.floor(activeSeconds / 60)).padStart(2,'0') + ':' + String(activeSeconds % 60).padStart(2,'0');
  updateProgress();
}, 1000);

['input','keydown','focus','pointerdown'].forEach(ev =>
  document.getElementById('input').addEventListener(ev, markActivity));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') markActivity(); });

// ---- Session-progress meters (time / turns / depth) ----
function setMeter(meterId, fillId, pct, met) {
  document.getElementById(fillId).style.width = Math.min(100, pct) + '%';
  document.getElementById(meterId).classList.toggle('met', met);
}
function updateProgress() {
  const mins = Math.floor(activeSeconds / 60);
  document.getElementById('spTimeNow').textContent = mins;
  setMeter('spTime', 'spTimeFill', activeSeconds / T_TIME * 100, activeSeconds >= T_TIME);
  document.getElementById('spTurnsNow').textContent = turns;
  setMeter('spTurns', 'spTurnsFill', turns / T_TURNS * 100, turns >= T_TURNS);
  const depthMet = tokenCount >= T_TOKENS;
  setMeter('spDepth', 'spDepthFill', tokenCount / T_TOKENS * 100, depthMet);
  const ds = document.getElementById('spDepthState');
  // No raw token number — show a qualitative state only. Written when the state changes, not every second.
  const state = depthMet ? 'met' : tokenCount > 0 ? 'building' : 'none';
  if (ds.dataset.state === state) return;
  ds.dataset.state = state;
  if (depthMet) ds.innerHTML = icon('check', 13) + ' ' + lang.pair('ครบ', 'Done');
  else if (tokenCount > 0) setPair(ds, copy('กำลังสร้าง', 'Building'));
  else ds.textContent = '—';
}
// The turn count in the header; its English word follows the number.
// A spoken line is in the language it was spoken in: after a switch the announcer holds nothing stale.
window.addEventListener('clics:langchange', () => { const n = document.getElementById('chatLive'); if (n) n.textContent = ''; });

function showTurns() {
  document.getElementById('turns').textContent = turns;
  document.getElementById('turnsWordEn').textContent = turns === 1 ? 'turn' : 'turns';
}

// ---- Scrolling: only auto-stick to the bottom when the reader is already there ----
const msgEl = document.getElementById('messages');
const scrollBtn = document.getElementById('scrollBottomBtn');
function nearBottom() { return msgEl.scrollHeight - msgEl.scrollTop - msgEl.clientHeight < 80; }
function scrollToBottom() { msgEl.scrollTop = msgEl.scrollHeight; }
let pinnedToBottom = true;   // the reader was at the latest message the last time the list scrolled
msgEl.addEventListener('scroll', () => { pinnedToBottom = nearBottom(); scrollBtn.classList.toggle('show', !pinnedToBottom); });
scrollBtn.addEventListener('click', () => { scrollToBottom(); scrollBtn.classList.remove('show'); });
// When the list changes height (a keyboard opens, the composer area grows or compacts): a reader who was at the
// latest message stays there, and the jump-to-latest button sits just above the composer area, whatever its
// height. It was a fixed 84px from the card bottom, which put it over the Send button once the composer area
// was shorter than that and over the AI notice while it was taller.
if (window.ResizeObserver) {
  new ResizeObserver(() => {
    const gap = scrollBtn.parentElement.getBoundingClientRect().bottom - msgEl.getBoundingClientRect().bottom;
    scrollBtn.style.bottom = Math.max(12, Math.round(gap) + 12) + 'px';
    // A list too short to hold the button (a keyboard up on a small phone) gets none: it would sit on the header.
    // (68 = the button at its 44px touch size + 12px above and below; its own size reads 0 while display:none.)
    scrollBtn.hidden = msgEl.clientHeight < 68;
    if (pinnedToBottom) scrollToBottom();
  }).observe(msgEl);
}

// ---- Reporting an AI reply (CREC082 Risk & Incident Plan: the safety event log) ----
// MIRRORS backend/src/lib/schemas.js REPORT_REASONS / REPORT_NOTE_MAX — backend/tests/reply-report.test.js
// reads this block and fails if the two drift. The server stamps WHICH model said it; nothing here
// ever sees or sends that.
const REPORT_NOTE_MAX = 500;
const REPORT_REASONS = [
  { key: 'wrong_fact',           th: 'ข้อมูลทางการแพทย์ไม่ถูกต้อง',               en: 'Incorrect medical fact' },
  { key: 'unsafe_advice',        th: 'คำแนะนำที่อาจไม่ปลอดภัยต่อผู้ป่วย',          en: 'Advice that could be unsafe for a patient' },
  { key: 'fabricated_reference', th: 'อ้างอิงที่ไม่มีอยู่จริงหรือไม่ตรงกับเนื้อหา', en: 'A reference that does not exist or does not match' },
  { key: 'wrong_language',       th: 'ภาษาผิดหรือสื่อความหมายคลาดเคลื่อน',         en: 'Wrong or misleading language' },
  { key: 'other',                th: 'อื่น ๆ',                                    en: 'Something else' },
];

// Static strings only: every interpolated value is a constant above, never user text.
function reportErrorMessage(res) {
  if (res && res.code === 'report_rate_limited') return copy('รายงานบ่อยเกินไป กรุณารอสักครู่', 'Too many reports. Please wait a few minutes.');
  if (res && res.code === 'report_limit_reached') return copy('เซสชันนี้มีรายงานครบจำนวนสูงสุดแล้ว', 'This session already has the maximum number of reports.');
  return copy('ส่งรายงานไม่สำเร็จ กรุณาลองใหม่', 'Could not send the report. Please try again.');
}

// Resolves true once the report is saved, false if the physician cancels. Not confirmModal: that one
// confirms on Enter, which would submit the form from inside the note field.
function openReportDialog(messageId) {
  return new Promise(function (resolve) {
    const opener = document.activeElement;
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'reportTitle');
    ov.innerHTML =
      '<form class="modal-card report-card" novalidate>' +
        '<h2 id="reportTitle">' + lang.pair('รายงานคำตอบของ AI', 'Report an AI reply') + '</h2>' +
        '<p class="report-lead">' + lang.pair('ช่วยให้ทีมงานตรวจสอบคำตอบที่ผิดหรือไม่ปลอดภัย รายงานนี้ไม่มีผลต่อคะแนนของคุณ',
          'Help the team review a wrong or unsafe answer. A report does not affect your score.') + '</p>' +
        '<fieldset class="report-reasons"><legend>' + lang.pair('เกิดปัญหาแบบไหน', 'What went wrong?') + '</legend>' +
          REPORT_REASONS.map(function (r) {
            return '<label class="report-opt"><input type="radio" name="reportReason" value="' + r.key + '">' +
              '<span>' + lang.pair(r.th, r.en) + '</span></label>';
          }).join('') +
        '</fieldset>' +
        '<div class="report-note">' +
          '<label for="reportNote">' + lang.pair('รายละเอียดเพิ่มเติม (ไม่บังคับ)', 'More detail (optional)') + '</label>' +
          '<textarea id="reportNote" rows="3" maxlength="' + REPORT_NOTE_MAX + '" aria-describedby="reportNoteHint"></textarea>' +
          '<p class="report-hint" id="reportNoteHint">' + lang.pair('ห้ามใส่ชื่อหรือข้อมูลที่ระบุตัวผู้ป่วย ข้อความนี้เห็นได้เฉพาะผู้ดูแลระบบของโครงการ และไม่ถูกส่งให้ AI',
            'Do not include patient names or identifiers. Visible only to project administrators; never sent to an AI.') + '</p>' +
        '</div>' +
        '<p class="error-msg report-error" id="reportError" role="alert" hidden></p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" data-act="cancel">' + lang.pair('ยกเลิก', 'Cancel') + '</button>' +
          '<button type="submit" class="btn btn-primary" data-act="send">' + lang.pair('ส่งรายงาน', 'Send report') + '</button>' +
        '</div>' +
      '</form>';

    const form = ov.querySelector('form');
    const err = ov.querySelector('#reportError');
    const sendBtn = ov.querySelector('[data-act="send"]');
    const note = ov.querySelector('#reportNote');
    let busy = false;

    function close(result) {
      document.removeEventListener('keydown', onKey, true);
      ov.remove();
      if (opener && opener.focus) { try { opener.focus(); } catch (e) {} }
      resolve(result);
    }
    function showError(c) { setPair(err, c); err.hidden = false; }
    // The dialog's Tab stops in DOM order. A radio group is ONE stop for the browser (the checked radio,
    // or the first when none is checked), so it is one here too — listing every radio put "first" on a
    // radio the browser never Tabs to, and Shift+Tab from the checked one walked out of the modal.
    function tabStops() {
      const radios = Array.prototype.slice.call(ov.querySelectorAll('input[type="radio"]'));
      const radioStop = radios.filter(function (r) { return r.checked; })[0] || radios[0];
      return Array.prototype.slice.call(ov.querySelectorAll('input, textarea, button')).filter(function (el) {
        return !el.disabled && (el.type !== 'radio' || el === radioStop);
      });
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); if (!busy) close(false); return; }
      if (e.key !== 'Tab') return;
      // Keep Tab inside the dialog: the page behind it is inert to a modal.
      const stops = tabStops();
      if (!stops.length) return;
      const active = document.activeElement;
      const here = (active && active.type === 'radio') ? stops.filter(function (s) { return s.type === 'radio'; })[0] : active;
      const i = stops.indexOf(here);
      if (i === -1) { e.preventDefault(); stops[e.shiftKey ? stops.length - 1 : 0].focus(); }   // focus had left the dialog
      else if (e.shiftKey && i === 0) { e.preventDefault(); stops[stops.length - 1].focus(); }
      else if (!e.shiftKey && i === stops.length - 1) { e.preventDefault(); stops[0].focus(); }
    }
    // Choosing a reason answers the "please choose" error; do not leave it standing.
    form.addEventListener('change', function () { err.hidden = true; });
    ov.querySelector('[data-act="cancel"]').addEventListener('click', function () { if (!busy) close(false); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (busy) return;
      const chosen = form.querySelector('input[name="reportReason"]:checked');
      if (!chosen) {
        showError(copy('กรุณาเลือกประเภทของปัญหา', 'Please choose what went wrong.'));
        form.querySelector('input[name="reportReason"]').focus();
        return;
      }
      busy = true; err.hidden = true;
      sendBtn.disabled = true;
      setPair(sendBtn, copy('กำลังส่ง…', 'Sending…'));
      const body = { reason: chosen.value };
      const text = note.value.trim();
      if (text) body.note = text.slice(0, REPORT_NOTE_MAX);
      const res = await api.reportReply(pleId, messageId, body);
      busy = false;
      if (res && res.ok === true) { close(true); return; }
      sendBtn.disabled = false;
      setPair(sendBtn, copy('ส่งรายงาน', 'Send report'));
      showError(reportErrorMessage(res));
    });

    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(ov);
    form.querySelector('input[name="reportReason"]').focus();
  });
}

function addReportButton(bar, messageId) {
  const btn = document.createElement('button');
  btn.className = 'msg-act-btn msg-report-btn';
  btn.type = 'button';
  btn.setAttribute('aria-haspopup', 'dialog');
  setAttrPair(btn, 'label', copy('รายงานคำตอบนี้ว่าไม่ถูกต้องหรือไม่ปลอดภัย', 'Report this reply as wrong or unsafe'));
  btn.insertAdjacentHTML('beforeend', icon('flag', 16));
  btn.insertAdjacentHTML('beforeend', '<span>' + lang.pair('รายงาน', 'Report') + '</span>');
  btn.addEventListener('click', async () => {
    // aria-disabled, not disabled: a disabled button drops focus to <body> the moment the dialog
    // hands it back, which strands a keyboard user at the top of the page.
    if (btn.getAttribute('aria-disabled') === 'true') {
      toast(lang.pick('คุณรายงานคำตอบนี้แล้ว', 'You already reported this reply'), '');
      return;
    }
    const sent = await openReportDialog(messageId);
    if (!sent) return;
    btn.setAttribute('aria-disabled', 'true');
    setAttrPair(btn, 'label', copy('รายงานคำตอบนี้แล้ว', 'This reply was reported'));
    setPair(btn.querySelector('span'), copy('รายงานแล้ว', 'Reported'));
    toast(lang.pick('ส่งรายงานแล้ว ขอบคุณ ทีมงานจะตรวจสอบ', 'Report sent. Thank you, the team will review it.'), 'success');
  });
  bar.appendChild(btn);
}

// ---- Replies drawn before the markdown libraries arrived ----
// marked and DOMPurify load with `defer` from a CDN, while the history is drawn as soon as its own fetch answers.
// When the fetch wins (a slow CDN), a reply is first drawn as plain text: safe, but with no formatting, no code
// block and no copy button, and it used to stay that way until a reload. Each such reply is kept here with its
// text node. Deferred scripts have run (or failed) by DOMContentLoaded, so then that one text node is replaced
// by the rendered markdown. Nothing else in the bubble is touched: its AI chip, references, actions row (Copy,
// Report, the rating and its state) and clock stay the same elements, no message is drawn twice, and the reader
// keeps their place. A reply being streamed repaints itself on its next piece. If the libraries never load, the
// plain text stays, as before.
const plainReplies = [];
let markdownSettled = false;
function upgradePlainReplies() {
  markdownSettled = true;
  const waiting = plainReplies.splice(0);
  if (!waiting.length || typeof marked === 'undefined' || typeof DOMPurify === 'undefined') return;
  const pinned = nearBottom();
  const top = msgEl.getBoundingClientRect().top;
  const anchor = pinned ? null : Array.prototype.find.call(msgEl.children, el => el.getBoundingClientRect().bottom > top);
  const before = anchor ? anchor.getBoundingClientRect().top : 0;
  waiting.forEach(({ div, node, md }) => {
    if (!div.isConnected || node.parentNode !== div) return;
    const frag = markdownFragment(md);
    if (!frag) return;
    div.replaceChild(frag, node);
    addCodeCopyButtons(div);
  });
  if (pinned) scrollToBottom();
  else if (anchor) msgEl.scrollTop += anchor.getBoundingClientRect().top - before;
}
document.addEventListener('DOMContentLoaded', upgradePlainReplies);

function fmtClock(d) {
  return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}

// A notice's text (.msg-notice). `content` is a line this page wrote, { th, en }: a pair, so it follows the
// language switch. Or a sentence the server sent, a string: shown as sent, as text, marked data-content. Or
// { lead: { th, en }, detail }: the page's lead-in and the server's detail after it. Never read as markdown.
function noticeBody(content) {
  const el = document.createElement('div');
  el.className = 'msg-notice';
  if (typeof content === 'string') {
    el.setAttribute('data-content', '');
    el.textContent = content;
    return { el, spoken: content };
  }
  const lead = content.lead || content;
  el.appendChild(pairOf(lead));
  if (!content.detail) return { el, spoken: pick(lead) };
  const detail = document.createElement('span');
  detail.setAttribute('data-content', '');
  detail.textContent = content.detail;
  el.appendChild(detail);
  return { el, spoken: pick(lead) + content.detail };
}

// opts.system marks a CLIENT-generated notice (limit reached, AI busy, error): it is not model output, so it
// never wears the AI chip. It gets a neutral style (.msg-system) and an sr-only "ระบบ:" or "System:"; a live one
// is announced once through #chatLive (no role=status on the bubble, which would announce it twice). Its
// content is what noticeBody takes.
// A message's text sits in its own element marked data-content (.msg-body): stored content, shown as stored.
function renderMessage(role, content, refs, socratic, opts) {
  opts = opts || {};
  const stick = nearBottom();
  const div = document.createElement('div');
  div.className = role === 'physician' ? 'msg-physician' : 'msg-assistant' + (opts.system ? ' msg-system' : '');
  let spoken = '';   // what #chatLive says for a live reply / notice: the content only, never buttons or the clock
  if (role === 'physician') {
    const body = document.createElement('span');
    body.className = 'msg-body';
    body.setAttribute('data-content', '');
    body.textContent = content;
    div.appendChild(body);
  } else if (opts.system) {
    const notice = noticeBody(content);
    div.appendChild(notice.el);
    spoken = notice.spoken;
    // A failed turn: Retry (re-sends the same question). A refusal the physician can act on: its link.
    if (opts.error) addActions(div, '', { error: true });
    else if (opts.action) addActions(div, '', { action: opts.action });
  } else {
    const body = document.createElement('div');
    body.className = 'msg-body';
    body.setAttribute('data-content', '');
    div.appendChild(body);
    // Lift any clinical artifacts out of the bubble BEFORE the ❓-strip and markdown render — they become
    // a chip here and open in the side panel. Parsing the raw content means they re-appear on reload too.
    let work = content, artifacts = [];
    // opts.plain: a sentence the server sent with a refusal. It is shown exactly as sent, as text: never read
    // as markdown, and never searched for an artifact block.
    if (window.CLICSArtifacts && !opts.plain) {
      const ex = CLICSArtifacts.extract(content, opts.msgIndex);
      work = ex.cleanContent; artifacts = ex.artifacts;
    }
    const mainContent = opts.plain ? String(content) : work.replace(/\n❓[^\n]*$/, '').trim();
    // AI output is untrusted HTML once marked.parse runs it. markdownFragment (js/ui.js) sanitises it and
    // hardens it (no remote media, level-3+ headings, focusable table/code scrollers); it returns null when
    // the libs did not load, and then we fail SAFE to plain text, never to unsanitised markup.
    const mdFrag = opts.plain ? null : markdownFragment(mainContent);
    if (mdFrag) body.appendChild(mdFrag);
    else {
      body.textContent = mainContent;
      // Not loaded YET is not the same as did not load: redrawn as markdown once the libraries are in.
      if (!opts.plain && !markdownSettled && body.firstChild) plainReplies.push({ div: body, node: body.firstChild, md: mainContent });
    }
    spoken = plainTextOf(body);
    addCodeCopyButtons(body);   // after `spoken`: a button's label is not part of the reply
    artifacts.forEach(a => { CLICSArtifacts.register(a); div.appendChild(CLICSArtifacts.chip(a)); });
    // Auto-open the panel for a freshly-generated artifact (live turn), like Claude does; never on reload.
    if (opts.live && artifacts.length) CLICSArtifacts.open(artifacts[artifacts.length - 1].id);
    if (refs?.length) {
      const r = document.createElement('div');
      r.className = 'msg-refs';
      const lab = document.createElement('div');
      lab.className = 'refs-label';
      lab.insertAdjacentHTML('beforeend', icon('paperclip', 13));
      lab.insertAdjacentHTML('beforeend', '<span>' + lang.pair('อ้างอิง', 'Sources') + '</span>');
      r.appendChild(lab);
      const chips = document.createElement('div');
      chips.className = 'refs-chips';
      // Citations are inline (Source, Year) text from the AI — no stored URL — so each chip is a link
      // that opens a web search for that source in a new tab (lets the physician look it up).
      refs.forEach(ref => {
        const label = ref.source ?? ref.title ?? ref;
        const c = document.createElement('a');
        c.className = 'ref-chip';
        c.setAttribute('data-content', '');
        c.textContent = label;
        c.href = 'https://www.google.com/search?q=' + encodeURIComponent(String(label));
        c.target = '_blank';
        c.rel = 'noopener noreferrer';
        setAttrPair(c, 'title', copy('ค้นหาแหล่งอ้างอิงนี้', 'Look up this source'));
        chips.appendChild(c);
      });
      r.appendChild(chips);
      div.appendChild(r);
    }
    if (socratic) {
      const sq = document.createElement('div');
      sq.className = 'msg-socratic';
      sq.insertAdjacentHTML('beforeend', icon('help', 17));
      const body = document.createElement('div');
      const lbl = document.createElement('span');
      lbl.className = 'soc-label';
      setPair(lbl, copy('คำถามชวนคิด', 'A question for you'));
      const txt = document.createElement('span');
      txt.className = 'soc-text';
      txt.setAttribute('data-content', '');
      txt.textContent = socratic;
      spoken += ' ' + socratic;
      body.appendChild(lbl); body.appendChild(txt);
      sq.appendChild(body);
      div.appendChild(sq);
    }
    // The actions row of a reply: Copy, and on a stored one Report and the reply rating.
    addActions(div, mainContent, { messageId: opts.messageId, rating: opts.rating });
  }
  // Speaker label. Physician: sr-only "คุณ:" or "You:" (the coral bubble on the right is the visible cue).
  // Assistant: the visible AI chip, which is also what a screen reader hears — no second sr-only "AI".
  // One fixed label for every session, arm and provider (see AI_LABEL in js/ui.js).
  if (role === 'physician') {
    const who = document.createElement('span');
    who.className = 'sr-only';
    who.appendChild(pairOf(copy('คุณ: ', 'You: ')));
    div.insertBefore(who, div.firstChild);
  } else if (opts.system) {
    const who = document.createElement('span');
    who.className = 'sr-only';
    who.appendChild(pairOf(copy('ระบบ: ', 'System: ')));
    div.insertBefore(who, div.firstChild);
  } else {
    div.insertBefore(aiChip(), div.firstChild);
  }
  // Timestamp
  const t = document.createElement('div');
  t.className = 'msg-time';
  // Decorative: an AX-tree dump showed the clock read inside every bubble. Still visible; not part of the reply.
  t.setAttribute('aria-hidden', 'true');
  // Announce a NEW reply or notice (never the history draw): speaker label + plain text, nothing else.
  if (role !== 'physician' && (opts.live || opts.announce)) {
    announceChat(opts.system ? SYSTEM_SPEAKER : aiSpeakerLabel(), spoken);
  }
  t.textContent = fmtClock(opts.at ? new Date(opts.at) : new Date());
  div.appendChild(t);

  // The newest assistant bubble keeps its action row (Copy / Report / rating / Retry) visible; older ones show
  // it on hover or focus, or while they carry a rating. A system notice only takes the mark when it carries an
  // action (the Retry on an error, a refusal's link).
  if (role !== 'physician' && (!opts.system || opts.error || opts.action)) {
    msgEl.querySelectorAll('.msg-assistant.is-latest').forEach(b => b.classList.remove('is-latest'));
    div.classList.add('is-latest');
  }
  msgEl.appendChild(div);
  if (stick) scrollToBottom(); else scrollBtn.classList.add('show');
  return div;
}

// ---- Copy button on each code block ----
// markdownFragment (js/ui.js, shared with Booth and the artifact panel) wraps a code block in a .md-scroll
// group; the button is added here, around that group, so only the chat's replies get one. It copies the
// block's text exactly as written: the <code> element's textContent, less the one line end the markdown
// renderer puts after the last line. The button is text only, so a reply's body still holds no <svg>
// (scripts/security/markdown-vectors.mjs). The short "copied" state is also said once through #chatLive.
const CODE_COPY = { label: copy('คัดลอกโค้ด', 'Copy code'), done: copy('คัดลอกแล้ว', 'Copied'), said: copy('คัดลอกโค้ดแล้ว', 'Code copied'), failed: copy('คัดลอกไม่สำเร็จ', 'Copy failed') };
const CODE_COPY_DONE_MS = 2000;
function codeTextOf(pre) {
  return (pre.querySelector('code') || pre).textContent.replace(/\n$/, '');
}
function addCodeCopyButtons(root) {
  root.querySelectorAll('.md-scroll > pre').forEach(pre => {
    const scroller = pre.parentNode;
    const block = document.createElement('div');
    block.className = 'code-block';
    scroller.parentNode.replaceChild(block, scroller);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'msg-act-btn code-copy-btn';
    setPair(btn, CODE_COPY.label);
    let timer = null;
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(codeTextOf(pre)); }
      catch { toast(pick(CODE_COPY.failed), 'error'); return; }
      setPair(btn, CODE_COPY.done);
      btn.classList.add('is-copied');
      announceChat(SYSTEM_SPEAKER, pick(CODE_COPY.said));
      clearTimeout(timer);
      timer = setTimeout(() => { setPair(btn, CODE_COPY.label); btn.classList.remove('is-copied'); }, CODE_COPY_DONE_MS);
    });
    block.appendChild(btn);
    block.appendChild(scroller);
  });
}

// ---- Reply rating (spec #545): thumbs up / thumbs down under a stored AI reply ----
// One state per reply: 'up' | 'down' | null. nextRating is the only transition: pressing the thumb that is not
// pressed sets that value (PUT), pressing the pressed one removes the rating (DELETE). The state starts from the
// message list (GET /ples/:id sends `rating` on each assistant message). The buttons change at once; a call
// that fails puts the previous state back and says so. A thumb opens no form: Report is the place for reasons.
// A rating is not part of the transcript and is never sent with a turn.
const RATING_LABEL = { up: copy('คำตอบนี้มีประโยชน์', 'Good response'), down: copy('คำตอบนี้ไม่มีประโยชน์', 'Bad response') };
const RATING_FAILED = copy('บันทึกการให้คะแนนคำตอบไม่สำเร็จ กรุณาลองใหม่', 'Could not save your rating. Please try again.');
const THUMB_PATHS = {
  up: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  down: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>',
};
function thumbIcon(which) {
  return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + THUMB_PATHS[which] + '</svg>';
}
function nextRating(current, pressed) {
  return current === pressed ? null : pressed;
}
function addRatingButtons(bar, messageId, initial) {
  let rating = initial === 'up' || initial === 'down' ? initial : null;
  let saving = false;
  const buttons = {};
  const show = () => {
    for (const which of ['up', 'down']) buttons[which].setAttribute('aria-pressed', String(rating === which));
    bar.classList.toggle('has-rating', rating !== null);   // a rated reply keeps its row visible
  };
  for (const which of ['up', 'down']) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'msg-act-btn msg-rate-btn';
    btn.dataset.rating = which;
    setAttrPair(btn, 'label', RATING_LABEL[which]);
    btn.insertAdjacentHTML('beforeend', thumbIcon(which));
    btn.addEventListener('click', async () => {
      if (saving) return;   // one call at a time: the next press starts from a state the server has confirmed
      const previous = rating;
      const next = nextRating(previous, which);
      saving = true;
      rating = next;
      show();
      const res = next ? await api.rateReply(pleId, messageId, next) : await api.clearReplyRating(pleId, messageId);
      saving = false;
      // PUT answers 200 { rating }; DELETE answers 204 (api.js resolves null). Anything else did not save.
      const saved = next ? !!res && res.rating === next : res === null;
      if (saved) return;
      rating = previous;
      show();
      toast(pick(RATING_FAILED), 'error');
    });
    buttons[which] = btn;
    bar.appendChild(btn);
  }
  show();
}

function actionButton(iconName, label) {
  const btn = document.createElement('button');
  btn.className = 'msg-act-btn';
  btn.type = 'button';
  btn.insertAdjacentHTML('beforeend', icon(iconName, 16));
  const text = document.createElement('span');
  text.appendChild(pairOf(label));   // { th, en }
  btn.appendChild(text);
  return btn;
}

// what: { messageId, rating } on a reply · { error: true } on a failed turn · { action: { href, label: { th, en } } }
// on a refusal the physician can act on.
function addActions(div, rawText, what) {
  what = what || {};
  const bar = document.createElement('div');
  bar.className = 'msg-actions';
  if (what.action) {
    const link = document.createElement('a');
    link.className = 'msg-act-btn msg-act-link';
    link.href = what.action.href;
    link.appendChild(pairOf(what.action.label));
    bar.appendChild(link);
  } else if (!what.error) {
    const copyBtn = actionButton('copy', copy('คัดลอก', 'Copy'));
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(rawText); toast(pick(CODE_COPY.done), 'success'); }
      catch { toast(pick(CODE_COPY.failed), 'error'); }
    });
    bar.appendChild(copyBtn);
    // Only a stored reply can be reported or rated — a reply with no message row has neither.
    if (what.messageId) {
      addReportButton(bar, what.messageId);
      addRatingButtons(bar, what.messageId, what.rating);
    }
  } else if (lastUserMessage) {
    const retry = actionButton('refresh', copy('ลองใหม่', 'Retry'));
    retry.classList.add('msg-retry-btn');
    div.classList.add('has-retry');      // sendMessage() removes this bubble before any new turn starts
    retry.addEventListener('click', () => {
      // Never a second concurrent turn, and never past the transcript cap.
      if (aiInFlight || composerLocked || document.getElementById('sendBtn').disabled) return;
      div.remove();                       // removes the focused button: put focus somewhere real first
      // The failed text was put back in the box; sending it again must not leave a stale copy behind.
      if (inputEl.value.trim() === lastUserMessage) { inputEl.value = ''; autoGrow(); }
      inputEl.focus();
      // A "not received" settle took the question off screen: put it back, once, before re-sending it.
      if (!turnBubbleShown(lastUserMessage)) drawTurnBubble(lastUserMessage);
      deliver(lastUserMessage);
    });
    bar.appendChild(retry);
  }
  if (bar.childElementCount) div.appendChild(bar);
}

function refreshUsage() {
  if (typeof renderUsageBar === 'function') renderUsageBar(document.getElementById('usageBar'), { mini: true });
}

// The case card: the chief complaint this PLE was started with, at the top of the conversation and scrolling
// with it. It is stored content (set as text, marked data-content), not a message: no .msg-* class, no bubble,
// no actions, and nothing on this page ever sends it. The backend gives it to the AI as case context itself.
function drawCaseCard(complaint) {
  const text = typeof complaint === 'string' ? complaint.trim() : '';
  if (!text || document.getElementById('caseCard')) return;
  const card = document.createElement('section');
  card.className = 'case-card';
  card.id = 'caseCard';
  card.setAttribute('aria-labelledby', 'caseCardLabel');
  const label = document.createElement('div');
  label.className = 'case-card-label';
  label.id = 'caseCardLabel';
  setPair(label, copy('อาการสำคัญ', 'Chief complaint'));
  const body = document.createElement('p');
  body.className = 'case-card-text';
  body.setAttribute('data-content', '');
  body.textContent = text;
  card.append(label, body);
  msgEl.insertBefore(card, msgEl.firstChild);
}

// History draw: renderMessage is called without live/announce, so nothing here reaches #chatLive.
// Send stays off until the history is drawn: a turn sent before it would not know the turns before it (and a
// reloaded, still-unsettled turn must be resumed first, not raced by a new one).
document.getElementById('sendBtn').disabled = true;
api.getPle(pleId).then(ple => {
  // A transient failure returns an { error } envelope (no .status) — DON'T bounce to /ple-result
  // (which would then falsely read "Episode not found"); show a recoverable message in place.
  if (ple && ple.error) {
    msgEl.innerHTML =
      '<div class="msg-assistant" role="alert">' + icon('warn', 16) + ' ' + lang.pair('โหลดเซสชันไม่สำเร็จ กรุณารีเฟรชหน้านี้', 'Could not load this session. Please refresh.') + '</div>';
    return;
  }
  if (!ple || ple.status !== 'active') { window.location.href = `/ple-result?id=${pleId}`; return; }
  const titleEl = document.getElementById('chatTitle');
  // One line, cut with an ellipsis when it is long: the whole title is the tooltip.
  if (titleEl && (ple.title || ple.chief_complaint)) { titleEl.setAttribute('data-content', ''); titleEl.textContent = ple.title || ple.chief_complaint; titleEl.title = titleEl.textContent; }
  // Show which episode of the 3-PLE study sequence this is (CLICS §6.4). We show only the number,
  // never the mode (natural vs Socratic), so the experimental manipulation stays blind to the physician.
  const ebEl = document.getElementById('pleEyebrow');
  if (ebEl && ple.episode_number) ebEl.textContent = `PLE ${ple.episode_number}/3`;
  drawCaseCard(ple.chief_complaint);
  turns = ple.turn_count ?? 0;
  tokenCount = ple.token_count ?? 0;
  showTurns();
  const drawn = (ple.messages ?? []).map((m, i) => renderMessage(m.role, m.content, m.refs, m.socratic_question, { at: m.created_at, msgIndex: i, messageId: m.id, rating: m.rating }));
  nextMsgIndex = (ple.messages ?? []).length;   // live turns continue the index for stable artifact IDs
  lastStoredId = (ple.messages ?? []).length ? ple.messages[ple.messages.length - 1].id : null;
  document.getElementById('sessionProgress').hidden = false;
  updateProgress();
  refreshUsage();
  applyTranscript(ple.transcript);
  if (Number(ple.turn_ceiling_ms) > 0) SETTLE_SERVER_CEILING_MS = Number(ple.turn_ceiling_ms) + 5000;
  // Reloaded a session that already sits at the cap: the next turn would 403 anyway — say so now.
  if (transcriptFull(transcript)) { renderMessage('assistant', LIMIT_REACHED_MSG, [], null, { system: true }); lockComposer(); }
  else {
    document.getElementById('sendBtn').disabled = false;
    resumePendingTurn(ple.messages ?? [], drawn);   // a turn this tab sent before a reload, still unsettled
  }
}).catch(e => { console.error(e); });   // a throw while drawing history must not become an unhandled rejection

// The physician bubble of the turn in hand. Whether it is on screen is read from the DOM (its element), never
// from the text: a bubble taken back after a "not received" settle leaves the same text in the box, and a
// same-text re-send must draw it again, exactly once.
function drawTurnBubble(message) {
  turnBubble = { el: renderMessage('physician', message, null, null, { msgIndex: nextMsgIndex++ }), text: message, stored: false };
}
function turnBubbleShown(message) {
  return !!turnBubble && turnBubble.text === message && turnBubble.el.isConnected;
}
// 'sending'     — a request or settle is running: faded, with the "Sending…" line
// 'unconfirmed' — the turn failed or could not be confirmed: still faded (it may or may not be stored), no line
// 'stored'      — answered: the ordinary bubble
// A bubble drawn from the history is a stored row and is never faded. No announcement: #chatLive already says
// the AI is thinking, and the bubble sits in the (silent) log.
const PENDING_LABEL = copy('กำลังส่ง…', 'Sending…');
function setTurnBubbleState(state) {
  if (!turnBubble || !turnBubble.el.isConnected) return;
  const el = turnBubble.el;
  const pending = state !== 'stored' && !turnBubble.stored;
  el.classList.toggle('is-pending', pending);
  let label = el.querySelector('.msg-pending');
  if (pending && state === 'sending' && !label) {
    label = document.createElement('div');
    label.className = 'msg-pending';
    label.appendChild(pairOf(PENDING_LABEL));
    el.insertBefore(label, el.querySelector('.msg-time'));
  } else if (!(pending && state === 'sending') && label) {
    label.remove();
  }
}
function confirmTurnBubble() { setTurnBubbleState('stored'); turnBubble = null; }

// The turn never happened: take back the physician bubble drawn for it, so re-sending the restored text
// does not show the question twice (the next Send or Retry draws it again: turnBubbleShown).
function retractPhysicianBubble() {
  if (!turnBubble || !turnBubble.el.isConnected) return;
  // A bubble adopted from history is a stored row: never take it off the screen.
  if (turnBubble.stored) return;
  turnBubble.el.remove();
  turnBubble = null;
  nextMsgIndex = Math.max(0, nextMsgIndex - 1);
}

// Core turn delivery — shared by Send and Retry so neither re-draws the physician bubble.
// The failed turn's text goes back in the box without clobbering anything the physician has typed since:
// empty box -> the message; same text -> leave it; a different draft -> message first, draft kept below it.
function restoreDraft(message) {
  const cur = inputEl.value.trim();
  if (!cur) inputEl.value = message;
  else if (cur !== message) inputEl.value = message + '\n\n' + inputEl.value;
  autoGrow();
}

// Whatever happens inside a turn (including a throw while drawing the reply), the box and Send come back.
async function deliver(message) {
  return withTurnLock(() => deliverTurn(message));
}

// A turn (or the settle that finishes one) owns the composer AND End: ending mid-turn would score the
// transcript without the turn being answered (the server also refuses it: 409 turn_in_flight).
async function withTurnLock(fn) {
  const endBtn = document.getElementById('endBtn');
  endBtn.disabled = true;
  try { await fn(); }
  finally {
    aiInFlight = false; settling = false;
    inputEl.readOnly = false; inputEl.removeAttribute('aria-busy');
    endBtn.disabled = false;
    if (!composerLocked) document.getElementById('sendBtn').disabled = false;
  }
}

// ---- Streamed reply (backend setting chat_streaming) ----
// Turns the typing bubble into the reply as its pieces arrive. `replace` means a post-check failed and a
// corrected reply is coming: the text so far is cleared under a one-line note. The live text is shown as
// sanitised markdown (markdownFragment, plain text if the libs did not load) and is hidden from screen
// readers — the finished reply is announced once, as before, when renderMessage draws it. A clinical
// artifact block is held back until the end (it opens in the side panel from the stored reply).
//
// The thinking indicator. One line, "กำลังคิด…" or "Thinking…", sits in the bubble under the dots from the moment
// the turn is sent until its first visible text, in a streamed turn and in one answered whole alike, and it is
// announced through #chatLive once per turn (liveReply is created once per turn, by deliverTurn). A
// whitespace-only first piece keeps it (the bubble would be blank); `replace` takes it down. It names no model
// or provider.
//
// `status` { phase: 'thinking' } (the backend sends it as soon as the turn is accepted, on every streamed
// turn) means the turn is in and nothing is written yet. The line is already up, so it is neither drawn nor
// announced again; the event takes down the "Still working…" line (armSlowNote), which is for a turn not yet
// accepted, and brings the thinking line back if a `replace` had taken it down. done / an error / an abort
// remove the whole bubble (deliverTurn), line and all. Any other phase, like any other event name, is ignored.
const THINKING_COPY = { th: 'กำลังคิด…', en: 'Thinking…' };
function typingNote(c) {
  const n = document.createElement('div');
  n.className = 'typing-note';
  n.appendChild(pairOf(c));
  return n;
}
function liveReply(bubble, disarmSlow) {
  let text = '', body = null, note = null, thinking = null, frame = 0, announced = false;
  const paint = () => {
    frame = 0;
    if (!body) return;
    const stick = nearBottom();
    const fence = text.search(/(^|\n):::/);
    const shown = (fence >= 0 ? text.slice(0, fence) : text).trim();
    const frag = shown ? markdownFragment(shown) : null;
    body.replaceChildren();
    if (frag) body.appendChild(frag); else body.textContent = shown;
    if (stick) scrollToBottom();
  };
  const start = () => {
    disarmSlow();
    bubble.replaceChildren(aiChip());
    bubble.classList.add('msg-streaming');
    bubble.insertAdjacentHTML('beforeend', '<span class="sr-only">' + lang.pair('กำลังพิมพ์คำตอบ…', 'is writing a reply…') + '</span>');
    body = document.createElement('div');
    body.className = 'msg-stream-body';
    body.setAttribute('aria-hidden', 'true');
    body.setAttribute('data-content', '');
    note = typingNote(copy('กำลังปรับคำตอบ…', 'Refining the answer…'));
    note.hidden = true;
    bubble.append(note);
    if (thinking) bubble.append(thinking);   // kept until visible text arrives
    bubble.append(body);
  };
  // accepted: the backend's `status thinking`. Without it this is the line going up as the turn is sent.
  const showThinking = (accepted) => {
    const stick = nearBottom();
    if (accepted && !body) {
      disarmSlow();
      bubble.querySelectorAll('.typing-note:not(.typing-thinking)').forEach(n => n.remove());   // the "Still working…" line, if shown
    }
    if (!thinking) {   // already up: never drawn twice
      thinking = typingNote(THINKING_COPY);
      thinking.classList.add('typing-thinking');
      if (body) bubble.insertBefore(thinking, body); else bubble.appendChild(thinking);
    }
    if (!announced) {   // once per turn, however many times the line comes back
      announced = true;
      announceChat(aiSpeakerLabel(), pick(THINKING_COPY));
    }
    if (stick) scrollToBottom();
  };
  const hideThinking = () => { if (thinking) { thinking.remove(); thinking = null; } };
  const onEvent = (name, data) => {
    if (name === 'delta' && data && typeof data.text === 'string') {
      if (!body) start();
      if (note) note.hidden = true;
      if (/\S/.test(data.text)) hideThinking();
      text += data.text;
      if (!frame) frame = requestAnimationFrame(paint);
    } else if (name === 'replace') {
      if (!body) start();
      hideThinking();
      text = '';
      note.hidden = false;
      paint();
    } else if (name === 'status' && data && data.phase === 'thinking') {
      showThinking(true);
    }
  };
  showThinking(false);   // from send, before the server has said anything
  return { onEvent };
}

// ---- Lost-connection settle (client_turn_id) ----
// The backend stores a chat turn only AFTER the AI answers (up to ~100 s), so a dropped connection or a
// client timeout does not mean the turn failed: it is very often stored, and a blind Retry used to put
// the physician's message into the scored transcript twice. So each typed turn carries a client_turn_id
// (the backend will not store one turn twice), kept in sessionStorage so a reload keeps it too; and
// before Retry is offered the page reads the episode back and shows the stored turn if it is there.
//
// COPY PENDING: the Thai and English wording below is a draft (design-map-delta §4 a/b), not approved. It
// lives in this one constant so the final wording is a one-place change. No model or provider is named.
const SETTLE_COPY = {
  checking: copy('การเชื่อมต่อหลุดระหว่างรอคำตอบ กำลังตรวจว่าข้อความของคุณถูกบันทึกหรือไม่', 'Connection lost while waiting. Checking whether your message was saved...'),
  arrived: copy('คำตอบมาถึงแล้ว (การเชื่อมต่อหลุดไปชั่วครู่)', 'The reply arrived (the connection dropped for a moment).'),
  notReceived: copy('ข้อความนี้ยังไม่ได้ส่ง ข้อความยังอยู่ในช่องพิมพ์ กดส่งอีกครั้งได้', 'This message was not sent. It is still in the box; you can send it again.'),
  cannotConfirm: copy('ยังยืนยันไม่ได้ว่าส่งข้อความสำเร็จหรือไม่ กด "ลองใหม่" เพื่อส่งอีกครั้ง หากส่งไปแล้ว จะได้คำตอบเดิมโดยไม่บันทึกซ้ำ', 'Could not confirm whether it was sent. Press Retry: if it already arrived, you get that reply and nothing is saved twice.'),
  endInFlight: copy('ข้อความล่าสุดยังรอคำตอบอยู่ กรุณารอคำตอบก่อนจบเซสชัน', 'A message is still being answered. Wait for the reply, then end the session.'),
};
const SETTLE_POLL_MS = 3000;
// How long after a send the backend could still be storing that turn. The server says it (GET /ples/:id
// turn_ceiling_ms = RIMPL_CHAT_TIMEOUT_MS + margin, the age at which it treats a claim as abandoned); the
// constant is only the fallback for an older backend, and matches its default (100 s + 20 s) plus 5 s.
let SETTLE_SERVER_CEILING_MS = 125000;
// A request that already ran past that (the 130 s client timeout, or a reload long after) still gets a
// couple of reads.
const SETTLE_MIN_MS = 6000;
const PENDING_STORE_KEY = 'clics_turn_' + pleId;

function newTurnId() {
  try {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;      // RFC 4122 v4
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  } catch { return null; } // no key: the request is sent unkeyed, exactly as before
}
// sessionStorage, not localStorage: the key belongs to this tab's attempt at this turn. Every access is
// guarded (private mode, blocked storage); without it the page still works, it just forgets on reload.
function setPendingTurn(t) {
  pendingTurn = t;
  try {
    if (t) sessionStorage.setItem(PENDING_STORE_KEY, JSON.stringify(t));
    else sessionStorage.removeItem(PENDING_STORE_KEY);
  } catch {}
}
function loadPendingTurn() {
  try {
    const t = JSON.parse(sessionStorage.getItem(PENDING_STORE_KEY) || 'null');
    return t && typeof t.key === 'string' && typeof t.text === 'string' ? t : null;
  } catch { return null; }
}
// One key per typed turn, REUSED while the same text is still unsettled (Retry, or Send on the restored text).
function turnKeyFor(message) {
  if (pendingTurn && pendingTurn.text === message) return pendingTurn.key;
  const key = newTurnId();
  setPendingTurn(key ? { key, text: message, sentAt: Date.now() } : null);
  return key;
}
// "No answer came back" (the server may still have acted), as opposed to a definite refusal.
// turn_incomplete: the question is stored and its reply is not, in a state the server would not repair
// on this request. It is still THIS turn, so it is settled and retried under the SAME key, never re-keyed.
function outcomeUnknown(res) {
  return !!res && !res.content &&
    ['network_error', 'bad_response', 'turn_pending', 'turn_incomplete'].includes(res.code);
}

// The stored turn for this key. GET /ples/:id carries client_turn_id on physician rows once the backend
// has the column; before that (no row has the field) fall back to the text, looking only at what is newer
// than the last message this page knew about, or at everything when resuming after a reload.
function findStoredTurn(msgs, text, key, opts) {
  opts = opts || {};
  const keyed = !!key && msgs.some(x => x.role === 'physician' && 'client_turn_id' in x);
  let from = 0;
  if (!keyed && !opts.fromStart && lastStoredId) {
    const i = msgs.findIndex(x => x.id === lastStoredId);
    if (i >= 0) from = i + 1;
  }
  for (let i = from; i < msgs.length; i++) {
    const x = msgs[i];
    if (x.role !== 'physician') continue;
    if (keyed ? x.client_turn_id === key : x.content === text) {
      const next = msgs[i + 1];
      return { physician: x, assistant: next && next.role === 'assistant' ? next : null };
    }
  }
  return { physician: null, assistant: null };
}

// Poll the episode until the turn's reply shows up, or the backend could not still be working on it.
// Resolves { state: 'found', ple, assistant } | { state: 'absent' } (read it: not there)
//        | { state: 'unknown' } (never read it, or the question is stored with no reply yet).
async function settleLostTurn(message, key, sentAt) {
  settling = true;
  // A system notice (not model output), announced once through #chatLive like every other notice.
  const note = renderMessage('assistant', SETTLE_COPY.checking, [], null, { system: true, announce: true });
  const deadline = Math.max(sentAt + SETTLE_SERVER_CEILING_MS, Date.now() + SETTLE_MIN_MS);
  let read = false, sawPhysician = false;
  try {
    for (;;) {
      const ple = await api.getPle(pleId);
      if (ple && !ple.error && Array.isArray(ple.messages)) {
        read = true;
        const hit = findStoredTurn(ple.messages, message, key);
        if (hit.assistant) return { state: 'found', ple, assistant: hit.assistant };
        sawPhysician = !!hit.physician;
      }
      if (Date.now() + SETTLE_POLL_MS > deadline) break;
      await new Promise(r => setTimeout(r, SETTLE_POLL_MS));
    }
  } finally {
    note.remove();
    settling = false;
  }
  return { state: read && !sawPhysician ? 'absent' : 'unknown' };
}

// Settle, then show the outcome: the stored reply, or a failure notice whose Retry reuses the key (so a
// turn that lands late is answered from the record instead of being stored twice).
async function settleAndRender(message, key, sentAt) {
  const settled = await settleLostTurn(message, key, sentAt);
  aiInFlight = false; markActivity();
  if (settled.state === 'found') {
    const a = settled.assistant;
    setPendingTurn(null); lastStoredId = a.id;
    confirmTurnBubble();
    renderMessage('assistant', a.content, a.refs, a.socratic_question, { msgIndex: nextMsgIndex++, live: true, messageId: a.id, at: a.created_at });
    // +1 rather than the server's turn_count: the counters are written just after the reply row, so a
    // read that found the reply can still carry the old count.
    turns += 1;
    tokenCount += a.token_count || 0;
    showTurns();
    updateProgress();
    refreshUsage();
    applyTranscript(settled.ple.transcript);
    toast(pick(SETTLE_COPY.arrived), 'success');
  } else if (settled.state === 'absent' && !turnBubble?.stored) {
    // Read back and not there: nothing was stored. Take the bubble down (the text goes back in the box), so an
    // edited re-send shows one question, not the stale one and the new one. The key stays for a same-text Send.
    retractPhysicianBubble();
    renderTurnFailure(message, SETTLE_COPY.notReceived);
  } else {
    // Unknown, or "absent" for a question history already shows as stored (an unkeyed orphan the read-back
    // window cannot see): it may be stored, so the bubble stays (faded) and Retry reuses the key.
    renderTurnFailure(message, SETTLE_COPY.cannotConfirm);
  }
}

// Failed turn: a system notice with Retry (it holds the failed text) and the text back in the box,
// without clobbering a draft (restoreDraft). `text` is what noticeBody takes: the page's own line, or a
// sentence from the server, shown as sent.
function renderTurnFailure(message, text) {
  setTurnBubbleState('unconfirmed');
  lastErrorBubble = renderMessage('assistant', text, [], null, { error: true, system: true, announce: true });
  restoreDraft(message);
}

// ---- Refusals: one entry per code POST /ples/:id/message can answer with ----
// (backend routes/ples.js: the route, replayKeyedTurn and requireConsent; middleware/auth.js.) A refusal sent
// as an HTTP status and one sent as the last event of an open stream (`done` with a status of 400 or more,
// js/api.js) arrive here as the same body and take the same entry.
//   message  the line shown, { th, en }; a function is given the server's body
//   retry    true: the same turn can be sent again as it is. The question stays on screen (faded), its key is
//            kept and the notice carries Retry. Without it the turn was refused before anything was stored: the
//            question comes off the screen, the text goes back in the box and the key is dropped.
//   dropKey  with retry: the key cannot be used again, so Retry sends the text under a new one
//   action   { href, label }: where the physician can act on the refusal
//   lock     no more turns in this session: the composer locks (End stays)
//   then     what else the refusal changes on the page
//   settle   not a refusal to show: no answer was given either way, so the page reads the episode back
//            (settleAndRender, SETTLE_COPY) before it offers anything
// A code with no entry, and a refusal with no code, shows the server's own sentence (refusalFor).
// The codes the start screen can also get share their wording with it (REFUSAL_COPY, js/portal-copy.js); what
// follows the shared part is what each means on this page.
const { REFUSAL_COPY, readRefusal } = window.portalCopy;
const GENERIC_FAILURE = copy('เกิดข้อผิดพลาด กรุณาลองใหม่', 'Something went wrong. Please try again.');
const REFUSALS = {
  consent_required: {
    message: copy(REFUSAL_COPY.consent_required.th + 'จึงจะส่งข้อความได้', 'Informed consent is needed before you can send a message.'),
    action: { href: '/dashboard', label: copy('ไปหน้าเริ่มต้นเพื่อให้ความยินยอม', 'Go to the start screen to give consent') },
  },
  budget_exceeded: {
    // reason 'tokens' is the token-denominated cap (local AI); 'cost' the $ cap. Same outcome here.
    message: (res) => copy(
      `${REFUSAL_COPY.budget_exceeded.th} คุณยังสามารถจบเซสชันนี้ได้` + (res.reason === 'tokens' ? ' (โทเค็น)' : ''),
      `${REFUSAL_COPY.budget_exceeded.en} You can still end this session.` + (res.reason === 'tokens' ? ' (tokens)' : '')),
    then: () => refreshUsage(),
  },
  // The transcript cap: nothing more can be sent to this session. End is the only move left.
  transcript_limit_reached: {
    message: LIMIT_REACHED_MSG,
    lock: true,
    then: (res) => { if (res.used != null && res.limit != null) transcript = { used: res.used, limit: res.limit, warn: true }; },
  },
  // Local AI at capacity (503) — transient. The question goes back in the box, to send again after the wait.
  ai_busy: {
    message: (res) => {
      const wait = Number(res.retry_after_s) > 0 ? Math.ceil(Number(res.retry_after_s)) : 30;
      return copy(`ระบบ AI กำลังทำงานหนัก — ลองอีกครั้งใน ${wait} วินาที`, `AI is busy. Try again in ${wait} s.`);
    },
  },
  // The on-prem AI is down (local-only mode, ADR 0012): nothing was stored, counted or charged. The key is
  // kept, so Retry re-sends the same turn once the AI is back.
  ai_unavailable: {
    message: copy('ระบบ AI ไม่พร้อมใช้งานชั่วคราว เซสชันของคุณบันทึกไว้แล้ว', 'AI temporarily unavailable. Your session is saved.'),
    retry: true,
  },
  deidentify_unavailable: {
    message: copy('ระบบไม่พร้อมชั่วคราว ข้อความนี้ยังไม่ถูกส่ง กรุณาลองใหม่อีกครั้ง', 'The service is temporarily unavailable and this message was not sent. Please try again.'),
    retry: true,
  },
  rimpl_unavailable: {
    message: copy('เชื่อมต่อระบบ AI ไม่สำเร็จ ข้อความนี้ยังไม่ถูกบันทึก กรุณาลองใหม่', 'Could not reach the AI service, so this message was not saved. Please try again.'),
    retry: true,
  },
  // The session ended while the turn was on its way: nothing was stored, and no turn can follow.
  ple_not_active: {
    message: copy('เซสชันนี้จบแล้ว ข้อความนี้จึงไม่ถูกบันทึก', 'This session has ended, so this message was not saved.'),
    action: { href: `/ple-result?id=${encodeURIComponent(pleId || '')}`, label: copy('ดูผลของเซสชันนี้', 'See the result of this session') },
  },
  turn_claim_failed: {
    message: copy('เริ่มส่งข้อความนี้ไม่สำเร็จ ยังไม่มีอะไรถูกบันทึก กรุณาลองใหม่', 'Could not start sending this message, and nothing was saved. Please try again.'),
    retry: true,
  },
  turn_lookup_failed: {
    message: copy('ตรวจสอบสถานะของข้อความนี้ไม่สำเร็จ กรุณาลองใหม่', 'Could not check the status of this message. Please try again.'),
    retry: true,
  },
  turn_repair_failed: {
    message: copy('บันทึกคำตอบของข้อความนี้ไม่สำเร็จ กรุณาลองใหม่', 'Could not save the reply to this message. Please try again.'),
    retry: true,
  },
  // A client fault: the key was already used for other text. Retry sends the text under a new key.
  turn_id_reused: {
    message: copy('ส่งข้อความนี้ไม่สำเร็จ กด "ลองใหม่" เพื่อส่งอีกครั้ง', 'This message could not be sent. Press Retry to send it again.'),
    retry: true, dropKey: true,
  },
  pending: {
    message: copy(`${REFUSAL_COPY.pending.th} จึงยังส่งข้อความไม่ได้`, `${REFUSAL_COPY.pending.en}, so messages cannot be sent yet.`),
  },
  deactivated: {
    message: copy(REFUSAL_COPY.deactivated.th, REFUSAL_COPY.deactivated.en),
  },
  turn_pending: { settle: true },      // 202: another request is still answering this turn
  turn_incomplete: { settle: true },   // 409: the question is stored and its reply is not
};
// What to show for a refused turn: the code's own entry; else the server's sentence; else, for a validation
// object, its fields as text; and only when the answer holds nothing readable, the generic line.
function refusalFor(res) {
  const { entry, sentence, fields } = readRefusal(REFUSALS, res);
  if (entry && !entry.settle) return { ...entry, message: typeof entry.message === 'function' ? entry.message(res) : entry.message };
  if (sentence) return { message: sentence, retry: true };
  if (fields) return { message: { lead: copy('ข้อความที่ส่งไม่ผ่านการตรวจสอบ: ', 'The message was not accepted: '), detail: fields }, retry: true };
  return { message: GENERIC_FAILURE, retry: true };
}

// After a reload: the turn this tab sent may have been stored while the page was gone. If it is in the
// history just drawn, it is settled. If not, put the question back on screen and settle it as if the
// connection had just dropped; Retry, if it comes to that, reuses the SAME key.
function resumePendingTurn(msgs, drawn) {
  const saved = loadPendingTurn();
  if (!saved) return;
  const hit = findStoredTurn(msgs, saved.text, saved.key, { fromStart: true });
  if (hit.assistant) { setPendingTurn(null); return; }   // stored, and already drawn with the history
  pendingTurn = saved;
  lastUserMessage = saved.text;
  if (!hit.physician) drawTurnBubble(saved.text);
  else {
    // The question is stored and already drawn with the history: that bubble IS this turn's (never faded).
    const el = drawn && drawn[msgs.indexOf(hit.physician)];
    turnBubble = el ? { el, text: saved.text, stored: true } : null;
  }
  setTurnBubbleState('sending');
  withTurnLock(async () => {
    document.getElementById('sendBtn').disabled = true;
    inputEl.readOnly = true; inputEl.setAttribute('aria-busy', 'true');
    markActivity(); aiInFlight = true;
    await settleAndRender(saved.text, saved.key, Number(saved.sentAt) || 0);
  });
}

async function deliverTurn(message) {
  const sendBtn = document.getElementById('sendBtn');
  sendBtn.disabled = true;
  if (lastErrorBubble) { lastErrorBubble.remove(); lastErrorBubble = null; } // a re-send replaces the old failure notice
  setTurnBubbleState('sending');
  const turnKey = turnKeyFor(message);
  const sentAt = Date.now();
  if (pendingTurn) setPendingTurn({ ...pendingTurn, sentAt });   // the settle window runs from THIS attempt
  // Lock the box for the length of the turn. readOnly (not disabled) so it keeps focus and a screen reader
  // keeps its place; Send is disabled and aria-busy says why. Nothing can be typed over the failed text.
  inputEl.readOnly = true; inputEl.setAttribute('aria-busy', 'true');
  const loading = document.createElement('div');
  loading.className = 'msg-assistant';
  // The thinking indicator: the dots, and under them the one "Thinking…" line (liveReply draws it and announces
  // it once). The dots alone are silent and, under reduced motion, look like an empty bubble. Same for every session.
  loading.appendChild(aiChip());
  loading.insertAdjacentHTML('beforeend', '<div class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></div>');
  const stickLoading = nearBottom();
  msgEl.appendChild(loading);
  // After a while with no word that the turn was accepted, the wait reads as a hang: add one more line (copy +
  // delay in js/ui.js).
  const disarmSlow = armSlowNote(loading, () => { if (nearBottom()) scrollToBottom(); });
  markActivity(); aiInFlight = true;          // keep the timer running while the AI answers
  const language = /[฀-๿]/.test(message) ? 'th' : 'en';
  // Streamed reply: the typing bubble becomes the reply as it arrives (see liveReply). Whatever happens,
  // the final answer below is handled exactly as a whole reply always was — the live text is a preview
  // that the stored reply then replaces, so refs, ❓, artifacts, Report and the rating all come from the stored
  // turn. A turn answered whole (plain JSON) keeps the indicator until that answer arrives.
  const live = liveReply(loading, disarmSlow);
  if (stickLoading) scrollToBottom();
  const res = await api.sendMessage(pleId, turnKey ? { message, language, client_turn_id: turnKey } : { message, language }, live.onEvent);
  disarmSlow();
  // aiInFlight keeps covering the settle below when the outcome is unknown; every other outcome is final.
  if (!outcomeUnknown(res)) { aiInFlight = false; markActivity(); }
  loading.remove();
  // A reply is a body with content that did not come with an error status (a streamed turn's status is the one
  // its `done` event carries: js/api.js).
  if (res?.content && !(res.httpStatus >= 400)) {
    setPendingTurn(null); if (res.message_id) lastStoredId = res.message_id;
    confirmTurnBubble();
    renderMessage('assistant', res.content, res.refs, res.socratic_question, { msgIndex: nextMsgIndex++, live: true, messageId: res.message_id, rating: res.rating });
    turns += 1;
    tokenCount += (res.input_tokens || 0) + (res.output_tokens || 0);
    showTurns();
    updateProgress();
    refreshUsage();
    applyTranscript(res.transcript);
  } else if (outcomeUnknown(res)) {
    // No answer came back, so we do not know whether the turn was stored. Look before offering Retry.
    // (turn_pending = the backend says another request is still working on it: the clock restarts now.)
    await settleAndRender(message, turnKey, res.code === 'turn_pending' ? Date.now() : sentAt);
  } else {
    // A definite refusal: its own line (REFUSALS), or the server's sentence.
    const refusal = refusalFor(res);
    if (refusal.then) refusal.then(res);
    if (refusal.retry) {
      // The key is kept for Retry, except where it cannot be reused.
      if (refusal.dropKey) setPendingTurn(null);
      renderTurnFailure(message, refusal.message);
    } else {
      setPendingTurn(null);       // refused before anything was stored
      retractPhysicianBubble();   // a bubble would claim it was said
      renderMessage('assistant', refusal.message, [], null, { system: true, announce: true, action: refusal.action });
      if (refusal.lock) lockComposer(); else restoreDraft(message);   // the typed question goes back in the box
    }
  }
  inputEl.readOnly = false; inputEl.removeAttribute('aria-busy');
  if (composerLocked) return; // stays locked — never re-enable Send past the cap
  sendBtn.disabled = false;
  inputEl.focus();
}

async function sendMessage() {
  const sendBtn = document.getElementById('sendBtn');
  if (sendBtn.disabled) return; // a turn is in flight — Enter must not start a concurrent one
  const input = document.getElementById('input');
  const message = input.value.trim();
  if (!message) return;
  input.value = '';
  autoGrow();
  lastUserMessage = message;
  // A new turn supersedes any earlier failed one: drop its notice + Retry, so a stale Retry can never re-send a
  // turn after this one (or a later one) has gone through.
  msgEl.querySelectorAll('.msg-assistant.has-retry').forEach(b => b.remove());
  // Sending the restored text of an unanswered turn whose bubble is still on screen: don't draw it twice. If a
  // "not received" settle took it down, draw it again (once): the check reads the screen, not the text alone.
  if (!turnBubbleShown(message)) drawTurnBubble(message);
  deliver(message);
}

// Auto-growing textarea (cap ~6 rows) so longer clinical questions are fully visible.
const inputEl = document.getElementById('input');
function autoGrow() {
  inputEl.style.height = 'auto';
  inputEl.style.height = Math.min(inputEl.scrollHeight, 168) + 'px';
}
inputEl.addEventListener('input', autoGrow);

// ---- Soft keyboard up on a small phone ----
// While the composer is focused on a touch screen ("typing") and the visible viewport is short (< 500px: a
// keyboard is up), html[data-kb-compact] hides the input hint and drops the CREC082 notice to its one-line form
// (css; the notice is shortened, never hidden). While typing, if the composer area still spills out of the chat
// card (a viewport that resizes for the keyboard: 320x568 leaves 268px), --kb-lift moves the page (the shell's
// menu opener and the session header first) up off the screen by the spill, as a phone does when it pans to a focused field. Nothing is removed;
// all of it returns when the keyboard closes or the box loses focus. A keyboard that does not resize the layout
// viewport (iOS) leaves the card whole: no spill, no lift, the browser pans. Without visualViewport the layout
// viewport stands in; without :has() the page keeps its full layout.
const KB_SHORT_PX = 500;
const LIST_MIN_PX = 120;   // a conversation shorter than this in the full layout is not readable: go compact
const coarsePointer = window.matchMedia ? window.matchMedia('(pointer: coarse)') : { matches: false };
function composerSpill() {
  const win = document.querySelector('.chat-window');
  const wrap = document.querySelector('.composer-wrap');
  if (!win || !wrap) return 0;
  const cardBottom = Math.min(window.innerHeight, win.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(win).borderBottomWidth) || 0));
  return wrap.getBoundingClientRect().bottom - cardBottom;
}
function fitKeyboard() {
  const root = document.documentElement;
  const vvH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const typing = coarsePointer.matches && document.activeElement === inputEl;
  root.style.removeProperty('--kb-lift');
  // At rest too: a screen too short for the full layout (320x568, a landscape phone) would cut the CREC082
  // notice off at the bottom, or leave the conversation a sliver between the header and the composer, so it
  // gets the same compact form. Measured in the full layout. No lift at rest: the page does not scroll, so a
  // lifted header could not be reached again.
  root.removeAttribute('data-kb-compact');
  const compact = (typing && vvH < KB_SHORT_PX) || composerSpill() > 0.5 || msgEl.clientHeight < LIST_MIN_PX;
  root.toggleAttribute('data-kb-compact', compact);
  if (!typing) return;
  const head = document.querySelector('.chat-head');
  if (!head) return;
  // At most everything above the chat card: the opener row and the session header (css/shell.css applies the
  // lift to <main> and the opener). The card does not always grow 1:1 with the lift (it can be squeezed below
  // its content), so re-measure: a couple of passes settle it.
  const cap = Math.ceil(head.getBoundingClientRect().bottom);
  let lift = 0;
  for (let pass = 0; pass < 4; pass++) {
    const spill = composerSpill();
    if (spill <= 0.5 || lift >= cap) break;
    lift = Math.min(cap, lift + Math.ceil(spill));
    root.style.setProperty('--kb-lift', lift + 'px');
  }
}
inputEl.addEventListener('focus', fitKeyboard);
// Leaving the box changes the layout (the hint, the full notice and the chrome come back). Doing that on blur,
// synchronously, moved Send out from under the finger between mousedown and mouseup and the tap was lost. So
// Send never takes focus from the box (mousedown), and the full layout returns a beat after a blur: by then the
// tap that caused it has landed, and a keyboard closing takes about that long anyway.
inputEl.addEventListener('blur', () => setTimeout(fitKeyboard, 300));
document.getElementById('sendBtn').addEventListener('mousedown', e => e.preventDefault());
inputEl.addEventListener('input', fitKeyboard);   // the box grows as lines are typed
if (window.visualViewport) window.visualViewport.addEventListener('resize', fitKeyboard);
window.addEventListener('resize', fitKeyboard);
autoGrow(); // size the rows=1 composer correctly on load
fitKeyboard(); // a short screen at rest gets the compact notice from the first paint

document.getElementById('sendBtn').addEventListener('click', sendMessage);
inputEl.addEventListener('keydown', e => {
  // enterSends (js/ui.js): desktop Enter sends, Shift+Enter is a newline; on touch Enter is a newline and only
  // the Send button submits; never while an IME candidate is being confirmed (isComposing, or keyCode 229 on the
  // Safari keydown that ENDS composition). Anything else falls through to the textarea's own newline.
  if (enterSends(e)) { e.preventDefault(); sendMessage(); }
});

// Pre-submit guard. It used to present duration / turns / depth as the Tier-1 criteria, with a red
// cross against each unmet one and a danger-styled "Submit anyway" button. Those measures no longer
// decide anything (CREC082 §1 defines a learning episode by four qualities, not by minutes), so
// framing them that way told a physician their good, concise session was about to fail — and pushed
// them into padding it, which is precisely the behaviour the protocol's definition exists to avoid.
//
// Now: say what actually decides, show engagement as context, and keep the one warning that is real.
function tierOneGuardBody() {
  const rows = [
    { met: activeSeconds >= T_TIME, label: lang.pair('ระยะเวลา ≥ 10 นาที', 'Duration ≥ 10 min') },
    { met: turns >= T_TURNS,        label: lang.pair('จำนวนรอบสนทนา ≥ 4', 'Turns ≥ 4') },
    { met: tokenCount >= T_TOKENS,  label: lang.pair('ความลึกของบทสนทนา', 'Conversation depth') },
  ];
  const list = rows.map(r =>
    `<div style="display:flex;align-items:center;gap:8px;margin:5px 0;color:var(--muted)">` +
      icon(r.met ? 'checkCircle' : 'x', 16) +
      `<span>${r.label}</span></div>`).join('');
  return (
    `<p style="margin:0 0 8px">` + lang.pair(
      'การประเมินจะดูว่าบทสนทนานี้แสดง <b>คำถามที่มีความหมาย · การพัฒนาเหตุผล · การเชื่อมโยงหลักฐาน · การสรุปการเรียนรู้</b> หรือไม่',
      'Your session is assessed on whether it shows <b>a meaningful question, developing reasoning, evidence integration and reflective synthesis</b>.') + `</p>` +
    `<p style="margin:14px 0 4px;color:var(--muted)">` + lang.pair('ข้อมูลการมีส่วนร่วม (บันทึกไว้ ไม่ใช่เกณฑ์ตัดสิน)', 'Engagement (recorded, not a criterion):') + `</p>` +
    list +
    `<p style="margin:12px 0 0"><b>` + lang.pair('ส่งแล้วทำต่อไม่ได้อีก', 'This session cannot be resumed once submitted.') + `</b></p>`
  );
}

document.getElementById('endBtn').addEventListener('click', async () => {
  // No engagement-based override framing. The only genuinely irreversible thing here is submitting,
  // and the only session that cannot be assessed is an empty one.
  const hasConversation = turns >= 1;
  const ok = await confirmModal({
    title: lang.pair('จบและส่งประเมิน?', 'End and submit?'),
    body: tierOneGuardBody(),
    confirmLabel: hasConversation ? lang.pair('จบและส่ง', 'End and submit') : lang.pair('ส่งทั้งที่ยังไม่ได้คุย', 'Submit anyway'),
    cancelLabel: lang.pair('ยังไม่จบ', 'Keep going'),
    danger: !hasConversation,
    // Submitting cannot be undone: focus starts on "Keep going", and Enter there keeps going.
    irreversible: true,
  });
  if (!ok) return;
  const endBtn = document.getElementById('endBtn');
  const origLabel = endBtn.innerHTML;
  endBtn.disabled = true;
  setPair(endBtn, copy('กำลังประมวลผล...', 'Finishing…'));
  const res = await api.endPle(pleId, { active_seconds: activeSeconds });
  // Navigate on any status that means the session is DONE from the physician's view ('ended' = tier-2
  // pending — reconcile finishes it; the result page shows "evaluating…"). On a genuine failure keep
  // the timer running and let them retry — don't strand them with the engagement time lost.
  const TERMINAL = ['ple_pass', 'ple_fail_t1', 'ple_flag_t2', 'ended', 'evaluated'];
  if (res && TERMINAL.includes(res.status)) {
    clearInterval(timerInterval);
    // CREC082 ICF §3 step 3: the reflection comes after the conversation and BEFORE screening,
    // because PIS-7 is assessed on "transcript และ reflection". The server says so by answering
    // pending:'reflection' and leaving the session at 'ended' rather than scoring it.
    //
    // It is a separate page rather than a panel on the result screen because that screen polls and
    // re-renders its whole body every 4s, which would wipe a half-written reflection mid-sentence.
    window.location.href = res.pending === 'reflection'
      ? `/ple-reflect?id=${pleId}`
      : `/ple-result?id=${pleId}`;
    return;
  }
  // The server refuses to close a session while a turn is being answered (it would be scored without it).
  if (res && res.code === 'turn_in_flight') {
    toast(pick(SETTLE_COPY.endInFlight), 'error');
    endBtn.disabled = false;
    endBtn.innerHTML = origLabel;
    return;
  }
  // The response may have been LOST after the server already finished (a network drop on the way back).
  // Re-query: if the session is no longer active, it WAS finished — route to the result instead of
  // stranding the physician on a button that now 400s 'PLE not active' on every retry.
  const check = await api.getPle(pleId).catch(() => null);
  if (check && !check.error && check.status && check.status !== 'active') {
    clearInterval(timerInterval);
    window.location.href = `/ple-result?id=${pleId}`;
    return;
  }
  // res.error is the server's own sentence, shown as sent after the page's lead-in.
  toast(res && typeof res.error === 'string' ? lang.pick('จบไม่สำเร็จ: ', 'Could not finish: ') + res.error : lang.pick('จบไม่สำเร็จ กรุณาลองใหม่', 'Could not finish. Please try again.'), 'error');
  endBtn.disabled = false;
  endBtn.innerHTML = origLabel;
});
