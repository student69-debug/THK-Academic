# ส่งแผนการสอนปีละครั้ง Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เมนู "แผนการสอน" ใน THK-Academic: ครูส่ง PDF ปีละ 1 ฉบับ ผู้ตรวจของกลุ่มสาระกดผ่าน / ส่งกลับ ผู้ดูแลตั้งผู้ตรวจและดูภาพรวม

**Architecture:** ตาราง lp_settings / lp_checkers / lp_plans + RPC definer ใน Supabase เดิม, bucket ส่วนตัว lesson-plans + สำเนา Drive, หน้า js/lessonplan.js (`LP.page`) ต่อเข้ากับ router / เมนู / กระดิ่งใน js/app.js

**Tech Stack:** HTML/CSS/JS ธรรมดา, Supabase (Postgres RLS, storage, push_notify), tests/run.mjs, tools/crawl.html

**Spec:** docs/superpowers/specs/2026-12-12-lesson-plan-design.md

## Global Constraints

- ไฟล์: PDF เท่านั้น ≤ 20 MB ต่อไฟล์ 1–10 ไฟล์ · หมายเหตุ ≤ 500 ตัว · 1 แผนต่อครูต่อปี (unique user_id + year)
- สถานะ: draft → sent → passed | returned; returned → sent; passed → returned เฉพาะผู้ดูแลเว็บ (lp_reopen, ต้องมีเหตุผล)
- เส้นทางผู้ตรวจ: lp_checkers ของกลุ่มสาระ (ss_people.dept ณ ตอนส่ง) ยกเว้นเจ้าของ → ถ้าว่าง ผู้ดูแล THK-Academic (acad_admin) ยกเว้นเจ้าของ
- ผู้ดูแล = `private.acad_admin()` เท่านั้น · url แจ้งเตือน `#/lp…` (push_notify regex เพิ่ม lp)
- ไม่มีถังขยะ / ลบแผนไม่ได้ · ไม่มี FK ไป profiles (ห้ามขวางการลบบัญชีใน Student Life)
- ทุกตาราง RLS + select only + zz_readonly_guard + ไม่ให้ anon · RPC definer + search_path ''
- Drive: `แผนการสอน/<ปี>/<กลุ่มสาระ>/<ชื่อครู>_<ชื่อไฟล์เดิม>.pdf` numbered = false (drive-sync เติม .jpg ให้ชื่อแบบ numbered)

## Review Focus

- ผู้ตรวจที่เป็นครูในกลุ่มเดียวกันส่งแผนตัวเอง → ไม่ขึ้นใน "รอฉันตรวจ" ของตัวเอง ไปหาผู้ตรวจคนอื่น / ผู้ดูแล
- กลุ่มที่ยังไม่มีผู้ตรวจ → แผนต้องไปหาผู้ดูแล ไม่ค้าง
- ไฟล์ไม่ใช่ PDF / ใหญ่เกิน → บอกเป็นภาษาไทยก่อนอัปโหลด และ bucket ปฏิเสธอีกชั้น
- ผู้ตรวจ 2 คนกดพร้อมกัน → คนที่สองได้ข้อความว่าตรวจไปแล้ว (lock row + status ต้องเป็น sent)
- ครูคนอื่นเปิดไฟล์ด้วย path ที่เดาได้ → storage read ผูก RLS ของ lp_plans

---

### Task 1: ฐานข้อมูล (migration lesson_plans + ไฟล์ตรวจ SQL Editor)

**Files:** Create `db/migrations/20261212100000_lesson_plans.sql` (+ copy ใน D:\Ai\claude\db\migrations), `db/checks/lesson_plan_check.sql`

**Produces:** tables lp_settings(id=1, year int, due date), lp_checkers(dept, user_id), lp_plans(id, user_id, name, dept, year, files jsonb [{path,name,size}], note, status, sent_at, checked_by, checked_name, checked_at, check_note, log, created_at, updated_at); RPC `lp_save(p jsonb) → lp_plans row as jsonb`, `lp_send(p_id uuid) → jsonb`, `lp_check(p_id uuid, p_ok boolean, p_note text) → jsonb`, `lp_reopen(p_id uuid, p_note text) → jsonb`, `lp_checker_set(p_dept text, p_user uuid, p_on boolean) → jsonb`, `lp_settings_save(p jsonb) → jsonb`, `lp_overview(p_year int) → jsonb[]` rows {user_id,name,dept,plan_id,status,sent_at,checked_at}, `lp_inbox() → jsonb {wait int, returned boolean}`; private `lp_route(p_dept, p_owner) → uuid[]`, `lp_upload_ok(name)`; bucket lesson-plans; drive_sync_target branch; drive_retry_list bucket; push_notify regex.

