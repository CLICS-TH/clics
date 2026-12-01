// The auditor's scoring work: the queue, the blind scoring page with its reveal pane, the PIS-7 scorer, the
// radar, the transcript, the consistency chip and the AI discussion. The rubric's own wording is not here: it
// is data in lib/pis7-rubric.ts and its renderers pick a language.
import type { MsgGroup } from '../types';

export const auditor = {
  loading: { th: 'กำลังโหลด…', en: 'Loading…' },

  queue: {
    eyebrow: { th: 'Auditor · Scoring Queue', en: 'Auditor · Scoring Queue' },
    title: { th: 'คิวการประเมิน', en: 'Scoring queue' },
    subtitle: { th: 'Blind PIS-7 scoring — เลือก PLE เพื่อให้คะแนน (คะแนน AI ถูกซ่อนไว้)', en: 'Blind PIS-7 scoring: pick a PLE to score. The AI score stays hidden.' },
    boothTitle: { th: 'กรณีศึกษาจากบูธ →', en: 'Booth case studies →' },
    boothBody: { th: 'ฝึกให้คะแนน ไม่นับในงานวิจัยนำร่อง', en: 'Practice scoring, not counted in the pilot.' },
    // The page draws {n} in bold: it splits this line at the placeholder.
    remaining: { th: 'เหลือ {n} รอประเมิน', en: '{n} to score' },
    allScored: { th: 'ประเมินครบแล้ว', en: 'all scored' },
    filterPlaceholder: { th: 'ค้นหา…', en: 'Filter…' },
    filterAria: { th: 'ค้นหาในคิว', en: 'Filter the queue' },
    loadFailedTitle: { th: 'โหลดคิวไม่สำเร็จ', en: 'Could not load the queue.' },
    loadFailedBody: {
      th: 'ติดต่อเซิร์ฟเวอร์ไม่ได้ ลองอีกครั้ง หากยังไม่สำเร็จให้แจ้งผู้ดูแลระบบ',
      en: 'The server could not be reached. Try again, and tell your administrator if it keeps failing.',
    },
    empty: { th: 'ยังไม่มี PLE ที่ได้รับมอบหมาย', en: 'No PLEs assigned yet.' },
    noMatch: { th: 'ไม่พบรายการที่ตรงกับคำค้น', en: 'No items match the filter.' },
    openAria: { th: 'เปิด PLE วันที่ {date}', en: 'Open the PLE of {date}' },
    rowTitle: { th: 'PLE — {date}', en: 'PLE — {date}' },
    rowMeta: { th: '{turns} รอบ · {tokens} tokens', en: '{turns} turns · {tokens} tokens' },
    scored: { th: 'ให้คะแนนแล้ว', en: 'Scored' },
    toScore: { th: 'รอประเมิน', en: 'To score' },
  },

  score: {
    eyebrow: { th: 'Auditor · Blind Scoring', en: 'Auditor · Blind Scoring' },
    title: { th: 'ประเมิน PLE', en: 'Score a PLE' },
    subtitle: {
      th: 'ให้คะแนนบทสนทนาตาม PIS-7 คะแนน AI จะซ่อนไว้จนกว่าคุณจะส่งคะแนน',
      en: "Score the transcript on PIS-7 — the AI's score stays hidden until you submit",
    },
    back: { th: '← กลับ', en: '← Back' },
    backToQueue: { th: '← กลับไปที่คิว', en: '← Back to queue' },
    loadError: { th: 'โหลดข้อมูลไม่สำเร็จ', en: 'Could not load this session.' },
    notFoundTitle: { th: 'ไม่พบเซสชันนี้ หรือคุณไม่ได้รับมอบหมายให้ตรวจ', en: 'This session could not be found, or it is not assigned to you.' },
    outageTitle: { th: 'การแสดงบทสนทนาขัดข้องชั่วคราว', en: 'The transcript is temporarily unavailable' },
    // The page keeps outageSoon on one line (at 320px the Thai phrase otherwise breaks inside a word).
    outageBody: {
      th: 'ระบบปกปิดข้อมูลที่ระบุตัวบุคคลขัดข้องชั่วคราว จึงงดแสดงบทสนทนาไว้ก่อน ไม่มีข้อมูลใดสูญหาย งานที่ได้รับมอบหมายและคะแนนที่ส่งแล้วยังอยู่ครบ กรุณาลองใหม่อีกครั้งใน',
      en: 'The service that masks identifying details is briefly unavailable, so the transcript is held back rather than shown unmasked. Nothing was lost — your assignment and any score you submitted are kept. Please try again',
    },
    outageSoon: { th: 'อีกสักครู่', en: 'in a moment.' },
    failedTitle: { th: 'โหลดเซสชันนี้ไม่สำเร็จ', en: 'Could not load this session' },
    failedBody: { th: 'ไม่มีข้อมูลใดสูญหาย กรุณาลองใหม่อีกครั้ง', en: 'Nothing was lost. Please try again.' },
    failedDetail: { th: 'รายละเอียด:', en: 'Detail:' },
    scoringTitle: { th: 'การให้คะแนน PIS-7', en: 'PIS-7 scoring' },
    scoringHint: {
      th: 'แตะระดับ 0–5 ของแต่ละหมวด — ใช้คำอธิบายระดับเป็นเกณฑ์ร่วม',
      en: 'Tap a 0–5 level per domain; the descriptors are the shared scale.',
    },
    total: { th: 'คะแนนรวม', en: 'Total' },
    notesAria: { th: 'หมายเหตุ', en: 'Notes' },
    notesPlaceholder: { th: 'หมายเหตุ (ถ้ามี)', en: 'Notes (optional)' },
    attestLegend: { th: 'ยืนยันก่อนส่ง', en: 'Confirm before submitting' },
    saving: { th: 'กำลังบันทึก…', en: 'Saving…' },
    needAllDomains: { th: 'ให้คะแนนให้ครบทุกหมวด', en: 'Score all 7 domains' },
    needAttest: { th: 'ยืนยันให้ครบทุกข้อ', en: 'Confirm every item above' },
    submit: { th: 'ส่งคะแนน', en: 'Submit score' },
    submitted: { th: 'บันทึกแล้ว', en: 'Submitted' },
    reportLink: { th: 'พบข้อมูลที่อาจระบุตัวบุคคล — หยุดและแจ้งผู้วิจัย', en: 'Report a suspected identifier instead of scoring' },
    concernLabel: { th: 'ระบุตำแหน่งและลักษณะของข้อมูล', en: 'Where in the transcript, and what kind' },
    concernPlaceholder: { th: 'เช่น เทิร์นที่ 3 ระบุชื่อโรงพยาบาลและวันที่', en: 'e.g. turn 3 names a hospital and a date' },
    concernNote: {
      th: 'เซสชันนี้จะถูกกักไว้เพื่อตรวจสอบและออกจากคิวของคุณ ไม่มีการบันทึกคะแนน',
      en: 'The session is quarantined for review and leaves your queue. No score is recorded.',
    },
    sendReport: { th: 'ส่งรายงาน', en: 'Send report' },
    revealLockedTitle: { th: 'ปิดการเผยคะแนนไว้ระหว่างรอบสอบเทียบ', en: 'AI reveal locked for this round' },
    revealLockedBody: {
      th: 'คะแนนของคุณถูกบันทึกเรียบร้อยแล้ว ระหว่างรอบสอบเทียบระบบจะยังไม่แสดงคะแนน AI ค่าเฉลี่ยของผู้ตรวจท่านอื่น และการสนทนากับ AI เพื่อให้การให้คะแนน PLE ถัดไปเป็นอิสระจากกัน ผู้ประสานงานจะเปิดให้ดูเมื่อทุกท่านให้คะแนนครบแล้ว',
      en: 'Your score is saved. For the duration of this calibration round the AI score, the auditor average and the AI discussion stay hidden so that each session is scored independently of the last. The coordinator opens them once every rater has finished.',
    },
    revealedAfter: { th: 'เปิดเผยหลังส่งคะแนน', en: 'Revealed after you submit' },
    yours: { th: 'คะแนนของคุณ: {score}', en: 'Yours: {score}' },
    vsAiTitle: { th: 'เทียบกับ AI รายหมวด PIS-7', en: 'PIS-7 by domain — vs AI' },
    vsOtherTitle: { th: 'เทียบกับผู้ประเมินอีกคน', en: 'vs the other auditor' },
    vsPeersTitle: { th: 'เทียบกับค่าเฉลี่ยผู้ประเมินคนอื่น', en: 'vs Other auditors' },
    otherSeries: { th: 'อีกคน', en: 'Other' },
    refOther: { th: 'ผู้ประเมินอีกคน', en: 'the other auditor' },
    refPeers: { th: 'ค่าเฉลี่ยผู้ประเมิน', en: 'the auditor average' },
  },

  // Toasts and the confirm dialog of the scoring page, made at event time.
  scoreToast: {
    needAllDomains: { th: 'กรุณาให้คะแนนครบทุกหมวดก่อนส่ง', en: 'Score every domain before submitting.' },
    zeroTitle: { th: 'ให้ 0 ทุกหมวด?', en: 'Score 0 for every domain?' },
    zeroBody: { th: 'คะแนนรวมจะเป็น 0/100 และแก้ไขไม่ได้ภายหลัง', en: 'The total will be 0/100 and cannot be changed.' },
    alreadyScored: { th: 'คุณให้คะแนนเซสชันนี้ไปแล้ว', en: 'You have already scored this session.' },
    submitFailed: { th: 'ส่งไม่สำเร็จ: {error}', en: 'Submit failed: {error}' },
    failed: { th: 'เกิดข้อผิดพลาด กรุณาลองใหม่', en: 'Something went wrong. Please try again.' },
    reportFailed: { th: 'ส่งรายงานไม่สำเร็จ: {error}', en: 'Report failed: {error}' },
    reported: { th: 'ส่งรายงานแล้ว เซสชันถูกกักไว้เพื่อตรวจสอบ', en: 'Reported. The session is quarantined for review.' },
    consentFailed: { th: 'บันทึกความยินยอมไม่สำเร็จ', en: 'Could not record consent.' },
  },

  // The one-time confidentiality and conflict-of-interest consent (Appendix 04/15). Protected wording: each
  // side is the line that already existed in that language.
  consent: {
    title: { th: 'ความยินยอมผู้เชี่ยวชาญประเมิน', en: 'Expert Auditor Consent' },
    intro: {
      th: 'ก่อนให้คะแนน กรุณายืนยันข้อตกลงด้านความลับและผลประโยชน์ทับซ้อน (Appendix 04/15)',
      en: 'Before scoring, confirm the confidentiality + COI terms.',
    },
    confidentiality: {
      th: 'รักษาความลับของ transcript คะแนน และข้อมูลวิจัย ไม่บันทึก/ดาวน์โหลด/ส่งต่อ',
      en: 'I will keep transcripts, scores, and research data confidential — no screenshots, downloads, or sharing.',
    },
    calibration: {
      th: 'เข้าใจ rubric/behavioral anchors และจะประเมินตามเกณฑ์มาตรฐานเดียวกัน',
      en: 'I understand the PIS-7 rubric/anchors and will score by the calibrated standard.',
    },
    coiNone: {
      th: 'ไม่มีผลประโยชน์ทับซ้อนกับผู้เข้าร่วมวิจัยรายนี้ และจะแจ้งทันทีหากพบภายหลัง',
      en: 'I have no conflict of interest with this participant and will report any that arises.',
    },
    submit: { th: 'ยินยอมและส่งคะแนน', en: 'Consent & submit' },
  },

  scorer: {
    notScored: { th: 'ยังไม่ให้คะแนน', en: 'Not scored' },
    commentExpected: { th: 'ควรบันทึกเหตุผลสำหรับคะแนนนี้', en: 'A comment is expected at this level.' },
    anchorClarity: { th: 'ความชัดเจนของ anchor', en: 'Anchor clarity' },
    anchorGroupAria: { th: 'ความชัดเจนของ anchor หมวด {domain}', en: 'Anchor clarity for {domain}' },
    anchorOptionAria: { th: '{domain} anchor {clarity}', en: '{domain} anchor {clarity}' },
  },
  // The three anchor-clarity answers (components/DomainScorer.tsx ANCHOR_CLARITY carries the values).
  clarity: {
    clear: { th: 'ชัด', en: 'Clear' },
    moderate: { th: 'ปานกลาง', en: 'Moderate' },
    ambiguous: { th: 'ยาก/ก้ำกึ่ง', en: 'Ambiguous' },
  },

  radar: {
    you: { th: 'คุณ', en: 'You' },
    average: { th: 'ค่าเฉลี่ย', en: 'Avg' },
    tooltip: { th: 'คุณ: {you} · {name}: {cmp}', en: 'You: {you} · {name}: {cmp}' },
  },

  transcript: {
    reflection: { th: 'การสะท้อนคิดของแพทย์', en: 'Physician reflection' },
  },

  markdown: {
    table: { th: 'ตาราง', en: 'Table' },
    code: { th: 'โค้ด', en: 'Code' },
  },

  // Repeat-scoring metadata beside the AI score. {rule} is a chipRule entry, or the stored rule name as it is.
  chip: {
    scored: { th: 'ให้คะแนน {calls} ครั้ง', en: 'scored {calls}×' },
    scoredRule: { th: 'ให้คะแนน {calls} ครั้ง · {rule}', en: 'scored {calls}× · {rule}' },
    title: {
      th: 'ให้คะแนนซ้ำเพื่อความสอดคล้อง — แสดงเท่านั้น ไม่ใช้คำนวณ',
      en: 'Repeat-scored for consistency — display only, not used in any calculation',
    },
    titleDelta: {
      th: 'ให้คะแนนซ้ำเพื่อความสอดคล้อง · max Δ {delta} — แสดงเท่านั้น ไม่ใช้คำนวณ',
      en: 'Repeat-scored for consistency · max Δ {delta} — display only, not used in any calculation',
    },
  },
  // Keyed by the rule name RIMPL records (rimpl/src/lib/consistency-config.js RULES). English keeps the name.
  chipRule: {
    single: { th: 'ครั้งเดียว', en: 'single' },
    'first-of-agreeing-pair': { th: 'ใช้ผลครั้งแรกเมื่อสองครั้งตรงกัน', en: 'first-of-agreeing-pair' },
    'median-of-3': { th: 'ค่ามัธยฐานของ 3 ครั้ง', en: 'median-of-3' },
  },

  chat: {
    title: { th: 'พูดคุยกับ AI เกี่ยวกับผลการประเมิน', en: 'Discuss this evaluation with AI' },
    loadFailed: { th: 'โหลดการสนทนาก่อนหน้าไม่สำเร็จ', en: 'Could not load the earlier discussion.' },
    emptyHint: {
      th: 'ถามได้ เช่น “ทำไม AI ให้คะแนนหมวด Critical Appraisal สูงกว่าฉัน?”',
      en: 'Ask e.g. “Why did the AI score Critical Appraisal higher than I did?”',
    },
    thinking: { th: 'กำลังคิด…', en: 'Thinking…' },
    boxAria: { th: 'คำถามถึง AI', en: 'Your question for the AI' },
    boxPlaceholder: { th: 'พิมพ์คำถาม…', en: 'Type your question…' },
    send: { th: 'ส่ง', en: 'Send' },
    copy: { th: 'คัดลอก', en: 'Copy' },
    copied: { th: 'คัดลอกแล้ว', en: 'Copied' },
    copyFailed: { th: 'คัดลอกไม่สำเร็จ', en: 'Copy failed' },
    timeout: {
      th: 'ใช้เวลานานเกินไป คำถามของคุณอาจถูกบันทึกไว้แล้ว รีเฟรชหน้าเพื่อดูการสนทนาล่าสุดก่อนส่งซ้ำ',
      en: 'This is taking too long. Your question may already have been saved — reload the page to see the latest discussion before sending again.',
    },
    sendFailed: { th: 'ส่งไม่สำเร็จ กรุณาลองใหม่', en: 'Could not send. Please try again.' },
    budgetExceeded: { th: 'ใช้โควตา AI ครบแล้ว — ติดต่อผู้ดูแลระบบ', en: 'AI allowance used up — contact an administrator.' },
  },
} as const satisfies MsgGroup;
