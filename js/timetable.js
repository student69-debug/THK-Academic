/* THK-Academic: ตารางสอน (tt_periods / tt_slots / tt_teachers). Staff read; only the admin confirms teacher names
   (tt_teacher_set), which also fills teacher_subjects for Student Life's behaviour scope. */
(function () {
  const { esc, icon } = UI;
  const DAYS = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์'];
  let term = null, periods = [], names = null, taught = null;
  // printed name -> "วิชา, วิชา · ม.1–ม.2" so admins can tell who a short name is (owner, 16 Dec 2026)
  const taughtText = (rows) => {
    const m = new Map();
    rows.forEach((x) => { if (!x.teacher) return; const o = m.get(x.teacher) || { s: new Set(), g: new Set() }; if (x.subject) o.s.add(x.subject); o.g.add(Number(x.grade)); m.set(x.teacher, o); });
    const out = new Map();
    m.forEach((o, k) => { const s = [...o.s], g = [...o.g].sort((a, b) => a - b);
      out.set(k, `${s.slice(0, 3).join(', ')}${s.length > 3 ? ` +${s.length - 3}` : ''}${g.length ? ` · ม.${g[0]}${g.length > 1 ? `–ม.${g[g.length - 1]}` : ''}` : ''}`); });
    return out;
  };
  async function loadTaught() {
    if (taught) return taught;
    const rows = [];
    for (let from = 0; ; from += 1000) {   // the API returns at most 1000 rows a call
      const { data, error } = await Store.sb.from('tt_slots').select('teacher,subject,grade').eq('year', term.year).eq('term', term.term).eq('kind', 'class')
        .order('teacher').order('day').order('period').order('grade').order('room').range(from, from + 999);
      if (error) throw error;
      rows.push(...data); if (data.length < 1000) break;
    }
    return (taught = taughtText(rows));
  }

  async function base() {
    if (term) return;
    const { data, error } = await Store.sb.from('tt_periods').select('year,term,period,starts,ends').order('year', { ascending: false }).order('term', { ascending: false }).order('period');
    if (error) throw error;
    if (!data || !data.length) return;
    term = { year: data[0].year, term: data[0].term };
    periods = data.filter((p) => p.year === term.year && p.term === term.term);
  }
  async function loadNames() {
    if (names) return names;
    const { data, error } = await Store.sb.from('tt_teachers').select('name,user_id,confirmed').eq('year', term.year).eq('term', term.term).order('name');
    if (error) throw error;
    return (names = data || []);
  }
  const hm = (t) => String(t || '').slice(0, 5);
  const HR_ACT = ['ลส.นน.', 'ประชุมระดับ', 'ชุมนุม'];

  // ---- timetable of a chosen week (owner, 19 Dec 2026): the master timetable stays; substitutions / swaps of that week
  // (ss_list) are laid over it, from the moment the partner signed (badge รออนุมัติ until the deputy signs = อนุมัติแล้ว)
  const pad2 = (n) => String(n).padStart(2, '0');
  const iso = (dt) => `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  const weekOf = (d) => { const dt = new Date(d + 'T00:00:00'); dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    return [0, 1, 2, 3, 4].map((i) => { const x = new Date(dt); x.setDate(dt.getDate() + i); return iso(x); }); };
  const shownChange = (x) => x.status === 'assigned' && (x.kind === 'sub' || x.kind === 'swap') && !!x.sub_user
    && (x.need_sign ? !!x.signed_at : !(x.form && x.flow === 'draft'))
    && (!x.exception || x.flow === 'signed');   // C4 (19 Dec 2026): an exception period shows only after every approval
  // who = { g, r } (class view) or { uids: Set } (teacher view); week = 5 ISO dates Mon–Fri
  function overlay(slots, changes, week, who) {
    const at = new Map(slots.map((s) => [s.day + ':' + s.period, s]));
    const dow = (d) => week.indexOf(String(d).slice(0, 10)) + 1;   // 0 = not this week
    const mine = (u) => who.uids && who.uids.has(u);
    const cls = (g, r) => who.g != null && +g === +who.g && +r === +who.r;
    const put = (d, p, v) => { const k = d + ':' + p, o = at.get(k) || { day: d, period: p, kind: 'class' }; at.set(k, { ...o, ...v }); };
    const sd = (d) => DAYS[dow(d)] || UI.fmtDate(d);
    changes.filter(shownChange).forEach((x) => {
      const st = x.need_sign ? (x.flow === 'signed' ? 'อนุมัติแล้ว' : 'รออนุมัติ') : '';
      const d1 = dow(x.day), d2 = x.kind === 'swap' ? dow(x.swap_day) : 0, tag = x.kind === 'swap' ? 'แลกคาบ' : 'สอนแทน';
      if (x.kind === 'sub' && d1) {
        if (cls(x.grade, x.room)) put(d1, x.period, { who: x.sub_name, chg: tag, st });
        if (mine(x.orig_user)) put(d1, x.period, { away: `${x.sub_name || ''} สอนแทน`, chg: tag, st });
        if (mine(x.sub_user)) put(d1, x.period, { kind: 'class', subject: x.subject, grade: x.grade, room: x.room, place: x.place, away: null, chg: tag, st });
      }
      if (x.kind === 'swap') {
        if (d1 && cls(x.grade, x.room)) put(d1, x.period, { subject: x.swap_subject, who: x.sub_name, chg: tag, st });
        if (d2 && cls(x.swap_grade, x.swap_room)) put(d2, x.swap_period, { subject: x.subject, who: x.orig_name, chg: tag, st });
        if (d1 && mine(x.orig_user)) put(d1, x.period, { away: `แลกไปสอน${sd(x.swap_day)} คาบ ${x.swap_period}`, chg: tag, st });
        if (d1 && mine(x.sub_user)) put(d1, x.period, { kind: 'class', subject: x.swap_subject, grade: x.grade, room: x.room, place: x.place, away: null, chg: tag, st });
        if (d2 && mine(x.orig_user)) put(d2, x.swap_period, { kind: 'class', subject: x.subject, grade: x.swap_grade, room: x.swap_room, place: x.swap_place || null, away: null, chg: tag, st });
        if (d2 && mine(x.sub_user)) put(d2, x.swap_period, { away: `แลกไปสอน${sd(x.day)} คาบ ${x.period}`, chg: tag, st });
      }
    });
    return [...at.values()];
  }
  async function weekChanges(week) {
    try { return (await Store.rpc('ss_list', { p_from: week[0], p_to: week[4] })) || []; } catch (e) { UI.toast('โหลดรายการสอนแทน / แลกคาบไม่สำเร็จ: ' + e.message, 'error'); return []; }
  }

  // days × periods grid; cell text depends on the view (class view shows the teacher, teacher view the class)
  function grid(slots, byTeacher, week) {
    // every period of the school day like the printed timetable (owner, 12 Dec 2026: a free first period must still show);
    // shortcut: day = periods 0–9 (10–11 had no slots in 2/2569), later periods only when this grid uses them
    const used = periods.filter((p) => p.period <= 9 || slots.some((s) => s.period === p.period));
    const at = new Map(slots.map((s) => [s.day + ':' + s.period, s]));
    const cell = (s) => {
      if (!s) return '<td></td>';
      if (s.kind === 'break') return '<td class="tt-break">พัก</td>';
      if (s.kind === 'homeroom') return `<td class="tt-break">โฮมรูม${byTeacher && s.grade ? `<div class="small">ม.${s.grade}/${s.room}</div>` : ''}</td>`;
      const tag = s.chg ? `<div class="tt-chg${s.st === 'รออนุมัติ' ? ' wait' : ''}">${esc(s.chg)}${s.st ? ' · ' + esc(s.st) : ''}</div>` : '';
      if (s.away) return `<td class="tt-away"><s>${esc(s.subject || '')}</s>${byTeacher && s.grade ? `<div class="small">ม.${esc(s.grade)}/${esc(s.room)}</div>` : ''}<div class="small">${esc(s.away)}</div>${tag}</td>`;
      const who = byTeacher ? (s.grade ? `ม.${s.grade}/${s.room}` : '') : (s.who || (s.teacher ? 'ครู' + s.teacher : ''));
      return `<td class="tt-${s.kind}${s.chg ? ' tt-changed' : ''}"><b>${esc(s.subject || '')}</b>${who ? `<div class="small">${esc(who)}</div>` : ''}${s.place ? `<div class="muted small">${esc(s.place)}</div>` : ''}${tag}</td>`;
    };
    return `<div class="tbl-wrap"><table class="tbl tt-grid" data-no-page><thead><tr><th>วัน</th>${used.map((p) => `<th>${p.period}<div class="muted small">${hm(p.starts)}–${hm(p.ends)}</div></th>`).join('')}</tr></thead>
      <tbody>${[1, 2, 3, 4, 5].map((d) => `<tr><th>${DAYS[d]}${week ? `<div class="muted small">${esc(UI.fmtDate(week[d - 1]))}</div>` : ''}</th>${used.map((p) => cell(at.get(d + ':' + p.period))).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  async function page(q) {
    // owner (16 Dec 2026): ตารางสอนตามครู first and the default tab
    const tab = q.get('tab') || (q.get('g') ? 'class' : 'teacher'), admin = Store.isAdmin('tt');
    const tabs = `<div class="tabs">${[['teacher', 'ตารางสอนตามครู'], ['class', 'ตารางเรียนตามห้อง']].concat(admin ? [['match', 'จับคู่ชื่อครู']] : [])
      .map(([k, l]) => `<a href="#/tt?tab=${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}${CL.tab('#/tt?tab=history', tab === 'history')}</div>`;
    if (tab === 'history') return App.setPage('ตารางสอน', `${tabs}<div style="margin-top:12px">${CL.html('tt')}</div>`);
    const out = (html) => App.setPage('ตารางสอน', `${tabs}<div class="card" style="margin-top:12px"><div class="card-body">${html}</div></div>`);
    out('กำลังโหลด…');
    try { await base(); } catch (e) { return out(UI.empty('โหลดตารางสอนไม่สำเร็จ: ' + e.message, 'triangle-alert')); }
    if (!term) return out(UI.empty('ยังไม่มีตารางสอนในระบบ', 'calendar-x'));
    const head = `<div class="muted small" style="margin-bottom:8px">ภาคเรียนที่ ${term.term}/${term.year}</div>`;
    const dq = /^\d{4}-\d{2}-\d{2}$/.test(q.get('d') || '') ? q.get('d') : '', week = dq ? weekOf(dq) : null;
    const dateField = `<div class="field"><label>ดูตารางจริงของสัปดาห์ (วันที่)</label><input class="input" type="date" id="tt-d" value="${esc(dq)}"></div>`;
    const weekNote = week ? `<div class="notice info" style="margin:8px 0">${icon('calendar-days', 'i16')}<div>ตารางจริงสัปดาห์ ${esc(UI.fmtDate(week[0]))} – ${esc(UI.fmtDate(week[4]))} · รวมสอนแทน / แลกคาบที่ครูตกลงแล้ว (ป้าย <b>รออนุมัติ</b> = รอหัวหน้ากลุ่มสาระ / รองผู้อำนวยการ) · <a href="#" id="tt-d-clear">กลับไปตารางหลัก</a></div></div>` : '';
    const bindDate = (href) => {
      const di = document.getElementById('tt-d'), cl = document.getElementById('tt-d-clear');
      if (di) di.addEventListener('change', () => App.go(href(di.value)));
      if (cl) cl.addEventListener('click', (e) => { e.preventDefault(); App.go(href('')); });
    };
    if (tab === 'match') return admin ? match(out, head, q.get('done') === '1') : out(UI.empty('เฉพาะผู้ดูแล TK-Academic', 'lock'));

    if (tab === 'teacher') {
      let list; try { list = await loadNames(); } catch (e) { return out(UI.empty(e.message, 'triangle-alert')); }
      const mine = list.find((n) => n.confirmed && n.user_id === Store.profile.id);
      const pick = q.get('t') || (mine ? mine.name : '');
      let html = `${head}<div class="toolbar"><div class="field grow"><label>ค้นหาครู (ชื่อตามที่พิมพ์ในตาราง)</label><input class="input" id="tt-t" type="search" list="tt-tl" value="${esc(pick)}" placeholder="พิมพ์ชื่อครู แล้วเลือกจากรายการ" autocomplete="off"><datalist id="tt-tl">${list.map((n) => `<option value="${esc(n.name)}"></option>`).join('')}</datalist></div>${dateField}</div>${weekNote}`;
      if (pick) {
        const cols = 'grade,room,day,period,kind,subject,teacher,place';
        const { data, error } = await Store.sb.from('tt_slots').select(cols).eq('year', term.year).eq('term', term.term).eq('teacher', pick);
        let extra = [], homes = [], duties = [];
        if (!error) {
          try { homes = (await Store.rpc('tt_teacher_homerooms', { p_year: term.year, p_term: term.term, p_name: pick })) || []; } catch (e) { homes = []; }
          // the printed teacher timetable's own non-class cells (tt_duties, 14 Dec 2026); a missing table = none
          const dq = await Store.sb.from('tt_duties').select('day,period,label,place').eq('year', term.year).eq('term', term.term).eq('teacher', pick);
          duties = dq.error ? [] : (dq.data || []);
        }
        if (!error && duties.length) {
          const taken = new Set((data || []).map((x) => x.day + ':' + x.period));
          const home = homes[0] ? homes[0].split('/').map(Number) : [null, null];
          duties.forEach((x) => {
            if (taken.has(x.day + ':' + x.period)) return;
            const hr = x.label === 'โฮมรูม';
            extra.push({ day: x.day, period: x.period, kind: hr ? 'homeroom' : 'activity', subject: x.label, place: x.place, grade: hr ? home[0] : null, room: hr ? home[1] : null });
          });
        } else if (!error) {
          // no tt_duties rows (e.g. two teachers share one printed name): guess from the class timetable as before —
          // activities have no teacher in the printed timetable: add the homeroom class's homeroom / scouts / grade meeting / clubs,
          // and clubs (all classes at once) for everyone. shortcut: HR_ACT is the list a homeroom teacher leads; change it if the school differs
          const ors = homes.map((h) => { const [g, r] = h.split('/'); return `and(grade.eq.${+g},room.eq.${+r})`; });
          let qa = Store.sb.from('tt_slots').select(cols).eq('year', term.year).eq('term', term.term).in('kind', ['homeroom', 'activity']);
          qa = ors.length ? qa.or(ors.join(',') + ',subject.eq.ชุมนุม') : qa.eq('subject', 'ชุมนุม');
          const { data: act } = await qa.limit(2000);
          const taken = new Set((data || []).map((x) => x.day + ':' + x.period));
          (act || []).filter((x) => x.kind === 'homeroom' || HR_ACT.includes(x.subject)).forEach((x) => {
            const k = x.day + ':' + x.period, mine = homes.includes(x.grade + '/' + x.room);
            if (taken.has(k) || (!mine && x.subject !== 'ชุมนุม')) return;
            taken.add(k); extra.push(mine ? x : { ...x, grade: null, room: null, place: null });
          });
        }
        const nAct = extra.length;
        let shown = (data || []).concat(extra);
        if (week && !error) {
          const uids = new Set(list.filter((n) => n.name === pick && n.confirmed && n.user_id).map((n) => n.user_id));
          if (uids.size) shown = overlay(shown, await weekChanges(week), week, { uids });
          else html += `<div class="notice warn" style="margin:8px 0">${icon('triangle-alert', 'i16')}<div>ชื่อนี้ยังไม่ได้ยืนยันในจับคู่ชื่อครู จึงแสดงสอนแทน / แลกคาบของครูคนนี้ไม่ได้</div></div>`;
        }
        html += error ? UI.empty(error.message, 'triangle-alert') : `<div class="muted small" style="margin:8px 0">สอน ${(data || []).length} คาบ · กิจกรรม / โฮมรูม ${nAct} คาบต่อสัปดาห์${homes.length ? ` · ห้องที่ปรึกษา ม.${homes.map(esc).join(', ม.')}` : ' · ไม่พบห้องที่ปรึกษา (ชื่อยังไม่ได้ยืนยันในจับคู่ชื่อครู หรือไม่ได้เป็นครูที่ปรึกษา)'}</div>${grid(shown, true, week)}`;
      }
      out(html);
      const ti = document.getElementById('tt-t'), names = new Set(list.map((n) => n.name));
      const tHref = (t, d) => '#/tt?tab=teacher&t=' + encodeURIComponent(t) + (d ? '&d=' + d : '');
      const pickName = () => { const v = ti.value.trim(); if (names.has(v) && v !== pick) App.go(tHref(v, dq)); };
      bindDate((d) => tHref(pick, d));
      ti.addEventListener('input', pickName);   // choosing from the list fires input with the full name
      ti.addEventListener('change', () => { pickName(); if (ti.value.trim() && !names.has(ti.value.trim())) UI.toast('ไม่พบชื่อนี้ในตารางสอน เลือกจากรายการที่ขึ้นมา', 'error'); });
      return;
    }

    const g = +(q.get('g') || (Store.myHomes[0] || '1/1').split('/')[0]), r = +(q.get('r') || (Store.myHomes[0] || '1/1').split('/')[1]);
    let html = `${head}<div class="toolbar"><div class="field"><label>ระดับชั้น</label><select class="input" id="tt-g">${[1, 2, 3, 4, 5, 6].map((x) => `<option value="${x}" ${x === g ? 'selected' : ''}>ม.${x}</option>`).join('')}</select></div>
      <div class="field"><label>ห้อง</label><select class="input" id="tt-r">${Array.from({ length: 30 }, (_, i) => i + 1).map((x) => `<option value="${x}" ${x === r ? 'selected' : ''}>${x}</option>`).join('')}</select></div>${dateField}</div>${weekNote}`;
    const { data, error } = await Store.sb.from('tt_slots').select('grade,room,day,period,kind,subject,teacher,place').eq('year', term.year).eq('term', term.term).eq('grade', g).eq('room', r);
    const rows = !error && data && data.length && week ? overlay(data, await weekChanges(week), week, { g, r }) : data;
    html += error ? UI.empty(error.message, 'triangle-alert') : (data && data.length ? grid(rows, false, week) : UI.empty(`ไม่มีตารางเรียนของ ม.${g}/${r}`, 'calendar-x'));
    out(html);
    const cHref = (d) => `#/tt?tab=class&g=${document.getElementById('tt-g').value}&r=${document.getElementById('tt-r').value}${d ? '&d=' + d : ''}`;
    const go = () => App.go(cHref(dq));
    bindDate(cHref);
    document.getElementById('tt-g').addEventListener('change', go);
    document.getElementById('tt-r').addEventListener('change', go);
  }

  // admin: printed name → staff account (suggestion pre-filled; only "ยืนยัน" counts)
  async function match(out, head, showDone) {
    let list, staff;
    let tg = new Map(), depts = [];
    try { [list, staff, tg, depts] = await Promise.all([loadNames(), Store.rpc('sv_staff_list'), loadTaught().catch(() => new Map()),
      Store.sb.from('ss_people').select('user_id,dept').then((r) => r.data || [], () => [])]); } catch (e) { return out(UI.empty(e.message, 'triangle-alert')); }
    staff = (staff || []).filter((u) => !['pending', 'parent', 'security'].includes(u.role)).sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email), 'th'));
    // account hint in the select (owner, 16 Dec 2026): กลุ่มสาระ, and for an account already matched the subjects of its printed name
    const deptOf = new Map(depts.filter((d) => d.dept).map((d) => [d.user_id, d.dept]));
    const ttOf = new Map(); list.forEach((n) => { if (n.confirmed && n.user_id && tg.get(n.name)) ttOf.set(n.user_id, tg.get(n.name)); });
    const hint = (id) => [deptOf.get(id), ttOf.get(id)].filter(Boolean).join(' · ');
    const opts = (sel) => `<option value="">— ไม่ใช่บัญชีในระบบ / ยังไม่รู้ —</option>${staff.map((u) => `<option value="${esc(u.id)}" ${u.id === sel ? 'selected' : ''}>${esc(u.name || u.email)}${hint(u.id) ? ` (${esc(hint(u.id))})` : ''}</option>`).join('')}`;
    const sugg = list.filter((n) => n.user_id && !n.confirmed);
    const done = list.filter((n) => n.confirmed).length;
    // owner (16 Dec 2026): show only names still to match; a confirmed name leaves the list
    const todo = list.filter((n) => !n.confirmed), shown = showDone ? list.filter((n) => n.confirmed) : todo;
    out(`${head}<div class="notice info">${icon('info', 'i16')}<div>ยืนยันแล้ว ${done} จาก ${list.length} ชื่อ · ระบบแนะนำ ${sugg.length} ชื่อ (ชื่อจริงขึ้นต้นตรงกันเพียงคนเดียว) · ชื่อที่ยืนยันแล้วทำให้ครูคนนั้นเห็นพฤติกรรมของห้องที่สอนใน Student Life</div></div>
      <div class="actions" style="margin:8px 0">${showDone ? `<a class="btn blue" href="#/tt?tab=match">${icon('arrow-left')}กลับไปชื่อที่ยังไม่จับคู่ (${todo.length})</a>`
        : `<a class="btn blue" href="#/tt?tab=match&done=1">${icon('list-checks')}ดูชื่อที่ยืนยันแล้ว (${done})</a>${sugg.length ? `<button class="btn green" id="tt-all">${icon('check-check')}ยืนยันที่ระบบแนะนำทั้งหมด (${sugg.length})</button>` : ''}`}</div>
      ${showDone ? `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>ชื่อที่ยืนยันแล้ว: เปลี่ยนบัญชีแล้วกด "บันทึก" · เลือก "— ไม่ใช่บัญชีในระบบ / ยังไม่รู้ —" แล้วบันทึก = ยกเลิกการจับคู่ (ชื่อกลับไปอยู่ในรายการที่ยังไม่จับคู่)</div></div>` : ''}
      <div class="toolbar"><div class="field grow"><label>ค้นหา</label><input class="input" id="tt-f" placeholder="ชื่อในตาราง หรือวิชา"></div></div>
      <div class="bulk-bar" id="tt-bulk" hidden><span id="tt-bn"></span><button type="button" class="btn green" id="tt-bsave">${icon('check-check')}ยืนยันทั้งหมดที่เลือก</button><button type="button" class="btn ghost" id="tt-bclear">ล้างที่เลือก</button></div>
      ${shown.length ? '' : UI.empty(showDone ? 'ยังไม่มีชื่อที่ยืนยัน' : 'จับคู่ชื่อครบทุกชื่อแล้ว', 'check-check')}
      <div class="tbl-wrap"${shown.length ? '' : ' hidden'}><table class="tbl" id="tt-m"><thead><tr><th>ชื่อในตาราง</th><th>บัญชีครู</th><th>สถานะ</th><th></th></tr></thead><tbody>
      ${shown.map((n) => `<tr data-n="${esc(n.name)}"><td><b>${esc(n.name)}</b>${tg.get(n.name) ? ` <span class="muted small">(${esc(tg.get(n.name))})</span>` : ''}</td><td><div class="find-sel"><select class="input" data-orig="${esc(n.user_id || '')}" aria-label="บัญชีครูของ ${esc(n.name)}">${opts(n.user_id)}</select></div></td>
        <td>${n.confirmed ? '<span class="badge b-success">ยืนยันแล้ว</span>' : n.user_id ? '<span class="badge b-warning">ระบบแนะนำ</span>' : '<span class="badge b-neutral">ยังไม่จับคู่</span>'}</td>
        <td><button class="btn blue" data-save>${icon('check')}${n.confirmed ? 'บันทึก' : 'ยืนยัน'}</button></td></tr>`).join('')}</tbody></table></div>`);
    const save = async (name, user) => Store.rpc('tt_teacher_set', { p_year: term.year, p_term: term.term, p_name: name, p_user: user || null });
    // several names in ONE request and one transaction (all or nothing), one subject sync at the end
    const saveMany = async (list) => Store.rpc('tt_teacher_set_many', { p_year: term.year, p_term: term.term, p_rows: list.map(([name, user]) => ({ name, user: user || '' })) });
    document.getElementById('tt-f').addEventListener('input', (e) => { const s = e.target.value.trim(); UI.filterRows(document.getElementById('tt-m'), (tr) => !s || tr.cells[0].textContent.includes(s)); });
    document.getElementById('tt-m').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-save]'); if (!b) return;
      const tr = b.closest('tr'); b.disabled = true;
      try { await save(tr.dataset.n, tr.querySelector('select').value); names = null; UI.toast('บันทึกแล้ว', 'success'); App.render(); } catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
    });
    // owner (16 Dec 2026): pick accounts on many rows, then confirm them in one press
    const changed = () => [...document.querySelectorAll('#tt-m tbody tr')].filter((tr) => { const sel = tr.querySelector('select'); return sel.value !== sel.dataset.orig && (sel.value || showDone); });
    const bar = document.getElementById('tt-bulk'), bn = document.getElementById('tt-bn');
    const upd = () => { const n = changed().length; bar.hidden = !n; bn.textContent = `เลือกบัญชีแล้ว ${n} ชื่อ`; };
    document.getElementById('tt-m').addEventListener('change', (e) => { if (e.target.matches('select')) upd(); });
    document.getElementById('tt-bclear').addEventListener('click', () => { document.querySelectorAll('#tt-m select').forEach((x) => { x.value = x.dataset.orig; }); upd(); });
    document.getElementById('tt-bsave').addEventListener('click', async (e) => {
      const rows = changed(), b = e.currentTarget; if (!rows.length) return;
      if (!await UI.confirm(`ยืนยันการจับคู่ ${rows.length} ชื่อที่เลือก?`, { title: 'ยืนยันทั้งหมดที่เลือก', ok: 'ยืนยัน' })) return;
      b.disabled = true;
      try { await saveMany(rows.map((tr) => [tr.dataset.n, tr.querySelector('select').value])); } catch (err) { UI.toast(err.message, 'error'); b.disabled = false; return; }
      names = null; UI.toast(`บันทึกแล้ว ${rows.length} ชื่อ`, 'success'); App.render();
    });
    const all = document.getElementById('tt-all');
    if (all) all.addEventListener('click', async () => {
      if (!await UI.confirm(`ยืนยันชื่อที่ระบบแนะนำทั้งหมด ${sugg.length} ชื่อ? ตรวจรายชื่อก่อน: ชื่อที่ขึ้นต้นเหมือนกันอาจเป็นคนละคน`, { title: 'ยืนยันทั้งหมด', ok: 'ยืนยัน', tone: 'warn' })) return;
      all.disabled = true;
      try { for (let i = 0; i < sugg.length; i += 300) await saveMany(sugg.slice(i, i + 300).map((n) => [n.name, n.user_id])); }
      catch (e) { UI.toast(e.message, 'error'); all.disabled = false; return; }
      names = null; UI.toast(`ยืนยันแล้ว ${sugg.length} ชื่อ`, 'success'); App.render();
    });
  }

  window.TT = { page, _test: { taughtText, overlay, weekOf,  grid: (s, b, p, w) => { periods = p; return grid(s, b, w); } } };
})();
