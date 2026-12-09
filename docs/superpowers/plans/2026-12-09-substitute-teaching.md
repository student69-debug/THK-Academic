# จัดสอนแทน Implementation Plan

> Executed natively in the session (owner: "อนุมัติ ทำเลย"; no subagents unless asked).

**Goal:** menu "จัดสอนแทน" in THK-Academic, built on the existing timetable.
**Architecture:** 4 tables + definer RPCs (score / availability in SQL), one page module js/substitute.js, routes #/sub, push routing gains `sub`.
**Tech:** plain JS, Supabase Postgres, existing UI.* helpers.
**Spec:** docs/superpowers/specs/2026-12-09-substitute-teaching-design.md

## Global Constraints

RLS on, authenticated SELECT only, RESTRICTIVE is_staff, zz_readonly_guard on every new table, no anon; RPCs definer + search_path ''. Leave from today − 7 to today + 60, at most 31 days, Mon–Fri. Score = 60 + max(0, 20 − 4·daily) + 10·sameDept + max(0, 10 − 2·total) when free, else 10; cap 100.

## Review Focus

1. Overlapping leaves of one teacher → refused (no duplicate items).
2. Assigning a teacher who is busy that period (class, leave, other substitute) → refused in the DB, not only hidden.
3. Shortening a leave whose dropped days already had substitutes → those items cancelled and the substitute told.
4. Auto-assign never gives one teacher two items of the same period.
5. Text from the DB (names, subjects, notes) escaped on every screen and print.

## Tasks

1. **Migration ss_substitute** (THK-Academic/db/migrations + D:\Ai\claude\db\migrations): tables, policies, guards, indexes, `private.ss_arranger()`, `private.ss_term()`, `private.ss_busy(u, day, period, except uuid[])`, `private.ss_rank(sub_id)`; RPCs `ss_leave_save(p jsonb)`, `ss_leave_cancel(id)`, `ss_leave_list()`, `ss_candidates(id)`, `ss_assign(id, user, none_note)`, `ss_auto(day)`, `ss_swap(a, b)`, `ss_list(from, to)`, `ss_people()`, `ss_role_set(user, on)`, `ss_dept_set(user, dept)`; push_notify regex adds `sub`. Rolled-back behaviour test = security section 78 + one-block SQL Editor file db/checks/substitute_check.sql.
2. **Page js/substitute.js** (`SUB.page(q)`, pure helpers on `SUB._test`: `tagsOf(c)`, `dayRows(rows, periods)`), routes in app.js (#/sub, #/sub/mine, bell line, notices tag `sub-%`), index.html script + ?v= bump, Student Life main.js forwards `#/sub`. Tests: tags, escaping, no pop-ups.
3. **Checks + docs:** crawl 375 / 768 / 1280 with fake ss data, help_faq, both CLAUDE.md files, commit + push.
