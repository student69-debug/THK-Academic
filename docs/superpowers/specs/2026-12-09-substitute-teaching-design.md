# จัดสอนแทน (substitute teaching) — design

Date: 9 Dec 2026 · Status: waiting for the owner's approval

## Intent

The owner showed another school's Apps Script app "ระบบจัดสอนแทนอัตโนมัติ (ASTMS)" and asked: "ออกแบบตามแอปตัวอย่างเลย ใส่ใน THK-Academic".
The owner did not say why; the builder assumes the goal of the sample app: when a teacher is on leave or away on duty, the academic office quickly finds a free teacher for each class, the substitute is told, and the school keeps a record and a report of who taught what.
Build our own version under THK's name and look. Do not copy ASTMS's name, screens or code.

## What the sample app does (read from its page, 9 Dec 2026)

- บันทึกการลา / ไปราชการ: teacher, type (ลาป่วย / ลากิจ / ไปราชการ / อื่นๆ), from–to date, reason → the classes of those days become "รอยืนยัน" substitute items.
- จัดการสอนแทน: per day; "จัดครูแทนอัตโนมัติ" or pick by hand from "รายชื่อครูเรียงตามความเหมาะสม".
  Score of a free teacher = 60 + max(0, 20 − 4 × classes that day) + 10 if same subject group + max(0, 10 − 2 × substitutions so far); a busy teacher scores 10.
  Tags: ครูว่างคาบนี้, ชั่วโมงสอนน้อย, กลุ่มสาระเดียวกัน, ยังไม่เคยสอนแทน, ลางาน/ไปราชการวันนี้, ติดสอนตามตารางคาบนี้, ติดสอนแทนรายการอื่นคาบนี้.
- สลับครูผู้สอนแทน / สลับคาบเรียน between two items of one day.
- Reports: ตารางสอนแทนประจำวัน, บันทึกข้อความ "สรุปรายงานการจัดสอนแทน" (details + per-teacher summary), ภาระงานสอนแทนรายบุคคล PDF (everyone or one teacher, date range).
- Settings: teachers, periods, timetable, Telegram bot.

## What THK-Academic already has

- Timetable 2/2569: tt_periods, tt_slots (class / room / day / period / subject / printed teacher name / place), tt_teachers (printed name → account, 182 of 245 confirmed).
- Bell + Web Push routed to THK-Academic devices (push_notify, url must start with an academic prefix).
- Admins = the acad_admin tick; print + PDF pattern from นิเทศห้องเรียน.

## Approaches

1. **Build it in THK-Academic on the existing timetable (chosen by the owner: "ใส่ใน THK-Academic").** No second copy of teachers / periods / timetable; substitutes are real accounts, so bell + push work.
2. Link to the Apps Script app as it is: no work, but its teachers / timetable are typed in again and nothing connects to our accounts.
3. Put it in Student Life: the timetable lives in THK-Academic, so this would split the data.

## Decisions (builder's calls, the owner may change)

- **Who arranges:** THK-Academic admins + a new tick "ผู้จัดสอนแทน" (own table ss_roles, set on the admins page). They record leave, assign, swap, print.
- **Who sees:** every staff member sees the day's substitute table (who teaches which class instead of whom — needed by students and teachers) without the leave type or reason; the leave type / reason only for arrangers and the teacher on leave. Each teacher has "สอนแทนของฉัน".
- **Teachers' own leave entry: not in round 1** (the sample has none; leave is the office's record).
- **Only confirmed timetable names count.** A leave is recorded for an account; its classes = tt_slots (kind class) of every printed name confirmed to that account, weekdays Mon–Fri in the date range, current app year / term. Candidates = accounts with a confirmed name. The 63 unconfirmed names are invisible (the screen says how many).
- **Subject group:** we have no department data. New optional field per teacher (ss_people.dept, typed by arrangers; a select of the 8 กลุ่มสาระ). Unknown = no +10.
- **Score:** the sample's formula, computed in the database (never trusted from the page). Count of substitutions = this term.
- **Swap:** "สลับครูแทน" between two assigned items of one day (both must stay free). "สลับคาบเรียน" of the sample is NOT built — it changes the class timetable, which our timetable does not allow; say so.
- **Status of an item:** waiting (รอจัด) → assigned (จัดแล้ว) | none (ไม่จัดครูแทน, e.g. study on their own; reason required) | cancelled (leave cancelled / shortened).
- **Telegram → bell + push.** When someone is assigned: push "จัดสอนแทน: คุณมีคาบสอนแทน" / "<date> คาบ n ม.x/y", url `#/sub/mine`, tag sub-assigned; removed / swapped away: tag sub-removed. Bell line "คาบสอนแทนวันนี้ n คาบ". The push routing regex gets `sub` added (migration replaces push_notify). Student Life main.js forwards `#/sub…` to THK-Academic like `#/sv…`.
- **Days:** leave from today − 7 to today + 60; Mon–Fri only; no holiday calendar (cancel items by hand).
- **No delete / bin:** cancel keeps history (same as polls / supervision). Exception to the bin rule on purpose.

