# THK-Academic — เว็บวิชาการ: บันทึกคะแนน + ส่งงานออนไลน์ (handoff notes)

Read this first. It records what the owner (the user) asked for and decided, and the rules this site shares with Student Life.
Started 8 Dec 2026. UI text is Thai; notes are English. **Nothing is built yet** — only this folder, this file and a clickable mockup.

## What it is

- A separate website for โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม: teachers keep **scores** of their classes and students **hand in work online**.
- Purpose (owner, 8 Dec 2026): **"ใช้ติดตามในห้องเรียน ทำแบบง่ายก่อน"** = classroom tracking, simple first. NOT official grading / ปพ. / grade reports.
- Round-1 mockup (8 Dec 2026, plans + weekly reports, role switch ครู / หัวหน้ากลุ่มสาระ / รองวิชาการ / ผอ., fake data, not connected): https://claude.ai/artifact/DQtKGGjuuw2dMYkM1Dgxiq · design doc docs/superpowers/specs/2026-12-08-academic-documents-design.md (waiting for approval).
- First mockup (scores + hand-in, before the scope changed): https://claude.ai/artifact/XpEzkS5etcLFEKo9mMUPUG — teacher view (my classes, score table with red "not handed in" cells, assignments) and student view (cards per subject, status per assignment, ส่งงาน button).

- Logo (owner, 8 Dec 2026, sent an "AcademicAffairs" logo: "ใช้โลโก้นี้"): img/favicon.png 64 / apple-touch-icon.png 180 / logo.png 256 = the emblem only (word mark cut off, white margin; sidebar circle), img/logo-full.png 400×307 = whole logo for a sign-in card later. Original not in the repo. Linked in index.html with ?v=20261208a.

## The owner's instructions and decisions (8 Dec 2026, in order)

1. "อยากทำเว็บ วิชาการ แต่จะไปใช้ อีกโฟรเดอร์หนึ่ง ได้ไหม" → yes, its own folder / repo.
2. "แบบที่ 1 ใช้ฐานข้อมูลเดียวกัน" → **the same Supabase database and the same accounts as Student Life** (like THK-Repair).
3. "บันทึกคะแนนนักเรียน และส่งงานออนไลน์" → the two features.
4. "ใช้ติดตามในห้องเรียน ทำแบบง่ายก่อน" → simple classroom tracking.
5. "นั้นผมขอดูเว็บก่อน" → the mockup above was made.
6. "สร้างโฟรเดอร์ให้หน่อย พร้อมไฟล์ CLAUDE.md" → this folder (git-ignored by D:\Ai\claude, like THK-Repair).

