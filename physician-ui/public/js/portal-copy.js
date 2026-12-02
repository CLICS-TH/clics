// Copy helpers shared by the Portal's signed-in pages: the sidebar shell (js/shell.js), the start screen
// (js/dashboard.js) and the chat (js/ple-chat.js). Loaded before them. Portal only: Booth has its own
// (js/booth-dom.js), and js/ui.js, which Booth also loads, is left as it is (see below).
(function () {
  'use strict';

  // One line of copy in both languages, as the pair js/lang.js shows one half of. The result is HTML: for
  // static copy written in a script only, never for a title, a complaint or a sentence the server sent.
  function bi(th, en) { return window.clicsLang.pair(th, en); }

  // The refusals both POST /ples and POST /ples/:id/message can answer with (backend middleware/auth.js and
  // the budget check), as the part of each line that is the same wherever it shows. A page's own table
  // completes the line with what the refusal means there, and adds the page's own codes and actions.
  var REFUSAL_COPY = {
    consent_required: { th: 'ต้องให้ความยินยอมเข้าร่วมโครงการก่อน' },
    budget_exceeded: { th: 'ถึงขีดจำกัดการใช้งาน AI แล้ว — ติดต่อผู้ดูแลระบบ', en: 'AI usage limit reached — contact an administrator.' },
    pending: { th: 'บัญชีของคุณอยู่ระหว่างรอการอนุมัติ', en: 'Your account is waiting for approval' },
    deactivated: { th: 'บัญชีนี้ถูกปิดการใช้งาน — ติดต่อผู้ดูแลระบบ', en: 'This account has been deactivated — contact an administrator.' },
  };

  // A 400 carries zod's { formErrors, fieldErrors }: read it out as a sentence, never as "[object Object]".
  function validationText(err) {
    var parts = [].concat((err && err.formErrors) || []);
    var fields = (err && err.fieldErrors) || {};
    Object.keys(fields).forEach(function (field) { parts.push(field + ': ' + [].concat(fields[field]).join(', ')); });
    return parts.filter(function (p) { return typeof p === 'string' && p; }).join(' · ');
  }

  // What a refused request holds that a page can show: `entry`, the page's own line for the code (`table` is
  // the page's refusal table); `sentence`, the server's own sentence; `fields`, a validation object read out
  // as text. Each is null when the answer lacks it. A page shows the first it has, and its generic line when
  // it has none.
  function readRefusal(table, res) {
    var code = res && typeof res.code === 'string' ? res.code : null;
    var error = res ? res.error : null;
    return {
      entry: code && Object.prototype.hasOwnProperty.call(table, code) ? table[code] : null,
      sentence: typeof error === 'string' && error.trim() ? error.trim() : null,
      fields: (error && typeof error === 'object' && validationText(error)) || null,
    };
  }

  // ---- js/ui.js in one language.
  //
  // js/ui.js is also Booth's, which has no language choice, and its bytes are an input of the booth promo
  // render (scripts/booth/promo/promo.lock.json), so its copy stays Thai followed by English. This file loads
  // right after it on every signed-in page and replaces that copy here: the same functions, in the language
  // being read.
  var lang = window.clicsLang;
  function pairInto(node, th, en) {
    [['th', th], ['en', en]].forEach(function (half) {
      var span = document.createElement('span');
      span.setAttribute('data-lang', half[0]);
      span.textContent = half[1];
      node.appendChild(span);
    });
    return node;
  }

  // confirmModal: the two default button labels.
  var confirmModal = window.confirmModal;
  window.confirmModal = function (opts) {
    var o = Object.assign({}, opts || {});
    if (!o.cancelLabel) o.cancelLabel = bi('ยกเลิก', 'Cancel');
    if (!o.confirmLabel) o.confirmLabel = bi('ยืนยัน', 'Confirm');
    return confirmModal(o);
  };

  // The chat announcer: the same cut as js/ui.js makes, ending in a line in the language being read.
  var ANNOUNCE_MAX = 600;
  var announceTimer = null;
  window.announceChat = function (speaker, text) {
    var n = document.getElementById('chatLive');
    if (!n) return;
    var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (t.length > ANNOUNCE_MAX) {
      var cut = t.slice(0, ANNOUNCE_MAX);
      var sp = cut.lastIndexOf(' ');
      if (sp > ANNOUNCE_MAX - 80) cut = cut.slice(0, sp);
      t = cut + '… (' + lang.pick('อ่านต่อในแชต', 'continue in the chat') + ')';
    }
    n.textContent = '';
    clearTimeout(announceTimer);
    announceTimer = setTimeout(function () { n.textContent = speaker + ': ' + t; }, 120);
  };
  window.aiSpeakerLabel = function () { return lang.pick(window.AI_LABEL.th, window.AI_LABEL.en || window.AI_LABEL.th); };
  // Read each time it is spoken, so it is in the language being read then.
  Object.defineProperty(window, 'SYSTEM_SPEAKER', { configurable: true, get: function () { return lang.pick('ระบบ', 'System'); } });

  // Safe markdown: the name of each scrolling table and code block (js/lang.js keeps aria-label current).
  var markdownFragment = window.markdownFragment;
  window.markdownFragment = function (md) {
    var frag = markdownFragment(md);
    if (frag) Array.prototype.forEach.call(frag.querySelectorAll('.md-scroll'), function (w) {
      var table = w.firstElementChild && w.firstElementChild.tagName === 'TABLE';
      var th = table ? 'ตาราง' : 'โค้ด', en = table ? 'Table' : 'Code';
      w.setAttribute('data-label-th', th);
      w.setAttribute('data-label-en', en);
      w.setAttribute('aria-label', lang.pick(th, en));
    });
    return frag;
  };

  // The line in the typing bubble once a turn has run long.
  window.armSlowNote = function (bubble, onShow) {
    var t = setTimeout(function () {
      if (!bubble.isConnected) return;
      var n = document.createElement('div');
      n.className = 'typing-note';
      pairInto(n, window.AI_SLOW.th, window.AI_SLOW.en);
      bubble.appendChild(n);
      window.announceChat(window.aiSpeakerLabel(), lang.pick(window.AI_SLOW.th, window.AI_SLOW.en));
      if (onShow) onShow();
    }, window.AI_SLOW.afterMs);
    return function () { clearTimeout(t); };
  };

  window.portalCopy = { bi: bi, REFUSAL_COPY: REFUSAL_COPY, validationText: validationText, readRefusal: readRefusal };
})();
