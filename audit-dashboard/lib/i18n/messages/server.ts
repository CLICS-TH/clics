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
      th: 'คลังข้อมูลระบุตัวตนในองค์กร: ชื่อจริง อีเมล และรหัสผู้ให้บริการ ซึ่งเข้ารหัสไว้ทั้งหมด เมื่อปิดการศึกษาแล้ว ชุดข้อมูลวิจัยไม่ต้องใช้ข้อมูลนี้อีก',
      en: 'The on-prem identity vault: encrypted real name, email, and provider id. Nothing in the research dataset needs it once the study is closed.',
    },
    identity_verifications: {
      th: 'เลขประจำตัวประชาชน (เข้ารหัสพร้อมดัชนีแบบปกปิด) และเลขใบอนุญาต เป็นตัวเชื่อมโยงที่ระบุตัวตนได้ชัดที่สุด ข้อ 4 ของหนังสือแสดงเจตนายินยอม (ICF) CREC082 จึงกำหนดให้เก็บแยกจากข้อมูลวิจัย เพื่อให้ลบแยกได้',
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
    profile_photos: {
      th: 'รูปโปรไฟล์ที่แพทย์เลือกใช้ใน Portal (#564): เป็นภาพใบหน้า ไม่มีคุณค่าต่อการวิจัย',
      en: 'The profile photo a physician chose for the Portal (#564): a picture of their face, with no research value.',
    },
    professionals: {
      th: 'แถวข้อมูลยังอยู่: นามแฝง สภา สาขา และตำแหน่งเป็นตัวแปรวิจัย และการลบแถวจะลบ PLE ที่แถวนี้เป็นเจ้าของไปด้วย จึงล้างเฉพาะคอลัมน์ชื่อ ชื่อที่แสดง อีเมล และเลขใบอนุญาต ซึ่งตรงกับ “ทำให้ไม่สามารถเชื่อมโยงกลับได้” นามแฝงยังอยู่ แต่ไม่มีสิ่งใดให้เชื่อมโยงถึงอีก',
      en: 'The row itself stays: pseudonym, council, specialty and position are research variables, and deleting it would cascade the PLEs it owns. Only the name, display name, email and licence columns are cleared, which is exactly what the consent form means by making the data impossible to link back: the pseudonym remains, and there is no longer anything it maps to.',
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
    // rimpl/src/services/ai.js probeProvider(): why a provider is not fit (the embedding probe's `reason`)
    notKnownProvider: { th: '"{provider}" ไม่ใช่ผู้ให้บริการที่ระบบรู้จัก', en: '"{provider}" is not a known provider' },
    notKnownEmbedProvider: { th: '"{provider}" ไม่ใช่ผู้ให้บริการ embedding ที่ระบบรู้จัก', en: '"{provider}" is not a known embedding provider' },
    localOnlyProbe: {
      th: 'โหมด local-only (CLICS_LOCAL_ONLY) ปฏิเสธ "{provider}" ให้บริการได้เฉพาะโมเดลภายในองค์กร',
      en: 'local-only mode (CLICS_LOCAL_ONLY) refuses "{provider}": only the on-prem models may serve',
    },
    notReady: { th: 'ผู้ให้บริการรายงานว่ายังไม่พร้อม', en: 'provider reported not ready' },
    cannotEmbed: { th: 'ผู้ให้บริการ "{provider}" สร้าง embedding ไม่ได้', en: 'provider "{provider}" cannot embed' },
    dimMismatch: {
      th: 'ผู้ให้บริการ "{provider}" ส่งเวกเตอร์ {got} มิติ แต่คลังเอกสารใช้ {want} มิติ ต้องสร้าง embedding ของคลังเอกสารใหม่ก่อนสลับ หรือตั้งค่า RAG_EMBED_DIM',
      en: 'provider "{provider}" returns {got} dimensions; the document corpus is {want}. Re-embed the corpus before switching, or set RAG_EMBED_DIM.',
    },
    // rimpl/src/services/manifest.js health() and routes/health.js: the parts of the `manifest` warning
    manifestMissing: { th: 'model manifest: บิลด์นี้ไม่มีไฟล์ rimpl/src/model-manifest.json', en: 'model manifest: rimpl/src/model-manifest.json is missing from this build' },
    manifestInvalid: { th: 'model manifest: ไฟล์ rimpl/src/model-manifest.json ไม่ถูกต้อง', en: 'model manifest: rimpl/src/model-manifest.json is invalid' },
    manifestNoCode: { th: 'model manifest: บิลด์นี้คำนวณ manifest ของตัวเองไม่ได้', en: 'model manifest: this build could not compute its own manifest' },
    manifestStale: {
      th: 'model manifest: manifest ที่ commit ไว้ไม่ตรงกับที่โค้ดของบิลด์นี้สร้าง ให้สร้างใหม่ด้วย node scripts/manifest/build.mjs',
      en: 'model manifest: the committed manifest is not what the code of this build generates. Regenerate it with node scripts/manifest/build.mjs',
    },
    manifestDrift: {
      th: 'model manifest: ค่าที่ใช้งานจริง {n} รายการต่างจาก manifest (เป้าหมายที่ประกาศไว้หรือค่าเริ่มต้นในโค้ด) ดูรายการที่ manifest.drift',
      en: 'model manifest: {n} live value(s) differ from the manifest (declared target or code defaults). See manifest.drift',
    },
    manifestNotEvaluated: { th: 'model manifest: ตรวจสอบไม่ได้', en: 'model manifest: could not be evaluated' },
    // rimpl/src/lib/manifest.js readManifest() and its TypeErrors: what the parentheses of a `manifest` warning hold
    manifestNotJson: { th: 'เนื้อหาในไฟล์ไม่ใช่ JSON', en: 'the file is not JSON' },
    manifestShaMismatch: { th: 'ค่า sha256 ในไฟล์ไม่ตรงกับ hash ของเนื้อหา', en: 'its sha256 is not the hash of its content' },
    manifestNotFinite: { th: '{at}: {value} ไม่ใช่ตัวเลขที่มีค่าจำกัด', en: '{at}: {value} is not a finite number' },
    manifestNotJsonType: { th: '{at}: ค่าชนิด {type} เก็บเป็น JSON ไม่ได้', en: '{at}: a {type} is not JSON' },
    declaredNotObject: { th: 'declared: ต้องเป็น object', en: 'declared: must be an object' },
    declaredUnknownKey: { th: '{at}: ไม่รู้จัก key "{key}" (ที่ใช้ได้: {allowed})', en: '{at}: unknown key "{key}" (allowed: {allowed})' },
    declaredNotPurpose: {
      th: 'declared.providers: "{purpose}" ไม่ใช่ชื่องาน (ที่มี: {purposes})',
      en: 'declared.providers: "{purpose}" is not a purpose ({purposes})',
    },
    declaredNotProvider: {
      th: 'declared.providers.{purpose}: "{provider}" ไม่ใช่ผู้ให้บริการ (ที่มี: {providers})',
      en: 'declared.providers.{purpose}: "{provider}" is not a provider ({providers})',
    },
    declaredMayNotServe: {
      th: 'declared.providers.{purpose}: "{provider}" ไม่มีสิทธิ์ให้บริการ {purpose}',
      en: 'declared.providers.{purpose}: "{provider}" may not serve {purpose}',
    },
    declaredUnsafe: {
      th: '{at}: ค่านี้ดูเหมือนที่อยู่เครือข่ายหรือ key ค่าที่ประกาศไว้จะแสดงในรายงาน drift บน /health/deep ซึ่งเปิดให้ดูโดยไม่ต้องยืนยันตัวตน จึงใส่ทั้งสองอย่างไม่ได้',
      en: '{at}: looks like an address or a key. Declared values appear in the drift report on the unauthenticated /health/deep, so it may carry neither',
    },
    timeoutAfter: { th: 'หมดเวลารอหลังจาก {ms} มิลลิวินาที', en: 'timed out after {ms} ms' },
    // rimpl/src/services/providers/*.js ready() and embed(): what each provider says when it cannot serve
    envNotSet: { th: 'ยังไม่ได้ตั้งค่า {name}', en: '{name} is not set' },
    openaiKeyNotSet: { th: 'ยังไม่ได้ตั้งค่า OPENAI_API_KEY (การค้นคืนเอกสาร RAG จึงปิดอยู่)', en: 'OPENAI_API_KEY is not set (RAG retrieval is disabled)' },
    noModels: { th: '/models ตอบ 200 แต่ไม่แสดงรายการโมเดลใดเลย', en: '/models returned 200 but listed no models' },
    modelNotServed: { th: 'เซิร์ฟเวอร์ไม่ได้ให้บริการโมเดล "{model}" (ที่มีให้ใช้: {available})', en: 'model "{model}" is not served (available: {available})' },
    contextTooSmall: {
      th: 'context ที่เซิร์ฟเวอร์ให้บริการคือ {ctx} ซึ่งต่ำกว่าขั้นต่ำที่ต้องใช้ {min} จึงประเมิน transcript ของ PLE ที่นับเครดิตได้ (C3 >= 10,000 tokens) ที่ขนาดนี้ไม่ได้',
      en: 'served context {ctx} is below the required minimum {min}, so a creditable PLE transcript (C3 >= 10,000 tokens) cannot be evaluated at this size',
    },
    anthropicClient: { th: 'สร้าง Anthropic client ไม่ได้', en: 'the Anthropic client cannot be constructed' },
    keyRejected: { th: 'API key ถูกปฏิเสธ (401)', en: 'API key rejected (401)' },
    keyForbidden: { th: 'API key ไม่มีสิทธิ์ใช้งาน (403)', en: 'API key forbidden (403)' },
    paymentRequired: { th: 'ต้องชำระเงินก่อนใช้งาน (402)', en: 'payment required (402)' },
    cannotPay: { th: 'บัญชีนี้ชำระค่าคำขอไม่ได้ (400)', en: 'the account cannot pay for requests (400)' },
    embeddingFailed: { th: 'สร้าง embedding ไม่สำเร็จ (HTTP {status})', en: 'embedding failed (HTTP {status})' },
    embedNoVector: { th: 'คำตอบของ embedding ไม่มีเวกเตอร์', en: 'the embedding response carried no vector' },
    providerNoVector: { th: 'คำตอบ embedding ของ "{provider}" ไม่มีเวกเตอร์', en: 'the embeddings response of "{provider}" carried no vector' },
    embedEnvNotSet: {
      th: 'ยังไม่ได้ตั้งค่า {name} (ผู้ให้บริการ embedding "{provider}" ต้องใช้ค่านี้)',
      en: '{name} is not set (the embed provider "{provider}" requires it)',
    },
    embedModelNotSet: {
      th: 'ยังไม่ได้ตั้งค่า {name} (ผู้ให้บริการ embedding "{provider}" ต้องใช้ค่านี้ โมเดลแชตมักไม่ใช่โมเดล embedding)',
      en: '{name} is not set (the embed provider "{provider}" requires it; the chat model is usually not an embedding model)',
    },
    httpStatus: { th: '{label} ตอบกลับด้วย HTTP {status} {statusText}', en: '{label} answered HTTP {status} {statusText}' },
    // backend/src/services/rimpl-client.js probeRimplProvider() and lib/db-helpers.js publicDbMessage()
    probeReturned: { th: 'การตรวจสอบผู้ให้บริการของ RIMPL ตอบกลับด้วย HTTP {status}', en: 'the RIMPL provider probe returned HTTP {status}' },
    internalError: { th: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์', en: 'Internal server error' },
  },
  // What a page shows for a sentence this file does not hold: never the sentence as sent.
  fallback: {
    retention: { th: 'ยังไม่มีคำอธิบายสำหรับตารางนี้', en: 'No explanation is recorded for this table yet.' },
    sentence: { th: 'เซิร์ฟเวอร์ส่งคำอธิบายที่หน้านี้ยังไม่มีคำแปล', en: 'The server sent an explanation this page has no wording for yet.' },
    // The label in front of an exception's own text (a library's or a provider's), which is shown as sent.
    diagnostic: { th: 'ข้อผิดพลาดที่ระบบรายงาน:', en: 'Error reported by the system:' },
  },
} as const satisfies MsgGroup;
