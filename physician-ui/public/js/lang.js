// The Portal's one language module (#550). Loaded synchronously in <head> of every Portal page but Booth, so the
// language is set before the first paint.
//
// The language is one value, 'th' or 'en'. In the page it lives on <html lang>; on the device under
// `clics_lang` (absent = Thai), the key the audit-dashboard reads too. Copy stays in the document as a pair,
// <span data-lang="th">…</span><span data-lang="en">…</span>, and one CSS rule keyed on html[lang] shows one
// half (css/main.css), so a switch re-renders nothing and loses no draft.
//
//   clicsLang.get()          'th' | 'en'
//   clicsLang.set(lang)      store it, apply it, fire `clics:langchange` on window
//   clicsLang.pick(th, en)   one string, for text that cannot be a pair and is set again each time it shows
//                            (a toast, confirm(), document.title, an error line)
//   clicsLang.pair(th, en)   the pair as HTML, for static copy written in a script: never for stored data
//
// An attribute cannot hold a pair, so it is written from two data attributes, here and nowhere else:
//   data-label-th/-en -> aria-label      data-placeholder-th/-en -> placeholder
//   data-alt-th/-en   -> alt             data-title-th/-en       -> title (on <html>: the tab title)
// One MutationObserver applies them to whatever a script renders or changes later.
(function () {
  'use strict';

  var doc = document.documentElement;
  var KEY = 'clics_lang';
  var OLD_KEY = 'clics_manual_lang';   // the manual's switch, before #550: carried over once
  var SWAPS = [['label', 'aria-label'], ['alt', 'alt'], ['placeholder', 'placeholder'], ['title', 'title']];
  var SELECTOR = SWAPS.map(function (s) { return '[data-' + s[0] + '-th],[data-' + s[0] + '-en]'; }).join(',') + ',.lang-switch [data-set-lang]';

  function valid(v) { return v === 'en' || v === 'th' ? v : null; }
  function read() {
    try {
      var v = valid(localStorage.getItem(KEY));
      if (!v) {
        v = valid(localStorage.getItem(OLD_KEY));
        if (v) localStorage.setItem(KEY, v);
      }
      return v || 'th';
    } catch (e) { return 'th'; }
  }

  var lang = read();

  function applyTo(el) {
    for (var i = 0; i < SWAPS.length; i++) {
      var v = el.getAttribute('data-' + SWAPS[i][0] + '-' + lang);
      if (v == null) continue;
      if (el === doc && SWAPS[i][0] === 'title') { if (document.title !== v) document.title = v; }
      else if (el.getAttribute(SWAPS[i][1]) !== v) el.setAttribute(SWAPS[i][1], v);
    }
    if (el.hasAttribute('data-set-lang') && el.closest('.lang-switch')) {
      var on = el.getAttribute('data-set-lang') === lang;
      el.classList.toggle('is-on', on);
      if (el.getAttribute('aria-pressed') !== String(on)) el.setAttribute('aria-pressed', String(on));
    }
  }
  function apply(root) {
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    if (root.nodeType === 1 && root.matches(SELECTOR)) applyTo(root);
    var els = root.querySelectorAll(SELECTOR);
    for (var i = 0; i < els.length; i++) applyTo(els[i]);
  }
  function applyAll() {
    doc.setAttribute('lang', lang);
    // The manual's own tooling still reads this attribute (scripts/manuals); nothing in the Portal keys on it.
    if (lang === 'en') doc.setAttribute('data-manual-lang', 'en'); else doc.removeAttribute('data-manual-lang');
    applyTo(doc);
    apply(document);
  }

  function set(next) {
    next = valid(next) || 'th';
    try { localStorage.setItem(KEY, next); } catch (e) { /* private mode: the choice holds for this page */ }
    if (next === lang) return;
    lang = next;
    applyAll();
    window.dispatchEvent(new CustomEvent('clics:langchange', { detail: { lang: lang } }));
  }

  applyAll();

  new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === 'attributes') applyTo(r.target);
      else for (var j = 0; j < r.addedNodes.length; j++) apply(r.addedNodes[j]);
    }
  }).observe(document, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: SWAPS.reduce(function (all, s) { return all.concat('data-' + s[0] + '-th', 'data-' + s[0] + '-en'); }, []),
  });

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.lang-switch [data-set-lang]') : null;
    if (!btn) return;
    e.preventDefault();
    set(btn.getAttribute('data-set-lang'));
  });

  // Another tab of this device changed the language: follow it.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    var next = valid(e.newValue) || 'th';
    if (next === lang) return;
    lang = next;
    applyAll();
    window.dispatchEvent(new CustomEvent('clics:langchange', { detail: { lang: lang } }));
  });

  window.clicsLang = {
    get: function () { return lang; },
    set: set,
    pick: function (th, en) { return lang === 'en' ? en : th; },
    pair: function (th, en) { return '<span data-lang="th">' + th + '</span><span data-lang="en">' + en + '</span>'; },
  };
})();
