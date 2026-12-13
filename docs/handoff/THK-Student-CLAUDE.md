# THK-Student — เว็บนักเรียน (กระดานกลางของนักเรียน) · handoff notes

Copy this file as `CLAUDE.md` into the new folder `D:\Ai\claude\THK-Student`. Read it first; it says what the owner asked for, what is decided, what is still open and what to build first.
Written 13 Dec 2026 by the THK-Academic session. UI text is Thai; notes are English. **Reply to the owner in Thai, always.**

## What it is and why (owner, 12–13 Dec 2026)

- One website for **students** of โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม. Owner's words: "นักเรียนเป็นศูนย์กลางในการรับข่าวสาร หรือฝั่งไหนอยากให้นักเรียนทำอะไร อยากให้จบแค่แอปเดียวในฝั่งนักเรียน" and "ติ๊กได้ว่าจะให้เว็บไหนไปแสดงที่หน้านักเรียน".
- The school has separate sites by separate developers: **Student Life** (student affairs: behaviour score, leave pass, lost & found, nurse…; https://student69-debug.github.io/Student-Affairs---Thk/) and **THK-Academic** (academic: supervision, timetable, substitute teaching, lesson plans, TK Online Classroom; https://student69-debug.github.io/THK-Academic/). Later maybe more (THK-Repair exists for staff).
- THK-Student is the **neutral hub**: every site puts "cards" for students on a shared board in the shared database; THK-Student draws them. Nobody edits another site's code.
- **Owner's iron rule:** "เว็บคนพัฒนาคนละคน จะต้องไม่ไปยุ่งเกี่ยวกับเว็บของคนนั้นๆ". This folder = THK-Student only. Never edit Student Life / THK-Academic code. Talk to them only through database contracts (tables / functions) and links.

## Still open — ask the owner before building

1. **Name** — proposed THK-Student (address student69-debug.github.io/THK-Student/). Not confirmed.
2. **Round 1 list** — proposed below. Not confirmed.
3. **Who are THK-Student's admins** (who ticks sites / card kinds on). Proposal: its own flag `profiles.app_access.hub_admin` set on its own admin page (each site has its own admins — never reuse Student Life role admin or THK-Academic `acad_admin`). The first admin must be set once by SQL on the owner's request.
4. Whether Student Life's own student page stays the main student page or THK-Student replaces it for students (the school decides and announces).
5. **The GitHub repo**: `gh` is not installed on this PC — the owner creates an empty PUBLIC repo `student69-debug/THK-Student`, then Claude adds the remote, pushes, and the owner turns on Pages (branch main, folder root). **Must be under student69-debug** so it shares the github.io origin (= shared sign-in, below).

## Proposed round 1

- Student sign-in (รหัสนักเรียน + เลขประจำตัวประชาชน), same account as Student Life.
- The board: cards for the signed-in student (own room / grade / whole school / just them), grouped per site, newest / pinned first.
- First card kind: **กลุ่ม LINE ห้องเรียน** (THK-Academic, from TK Online Classroom).
- Tiles to each site's own student page (Student Life student page; THK-Academic) — no new sign-in needed.
- Admin page (THK-Student admins): tick each site on / off, preview what a room sees.
- Not in round 1: read / unread, push for new cards, a page to write announcements, forms inside cards.

## Design already approved in principle (spec: THK-Academic/docs/superpowers/specs/2026-12-12-student-hub-design.md)

The spec was written when the board was going to live inside Student Life's student page; the owner then chose a separate site. Changes: the renderer and the site on / off switch live in THK-Student; site switch belongs to THK-Student admins.

### Database (shared Supabase project `rkgieumuwmsfjczradir`, Postgres 17)
- `public.hub_sites` (site pk: `life`, `academic`, …; name; enabled default true). Switch: THK-Student admins.
- `public.hub_kinds` (site, kind, label, enabled, by_*; pk site + kind). Switch: that site's own admins (THK-Academic: `private.acad_admin()`; Student Life: its role admin) and THK-Student admins.
- `public.hub_cards` (id, site, kind, key — unique site + kind + key so a site updates instead of duplicating; audience `all|grade|room|student` + grade / room / student_id; title ≤ 80; body ≤ 500; buttons jsonb ≤ 3 `{label ≤ 30, url ^https://}`; starts_at / ends_at; sort; by_*).
- `public.hub_my_cards()` (SECURITY DEFINER, `set search_path = ''`, role `parent` only) → cards for each linked studying child (`public.parent_links` → `public.students` status 'studying') where site and kind are enabled and now is inside starts / ends. Return only card fields + which child (first name, grade, room). Nothing else about the student.
- `public.hub_preview(grade, room)` (staff) · `public.hub_site_set(site, on)` · `public.hub_kind_set(site, kind, on)`.
- Cards are written only by each site's own database code (its triggers / definer functions). **First card source** (needs the THK-Academic side's OK because `ol_rooms` is their table — ask the owner, who also owns THK-Academic): a trigger on `public.ol_rooms` upserts `hub_cards (site 'academic', kind 'line_group', key 'g/r', audience room, button "เข้ากลุ่ม LINE ห้องเรียน")`, delete → delete. Until then THK-Student can call the existing `public.ol_my_class()` (role parent; returns [{name, g, r, url}] for own linked children only) as a stopgap.

