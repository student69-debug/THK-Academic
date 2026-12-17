-- security section 111 (17 Dec 2026): จัดสอนแทน confirm / ไม่อนุมัติ. One block, ends with an error on purpose (ROLLED BACK + PASS / FAIL).
-- Run by Claude via execute_sql 17 Dec 2026: 8 PASS (owner may arrange, owner cannot act as head, deny needs a reason,
-- deny → draft + signatures cleared + reason kept, teacher + row teacher told, a draft cannot be signed, confirm again clears the
-- reason, definer / search_path / no anon). The block itself is in the session log; it builds a synthetic leave as the table owner.
select 'see header' as note;
