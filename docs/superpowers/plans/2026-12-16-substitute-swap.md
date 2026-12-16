# จัดสอนแทน + แลกคาบ + แบบฟอร์มลงนามบนจอ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each period of a leave becomes สอนแทน / แลกคาบ / ไม่จัด with database-ranked suggestions, locks, auto, review → publish, on-screen signatures in four roles, and a print matching the school's ปค. form "แบบจัดสอนแทน-แลกคาบ".

**Architecture:** Extend the existing ss_* tables (one clash function `private.ss_busy` for every writer); new tables ss_settings / ss_heads / ss_signs; signature PNGs in a private bucket moved to Drive by acad-drive. Page: arrange view in js/substitute.js, form + signing + print in a new js/subform.js, sign pad in a new js/signpad.js.

**Tech Stack:** Supabase Postgres (definer RPCs, RLS), plain JS (UI / Store / App), edge function acad-drive + Apps Script tools/acad-drive/Code.gs.

**Spec:** docs/superpowers/specs/2026-12-16-substitute-swap-design.md (read it with this plan; the paper form is แบบจัดสอนแทน-แลกคาบ.pdf in the repo root, git-ignored).

## Global Constraints

- Every new table: RLS on, select grant only to authenticated, RESTRICTIVE `private.is_staff()`, trigger `zz_readonly_guard`. Every RPC: `security definer set search_path = ''`, revoke from public/anon, grant authenticated; private helpers not callable by users.
- Every database / user value put in HTML goes through `UI.esc` (or UI.empty / UI.confirm text). No `confirm/alert/prompt`.
- Notices only through `private.push_notify(users, title, body, url, tag)` with url starting `#/sub` and tag starting `sub-`; text never contains a student name.
- `max_run` default 3; swap window = Mon–Fri of the same ISO week as the leave day, not inside the leave, not before today (Bangkok).
- Page layouts: days chunked 1 → [1], 2 → [2], 3 → [3], 4 → [2,2], 5 → [3,2], 6 → [3,3], n → 3s then the rest as 2 (a remainder of 1 after ≥ 3: turn the last 3+1 into 2+2). Layout of a chunk of 1 or 2 = page-1 layout (2 tables), chunk of 3 = page-2 layout (3 tables).
- Deputy printed name default "นายยุทธนา กองโค", title "รองผู้อำนวยการปฏิบัติราชการแทนผู้อำนวยการฯ".
- Migrations saved in db/migrations here AND D:\Ai\claude\db\migrations (commit there). If apply_migration is declined: the owner runs the file in the SQL Editor; checks are one `do` block ending `raise exception 'ROLLED BACK …'`.
- Every user-visible change: changelog line (key `sub`, plus `home` for the release), help_faq answers (sample questions ≥ 0.4), CLAUDE.md, bump every `?v=` in index.html to one new value, `node tests/run.mjs` without a hiding pipe, `sh tools/crawl.sh` clean at 375 / 768 / 1280.

## Decisions this plan adds (builder calls, not in the spec)

- วิทยฐานะ / ตำแหน่ง: no new acad_profiles column; the leave dialog prefills from the same teacher's newest leave that has them, else acad_profiles.position. (Smaller than the spec's acad_profiles.rank; same result for the user.)
- One write RPC `ss_choose` replaces direct use of ss_assign for the new view; ss_assign / ss_swap stay for old leaves (status mapping kept).
- Form flow only for leaves with `form = true` (set on new leaves of kind duty / personal / study).

## Review Focus

1. Two items of one leave whose swaps both put the leave teacher into the same (day2, p2) → the second choice must be refused (A double-booked).
2. A swap partner B whose own class at (day2, p2) is moved to A is FREE at (day2, p2) for another item; B's other classes stay busy.
3. Arranger edits a published row to another teacher → old teacher gets "ยกเลิก" notice, their signature is gone, head + deputy signatures cleared, requester kept.
4. Auto while some rows are locked / manually chosen → those rows unchanged byte for byte.
5. A day with more periods than the paper's 4–5 rows (e.g. 7) prints all 7 rows; 5 days print as pages [3,2].

---

### Task 1: Schema + clash check + ranking + swap options + reasons

