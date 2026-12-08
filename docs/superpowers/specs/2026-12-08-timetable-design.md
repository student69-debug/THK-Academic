# ตารางสอน (class timetable) — short design

Approved by the owner 8 Dec 2026 ("ค" = both parts, then "อ่านจาก PDF อนุมัติตามนี้เลย").

## Why
The school's timetable PDF (term 2/2569, 144 classes, scanned) should link with Student Life:
1. **Subject teachers see the behaviour of the classes they teach** — Student Life already does this through
   `teacher_subjects` (via `private.my_taught_ids()`), but that table was empty.
2. **"What is this class studying now, where, with whom"** — on the student page, the leave-approval dialogs and the nurse room.

## Approaches considered
- A. Store the timetable as rows (class × day × period) + a name → account mapping the admin confirms. **Picked.**
- B. Fill only `teacher_subjects` (part 1) — no "now" lookup, loses rooms and times.
- C. Keep the PDF as a file — nothing can link to it.

## Design
- `tt_periods (year, term, period 0–11, starts, ends)`.
- `tt_slots (year, term, grade, room, day 1–5, period, kind homeroom|break|activity|class, subject, teacher (short name as printed), place)`.
- `tt_teachers (year, term, name, user_id, confirmed)` — one row per printed name; Claude pre-fills a suggestion when exactly one staff
  account's first name starts with the printed name; **only confirmed rows count**.
- Confirmed rows are copied into `teacher_subjects` (`subject_code = 'tt:<subject>'`) by `private.tt_sync`, so the existing
  behaviour scope works unchanged. Rows of other origin are never touched.
- Read: approved staff only (RLS + restrictive staff policy). Students / parents see nothing this round.
- Writes: only `tt_teacher_set` (admin). The PDF data was loaded once by Claude (data, not a migration: it has real names).
- Student Life shows "ตอนนี้: <subject> · ครู<name> · ห้อง <place>" from the class's slots at Bangkok time.
- THK-Academic: page "ตารางสอน" by class and by teacher; admin tab to confirm teacher names.

## Non-goals (this round)
Attendance, students / parents viewing, an import page for the next term, ม.5/25 and ม.6/24 (missing from the PDF), room 30.

## Builder's calls
Activities (ประชุมระดับ, ชุมนุม, ค้นคว้าอิสระ, เลือกเสรี, J/C, แผน) are `activity` with no teacher; a teacher printed with a
truncated name (e.g. 7 letters) is matched by prefix; the PDF's period-9 cells are kept.
