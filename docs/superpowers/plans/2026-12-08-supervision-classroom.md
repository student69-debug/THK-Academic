# นิเทศบรรยากาศห้องเรียน (รอบที่ 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** First real page set of THK-Academic: supervisors record a classroom-atmosphere check on a phone, get a one-page A4 report, problems reach the homeroom teacher's bell, results are summarised and exported.

**Architecture:** Plain HTML/CSS/JS on GitHub Pages, same Supabase project and sign-in as Student Life (copy THK-Repair's shape). Database = 4 `sv_*` tables, every write through SECURITY DEFINER RPCs; photos in private bucket `sv-photos` copied to Drive by the existing drive-sync.

**Tech Stack:** supabase-js 2.45.4 (UMD), lucide 0.460.0, Student Life `styles.css` + `ui.js`, xlsx 0.20.3 / html2canvas 1.4.1 / jsPDF 2.5.1 loaded on demand, Node for `tests/run.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-08-supervision-classroom-design.md`

## Global Constraints

- UI text Thai; colours maroon `#7A1C1C` (dark `#5C1414`) + gold `#C9A227`; logo AcademicAffairs kept.
- Every `?v=` on css/js/img links the same value, bumped on each change.
- Every DB/user value into HTML goes through `UI.esc` / `esc()`; no `confirm/alert/prompt`; dialogs via `UI.dialog` / `UI.confirm`.
- Responsive 375 / 768 / 1280: nothing wider than the screen, main buttons 44 px on phones.
- RLS on every new table, `authenticated` SELECT only, no anon, RESTRICTIVE staff policy, `zz_readonly_guard` trigger on each; RPCs `security definer set search_path = ''`, execute revoked from public/anon.
- Values that matter (room exists + active, date window ≤ 7 days back and not future, open period except admin, position in list, option ids exist in the current form, counts 1–99, other text ≤ 300, advice note ≤ 1000, ≤ 6 photos inside `<id>/`, status) are decided in the database.
- No delete of a check; admin cancel with a reason (`status = 'cancelled'`).
- Push text generic, no student names: title `นิเทศห้องเรียน: พบเรื่องที่ต้องปรับปรุง`, body `ห้อง <code>`, url `#/sv/<id>`, tag `sv-issue`.
- Migration SQL saved in `THK-Academic/db/migrations/` and `D:\Ai\claude\db\migrations\` (committed there); never commit the school PDFs.

## Review Focus

1. Network drops between "save" and "photos" — the check must exist once; retry must not create a second row (client uuid + `on conflict do nothing`), and the card must say photos are missing with a retry button.
2. A room with no home class (special room) — no push, no homeroom read access, still listed in results.
3. A homeroom teacher with two rooms / a room with two homeroom teachers — both teachers notified and both may mark fixed.
4. Form edited by the admin after checks were saved — old checks still show and print the text they were saved with.
5. Very long "อื่น ๆ" / advice text and 6 photos — the A4 sheet still fits one page.

---

### Task 1: Room list from the PDF headers

**Files:** Create `db/rooms-2569-2.csv` (code, building, home_grade, home_room).

- [ ] Read every timetable header in the scratchpad page images (file 1 = room timetables, file 2 = class timetables "ห้องประจำ"); one line per physical room; home class only when file 2 names it.
- [ ] Cross-check: every class ม.1/1–ม.6/x in file 2 maps to exactly one room; list conflicts at the bottom of the CSV as comments.
- [ ] Commit the CSV (room codes only, no teacher names). Owner checks it later; the seed uses it as is.

### Task 2: Database migration `sv_classroom`

**Files:** Create `db/migrations/20261208150000_sv_classroom.sql` (+ copy in `D:\Ai\claude\db\migrations\`), modify `D:\Ai\claude\security\security-check.sql` (new section 68).

**Interfaces — Produces:**
- `public.sv_rooms(code text pk, building text, home_grade int, home_room int, active bool)`
- `public.sv_settings(id=1, open_from date, open_to date, term text, form jsonb, advice jsonb, positions jsonb, updated_at)`
- `public.sv_roles(user_id uuid pk → profiles, role text 'leader', by_name, at)`
- `public.sv_room_checks(id uuid pk, room_code, home_grade, home_room, at_date, at_time, term, position, items jsonb, advice jsonb, advice_note, photos text[], status ok|open|fixed|cancelled, fixed_by, fixed_name, fixed_at, fixed_note, fixed_photos text[], cancel_note, log jsonb, by_user, by_name, created_at, updated_at)`
  - `items` = `[{id, title, ok, picks:[{id,label,ok,count,unit,other}]}]` (labels copied from the form in the DB)
- `private.sv_leader() → bool` (admin or sv_roles leader, approved staff), `private.sv_sees(check) ` logic inlined set-based in the policy.
- RPCs: `sv_room_save(p jsonb) → uuid` (p: id, room, date, time, position, picks `{aspectId:[{id,count,other}]}`, advice ids[], advice_note); `sv_room_photos(p_id uuid, p_paths text[]) → text`; `sv_room_fix(p_id uuid, p_note text, p_photos text[]) → text`; `sv_room_cancel(p_id uuid, p_note text) → text` (admin); `sv_settings_save(p jsonb)` (admin); `sv_room_upsert(p jsonb)` (admin); `sv_role_set(p_user uuid, p_on bool)` (admin); `sv_homeroom(p_grade int, p_room int) → jsonb [{name}]` (approved staff; names of homeroom accounts for the form hint).
- Read rule (`sv_room_checks`): admin, executive role, leader → all; else own (`by_user`) or `(home_grade, home_room)` in caller's `teacher_rooms`.
- Bucket `sv-photos` private, image/jpeg ≤ 5 MB; insert: path `<id>/p-*.jpg` by the check's author within 7 days of `at_date`, or `<id>/fix-*.jpg` by someone allowed to fix while status open; select: may read the check.
- Drive: branch in `private.drive_sync_target` for `sv-photos` → `นิเทศภายในสถานศึกษา/<year>/นิเทศห้องเรียน/<room>/<date>_<id8>_<n>.jpg`; add bucket to `private.drive_retry_list`; drive-sync BUCKETS source updated (deploy noted as owner/Claude step).
- `private.readonly_guard`: allow `sv_room_checks` writes for executives who are leaders.
- Seed: rooms from Task 1, settings row (open_from = install day, open_to 2027-05-15, term `2/2569`, the owner's form / advice / positions text).

- [ ] Write the security section first (role loop: admin, leader, homeroom teacher of the room, other teacher, executive, parent, pending, anon): forged option id refused, count 0/100 refused, date +1 / −8 refused, outside period refused for teacher / allowed admin, duplicate id = same row, homeroom reads / other teacher 0 rows, fix by other teacher refused, photo path outside `<id>/` refused, push row in notices for the homeroom account only, anon no execute.
- [ ] Apply (apply_migration; if declined, hand the file to the owner for the SQL Editor), run the section rolled back → 0 FAIL, run `get_advisors` security.
- [ ] Commit both copies.

### Task 3: Site skeleton + sign-in

**Files:** `git mv index.html mockup.html`; create `index.html`, `css/styles.css`, `js/ui.js` (copied from Student Life, header comment with its commit), `css/academic.css`, `js/config.js` (copy from THK-Repair), `js/app.js` (store + shell + router + bell + boot, THK-Repair shape); test `tests/run.mjs`.

**Interfaces — Produces:** `window.Store = {sb, profile, leader:bool, settings, rooms, checks, isAdmin(), canAll(), load…}`, `App.setPage(title, html)`, `App.route`, routes `#/`, `#/sv/new`, `#/sv/<id>`, `#/sv/results`, `#/sv/settings`.

- [ ] Theme: override navy/red variables in academic.css with maroon/gold.
- [ ] Sign-in like THK-Repair (email/password, Google, link to Student Life); pending/parent/security → message.
- [ ] Bell = open checks of my home rooms + `notices` (own, newest 30) checked every 60 s while visible.
- [ ] `node --check` all js; open at 375/768/1280.
- [ ] Commit.

### Task 4: Form page `js/supervise.js`

**Interfaces — Produces:** pure helpers exported on `window.SV._test`: `togglePick(aspect, picks, optionId) → picks` (ok option clears problem options and vice versa), `statusOf(items) → 'ok'|'open'`, `formErrors(form, picks) → string[]`, `summary(checks, form) → {aspects:[{id,title,ok,bad}], broken:[{label,unit,total,rooms[]}]}`.

- [ ] Tests in `tests/run.mjs` for the four helpers (ok/problem toggle, count required when unit, every aspect ticked, summary totals).
- [ ] Page: room search (datalist of code + "ม.x/y"), hint line with homeroom names, date (today, min today−7), time, name read-only, position chips (localStorage `sv-pos`), aspects as chips with count/other inputs, advice chips + note, photos ≤ 6 via `UI.shrinkImage` 1280.
- [ ] Save: duplicate room+day+me → `UI.confirm`; `sv_room_save` → upload photos one by one → `sv_room_photos` → driveSync; failures keep the form and show Thai errors; success toast + open the report.
- [ ] Commit.

### Task 5: Check page + A4 report + fix

- [ ] `#/sv/<id>`: details, photos, status badge, "รูปยังส่งไม่ครบ · ลองส่งใหม่" for the author (photos held in memory for the session), fix form (note ≥ 3, optional photos) for allowed people, admin cancel with reason, log.
- [ ] A4 sheet (`.svq`, `@page A4 portrait`): header with logo, room/home class, date time, supervisor + position, 5-aspect table with ✓/⚠, advice, photos (≤ 6, fixed height), two signature lines; long text clamped so it stays one page; print + PDF (html2canvas + jsPDF on demand, file `นิเทศห้อง_<ห้อง>_<วันที่>.pdf`).
- [ ] Commit.

### Task 6: Results page + Excel

- [ ] Load checks of the chosen term on open; cards (rooms checked, times, open problems, fixed, not yet checked) → filter the list; 5-aspect bars (`summary`), broken-equipment table; filters date range / building / room / supervisor / status; paginated table; Excel sheets "รายการ" + "สรุป".
- [ ] Commit.

### Task 7: Settings page (admin)

- [ ] Open period + term; rooms table (add / edit / active); leaders (search staff, tick); form editor as per-aspect option lists (label, ok, unit, other) + advice list + positions → `sv_settings_save`.
- [ ] Commit.

### Task 8: Ship

- [ ] help_faq migration (≥ 6 questions) and score test ≥ 0.4.
- [ ] `node tests/run.mjs`, `node --check`, headless 375 / 768 / 1280 (page + form + report), bump `?v=`.
- [ ] Update THK-Academic CLAUDE.md, push, check the live page.
