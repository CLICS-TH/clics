# Physician test script: five tasks, five minutes, no moderator

A short check, done alone, of whether a physician who already uses ChatGPT, Claude or Gemini can use the
CLICS Portal without relearning it (spec #545). The participant reads this page and works through it on their
own; nobody watches or helps. Send the participant the Thai part. The English part is the same script, for
staff and for an English-reading participant.

**Before sending it:** give the participant a test account that has consent recorded, identity confirmed, at
least one ended PLE and AI budget left, so that no task stops on a refusal. Use a test account, never a real
participant's. The answers hold no patient data: if a participant types a real patient's details, delete the
PLE.

Timing: about two minutes for task 1, which waits for one AI reply, and about 45 seconds for each of the
others: five minutes in all. If a task takes more than two minutes, the participant skips it and says so in the answer; a skipped task is a finding, not a failure of the participant.

---

## ภาษาไทย

ขอบคุณที่ช่วยทดสอบ ใช้เวลาประมาณ 5 นาที ทำคนเดียวได้เลย ไม่มีผู้ช่วย

เราอยากรู้ว่าคนที่เคยใช้ ChatGPT, Claude หรือ Gemini ใช้ CLICS ได้เลยหรือต้องเรียนรู้ใหม่ ไม่มีคำตอบถูกหรือผิด
เรากำลังทดสอบระบบ ไม่ได้ทดสอบคุณ ถ้างานไหนใช้เวลาเกิน 2 นาที ให้ข้ามไปได้เลย แล้วบอกในคำตอบว่าข้าม

**อย่าพิมพ์ข้อมูลผู้ป่วยจริง** ใช้เคสสมมติเท่านั้น

เข้าสู่ระบบด้วยบัญชีทดสอบที่ได้รับ แล้วทำงานตามลำดับนี้ หลังจบแต่ละงานให้ตอบคำถามหนึ่งข้อ

1. **เริ่มเคสใหม่** พิมพ์อาการสำคัญของเคสสมมติหนึ่งเคส (เช่น "ชาย 60 ปี ไข้และสับสน 1 วัน") แล้วเริ่มคุยกับ AI
   ถามคำถามหนึ่งข้อแล้วรอคำตอบ
   > งานนี้ต้องเรียนรู้อะไรใหม่ไหม ที่ไม่เหมือนโปรแกรมแชต AI ที่คุณเคยใช้ ถ้ามี คืออะไร
2. **หาเคสเก่า** เปิดเคสที่จบไปแล้วหนึ่งเคสจากรายการเคสของคุณ
   > งานนี้ต้องเรียนรู้อะไรใหม่ไหม ถ้ามี คืออะไร
3. **เปลี่ยนภาษา** เปลี่ยนหน้าจอเป็นภาษาอังกฤษ แล้วเปลี่ยนกลับเป็นภาษาไทย
   > งานนี้ต้องเรียนรู้อะไรใหม่ไหม ถ้ามี คืออะไร
4. **ให้คะแนนคำตอบ** กลับไปที่เคสที่เริ่มในข้อ 1 แล้วกดถูกใจหรือไม่ถูกใจที่คำตอบของ AI หนึ่งข้อ
   > งานนี้ต้องเรียนรู้อะไรใหม่ไหม ถ้ามี คืออะไร
5. **ออกจากระบบ**
   > งานนี้ต้องเรียนรู้อะไรใหม่ไหม ถ้ามี คืออะไร

สุดท้าย: ส่งคำตอบทั้ง 5 ข้อกลับมาตามช่องทางที่ได้รับแบบทดสอบนี้ บอกด้วยว่างานไหนข้าม

---

## English

Thank you for helping. This takes about five minutes and you do it on your own; nobody will help or watch.

We want to know whether someone who has used ChatGPT, Claude or Gemini can use CLICS straight away or has
to learn something new. There are no right or wrong answers: we are testing the system, not you. If a task
takes more than two minutes, skip it and say so in your answer.

**Do not type real patient details.** Use a made-up case only.

Sign in with the test account you were given, then do these tasks in order. After each task, answer one
question.

1. **Start a case.** Type the chief complaint of a made-up case (for example "60-year-old man, fever and
   confusion for one day") and start the conversation with the AI. Ask one question and wait for the reply.
   > Did you have to learn anything new for this, compared with the AI chat apps you have used? If so, what?
2. **Find an old case.** Open one of your ended cases from your list of cases.
   > Did you have to learn anything new for this? If so, what?
3. **Switch language.** Switch the screen to English, then back to Thai.
   > Did you have to learn anything new for this? If so, what?
4. **Rate a reply.** Go back to the case you started in task 1 and give one AI reply a thumbs up or a
   thumbs down.
   > Did you have to learn anything new for this? If so, what?
5. **Sign out.**
   > Did you have to learn anything new for this? If so, what?

Last: send your five answers back the way you received this script, and say which tasks you skipped.

---

## For staff: reading the answers

- A task "passes" when the participant finishes it inside two minutes and answers that nothing had to be
  learned. Anything named as learned is the finding: note the task, the words, and the convention checklist
  row it touches ([docs/convention-checklist.md](convention-checklist.md)).
- Tasks 3 and 4 need the language switch (#550) and the reply rating (#548, #547). Before those are live,
  send the script without them and say so in the results.
- Keep the answers out of GitHub issues and PRs if they could identify the participant.
