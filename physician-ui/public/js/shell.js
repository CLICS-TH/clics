// The sidebar shell of every signed-in Portal page (DESIGN.md "Sidebar shell"): the one definition of the
// Portal's navigation. A page loads css/shell.css and this file, keeps its content in <main id="main">, and
// carries no top bar of its own. Signed out, nothing is built (the manual keeps its public bar).
//
// Built once, in this order: the skip link (the page's first Tab stop), the phone opener, the sidebar
// (logo, new PLE, history search, PLE history by folder, section links, profile menu) and the drawer backdrop.
// A history entry shows a title and "open" or "ended" only: scores, pass marks, counts and the study arm
// never reach this file's output. Titles and complaints are the physician's own words: they are set as
// text and marked data-content, never parsed as HTML.
//
// One language at a time (js/lang.js): copy written here is a pair (bi), an accessible name or a placeholder
// is written from its two data attributes (label, hint), and a toast is picked when it shows.
//
// One state object, one render(). The shell stays usable when /ples, /ples/folders or /auth/me fail.
(function () {
  'use strict';

  function stored(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function store(key, value) { try { localStorage.setItem(key, value); } catch (e) {} }
  if (!stored('clics_token')) return;

  var root = document.documentElement;
  var api = window.api;
  var UNCAT = '__uncat__';
  var COLLAPSED_KEY = 'clics_sidebar_collapsed';     // kept across sign-out (js/api.js clearPortalSession)
  var FOLDERS_KEY = 'clics_folders_collapsed';
  var path = location.pathname.replace(/\.html$/, '');
  var currentPle = /^\/ple-(chat|result|reflect)$/.test(path) ? new URLSearchParams(location.search).get('id') : null;
  var POSITION = {
    extern: { th: 'เอกซ์เทิร์น', en: 'Extern' }, intern: { th: 'อินเทิร์น', en: 'Intern' },
    resident: { th: 'แพทย์ประจำบ้าน', en: 'Resident' }, fellowship: { th: 'แพทย์ประจำบ้านต่อยอด', en: 'Fellow' },
    staff: { th: 'อาจารย์แพทย์', en: 'Staff physician' }, gp: { th: 'แพทย์ทั่วไป', en: 'General practitioner' },
  };

  var user = {};
  try { user = JSON.parse(stored('clics_user') || 'null') || {}; } catch (e) {}

  var state = {
    ples: null,          // null until the first load answers
    folders: null,
    loadFailed: false,   // the last load did not answer with two lists
    query: '',
    openMenu: null,      // { kind: 'ple' | 'folder' | 'profile', id, view: 'main' | 'move' }
    drawerOpen: false,   // phone only
    collapsed: stored(COLLAPSED_KEY) === '1',
    editing: null,       // { kind: 'ple' | 'folder', id } while a name is edited in place
    folderForm: false,
    notice: null,        // the last failed folder or entry change, as one line of copy: { th, en }
  };

  // ---- small DOM helpers ----
  var LOCAL_ICONS = {
    menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    caret: '<path d="m6 9 6 6 6-6"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    move: '<path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H2"/><path d="m8 16 3-3-3-3"/><path d="M2 13h9"/>',
  };
  function ic(name, size) {
    var s = size || 18;
    if (LOCAL_ICONS[name]) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + LOCAL_ICONS[name] + '</svg>';
    }
    return window.icon ? window.icon(name, s) : '';
  }
  // The pulse-C mark (favicon.svg's geometry), in the current text colour.
  var LOGO = '<svg viewBox="12 10 52 44" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M41.75 45.93 A17 17 0 1 1 41.75 18.07" stroke-width="7"/><path d="M42 32 H47 L50 25 L54 39 L57 32 H60" stroke-width="4"/></svg>';

  function el(tag, attrs, html) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    if (html != null) n.innerHTML = html;       // static markup written in this file only
    return n;
  }
  var bi = window.portalCopy.bi;   // one line of copy in both languages, as HTML (js/portal-copy.js)
  var lang = window.clicsLang;     // js/lang.js
  function $(id) { return document.getElementById(id); }
  function isMobile() { return root.hasAttribute('data-mobile'); }
  function content(node, text) { node.setAttribute('data-content', ''); node.textContent = text; return node; }
  // An accessible name in both languages: js/lang.js keeps aria-label on the one being read.
  function label(node, th, en) {
    node.setAttribute('data-label-th', th);
    node.setAttribute('data-label-en', en);
    node.setAttribute('aria-label', lang.pick(th, en));
    return node;
  }
  // The same, and a placeholder, as attributes of markup written below.
  function labelAttrs(th, en) { return 'aria-label="' + th + '" data-label-th="' + th + '" data-label-en="' + en + '"'; }
  function hintAttrs(th, en) { return 'placeholder="' + th + '" data-placeholder-th="' + th + '" data-placeholder-en="' + en + '"'; }

  // ---- built once ----
  // The manual is the one public page that carries the shell: signed in, its public bar gives way to it.
  var publicBar = root.hasAttribute('data-public') && document.querySelector('body > nav');
  if (publicBar) publicBar.remove();

  var skip = el('a', { class: 'skip-link', href: '#main' }, bi('ข้ามไปยังเนื้อหา', 'Skip to content'));
  var opener = el('button', { type: 'button', id: 'shellOpener', class: 'shell-opener', 'aria-haspopup': 'dialog',
    'aria-expanded': 'false', 'aria-controls': 'shellSidebar' }, ic('menu', 22));
  label(opener, 'เปิดเมนู', 'Open menu');
  var aside = el('aside', { id: 'shellSidebar', class: 'shell-sidebar' },
    '<div class="shell-top">' +
      '<button type="button" class="shell-icon-btn" id="shellCollapse" aria-controls="shellSidebar"></button>' +
      '<a class="shell-logo" href="/dashboard" ' + labelAttrs('CLICS — หน้าเริ่มต้น', 'CLICS — start screen') + '>' + LOGO + '<span class="shell-wordmark" aria-hidden="true">CLICS</span></a>' +
    '</div>' +
    '<div class="shell-rail"><a class="shell-icon-btn" id="shellRailNew" href="/dashboard" ' + labelAttrs('เริ่ม PLE ใหม่', 'New PLE') + '>' + ic('plus', 20) + '</a></div>' +
    '<div class="shell-body">' +
      '<a class="btn btn-primary shell-new" id="shellNewPle" href="/dashboard">' + ic('plus', 18) + '<span>' + bi('เริ่ม PLE ใหม่', 'New PLE') + '</span></a>' +
      '<div class="shell-search" role="search"><input class="shell-field" id="shellSearch" type="search" autocomplete="off" ' +
        hintAttrs('ค้นหาประวัติ', 'Search history') + ' ' + labelAttrs('ค้นหาประวัติ PLE', 'Search PLE history') + ' /></div>' +
      '<div class="shell-history">' +
        '<div class="shell-history-head"><span class="shell-heading" id="shellHistoryLabel">' + bi('ประวัติ', 'History') + '</span>' +
          '<button type="button" class="shell-text-btn" id="shellNewFolder" aria-expanded="false" aria-controls="shellFolderForm">' + ic('folder', 18) + '<span>' + bi('โฟลเดอร์ใหม่', 'New folder') + '</span></button></div>' +
        '<form class="shell-folder-form" id="shellFolderForm" hidden>' +
          '<input class="shell-field" id="shellFolderName" type="text" maxlength="80" autocomplete="off" ' + hintAttrs('ชื่อโฟลเดอร์', 'Folder name') + ' ' + labelAttrs('ชื่อโฟลเดอร์', 'Folder name') + ' />' +
          '<button class="btn btn-primary" type="submit">' + bi('สร้าง', 'Create') + '</button>' +
          '<button class="btn btn-ghost" type="button" id="shellFolderCancel">' + bi('ยกเลิก', 'Cancel') + '</button>' +
        '</form>' +
        '<p class="shell-line error-msg" id="shellNotice" role="alert" hidden></p>' +
        '<div id="shellHistory" role="group" aria-labelledby="shellHistoryLabel"></div>' +
      '</div>' +
      '<div class="shell-links" id="shellLinks">' +
        '<a href="/lpdp">' + bi('ความก้าวหน้า', 'Progress') + '</a>' +
        '<a href="/identity">' + bi('ยืนยันตัวตน', 'Identity') + '</a>' +
        '<a href="/payment">' + bi('การรับเงิน', 'Payments') + '</a>' +
        '<a href="/manual">' + bi('คู่มือ', 'Manual') + '</a>' +
        '<a id="shellAuditorLink" hidden>' + bi('ตรวจประเมิน', 'Auditor console') + '</a>' +
      '</div>' +
      '<div class="shell-profile">' +
        '<button type="button" class="shell-text-btn shell-profile-btn" id="shellProfileBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="shellProfileMenu">' +
          '<span class="shell-avatar">' + ic('user', 16) + '</span><span id="shellProfileBtnName"></span></button>' +
        '<div class="shell-menu shell-profile-menu" id="shellProfileMenu" ' + labelAttrs('บัญชีและการตั้งค่า', 'Account and settings') + ' hidden>' +
          '<div class="shell-profile-id"><b id="shellProfileName"></b><span id="shellProfileLine"></span></div>' +
          // js/boot.js mounts the theme and layout-view toggles here.
          '<div class="shell-menu-block shell-toggles" id="shellToggles"></div>' +
          // The language switch: js/lang.js presses the page's language and answers the clicks.
          '<div class="shell-menu-block shell-lang"><span class="shell-lang-label" id="shellLangLabel">' + bi('ภาษา', 'Language') + '</span>' +
            '<div class="lang-switch" role="group" aria-label="เลือกภาษา" data-label-th="เลือกภาษา" data-label-en="Choose language">' +
              '<button type="button" class="lang-btn" data-set-lang="th" aria-pressed="false">TH</button>' +
              '<button type="button" class="lang-btn" data-set-lang="en" aria-pressed="false">EN</button>' +
            '</div></div>' +
          '<div class="shell-menu-block shell-usage"><div id="shellUsage"></div></div>' +
          '<div class="shell-menu-block" id="linkGoogleWrap" hidden>' +
            '<button class="btn btn-ghost" id="linkGoogleBtn" type="button">' + bi('เชื่อมบัญชี Google', 'Link Google account') + '</button>' +
            '<div id="linkGoogleMsg" class="error-msg" role="alert" aria-live="assertive"></div></div>' +
          '<div class="shell-menu-block" id="shellAuditorRequest" hidden></div>' +
          '<hr class="shell-menu-sep" />' +
          '<button type="button" class="shell-menu-item" id="logoutBtn">' + ic('logout', 18) + '<span>' + bi('ออกจากระบบ', 'Sign out') + '</span></button>' +
        '</div>' +
      '</div>' +
    '</div>');
  var backdrop = el('div', { class: 'shell-backdrop', id: 'shellBackdrop' });
  var menu = el('div', { class: 'shell-menu', id: 'shellMenu', role: 'menu', hidden: '' });

  label(aside, 'เมนูหลัก', 'Main menu');

  document.body.prepend(skip, opener, aside);
  document.body.append(backdrop, menu);

  var historyHost = $('shellHistory');
  var collapseBtn = $('shellCollapse');
  var profileBtn = $('shellProfileBtn');
  var profileMenu = $('shellProfileMenu');
  var search = $('shellSearch');

  Array.prototype.forEach.call(aside.querySelectorAll('#shellLinks a[href]'), function (a) {
    if (a.getAttribute('href') === path) a.setAttribute('aria-current', 'page');
  });

  // ---- data ----
  // A PLE with no stored title and no complaint is named by this file, with its date: interface text, a pair.
  function untitledParts(p) {
    var d = new Date(p.started_at);
    return { th: ['หน่วยการเรียนรู้เชิงวิชาชีพ', d.toLocaleDateString('th-TH')], en: ['Professional Learning Episode', d.toLocaleDateString('en-GB')] };
  }
  function untitled(p) {
    var parts = untitledParts(p);
    return { th: parts.th.join(' '), en: parts.en.join(' ') };
  }
  function title(p) {
    if (p.title || p.chief_complaint) return p.title || p.chief_complaint;
    var u = untitled(p);
    return lang.pick(u.th, u.en);
  }
  // Is `value` the name this PLE already goes by? For an untitled one that is the name this file gives it, in
  // either language: the rename field may still hold the name of the language the page was in when it opened.
  function isNameOf(p, value) {
    if (p.title || p.chief_complaint) return value === (p.title || p.chief_complaint);
    var u = untitled(p);
    return value === u.th || value === u.en;
  }
  // The name of a PLE, written into `node`: what is stored is marked as content and shown as stored; the name
  // this file gives an untitled one is not stored data, so it is not marked and follows the language. Its date
  // is a part of its own (.shell-untitled-date), which css/shell.css keeps whole where the name is cut short:
  // the date is all that tells two untitled PLEs apart.
  function nameInto(node, p) {
    if (p.title || p.chief_complaint) return content(node, p.title || p.chief_complaint);
    var parts = untitledParts(p);
    node.removeAttribute('data-content');
    node.textContent = '';
    ['th', 'en'].forEach(function (l) {
      var half = el('span', { 'data-lang': l, class: 'shell-untitled' });
      var term = el('span', { class: 'shell-untitled-term' });
      var date = el('span', { class: 'shell-untitled-date' });
      term.textContent = parts[l][0];
      date.textContent = parts[l][1];
      half.append(term, ' ', date);
      node.append(half);
    });
    return node;
  }
  function collapsedFolders() {
    try { return new Set(JSON.parse(stored(FOLDERS_KEY) || '[]')); } catch (e) { return new Set(); }
  }
  // What a refused change says, as one line of copy: the line js/api.js holds for the answer (serverCopy), else
  // this file's own. The server's sentence is never shown as it came.
  function refusal(res, th, en) { return window.serverCopy.line(res, { th: th, en: en }, { validation: { th: th, en: en } }); }
  async function load() {
    var got;
    try { got = await Promise.all([api.getFolders(), api.getPlEs()]); } catch (e) { got = []; }
    // An error envelope is not an empty list: saying "no episodes yet" to a physician with a history is wrong.
    state.loadFailed = !Array.isArray(got[0]) || !Array.isArray(got[1]);
    // Retry is offered only where loading again can succeed: not after a refusal the server decided on
    // (serverCopy.mayRetry, js/api.js), which the same request would meet again.
    state.loadRetry = [got[0], got[1]].every(function (g) { return Array.isArray(g) || window.serverCopy.mayRetry(g); });
    if (!state.loadFailed) { state.folders = got[0]; state.ples = got[1]; }
    render();
  }

  // ---- render ----
  function line(html, id) { return el('p', { class: 'shell-line', id: id }, html); }

  function menuButton(kind, id, nameId) {
    var open = !!state.openMenu && state.openMenu.kind === kind && state.openMenu.id === id;
    var b = el('button', { type: 'button', class: 'shell-icon-btn', 'data-menu': kind, 'data-id': id,
      'aria-haspopup': 'menu', 'aria-expanded': String(open) }, ic('more', 18));
    // Its name is this file's words (its own aria-label, in the page's language) and then the title or folder
    // name where the row already shows it: the stored name is in no attribute, and on screen once.
    b.id = 'shellOptions-' + kind + '-' + id;
    b.setAttribute('aria-labelledby', b.id + ' ' + nameId);
    return label(b, 'ตัวเลือกของ', 'Options for');
  }
  function editField(kind, id, value, max) {
    var input = el('input', { class: 'shell-field', type: 'text', maxlength: max, 'data-edit': kind, 'data-id': id });
    if (kind === 'ple') label(input, 'ชื่อการสนทนา', 'Conversation title'); else label(input, 'ชื่อโฟลเดอร์', 'Folder name');
    input.value = value;
    return input;
  }
  function entryNode(p) {
    var row = el('div', { class: 'shell-entry', 'data-id': p.id });
    if (state.editing && state.editing.kind === 'ple' && state.editing.id === p.id) {
      row.append(editField('ple', p.id, title(p), 120));
      return row;
    }
    var a = el('a', { class: 'shell-entry-link', href: '/ple-chat?id=' + encodeURIComponent(p.id) });
    if (p.id === currentPle) a.setAttribute('aria-current', 'page');
    a.append(nameInto(el('span', { class: 'shell-entry-title', id: 'shellName-ple-' + p.id }), p),
      el('span', { class: 'shell-entry-state' }, p.status === 'active' ? bi('เปิดอยู่', 'Open') : bi('สิ้นสุดแล้ว', 'Ended')));
    row.append(a, menuButton('ple', p.id, 'shellName-ple-' + p.id));
    return row;
  }
  function folderNode(key, folder, items, forceOpen) {
    var shut = !forceOpen && collapsedFolders().has(key);
    var box = el('div', { class: 'shell-folder' + (shut ? ' is-collapsed' : ''), 'data-key': key });
    var head = el('div', { class: 'shell-folder-head' });
    if (folder && state.editing && state.editing.kind === 'folder' && state.editing.id === key) {
      head.append(editField('folder', key, folder.name, 80));
    } else {
      var toggle = el('button', { type: 'button', class: 'shell-folder-toggle', 'data-toggle': key, 'aria-expanded': String(!shut) },
        '<span class="shell-caret">' + ic('caret', 16) + '</span>');
      var name = el('span', { class: 'shell-folder-name', id: 'shellName-folder-' + key });
      if (folder) content(name, folder.name); else name.innerHTML = bi('ไม่จัดหมวด', 'Uncategorized');
      var count = el('span', { class: 'shell-count' });
      count.textContent = String(items.length);
      toggle.append(name, count);
      head.append(toggle);
      if (folder) head.append(menuButton('folder', key, 'shellName-folder-' + key));
    }
    var body = el('div', { class: 'shell-folder-body' });
    if (items.length) items.forEach(function (p) { body.append(entryNode(p)); });
    else body.append(line(bi('ยังไม่มีการสนทนาในโฟลเดอร์นี้', 'No conversations here yet')));
    box.append(head, body);
    return box;
  }

  // The history is rebuilt whole on every render (the /auth/me answer, a phone/desktop switch, a reload after
  // a delete). Two things outlive that: a rename in progress keeps what was typed and its caret, and whatever
  // held focus in the history holds it again (an entry that moved keeps focus on its menu button).
  var redrawing = false;
  function renderHistory() {
    var held = historyHost.contains(document.activeElement) ? document.activeElement : null;
    var field = historyHost.querySelector('[data-edit]');
    var draft = field && { kind: field.dataset.edit, id: field.dataset.id, value: field.value, start: field.selectionStart, end: field.selectionEnd };
    var row = held && held.closest('.shell-entry');
    redrawing = true;
    try { drawHistory(); } finally { redrawing = false; }
    var now = historyHost.querySelector('[data-edit]');
    if (now && draft && now.dataset.edit === draft.kind && now.dataset.id === draft.id) now.value = draft.value;
    if (!now) state.editing = null;   // the entry being renamed is no longer listed
    if (!held) return;
    var to = held.matches('[data-edit]') ? now
      : held.dataset.menu ? trigger({ kind: held.dataset.menu, id: held.dataset.id })
      : held.dataset.toggle ? Array.prototype.find.call(historyHost.querySelectorAll('[data-toggle]'), function (b) { return b.dataset.toggle === held.dataset.toggle; })
      : held.id ? $(held.id)
      : row ? Array.prototype.find.call(historyHost.querySelectorAll('.shell-entry'), function (r) { return r.dataset.id === row.dataset.id; })
      : null;
    if (to && to.classList.contains('shell-entry')) to = to.querySelector('.shell-entry-link');
    // Inside a collapsed folder nothing can take focus: its folder's toggle does.
    if (to && !to.getClientRects().length && to.closest('.shell-folder')) to = to.closest('.shell-folder').querySelector('[data-toggle]');
    if (!to) return;
    to.focus();
    if (to === now && draft && now.value === draft.value) now.setSelectionRange(draft.start, draft.end);
  }
  function drawHistory() {
    historyHost.textContent = '';
    if (state.loadFailed) {
      var p = line(bi('โหลดประวัติไม่สำเร็จ', 'Could not load your history'), 'shellLoadError');
      p.classList.add('error-msg');
      p.setAttribute('role', 'alert');
      historyHost.append(p);
      if (state.loadRetry !== false) historyHost.append(el('button', { type: 'button', class: 'shell-text-btn', id: 'shellRetry' }, ic('refresh', 18) + '<span>' + bi('ลองใหม่', 'Retry') + '</span>'));
      return;
    }
    if (!state.ples) { historyHost.append(line(bi('กำลังโหลด…', 'Loading…'))); return; }
    if (!state.ples.length && !state.folders.length) {
      historyHost.append(line(bi('ยังไม่มีประวัติ PLE', 'No PLEs yet'), 'shellHistoryEmpty'));
      return;
    }
    var q = state.query.trim().toLowerCase();
    var shown = !q ? state.ples : state.ples.filter(function (p) {
      return ((p.title || '') + '\n' + (p.chief_complaint || '')).toLowerCase().indexOf(q) !== -1;
    });
    if (q && !shown.length) {
      historyHost.append(line(bi('ไม่พบรายการที่ตรงกับคำค้น', 'No episodes match your search'), 'shellSearchEmpty'));
      return;
    }
    var byFolder = new Map(state.folders.map(function (f) { return [f.id, []]; }));
    var uncat = [];
    shown.forEach(function (p) { (byFolder.get(p.folder_id) || uncat).push(p); });
    state.folders.forEach(function (f) {
      if (q && !byFolder.get(f.id).length) return;      // a search lists only folders that hold a match
      historyHost.append(folderNode(f.id, f, byFolder.get(f.id), !!q));
    });
    if (uncat.length || (!q && !state.folders.length)) historyHost.append(folderNode(UNCAT, null, uncat, !!q));
  }

  function item(action, iconName, html, extra) {
    var b = el('button', Object.assign({ type: 'button', class: 'shell-menu-item', role: 'menuitem', tabindex: '-1', 'data-act': action }, extra || {}),
      (iconName ? ic(iconName, 18) : '') + '<span>' + html + '</span>');
    return b;
  }
  // Where an entry menu's button was when its menu was placed.
  var placedAt = '';
  function spot(button) {
    if (!button) return '';
    var r = button.getBoundingClientRect();
    return Math.round(r.left) + ',' + Math.round(r.top);
  }
  function renderMenu() {
    var m = state.openMenu;
    menu.textContent = '';
    if (!m || m.kind === 'profile') { menu.hidden = true; return; }
    if (m.kind === 'folder') {
      label(menu, 'ตัวเลือกโฟลเดอร์', 'Folder options');
      menu.append(item('rename', 'pencil', bi('เปลี่ยนชื่อ', 'Rename')),
        item('delete', 'trash', bi('ลบโฟลเดอร์', 'Delete folder'), { class: 'shell-menu-item is-danger' }));
    } else if (m.view === 'move') {
      label(menu, 'ย้ายไปที่โฟลเดอร์', 'Move to folder');
      var ple = state.ples.find(function (p) { return p.id === m.id; }) || {};
      var here = state.folders.some(function (f) { return f.id === ple.folder_id; }) ? ple.folder_id : '';
      // A menu holds items only: the visible heading is kept from assistive technology, which reads the same
      // words as the menu's name (aria-label above).
      menu.append(el('p', { class: 'shell-menu-title', 'aria-hidden': 'true' }, bi('ย้ายไปที่', 'Move to')));
      [{ id: '', name: null }].concat(state.folders).forEach(function (f) {
        var b = item('move-to', here === f.id ? 'check' : 'folder', '', { role: 'menuitemradio', 'aria-checked': String(here === f.id), 'data-folder': f.id });
        if (f.name == null) b.lastChild.innerHTML = bi('ไม่จัดหมวด', 'Uncategorized'); else content(b.lastChild, f.name);
        menu.append(b);
      });
    } else {
      label(menu, 'ตัวเลือกการสนทนา', 'Conversation options');
      menu.append(item('rename', 'pencil', bi('เปลี่ยนชื่อ', 'Rename')),
        item('move', 'move', bi('ย้ายโฟลเดอร์', 'Move to folder'), { 'aria-haspopup': 'menu' }),
        item('delete', 'trash', bi('ลบ', 'Delete'), { class: 'shell-menu-item is-danger' }));
    }
    menu.hidden = false;
    // Beside its button, kept inside the viewport.
    var t = trigger(m);
    var r = t ? t.getBoundingClientRect() : { left: 8, bottom: 8, top: 8 };
    var w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    menu.style.top = Math.max(8, r.bottom + 4 + h > window.innerHeight - 8 ? r.top - h - 4 : r.bottom + 4) + 'px';
    placedAt = spot(t);
  }

  function renderFrame() {
    var mobile = isMobile();
    var open = mobile && state.drawerOpen;
    root.setAttribute('data-shell', state.collapsed ? 'collapsed' : 'open');
    root.classList.toggle('shell-drawer-open', open);
    // Phone: a modal dialog while open, and out of the tab order while closed. Desktop: the page's navigation.
    aside.setAttribute('role', open ? 'dialog' : 'navigation');
    if (open) aside.setAttribute('aria-modal', 'true'); else aside.removeAttribute('aria-modal');
    aside.inert = mobile && !open;
    opener.setAttribute('aria-expanded', String(open));
    var shut = !mobile && state.collapsed;
    collapseBtn.innerHTML = ic(mobile ? 'x' : 'sidebar', 20);
    if (mobile) label(collapseBtn, 'ปิดเมนู', 'Close menu');
    else if (shut) label(collapseBtn, 'ขยายแถบข้าง', 'Expand sidebar');
    else label(collapseBtn, 'ย่อแถบข้าง', 'Collapse sidebar');
    if (mobile) collapseBtn.removeAttribute('aria-expanded'); else collapseBtn.setAttribute('aria-expanded', String(!shut));

    var profileOpen = !!state.openMenu && state.openMenu.kind === 'profile';
    profileMenu.hidden = !profileOpen;
    // It holds toggles, a meter and buttons, so it is a small dialog, not a menu of items; the button says so
    // (aria-haspopup="dialog"). The role is set only while it is open, as the phone drawer's is.
    if (profileOpen) profileMenu.setAttribute('role', 'dialog'); else profileMenu.removeAttribute('role');
    profileBtn.setAttribute('aria-expanded', String(profileOpen));
    $('shellFolderForm').hidden = !state.folderForm;
    $('shellNewFolder').setAttribute('aria-expanded', String(state.folderForm));
    var notice = $('shellNotice');
    var said = state.notice;
    if (said) notice.replaceChildren(window.serverCopy.pair(said)); else notice.textContent = '';
    notice.hidden = !said;

    var name = user.full_name_th || user.full_name_en || '';
    if (name) { content($('shellProfileBtnName'), name); content($('shellProfileName'), name); }
    else { $('shellProfileBtnName').innerHTML = bi('บัญชี', 'Account'); $('shellProfileName').textContent = ''; }
    // The specialty is the name the account holds; the position is this file's word for it.
    var line = $('shellProfileLine');
    var position = user.position ? POSITION[user.position] : null;
    line.textContent = '';
    if (user.specialty_name_th) line.append(content(el('span'), user.specialty_name_th));
    if (user.specialty_name_th && position) line.append(' · ');
    if (position) line.append(el('span', null, bi(position.th, position.en)));
    var auditor = $('shellAuditorLink');
    auditor.hidden = !user.can_audit;
    if (user.can_audit) auditor.setAttribute('href', (window.CLICS_DASHBOARD_URL || '/audit') + '/login'); else auditor.removeAttribute('href');
  }

  function render() {
    renderFrame();
    renderHistory();
    renderMenu();
  }

  // ---- menus ----
  function trigger(m) {
    if (!m) return null;
    if (m.kind === 'profile') return profileBtn;
    return Array.prototype.find.call(historyHost.querySelectorAll('[data-menu="' + m.kind + '"]'), function (b) { return b.dataset.id === m.id; }) || null;
  }
  function closeMenu(returnFocus) {
    var m = state.openMenu;
    if (!m) return;
    state.openMenu = null;
    render();
    var t = returnFocus && trigger(m);
    if (t) t.focus();
  }
  function openMenu(m) {
    state.openMenu = m;
    render();
    var first = (m.kind === 'profile' ? profileMenu : menu).querySelector('button:not([disabled]), a[href]');
    if (first) first.focus();
  }
  var auditorAsked = false;
  function openProfile() {
    openMenu({ kind: 'profile' });
    if (window.renderUsageBar) window.renderUsageBar($('shellUsage'), { compact: true });
    if (!auditorAsked) { auditorAsked = true; auditorRequest(); }
  }

  // ---- changes to the history ----
  function startEdit(kind, id) {
    state.openMenu = null;
    state.editing = { kind: kind, id: id };
    render();
    var input = historyHost.querySelector('[data-edit]');
    if (input) { input.focus(); input.select(); }
  }
  async function finishEdit(input, commit) {
    var ed = state.editing;
    if (!ed || input.dataset.done) return;
    input.dataset.done = '1';
    var value = input.value.trim();
    state.editing = null;
    if (commit && value) {
      if (ed.kind === 'ple') {
        var p = state.ples.find(function (x) { return x.id === ed.id; });
        if (p && !isNameOf(p, value)) {
          var saved = await api.updatePle(ed.id, { title: value });
          if (saved && saved.title) p.title = saved.title;
          else state.notice = refusal(saved, 'เปลี่ยนชื่อไม่สำเร็จ', 'Could not rename the conversation');
        }
      } else {
        var f = state.folders.find(function (x) { return x.id === ed.id; });
        if (f && value !== f.name) {
          var named = await api.renameFolder(ed.id, value);
          if (named && named.name) f.name = named.name;
          else state.notice = refusal(named, 'เปลี่ยนชื่อโฟลเดอร์ไม่สำเร็จ', 'Could not rename the folder');
        }
      }
    }
    var hadFocus = document.activeElement === input || document.activeElement === document.body;
    render();
    var t = hadFocus && trigger(ed);
    if (t) t.focus();
  }
  // The delete dialogs name what is deleted. The name goes in as text after the dialog is built, once in
  // each language's half.
  function confirmDelete(opts, name, ple) {
    var done = window.confirmModal(opts);
    Array.prototype.forEach.call(document.querySelectorAll('.modal-overlay [data-shell-name]'), function (slot) {
      if (ple && !ple.title && !ple.chief_complaint) { nameInto(slot, ple); slot.prepend('"'); slot.append('"'); }
      else content(slot, '"' + name + '"');
    });
    return done;
  }
  async function deletePle(id) {
    var p = state.ples.find(function (x) { return x.id === id; });
    if (!p) return;
    var ok = await confirmDelete({
      title: bi('ลบการสนทนา?', 'Delete conversation?'),
      body: bi('ลบถาวร: <b data-shell-name></b>', 'Delete <b data-shell-name></b> for good? This cannot be undone.'),
      confirmLabel: bi('ลบ', 'Delete'), danger: true,
    }, title(p), p);
    if (!ok) return;
    var res = await api.deletePle(id);
    if (!res || !res.ok) { window.toast(lang.pick('ลบไม่สำเร็จ', 'Could not delete the conversation'), 'error'); return; }
    if (id === currentPle) { location.href = '/dashboard'; return; }
    state.ples = state.ples.filter(function (x) { return x.id !== id; });
    render();
    search.focus();
  }
  async function deleteFolder(id) {
    var f = state.folders.find(function (x) { return x.id === id; });
    if (!f) return;
    var ok = await confirmDelete({
      title: bi('ลบโฟลเดอร์?', 'Delete folder?'),
      body: bi('ลบโฟลเดอร์ <b data-shell-name></b>? การสนทนาจะย้ายไปยัง “ไม่จัดหมวด”', 'Delete the folder <b data-shell-name></b>? Its conversations move to Uncategorized.'),
      confirmLabel: bi('ลบ', 'Delete'), danger: true,
    }, f.name);
    if (!ok) return;
    var res = await api.deleteFolder(id);
    if (!res || !res.ok) state.notice = refusal(res, 'ลบโฟลเดอร์ไม่สำเร็จ', 'Could not delete the folder');
    await load();   // either way: the folder may already be gone on the server
    search.focus();
  }
  async function movePle(id, folderId) {
    var saved = await api.updatePle(id, { folder_id: folderId || null });
    if (saved && saved.id) {
      var p = state.ples.find(function (x) { return x.id === id; });
      if (p) p.folder_id = saved.folder_id == null ? null : saved.folder_id;
      render();
    } else {
      window.toast(lang.pick('ย้ายโฟลเดอร์ไม่สำเร็จ', 'Could not move the conversation'), 'error');
      await load();
    }
  }

  menu.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    var m = state.openMenu;
    if (!b || !m) return;
    var act = b.dataset.act;
    if (act === 'rename') { startEdit(m.kind, m.id); return; }
    if (act === 'move') { openMenu({ kind: 'ple', id: m.id, view: 'move' }); return; }
    closeMenu(true);   // focus is back on the entry's button before a dialog opens or the list changes
    if (act === 'move-to') movePle(m.id, b.dataset.folder);
    else if (m.kind === 'ple') deletePle(m.id);
    else deleteFolder(m.id);
  });

  historyHost.addEventListener('click', function (e) {
    var b = e.target.closest('[data-menu], [data-toggle], #shellRetry');
    if (!b) return;
    if (b.id === 'shellRetry') { state.loadFailed = false; state.ples = null; render(); load(); return; }
    if (b.dataset.toggle) {
      var set = collapsedFolders();
      if (set.has(b.dataset.toggle)) set.delete(b.dataset.toggle); else set.add(b.dataset.toggle);
      store(FOLDERS_KEY, JSON.stringify(Array.from(set)));
      render();
      var again = Array.prototype.find.call(historyHost.querySelectorAll('[data-toggle]'), function (x) { return x.dataset.toggle === b.dataset.toggle; });
      if (again) again.focus();
      return;
    }
    var same = state.openMenu && state.openMenu.kind === b.dataset.menu && state.openMenu.id === b.dataset.id;
    if (same) closeMenu(true); else openMenu({ kind: b.dataset.menu, id: b.dataset.id, view: 'main' });
  });
  historyHost.addEventListener('keydown', function (e) {
    if (!e.target.matches('[data-edit]')) return;
    if (e.key === 'Enter') { e.preventDefault(); finishEdit(e.target, true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishEdit(e.target, false); }
  });
  historyHost.addEventListener('focusout', function (e) {
    if (redrawing) return;   // the field is being redrawn, not left
    if (e.target.matches('[data-edit]')) finishEdit(e.target, true);
  });
  // The entry menu is placed beside its button once: a scroll that moves the button away closes it. A scroll
  // that ended before the menu opened (its event arrives a frame late) has moved nothing since.
  aside.addEventListener('scroll', function () {
    var m = state.openMenu;
    if (m && m.kind !== 'profile' && spot(trigger(m)) !== placedAt) closeMenu(false);
  }, true);

  search.addEventListener('input', function () { state.query = search.value; state.openMenu = null; render(); });

  $('shellNewFolder').addEventListener('click', function () {
    state.folderForm = !state.folderForm;
    render();
    if (state.folderForm) $('shellFolderName').focus();
  });
  $('shellFolderCancel').addEventListener('click', function () {
    state.folderForm = false;
    $('shellFolderName').value = '';
    render();
    $('shellNewFolder').focus();
  });
  $('shellFolderForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var name = $('shellFolderName').value.trim();
    if (!name) return;
    var made = await api.createFolder(name);
    if (!made || !made.id) { state.notice = refusal(made, 'สร้างโฟลเดอร์ไม่สำเร็จ', 'Could not create the folder'); render(); return; }
    if (state.folders) state.folders.push(made); else await load();
    state.folderForm = false;
    state.notice = null;
    $('shellFolderName').value = '';
    render();
    $('shellNewFolder').focus();
  });

  // ---- new PLE: the start screen, or its box when already there ----
  function toStart(e) {
    if (path !== '/dashboard') return;
    var box = $('complaint');
    if (!box) return;
    e.preventDefault();
    setDrawer(false, true);
    box.focus();
  }
  $('shellNewPle').addEventListener('click', toStart);
  $('shellRailNew').addEventListener('click', toStart);

  // ---- drawer (phone) and collapse (desktop) ----
  function setDrawer(open, keepFocus) {
    if (state.drawerOpen === open) return;
    state.drawerOpen = open;
    state.openMenu = null;
    render();
    if (keepFocus) return;
    if (open) collapseBtn.focus(); else opener.focus();
  }
  opener.addEventListener('click', function () { setDrawer(true); });
  backdrop.addEventListener('click', function () { setDrawer(false); });
  collapseBtn.addEventListener('click', function () {
    if (isMobile()) { setDrawer(false); return; }
    state.collapsed = !state.collapsed;
    state.openMenu = null;
    store(COLLAPSED_KEY, state.collapsed ? '1' : '0');
    render();
  });
  new MutationObserver(function () {
    if (!isMobile()) state.drawerOpen = false;
    else if (state.editing) state.drawerOpen = true;   // a rename in progress stays on screen, in the drawer
    state.openMenu = null;
    render();
  }).observe(root, { attributes: true, attributeFilter: ['data-mobile'] });

  skip.addEventListener('click', function (e) {
    var main = $('main');
    if (!main) return;
    e.preventDefault();
    main.focus();
    main.scrollIntoView({ block: 'start' });
  });

  // ---- profile menu ----
  profileBtn.addEventListener('click', function () {
    if (state.openMenu && state.openMenu.kind === 'profile') closeMenu(true); else openProfile();
  });
  $('logoutBtn').addEventListener('click', function (e) { e.preventDefault(); window.clicsSignOut(); });

  // ---- keys and outside clicks ----
  function focusables(box) {
    return Array.prototype.filter.call(box.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      function (n) { return !n.disabled && n.getClientRects().length > 0; });
  }
  document.addEventListener('keydown', function (e) {
    if (document.querySelector('.modal-overlay')) return;   // a dialog above the shell owns the keyboard
    var m = state.openMenu;
    if (e.key === 'Escape') {
      if (m) { e.preventDefault(); closeMenu(true); }
      else if (isMobile() && state.drawerOpen) { e.preventDefault(); setDrawer(false); }
      return;
    }
    if (m && m.kind !== 'profile' && menu.contains(document.activeElement)) {
      var items = Array.prototype.slice.call(menu.querySelectorAll('[role^="menuitem"]'));
      var at = items.indexOf(document.activeElement);
      var to = e.key === 'ArrowDown' ? (at + 1) % items.length : e.key === 'ArrowUp' ? (at - 1 + items.length) % items.length
        : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : -1;
      if (to !== -1) { e.preventDefault(); items[to].focus(); return; }
      if (e.key === 'Tab') { e.preventDefault(); closeMenu(true); return; }
    }
    if (e.key === 'Tab' && isMobile() && state.drawerOpen) {
      var stops = focusables(aside);
      if (!stops.length) return;
      var i = stops.indexOf(document.activeElement);
      if (i === -1) { e.preventDefault(); stops[e.shiftKey ? stops.length - 1 : 0].focus(); }
      else if (e.shiftKey && i === 0) { e.preventDefault(); stops[stops.length - 1].focus(); }
      else if (!e.shiftKey && i === stops.length - 1) { e.preventDefault(); stops[0].focus(); }
    }
  });
  document.addEventListener('click', function (e) {
    var m = state.openMenu;
    if (!m || !e.target.isConnected) return;
    var inside = m.kind === 'profile' ? profileMenu.contains(e.target) || profileBtn.contains(e.target)
      : menu.contains(e.target) || !!e.target.closest('[data-menu]');
    if (!inside && !e.target.closest('.modal-overlay')) closeMenu(false);
  });

  // ---- account: /auth/me refreshes the cached user, and decides the Google link ----
  var me = api.me().catch(function () { return null; }).then(function (res) {
    var u = res && res.user;
    if (!u) return null;
    user = Object.assign({}, user, u);
    store('clics_user', JSON.stringify(user));
    render();
    if (!(Array.isArray(u.linked_providers) && u.linked_providers.indexOf('google') !== -1)) offerGoogleLink();
    return u;
  });

  // "Link Google" shows only when Google is configured and the account has not linked it. The sign-in
  // scripts load here, on demand, so a linked account never fetches them.
  function addScript(src, type) {
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src;
      if (type) s.type = type;
      s.onload = s.onerror = function () { resolve(); };
      document.head.appendChild(s);
    });
  }
  async function offerGoogleLink() {
    if (!window.clicsGoogleSignIn) { await addScript('/js/google-config.js'); await addScript('/js/google-signin.js'); }
    if (typeof window.CLICS_SUPABASE_CONFIGURED !== 'boolean') {
      var ready = new Promise(function (resolve) {
        window.addEventListener('clics:sbready', resolve, { once: true });
        setTimeout(resolve, 8000);
      });
      addScript('/js/supabase-client.js', 'module');
      await ready;
    }
    if (!window.CLICS_SUPABASE_CONFIGURED || !window.sbClient || !window.clicsGoogleSignIn) return;
    $('linkGoogleWrap').hidden = false;
    window.clicsGoogleSignIn($('linkGoogleBtn'), { flow: 'link', marker: { kind: 'link' },
      onError: function (copy) { $('linkGoogleMsg').replaceChildren(window.serverCopy.pair(copy)); } });
  }

  // A physician without the auditor role can ask for it. Asked for once, the first time the menu opens.
  async function auditorRequest() {
    if (user.can_audit || user.role !== 'physician') return;
    var host = $('shellAuditorRequest');
    var res = null;
    try { res = await api.getAuditorRequest(); } catch (e) {}
    if (!res || !res.ok || !res.body) return;
    if (res.body.can_audit) { user.can_audit = true; render(); return; }
    var b = el('button', { type: 'button', class: 'btn btn-ghost' });
    var msg = el('p', { class: 'shell-line error-msg', id: 'shellAuditorMsg', role: 'alert', hidden: '' });
    function pending() { b.disabled = true; b.innerHTML = bi('รออนุมัติ', 'Pending approval'); }
    if (res.body.request && res.body.request.status === 'pending') pending();
    else {
      b.innerHTML = bi('ขอสิทธิ์ผู้ตรวจ', 'Request auditor role');
      b.addEventListener('click', async function () {
        b.disabled = true;
        msg.hidden = true;
        var sent = null;
        try { sent = await api.requestAuditor(); } catch (e) {}
        var body = (sent && sent.body) || {};
        var code = body.code;
        if (sent && (sent.status === 202 || (sent.status === 409 && code === 'pending'))) pending();
        else if (sent && sent.status === 409 && code === 'already_auditor') { user.can_audit = true; host.hidden = true; render(); }
        else {
          // Any other answer says why, in the line js/api.js holds for it (serverCopy). The button comes back
          // only where asking again can succeed; after a refusal the server decided on, it stays off.
          var again = window.serverCopy.mayRetry({ httpStatus: sent ? sent.status : 0 });
          window.serverCopy.into(msg, body, again
            ? { th: 'ส่งคำขอไม่สำเร็จ กรุณาลองใหม่', en: 'Could not send the request. Please try again.' }
            : { th: 'ส่งคำขอไม่สำเร็จ', en: 'Could not send the request.' });
          msg.hidden = false;
          b.disabled = !again;
        }
      });
    }
    host.append(b, msg);
    host.hidden = false;
  }

  // The message the Callback page leaves after a Google link, shown on whichever page it returns to.
  try {
    var linked = sessionStorage.getItem('clics_link_msg');
    if (linked) { sessionStorage.removeItem('clics_link_msg'); window.toast(lang.pick('เชื่อมบัญชี Google สำเร็จ', 'Google account linked.'), 'success'); }
  } catch (e) {}

  // A switch of language redraws what was picked for the language then: the dated title of an untitled PLE.
  window.addEventListener('clics:langchange', render);

  window.clicsShell = { me: me, reload: load };
  render();
  load();
})();
