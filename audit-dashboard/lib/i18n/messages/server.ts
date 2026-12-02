// Interface sentences the server writes and a dashboard page shows. The server words each one once, in
// English (one of them quotes the Thai consent form), so the page never prints what it was sent: it finds the
// sentence here by a stable field of the response (a table name) or by the sentence itself, and draws it in
// the reader's language. lib/server-text.ts holds the lookup; __tests__/server-text.test.ts pins every entry
// to the backend and rimpl source, so a sentence reworded there fails the build here.
import type { MsgGroup } from '../types';

export const server = {
  // backend/src/services/retention.js IDENTITY_TARGETS, by `table`
  retentionTarget: {
    oauth_identities: {
      th: 'คลังข้อมูลระบุตัวตนในองค์กร: ชื่อจริง อีเมล และรหัสผู้ให้บริการที่เข้ารหัสไว้ เมื่อปิดการศึกษาแล้ว ชุดข้อมูลวิจัยไม่ต้องใช้ข้อมูลนี้อีก',
      en: 'The on-prem identity vault: encrypted real name, email, and provider id. Nothing in the research dataset needs it once the study is closed.',
    },
    identity_verifications: {
      th: 'เลขประจำตัวประชาชน (เข้ารหัสพร้อมดัชนีแบบปกปิด) และเลขใบอนุญาต เป็นตัวเชื่อมโยงที่แข็งแรงที่สุดที่มีอยู่ เอกสารชี้แจง CREC082 ข้อ 4 จึงเก็บแยกจากข้อมูลวิจัย เพื่อให้ลบออกได้โดยลำพัง',
      en: 'National ID (encrypted, with a blind index) and licence number. The strongest link that exists; CREC082 ICF §4 keeps it separate from the research data so that it can be removed on its own.',
    },
    ple_pii_map: {
      th: 'ตารางจับคู่ token กับข้อมูลจริงที่ RIMPL สร้างระหว่างการลบข้อมูลระบุตัวตน มีไว้เพื่อเชื่อมโยงกลับเท่านั้น จึงเก็บไว้หลังการลบข้อมูลระบุตัวตนไม่ได้',
      en: 'The reversible token-to-raw map RIMPL builds during de-identification. Its entire purpose is re-linkage, so it cannot survive a de-identification pass.',
    },
    ple_patient_refs: {
      th: 'ข้อมูลระบุตัวผู้ป่วยที่แพทย์กรอกไว้ในระบบภายในองค์กร เป็นข้อมูลส่วนบุคคลของบุคคลที่สาม ซึ่งอ่อนไหวที่สุดในรายการนี้ และมีเหตุผลให้เก็บน้อยที่สุด',
      en: 'Patient identifiers the physician supplied on-prem. Third-party PII: the most sensitive class here and the least defensible to keep.',
    },
    license_verifications: {
      th: 'หลักฐานการตรวจสอบใบอนุญาตจากขั้นตอน TMC ที่เลิกใช้แล้ว: เลขใบอนุญาต ชื่อที่ใช้ค้น และผลการค้นที่เข้ารหัสไว้',
      en: 'Licence-lookup evidence from the retired TMC gate: licence number, the name queried, and the encrypted scrape.',
    },
    access_requests: {
      th: 'คำขอสมัครใช้งานที่มีชื่อจริงและอีเมล ไม่มีคุณค่าต่อการวิจัย',
      en: 'Sign-up requests carrying a real name and email; no research value at all.',
    },
    invites: {
      th: 'รายการคำเชิญที่มีอีเมลของผู้ได้รับเชิญ',
      en: 'Invite rows carrying the invitee email address.',
    },
    professionals: {
      th: 'แถวข้อมูลยังอยู่: นามแฝง สภา สาขา และตำแหน่งเป็นตัวแปรวิจัย และการลบแถวจะลบ PLE ที่แถวนี้เป็นเจ้าของไปด้วย จึงล้างเฉพาะคอลัมน์ชื่อ อีเมล และเลขใบอนุญาต ซึ่งตรงกับ “ทำให้ไม่สามารถเชื่อมโยงกลับได้” นามแฝงยังอยู่ แต่ไม่มีสิ่งใดให้เชื่อมโยงถึงอีก',
      en: 'The row itself stays: pseudonym, council, specialty and position are research variables, and deleting it would cascade the PLEs it owns. Only the name, email and licence columns are cleared, which is exactly what the consent form means by making the data impossible to link back: the pseudonym remains, and there is no longer anything it maps to.',
    },
  },
  // backend/src/services/retention.js EXCLUDED_BY_POLICY, by `table`
  retentionExcluded: {
    payment_info: {
      th: 'บันทึกทางการเงิน ข้อ 8 ให้เก็บตามระเบียบการบัญชีและแยกจากชุดข้อมูลวิจัย จึงใช้กำหนดเวลาอีกชุดหนึ่ง ไม่ใช่ชุดนี้',
      en: 'Financial record. §8 keeps it under accounting rules and separate from the research dataset: a different clock, not this one.',
    },
    payouts: {
      th: 'บัญชีของเงินที่จ่ายจริง เป็นบันทึกทางการเงินตามข้อ 8 เช่นกัน จึงเก็บตามกำหนดเวลาทางบัญชีของตัวเอง ไม่ใช่ชุดนี้',
      en: 'Financial ledger of what was actually paid. Also a financial record under §8, kept to its own accounting clock rather than this one.',
    },
    audit_log: {
      th: 'บันทึกความรับผิดชอบ ซึ่งรวมถึงบันทึกของการดำเนินการนี้เอง การลบ log ในขั้นตอนการปฏิบัติตามข้อกำหนดจะทำให้ log หมดความหมาย',
      en: 'The accountability record, including the record of this very operation. Erasing the log as part of a compliance step would defeat it.',
    },
  },
  // backend/src/services/icc.js finish() bands and the no-estimate reasons; routes/superadmin.js inter_auditor
  icc: {
    excellent: { th: 'ดีเยี่ยม', en: 'Excellent' },
    veryGood: { th: 'ดีมาก', en: 'Very Good' },
    good: { th: 'ดี', en: 'Good' },
    belowTarget: { th: 'ต่ำกว่าเกณฑ์ (< 0.75)', en: 'Below target (< 0.75)' },
    insufficientVariance: { th: 'ความแปรปรวนไม่พอ (คะแนนเท่ากันทั้งหมด)', en: 'Insufficient variance (identical scores)' },
    oneMultiRated: {
      th: 'มี PLE เพียง 1 รายการที่มีผู้ตรวจมากกว่าหนึ่งคน จึงยังประมาณความสอดคล้องระหว่างผู้ตรวจไม่ได้',
      en: 'Only 1 PLE has more than one auditor, so inter-auditor agreement cannot be estimated yet',
    },
    noMultiRated: { th: 'ยังไม่มี PLE ที่มีผู้ตรวจมากกว่าหนึ่งคน', en: 'No PLE has more than one auditor yet' },
    interAuditorNote: {
      th: 'ICC(1,1) ถือว่าสุ่มผู้ตรวจใหม่ในแต่ละ PLE (ผู้ตรวจซ้อนอยู่ในเคส) และเป็นการอ่านค่าเชิงอนุรักษ์ ส่วน ICC(A,k) ถือว่าคณะผู้ตรวจชุดเดิมให้คะแนนทุก PLE ให้รายงานค่าที่ตรงกับวิธีมอบหมายที่ใช้จริง และระบุว่าเป็นค่าใด',
      en: 'ICC(1,1) assumes auditors are drawn per PLE (rater nested in subject) and is the conservative reading. ICC(A,k) assumes a fixed panel scoring every PLE. Report the one matching how assignment actually ran, and say which.',
    },
  },
  // backend/src/services/icc.js verdictFor(): why the gate reads pass, fail or not yet decidable
  verdict: {
    noEstimate: { th: 'ยังไม่มีค่าประมาณ เพราะคู่คะแนนน้อยเกินไป หรือคะแนนไม่แปรปรวน', en: 'no estimate: too few pairs, or no variance between them' },
    tooFewPairs: { th: 'คู่คะแนน {n} คู่ยังสร้างช่วงความเชื่อมั่นไม่ได้', en: '{n} pairs cannot support a confidence interval' },
    wholeAbove: { th: 'ทั้งช่วงความเชื่อมั่นอยู่ที่ {threshold} หรือสูงกว่า', en: 'the whole interval is at or above {threshold}' },
    wholeBelow: { th: 'ทั้งช่วงความเชื่อมั่นต่ำกว่า {threshold}', en: 'the whole interval is below {threshold}' },
    spans: { th: 'ช่วงความเชื่อมั่นคร่อมค่า {threshold} ต้องมีคู่คะแนนเพิ่มจึงจะตัดสินได้', en: 'the interval spans {threshold}, so more pairs are needed to decide' },
  },
  // backend/src/services/kappa.js: the Landis and Koch bands and the undefined case
  kappa: {
    almostPerfect: { th: 'เกือบสมบูรณ์', en: 'Almost perfect' },
    substantial: { th: 'สูง', en: 'Substantial' },
    moderate: { th: 'ปานกลาง', en: 'Moderate' },
    fair: { th: 'พอใช้', en: 'Fair' },
    slight: { th: 'เล็กน้อย', en: 'Slight' },
    worseThanChance: { th: 'แย่กว่าความบังเอิญ', en: 'Worse than chance' },
    oneCategory: {
      th: 'นิยามไม่ได้ (คะแนนทั้งหมดอยู่ในระดับเดียว จึงไม่มีสัญญาณที่แก้ค่าความบังเอิญแล้ว)',
      en: 'Undefined (all ratings in one category, so there is no chance-corrected signal)',
    },
  },
  // backend/src/services/rater-spread.js: why the spread gate cannot be measured
  spread: {
    noMultiRated: {
      th: 'ไม่มีเคสใดมีผู้ตรวจตั้งแต่สองคนขึ้นไป จึงวัดความคลาดเคลื่อนของการให้คะแนนครั้งเดียวจากชุดข้อมูลนี้ไม่ได้',
      en: 'no episode has two or more raters, so single-rating error cannot be measured from this corpus',
    },
    tooFew: {
      th: 'เคสที่มีผู้ตรวจหลายคนยังน้อยเกินกว่าจะประมาณความคลาดเคลื่อนของผู้ตรวจได้',
      en: 'too few multi-rated episodes to estimate rater error',
    },
    exactAgreement: {
      th: 'ผู้ตรวจของเคสเดียวกันให้คะแนนตรงกันทุกประการ ความแปรปรวนของความคลาดเคลื่อนเป็น 0 จึงไม่มีข้อกำหนดเรื่องการกระจาย',
      en: 'raters of the same episode agree exactly, so error variance is 0 and no spread requirement follows',
    },
  },
  // rimpl/src/services/ai.js readiness(): the findings and refusals it words itself
  readiness: {
    failoverRefused: {
      th: 'โหมด local-only ปฏิเสธ CHAT_FAILOVER_PROVIDER="{provider}" แชตจึงไม่สลับไปใช้ผู้ให้บริการนี้เมื่อขัดข้อง',
      en: 'CHAT_FAILOVER_PROVIDER="{provider}" is refused by local-only mode: chat never fails over to it',
    },
    embedRefused: {
      th: 'โหมด local-only ปฏิเสธ "{provider}" สำหรับ embed จึงข้ามการค้นคืนเอกสารในทุกรอบสนทนา',
      en: 'local-only mode refuses "{provider}" for embed: retrieval is skipped on every turn',
    },
    sameArtifact: {
      th: 'local-tutor ถูกตั้งค่าให้ใช้ endpoint และโมเดลเดียวกับ local (ผู้ประเมิน): LOCAL_TUTOR_AI_BASE_URL + LOCAL_TUTOR_AI_MODEL เท่ากับ LOCAL_AI_BASE_URL + LOCAL_AI_MODEL ผู้สอนและผู้ประเมินจึงเป็นโมเดลเดียวกัน (CCME R3 กำหนดให้เป็นสองโมเดล)',
      en: 'local-tutor is configured to the same endpoint and model as local (the evaluator): LOCAL_TUTOR_AI_BASE_URL + LOCAL_TUTOR_AI_MODEL equal LOCAL_AI_BASE_URL + LOCAL_AI_MODEL, so the tutor and the evaluator are one model artifact (CCME R3 requires two)',
    },
    cannotServe: {
      th: '"{provider}" ให้บริการ "{purpose}" ไม่ได้ ให้บริการได้เฉพาะ {serves}',
      en: '"{provider}" cannot serve "{purpose}": it serves only {serves}',
    },
    localOnlyRefuses: {
      th: 'โหมด local-only ปฏิเสธ "{provider}" สำหรับ "{purpose}"',
      en: 'local-only mode refuses "{provider}" for "{purpose}"',
    },
    settingsCold: {
      th: 'โหมด local-only: อ่าน app_settings ไม่ได้ตั้งแต่เริ่มระบบ ทุกงานจึงถูกปฏิเสธ',
      en: 'local-only mode: app_settings has not been readable since start, so every purpose refuses',
    },
    unknownProvider: { th: 'ไม่รู้จักผู้ให้บริการ "{provider}"', en: 'unknown provider "{provider}"' },
  },
  // What a page shows for a sentence this file does not hold: never the sentence as sent.
  fallback: {
    retention: { th: 'ยังไม่มีคำอธิบายสำหรับตารางนี้', en: 'No explanation is recorded for this table yet.' },
    sentence: { th: 'เซิร์ฟเวอร์ส่งคำอธิบายที่หน้านี้ยังไม่มีคำแปล', en: 'The server sent an explanation this page has no wording for yet.' },
  },
} as const satisfies MsgGroup;