- [ ] Step 1: เขียน check file (do-block, จบ 'ROLLED BACK'): catalog (definer, search_path, no anon), RLS + no write grants, ครู A ส่ง → ผู้ตรวจกลุ่มเห็นใน lp_inbox wait=1 และครูอื่นอ่านไม่ได้, ผู้ตรวจเป็นเจ้าของ → เส้นทางไม่มีตัวเอง, กลุ่มไม่มีผู้ตรวจ → ไปผู้ดูแล, ส่งกลับไม่มีเหตุผล → ปฏิเสธ, ผ่านแล้วตรวจซ้ำ → ปฏิเสธ, ครูไม่ใช่ผู้ดูแลตั้งผู้ตรวจ → ปฏิเสธ
- [ ] Step 2: เขียน migration; apply (ถ้าถูกปฏิเสธ ให้เจ้าของรันใน SQL Editor)
- [ ] Step 3: รัน check → ทุกบรรทัด PASS; get_advisors = ชนิดที่ยอมรับเท่านั้น
- [ ] Step 4: commit ทั้งสอง repo

### Task 2: หน้าเว็บ + เมนู + กระดิ่ง

**Files:** Create `js/lessonplan.js`; Modify `js/app.js` (nav, render route `lp`, Store.driveSync(bucket,path), loadNotices/bell lines `lp`, `lpr`), `index.html` (script tag + ?v=), `css/academic.css` (ถ้าต้องใช้)

**Consumes:** RPC ของ Task 1. **Produces:** `window.LP = { page(q), inbox: {wait, returned}, _test: { route?, canSend(plan), fileErrors(files) } }`

- [ ] Step 1: test ใน tests/run.mjs: `LP._test.fileErrors([{type:'image/png',size:1}])` → มีข้อความ "PDF", size 21 MB → มีข้อความ "20 MB", 11 ไฟล์ → "10 ไฟล์"; `canSend({status:'draft',files:[]})` false, `{status:'returned',files:[1]}` true, `{status:'passed',...}` false; ชื่อครู / ชื่อไฟล์ผ่าน esc
- [ ] Step 2: รัน → FAIL
- [ ] Step 3: เขียน lessonplan.js: แท็บ mine / check / overview / settings, การ์ด, dialog ตรวจ, Excel ภาพรวม; ต่อ app.js
- [ ] Step 4: `node --check` + `node tests/run.mjs` → PASS
- [ ] Step 5: crawl.html ปลอม lp_* (2 แผน, ผู้ตรวจ 1 กลุ่ม) + เพิ่ม route `#/lp`, `#/lp?tab=check`, `#/lp?tab=overview`, `#/lp?tab=settings` → `sh tools/crawl.sh` 375 / 768 / 1280 wide / outside / small / errs ว่าง
- [ ] Step 6: commit

### Task 3: บอทช่วยเหลือ + บันทึก + deploy

- [ ] help_faq +3 (ส่งแผนยังไง, ใครตรวจ / ผู้ดูแลตั้งผู้ตรวจ, ส่งกลับแล้วแก้ยังไง) ตัวอย่างคำถาม ≥ 0.4
- [ ] CLAUDE.md "What exists" + push + รอ ?v= ใหม่บนเว็บจริง

### Task 4 (12 Dec 2026): ภาคเรียน + บันทึกหลังแผน (spec §10)

- [ ] migration `lesson_plans_terms`: lp_settings term / plan_due / post_due (drop year, due); lp_plans kind + term (drop year), unique (user_id, term, kind); lp_reminded (day, kind); recreate lp_save (p.kind), lp_send (post needs passed plan), lp_check / lp_reopen (title by kind), lp_settings_save, lp_overview(p_term text) (plan + post per person), lp_inbox, lp_remind_due, drive_sync_target branch (app by kind)
- [ ] check file `db/checks/lesson_plan_terms_check.sql`: post before plan passes refused, both kinds route to the dept checker, unique per kind, reminder per kind
- [ ] page: two boxes in แผนของฉัน, kind label in รอฉันตรวจ / dialogs, overview term select + two status columns + Excel, settings term + two due dates; tests `kindLabel`, `canStartPost(plan)`
- [ ] crawl 375 / 768 / 1280, help answers, CLAUDE.md, deploy
