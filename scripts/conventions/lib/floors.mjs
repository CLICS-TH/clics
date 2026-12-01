// The design document's floors (DESIGN.md, "Floors") as assertions a surface check calls on every control it
// names. No exemption by element type: a plain link and a checkbox are measured like a button.
//
//   Text   Thai text >= 15.36px (11.5pt) unless the check declares the control a micro label; any text >= 12px.
//   Touch  at phone width the control's hit area is >= 44 x 44px. A checkbox's or radio's hit area is the box
//          together with its <label>s, since a tap on the label toggles it; a control with no label is measured
//          alone.
//
// Each assertion throws on the first control under its floor, naming the control and the measured value. A
// locator that matches nothing throws too: a check that names a control the page lacks must fail. An icon-only
// control (an aria-label and no visible text) has no text to size; the touch floor still holds for it.

export const FLOORS = Object.freeze({ thaiBody: 15.36, micro: 12, touch: 44, phoneMaxWidth: 480 });

async function measure(locator, fn, arg) {
  if (!(await locator.count())) throw new Error(`floor: ${locator} matches no element`);
  return locator.evaluateAll(fn, arg);
}

export async function assertTextFloor(locator, { micro = false } = {}) {
  const found = await measure(locator, (els, { micro, floors }) => {
    const describe = (el) => `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}> "${(el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
    const THAI = /[฀-๿]/;
    const shown = (n) => {
      const r = n.getBoundingClientRect();
      const s = getComputedStyle(n);
      return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const out = [];
    for (const el of els) {
      // The control itself (a field's typed text and placeholder) and every element inside it that owns text.
      const nodes = [el, ...el.querySelectorAll('*')];
      let any = false;
      for (const n of nodes) {
        const field = n === el && /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName);
        const own = field ? (n.value || n.getAttribute('placeholder') || '') : [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join('').trim();
        if (!own || !shown(n)) continue;
        any = true;
        const size = parseFloat(getComputedStyle(n).fontSize);
        const floor = !micro && THAI.test(own) ? floors.thaiBody : floors.micro;
        if (size < floor) out.push(`${describe(el)}: text "${own.slice(0, 30)}" is ${size}px, floor ${floor}px`);
      }
      // An icon-only control carries its name in aria-label and has no text to size; anything else must.
      if (!any && !el.getAttribute('aria-label')) out.push(`${describe(el)}: no visible text to measure`);
    }
    return out;
  }, { micro, floors: FLOORS });
  if (found.length) throw new Error('text floor: ' + found.join('; '));
}

export async function assertTouchTarget(locator) {
  const width = await locator.page().evaluate(() => window.innerWidth);
  if (width > FLOORS.phoneMaxWidth) throw new Error(`touch target: measured at ${width}px; the floor holds at phone width (<= ${FLOORS.phoneMaxWidth}px)`);
  const found = await measure(locator, (els, { floors }) => {
    const describe = (el) => `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}> "${(el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
    const out = [];
    for (const el of els) {
      const parts = [el];
      if (el.matches('input[type=checkbox], input[type=radio]') && el.labels) parts.push(...el.labels);
      const rects = parts.map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      if (!rects.length) { out.push(`${describe(el)}: not rendered`); continue; }
      const w = Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
      const h = Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top));
      if (w + 0.01 < floors.touch || h + 0.01 < floors.touch) out.push(`${describe(el)}: hit area ${w.toFixed(1)}x${h.toFixed(1)}px, floor ${floors.touch}x${floors.touch}px`);
    }
    return out;
  }, { floors: FLOORS });
  if (found.length) throw new Error('touch target: ' + found.join('; '));
}

// Both floors on one control, for a check running at phone width.
export async function assertControlFloors(locator, opts) {
  await assertTextFloor(locator, opts);
  await assertTouchTarget(locator);
}