**Files:**
- Create: `db/migrations/20261216050000_ss_swap_form.sql`
- Create: `db/checks/ss_swap_check.sql` (security section 110)

**Interfaces:**
- Produces:
  - Columns: `ss_leaves.form bool default false, subject_kind text check in (duty,personal,study), order_no text ≤20, order_date date, position text ≤100, rank text ≤100, ways text[] ⊂ {sub,swap,worksheet}, flow text default 'draft' check in (draft,published,signed), published_at timestamptz, published_by uuid, rev int default 0`.
  - `ss_subs.kind text check in (sub,swap,none) null, swap_day date, swap_period int, swap_grade int, swap_room int, swap_subject text, locked bool default false, sign_path text, signed_at timestamptz, notified_rev int default 0`.
  - Tables `ss_settings(id int pk check id=1, max_run int default 3 check 1..8, deputy_user uuid, deputy_name text default 'นายยุทธนา กองโค')` (row id 1 inserted), `ss_heads(dept text, user_id uuid → profiles cascade, pk both)`, `ss_signs(leave_id uuid → ss_leaves cascade, role text check in (requester,head,deputy), user_id uuid, decision text check in (allow,other) null, note text ≤200, sign_path text, at timestamptz, unique(leave_id, role))`.
  - `private.ss_busy(p_user uuid, p_day date, p_period int, p_except uuid[] default '{}') returns text` — '' | leave | class | sub | swap. Class rule skips a timetable slot that a non-cancelled swap item (not in p_except) moved away from p_user; `swap` = p_user is the leave teacher of a swap item with (swap_day, swap_period) = (p_day, p_period), or the partner (sub_user) of a swap item at (day, period).
  - `private.ss_rank(p_id uuid) returns table(user_id uuid, name text, dept text, same_dept bool, busy text, periods_today int, run_if int, subs_term int, has_tt bool, duty text)` ordered: busy='' first, same_dept desc, (run_if > max_run) asc, periods_today, run_if, subs_term, name.
  - `private.ss_swap_options(p_id uuid) returns table(user_id uuid, name text, dept text, subject text, swap_day date, swap_period int, grade int, room int, starts text, ends text)`.
  - `private.ss_reasons(p_id uuid) returns jsonb` = `{same:{total,class,leave,sub,swap}, other:{free,total}, swap:{teachers,options}}`.
  - Bucket `ss-signs` (private, image/png, 300 KB), select policy = may read the leave (`private.ss_form_read(leave uuid)`), insert policy via definer `private.ss_sign_upload_ok(name text)` (open signature of the caller only, name `<leave id>/(requester|head|deputy|<item id>)-[a-z0-9]{6,20}.png`).
  - RLS: ss_settings / ss_heads read = staff; ss_signs read = `private.ss_form_read(leave_id)` (arranger, leave teacher, any row signer, head of the dept, deputy).

