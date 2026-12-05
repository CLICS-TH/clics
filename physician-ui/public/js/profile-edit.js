// Edit profile (spec #564): the dialog the profile console's Edit profile row opens, over the page the physician
// is on. Loaded by js/shell.js the first time the row is pressed; it needs js/api.js, js/lang.js and
// js/portal-copy.js, which every shell page has.
//
//   clicsProfileEdit.open({ user, photo, shownName, initials, returnFocus })
//
// It holds the photo (Choose photo, Remove photo), the display-name field (the registered name as its
// placeholder, a counter x/60) and Save and Cancel. Save sends what changed to the profile API:
//   PATCH  /auth/me/profile { display_name: string | null }   blank clears it, and the registered name shows again
//   PUT    /auth/me/avatar  { image: base64 JPEG }            the photo, re-encoded here (squareJpeg)
//   DELETE /auth/me/avatar                                    Remove photo
// and fires `clics:profile` on window with what the server kept, so the sidebar, the console and the start
// screen's greeting show it without a reload. A refusal is said in the line its code has here, as a Thai and
// English pair; any other answer in the page's generic line. The display name goes to these routes only: no
// chat or AI request carries it.
(function () {
  'use strict';

  var MAX_NAME = 60;                         // code points, as the server counts them
  var MAX_FILE = 10 * 1024 * 1024;           // the photo as chosen
  var SIDE = 256;                            // the photo as stored: a 256x256 JPEG

  var bi = window.portalCopy.bi;
  var lang = window.clicsLang;

  // The line for each refusal the profile API can send (spec #564 "API contract"), and the browser's own two.
  var REFUSALS = {
    display_name_too_long: { th: 'ชื่อที่แสดงยาวได้ไม่เกิน 60 ตัวอักษร', en: 'The display name can be at most 60 characters.' },
    display_name_invalid: { th: 'ชื่อที่แสดงต้องอยู่ในบรรทัดเดียว และไม่มีอักขระควบคุม', en: 'The display name must be one line, with no control characters.' },
    avatar_type: { th: 'รูปต้องเป็นไฟล์ JPEG, PNG หรือ WebP', en: 'The photo must be a JPEG, PNG or WebP file.' },
    avatar_too_large: { th: 'รูปที่ย่อแล้วยังใหญ่เกินไป กรุณาเลือกรูปอื่น', en: 'The resized photo is still too large. Please choose another photo.' },
    avatar_dimensions: { th: 'ขนาดภาพกว้างหรือสูงเกินกว่าที่รับได้ กรุณาเลือกรูปอื่น', en: 'The photo is too wide or too tall. Please choose another photo.' },
    avatar_exif: { th: 'รูปยังมีข้อมูลกล้องหรือตำแหน่งติดอยู่ กรุณาเลือกรูปอื่น', en: 'The photo still carries camera or location data. Please choose another photo.' },
  };
  var TOO_BIG_TO_SEND = { th: 'รูปมีขนาดใหญ่เกินกว่าที่ส่งได้ กรุณาเลือกรูปอื่น', en: 'The photo is too large to send. Please choose another photo.' };   // HTTP 413
  var FILE_TOO_BIG = { th: 'ไฟล์รูปต้องมีขนาดไม่เกิน 10 MB', en: 'The photo file must be 10 MB or smaller.' };
  var UNREADABLE = { th: 'อ่านไฟล์รูปนี้ไม่ได้ กรุณาเลือกรูปอื่น', en: 'This photo could not be read. Please choose another photo.' };
  var GENERIC = { th: 'บันทึกโปรไฟล์ไม่สำเร็จ กรุณาลองใหม่', en: 'Could not save your profile. Please try again.' };

  function refusalLine(res) {
    if (res && Number(res.httpStatus) === 413) return TOO_BIG_TO_SEND;   // JSON or a proxy's HTML page
    return window.serverCopy.line(res, GENERIC, { own: REFUSALS });
  }

  // Code points, as the server counts them: a Thai vowel or tone mark counts as one.
  function length(s) { return Array.from(s).length; }

  // Whether the file's first bytes are a JPEG (FF D8 FF), a PNG (89 50 4E 47) or a WebP (RIFF....WEBP). Read from
  // the content, not the declared type: a valid photo can arrive with an empty or wrong MIME type.
  async function isPhoto(file) {
    var b;
    try { b = new Uint8Array(await file.slice(0, 12).arrayBuffer()); } catch (e) { return false; }
    var at = function (i, bytes) { return bytes.every(function (x, k) { return b[i + k] === x; }); };
    return at(0, [0xFF, 0xD8, 0xFF]) || at(0, [0x89, 0x50, 0x4E, 0x47]) ||
      (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]));
  }

  // The photo as stored: centre-cropped to a square, drawn on a 256x256 canvas and re-encoded as JPEG, which
  // leaves the file's EXIF (camera, GPS) behind. Refused before anything is sent: a file over 10 MB, content
  // that is not JPEG, PNG or WebP, a file that does not decode. Resolves a Blob; rejects with { copy }.
  async function squareJpeg(file) {
    if (!file) throw { copy: REFUSALS.avatar_type };
    if (file.size > MAX_FILE) throw { copy: FILE_TOO_BIG };
    if (!(await isPhoto(file))) throw { copy: REFUSALS.avatar_type };
    var img;
    try { img = await createImageBitmap(file); } catch (e) { throw { copy: UNREADABLE }; }
    var side = Math.min(img.width, img.height);
    if (!side) throw { copy: UNREADABLE };
    var canvas = document.createElement('canvas');
    canvas.width = SIDE;
    canvas.height = SIDE;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';   // a transparent PNG has no black behind it in the JPEG
    ctx.fillRect(0, 0, SIDE, SIDE);
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
    if (img.close) img.close();
    var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.85); });
    if (!blob) throw { copy: UNREADABLE };
    return blob;
  }
  // The blob as base64, without the data: prefix.
  function base64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).replace(/^data:[^,]*,/, '')); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  }

  var open = null;   // the dialog showing, if any

  function openDialog(opts) {
    if (open) return;
    var user = opts.user || {};
    var registered = { th: user.full_name_th || user.full_name_en || '', en: user.full_name_en || user.full_name_th || '' };
    var draft = {
      name: typeof user.display_name === 'string' ? user.display_name : '',
      photo: opts.photo || null,   // what the preview shows: the stored photo's blob URL or a new one's
      upload: null,                // a new photo to send (Blob)
      remove: false,               // Remove photo pressed, with no new photo after it
    };
    var madeUrl = null;            // a preview URL this dialog made, revoked on close

    var ov = document.createElement('div');
    ov.className = 'modal-overlay profile-overlay';
    ov.innerHTML =
      '<div class="modal-card profile-card" role="dialog" aria-modal="true" aria-labelledby="profileEditTitle" tabindex="-1">' +
        '<h2 id="profileEditTitle">' + bi('แก้ไขโปรไฟล์', 'Edit profile') + '</h2>' +
        '<div class="profile-photo">' +
          '<span class="shell-avatar profile-avatar" id="profilePhoto"></span>' +
          '<div class="profile-photo-actions">' +
            '<button type="button" class="btn btn-ghost" id="profileChoose">' + bi('เลือกรูป', 'Choose photo') + '</button>' +
            '<button type="button" class="btn btn-ghost" id="profileRemove">' + bi('ลบรูป', 'Remove photo') + '</button>' +
          '</div>' +
          '<input type="file" id="profileFile" accept="image/jpeg,image/png,image/webp" hidden />' +
        '</div>' +
        '<label class="profile-label" for="profileName">' + bi('ชื่อที่แสดง', 'Display name') + '</label>' +
        '<input class="profile-field" id="profileName" type="text" autocomplete="nickname" spellcheck="false" />' +
        '<div class="profile-meta"><span class="profile-hint" id="profileHint">' +
          bi('เว้นว่างไว้เพื่อใช้ชื่อที่ลงทะเบียน', 'Leave it empty to use your registered name') + '</span>' +
          '<span class="profile-count" id="profileCount" aria-live="polite"></span></div>' +
        '<p class="error-msg profile-error" id="profileError" role="alert" hidden></p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" id="profileCancel">' + bi('ยกเลิก', 'Cancel') + '</button>' +
          '<button type="button" class="btn btn-primary" id="profileSave">' + bi('บันทึก', 'Save') + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    open = ov;
    var $ = function (id) { return ov.querySelector('#' + id); };
    var field = $('profileName'), count = $('profileCount'), error = $('profileError'), save = $('profileSave');
    var file = $('profileFile'), remove = $('profileRemove'), photo = $('profilePhoto');

    // The registered name is the placeholder, in the reader's language; it is stored data shown as it is.
    field.setAttribute('data-placeholder-th', registered.th);
    field.setAttribute('data-placeholder-en', registered.en);
    field.placeholder = lang.pick(registered.th, registered.en);
    field.setAttribute('aria-describedby', 'profileHint profileCount');
    field.value = draft.name;

    function drawPhoto() {
      photo.textContent = '';
      photo.classList.toggle('has-photo', !!draft.photo);
      if (draft.photo) {
        photo.removeAttribute('data-content');
        var img = document.createElement('img');
        img.src = draft.photo;
        img.alt = '';
        photo.append(img);
      } else {
        var name = field.value.trim() || opts.shownName(Object.assign({}, user, { display_name: null }));
        photo.setAttribute('data-content', '');
        photo.textContent = opts.initials(name);
      }
      remove.hidden = !draft.photo;
    }
    function drawCount() {
      var n = length(field.value.trim());
      count.textContent = n + '/' + MAX_NAME;
      count.classList.toggle('is-over', n > MAX_NAME);
    }
    function say(copy) {
      if (!copy) { error.hidden = true; error.textContent = ''; return; }
      error.replaceChildren(window.serverCopy.pair(copy));
      error.hidden = false;
    }

    function close() {
      document.removeEventListener('keydown', onKey, true);
      ov.remove();
      open = null;
      if (madeUrl) URL.revokeObjectURL(madeUrl);   // the shell fetches the stored photo itself
      var back = opts.returnFocus;
      if (back && document.contains(back) && back.getClientRects().length) back.focus();
    }
    function stops() {
      return Array.prototype.filter.call(ov.querySelectorAll('button, input:not([type="file"]), [href]'),
        function (n) { return !n.disabled && n.getClientRects().length > 0; });
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!busy) close(); return; }
      if (e.key !== 'Tab') return;
      var list = stops();
      if (!list.length) { e.preventDefault(); return; }
      var i = list.indexOf(document.activeElement);
      if (i === -1) { e.preventDefault(); list[e.shiftKey ? list.length - 1 : 0].focus(); }
      else if (e.shiftKey && i === 0) { e.preventDefault(); list[list.length - 1].focus(); }
      else if (!e.shiftKey && i === list.length - 1) { e.preventDefault(); list[0].focus(); }
    }
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', function (e) { if (e.target === ov && !busy) close(); });
    $('profileCancel').addEventListener('click', function () { if (!busy) close(); });
    field.addEventListener('input', function () { drawCount(); if (!draft.photo) drawPhoto(); say(null); });
    field.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } });

    $('profileChoose').addEventListener('click', function () { file.value = ''; file.click(); });
    file.addEventListener('change', async function () {
      var chosen = file.files && file.files[0];
      if (!chosen) return;
      say(null);
      try {
        var blob = await squareJpeg(chosen);
        if (madeUrl) URL.revokeObjectURL(madeUrl);
        madeUrl = URL.createObjectURL(blob);
        draft.upload = blob;
        draft.remove = false;
        draft.photo = madeUrl;
        drawPhoto();
      } catch (e) {
        say(e && e.copy ? e.copy : UNREADABLE);
      }
      $('profileChoose').focus();
    });
    remove.addEventListener('click', function () {
      draft.upload = null;
      draft.remove = true;
      draft.photo = null;
      drawPhoto();
      say(null);
      $('profileChoose').focus();
    });

    // What the server kept is handed to the shell (`clics:profile`) step by step, so a refusal of the photo
    // after the name was saved still leaves the sidebar showing the saved name.
    function kept(fields) { window.dispatchEvent(new CustomEvent('clics:profile', { detail: fields })); }
    var busy = false;
    async function submit() {
      if (busy) return;
      var name = field.value.trim();
      if (length(name) > MAX_NAME) { say(REFUSALS.display_name_too_long); field.focus(); return; }
      busy = true;
      save.disabled = true;
      say(null);
      try {
        var before = typeof user.display_name === 'string' ? user.display_name : '';
        if (name !== before.trim()) {
          var named = await apiFetch('/auth/me/profile', { method: 'PATCH', body: { display_name: name || null } });
          if (!named || !('display_name' in named) || named.error) { say(refusalLine(named)); field.focus(); return; }
          user = Object.assign({}, user, { display_name: named.display_name });
          kept({ display_name: named.display_name });
        }
        if (draft.upload) {
          var sent = await apiFetch('/auth/me/avatar', { method: 'PUT', body: { image: await base64(draft.upload) } });
          if (!sent || !sent.avatar_updated_at) { say(refusalLine(sent)); $('profileChoose').focus(); return; }
          draft.upload = null;
          kept({ avatar_updated_at: sent.avatar_updated_at });
        } else if (draft.remove) {
          var gone = await apiFetch('/auth/me/avatar', { method: 'DELETE' });
          if (gone && gone.error) { say(refusalLine(gone)); return; }
          draft.remove = false;
          kept({ avatar_updated_at: null });
        }
        close();
      } finally {
        busy = false;
        if (open === ov) save.disabled = false;
      }
    }
    save.addEventListener('click', submit);

    drawCount();
    drawPhoto();
    field.focus();
  }

  window.clicsProfileEdit = { open: openDialog, squareJpeg: squareJpeg };
})();
