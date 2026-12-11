-- Notification titles follow the menu rename "นิเทศบรรยากาศห้องเรียน" (11 Dec 2026). Patched in place; each patch must change the text.
-- Drive folder names (drive_sync_target) are NOT changed, so photos keep landing in the existing folders.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.sv_room_save'::regproc);
  n := replace(d, '''นิเทศห้องเรียน: พบเรื่องที่ต้องปรับปรุง''', '''นิเทศบรรยากาศห้องเรียน: พบเรื่องที่ต้องปรับปรุง''');
  if n = d then raise exception 'sv_room_save: title not found'; end if;
  execute n;
  d := pg_get_functiondef('public.sv_room_fix'::regproc);
  n := replace(d, '''นิเทศห้องเรียน: แก้ไขแล้ว''', '''นิเทศบรรยากาศห้องเรียน: แก้ไขแล้ว''');
  if n = d then raise exception 'sv_room_fix: title not found'; end if;
  execute n;
end $$;
