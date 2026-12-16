# จัดสอนแทน + แลกคาบ + แบบฟอร์มลงนามบนจอ — design

Date: 16 Dec 2026 · Status: waiting for the owner's approval
Extends: docs/superpowers/specs/2026-12-09-substitute-teaching-design.md (menu จัดสอนแทน, tables ss_*).

## Intent

The owner sent the school's paper form "แบบฟอร์มจัดสอนแทน/แลกคาบ กรณีลากิจหรือไปราชการหรือศึกษาดูงาน" (แบบจัดสอนแทน-แลกคาบ.pdf, git-ignored) plus rules for how cover should be arranged.
Today the menu only does สอนแทน (another teacher takes the class), ranks with one blended score, and prints a list, not the school's form.
The owner wants the whole paper process inside the site: choose สอนแทน or แลกคาบ per period with good suggestions, lock and auto-arrange, review, publish, then everyone signs the form on screen in their own account and it prints exactly like the paper.

## Owner's decisions (16 Dec 2026)

- Build it into the existing จัดสอนแทน menu, not a separate system.
- **The arranger (ผู้จัดสอนแทน) does all the arranging** (ข). Teachers do not arrange their own cover.
- **Signatures on screen, each person in their own account** (ก): the requester (ผู้ขออนุญาต), every ครูผู้รับแลก / ผู้ปฏิบัติหน้าที่แทน on their row, the หัวหน้ากลุ่มสาระ ("เห็นควรอนุญาต" or other + text), the รองผู้อำนวยการกลุ่มบริหารวิชาการ ("อนุญาต" or other + text). The form prints the deputy's name as (นายยุทธนา กองโค).
- **หัวหน้ากลุ่มสาระ** = a list per กลุ่มสาระ the admin sets on the จัดสอนแทน settings tab (ss_heads), not the lesson-plan checkers (owner, 16 Dec 2026: "ตามที่เสนอ").
- **Swap window** = Mon–Fri of the same week as the leave day, outside the leave, not in the past (owner: "ตามที่เสนอ").
- **Edit after publish** clears that row's signature and the head / deputy signatures; the requester's stays (owner: "ตามที่เสนอ").
- Pages: 2 days → page-1 layout (2 day tables); 3 days → page-2 layout (3 day tables); 4 days → page-1 layout twice, in day order.

## Owner's rules, as given

**สอนแทน:** first teachers of the SAME กลุ่มสาระ who are free in that period; among them consider periods already taught that day, avoid giving many periods in a row, spread the load fairly; only when none fits, other กลุ่มสาระ. Show a ranked list with กลุ่มสาระ, periods that day, consecutive periods, substitute count. Manual pick allowed.

**แลกคาบ** (any กลุ่มสาระ): teacher B and the leave teacher A both teach the same class (ระดับชั้น/ห้อง); B is free in A's period, A is free in B's period, no clash. List EVERY possible option (teacher, subject, room, day, period), several per teacher when there are several.

**Both:** manual and auto, per period or all at once; after auto, alternatives stay visible so the arranger edits without re-running; edit / change / delete; lock periods so auto skips them; candidates refresh after every change; clash check across the normal timetable, substitutes and swaps; when nobody fits, say why; review everything before confirm / publish.

## Goals

1. Each period of a leave is one item with a **kind**: สอนแทน (sub), แลกคาบ (swap) or ไม่จัด (none, with reason) — or still waiting.
2. Ranking in the database follows the owner's order (below), never trusted from the page.
3. Swap options computed in the database, all of them, with the partner's period that the leave teacher will teach instead.
4. Lock per item; auto per item, per day, per leave; auto never touches locked items.
5. One clash check used by assign, swap, auto and publish.
6. Draft → review → publish. Notices go out at publish, not while the arranger is still trying things.
7. Form fields + on-screen signatures in four roles, then a print that matches the PDF page layout.

## Non-goals

