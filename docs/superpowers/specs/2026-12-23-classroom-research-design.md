# วิจัยในชั้นเรียน — design (23 Dec 2026)

## Why / what the owner asked
Teachers send one classroom research per term (start 2/2569; admins add terms). They download the school's
forms (research book form, cover page), fill title / name / วิทยฐานะ / กลุ่มสาระ and attach the PDF. A committee
scores each research item by item from the school's rubric; the site totals it and summarises per person and per
กลุ่มสาระ for the report sent to the school.

Owner's choices (23 Dec 2026): **1ก** committee per กลุ่มสาระ set by an admin · **2ก** several judges → the
result is the AVERAGE of the judges who finished · **3ก** วิทยฐานะ from a list.

## Goals / non-goals
- Goals: submit, score by item, summary per person / per กลุ่มสาระ / per วิทยฐานะ, Excel + A4 print.
- Non-goals: plagiarism check, multi-step approval, sending back for corrections (not asked; a teacher can edit /
  replace the PDF until the first judge saves a score), certificates.
- Anti-goal: a judge's score or total trusted from the page — the database checks every item ≤ its max and computes totals.

## Approach (same as แผนการสอน, which teachers already use)
Copy the lesson-plan pattern: own tables `rs_*`, definer RPCs, private bucket moved to Drive by acad-drive,
committee per กลุ่มสาระ like lp_checkers. Alternatives dropped: reusing lp_plans (different fields + scores, would
tangle both menus); a Google Form (no item scoring tied to accounts, data outside the site).

## Data
- `rs_terms` (term text pk e.g. '2/2569', open bool, due date, rubric jsonb [{id, label, max}] + bands
  [{min, label}] optional, forms jsonb [{path, name}]) — admins add terms; the rubric is copied from the previous term
  and locked once any score exists for that term.
- `rs_judges` (dept, user_id) — admin picks, like lp_checkers.
- `rs_works` (id, term, user_id, title, name, rank (วิทยฐานะ: ครูผู้ช่วย / ครู / ชำนาญการ / ชำนาญการพิเศษ /
  เชี่ยวชาญ), dept, file {path, name, size}, status sent | scored, by_*) — one per teacher per term.
- `rs_scores` (work_id, judge_id, items jsonb {itemId: number}, total, note, at) — one per judge per work.
- Average = mean of totals of judges who saved; also shown per judge.
- RLS select only + RESTRICTIVE is_staff + zz_readonly_guard. Read: own work; judges of that กลุ่มสาระ; admins;
  executives. Scores: the judge's own; the work's owner sees the average + per-item average only after the admin
  presses "ประกาศผล" for the term (judge names hidden from teachers — builder's call).

## RPCs (definer, search_path '', no anon)
rs_term_save (admin), rs_judge_set (admin), rs_work_save (own, term open, PDF own upload, edit until first
score), rs_score_save (judge of the dept or admin, never own work, every item 0..max, total computed),
rs_publish (admin), rs_overview(term). Every write logs to acad_history (menu 'rs'). Push: new work → judges of the
dept (else admins), url #/rs?tab=check, tag rs-*; push_notify routing + NOTICE_URL get `rs`.

## Pages (#/rs, menu งานวิชาการ → วิจัยในชั้นเรียน)
Term select at the top. Tabs: ส่งงานวิจัย (download forms, form, PDF) · ตรวจให้คะแนน (judges: list of
the dept's works, open PDF, score dialog item by item with live total) · สรุปผล (admins, judges, executives:
per person table, per กลุ่มสาระ table (count sent / scored / average), per วิทยฐานะ, Excel 3 sheets, A4 print
with signature lines) · ตั้งค่า (admins: add term, open/close, due date, upload forms, edit rubric items + max,
judges per กลุ่มสาระ) · ประวัติ.

## Files
Bucket `research` (private; PDF ≤ 20 MB for works, docx/pdf ≤ 10 MB for forms) → Drive
วิจัยในชั้นเรียน/<term>/<กลุ่มสาระ>/<name>_<file>.pdf via acad-drive (Code.gs get_ list + BUCKETS).

## Left open
Rubric items and their max points come from the owner's file (not received yet); until then the admin types them
in ตั้งค่า. Quality bands (ดีมาก / ดี …) only if the file has them.
