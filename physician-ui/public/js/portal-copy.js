// Copy helpers shared by the Portal's signed-in pages: the sidebar shell (js/shell.js), the start screen
// (js/dashboard.js) and the chat (js/ple-chat.js). Loaded before them. Portal only: Booth has its own
// (js/booth-dom.js), and js/ui.js, which Booth also loads, stays free of Portal copy.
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

  window.portalCopy = { bi: bi, REFUSAL_COPY: REFUSAL_COPY, validationText: validationText, readRefusal: readRefusal };
})();
