// Shared AI-usage meter (pilot budget). Renders the physician's AI allowance as a %-only bar —
// raw $ and token counts are operator metrics that read as "spending" to a physician practising
// reasoning, so we show only how much of the allowance is used. Used by the sidebar shell's profile
// console (compact, and its usage ring through usageLevel) and the chat page (mini). One language at a time (js/lang.js): a line is a pair, and a
// tooltip is written from its two data attributes.
(function () {
  function pair(th, en) { return window.clicsLang.pair(th, en); }
  function tip(host, th, en) {
    host.setAttribute('data-title-th', th);
    host.setAttribute('data-title-en', en);
    host.title = window.clicsLang.pick(th, en);
  }

  // How much of the AI allowance is used, from the /auth/me user's usage fields: { pct, level } with level
  // 'ok' (green), 'warn' (amber, from 80%) or 'full' (red, either cap reached); null when the account has no cap
  // (nothing to show). The one rule the meters below and the sidebar's usage ring (js/shell.js) share.
  // Two caps share one figure: the $ cap and (with the local model) a token cap. The figure is whichever is
  // closer to full, and "full" is either one reached.
  function usageLevel(u) {
    if (!u) return null;
    var costLimit = Number(u.usage_limit_effective_usd);
    var hasCost = Number.isFinite(costLimit) && costLimit > 0;
    var tokenLimit = Number(u.usage_limit_effective_tokens);
    var hasTokens = Number.isFinite(tokenLimit) && tokenLimit > 0;
    if (!hasCost && !hasTokens) return null;
    var costUsed = Number(u.usage_cost_usd != null ? u.usage_cost_usd : 0);
    var tokensUsed = Number(u.usage_input_tokens || 0) + Number(u.usage_output_tokens || 0);
    var costPct = hasCost ? costUsed / costLimit : 0;
    var tokenPct = hasTokens ? tokensUsed / tokenLimit : 0;
    var pct = Math.min(100, Math.round(Math.max(costPct, tokenPct) * 100));
    var over = (hasCost && costUsed >= costLimit) || (hasTokens && tokensUsed >= tokenLimit);
    return { pct: pct, level: over ? 'full' : pct >= 80 ? 'warn' : 'ok' };
  }
  // The usage fields of a /auth/me user: what a `clics:usage` event carries after a chat turn.
  var USAGE_FIELDS = ['usage_limit_effective_usd', 'usage_cost_usd', 'usage_limit_effective_tokens', 'usage_input_tokens', 'usage_output_tokens'];
  function usageFields(u) {
    var out = {};
    USAGE_FIELDS.forEach(function (k) { if (u && k in u) out[k] = u[k]; });
    return out;
  }

  // opts.user: the /auth/me user the caller already holds. Without it the meter asks /auth/me itself.
  async function renderUsageBar(host, opts) {
    if (!host) return;
    opts = opts || {};
    var u = opts.user;
    if (!u) {
      var me;
      try { me = await api.me(); } catch (e) { return; }
      u = me && me.user;
    }
    var got = usageLevel(u);
    if (!got) return; // nothing meaningful to show
    var pct = got.pct;
    var over = got.level === 'full';
    var barColor  = over ? 'var(--error,#c64545)'    : got.level === 'warn' ? 'var(--warning,#d4a017)'    : 'var(--success,#5db872)';
    var textColor = over ? 'var(--error-text,#7a1c1c)' : got.level === 'warn' ? 'var(--warning-text,#7a5900)' : 'var(--success-text,#1a6630)';

    if (opts.mini) {
      // Minimal bar showing CURRENT usage — the fill is how much of the allowance is used,
      // climbing green → amber → red. Exact figure shown as text and in the tooltip.
      host.className = 'usage-mini';
      if (over) tip(host, 'ใช้โควตา AI ครบแล้ว — ติดต่อผู้ดูแลระบบ', 'AI allowance used up — contact an administrator');
      else tip(host, 'ใช้โควตา AI ไปแล้ว ' + pct + '%', pct + '% of AI allowance used');
      host.innerHTML = '<span class="um-label">' + pair('โควตา AI', 'AI allowance') + '</span>' +
        '<span class="um-track"><span class="um-fill" style="width:' + pct + '%;background:' + barColor + ';"></span></span>' +
        '<span class="um-pct" style="color:' + textColor + ';">' + (over ? pair('เต็ม', 'Full') : pair('ใช้ไป ' + pct + '%', pct + '% used')) + '</span>';
      return;
    }

    if (opts.chip) {
      // Tiny pill for the slim chat header — "AI 7%", colour-coded; full text in the tooltip.
      host.className = 'usage-chip';
      host.style.color = textColor;
      host.style.borderColor = barColor;
      if (over) tip(host, 'ใช้โควตา AI ครบแล้ว — ติดต่อผู้ดูแลระบบ', 'AI allowance used up — contact an administrator');
      else tip(host, 'โควตา AI ของคุณ — ใช้ไปแล้ว ' + pct + '%', 'Your AI allowance — ' + pct + '% used');
      host.innerHTML = over ? pair('AI · เต็ม', 'AI · full') : ('AI ' + pct + '%');
      return;
    }

    if (opts.compact) {
      // Slim inline bar for the profile menu (js/shell.js) — no boxed card.
      host.className = 'usage-compact';
      host.innerHTML =
        '<div class="uc-row"><span>' + pair('โควตา AI ของคุณ', 'Your AI allowance') + '</span>' +
        '<span class="uc-pct" style="color:' + textColor + ';">' + pair('ใช้ไปแล้ว ' + pct + '%', pct + '% used') + '</span></div>' +
        '<div class="uc-track"><div class="uc-fill" style="width:' + pct + '%;background:' + barColor + ';"></div></div>' +
        (over ? '<div style="color:var(--error-text,#7a1c1c);font-weight:600;margin-top:5px;font-size:var(--fs-body-th);">' + pair('ใช้โควตาครบแล้ว — ติดต่อผู้ดูแลระบบ', 'Allowance used up — contact an administrator.') + '</div>' : '');
      return;
    }
  }
  window.renderUsageBar = renderUsageBar;
  window.usageLevel = usageLevel;
  window.usageFields = usageFields;
})();
