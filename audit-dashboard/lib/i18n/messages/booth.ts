// The dashboard's staff views of Booth Mode: /admin/booth (BoothCard, BoothLeaderboard, BoothFeedback) and the
// auditor's booth case studies (/auditor/booth, /auditor/booth/[id]). The kiosk itself lives in physician-ui.
import type { MsgGroup } from '../types';

export const booth = {
  loading: { th: 'กำลังโหลด…', en: 'Loading…' },
  saving: { th: 'กำลังบันทึก…', en: 'Saving…' },
  exporting: { th: 'กำลังส่งออก…', en: 'Exporting…' },

  // A participant as the kiosk names them (physician-ui/public/js/booth-copy.js tagText). `head` and `tail` are
  // the two pieces a line may break between: the number never leaves its word.
  tag: {
    head: { th: 'หมายเลข', en: 'Participant' },
    tail: { th: 'ผู้เข้าร่วม {n}', en: '#{n}' },
  },

  // /auditor/booth: the queue of plays to study.
  queue: {
    eyebrow: { th: 'Auditor · Booth case studies', en: 'Auditor · Booth case studies' },
    title: { th: 'กรณีศึกษาจากบูธ', en: 'Booth case studies' },
    subtitle: {
      th: 'ฝึกให้คะแนน ไม่นับในงานวิจัยนำร่อง ให้คะแนนโดยยังไม่เห็นคะแนนสาธิต แล้วจึงเทียบกัน',
      en: 'Practice scoring, not counted in the pilot. Score blind, then compare with the demo score.',
    },
    back: { th: '← คิว', en: '← Queue' },
    loadFailed: { th: 'โหลดกรณีศึกษาไม่สำเร็จ', en: 'Could not load the case studies.' },
    empty: { th: 'ยังไม่มีกรณีศึกษาจากบูธ', en: 'No booth case studies yet.' },
    plays: { th: '{n} การเล่น', en: '{n} plays' },
    playsOne: { th: '{n} การเล่น', en: '{n} play' },
    pageOf: { th: 'หน้า {page} จาก {pages}', en: 'Page {page} of {pages}' },
    playedOn: { th: 'เล่นเมื่อ {date}', en: 'Played {date}' },
    scored: { th: 'ให้คะแนนแล้ว', en: 'Scored' },
    toScore: { th: 'รอประเมิน', en: 'To score' },
    pages: { th: 'หน้า', en: 'Pages' },
    previousPage: { th: 'หน้าที่แล้ว', en: 'Previous page' },
    nextPage: { th: 'หน้าถัดไป', en: 'Next page' },
  },

  // /auditor/booth/[id]: one play, scored blind, then compared with the demo score.
  study: {
    eyebrow: { th: 'Auditor · Booth case study', en: 'Auditor · Booth case study' },
    title: { th: 'ประเมินกรณีศึกษาจากบูธ', en: 'Score a booth case study' },
    subtitle: {
      th: 'ฝึกให้คะแนน ไม่นับในงานวิจัยนำร่อง คะแนนสาธิตจะแสดงหลังส่งคะแนน',
      en: 'Practice scoring, not counted in the pilot. The demo score stays hidden until you submit.',
    },
    back: { th: '← กลับ', en: '← Back' },
    loadFailedShort: { th: 'โหลดไม่สำเร็จ', en: 'Could not load.' },
    loadFailed: { th: 'โหลดกรณีศึกษาไม่สำเร็จ', en: 'Could not load this case study.' },
    notFound: { th: 'ไม่พบกรณีศึกษานี้', en: 'This case study could not be found.' },
    detail: { th: 'รายละเอียด:', en: 'Detail:' },
    alreadyScored: { th: 'คุณให้คะแนนกรณีนี้ไปแล้ว', en: 'You have already scored this case.' },
    submitFailed: { th: 'ส่งไม่สำเร็จ', en: 'Could not submit.' },
    scoringHeading: { th: 'การให้คะแนน PIS-7', en: 'PIS-7 scoring' },
    tapHint: { th: 'แตะระดับ 0–5 ของแต่ละหมวด', en: 'Tap a 0–5 level per domain.' },
    total: { th: 'คะแนนรวม', en: 'Total' },
    submitted: { th: 'บันทึกแล้ว', en: 'Submitted' },
    scoreAll: { th: 'ให้คะแนนให้ครบทุกหมวด', en: 'Score all 7 domains' },
    submit: { th: 'ส่งคะแนน', en: 'Submit score' },
    compareHeading: { th: 'เทียบกับคะแนนสาธิต รายหมวด PIS-7', en: 'PIS-7 by domain, vs the demo score' },
    totalsLine: {
      th: 'คะแนนรวม: คุณ {you} · คะแนนสาธิต {demo} · ต่างกัน {diff}',
      en: 'Total: You {you} · Demo score {demo} · Difference {diff}',
    },
    demoLabel: { th: 'คะแนนสาธิต', en: 'Demo score' },
    // Who the reader is compared with, inside the PIS-7 conclusion sentence (common.pis7).
    demoRef: { th: 'คะแนนสาธิต', en: 'the demo score' },
  },

  // /admin/booth: the page around the three sections.
  admin: {
    eyebrow: { th: 'Superadmin · Booth Mode', en: 'Superadmin · Booth Mode' },
    subtitle: {
      th: 'เปิดปิดบูธ ตั้งเวลา เลือกเคส และดูกระดานคะแนนของทุกการเล่น',
      en: 'Switch the booth, set its window and cases, and follow every scored play.',
    },
    exportJson: { th: 'Export ข้อมูลบูท (JSON)', en: 'Export booth data (JSON)' },
    internalOnly: { th: 'ใช้ภายในเท่านั้น', en: 'Internal use only' },
  },

  // BoothCard: the event's switch, window, ceiling, totals, audits and case pool.
  card: {
    heading: { th: 'การตั้งค่างาน', en: 'Event settings' },
    loadFailed: { th: 'โหลดไม่สำเร็จ', en: 'Could not load the booth settings.' },
    saveFailed: { th: 'บันทึกไม่สำเร็จ การตั้งค่าไม่เปลี่ยนแปลง', en: 'Could not save. The setting was not changed.' },
    ceilingRange: { th: 'เพดานต้องมากกว่า 0 และไม่เกิน ${max}', en: 'The ceiling must be above 0 and at most ${max}.' },
    clearWindow: { th: 'ปิดสวิตช์ก่อนล้างช่วงเวลา', en: 'Switch the booth off before clearing its window.' },
    closesAfterOpens: { th: 'เวลาปิดต้องอยู่หลังเวลาเปิด', en: 'Closes-at must be after opens-at.' },
    switchLabel: { th: 'เปิดบูธ', en: 'Booth event switch' },
    switchHint: {
      th: 'ตู้เกมรับผู้เล่นเฉพาะเมื่อเปิดสวิตช์และอยู่ในช่วงเวลาเท่านั้น',
      en: 'The kiosk takes plays only while this is on and inside the window.',
    },
    opensAt: { th: 'เวลาเปิด', en: 'Opens at' },
    closesAt: { th: 'เวลาปิด', en: 'Closes at' },
    ceiling: { th: 'เพดานต่อการเล่น ($)', en: 'Per-play ceiling ($)' },
    timeHint: { th: 'เวลาประเทศไทย (UTC+07:00)', en: 'Bangkok time, saved with an explicit +07:00 offset.' },
    save: { th: 'บันทึก', en: 'Save' },
    totals: { th: 'ยอดรวมของบูธ', en: 'Booth totals' },
    plays: { th: 'การเล่น', en: 'Plays' },
    scored: { th: 'ให้คะแนนแล้ว', en: 'Scored' },
    spend: { th: 'ค่าใช้จ่าย AI', en: 'Spend' },
    audits: { th: 'ผลประเมินกรณีศึกษา', en: 'Booth audits' },
    auditsHeading: { th: 'ผลประเมินกรณีศึกษา (ทุกงาน)', en: 'Case-study audits (all events)' },
    auditCounts: {
      th: '{audits} ผลประเมิน · {auditors} ผู้ประเมิน · {plays} การเล่น',
      en: '{audits} audits · {auditors} auditors · {plays} plays',
    },
    noAudits: { th: 'ยังไม่มีผลประเมิน', en: 'No audits yet.' },
    gapNote: {
      th: 'ค่าเฉลี่ยผู้ประเมินลบคะแนนในตาราง บวก = ผู้ประเมินให้สูงกว่าตาราง',
      en: "Mean auditor score minus the table's; + means auditors score above the table.",
    },
    casePool: { th: 'ชุดเคสที่ผ่านการรับรอง', en: 'Case pool' },
    casePoolHint: {
      th: 'ปิดเคสแล้วจะไม่ถูกสุ่มหรือเริ่มเล่นใหม่ ส่วนเกมที่กำลังเล่นอยู่จะเล่นต่อจนจบ',
      en: 'Switching a case off stops new draws only; a play already running finishes.',
    },
    noCase: { th: 'ยังไม่มีเคสที่ผ่านการรับรอง', en: 'No admitted case.' },
    admitted: { th: 'รับรองเมื่อ', en: 'Admitted' },
    casePlays: { th: 'เล่นแล้ว', en: 'Plays' },
    caseSwitch: { th: 'สวิตช์เคส {id}', en: 'Case {id} switch' },
  },
  // BoothState, as the server computes it.
  state: {
    open: { th: 'เปิดรับผู้เล่น', en: 'Open' },
    off: { th: 'ปิดอยู่', en: 'Off' },
    not_yet: { th: 'ยังไม่ถึงเวลาเปิด', en: 'Not open yet' },
    ended: { th: 'หมดเวลาแล้ว', en: 'Ended' },
    misconfigured: { th: 'ตั้งค่าไม่ครบ', en: 'Misconfigured' },
  },

  // BoothLeaderboard.
  board: {
    heading: { th: 'กระดานคะแนน', en: 'Leaderboard' },
    updated: { th: 'อัปเดต {time} น.', en: 'Updated {time}' },
    loading: { th: 'กำลังโหลดกระดานคะแนน…', en: 'Loading the leaderboard…' },
    loadFailed: { th: 'โหลดกระดานคะแนนไม่สำเร็จ', en: 'Could not load the leaderboard.' },
    refreshFailed: {
      th: 'รีเฟรชไม่สำเร็จ กระดานด้านล่างเป็นข้อมูลรอบก่อน',
      en: 'Could not refresh. The board below is the last one that loaded.',
    },
    viewAria: { th: 'มุมมองกระดานคะแนน', en: 'Leaderboard view' },
    viewOverall: { th: 'รวมทุกเคส', en: 'Overall' },
    viewDay: { th: 'รายวัน', en: 'By day' },
    viewCase: { th: 'รายเคส', en: 'By case' },
    rows: { th: '{n} แถว', en: '{n} rows' },
    rowsOne: { th: '{n} แถว', en: '{n} row' },
    raw: { th: 'ดิบ', en: 'raw' },
    rank: { th: 'อันดับ', en: 'Rank' },
    participant: { th: 'ผู้เข้าร่วม', en: 'Participant' },
    scoreRaw: { th: 'คะแนน (ดิบ)', en: 'Score (raw)' },
    caseColumn: { th: 'เคส', en: 'Case' },
    scoredAt: { th: 'เวลาที่ได้คะแนน', en: 'Scored' },
    pickCase: { th: 'เลือกเคส', en: 'Choose a case' },
    retiredCase: { th: 'เคสที่ถอดออกจากชุดแล้ว', en: 'Retired case' },
    pickDay: { th: 'เลือกวัน', en: 'Choose a day' },
    dayToday: { th: '{day} · วันนี้', en: '{day} · Today' },
    overallLabel: { th: 'กระดานคะแนนรวม', en: 'Overall leaderboard' },
    dayLabel: { th: 'กระดานคะแนน {day}', en: 'Leaderboard for {day}' },
    caseLabel: { th: 'กระดานคะแนนเคส {id}', en: 'Leaderboard for {id}' },
    noScored: { th: 'ยังไม่มีการเล่นที่ได้คะแนน', en: 'No scored play yet.' },
    noScoredDay: { th: 'วันนี้ยังไม่มีการเล่นที่ได้คะแนน', en: 'No scored play on this day yet.' },
    noScoredCase: { th: 'เคสนี้ยังไม่มีการเล่นที่ได้คะแนน', en: 'No scored play in this case yet.' },
    noCases: { th: 'งานนี้ยังไม่มีเคส', en: 'This event has no cases.' },
  },

  // BoothFeedback: the section around the distributions.
  feedback: {
    heading: { th: 'ความเห็นผู้เล่น', en: 'Player feedback' },
    exportJson: { th: 'Export แบบประเมิน (JSON)', en: 'Export feedback (JSON)' },
    loading: { th: 'กำลังโหลดแบบประเมิน…', en: 'Loading the feedback…' },
    loadFailed: { th: 'โหลดแบบประเมินไม่สำเร็จ', en: 'Could not load the feedback.' },
    empty: { th: 'ยังไม่มีแบบประเมิน', en: 'No feedback yet.' },
    anonymous: {
      th: 'ไม่ระบุตัวตน ไม่มีเวลาหรือหมายเลขผู้เข้าร่วม',
      en: 'Anonymous: no time of play and no participant number.',
    },
    responses: { th: 'จำนวนแบบประเมิน', en: 'Responses' },
    caseFilter: { th: 'เลือกเคส', en: 'Case' },
    caseFilterAria: { th: 'กรองตามเคส', en: 'Filter by case' },
    allCases: { th: 'ทุกเคส', en: 'All cases' },
    noCase: { th: 'ไม่ระบุเคส', en: 'No case' },
    perDate: { th: 'จำนวนต่อวัน', en: 'Per date' },
    mean: { th: 'ค่าเฉลี่ย', en: 'mean' },
    withheldCount: { th: 'ความเห็นที่ถูกซ่อน', en: 'Withheld comments' },
    comments: { th: 'ความเห็น', en: 'Comments' },
    noComments: { th: 'ยังไม่มีความเห็น', en: 'No comments.' },
    withheld: { th: 'ถูกซ่อน ระบบตรวจพบว่าควรให้ผู้ดูแลตรวจก่อน', en: 'Withheld: flagged for review' },
  },
  // The form's own wording. These five groups mirror FEEDBACK_COPY in
  // physician-ui/public/js/booth-feedback-copy.js (the dashboard cannot import from it): keep them as written there.
  question: {
    role: { th: 'คุณคือ', en: 'You are' },
    mood: { th: 'ระหว่างเล่น คุณรู้สึกอย่างไร', en: 'How did you feel while playing?' },
    felt_like: { th: 'เล่นแล้วรู้สึกเหมือน…', en: 'It felt like…' },
    easy: { th: 'เล่นง่าย เข้าใจได้ทันที', en: 'Easy to play' },
    real: { th: 'เคสสมจริง เหมือนเจอในงานจริง', en: 'The case felt real' },
    fair: { th: 'คะแนนและคำอธิบายสมเหตุสมผล', en: 'The score and feedback were fair' },
    use: { th: 'อยากใช้ CLICS เก็บหน่วยกิต CME แทนการนั่งฟังบรรยาย', en: "I'd use CLICS for CME credit instead of lectures" },
  },
  role: {
    physician: { th: 'แพทย์', en: 'Physician' },
    resident: { th: 'แพทย์ประจำบ้าน', en: 'Resident' },
    student: { th: 'นักศึกษาแพทย์', en: 'Medical student' },
    other: { th: 'อื่น ๆ', en: 'Other' },
  },
  mood: {
    stressed: { th: 'เครียด', en: 'Stressed' },
    confused: { th: 'งง', en: 'Confused' },
    neutral: { th: 'เฉย ๆ', en: 'Neutral' },
    enjoyed: { th: 'สนุก', en: 'Enjoyed it' },
    excited: { th: 'ตื่นเต้น', en: 'Excited' },
  },
  feltLike: {
    exam: { th: 'ทำข้อสอบ', en: 'Taking an exam' },
    real_patient: { th: 'วินิจฉัยคนไข้จริง', en: 'Diagnosing a real patient' },
    ward_round: { th: 'ราวด์วอร์ดกับอาจารย์', en: 'A ward round with a teacher' },
    game: { th: 'เล่นเกม', en: 'Playing a game' },
    textbook: { th: 'อ่านตำรา', en: 'Reading a textbook' },
    other: { th: 'อย่างอื่น', en: 'Something else' },
  },
  // The labels under a 1-5 slider, value 1 first.
  scale: {
    s1: { th: 'น้อยมาก', en: 'Very little' },
    s2: { th: 'น้อย', en: 'Little' },
    s3: { th: 'ปานกลาง', en: 'Moderate' },
    s4: { th: 'มาก', en: 'Much' },
    s5: { th: 'มากที่สุด', en: 'Very much' },
  },
} as const satisfies MsgGroup;
