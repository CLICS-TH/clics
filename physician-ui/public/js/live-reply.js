// ---- Streamed reply (backend setting chat_streaming), for the PLE chat and the guest chat ----
// liveReply(bubble, { disarmSlow, nearBottom, scrollToBottom }) -> { onEvent }. Loaded after js/ui.js and
// js/portal-copy.js (aiChip, markdownFragment, announceChat, aiSpeakerLabel, AI_SLOW) and before the page's script.
//
// Turns the typing bubble into the reply as its pieces arrive. The live text is shown as sanitised markdown
// (markdownFragment, plain text if the libs did not load) and is hidden from screen readers: the finished reply is
// announced once, as before, when the page's renderMessage draws it. A clinical artifact block is held back until
// the end (it opens in the side panel from the stored reply).
//
// `replace` means a post-check failed and a corrected reply is coming (#562). The text so far stays on screen,
// dimmed (.msg-stream-stale, a muted text colour that still meets 4.5:1), under a one-line note, "กำลังปรับคำตอบ…";
// once the wait passes AI_SLOW.afterMs (the slow-reply note's delay) the note adds the seconds since the
// `replace`, once a second. The next piece with visible text clears the old text, undims and takes the note down,
// and the new text starts: so a `replace` followed by the kept first reply simply shows that reply again. The
// clock stops then, and when the bubble leaves the page.
//
// The thinking indicator. One line, "กำลังคิด…" or "Thinking…", sits in the bubble under the dots from the moment
// the turn is sent until its first visible text, in a streamed turn and in one answered whole alike, and it is
// announced through #chatLive once per turn (liveReply is created once per turn, by the page's send). A
// whitespace-only first piece keeps it (the bubble would be blank); `replace` takes it down. It names no model
// or provider.
//
// `status` { phase: 'thinking' } (the backend sends it as soon as the turn is accepted, on every streamed
// turn) means the turn is in and nothing is written yet. The line is already up, so it is neither drawn nor
// announced again; the event takes down the "Still working…" line (armSlowNote), which is for a turn not yet
// accepted, and brings the thinking line back if a `replace` had taken it down. done / an error / an abort
// remove the whole bubble (the page does), line and all. Any other phase, like any other event name, is ignored.
(function () {
  'use strict';
  var lang = window.clicsLang;
  var copy = function (th, en) { return { th: th, en: en }; };
  var pick = function (c) { return lang.pick(c.th, c.en); };
  function pairOf(c) {
    var f = document.createDocumentFragment();
    ['th', 'en'].forEach(function (l) { var s = document.createElement('span'); s.setAttribute('data-lang', l); s.textContent = c[l]; f.appendChild(s); });
    return f;
  }
  var THINKING_COPY = copy('กำลังคิด…', 'Thinking…');
  var REFINING_COPY = copy('กำลังปรับคำตอบ…', 'Refining the answer…');
  var refiningFor = function (s) { return copy(REFINING_COPY.th + ' ' + s + ' วินาที', REFINING_COPY.en + ' ' + s + ' s'); };
  function typingNote(c) {
    var n = document.createElement('div');
    n.className = 'typing-note';
    n.appendChild(pairOf(c));
    return n;
  }
  var noop = function () {};
  var never = function () { return false; };

  window.liveReply = function (bubble, opts) {
    opts = opts || {};
    var disarmSlow = opts.disarmSlow || noop, nearBottom = opts.nearBottom || never, scrollToBottom = opts.scrollToBottom || noop;
    var text = '', body = null, note = null, thinking = null, frame = 0, announced = false;
    var stale = false, held = '', clock = 0;   // after `replace`: the old text dimmed, blank pieces held, the note's timer
    var paint = function () {
      frame = 0;
      if (!body) return;
      var stick = nearBottom();
      var fence = text.search(/(^|\n):::/);
      var shown = (fence >= 0 ? text.slice(0, fence) : text).trim();
      var frag = shown ? window.markdownFragment(shown) : null;
      body.replaceChildren();
      if (frag) body.appendChild(frag); else body.textContent = shown;
      if (stick) scrollToBottom();
    };
    var start = function () {
      disarmSlow();
      bubble.replaceChildren(window.aiChip());
      bubble.classList.add('msg-streaming');
      bubble.insertAdjacentHTML('beforeend', '<span class="sr-only">' + lang.pair('กำลังพิมพ์คำตอบ…', 'is writing a reply…') + '</span>');
      body = document.createElement('div');
      body.className = 'msg-stream-body';
      body.setAttribute('aria-hidden', 'true');
      body.setAttribute('data-content', '');
      note = typingNote(REFINING_COPY);
      note.classList.add('typing-refining');
      note.hidden = true;
      bubble.append(note);
      if (thinking) bubble.append(thinking);   // kept until visible text arrives
      bubble.append(body);
    };
    var stopClock = function () { clearInterval(clock); clock = 0; };
    // The refining note, from a `replace`: plain at first, then with the seconds since it once the wait passes
    // AI_SLOW.afterMs. Each `replace` starts it again.
    var startClock = function () {
      stopClock();
      var since = Date.now();
      var after = (window.AI_SLOW && window.AI_SLOW.afterMs) || 8000;
      note.replaceChildren(pairOf(REFINING_COPY));
      clock = setInterval(function () {
        if (!bubble.isConnected) { stopClock(); return; }
        var ms = Date.now() - since;
        if (ms >= after) note.replaceChildren(pairOf(refiningFor(Math.floor(ms / 1000))));
      }, 1000);
    };
    // The text after a `replace` begins: the old text goes, with its dimming and the note.
    var fresh = function () {
      stale = false;
      text = held;
      held = '';
      body.classList.remove('msg-stream-stale');
      note.hidden = true;
      stopClock();
    };
    // accepted: the backend's `status thinking`. Without it this is the line going up as the turn is sent.
    var showThinking = function (accepted) {
      var stick = nearBottom();
      if (accepted && !body) {
        disarmSlow();
        bubble.querySelectorAll('.typing-note:not(.typing-thinking)').forEach(function (n) { n.remove(); });   // the "Still working…" line, if shown
      }
      if (!thinking) {   // already up: never drawn twice
        thinking = typingNote(THINKING_COPY);
        thinking.classList.add('typing-thinking');
        if (body) bubble.insertBefore(thinking, body); else bubble.appendChild(thinking);
      }
      if (!announced) {   // once per turn, however many times the line comes back
        announced = true;
        window.announceChat(window.aiSpeakerLabel(), pick(THINKING_COPY));
      }
      if (stick) scrollToBottom();
    };
    var hideThinking = function () { if (thinking) { thinking.remove(); thinking = null; } };
    var onEvent = function (name, data) {
      if (name === 'delta' && data && typeof data.text === 'string') {
        if (!body) start();
        var visible = /\S/.test(data.text);
        if (stale && !visible) { held += data.text; return; }   // a blank piece would leave nothing to read
        if (stale) fresh();
        if (visible) hideThinking();
        text += data.text;
        if (!frame) frame = requestAnimationFrame(paint);
      } else if (name === 'replace') {
        if (!body) start();
        hideThinking();
        stale = true;
        held = '';
        body.classList.add('msg-stream-stale');
        note.hidden = false;
        startClock();
        paint();
      } else if (name === 'status' && data && data.phase === 'thinking') {
        showThinking(true);
      }
    };
    showThinking(false);   // from send, before the server has said anything
    return { onEvent: onEvent };
  };
})();