- [ ] **Step 1: Write the check** `db/checks/ss_swap_check.sql`: one `do` block on real accounts (pick 3 confirmed timetable teachers A, B, C where B teaches one of A's classes; skip with a NOTICE when none) asserting:
  - `ss_busy(B, A's day, A's period)` = '' when B free; after inserting a swap item A↔B at (d2,p2): `ss_busy(A, d2, p2)` = 'swap', `ss_busy(B, d2, p2)` = '' (own class moved), `ss_busy(B, d, p)` = 'swap'.
  - `ss_rank` first row has `busy = ''` and `same_dept` true when any same-dept free teacher exists; no row is A.
  - every `ss_swap_options` row: grade/room = the item's, swap_day in the same ISO week, not inside the leave.
  - `ss_reasons` keys present; anon has no execute on any new public function; tables have RLS + guard.
  - ends `raise exception 'ROLLED BACK %', result`.
- [ ] **Step 2:** Run it (execute_sql or the owner in the SQL Editor). Expected: fails (functions / columns missing).
- [ ] **Step 3: Write the migration** with the interfaces above. `run_if` = longest run of consecutive teaching periods (timetable class + assigned sub + swap-in) the person would have that day if given this period. `periods_today` = the same count without this period. `duty` = label from tt_duties at that day/period if any (tag only, not busy).
- [ ] **Step 4:** Apply, copy to D:\Ai\claude\db\migrations, rerun the check. Expected: all PASS. Run `get_advisors` security: only accepted kinds.
- [ ] **Step 5: Commit** migration + check (both repos).

### Task 2: Arranging RPCs (choose, lock, auto, leave form header)

**Files:**
- Create: `db/migrations/20261216051000_ss_arrange.sql`
- Modify: `db/checks/ss_swap_check.sql` (add block "arrange")

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces (all return jsonb, arranger only `private.ss_need_arranger()`, each locks the leave row `for update` first):
  - `public.ss_leave_save(p jsonb)` — existing signature; also accepts `form` header keys subject_kind, order_no, order_date, position, rank, ways; sets `form = subject_kind is not null`.
  - `public.ss_choose(p_id uuid, p jsonb)` — `p.kind` 'sub' (p.user) | 'swap' (p.user, p.swap_day, p.swap_period) | 'none' (p.note 3–200) | null (clear); re-checks with ss_busy / ss_swap_options inside the transaction; sets `locked = true` for a non-null kind; maps status (sub/swap → assigned, none → none, null → waiting); if the leave flow ≠ draft → Task 3's `private.ss_after_edit(item, old_user)`.
  - `public.ss_lock(p_id uuid, p_on bool)`.
  - `public.ss_auto(p_leave uuid, p_day date default null, p_item uuid default null)` → `{items:[{id, kind, user, reason}]}`; skips locked; per item best rank row with busy='' and has_tt, else first swap option, else waiting with `ss_reasons`. Does NOT lock and does NOT notify (draft). Old `ss_auto(date)` kept as is.
  - `public.ss_candidates(p_id uuid)` → `{sub: ss_rank rows, swap: ss_swap_options rows, reasons: ss_reasons}`.
  - `public.ss_list` adds kind, locked, swap_* , leave flow to each row.

- [ ] **Step 1: Write failing check block** asserting: ss_choose sub with a busy teacher → error containing 'ติด'; Review Focus 1 (second swap into the same (d2,p2) refused); ss_auto leaves a locked row unchanged (compare row json before / after) — Review Focus 4; ss_choose none with 2-char note refused; non-arranger teacher refused (42501).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Write the migration.
- [ ] **Step 4:** Apply, rerun → PASS; copy migration; advisors.
- [ ] **Step 5: Commit.**

### Task 3: Publish + signing + edit-after-publish

**Files:**
- Create: `db/migrations/20261216052000_ss_sign.sql`
- Modify: `db/checks/ss_swap_check.sql` (block "sign"), `supabase/functions/acad-drive/index.ts` (BUCKETS += 'ss-signs'), `tools/acad-drive/Code.gs` (allowed description prefix += ss-signs)

**Interfaces:**
- Produces:
  - `public.ss_publish(p_leave uuid)` → `{ok, missing}`: refuses while any item is waiting (message lists count); re-checks every assigned item with ss_busy (refuse with day/period on clash); flow = 'published', rev+1; notices: each sub/swap user "จัดสอนแทน: มีคาบให้ลงชื่อรับทราบ" url `#/sub/form/<leave>` tag `sub-sign`; requester "จัดสอนแทน: ลงชื่อผู้ขออนุญาต" same url; sets notified_rev.
  - `public.ss_sign(p_leave uuid, p_role text, p_item uuid, p_decision text, p_note text, p_path text)` → `{ok, flow}`: role 'row' = caller is the item's sub_user, flow ≥ published; 'requester' = leave user; 'head' = in ss_heads for the requester's ss_people.dept (fallback acad_admin when the dept has no head), requester already signed; 'deputy' = ss_settings.deputy_user, head already signed. p_path must be an object of ss-signs owned by the caller under `<leave>/`. Decision required for head/deputy; note required when 'other'. When requester + all rows + head + deputy signed → flow 'signed', notice to the arranger (tag sub-signed). Each next signer is notified when their turn opens (tag sub-sign).
  - `public.ss_form(p_leave uuid)` → `{leave (header, teacher name, dept, dates, days), items:[…with times from tt_periods, room, swap partner names], signs:[…], heads:[names], deputy:{name}, can:{arrange, row:[item ids], requester, head, deputy}}`; read right = `private.ss_form_read`.
  - `private.ss_after_edit(p_item uuid, p_old_user uuid)`: clears that item's sign_path/signed_at, deletes ss_signs head + deputy rows, flow = 'published' if it was 'signed', rev+1; notifies old_user "ยกเลิก" (tag sub-removed) when changed, new user sub-sign.
  - acad_history: trigger branches for publish, sign (role), edit after publish.
  - drive_sync_target branch for ss-signs: `จัดสอนแทน/<พ.ศ.>/<YYYY-MM of leave from_date>/<role>_<leave id8>.png`.
  - `public.ss_sign_todo()` → jsonb `[{leave_id, role, item_id}]` = the caller's signatures that are open now (turn reached, not yet signed).
  - `public.ss_heads_set(p_dept text, p_user uuid, p_on bool)`, `public.ss_settings_save(p jsonb {max_run, deputy_user, deputy_name})` — acad_admin only.

- [ ] **Step 1: Failing check block:** publish with a waiting item refused; after publish a non-row teacher's ss_sign 'row' refused; head before requester refused; deputy by another account refused; a path owned by someone else refused; full sequence ends flow 'signed'; Review Focus 3 (ss_choose to another teacher after signed → old item sign cleared, ss_signs has only requester, old teacher has a sub-removed notice — count as postgres); anon no execute.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Write the migration; edit acad-drive + Code.gs; deploy acad-drive (verify_jwt off as before); tell the owner to redeploy the Apps Script (Code.gs change).
- [ ] **Step 4:** Apply, rerun → PASS; advisors; smoke test acad-drive (no token 401).
- [ ] **Step 5: Commit** (both repos).

### Task 4: Arrange view in จัดสอนแทน

**Files:**
- Modify: `js/substitute.js`, `css/academic.css`, `tools/crawl.html`, `tests/run.mjs`

**Interfaces:**
- Consumes: ss_candidates, ss_choose, ss_lock, ss_auto(leave, day, item), ss_leave_save header keys, ss_list extra fields.
- Produces: route `#/sub/leave/<id>` (arrange view); `SUB._test.choiceText(row) -> string` ("ครูแทน: <name>" / "แลกกับ <name> · <วัน dd/mm> คาบ <p>" / "ไม่จัด: <note>" / "รอจัด"); `SUB._test.reasonText(reasons) -> string`.

- [ ] **Step 1: Failing tests** in tests/run.mjs: `choiceText` for the four kinds (names escaped: input `'<b>'` gives `&lt;b&gt;`); `reasonText({same:{total:8,class:6,leave:1,sub:1,swap:0},other:{free:0,total:40},swap:{teachers:5,options:0}})` contains 'ติดสอน 6' and 'แลกคาบ'.
- [ ] **Step 2:** `node tests/run.mjs` → FAIL.
- [ ] **Step 3: Implement:** leave dialog gains the header fields (subject_kind radio ไปราชการ / ลากิจ / ศึกษาดูงาน + sick/other for no-form, order no/date, position, rank prefilled per the plan's decision, ways ticks); leaves tab rows link to `#/sub/leave/<id>`; arrange view grouped by day: row = time, class, subject, choiceText, lock toggle (aria-pressed, 44 px), buttons เลือก (dialog with tabs สอนแทน / แลกคาบ, opened fresh each time; ranked table columns ชื่อ, กลุ่มสาระ, สอนวันนี้, ติดกัน, สอนแทนเทอมนี้, tags (busy reason greyed, "ยังไม่มีตารางสอนในระบบ", duty), swap table columns ครู, วิชา, วัน, คาบ, เวลา), ไม่จัด, ล้าง, ⚡ auto one; head buttons จัดอัตโนมัติทั้งหมด / per-day; after auto a toast with counts and rows with no fit show reasonText; button "ตรวจทานและประกาศ" → `#/sub/form/<id>`.
- [ ] **Step 4:** Crawl fake: add T rows with kind/locked and SSR answers for ss_candidates / ss_auto; routes `#/sub/leave/l1`. Run tests (PASS) and `sh tools/crawl.sh` clean at 375/768/1280; open the pick dialog at 375 and look at a screenshot.
- [ ] **Step 5: Commit.**

### Task 5: Form page — review, publish, signing, bell

**Files:**
- Create: `js/signpad.js` (copy of Student Life `student-affairs-web/js/leave.js` signField + signPad, PNG output, header comment naming the source commit), `js/subform.js`
- Modify: `index.html` (scripts), `js/app.js` (route `sub/form/<id>` → `SUBF.page(id)`, bell lines), `tests/run.mjs`, `tools/crawl.html`

**Interfaces:**
- Consumes: ss_form, ss_publish, ss_sign, ss_sign_todo, Store.driveSync(path, 'ss-signs').
- Produces: `window.SUBF = { page(id), sheet(form) -> html, _test: { chunkDays(days) -> number[][], layoutOf(n) -> 1|2 } }`; `window.SignPad = { field(label) -> html, pad(root) -> { empty() -> bool, blob() -> Promise<Blob> } }`.

- [ ] **Step 1: Failing tests:** `chunkDays` on day counts 1..7 equals `[[1],[2],[3],[2,2],[3,2],[3,3],[3,2,2]]` (as sizes); `layoutOf(1)=1, layoutOf(2)=1, layoutOf(3)=2`; sheet of a form with a 7-period day has 7 data rows in that table (Review Focus 5); every name / note in the sheet is escaped; the no-pop-ups test list includes subform.js and signpad.js.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement:** page = sheet preview + action box by `can`: arranger before publish → warnings (waiting count, runs over max_run, no timetable) + "ยืนยันและประกาศ" (UI.confirm, ss_publish); signer → their own line becomes a SignPad + decision radios for head/deputy (เห็นควรอนุญาต / อนุญาต / อื่น ๆ + text) + "ลงลายมือชื่อ" (upload `<leave>/<role|item>-<rand>.png`, ss_sign, driveSync, reload); print button (`printSheet`, document.title "แบบจัดสอนแทน-แลกคาบ · TK-Academic"). Signature images via Store.acadFile. Bell: line "รอลงลายมือชื่อแบบจัดสอนแทน n" from `ss_sign_todo()` (Task 3), refreshed with the bell; NOTICE_URL already matches `#/sub`.
- [ ] **Step 4:** Tests PASS; crawl routes `#/sub/form/l1` (fake ss_form with 5 days, signs partly done) clean at 375/768/1280; screenshots 375 (sign pad) and 1280 (sheet); print preview matches the PDF layout by eye.
- [ ] **Step 5: Commit.**

### Task 6: Settings, help, changelog, docs, release

**Files:**
- Modify: `js/substitute.js` (ตั้งค่า tab: per-dept head picker from ss_people of that dept, deputy account select + printed name, max_run 1–8), `js/changelog.js`, `CLAUDE.md`, `index.html` (?v=), `tests/run.mjs`
- Create: `db/migrations/20261216053000_help_faq_ss_swap.sql`

- [ ] **Step 1:** Settings UI calling ss_heads_set / ss_settings_save; test that the settings HTML escapes dept / names.
- [ ] **Step 2:** help_faq: answers for แลกคาบคืออะไร, จัดอัตโนมัติแล้วแก้ได้ไหม / ล็อกคาบ, ลงลายมือชื่อแบบจัดสอนแทนที่ไหน, ใครเป็นหัวหน้ากลุ่มสาระที่ลงนาม, แก้หลังประกาศต้องเซ็นใหม่ไหม; run sample questions through `private.help_find`, each ≥ 0.4.
- [ ] **Step 3:** changelog lines (sub + home), CLAUDE.md "What exists" entry (tables, RPCs, decisions, what was not tried), bump `?v=` everywhere.
- [ ] **Step 4:** `node tests/run.mjs` PASS, crawl clean at 375/768/1280, full ss_swap_check PASS, advisors accepted kinds.
- [ ] **Step 5:** Commit, push, wait for the live stamp, tell the owner Ctrl+F5 and to set heads + deputy account in ตั้งค่า and redeploy the Apps Script.