- Teachers filing their own leave or choosing their own cover (owner: arranger does it).
- Swapping two periods between two teachers who are both present (only swaps that free the leave teacher's period).
- Counting tt_duties (PLC, ลส.นน., meetings) as busy — data only covers 231 teachers and duties are not classes; kept as a tag only (see Builder calls).
- Holidays, part-day leave, Telegram / LINE.
- Changing Student Life's timetable data. tt_slots stays read-only; a swap lives only in ss_* rows.

## Anti-goals (a failure even if it works)

- Two classes at once for any teacher after publish (A teaching B's period while A has a class, or B covering two rooms).
- A notice storm while the arranger experiments (notices only at publish and on later changes to a published item).
- A signature that can be forged by another account, or a signature that silently stays valid after the item it signed changed.
- Auto overwriting what the arranger chose by hand.

## Data (new / changed)

`ss_leaves` gains the form header (all nullable; filled in the leave dialog):
- `subject_kind` duty | personal | study (ไปราชการ / ลากิจ / ศึกษาดูงาน; maps from today's kind: duty→duty, personal→personal; sick / other stay allowed for the old list but the FORM is only offered for duty / personal / study — the paper form is "กรณีลากิจหรือไปราชการหรือศึกษาดูงาน").
- `order_no`, `order_date` (อ้างถึง คำสั่ง ที่ …/25… สั่ง ณ วันที่, optional).
- `position`, `rank` (ตำแหน่ง, วิทยฐานะ) — prefilled from acad_profiles.position and a new acad_profiles.rank, editable per form.
- `ways` text[] ⊂ {sub, swap, worksheet} = the three ticks of the form.
- `status` gains the form flow: draft (arranging) → published → signed (all signatures in) ; cancelled stays.
- `published_at`, `published_by`.

`ss_subs` gains:
- `kind` sub | swap | none (null = waiting; status keeps waiting / assigned / none / cancelled for the old screens).
- `swap_day`, `swap_period`, `swap_grade`, `swap_room`, `swap_subject` = the partner's class the leave teacher takes instead (swap only).
- `locked` boolean default false.
- `signed_at`, `sign_path` (the partner's / substitute's own signature file).
- `notified_rev` int — last revision the person was told about.

New `ss_signs` (leave_id, role requester | head | deputy, user_id, decision allow | other, note ≤ 200, sign_path, at; unique leave_id + role). RLS select = arranger, the leave teacher, the signer; RESTRICTIVE is_staff; zz_readonly_guard.

New `ss_settings` (id 1): `max_run` (most periods in a row for a substitute, default 3), `deputy_user` (account that signs as รองผอ. วิชาการ), `deputy_name` (printed under the line, default "นายยุทธนา กองโค").

New `ss_heads` (dept, user_id): who signs as หัวหน้ากลุ่มสาระ for each กลุ่มสาระ (several allowed; any one signs). Set on the ตั้งค่า tab by THK-Academic admins.

Signature files: private bucket `ss-signs`, `<leave id>/<role or item id>-<x>.png` uploaded by the signer only while that signature is open; Drive copy like every picture (`จัดสอนแทน/<ปี>/<YYYY-MM>/…`, acad-drive put → bucket copy removed).

## Clash check (one place)

`private.ss_busy(user, day, period, except)` is extended: busy when the person
1. is on leave that day,
2. has a timetable class in that period **unless** that class is itself moved away by a swap item (their own class swapped out),
3. covers another assigned sub item in that period,
4. teaches a swapped-in class in that period (they are the leave teacher taking a partner's class, or the partner taking the leave teacher's).
Every writer (assign, swap, auto, publish) calls it inside the transaction with the items it is changing in `except`, under a row lock of the leave.

## Ranking for สอนแทน (owner's order)

`private.ss_rank(item)` returns, for every staff teacher who is free (busy = '') first and busy ones after (shown greyed with the reason):
1. same กลุ่มสาระ as the leave teacher → before all others (hard tier, not points);
2. within a tier: would NOT exceed `max_run` consecutive teaching periods that day (counting timetable, subs and swaps) → before those who would;
3. then fewer periods that day;
4. then shorter run they would end up in;
5. then fewer substitute periods this term;
6. then name.
Columns returned: dept, same_dept, periods_today, run_if_assigned, subs_term, has_timetable, busy reason. Teachers without a timetable stay listed (tag "ยังไม่มีตารางสอนในระบบ") and auto skips them (as today).

## แลกคาบ options

`private.ss_swap_options(item)`: for the leave teacher A's period (day d, period p, class g/r):
- every timetable class slot of g/r in the current term taught by B ≠ A (a confirmed account), on any weekday day2 within the swap window (default: the same week Mon–Fri, not inside A's leave, not in the past) and period p2,
- where B is free at (d, p) and A is free at (day2, p2) by ss_busy,
- one row per (B, day2, p2) — several per teacher when there are several.
Returned: B, B's dept, B's subject, room, day2 date, p2, time. Empty → the reason list (below).

## When nobody fits — reasons

For an item with no candidate the page shows counts from the database, e.g. "ครูกลุ่มสาระเดียวกัน 8 คน: ติดสอน 6, ลา 1, สอนแทนคาบอื่น 1 · กลุ่มอื่นว่าง 0 · แลกคาบ: ห้องนี้มีครูอื่น 5 คน ไม่ว่างตรงกันทุกคาบในสัปดาห์".

## Auto

`ss_auto(p_leave, p_day default null, p_item default null)`: only items not locked and not yet kind sub/swap set by hand (manual choices are locked automatically when made). Order: earliest day, period. Per item: best สอนแทน candidate (rank 1, free, has timetable); if none, first swap option; if none, leave waiting with the reason. Writes are draft only (no notice). Returns per item the choice + reason. Alternatives stay available because candidates / options are computed live for the dialog.

## Flow and screens (inside จัดสอนแทน)

1. **บันทึกการลา** (arranger): as today + form header fields + the three ticks. Creates draft items (status waiting).
2. **จัดคาบ** (new view of one leave, grouped by day): row per period = time, room, subject, class, current choice (ครูแทน / แลกกับ … วัน … คาบ … / ไม่จัด / รอจัด), lock toggle, buttons เลือกครูแทน · แลกคาบ · ไม่จัด · ล้าง. Top: จัดอัตโนมัติทั้งหมด, per-day จัดอัตโนมัติวันนี้, per-row ⚡. The pick dialog has two tabs สอนแทน (ranked table) / แลกคาบ (all options), refreshed every time it opens.
3. **ตรวจทาน** (review): the form preview with every row; warnings (waiting items, runs over max, teachers without timetable). Button **ยืนยันและประกาศ** = server re-checks every clash, sets published, sends notices: each substitute / partner "คุณมีคาบสอนแทน / แลกคาบ … · แตะเพื่อลงชื่อ", the requester "ลงชื่อผู้ขออนุญาต". Bell lines "รอลงลายมือชื่อ".
4. **Signing:** each signer opens the form (#/sub/form/<leave id>), sees only their own empty line active, draws with the sign pad (same as Student Life's pad), saves. Order: requester and row signers in any order → head (enabled when requester signed) → deputy (enabled when head signed). Head / deputy choose allow / other + text.
5. **Change after publish:** the arranger may still edit a published item; the server clears that item's signature and the head / deputy signatures (they approved the old form), notifies the new / removed people, and the form goes back to waiting for those signatures. Requester's signature stays.
6. **Print:** A4 like the PDF. Days chunked: 1 day → page-1 layout with one table (second table empty), 2 → page 1, 3 → page 2, 4 → page 1 + page 1, 5 → page 2 + page 1, 6 → page 2 + page 2, n → 3s then a final 2 (or one 1). Each day table has the form's rows; more periods than rows → that day table grows (rows added), the page may run to a second sheet. Signatures printed as images; names under every line; ( ) ticks filled.

## Rights

- Arrange, auto, publish, lock, edit: `private.ss_arranger()` only.
- Sign row: the item's sub_user / partner only, published only.
- Sign requester: leave user_id only.
- Sign head: in ss_heads for the requester's dept (or acad_admin as fallback when the dept has no head — builder call, logged).
- Sign deputy: ss_settings.deputy_user only (acad_admin cannot replace).
- Every RPC definer, search_path '', no anon; tables select-only + guard; acad_history lines for publish / sign / edit-after-publish.

## Approaches considered

1. **Extend ss_subs with kind / swap fields and add a signing layer (chosen).** Reuses the day table, bell, report and history; one clash function.
2. Separate tables for swaps (ss_swaps) beside ss_subs: cleaner rows but two places to check clashes and two lists to merge on every screen.
3. Generate the paper form only (print, sign with pen): smallest, but the owner chose on-screen signatures in own accounts.

## Builder calls (owner may change)

- `max_run` = 3 periods in a row.
- tt_duties not busy; shown as a tag "มีภาระงาน <label>" in the ranking.
- Head fallback: when no ss_heads for the dept, a THK-Academic admin may sign as head (printed with their own name).
- Old leaves (before this change) keep working on the old screens; the form is offered only for leaves created after release.
- Kinds sick / other: no form (paper form does not cover them), items still arranged.