## Screens (menu "จัดสอนแทน", #/sub)

- **วันนี้ / เลือกวัน (default for arrangers):** cards รอจัด / จัดแล้ว / ไม่จัดครูแทน / ครูลาวันนี้; table by period: คาบ · ห้อง · วิชา · ครูที่ลา · ครูสอนแทน (+ status). Buttons: บันทึกการลา, จัดอัตโนมัติทั้งวัน, per row จัดครูแทน (dialog = ranked list with score + tags, pick one) / เปลี่ยนครูแทน / ไม่จัดครูแทน, สลับครูแทน, พิมพ์ตารางสอนแทนประจำวัน.
- **การลา:** list (teacher, type, dates, items waiting / done), cancel or shorten a leave (items outside the new range cancelled, their substitutes told).
- **รายงาน:** date range → บันทึกข้อความ สรุปรายงานการจัดสอนแทน (1. details table, 2. per-teacher counts, signature lines) and ภาระงานสอนแทนรายบุคคล (everyone / one teacher), print + PDF (html2canvas + jsPDF, loaded on click, like supervision).
- **สอนแทนของฉัน (every teacher):** own upcoming + past items.
- **ตั้งค่า (admin):** ผู้จัดสอนแทน ticks, subject group per teacher.
- Every staff member without arranger rights sees the day table read-only + สอนแทนของฉัน.

## Database (one migration ss_substitute)

- ss_roles(user_id pk, by_name, at); ss_people(user_id pk, dept text ≤ 40, by_name, at).
- ss_leaves(id, user_id, kind sick|personal|duty|other, from_date, to_date, note ≤ 300, status active|cancelled, by_*, at).
- ss_subs(id, leave_id, day, period, grade, room, subject, place, orig_user, sub_user, status waiting|assigned|none|cancelled, note, by_*, at, log jsonb); unique (leave_id, day, period, grade, room).
- RLS on all, authenticated SELECT only, RESTRICTIVE is_staff, zz_readonly_guard on all four, no anon. ss_subs readable by all staff; ss_leaves note / kind via a view-less rule: leaves readable by arrangers + own; the day table gets the orig teacher's name from profiles through a definer RPC `ss_day(date)` (no leave type).
- RPCs (definer, search_path '', checks `private.ss_arranger()` = acad_admin or ss_roles): ss_leave_save, ss_leave_cancel, ss_candidates(sub_id), ss_assign(sub_id, user|null, none_note), ss_auto(date), ss_swap(a, b), ss_role_set, ss_dept_set, ss_day(date), ss_report(from, to). Score + availability in SQL.
- Index ss_subs(day), ss_subs(sub_user, day).

## Checks before shipping

Security section (behaviour rolled back; SQL Editor one-block version), advisors, node tests (score formula pure helper + no pop-ups + ?v=), crawl 375 / 768 / 1280, help_faq answers, both CLAUDE.md files.

## Not built (round 1)

Teacher self-service leave, holiday calendar, swapping periods, Telegram, partial-day leave (by period), substitute pay / hours certificates.
