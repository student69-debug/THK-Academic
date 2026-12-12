# กระดานกลางหน้านักเรียน (Student Hub) — design

Date: 12 Dec 2026 · Owner request: "นักเรียนเป็นศูนย์กลางในการรับข่าวสารหรือฝั่งไหนอยากให้นักเรียนทำอะไร อยากให้จบแค่แอปเดียวในฝั่งนักเรียน" + "ติ๊กได้ว่าจะให้เว็บไหนไปแสดงที่หน้านักเรียน" → "ออกแบบกระดานกลางเลย".

## Intent
Students open ONE page and see everything every school site wants them to see or do. Each site puts cards on a shared board in the shared database; nobody edits another developer's code after a one-time renderer in the student page. Admins tick which cards show.

## Goals
- One card format every site can send: title, short text, up to 3 link buttons, who sees it, when it shows.
- Ticks: a whole site on / off, and each card kind of a site on / off.
- A student sees only cards meant for them (themself, their room, their grade, the whole school) — decided in the database.
- First card kind: THK-Academic "กลุ่ม LINE ห้องเรียน" (from TK Online Classroom), kept in step automatically.

## Non-goals (round 1)
- Forms inside cards (hand-in, quizzes): a card button opens that site's own page (same sign-in, no new login).
- Read / unread marks, push notifications for new cards, a manual announcement composer — later rounds.
- Moving Student Life's existing student-page features into cards.

## Anti-goals
- A card shows to a student it is not meant for, or a parent account sees another child's cards.
- A site can put cards under another site's name or switch another site's cards.
- A card button runs code (only https links).

## Approaches considered
1. **Data cards in the shared database + one generic renderer in the student page (chosen).** Sites send data, the page draws every card the same way. One-time work on the Student Life side, then no cross-site code changes.
2. Each site gets its own hand-made card in the Student Life page: every new feature needs the Student Life developer again; breaks "don't touch each other's site".
3. Make THK-Academic's student screen the hub and copy Student Life features in: duplicates whole systems; rejected by the separation rule.

## Design

### Database (built by THK-Academic side, shared project)
- `public.hub_sites` — site (`life`, `academic`, later others), name, `enabled`. Site switch = **Student Life admins** (the board lives in their page).
- `public.hub_kinds` — site, kind, label, `enabled`, by_*. Kind switch = **that site's own admins** (THK-Academic: `private.acad_admin()`; Student Life: role admin).
- `public.hub_cards` — id, site, kind, key (unique per site + kind + key, so a site updates its card instead of adding a new one), audience `all | grade | room | student` + grade / room / student_id, title ≤ 80, body ≤ 500, buttons jsonb ≤ 3 `{label ≤ 30, url ^https://…}`, starts_at / ends_at, sort, by_*.
- RLS on all three, no direct writes, `zz_readonly_guard`, history lines.
- `public.hub_my_cards()` (definer, role parent only) → cards for each linked studying child where site AND kind are enabled and now is inside starts / ends; grouped per child; nothing else about the student.
- `public.hub_preview(grade, room)` (definer, staff) → what a student of that room would see (for checking).
- `public.hub_kind_set(site, kind, on)` / `public.hub_site_set(site, on)` with the rights above.
- Cards are written only by each site's own database code (definer triggers / RPCs). Round 1: a trigger on `ol_rooms` keeps one card per room (`academic / line_group / key g/r`, audience room, button "เข้ากลุ่ม LINE"); deleting the link deletes the card.

### THK-Academic pages
- ผู้ดูแลเว็บ → section "การ์ดในหน้านักเรียน": list of THK-Academic card kinds with on / off ticks + a room preview.
- THK-Academic's student screen shows `hub_my_cards()` too (all sites' cards), so the board works and can be checked before the Student Life page has its renderer.

### Student Life page (one-time, done by the Student Life developer)
- Call `hub_my_cards()`, draw a card list: site label, title, text, buttons (https, new tab; `line.me/…/ti/…` may open the LINE app). All text escaped.
- Site on / off ticks in their admin settings via `hub_site_set`.
- A handoff note (docs/student-hub-for-student-life.md) explains the function, the JSON shape and the rules.

## Left to the builder
Exact column names, sort order (sort then newest), the empty-board text, admin screen layout, the handoff note wording.

## Builder's calls (owner may change)
Site switch belongs to Student Life admins; kind switch to each site's admins; new sites start enabled; cards with no end date stay until removed; up to 3 buttons; https-only buttons.
