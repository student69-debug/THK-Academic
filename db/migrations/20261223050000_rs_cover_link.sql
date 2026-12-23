-- วิจัยในชั้นเรียน: link for making the cover page (Canva) per term + school form files served by the site itself (files/research/...).
-- The link itself is NOT here (public repo, it is a Canva share link): an admin sets it in ตั้งค่า.
alter table public.rs_terms add column cover_url text
  check (cover_url ~ '^https://(canva\.link|www\.canva\.com)/[A-Za-z0-9/_.~?=&%+-]+$' and length(cover_url) <= 500);
do $$
declare s text; n text;
  r text[][] := array[
    [$x$insert into public.rs_terms (term, rubric, by_name)$x$, $x$insert into public.rs_terms (term, rubric, forms, cover_url, by_name)$x$],
    [$x$order by x.created_at desc limit 1), '[]'::jsonb), v_me);$x$,
     $x$order by x.created_at desc limit 1), '[]'::jsonb),
      coalesce((select x.forms from public.rs_terms x order by x.created_at desc limit 1), '[]'::jsonb),
      (select x.cover_url from public.rs_terms x order by x.created_at desc limit 1), v_me);$x$],
    [$x$if coalesce(f->>'path', '') !~ '^forms/[a-z0-9-]{1,40}\.(pdf|docx|doc)$' or length(coalesce(f->>'name', '')) not between 1 and 200
         or not exists (select 1 from storage.objects o where o.bucket_id = 'research' and o.name = f->>'path') then$x$,
     $x$if length(coalesce(f->>'name', '')) not between 1 and 200 or not (coalesce(f->>'path', '') ~ '^files/research/[a-z0-9-]{1,40}\.(pdf|docx)$'
         or (coalesce(f->>'path', '') ~ '^forms/[a-z0-9-]{1,40}\.(pdf|docx|doc)$' and exists (select 1 from storage.objects o where o.bucket_id = 'research' and o.name = f->>'path'))) then$x$],
    [$x$  if p ? 'open' and$x$,
     $x$  if p ? 'cover_url' and nullif(btrim(p->>'cover_url'), '') is distinct from t.cover_url then
    if length(p->>'cover_url') > 500 or btrim(coalesce(p->>'cover_url', '')) !~ '^(https://(canva\.link|www\.canva\.com)/[A-Za-z0-9/_.~?=&%+-]+)?$' then
      raise exception 'ใช้ลิงก์ของ Canva เท่านั้น (https://canva.link/… หรือ https://www.canva.com/…)' using errcode = '22023'; end if;
    update public.rs_terms set cover_url = nullif(btrim(p->>'cover_url'), '') where term = v_term;
    perform private.acad_log('rs', 'แก้ลิงก์สร้างหน้าปก', 'ภาค ' || v_term, v_term);
  end if;
  if p ? 'open' and$x$]];
begin
  select replace(prosrc, chr(13), '') into s from pg_proc where oid = 'public.rs_term_save(jsonb)'::regprocedure;
  for i in 1..array_length(r, 1) loop
    n := replace(s, r[i][1], r[i][2]);
    if n = s then raise exception 'rs_term_save pattern % not found', i; end if;
    s := n;
  end loop;
  execute format('create or replace function public.rs_term_save(p jsonb) returns jsonb language plpgsql security definer set search_path = %L as %s', '', quote_literal(s));
end $$;
update public.rs_terms set forms = forms || '[{"path":"files/research/report-form-2569.docx","name":"แบบฟอร์มเล่มรายงานวิจัย 2569 (Word แก้ไขได้).docx","size":30000},{"path":"files/research/report-form-2569.pdf","name":"แบบฟอร์มเล่มรายงานวิจัย 2569.pdf","size":110958}]'::jsonb
 where term = '2/2569' and not forms::text like '%files/research/%';