## How it works (copy THK-Academic's set-up)

- Plain HTML / CSS / JS, no build, GitHub Pages; a push to `main` = the deploy.
- Copy from THK-Academic (read its CLAUDE.md for details): `css/styles.css` + `js/ui.js` (originally Student Life's), `js/version.js` (new-version bar; change sessionStorage key to `stu-reloaded-for`, window name `StuVersion`), `js/config.js` (Supabase URL + **publishable key only**), the sign-in code in THK-Academic `js/app.js` (`studentSignIn` + `studentScreen`), `tools/crawl.sh` / `tools/crawl.html` (layout crawl with a fake database), `tests/run.mjs` style.
- **Sign-in:** POST `<supabaseUrl>/functions/v1/parent-activate` with `{studentId, cid}` + header apikey → `{token}` → `sb.auth.verifyOtp({ token_hash, type: 'email' })`. 401 = wrong id / number, 429 = locked (5 wrong per student), 403 = not studying; retry only on 5xx / network. Set localStorage `sa-remember` = '1' (shared auth storage logic: keep identical to Student Life's / THK-Academic's custom storage). Account = hidden `p<id>@parents.thk-student-affairs.invalid`, profiles.role `parent`, linked by `parent_links`. One github.io origin = one session for all three sites: signing out anywhere signs out everywhere.
- Accept only role `parent` (students / parents); staff go to their own sites (show a link).
- Push later: `push_subs.app` today allows `life | academic`; THK-Student would need `student` + routing in `private.push_notify` (both THK-Academic-owned objects → ask first). Its service worker must use its OWN Cache Storage names (e.g. `thk-stu-badge`, `thk-stu-static`), never `sa-*` / `thk-acad-*`.

## Rules (shared with the other sites — all apply)

- **Security:** RLS on every new table, policies `to authenticated` only, RESTRICTIVE policy, `zz_readonly_guard` trigger (`create trigger zz_readonly_guard before insert or update or delete on public.<t> for each statement execute function private.readonly_guard();`), select grants only, writes through SECURITY DEFINER RPCs with `search_path = ''` that check the role themselves, **anon gets nothing**. Test each role in a rolled-back transaction; when execute_sql / apply_migration is declined, don't retry — write the SQL file + a one-block check (`do $$ … raise exception 'ROLLED BACK%', r; end $$;`) for the owner's SQL Editor. Check `'search_path=""' = any(proconfig)`, never text LIKE. Run Supabase advisors (accepted kind: "authenticated can call a definer function"; the anon list must not grow).
- **Never** put student data, national ids, LINE invite links, secrets or spreadsheets in git (the repo is public) or in chat. Match names by md5 hash computed on the PC if a file must be matched.
- **Responsive every change:** 375 / 768 / 1280 px, nothing wider than the screen, buttons ≥ 44 px on phones, dialogs = full-screen sheet on phones closed only by ✕ / ยกเลิก, no browser confirm / alert / prompt (use UI.confirm). Name the widths in the reply.
- **Every css / js / img link carries the same `?v=` stamp, bumped on every deploy (version.js too).**
- **Changelog / history tab** on every user-visible change; **help bot**: add Thai Q&A to `public.help_faq` (migration help_faq_<topic>) and test samples with `private.help_find` (score ≥ 0.4).
- Migrations: save as `db/migrations/<version>_<name>.sql` here AND in `D:\Ai\claude\db\migrations\` (local private git; commit there too).
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. After push, wait ~1 min and check the live site.
- Keep this CLAUDE.md updated with every change (what exists, decisions, what is not tested).

## What to do first in this folder

1. Ask the owner the 5 open questions above (one message, short).
2. After answers: write the round-1 design (adjust the spec above), get "อนุมัติ", then a plan, then build: repo skeleton → sign-in → board with the LINE card (via `ol_my_class` stopgap or the hub tables) → admin ticks → tests / crawl / help / deploy.
