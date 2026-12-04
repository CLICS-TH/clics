// The stacked-label detector of the Portal language checks (checks/portal-language.mjs, checks/portal-shell.mjs).
//
// On a Thai page, a "stacked label" is a Thai label shown together with its English: after a separator in one
// string ("PLE ของฉัน / My PLEs"), or as the next piece of text beside or under it ("ดู transcript" over
// "View transcript"). Thai that merely holds Latin terms, slashes or key names is not one ("เครดิต CPD / CME",
// "Enter ส่ง · Shift+Enter ขึ้นบรรทัด", "ดู transcript").
//
// The rule, for a piece of text A followed by a piece B:
//   - A holds Thai script, and B holds none: B is Latin only, with at least one word of two letters or more;
//   - B is two words or more, one of them not an acronym (it has a lower-case letter): B is A's English; or
//   - B is one word, and A ends in Thai (so the slash or the line break does not join two Latin terms, as
//     "CPD / CME" does), and either B has a lower-case letter ("ยกเลิก / Cancel") or the two are joined by a
//     slash ("ตกลง / OK"). A lone acronym under a Thai line ("ภาษา" over "TH") is a value, not a translation.
//
// detector() is self-contained: the checks send its source to the page (`(${detector})()`), and the unit
// tests (portal-language.test.mjs) call the same function in Node.
export function detector() {
  const THAI = /[฀-๿]/;
  const WORD = /[A-Za-z][A-Za-z'’-]*/g;
  // What separates a label from its English inside one string. A newline separates too.
  const SPLIT = /(\s+(?:\/|·|\||—|–)\s+|\s*\n+\s*)/;
  const endsInThai = (s) => {
    const m = s.replace(/[\s.,:;!?…"'’”)\]]+$/, '').match(/.$/u);
    return !!m && THAI.test(m[0]);
  };

  // Is `b` the English of the Thai text `a`? `how`: '/' when a slash joins them, anything else otherwise.
  function pair(a, b, how) {
    a = String(a == null ? '' : a).trim();
    b = String(b == null ? '' : b).trim();
    if (!a || !b || !THAI.test(a) || THAI.test(b)) return false;
    const words = (b.match(WORD) || []).filter((w) => w.replace(/[^A-Za-z]/g, '').length >= 2);
    if (!words.length) return false;
    const lower = words.some((w) => /[a-z]/.test(w));
    if (words.length >= 2) return lower;
    return endsInThai(a) && (lower || how === '/');
  }

  // The first stacked label inside one string, as { thai, english }, or null.
  function inText(text) {
    const parts = String(text == null ? '' : text).split(SPLIT);
    // parts: piece, separator, piece, separator, ... (the capture keeps each separator)
    for (let i = 0; i + 2 < parts.length; i += 2) {
      const how = /\//.test(parts[i + 1]) ? '/' : 'sep';
      if (pair(parts[i], parts[i + 2], how)) return { thai: parts[i].trim(), english: parts[i + 2].trim() };
    }
    return null;
  }

  // ---- a label in English only ----
  // On a Thai page a label reads in Thai. One that holds no Thai script is English only, unless nothing is
  // left of it once the terms below are taken out: names and key names that are written the same in both
  // languages. Each entry says why it has no Thai form; a word that is merely untranslated does not belong here.
  // "Professional Learning Episode" is not one: it has a Thai form (manual.html: หน่วยการเรียนรู้เชิงวิชาชีพ), so
  // alone on a Thai page it is a label in English only. Only its acronym is written the same in both.
  const SAME_IN_BOTH = [
    ['Case-based Learning Intelligence Credit System', 'what CLICS stands for: the product\'s full name, under the logo'],
    ['CLICS Calibration Workshop', 'the name of an event, as printed on its invitation (workshop.html)'],
    ['World’s First Cohort', 'the second line of that event\'s name'],
    ['World\'s First Cohort', 'the same line, in the tab title'],
    ['CCME', 'acronym: the host organisation, the alt text of its logo'],
    ['Dr Somchai Jaidee', 'the example inside the "name in English" field: a sample of what to type there'],
    ['CLICS', 'the product name'],
    ['PLEs', 'plural of the acronym PLE'],
    ['PLE', 'acronym: Professional Learning Episode'],
    ['PIS-7', 'the name of the scoring rubric'],
    ['LPDP', 'acronym: Longitudinal Personal Development Profile, the name of the progress record'],
    ['AI', 'acronym, written in Latin letters in Thai copy'],
    ['CME', 'acronym: the credit scheme'],
    ['CPD', 'acronym: the credit scheme'],
    ['OTP', 'acronym: the one-time code'],
    ['TH', 'the language switch names a language by its code'],
    ['EN', 'the language switch names a language by its code'],
    ['Shift+Enter', 'key names, as printed on the keyboard'],
    ['Enter', 'key name, as printed on the keyboard'],
    ['Google', 'company name, on the sign-in button'],
    ['PromptPay', 'the payment service\'s own name'],
    // The study's two conversation arms, as the pilot test switch on /dashboard names them (dashboard.html:39-40).
    // Any signed-in physician sees them while the superadmin has pilot test mode on. Whether the arm names get
    // a Thai form is the owner's and the PI's call; until then the Thai half says what each is after the dash.
    ['Natural (CLE1/CLE3)', 'the study\'s name for its natural conversation arm, shown to physicians while pilot test mode is on (dashboard.html)'],
    ['Socratic examiner (CLE2)', 'the study\'s name for its Socratic arm, shown to physicians while pilot test mode is on (dashboard.html)'],
  ];
  const TERMS = SAME_IN_BOTH.map(([term]) => term).sort((a, b) => b.length - a.length);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const TERM_RE = new RegExp('(^|[^A-Za-z])(?:' + TERMS.map(esc).join('|') + ')(?![A-Za-z])', 'g');

  // The English words of a label that holds no Thai, once addresses and the terms above are out; null when
  // the label holds Thai or nothing is left ("PIS-7", "CLICS", "78 / 100", "somsri@example.test").
  function latinOnly(text) {
    let s = String(text == null ? '' : text);
    if (THAI.test(s)) return null;
    s = s.replace(/\S+@\S+/g, ' ').replace(/https?:\/\/\S+/g, ' ');
    // Twice: a term right after another shares the character between them.
    s = s.replace(TERM_RE, '$1 ').replace(TERM_RE, '$1 ');
    const words = (s.match(WORD) || []).filter((w) => w.replace(/[^A-Za-z]/g, '').length >= 2);
    return words.length ? words.join(' ') : null;
  }

  // ---- a label in English only beside a Thai one ----
  // A line that holds Thai can still carry a label of its own in English only: a part set off by " · " or
  // " | ", which lists labels side by side ("Professional Learning Episode · ผลการประเมิน"), or by a dash (—, –,
  // or a spaced -), which heads a line with a label ("PIS-7 Evaluation — สรุปผล…", /ple-result at 8739a6f1).
  // Each part is read as a label is (latinOnly), so a name written the same in both languages passes ("AI ·
  // เต็ม", "LPDP · ความก้าวหน้า", "Natural (CLE1/CLE3) — ปล่อยตามธรรมชาติ": SAME_IN_BOTH says why). A slash does not set a
  // label off: it joins two terms ("ใช้ได้บน Android / iPhone"); nor does a hyphen inside a word ("PIS-7").
  // Returns the English words of the first such part, or null; a line with no Thai is latinOnly's to read.
  const LABEL_SPLIT = /\s+[·|]\s+|\s*[—–]\s*|\s+-\s+/;
  function latinPart(text) {
    const s = String(text == null ? '' : text);
    if (!THAI.test(s)) return null;
    for (const part of s.split(LABEL_SPLIT)) {
      const words = latinOnly(part);
      if (words) return words;
    }
    return null;
  }

  return { pair, inText, latinOnly, latinPart, SAME_IN_BOTH };
}

export const { pair: stackedPair, inText: stackedInText, latinOnly, latinPart, SAME_IN_BOTH } = detector();
