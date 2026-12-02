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
  // What separates a label from its gloss inside one string. A newline separates too.
  const SEPARATOR = /\s+(\/|·|\||—|–)\s+|\s*\n+\s*/;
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

  return { pair, inText, SEPARATOR };
}

export const { pair: stackedPair, inText: stackedInText } = detector();
