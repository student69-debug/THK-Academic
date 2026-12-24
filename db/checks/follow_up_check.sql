-- security section 114: TK Follow Up to Success (fu_*). Real accounts, one do-block, ends with an error that lists the results and rolls everything back. 24 Dec 2026: no FAIL.
do $$
declare r text := ''; v uuid; a uuid; e uuid; pa uuid; t uuid; hd uuid; oh uuid; o uuid; dp text; rm text; orm text; h jsonb; c jsonb; ro jsonb; b jsonb; x jsonb; id uuid; id2 uuid; n int; q jsonb;
begin
  select f.id into v from public.fu_rounds f limit 1;
  select p.id into a from public.profiles p where coalesce((app_access->>'acad_admin')::boolean,false) and staff_status='active' and role<>'executive' limit 1;
  select p.id into e from public.profiles p where role='executive' and staff_status='active' and not coalesce((app_access->>'acad_admin')::boolean,false) limit 1;
  select p.id into pa from public.profiles p where role='parent' limit 1;
  select p.id, s.dept, ft.room, sh.user_id into t, dp, rm, hd from private.fu_teach('2/2569') ft join public.profiles p on p.id=ft.user_id join public.ss_people s on s.user_id=p.id join public.ss_heads sh on sh.dept=s.dept and sh.user_id<>p.id
   where p.role='teacher' and p.staff_status='active' and not coalesce((p.app_access->>'acad_admin')::boolean,false) and not exists (select 1 from public.acad_menu_admins m where m.user_id in (p.id,sh.user_id)) and not exists (select 1 from public.ss_heads k where k.user_id=p.id)
     and exists (select 1 from public.profiles hp where hp.id=sh.user_id and not coalesce((hp.app_access->>'acad_admin')::boolean,false)) limit 1;
  select k.user_id into oh from public.ss_heads k join public.profiles p on p.id=k.user_id where k.dept<>dp and k.user_id<>hd and p.role<>'admin' and not coalesce((p.app_access->>'acad_admin')::boolean,false) and not exists (select 1 from public.acad_menu_admins m where m.user_id=k.user_id) limit 1;
  select p.id into o from public.profiles p where role='teacher' and staff_status='active' and p.id<>t and not coalesce((app_access->>'acad_admin')::boolean,false) and not exists (select 1 from public.ss_heads k where k.user_id=p.id) and not exists (select 1 from public.acad_menu_admins m where m.user_id=p.id) limit 1;
  select s.grade||'/'||s.room into orm from public.students s where s.grade||'/'||s.room not in (select ft.room from private.fu_teach('2/2569') ft where ft.user_id=t) limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub',t,'role','authenticated')::text, true); set local role authenticated;
  h := public.fu_home(); r:=r||'rooms '||jsonb_array_length(h->'rooms')||' head '||(h->>'head' is not null)||'; ';
  c := public.fu_course_save(' ค99901 ','วิชาทดสอบ',1.5); 
  begin perform public.fu_course_save('คณิต','x',1); r:=r||'bad code FAIL; '; exception when others then r:=r||'.'; end;
  ro := public.fu_roster(v,array[rm]); r:=r||'roster '||jsonb_array_length(ro)||' keys '||(select string_agg(k,',') from jsonb_object_keys(ro->0) k)||'; ';
  begin perform public.fu_roster(v,array[orm]); r:=r||'other room roster FAIL; '; exception when others then r:=r||'other room refused; '; end;
  b := jsonb_build_object('round',v,'kind','score','course',c->>'id','rooms',jsonb_build_array(rm),'score_type','both','pre_full',20,'pre_min',10,'mid_full',20,'mid_min',10,'none',false,'rows',jsonb_build_array(jsonb_build_object('s',ro->0->>'id','pre',5,'mid',12,'cause','ก','fix','ข')));
  begin perform public.fu_report_save(b); r:=r||'closed FAIL; '; exception when others then r:=r||'closed refused; '; end;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true); set local role authenticated;
  perform public.fu_round_save(jsonb_build_object('id',v,'open_score',true,'open_time',true,'due','2027-01-10')); r:=r||'notify '||public.fu_notify(v)||'; ';
  perform set_config('request.jwt.claims', json_build_object('sub',t,'role','authenticated')::text, true);
  x := public.fu_report_save(b); id := (x->>'id')::uuid; r:=r||'draft '||(x->>'status')||' n '||(x->>'n')||'; ';
  foreach q in array array[b||'{"rows":[]}', b||jsonb_build_object('rows',jsonb_build_array((b->'rows'->0)||'{"pre":15,"mid":15}')), b||jsonb_build_object('rows',jsonb_build_array((b->'rows'->0)||'{"pre":25}')), b||jsonb_build_object('rows',jsonb_build_array((b->'rows'->0)||'{"cause":""}')), b||jsonb_build_object('rows',jsonb_build_array((b->'rows'->0)||'{"s":"00000"}')), b||'{"none":true}', b||'{"pre_min":30}', b||jsonb_build_object('rooms',jsonb_build_array(orm)), b||'{"pre_full":"abc"}'] loop
    begin perform public.fu_report_save(q||jsonb_build_object('id',id,'seen',x->>'updated_at','send',true)); r:=r||'BAD ACCEPTED '||left(q::text,60)||'; '; exception when others then r:=r||'.'; end; end loop;
  begin perform public.fu_report_save(b); r:=r||'duplicate FAIL; '; exception when others then r:=r||' duplicate refused; '; end;
  begin perform public.fu_report_save(b||jsonb_build_object('id',id,'seen','2020-01-01')); r:=r||'stale FAIL; '; exception when others then r:=r||'stale '||sqlstate||'; '; end;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub',hd,'role','authenticated')::text, true); set local role authenticated;
  begin perform public.fu_report(id); r:=r||'head reads draft FAIL; '; exception when others then r:=r||'draft hidden from head; '; end;
  perform public.fu_criteria_set(v,dp,60,null);
  begin perform public.fu_criteria_set(v,'กลุ่มอื่น',60,null); r:=r||'other dept criteria FAIL; '; exception when others then r:=r||'other dept refused; '; end;
  begin perform public.fu_round_save(jsonb_build_object('id',v,'open_score',false)); r:=r||'head round FAIL; '; exception when others then r:=r||'head round refused; '; end;
  perform set_config('request.jwt.claims', json_build_object('sub',t,'role','authenticated')::text, true);
  x := public.fu_report_save(b||jsonb_build_object('id',id,'seen',x->>'updated_at','send',true)); r:=r||'sent '||(x->>'status')||' min from 60% = '||(x->>'pre_min')||' mid own '||(x->>'mid_min')||'; ';
  begin perform public.fu_report_save(b||jsonb_build_object('id',id,'seen',x->>'updated_at')); r:=r||'edit sent FAIL; '; exception when others then r:=r||'sent locked; '; end;
  x := public.fu_report_save(jsonb_build_object('round',v,'kind','time','course',c->>'id','rooms',jsonb_build_array(rm),'total_periods',60,'done_periods',30,'rows',jsonb_build_array(jsonb_build_object('s',ro->0->>'id','absent',9,'cause','ก','fix','ข')),'send',true)); r:=r||'time '||(x->>'status')||'; ';
  begin perform 1 from public.fu_rows; r:=r||'rows table FAIL; '; exception when others then r:=r||'tables closed; '; end;
  begin perform public.fu_status(v); r:=r||'teacher status FAIL; '; exception when others then r:=r||'teacher status refused; '; end;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub',o,'role','authenticated')::text, true); set local role authenticated;
  begin perform public.fu_report(id); r:=r||'other teacher reads FAIL; '; exception when others then r:=r||'other teacher refused; '; end;
  begin perform public.fu_report_action(id,'return','xxx'); r:=r||'other returns FAIL; '; exception when others then r:=r||'.'; end;
  perform set_config('request.jwt.claims', json_build_object('sub',oh,'role','authenticated')::text, true);
  begin perform public.fu_report(id); r:=r||'other head reads FAIL; '; exception when others then r:=r||'other head refused; '; end;
  r:=r||'other head sees '||jsonb_array_length(public.fu_status(v)->'reports')||' reports; ';
  perform set_config('request.jwt.claims', json_build_object('sub',e,'role','authenticated')::text, true);
  r:=r||'exec sees '||jsonb_array_length(public.fu_status(v)->'reports')||'; '; begin perform public.fu_report_action(id,'return','xxxx'); r:=r||'exec return FAIL; '; exception when others then r:=r||'exec return refused; '; end;
  perform set_config('request.jwt.claims', json_build_object('sub',hd,'role','authenticated')::text, true);
  x := public.fu_status(v); r:=r||'head sees '||jsonb_array_length(x->'reports')||' reports, people '||jsonb_array_length(x->'people')||'; '; perform public.fu_report_action(id,'return','แก้คะแนนเลขที่ 1'); perform public.fu_rooms_set('2/2569',t,array[orm]);
  perform set_config('request.jwt.claims', json_build_object('sub',t,'role','authenticated')::text, true);
  x := public.fu_report(id); r:=r||'after return '||(x->>'status')||' note ok '||(x->>'note' is not null)||' added room roster '||jsonb_array_length(public.fu_roster(v,array[orm]))||'; ';
  perform public.fu_report_action(id,'delete');
  perform set_config('request.jwt.claims', json_build_object('sub',pa,'role','authenticated')::text, true);
  begin perform public.fu_home(); r:=r||'parent FAIL; '; exception when others then r:=r||'parent refused; '; end;
  reset role;
  r:=r||'notices '||(select count(*) from public.acad_notices where tag like 'fu-%')||' life '||(select count(*) from public.notices where tag like 'fu-%')||' with id '||(select count(*) from public.acad_notices where tag like 'fu-%' and body ~ '[0-9]{5}' and body !~ 'ค99901')||'; bad grants '||(select count(*) from pg_proc p2 join pg_namespace s on s.oid=p2.pronamespace where p2.proname like 'fu\_%' and (has_function_privilege('anon',p2.oid,'execute') or (s.nspname='private' and has_function_privilege('authenticated',p2.oid,'execute')) or not ('search_path=""'=any(p2.proconfig))));
  raise exception 'ROLLED BACK %', r;
end $$;
