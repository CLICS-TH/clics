// Shared labels + small DOM helper for the physician UI.
// Loaded before each page's own script so these globals are available.
//
// One language at a time (js/lang.js): each label below is HTML, the pair of both languages of which the
// stylesheet shows one half. A page writes it into markup as it always has (`${QUALIFYING_LABELS[c]}`);
// it is not text for textContent or an attribute.
(function () {
const pair = (th, en) => window.clicsLang.pair(th, en);
window.STATUS_LABELS = {
  active: pair('กำลังดำเนินการ', 'Active'),
  ended: pair('สิ้นสุดแล้ว', 'Ended'),
  ple_pass: pair('ผ่าน PLE', 'Passed'),
  ple_fail_t1: pair('ไม่ผ่าน PLE', 'Failed'),
  ple_flag_t2: pair('รอตรวจสอบ', 'Under review'),
  evaluated: pair('ประเมินแล้ว', 'Evaluated'),
};

// The seven PIS-7 domains. The Thai names are the landing page's (index.html). `chart`: the short form a radar
// axis has room for, in two parts so a narrow screen can set it on two lines.
window.DOMAIN_NAMES = [
  { th: 'ความสามารถในการตั้งคำถามทางคลินิก', en: 'Clinical Question Intelligence', chart: { th: ['การตั้งคำถาม', 'ทางคลินิก'], en: ['Clinical ', 'Question'] } },
  { th: 'ความลึกของการให้เหตุผล', en: 'Reasoning Depth', chart: { th: ['ความลึกของ', 'การให้เหตุผล'], en: ['Reasoning ', 'Depth'] } },
  { th: 'การบูรณาการบริบท', en: 'Contextual Integration', chart: { th: ['การบูรณาการ', 'บริบท'], en: ['Contextual ', 'Integration'] } },
  { th: 'การสืบค้นแบบต่อยอด', en: 'Iterative Inquiry', chart: { th: ['การสืบค้น', 'แบบต่อยอด'], en: ['Iterative ', 'Inquiry'] } },
  { th: 'การประเมินอย่างมีวิจารณญาณ', en: 'Critical Appraisal', chart: { th: ['การประเมินอย่าง', 'มีวิจารณญาณ'], en: ['Critical ', 'Appraisal'] } },
  { th: 'การสังเคราะห์เชิงสะท้อนคิด', en: 'Reflective Synthesis', chart: { th: ['การสังเคราะห์', 'เชิงสะท้อนคิด'], en: ['Reflective ', 'Synthesis'] } },
  { th: 'ความรู้เท่าทัน AI และทักษะการใช้พรอมต์', en: 'AI Literacy &amp; Prompt Skill', chart: { th: ['ความรู้เท่าทัน', ' AI'], en: ['AI ', 'Literacy'] } },
];
window.DOMAIN_LABELS = window.DOMAIN_NAMES.map((d) => pair(d.th, d.en));

// The four qualities that decide whether a session counts as a Professional Learning Episode.
// CREC082 PLE Instruction Sheet §1 — a meaningful problem, developing reasoning, integration of
// context/evidence, and reflective synthesis. These, and only these, produce the outcome.
window.QUALIFYING_LABELS = {
  c4: pair('คำถามเชิงคลินิกที่มีความหมาย', 'Meaningful clinical question'),
  c5: pair('การพัฒนาเหตุผลต่อเนื่อง', 'Developing reasoning'),
  c7: pair('เชื่อมโยงบริบทและหลักฐาน', 'Context &amp; evidence integration'),
  c6: pair('สรุปการเรียนรู้', 'Reflective synthesis'),
};

// Engagement measures. RECORDED, never a verdict — they used to terminate a session before it was
// ever assessed, which rejected concise but genuinely reflective episodes while passing rambling
// factual lookups. Shown neutrally so a physician is not told they "failed" something that did not
// decide anything.
window.ENGAGEMENT_LABELS = {
  c1: pair('ระยะเวลา ≥ 10 นาที', 'Duration ≥ 10 min'),
  c2: pair('จำนวนรอบ ≥ 4', 'Turns ≥ 4'),
  c3: pair('ความยาวบทสนทนา ≥ 10,000 tokens', 'Transcript length ≥ 10,000 tokens'),
};

// Retained for anything still reading the flat map.
window.CRITERIA_LABELS = { ...window.ENGAGEMENT_LABELS, ...window.QUALIFYING_LABELS };
})();

// Read a CSS custom property value off :root (used by the Chart.js pages).
window.cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