7. (later the same day) Sent 3 posters of another school's platform "SKR-DLP" (dlp.skr.ac.th: Teacher 8 functions, Director 8 functions, Student & Parent 6 functions) — "สิ่งที่อยากได้แบบนี้เลย", then cropped the function lists: "ฟังก์ชั่นพวกนี้ที่วิชาการใช้" → **scope grew from "simple scores + hand-in" to a full academic platform with those functions.** Build the same kinds of functions under THK's own name and look — never copy SKR's name, logo or screens. Function lists (as on the posters):
   - Teacher: classroom management (own classes, roster, link students to subjects) · teaching (lesson plans, post-teaching report, online classroom, electives / clubs, academic calendar) · student data (results, scores, attendance, assignments, status, students to follow up) · student support (0 / ร / มส. report, care activities, follow-up of work / remedial, per-student help) · academic documents (plans, teaching reports, classroom research, media, activity / project reports) · research & media (research, media bank, teacher portfolio, sharing, QR codes) · evaluation (teacher evaluation, supervision feedback, PA / SAR, own portfolio) · reporting (academic calendar, daily teaching summary, supervision by plan / class / department, statistics, media, information, school orders).
   - Director: personnel & system (staff data, roles, supervisors / research reviewers, responsible people, workflow) · supervision (plan submission + feedback, research, teaching supervision, teachers' work) · data & dashboards · teacher evaluation & development · achievement (results, 0 / ร / มส. / มผ., student counts, risk groups) · quality assurance (SAR, projects, evidence) · student support (problem students, 0 / ร / มส., care activities) · executive reporting.
   - Student: my classroom, contact teacher, results, scores, E-Portfolio, evaluate the teacher. Parent: results, scores, attendance (ขาด ลา สาย), assignments, learning status / warnings, take part in care.
   Overlap with Student Life (reuse, don't rebuild): accounts / roles incl. executive, care system (≈ "คุณครูเราช่วย"), bell + push, parent portal sign-in.

**Still open — ask the owner before building:**
- ~~Which part comes first~~ → owner chose **ข = academic documents first** (8 Dec 2026): lesson plans, post-teaching reports, sending plans for feedback, supervision. Scores / attendance / 0 ร มส. / dashboards come later.
- Approval order (owner, 8 Dec 2026): **ครู → หัวหน้ากลุ่มสาระ → รองวิชาการ → ผอ.** Frequency (owner, 8 Dec 2026): **lesson plan once per term (per subject), post-teaching report once a week.** Weekly report (owner chose ข): **only the หัวหน้ากลุ่มสาระ checks it**; รองวิชาการ / ผอ. see who sent / not sent and can open any. Lesson plan keeps all 4 steps.
- Which approach (Claude recommends **1**):
  1. Teachers create their own classes (subject name + rooms; roster from the Student Life registry). No waiting for an import.
  2. The academic office imports subjects / who teaches what first (`public.teacher_subjects` exists but had 0 rows on 8 Dec 2026).
  3. Use Google Classroom instead (school Google accounts; data would not link with Student Life).
- Name / address of the site (working name THK-Academic).
- Proposed order (Claude's call, not yet approved): **round 1** = classes, assignments, score table, Excel export, students see their own scores · **round 2** = online hand-in (files to Drive).

## How it will work (planned, copy THK-Repair)

- Plain HTML / CSS / JS, no build. GitHub Pages from a **public** repo (`student69-debug/THK-Academic`, created by the owner; `gh` is not installed on this PC). A push to `main` = the deploy.
- `css/styles.css`, `js/ui.js` **copied from Student Life** (navy #111770, red #C70E14, Kanit / Sarabun; `UI.esc`, `UI.dialog`, `UI.confirm`, `UI.paginate`, `UI.numAttrs`…). Note the Student Life commit in a header comment.
- `js/config.js` — Supabase URL + **publishable key only**.
- **Sign-in shared with Student Life**: same github.io origin, same auth storage (`sa-remember` logic copied from Student Life store.js — keep identical). Staff sign in as staff; students through Student Life's นักเรียน tab (hidden parent account `p<id>@parents.thk-student-affairs.invalid`, role `parent`, linked by `parent_links`).
- Supabase project `rkgieumuwmsfjczradir`. Every schema change = a migration, also saved in `db/migrations/` here AND in `D:\Ai\claude\db\migrations\` (committed there).

## Rules (from Student Life — all apply here)

- **Security**: RLS on every new table, policies `to authenticated` only, RESTRICTIVE app-access policy, `zz_readonly_guard` trigger on every new public table; writes through SECURITY DEFINER RPCs with `search_path = ''` that check the role themselves; anon gets nothing; a teacher reaches only own classes, a student only own work / scores (through the linked student id). Add a section to `D:\Ai\claude\security\security-check.sql` and run it rolled back → 0 FAIL, plus Supabase advisors.
- **Scores are checked in the database**: score between 0 and the assignment's max, never trusted from the page.
- **Never** commit student data, spreadsheets, secrets, real names. Never print personal data to chat.
- **Pictures / files** (handed-in work): private Supabase bucket + copy to the school Drive folder "เก็บรูปภาพในระบบ" (`<app name>/<year>/<ม.x/y>/<file>`), never data URLs in table rows.
- **Responsive**: 375 / 768 / 1280 px, nothing wider than the screen, buttons ≥ 44 px on phones; dialogs = full-screen sheet on phones, close only with ✕ / ยกเลิก; no browser `confirm/alert`.
- **Number fields** via `UI.numAttrs` (student id 5 digits…).
- **Bell + push** for anything waiting on someone (`private.push_notify`, generic text, no student name).
- **Performance**: no request per row, load a tab's data when it opens, paginate big tables, no own timers.
- **Help bot**: add likely Thai questions to `public.help_faq` for every user-visible change.
- Bump `?v=` on every css/js link when a file changes. Update THIS file with every change.
