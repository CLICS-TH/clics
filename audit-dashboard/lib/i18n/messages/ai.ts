// The AI area: /admin/evaluator-lock (Model Lock), /admin/ai-readiness, /admin/settings, and the two cards the
// Settings page mounts (AiProviderPanel, LocalAiCapacityCard). lib/evaluator-lock.ts exports several of these
// groups by key (blocker, postError, lockReason, lockNote, unbound): their KEYS are the backend's vocabulary,
// pinned by __tests__/backend-mirrors.test.ts, so those groups hold nothing but that vocabulary.
import type { MsgGroup } from '../types';

export const ai = {
  // ---- shared by the lock page and the provider panel ----
  confirm: {
    typeBefore: { th: 'พิมพ์', en: 'Type' },
    typeAfter: { th: 'เพื่อยืนยัน', en: 'to confirm' },
    saving: { th: 'กำลังบันทึก…', en: 'Saving…' },
    save: { th: 'บันทึก', en: 'Save' },
    saved: { th: 'บันทึกแล้ว', en: 'Saved' },
    saveFailed: { th: 'บันทึกไม่สำเร็จ', en: 'Could not save.' },
    current: { th: 'ปัจจุบัน', en: 'Current' },
    evaluator: { th: 'ผู้ให้คะแนน', en: 'Evaluator' },
    unknown: { th: 'ไม่ทราบ', en: 'Unknown' },
  },

  // ---- /admin/evaluator-lock ----
  lock: {
    eyebrow: { th: 'Model Lock', en: 'Model Lock' },
    title: { th: 'ล็อกค่าโมเดลผู้ให้คะแนน', en: 'Evaluator Model Lock' },
    subtitle: {
      th: 'ล็อกค่าที่ใช้วัดคะแนน PIS-7 ทุกคะแนน โดยผูกกับ model manifest และบันทึกส่วนที่ระบบอ่านเองไม่ได้',
      en: 'Freeze the configuration every PIS-7 score is measured against, bound to the model manifest, and record the parts the system cannot read for itself.',
    },
    sessionExpired: { th: 'เซสชันหมดอายุ', en: 'Your session has expired' },
    toSignIn: { th: 'กำลังพาไปหน้าเข้าสู่ระบบ', en: 'Taking you back to sign in.' },
    loadFailed: { th: 'โหลดหน้านี้ไม่สำเร็จ', en: 'This page could not be loaded' },
    unreadableShape: { th: 'เซิร์ฟเวอร์ตอบกลับในรูปแบบที่หน้านี้อ่านไม่ได้', en: 'The server answered in a shape this page cannot read.' },
    stateUnreadable: { th: 'อ่านสถานะการล็อกไม่ได้', en: 'The lock state could not be read' },
    superadminOnly: { th: 'สำหรับผู้ดูแลระดับสูงสุดเท่านั้น', en: 'Superadmin only' },
    lockUnreadable: { th: 'อ่านข้อมูลการล็อกไม่สำเร็จ', en: 'The lock could not be read' },
    networkError: { th: 'เครือข่ายขัดข้อง', en: 'Network error.' },
    loading: { th: 'กำลังโหลดสถานะการล็อก…', en: 'Loading the lock state…' },
    unreadableIsNotUnlocked: {
      th: 'ยังไม่แสดงว่าล็อกหรือไม่จนกว่าจะอ่านสถานะได้',
      en: 'Nothing is shown as locked or unlocked until the state can be read: unreadable is not unlocked.',
    },
    toastFrozen: { th: 'ล็อกเรียบร้อย', en: 'Configuration frozen.' },
    formClosed: {
      th: 'แบบฟอร์มจะเปิดเมื่อไม่มีเหตุขัดข้องข้างต้นเหลืออยู่ “ยังตัดสินไม่ได้” ก็ยังไม่เปิด เพราะการไม่รู้ไม่ใช่การอนุญาต',
      en: 'The form opens once none of the reasons above remains. “Not yet decidable” keeps it closed too: not knowing is not permission.',
    },
    formHeading: { th: 'บันทึกค่าที่ระบบอ่านเองไม่ได้', en: 'Declare what the system cannot read for itself' },
    forCandidate: { th: 'สำหรับ', en: 'For' },
    decoding: { th: 'ค่าการสร้างข้อความ', en: 'Decoding' },
    decodingHint: {
      th: 'ค่าที่ผู้ให้คะแนนส่งไปกับทุกคำขอ ทุกช่องไม่บังคับ เว้นว่างถ้าไม่ได้ตั้ง ค่าที่ manifest ระบุจะถูกเทียบ',
      en: 'What the evaluator sends with every call. All optional: leave a value blank if it is not set. Any value the manifest states is compared against it.',
    },
    hintInt: { th: 'จำนวนเต็ม', en: 'A whole number' },
    hintNumber: { th: 'ตัวเลข เช่น 0 หรือ 0.7', en: 'A number, e.g. 0 or 0.7' },
    noSeed: { th: 'ไม่ได้ตั้ง seed (ประกาศว่าไม่มี)', en: 'No seed is set (declared as none)' },
    environment: { th: 'สภาพแวดล้อม', en: 'Environment' },
    environmentHint: {
      th: 'เช่น os, cuda, driver, digest ของ container ห้ามใส่รหัสผ่าน คีย์ token หรือ URL เพราะจะถูกเก็บในบันทึกงานวิจัย',
      en: 'e.g. os, cuda, driver, container image digest. Never a password, key, token or URL: this is kept in the study record.',
    },
    envName: { th: 'ชื่อ {n}', en: 'Name {n}' },
    envValue: { th: 'ค่า {n}', en: 'Value {n}' },
    envRemove: { th: 'ลบ', en: 'Remove' },
    envRemoveN: { th: 'ลบ {n}', en: 'Remove {n}' },
    envAdd: { th: 'เพิ่มรายการ', en: 'Add an entry' },
    note: { th: 'หมายเหตุ', en: 'Note' },
    noteHint: {
      th: 'เหตุผลและบริบทของการล็อก ใช้ไป {used} จาก {max} ตัวอักษร',
      en: 'Why, and anything a later reader needs: {used} of {max} characters.',
    },
    relockTitle: { th: 'แทนที่การล็อกที่มีผลอยู่?', en: 'Replace the lock in force?' },
    relockBody: {
      th: 'ทำได้เฉพาะเหตุผลด้านความปลอดภัยที่สำคัญ ต้องหยุดการให้คะแนน บันทึกเหตุผลในหมายเหตุ และแยกข้อมูลก่อนและหลังการเปลี่ยน',
      en: 'Only for a critical safety or security reason: scoring stops, the reason goes in the note, and the data either side of the change is kept apart.',
    },
    submitReplace: { th: 'แทนที่การล็อก', en: 'Replace the lock' },
    submitFreeze: { th: 'ล็อกค่าโมเดล', en: 'Freeze it' },
    hintProblems: {
      th: 'ยังขาดหรือไม่ถูกต้อง {n} ช่อง: {names}',
      en: '{n} field(s) still missing or invalid: {names}.',
    },
    hintPhrase: { th: 'พิมพ์วลียืนยันให้ตรงก่อน', en: 'Type the confirmation phrase first.' },
    hintReady: {
      th: 'พร้อมล็อก ระบบจะตรวจผลความสอดคล้องและ manifest อีกครั้งก่อนบันทึก',
      en: 'Ready. The server re-checks the verdict and the manifest before it writes anything.',
    },
    required: { th: '(จำเป็น)', en: '(required)' },
    optional: { th: '(ไม่บังคับ)', en: '(optional)' },
    fromManifestChip: { th: 'จาก manifest', en: 'from manifest' },
    fromManifest: { th: 'ค่าจาก manifest: {value}', en: 'From the manifest: {value}' },
    differsFromManifest: {
      th: 'ต่างจาก manifest ({value}) ระบบจะไม่ยอมล็อก',
      en: 'Differs from the manifest ({value}); the lock will be refused.',
    },
    valueNone: { th: '— (ไม่มี)', en: '— (none)' },
    notSet: { th: 'ไม่ได้ตั้ง', en: 'none' },
    notDeclared: { th: 'ไม่ได้ประกาศ', en: 'Not declared' },
  },
  lockBanner: {
    provider: { th: 'ผู้ให้บริการ', en: 'Provider' },
    modelVersion: { th: 'รุ่นโมเดล', en: 'Model version' },
    manifestSha: { th: 'Manifest sha256', en: 'Manifest sha256' },
    evaluatorSha: { th: 'Evaluator sha256', en: 'Evaluator sha256' },
    weightsSha: { th: 'Weights sha256', en: 'Weights sha256' },
    engine: { th: 'Inference engine', en: 'Inference engine' },
    quantization: { th: 'Quantization', en: 'Quantization' },
    evaluatorPrompt: { th: 'Evaluator prompt', en: 'Evaluator prompt' },
    rubric: { th: 'Rubric', en: 'Rubric' },
    systemPrompt: { th: 'System prompt', en: 'System prompt' },
    decoding: { th: 'Decoding', en: 'Decoding' },
    environment: { th: 'Environment', en: 'Environment' },
    lockedSince: { th: 'ล็อกอยู่ตั้งแต่ {date}', en: 'Locked since {date}' },
    notBound: {
      th: 'การล็อกนี้ไม่ได้ผูกกับ model manifest ต้องแทนที่ด้วยการประกาศใหม่ด้านล่าง',
      en: 'This lock was taken before it could be bound to the model manifest: it names no evaluator digest, so the health check cannot show the frozen instrument is the one scoring. Replace it below.',
    },
    changeAfter: {
      th: 'การเปลี่ยนหลังล็อกต้องหยุดการให้คะแนน บันทึกเหตุผล และแยกข้อมูลก่อนและหลังอย่างชัดเจน',
      en: 'Changing this after the freeze means stopping scoring, recording why, and separating the data either side.',
    },
    noRecordTitle: { th: 'ล็อกไว้โดยไม่มีบันทึกรองรับ', en: 'Locked, with no record behind it' },
    noRecordBody: {
      th: 'ผู้ให้คะแนนถูกล็อกตั้งแต่ {date} แต่ไม่มีบันทึกการล็อกที่ตรงกัน จึงไม่มีอะไรบอกว่าล็อกค่าใดไว้ ต้องแทนที่ด้วยการประกาศด้านล่าง',
      en: 'The evaluator has been locked since {date}, but no lock record matches it. It was set by the retired quick-lock switch or by hand, so nothing records what it froze: no weights digest, no agreement verdict, no manifest. Replace it with a declaration below.',
    },
    latestNotInForce: {
      th: 'บันทึกล่าสุดที่มี ({date}) ไม่ใช่การล็อกที่มีผลอยู่',
      en: 'The latest record on file ({date}) is not the lock in force.',
    },
    unlockedWithRecord: {
      th: 'ยังไม่ได้ล็อก บันทึกล่าสุด ({date}) ถูกปลดล็อกแล้วแต่ยังเก็บไว้',
      en: 'Not locked. The last declaration ({date}) stays on file; the evaluator was unlocked after it.',
    },
    unlocked: { th: 'ผู้ให้คะแนนยังไม่ถูกล็อก', en: 'The evaluator is not locked.' },
  },
  lockField: {
    weights_sha256: { th: 'SHA-256 ของไฟล์น้ำหนักโมเดล', en: 'Weights SHA-256' },
    inference_engine: { th: 'โปรแกรมให้บริการโมเดลและรุ่น', en: 'Inference engine + version' },
    quantization: { th: 'การบีบอัดโมเดล', en: 'Quantization' },
    system_prompt_version: { th: 'เวอร์ชัน system prompt', en: 'System prompt version' },
    evaluator_prompt_version: { th: 'เวอร์ชัน prompt ผู้ให้คะแนน', en: 'Evaluator prompt version' },
    rubric_version: { th: 'เวอร์ชันเกณฑ์ PIS-7', en: 'PIS-7 rubric version' },
    temperature: { th: 'อุณหภูมิ', en: 'Temperature' },
    top_p: { th: 'ค่า top-p', en: 'Top-p' },
    max_tokens: { th: 'จำนวนโทเคนสูงสุด', en: 'Max tokens' },
    seed: { th: 'ค่า seed', en: 'Seed' },
  },
  lockFieldHint: {
    weights_sha256: {
      th: 'เลขฐานสิบหก 64 ตัวจาก sha256sum ของไฟล์บนเครื่อง — อ่านผ่าน API ไม่ได้',
      en: '64 hex characters from sha256sum on the box. No inference API can report it.',
    },
    inference_engine: { th: 'เช่น vllm 0.21.1', en: 'e.g. vllm 0.21.1' },
    quantization: { th: 'เช่น Q8_0 หรือเว้นว่างถ้าไม่ได้บีบอัด', en: 'e.g. Q8_0, or blank if none.' },
    system_prompt_version: { th: 'ไม่มีใน manifest จึงไม่ถูกเทียบ', en: 'Not in the manifest, so it is not compared.' },
    evaluator_prompt_version: {
      th: 'ต้องตรงกับ manifest และเป็นเวอร์ชันที่ผ่านเกณฑ์',
      en: 'Must match the manifest; the agreement verdict is recomputed on this version’s own rows.',
    },
    rubric_version: { th: 'ต้องตรงกับ manifest', en: 'Must match the manifest.' },
  },
  lockError: {
    wholeNumber: { th: 'ต้องเป็นจำนวนเต็ม', en: 'Must be a whole number.' },
    number: { th: 'ต้องเป็นตัวเลข', en: 'Must be a number.' },
    tooLarge: { th: 'ตัวเลขใหญ่เกินไป', en: 'Too large.' },
    atLeastOne: { th: 'ต้องมากกว่า 0', en: 'Must be at least 1.' },
    zeroToOne: { th: 'ต้องอยู่ระหว่าง 0 ถึง 1', en: 'Must be between 0 and 1.' },
    notNegative: { th: 'ต้องไม่ติดลบ', en: 'Must not be negative.' },
    tooLong: { th: 'ยาวเกิน {max} ตัวอักษร', en: 'Longer than {max} characters.' },
    shaLength: { th: 'ต้องมี 64 ตัว ตอนนี้มี {n} ตัว', en: 'Must be 64 characters; this is {n}.' },
    shaHex: {
      th: 'มีอักขระที่ไม่ใช่เลขฐานสิบหก (0–9, a–f)',
      en: 'Contains a character that is not hexadecimal (0–9, a–f).',
    },
    envName: { th: 'ใส่ชื่อของรายการนี้', en: 'Name this entry.' },
    envDuplicate: { th: 'ชื่อซ้ำกับรายการก่อนหน้า', en: 'Same name as an earlier entry.' },
  },
  // The candidate, the gate and the manifest panels.
  lockPanel: {
    candidateHeading: { th: 'ผู้ท้าชิงและผู้ให้คะแนนตอนนี้', en: 'The candidate and the serving evaluator' },
    candidate: { th: 'ผู้ท้าชิง', en: 'Candidate' },
    noneYet: { th: 'ยังไม่มี', en: 'None yet' },
    promptVersion: { th: 'Prompt version', en: 'Prompt version' },
    rubric: { th: 'Rubric', en: 'Rubric' },
    servingEvaluate: { th: 'ให้คะแนนอยู่', en: 'Serving evaluate' },
    serving: { th: 'ให้คะแนนอยู่', en: 'Serving' },
    sameAsCandidate: { th: 'ตรงกับผู้ท้าชิง', en: 'Same as the candidate' },
    notCandidate: { th: 'ไม่ใช่ผู้ท้าชิง', en: 'Not the candidate' },
    gatePass: { th: 'ผ่านเกณฑ์', en: 'Decisive gate met' },
    gateFail: { th: 'ไม่ผ่านเกณฑ์', en: 'Decisive gate not met' },
    gateInsufficient: { th: 'ยังตัดสินไม่ได้', en: 'Not yet decidable' },
    groups: { th: 'กลุ่มในคลังข้อมูล ({n})', en: 'Groups in the corpus ({n})' },
    groupsNote: {
      th: 'ผู้ท้าชิงคือกลุ่มเดียว ไม่รวมกลุ่มอื่น',
      en: 'The candidate is one group; the others are listed so nothing is silently pooled.',
    },
    rows: { th: '{n} แถว', en: '{n} rows' },
    manifestHeading: { th: 'Model manifest', en: 'Model manifest' },
    file: { th: 'File', en: 'File' },
    matchesCode: { th: 'ตรงกับโค้ดที่รันอยู่', en: 'Matches the running code' },
    wouldFreeze: { th: 'จะล็อก', en: 'Would freeze' },
    expectsModel: { th: 'คาดว่าโมเดล', en: 'Expects model' },
    candidateProvider: { th: 'ผู้ให้บริการของผู้ท้าชิง', en: 'Candidate provider' },
    tutorNever: {
      th: 'โมเดลผู้สอน (local-tutor) เป็นผู้ให้คะแนนไม่ได้',
      en: 'The on-prem tutor can never be the evaluator (CCME R3).',
    },
    switchFirst: {
      th: 'สลับผู้ให้คะแนนไปที่ผู้ท้าชิงก่อนแล้วจึงล็อก',
      en: 'Switch evaluate to the candidate first, then lock: a lock freezes the instrument that is actually scoring.',
    },
    openSwitch: { th: 'ไปที่ตัวสลับผู้ให้บริการ AI', en: 'Open the AI provider switch' },
    applyInOrder: { th: 'รันตามลำดับ:', en: 'Apply, in this order:' },
    blockersHeading: { th: 'ทำไมยังล็อกไม่ได้ ({n})', en: 'Why the lock cannot be declared yet ({n})' },
    unknownBlocker: { th: 'เหตุขัดข้องที่หน้านี้ไม่รู้จัก:', en: 'A reason this screen does not know:' },
    items: { th: 'รายการ', en: 'Items' },
    sourceCandidate: { th: 'วัดจากผู้ท้าชิง', en: 'Measured' },
    sourceDeclaration: { th: 'ที่ประกาศ', en: 'Declared' },
    diffLabel: { th: 'ความต่างจาก model manifest', en: 'Difference from the model manifest' },
    diffField: { th: 'ช่อง', en: 'Field' },
    diffValue: { th: 'ค่าที่วัดหรือประกาศ', en: 'Measured or declared' },
    diffExpected: { th: 'Manifest คาดหวัง', en: 'Manifest expects' },
    diffSource: { th: 'ที่มา', en: 'Source' },
  },
  // What a submit came back with.
  lockResult: {
    lockedAt: { th: 'ล็อกแล้วเมื่อ {date}', en: 'Locked at {date}' },
    causeTimeout: { th: 'หมดเวลารอคำตอบ', en: 'The browser stopped waiting (timeout)' },
    causeNotJson: { th: 'คำตอบไม่ใช่ข้อมูลจากเซิร์ฟเวอร์', en: 'The answer was not the server’s JSON' },
    causeNotJsonHttp: { th: 'คำตอบไม่ใช่ข้อมูลจากเซิร์ฟเวอร์ (HTTP {status})', en: 'The answer was not the server’s JSON (HTTP {status})' },
    causeNoCode: { th: 'HTTP {status} ไม่มีรหัสผล', en: 'HTTP {status}, with no result code' },
    causeNetwork: { th: 'ไม่ได้รับคำตอบ (เครือข่าย)', en: 'No answer (network)' },
    causeUnconfirmed: { th: 'คำตอบไม่ได้ยืนยันการล็อก', en: 'The answer did not confirm the lock' },
    outcomeUnknown: { th: 'ไม่ทราบผล', en: 'Outcome unknown' },
    unknownBody: {
      th: 'คำขอถูกส่งไปแล้ว แต่ไม่ได้รับคำตอบที่อ่านได้ การล็อกอาจถูกบันทึกแล้วหรือไม่ก็ได้',
      en: 'The request was sent but no readable answer came back, so the lock may or may not have been written.',
    },
    checking: { th: 'กำลังอ่านสถานะการล็อกอีกครั้ง…', en: 'Re-reading the lock state…' },
    newLock: {
      th: 'ตอนนี้มีการล็อกที่มีผลอยู่ (ตั้งแต่ {date}) ซึ่งอาจเป็นการล็อกที่เพิ่งส่ง ตรวจแถบสถานะด้านบนก่อนส่งอะไรอีก',
      en: 'A lock is now in force (since {date}), and it may be the one just sent. Check the banner above before sending anything.',
    },
    formCleared: {
      th: 'แบบฟอร์มถูกล้างแล้ว เพื่อไม่ให้ส่งซ้ำโดยไม่ตั้งใจ',
      en: 'The form was cleared so the declaration cannot be sent twice by accident.',
    },
    noChange: {
      th: 'อ่านสถานะอีกครั้งแล้วยังไม่พบการล็อกใหม่ แต่เซิร์ฟเวอร์อาจทำคำขอเสร็จหลังจากนี้ รอสักครู่แล้วโหลดหน้าใหม่ก่อนส่งอีกครั้ง',
      en: 'A fresh read shows no new lock yet, but the server may still finish the request after the browser stopped waiting. Wait a minute and reload this page before sending again.',
    },
    unreadable: {
      th: 'อ่านสถานะการล็อกอีกครั้งไม่ได้ โหลดหน้าใหม่ก่อนส่งอะไรอีก',
      en: 'The lock state could not be re-read either. Reload this page before sending anything.',
    },
    sessionTitle: { th: 'เซสชันหมดอายุ: ยังไม่ได้ล็อก', en: 'Your session has expired: nothing was locked' },
    sessionBody: { th: 'เข้าสู่ระบบใหม่แล้วส่งอีกครั้ง', en: 'Sign in again, then send the declaration again.' },
    fallbackTitle: { th: 'ล็อกไม่สำเร็จ', en: 'The lock was not applied' },
    noReason: { th: 'เซิร์ฟเวอร์ไม่ได้ให้เหตุผล', en: 'The server gave no reason.' },
    typePhrase: {
      th: 'พิมพ์วลียืนยันในแบบฟอร์มด้านล่างแล้วส่งอีกครั้ง',
      en: 'Type the confirmation phrase in the form below and send again.',
    },
  },
  // One reason per blocker GET /admin/evaluator-lock can send. Keys: lib/types.ts EVALUATOR_LOCK_BLOCKERS.
  blocker: {
    no_candidate: { th: 'ยังไม่มีโมเดลผู้ท้าชิงที่ให้คะแนนคู่ขนานไว้', en: 'No candidate model has shadow-scored any audited PLE yet.' },
    verdict_unavailable: { th: 'คำนวณผลความสอดคล้องกับผู้ตรวจไม่ได้', en: 'The agreement verdict could not be computed.' },
    gate_not_passed: { th: 'ผู้ท้าชิงยังไม่ผ่านเกณฑ์ตัดสินเทียบกับผู้ตรวจที่เป็นมนุษย์', en: 'The candidate has not cleared the decisive threshold against the human auditors.' },
    candidate_not_evaluator: { th: 'ผู้ให้บริการของผู้ท้าชิงใช้เป็นผู้ให้คะแนน PIS-7 ไม่ได้', en: 'The candidate’s provider cannot serve as the PIS-7 evaluator.' },
    candidate_not_serving: { th: 'ผู้ท้าชิงไม่ใช่ผู้ให้บริการที่ให้คะแนนอยู่ตอนนี้', en: 'The candidate is not the provider serving evaluate.' },
    manifest_unavailable: { th: 'ไม่มี model manifest ที่ใช้ผูกการล็อกได้', en: 'There is no usable model manifest to bind the lock to.' },
    manifest_mismatch: { th: 'ผู้ท้าชิงไม่ตรงกับ model manifest', en: 'The candidate does not match the model manifest.' },
    evaluator_live_drift: { th: 'การตั้งค่าที่ผู้ให้คะแนนใช้งานอยู่จริงต่างจาก model manifest', en: 'The evaluator’s serving configuration differs from the model manifest.' },
    migration_required: { th: 'ฐานข้อมูลยังไม่พร้อม ต้องรัน migration ก่อน', en: 'The database needs a migration before a manifest-bound lock.' },
    lock_table_unreadable: { th: 'อ่านตารางบันทึกการล็อกไม่ได้', en: 'The lock table could not be read.' },
  },
  // Titles for a refused POST /admin/evaluator-lock, by its `code`.
  postError: {
    invalid_declaration: { th: 'ข้อมูลที่ประกาศไม่ครบหรือไม่ถูกต้อง', en: 'The declaration was refused as incomplete or malformed' },
    confirmation_required: { th: 'ต้องยืนยันการแทนที่การล็อก', en: 'Replacing the lock needs the typed confirmation' },
    gate_not_passed: { th: 'ผู้ท้าชิงยังไม่ผ่านเกณฑ์ จึงยังไม่ได้ล็อก', en: 'Not locked: the candidate has not cleared the gate' },
    candidate_not_evaluator: { th: 'ผู้ท้าชิงใช้เป็นผู้ให้คะแนนไม่ได้', en: 'Not locked: the candidate cannot be the evaluator' },
    candidate_not_serving: { th: 'ผู้ท้าชิงไม่ได้ให้คะแนนอยู่', en: 'Not locked: the candidate is not serving evaluate' },
    manifest_mismatch: { th: 'ค่าที่ประกาศไม่ตรงกับ model manifest', en: 'Not locked: the declaration does not match the manifest' },
    manifest_unavailable: { th: 'อ่าน model manifest ไม่ได้', en: 'Not locked: no usable model manifest' },
    evaluator_live_drift: {
      th: 'การตั้งค่าที่ผู้ให้คะแนนใช้งานอยู่จริงต่างจาก model manifest จึงยังไม่ได้ล็อก',
      en: 'Not locked: the evaluator’s serving configuration differs from the manifest',
    },
    migration_required: { th: 'ต้องรัน migration ก่อน', en: 'Not locked: a database migration is needed' },
    lock_state_unreadable: { th: 'อ่านสถานะการล็อกไม่ได้', en: 'Not locked: the lock state could not be read' },
    verdict_unavailable: { th: 'คำนวณผลความสอดคล้องไม่ได้', en: 'Not locked: the agreement verdict could not be computed' },
    lock_record_unconfirmed: { th: 'บันทึกการล็อกไม่ได้รับการยืนยัน', en: 'Not locked: the lock record was not confirmed' },
    lock_not_applied: { th: 'บันทึกค่าการล็อกไม่สำเร็จ', en: 'Not locked: the lock settings could not be written' },
    audit_write_failed: { th: 'บันทึก audit log ไม่สำเร็จ', en: 'Not locked: the audit entry could not be written' },
    rollback_incomplete: { th: 'ย้อนกลับได้ไม่ครบ ต้องแก้ไขด้วยมือ', en: 'Rollback incomplete: manual repair is needed' },
    declared_fingerprint_missing: {
      th: 'model manifest ไม่ได้ระบุ system fingerprint ของผู้ให้คะแนน',
      en: 'Not locked: the manifest declares no system fingerprint for the evaluator',
    },
    fingerprint_not_observed: {
      th: 'ยังไม่เห็น system fingerprint จากเซิร์ฟเวอร์ผู้ให้คะแนน',
      en: 'Not locked: the evaluator server has not reported a system fingerprint yet',
    },
    fingerprint_mismatch: {
      th: 'system fingerprint ที่เซิร์ฟเวอร์รายงานไม่ตรงกับที่ประกาศ',
      en: 'Not locked: the server reports a different system fingerprint from the declared one',
    },
  },
  // Live drift, by what it means for the instrument (lib/evaluator-lock.ts classifyDrift).
  drift: {
    evaluatorTitle: { th: 'ค่าที่รันอยู่ของเครื่องมือวัดต่างจาก manifest', en: 'Live values in the evaluator’s scope differ from the manifest' },
    evaluatorBody: {
      th: 'ค่าเหล่านี้เป็นส่วนของเครื่องมือวัด ขณะที่ยังต่างกัน ผู้ให้คะแนนที่ทำงานอยู่ไม่ใช่ค่าที่ manifest ระบุ',
      en: 'These belong to the scoring instrument: while they differ, the evaluator that is scoring is not the configuration the manifest describes.',
    },
    expected: {
      th: 'คาดว่าจะต่างขณะ production ใช้ Claude ทุกงาน เพราะ manifest ระบุเครื่องในองค์กรเป็นเป้าหมาย (CCME R1/R3)',
      en: 'Expected while production runs every purpose on Claude: the manifest declares the on-prem target (CCME R1/R3), so live routing differs from it until those close.',
    },
    other: {
      th: 'ตามที่เซิร์ฟเวอร์จัดประเภท ค่าเหล่านี้ไม่ใช่ส่วนของเครื่องมือวัด',
      en: 'By the server’s classification, these are not part of the scoring instrument.',
    },
    evaluatorList: { th: 'ค่าในขอบเขตเครื่องมือวัดที่ต่างไป', en: 'Evaluator-scope values that differ' },
    unclassifiedTitle: { th: 'จัดประเภทค่าที่ต่างไปไม่ได้', en: 'Could not classify the live drift' },
    unclassifiedBody: {
      th: 'เซิร์ฟเวอร์ไม่ได้บอกว่าค่าใดเป็นส่วนของเครื่องมือวัด จึงไม่ถือว่ารายการใดเป็นเรื่องที่คาดไว้ รายการใดก็อาจกระทบการให้คะแนน',
      en: 'The server did not say which of these belong to the scoring instrument, so none of them is treated as expected: any of them may affect scoring.',
    },
    unclassifiedList: { th: 'ค่าที่ต่างไป ยังไม่จัดประเภท', en: 'Values that differ, unclassified' },
    unclassifiedCount: {
      th: 'ค่าที่รันอยู่ต่างจาก manifest {n} รายการ และจัดประเภทไม่ได้ ดูด้านล่าง',
      en: '{n} live value(s) differ and could not be classified: listed below.',
    },
    evaluatorCount: {
      th: 'ค่าในขอบเขตเครื่องมือวัดต่างจาก manifest {n} รายการ ดูด้านล่าง',
      en: '{n} value(s) in the evaluator’s scope differ: listed below.',
    },
    expectedCount: { th: 'ค่าที่ประกาศต่างจากที่รันอยู่ {n} รายการ', en: '{n} declared value(s) differ from what is running' },
    expectedList: { th: 'ค่าที่ประกาศที่ต่างไป', en: 'Declared values that differ' },
    otherCount: { th: 'ค่าอื่นที่ต่างไป {n} รายการ', en: '{n} other value(s) differ' },
    otherList: { th: 'ค่าอื่นที่ต่างไป', en: 'Other values that differ' },
    resolveFirst: {
      th: 'แก้ให้ตรงก่อนล็อก',
      en: 'Resolve them before locking: a lock taken now would record a configuration that is not the one scoring.',
    },
    rimplCount: {
      th: 'ค่าของผู้ให้คะแนนที่ RIMPL ใช้งานอยู่ต่างจาก manifest {n} รายการ:',
      en: '{n} evaluator value(s) on the running RIMPL differ from the manifest:',
    },
    noDrift: { th: 'ไม่มีค่าที่ต่างจาก manifest', en: 'No live value differs from the manifest.' },
  },
  // Why the lock check reads Down (services/model-lock.js modelLockCheck). Keys are the backend's.
  lockReason: {
    evaluator_changed_since_lock: {
      th: 'ส่วนผู้ให้คะแนนใน manifest ที่รันอยู่ต่างจากที่ล็อกไว้',
      en: 'The evaluator part of the live manifest differs from what was frozen.',
    },
    // "Since the lock" is exact here, unlike on the lock form: POST refuses a lock while this drift is present,
    // so drift found while locked appeared after it.
    evaluator_live_drift: {
      th: 'ค่าที่ผู้ให้คะแนนใช้งานอยู่จริงถูกเปลี่ยนหลังล็อก คะแนนที่ออกตอนนี้จึงไม่ได้มาจากการตั้งค่าที่ล็อกไว้ แม้ส่วนผู้ให้คะแนนใน manifest จะยังตรงกันก็ตาม',
      en: 'The settings the evaluator is actually running with have changed since the lock, so the scores it gives now do not come from the locked configuration, even though the evaluator part of the manifest still matches.',
    },
    live_manifest_unknown: { th: 'อ่านหรือยืนยัน manifest ที่รันอยู่ไม่ได้', en: 'The live manifest could not be read or verified.' },
    lock_not_bound_to_manifest: {
      th: 'การล็อกนี้ไม่ได้ผูกกับ manifest ต้องแทนที่ที่หน้า Model Lock',
      en: 'This lock names no evaluator digest (taken before binding, or a flag with no record). Replace it on Model Lock.',
    },
    lock_record_unmigrated: {
      th: 'ตารางบันทึกการล็อกยังไม่ได้ migrate',
      en: 'The lock table has not been migrated for the manifest columns.',
    },
    lock_record_unreadable: { th: 'อ่านบันทึกการล็อกไม่ได้', en: 'The lock record could not be read.' },
  },
  lockNote: {
    tutor_or_router_changed_since_lock: {
      th: 'ส่วนผู้สอนหรือตัวจัดเส้นทางเปลี่ยนหลังล็อก เครื่องมือวัดไม่เปลี่ยน',
      en: 'The tutor or router changed since the lock; the scoring instrument did not.',
    },
  },
  // Why a lock in force is not bound to the manifest, by the record state /admin/ai-providers reports.
  unbound: {
    none: {
      th: 'ไม่มีบันทึกการล็อกรองรับ ล็อกไว้ด้วยปุ่มเดิมหรือด้วยมือ',
      en: 'No lock record is behind this flag: it was set by the retired quick-lock switch or by hand, so nothing records what it froze.',
    },
    found: {
      th: 'บันทึกการล็อกนี้ทำก่อนผูกกับ model manifest',
      en: 'This lock was declared before locks were bound to the model manifest, so it names no evaluator digest.',
    },
    migration_pending: {
      th: 'ตารางบันทึกการล็อกยังไม่ได้ migrate จึงยังผูกกับ manifest ไม่ได้',
      en: 'The lock table has not been migrated yet, so no lock can carry a manifest binding.',
    },
    unreadable: {
      th: 'อ่านบันทึกการล็อกไม่ได้ จึงบอกไม่ได้ว่าผูกกับ manifest หรือไม่',
      en: 'The lock record could not be read, so whether it is bound to the manifest is unknown.',
    },
  },

  // ---- /admin/ai-readiness ----
  readiness: {
    eyebrow: { th: 'AI readiness', en: 'AI readiness' },
    title: { th: 'ความพร้อมของเครื่องประมวลผล', en: 'AI readiness' },
    subtitle: {
      th: 'สิ่งที่ผู้ให้บริการแต่ละรายรองรับได้ตอนนี้: การเชื่อมต่อ โมเดล ความยาวบทสนทนาที่ตั้งไว้จริง และมิติเวกเตอร์ที่ได้กลับมา',
      en: 'What each provider can serve right now — reachability, model, the context window it is actually configured with, and the embedding dimension it returns.',
    },
    probeFailed: { th: 'ไม่สามารถตรวจสอบได้', en: 'Probe failed' },
    checking: { th: 'กำลังตรวจ…', en: 'Checking…' },
    recheck: { th: 'ตรวจซ้ำ', en: 'Re-check' },
    unreachableTitle: { th: 'ติดต่อชั้น RIMPL ไม่ได้', en: 'Could not reach the RIMPL layer' },
    unreachableBody: {
      th: 'ระบบจะไม่ยอมให้สลับผู้ให้บริการขณะตรวจสอบไม่ได้',
      en: 'A provider switch is refused while readiness cannot be verified. That is deliberate: unverified is not the same as fit.',
    },
    colProvider: { th: 'ผู้ให้บริการ', en: 'Provider' },
    colStatus: { th: 'สถานะ', en: 'Status' },
    colModel: { th: 'โมเดล', en: 'Model' },
    colContext: { th: 'ความยาวบทสนทนา', en: 'Context' },
    up: { th: 'พร้อม', en: 'Up' },
    warn: { th: 'คำเตือน', en: 'Warning' },
    down: { th: 'ไม่พร้อม', en: 'Down' },
    unrecognised: { th: 'สถานะที่ไม่รู้จัก', en: 'Unrecognised status' },
    noStatus: { th: 'ไม่มีสถานะ', en: 'No status reported' },
    needs: { th: '/ ต้องการ {n}', en: '/ needs {n}' },
    embeddingHeading: { th: 'มิติเวกเตอร์ของการฝัง', en: 'Embedding dimension' },
    notMeasurable: { th: 'วัดไม่ได้', en: 'Not measurable' },
    corpus: { th: '/ คลังเอกสาร {n}', en: '/ corpus {n}' },
    embeddingNote: {
      th: 'วัดโดยการฝังข้อความทดสอบจริง',
      en: 'Measured by embedding a probe string — no endpoint reports a vector width, so this is the only honest way to know it before switching.',
    },
    purposesHeading: { th: 'งานแต่ละประเภทวิ่งที่ไหน', en: 'Which provider serves each purpose' },
    evaluatorLockedAt: { th: 'ผู้ให้คะแนนถูกล็อกเมื่อ {date}', en: 'Evaluator locked at {date}' },
    manifestHeading: { th: 'Model manifest', en: 'Model manifest' },
    shaNotVerified: { th: 'ยืนยัน sha256 ไม่ได้', en: 'sha256 not verified' },
    file: { th: 'file:', en: 'file:' },
    matchesCode: { th: 'ตรงกับโค้ด', en: 'Matches the code' },
    differsFromCode: { th: 'ไม่ตรงกับโค้ด', en: 'Differs from the code' },
    codeMatchUnknown: { th: 'ไม่ทราบว่าตรงกับโค้ดหรือไม่', en: 'Code match unknown' },
    lockHeading: { th: 'การล็อกผู้ให้คะแนน', en: 'Evaluator Model Lock' },
    lockedSince: { th: 'ล็อกตั้งแต่ {date}', en: 'Locked since {date}' },
    notLocked: { th: 'ยังไม่ล็อก', en: 'Not locked' },
    lockUnreadable: { th: 'อ่านสถานะการล็อกไม่ได้', en: 'Lock state unreadable' },
    // The one-line digest comparison under a lock in force: identifiers, the same in both languages.
    frozenLine: {
      th: '{provider} · frozen manifest {frozen} · live {live} · {match}',
      en: '{provider} · frozen manifest {frozen} · live {live} · {match}',
    },
    matchNone: { th: 'evaluator —', en: 'evaluator —' },
    matchYes: { th: 'evaluator match', en: 'evaluator match' },
    matchDigest: { th: 'evaluator digest match', en: 'evaluator digest match' },
    matchNo: { th: 'evaluator MISMATCH', en: 'evaluator MISMATCH' },
    matchDrifted: { th: ', live config drifted', en: ', live config drifted' },
    liveManifest: { th: 'live manifest: {value}', en: 'live manifest: {value}' },
  },

  // ---- /admin/settings ----
  settings: {
    eyebrow: { th: 'Superadmin · Settings', en: 'Superadmin · Settings' },
    title: { th: 'การตั้งค่า', en: 'Settings' },
    subtitle: {
      th: 'AI กติกา และการส่งออกข้อมูลของ pilot แต่ละสวิตช์บันทึกทันทีที่แตะ',
      en: "The pilot's AI, its rules and the data export. Each switch saves the moment it is used.",
    },
    loadError: { th: 'โหลดการตั้งค่าไม่สำเร็จ', en: 'Could not load the settings.' },
    loadErrorBody: {
      th: 'สวิตช์และตัวเลือกด้านล่างจะกดไม่ได้และยังไม่แสดงค่าที่บันทึกไว้ จนกว่าจะโหลดสำเร็จ',
      en: 'The switches and choices below stay locked, and do not show the saved values, until the settings load.',
    },
    saveFailed: { th: 'บันทึกไม่สำเร็จ การตั้งค่าไม่เปลี่ยนแปลง', en: 'Could not save — the setting was not changed.' },
    saveFailedWhy: { th: 'บันทึกไม่สำเร็จ การตั้งค่าไม่เปลี่ยนแปลง ({reason})', en: 'Could not save — the setting was not changed. ({reason})' },
    saveMismatch: {
      th: 'บันทึกแล้ว แต่เซิร์ฟเวอร์รายงานค่าที่ต่างจากที่ตั้ง กรุณารีโหลดหน้า',
      en: 'Saved, but the server reports a different value than the one you set. Reload the page to check.',
    },
    sectionAi: { th: 'AI', en: 'AI' },
    sectionRules: { th: 'กติกา', en: 'Rules' },
    sectionExport: { th: 'ส่งออก', en: 'Export' },
    minAuditors: { th: 'ผู้ตรวจขั้นต่ำต่อ PLE', en: 'Minimum auditors per PLE' },
    minAuditorsDesc: {
      th: 'เป้าหมาย ไม่ใช่เงื่อนไข: PLE ที่มีผู้ตรวจน้อยกว่านี้ถูกทำเครื่องหมายในคิว แต่ผลยังปล่อยตามปกติ',
      en: 'A target, not a gate: PLEs below it are badged in the queue, and their score still releases.',
    },
    exportTitle: { th: 'ข้อมูล pilot (XLSX)', en: 'Pilot data (XLSX)' },
    exportDesc: {
      th: 'สมุดงาน Excel หนึ่งไฟล์ แยกชีตตามหมวด ใช้รหัสแทนชื่อ (P-NNN, EXP-NNN)',
      en: 'One workbook, a sheet per category (PLEs, AI evaluations, auditor scores, compensation, participants). Pseudonymized: no names leave the system.',
    },
    exportBuilding: { th: 'กำลังสร้าง…', en: 'Building…' },
    exportDownload: { th: 'ดาวน์โหลด', en: 'Download' },
  },
  // The five on/off rules, by their usage-settings key.
  rule: {
    pilot_test_mode: { th: 'โหมดทดสอบ Pilot', en: 'Pilot test mode' },
    clinical_artifacts_enabled: { th: 'รายงานคลินิกแบบ artifact', en: 'Clinical artifacts' },
    peer_calibration_enabled: { th: 'การปรับเทียบระหว่างผู้ประเมิน', en: 'Peer calibration' },
    hold_result_until_audited: { th: 'ระงับผลจนกว่าผู้ตรวจจะให้คะแนน', en: 'Hold result until audited' },
    calibration_reveal_locked: { th: 'ปิดการเผยคะแนน AI ตลอดรอบสอบเทียบ', en: 'Lock AI reveal for the round' },
  },
  ruleDesc: {
    pilot_test_mode: {
      th: 'PLE ใหม่เป็นเซสชันทดสอบ ไม่นับในข้อมูลจริง ข้ามลิมิต 3 PLE และแพทย์เลือก Natural หรือ Socratic เองได้',
      en: 'New PLEs are test sessions outside the real data, skip the 3-PLE cap, and let the physician pick Natural or Socratic.',
    },
    // "decision flowchart" in Thai is worded so Chromium does not split a loanword mid-word or a compound at the
    // line end, which reads as a different word.
    clinical_artifacts_enabled: {
      th: 'AI แสดงตาราง DDx แผนการรักษา และผังการตัดสินใจในแผงด้านข้าง ซึ่งเปลี่ยนสิ่งที่แพทย์ทุกคนเห็น',
      en: 'The AI puts differential tables, care plans and decision flowcharts in a side panel, which changes what every physician sees.',
    },
    peer_calibration_enabled: {
      th: 'มอบหมาย PLE เดียวกันให้ผู้ประเมินหลายคน และหลังส่งคะแนนแต่ละคนเห็นเรดาร์เทียบกับค่าเฉลี่ยของผู้ประเมิน',
      en: 'A PLE can go to several auditors, and after submitting each one sees a radar against the auditors’ average.',
    },
    hold_result_until_audited: {
      th: 'แพทย์ไม่เห็นคะแนน PIS-7 จนกว่าผู้ตรวจจะส่งคะแนนของ PLE นั้น เปิดเฉพาะช่วงรอบทดสอบแบบปิดบัง',
      en: 'Physicians see no PIS-7 score until an auditor has scored that PLE. Keep it on only for a blinded test round.',
    },
    calibration_reveal_locked: {
      th: 'ผู้ตรวจไม่เห็นคะแนน AI การสนทนากับ AI ค่าเฉลี่ยเพื่อน และค่าความสอดคล้องกับ AI จนกว่าจะปิดสวิตช์ เปิดก่อนเริ่มรอบ ไม่ใช่ระหว่างรอบ',
      en: 'Auditors see no AI score, AI discussion, peer average or AI agreement until it is switched off. Turn it on before the round starts, not during it.',
    },
  },

  // ---- AiProviderPanel ----
  provider: {
    heading: { th: 'ผู้ให้บริการ AI', en: 'AI provider' },
    loadFailed: { th: 'โหลดค่าไม่สำเร็จ', en: 'Could not load provider settings.' },
    radiogroup: { th: 'ผู้ให้บริการของ{purpose}', en: '{purpose} provider' },
    optionTitle: { th: '{label} — {where}', en: '{label} — {where}' },
    operational: { th: 'งานทั่วไป', en: 'Operational purposes' },
    operationalBody: {
      th: 'ย้ายไป–กลับได้ตลอด มีผลกับคำขอถัดไปทันที ไม่ต้อง deploy ใหม่',
      en: 'Switch freely; the change takes effect on the next request, with no redeploy.',
    },
    instrument: { th: 'เครื่องมือวัด', en: 'Measuring instrument' },
    locked: { th: '🔒 ล็อกแล้ว', en: '🔒 locked' },
    unlocked: { th: '🔓 ยังไม่ล็อก', en: '🔓 unlocked' },
    lockedSinceBefore: { th: 'ล็อกไว้ตั้งแต่', en: 'Locked since' },
    lockedSinceAfter: {
      th: '— เปลี่ยนผู้ให้คะแนนระหว่าง pilot ไม่ได้ เพราะคะแนนทั้งหมดและเกณฑ์ ICC อ้างอิงจากโมเดลตัวนี้',
      en: '— the PIS-7 evaluator cannot change while the pilot runs. Every score and the ICC credit gate are defined against this model, so swapping it mid-cohort would confound the outcome with the instrument.',
    },
    notBound: { th: 'ไม่ได้ผูกกับ model manifest', en: 'Not bound to the model manifest' },
    replaceOnLock: { th: 'แทนที่ที่หน้า Model Lock', en: 'Replace it on Model Lock' },
    unlock: { th: 'ปลดล็อก…', en: 'Unlock…' },
    lockEvaluator: { th: 'ล็อกผู้ให้คะแนน', en: 'Lock the evaluator' },
    lockEvaluatorBody: {
      th: 'เปิดหน้า Model Lock ซึ่งบันทึกค่าที่ล็อก ผลความสอดคล้องกับผู้ตรวจ และ model manifest ไว้ด้วยกัน',
      en: 'Opens Model Lock, which records the frozen configuration, the agreement verdict and the model manifest together.',
    },
    confirmChange: { th: 'เปลี่ยนผู้ให้คะแนน PIS-7 เป็น {provider}?', en: 'Change the PIS-7 evaluator to {provider}?' },
    confirmUnlock: { th: 'ปลดล็อกผู้ให้คะแนน PIS-7?', en: 'Unlock the PIS-7 evaluator?' },
    confirmChangeBody: {
      th: 'คะแนนที่ให้หลังจากนี้จะมาจากโมเดลคนละตัวกับคะแนนก่อนหน้า และค่า ICC จะเทียบข้ามเครื่องมือ',
      en: 'Scores produced after this come from a different model than the ones before it, and the ICC would then compare across two instruments.',
    },
    confirmUnlockBody: {
      th: 'การปลดล็อกทำให้เปลี่ยนเครื่องมือวัดระหว่าง pilot ได้',
      en: 'Unlocking makes it possible to change the measuring instrument mid-pilot.',
    },
  },
  // What each purpose is, in the operator's terms, by its routing key.
  purpose: {
    chat: { th: 'บทสนทนากับแพทย์', en: 'Physician chat' },
    criteria: { th: 'ตัวคัดกรอง C1–C6', en: 'C1–C6 screening' },
    discuss: { th: 'ผู้ช่วยสอบเทียบผู้ตรวจ', en: 'Auditor calibration tutor' },
    embed: { th: 'ค้นคืนเอกสารอ้างอิง (RAG)', en: 'Reference retrieval (RAG)' },
    evaluate: { th: 'ผู้ให้คะแนน PIS-7', en: 'PIS-7 evaluator' },
  },
  purposeNote: {
    chat: { th: 'ตอบแพทย์ระหว่างทำ PLE — ผู้ใช้รู้สึกถึงความเร็วโดยตรง', en: 'Answers the physician during a PLE. Latency here is felt directly.' },
    criteria: { th: 'ตัดสินว่า PLE ผ่านเกณฑ์ขั้นต้นหรือไม่', en: 'Decides whether a PLE clears the entry criteria.' },
    discuss: { th: 'คุยกับผู้ตรวจหลังให้คะแนนแล้วเท่านั้น — ไม่แตะคะแนน', en: 'Talks to the auditor only after they have scored. Never touches a score.' },
    embed: {
      th: 'ฝังข้อความเพื่อค้นคลังอ้างอิง — ต้องฝังคลังใหม่ก่อนย้ายผู้ให้บริการ',
      en: 'Embeds text to search the reference corpus. The corpus must be re-embedded before switching provider.',
    },
    evaluate: {
      th: 'เครื่องมือวัดของงานวิจัย — ICC ≥ 0.75 และหน่วยกิตอ้างอิงจากตัวนี้',
      en: 'The study’s measuring instrument: ICC ≥ 0.75 and every credit decision are defined against it.',
    },
  },
  // A provider option: its name, then where the data goes.
  providerName: {
    anthropic: { th: 'Claude', en: 'Claude' },
    openai: { th: 'OpenAI', en: 'OpenAI' },
    local: { th: 'DGX ในองค์กร', en: 'On-prem DGX' },
    'local-tutor': { th: 'โมเดลผู้สอนในองค์กร', en: 'On-prem tutor model' },
  },
  providerWhere: {
    anthropic: { th: 'คลาวด์', en: 'cloud' },
    openai: { th: 'คลาวด์', en: 'cloud' },
    local: { th: 'on-premise', en: 'on-premise' },
    'local-tutor': { th: 'on-premise tutor', en: 'on-premise tutor' },
  },

  // ---- LocalAiCapacityCard ----
  capacity: {
    heading: { th: 'ความจุ AI ภายใน', en: 'Local AI capacity' },
    intro: {
      th: 'เพดานโทเคน ขนาดบทสนทนา และคิวการให้คะแนนของโมเดลในองค์กร — โมเดลภายในคิดราคา $0 จึงใช้โทเคนเป็นหน่วยจำกัดแทนเงิน',
      en: 'Token ceilings, the transcript cap and the scoring queue for the on-prem model. The local model is priced at $0, so tokens — not dollars — are the unit that throttles it.',
    },
    saveAria: { th: 'บันทึก {field}', en: 'Save {field}' },
    noCap: { th: 'ไม่จำกัด', en: 'no cap' },
    none: { th: 'ไม่มี', en: 'none' },
    codesInvalid: {
      th: 'รหัสสภาไม่ถูกต้อง — ใช้ A–Z, 0–9, _ หรือ - คั่นด้วยจุลภาค',
      en: 'Invalid council codes — use A–Z, 0–9, _ or -, comma-separated.',
    },
    numberInvalid: {
      th: '{field} ต้องเป็นจำนวนเต็ม {min}–{max}',
      en: '{field} must be a whole number from {min} to {max}.',
    },
    codesLabel: { th: 'สภาที่ยกเว้นจากคิวให้คะแนน (รหัส)', en: 'Exclude councils from the drain (codes)' },
    codesShort: { th: 'สภาที่ยกเว้น', en: 'Exclude councils' },
    codesPlaceholder: { th: 'เช่น SANDBOX', en: 'e.g. SANDBOX' },
    codesNote: {
      th: 'รหัสสภาตัวพิมพ์ใหญ่ คั่นด้วยจุลภาค — นี่คือพาร์ติชันสำหรับ sandbox smoke: backend นี้จะไม่ดึง PLE ของสภาเหล่านี้ไปให้คะแนน ปล่อยให้เครื่องที่รันโมเดลภายในเป็นผู้ให้คะแนนแทน เว้นว่างเพื่อกลับมารวมทุกสภา',
      en: 'Upper-case council codes, comma-separated. This is the sandbox-smoke partition: this backend leaves those councils’ queued evaluations alone so a laptop stack scoring on the local model can take them. Clear it to include every council again.',
    },
    queueNow: { th: 'คิวตอนนี้', en: 'Queue now' },
    queued: { th: 'รอคิว', en: 'queued' },
    scoring: { th: 'กำลังให้คะแนน', en: 'scoring' },
    oldestWait: { th: 'รอนานสุด', en: 'oldest wait' },
    drain: { th: 'drain', en: 'drain' },
    running: { th: 'ทำงาน', en: 'running' },
    stopped: { th: 'หยุด', en: 'stopped' },
    lastError: { th: 'ข้อผิดพลาดล่าสุด:', en: 'last error:' },
    queueUnavailable: { th: 'อ่านสถานะคิวไม่ได้', en: 'queue status unavailable' },
    failedClosed: {
      th: 'ขอบเขตสภาไม่ตรงกับสภาใด — ไม่มีการให้คะแนนเลย ตรวจรหัสสภาในช่องด้านบน',
      en: 'Council scope matched nothing — no session is being scored. Check the codes above.',
    },
    stuck: {
      th: 'มีงานจริงค้างคิวเกินเวลาที่กำหนด — ตรวจว่า drain ทำงานอยู่หรือไม่',
      en: 'Real work has waited past the grace period. Check that the drain is running.',
    },
    refresh: { th: 'รีเฟรช', en: 'Refresh' },
  },
  capacityField: {
    standard_limit_tokens: { th: 'เพดานโทเคนต่อแพทย์', en: 'Physician token ceiling' },
    auditor_standard_limit_tokens: { th: 'เพดานโทเคนต่อผู้ตรวจ', en: 'Auditor token ceiling' },
    ple_max_transcript_tokens: { th: 'ขนาดบทสนทนาสูงสุด (โทเคน)', en: 'Transcript cap (tokens)' },
    ple_transcript_warn_pct: { th: 'เตือนเมื่อถึง (% ของขนาดสูงสุด)', en: 'Warn at (% of cap)' },
    eval_drain_concurrency: { th: 'ให้คะแนนพร้อมกันสูงสุด', en: 'Drain concurrency' },
    eval_p50_seconds: { th: 'เวลาให้คะแนนกลาง p50 (วินาที)', en: 'Eval p50 (seconds)' },
  },
  capacityNote: {
    standard_limit_tokens: {
      th: 'ใช้กับแพทย์ทุกคนที่ไม่มีค่าเฉพาะราย · 0 = ไม่จำกัด',
      en: 'Applies to every physician without a per-user override · 0 = no cap.',
    },
    auditor_standard_limit_tokens: { th: 'พูลผู้ตรวจแยกต่างหาก · 0 = ไม่จำกัด', en: 'The separate auditor pool · 0 = no cap.' },
    ple_max_transcript_tokens: {
      th: 'บริบทสูงสุดที่ PLE หนึ่งไปถึงได้ก่อนต้องจบเซสชัน (8,000–200,000)',
      en: 'The largest context a PLE may reach before it must end (8,000–200,000).',
    },
    ple_transcript_warn_pct: {
      th: 'พอร์ทัลแจ้งเตือนแพทย์เมื่อบทสนทนาถึงสัดส่วนนี้ (50–95)',
      en: 'The portal warns the physician at this share of the cap (50–95).',
    },
    eval_drain_concurrency: {
      th: 'จำนวน PLE ที่ backend นี้ส่งให้โมเดลประเมินพร้อมกัน (1–8) — DGX รับได้ราว 2',
      en: 'Evaluations this backend keeps in flight at once (1–8); the DGX serves about 2.',
    },
    eval_p50_seconds: {
      th: 'ใช้คำนวณเวลารอโดยประมาณของคิว (10–1800)',
      en: 'Used for the queue’s estimated wait (10–1800).',
    },
  },
} as const satisfies MsgGroup;
