/* THK-Academic: จัดสอนแทน (ss_leaves / ss_subs). Arrangers (THK-Academic admins + ss_roles tick) record leave and assign;
   every staff member reads the day table and "สอนแทนของฉัน". Availability and the score are decided in the database (ss_* RPCs). */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const KIND = { sick: 'ลาป่วย', personal: 'ลากิจ', duty: 'ไปราชการ', other: 'อื่น ๆ' };
  const STATUS = { waiting: ['รอจัด', 'b-warning'], assigned: ['จัดแล้ว', 'b-success'], none: ['ไม่จัดครูแทน', 'b-neutral'] };
  const DEPTS = ['ภาษาไทย', 'คณิตศาสตร์', 'วิทยาศาสตร์และเทคโนโลยี', 'สังคมศึกษา ศาสนา และวัฒนธรรม', 'สุขศึกษาและพลศึกษา', 'ศิลปะ', 'การงานอาชีพ', 'ภาษาต่างประเทศ', 'ภาษาต่างประเทศที่สอง', 'คอมพิวเตอร์', 'กิจกรรมพัฒนาผู้เรียน'];
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);   // Bangkok
  const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const hm = (t) => String(t || '').slice(0, 5);
  let periods = null, people = null;

  // Dual Role (owner, 19 Dec 2026): an arranger who also teaches (confirmed timetable name) starts in มุมมองครู every time the menu
  // is entered; the database applies the same rules in both views, the view only changes what this page shows
  let mode = null, linked = null;
  if (typeof window.addEventListener === 'function') window.addEventListener('hashchange', () => { if (!/^#\/sub/.test(location.hash)) mode = null; });
  const realArranger = () => !!Store.arranger;
  const viewMode = () => (!realArranger() ? 'teacher' : linked === false ? 'admin' : (mode || 'teacher'));
  const arranger = () => realArranger() && viewMode() === 'admin';
  async function loadLinked() {
    if (linked !== null || !realArranger()) return;
    const { data, error } = await Store.sb.from('tt_teachers').select('name').eq('user_id', Store.profile.id).eq('confirmed', true).limit(1);
    linked = !error && !!(data && data.length);
  }
  const modeBar = () => !realArranger() ? '' : linked === false
    ? `<div class="notice info" style="margin-bottom:8px">${icon('info', 'i16')}<div>มุมมองผู้ดูแลระบบ · บัญชีนี้ยังไม่ได้จับคู่กับชื่อครูในตารางสอน จึงไม่มีมุมมองครู</div></div>`
    : `<div class="seg ss-mode" role="tablist" aria-label="มุมมอง"><button type="button" role="tab" data-mode="teacher" class="${viewMode() === 'teacher' ? 'on' : ''}" aria-selected="${viewMode() === 'teacher'}">${icon('user-round', 'i16')}มุมมองครู</button><button type="button" role="tab" data-mode="admin" class="${viewMode() === 'admin' ? 'on' : ''}" aria-selected="${viewMode() === 'admin'}">${icon('shield', 'i16')}มุมมองผู้ดูแลระบบ</button></div>`;
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('click', (e) => {
    const b = e.target.closest('.ss-mode [data-mode]'); if (!b || b.dataset.mode === viewMode()) return;
    mode = b.dataset.mode; people = null;
    if (location.hash === '#/sub') App.render(); else App.go('#/sub');   // start the new view from its first tab, nothing carried over
  });
  async function loadPeriods() {
    if (periods) return periods;
    const { data, error } = await Store.sb.from('tt_periods').select('year,term,period,starts,ends').order('year', { ascending: false }).order('term', { ascending: false }).order('period');
    if (error) throw error;
    const t = data && data[0];
    return (periods = (data || []).filter((p) => t && p.year === t.year && p.term === t.term));
  }
  async function loadPeople(fresh) { if (!people || fresh) people = await Store.rpc('ss_people'); return people; }
  const list = (from, to) => Store.rpc('ss_list', { p_from: from, p_to: to });
  const periodText = (p) => { const x = (periods || []).find((y) => y.period === p); return x ? `คาบ ${p} (${hm(x.starts)}–${hm(x.ends)})` : `คาบ ${p}`; };
  const badge = (s) => { const [t, c] = STATUS[s] || [s, 'b-neutral']; return `<span class="badge ${c}">${esc(t)}</span>`; };
  const cls = (x) => `ม.${x.grade}/${x.room}`;
  const FLOW = { draft: ['กำลังจัด', 'b-warning'], published: ['ประกาศแล้ว · รอลงชื่อ', 'b-info'], signed: ['ลงนามครบ', 'b-success'] };
  const flowBadge = (f) => { const [t, c] = FLOW[f] || FLOW.draft; return `<span class="badge ${c}">${esc(t)}</span>`; };

  // candidate tags, the same wording as the sample app (score itself comes from the database)
  function tagsOf(c) {
    if (c.busy) return [{ busy: 'leave', t: 'ลางาน/ไปราชการวันนี้' }, { busy: 'class', t: 'ติดสอนตามตารางคาบนี้' }, { busy: 'sub', t: 'ติดสอนแทนรายการอื่นคาบนี้' }]
      .filter((x) => x.busy === c.busy).map((x) => ({ text: x.t, tone: 'b-danger' }));
    if (c.tt === false) return [{ text: 'ยังไม่มีตารางสอนในระบบ · ตรวจเองว่าว่าง', tone: 'b-warning' }, ...(c.same_dept ? [{ text: 'กลุ่มสาระเดียวกัน', tone: 'b-purple' }] : []),
      c.total ? { text: `สอนแทนสะสม ${c.total} คาบ`, tone: 'b-neutral' } : { text: 'ยังไม่เคยสอนแทน', tone: 'b-info' }];
    const out = [{ text: 'ครูว่างคาบนี้', tone: 'b-success' }];
    out.push(c.daily <= 2 ? { text: `ชั่วโมงสอนน้อย (${c.daily} คาบ/วัน)`, tone: 'b-info' } : { text: `สอนวันนี้ ${c.daily} คาบ`, tone: 'b-neutral' });
    if (c.same_dept) out.push({ text: 'กลุ่มสาระเดียวกัน', tone: 'b-purple' });
    out.push(c.total ? { text: `สอนแทนสะสม ${c.total} คาบ`, tone: 'b-neutral' } : { text: 'ยังไม่เคยสอนแทน', tone: 'b-info' });
    return out;
  }
  // per substitute teacher: count of periods covered (report section 2)
  function perTeacher(rows) {
    const m = new Map();
    rows.filter((r) => r.status === 'assigned').forEach((r) => m.set(r.sub_name || '-', (m.get(r.sub_name || '-') || 0) + 1));
    return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'th'));
  }

  // one row's current choice, escaped (arrange view, day table, form)
  function choiceText(r) {
    if (r.status === 'assigned' && r.kind === 'swap') return `แลกกับ ${esc(r.sub_name || '')} · ${fmtDate(r.swap_day)} คาบ ${Number(r.swap_period)}${r.swap_subject ? ` (${esc(r.swap_subject)})` : ''}`;
    if (r.status === 'assigned') return `ครูแทน: ${esc(r.sub_name || '')}`;
    if (r.status === 'none') return `ไม่จัด: ${esc(r.note || '')}`;
    return 'รอจัด';
  }
  // why nobody fits (counts from ss_reasons)
  function reasonText(j) {
    const s = (j && j.same) || {}, o = (j && j.other) || {}, w = (j && j.swap) || {};
    return `ครูกลุ่มสาระเดียวกัน ${s.total || 0} คน: ว่าง ${s.free || 0} · ติดสอน ${s.class || 0} · ลา ${s.leave || 0} · สอนแทน / แลกคาบอื่น ${(s.sub || 0) + (s.swap || 0)}`
      + ` · กลุ่มอื่นว่าง ${o.free || 0} · แลกคาบ: ครูที่สอนห้องนี้ ${w.teachers || 0} คน ทางเลือก ${w.options || 0}`;
  }
  // ss_list also returns swaps whose swap_day is in the range; the day table shows each row on its own day only
  const dayRows = (rows, d) => rows.filter((r) => r.day === d);
  // my periods: covers (sub or swap partner) + the classes I take back through a swap (on the swap day)
  const myRows = (rows, me) => rows.filter((r) => r.status === 'assigned' && r.sub_user === me)
    .concat(rows.filter((r) => r.status === 'assigned' && r.kind === 'swap' && r.orig_user === me && r.swap_day)
      .map((r) => ({ ...r, id: r.id + ':back', day: r.swap_day, period: r.swap_period, grade: r.swap_grade, room: r.swap_room, subject: r.swap_subject, place: '',
        orig_name: r.sub_name, note: `แลกคาบกับ ${r.sub_name || ''}` })))
    .sort((a, b) => (a.day + String(a.period).padStart(2, '0')).localeCompare(b.day + String(b.period).padStart(2, '0')));
  const reasons = new Map();   // item id -> reason text from the last auto run (this tab only)
  // ข้ามรายชื่อครั้งนี้: per leave, this browser tab only; never stored in the database, logs or reports (owner, 19 Dec 2026)
  const skipKey = (lid) => 'ss-skip:' + lid;
  const skipOf = (lid) => { try { return new Set(JSON.parse(sessionStorage.getItem(skipKey(lid)) || '[]')); } catch (e) { return new Set(); } };
  const skipSet = (lid, set) => { try { sessionStorage.setItem(skipKey(lid), JSON.stringify([...set])); } catch (e) { /* storage off: the skip lasts for this window only */ } };
  const EXC = [['coord', 'ไม่สามารถประสานงานภายในกลุ่มสาระได้'], ['busy', 'ครูภายในกลุ่มสาระไม่สะดวกรับคาบ'], ['pref', 'ไม่สะดวกประสานงานภายในกลุ่มสาระ'],
    ['arranged', 'ได้ประสานงานกับครูต่างกลุ่มสาระไว้แล้ว'], ['teach', 'ความเหมาะสมในการจัดการเรียนการสอน'], ['other', 'อื่น ๆ (ระบุ)']];
  const excBadge = (x) => x.exception ? ` <span class="badge b-warning">ข้อยกเว้น${x.flow === 'signed' ? '' : ' · รออนุมัติ'}</span>` : '';
  // which list the picker may show (spec 2.5): type 1 = same group only; types 2 / 3 = same group while anyone there passes, else other groups
  function poolOf(rows, kind, w, exc) {
    const any = !w.some((k) => ['sub', 'swap', 'worksheet'].includes(k));
    if (any) return { list: rows, opened: false, inGroup: rows.filter((k) => k.same_dept).length };
    const ins = rows.filter((k) => k.same_dept), outs = rows.filter((k) => !k.same_dept);
    if (kind === 'sub' && !w.includes('worksheet')) return { list: ins, opened: false, inGroup: ins.length, type1: true };
    if (exc) return { list: outs, opened: false, inGroup: ins.length, exc: true };
    return ins.length ? { list: ins, opened: false, inGroup: ins.length } : { list: outs, opened: outs.length > 0, inGroup: 0 };
  }

  const tabsBar = (cur) => {
    // owner (16 Dec 2026): every teacher records and arranges their own leave; arrangers see everyone's
    const t = [['mine', 'จัดสอนแทน'],   // owner, 17 Dec 2026: tab renamed (was สอนแทนของฉัน)
       ['day', 'ตารางสอนแทนรายวัน'], ['leaves', arranger() ? 'การลา / ไปราชการ' : 'การลาของฉัน']].concat(arranger() ? [['report', 'รายงาน'], ['settings', 'ตั้งค่า']] : []);
    return `${modeBar()}<div class="tabs">${t.map(([k, l]) => `<a href="#/sub${k === 'mine' ? '/mine' : '?tab=' + k}" class="${k === cur ? 'on' : ''}">${esc(l)}</a>`).join('')}${CL.tab('#/sub?tab=history', cur === 'history')}</div>`;
  };
  const out = (cur, html) => App.setPage('จัดสอนแทน', `${tabsBar(cur)}<div style="margin-top:12px">${html}</div>`);
  const fail = (cur, e) => out(cur, `<div class="card"><div class="card-body">${UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert')}</div></div>`);

  async function page(q, path) {
    await loadLinked().catch(() => { linked = false; });
    if (path.startsWith('sub/leave/')) {
      out('leaves', '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
      try { await loadPeriods(); return await arrange(path.slice(10)); } catch (e) { return fail('leaves', e); }
    }
    // owner (16 Dec 2026): the menu opens สอนแทนของฉัน first; a date (?d=) still opens the day table
    const tab = path === 'sub/mine' ? 'mine' : (q.get('tab') || (q.get('d') ? 'day' : 'mine'));
    if (tab === 'history') return out(tab, CL.html('sub'));
    out(tab, '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    try {
      await loadPeriods();
      if (tab === 'mine') return mine();
      if (tab === 'leaves') return leaves();
      if (tab === 'report' && arranger()) return report(q);
      if (tab === 'settings' && arranger()) return settings();
      return day(q.get('d') || today());
    } catch (e) { fail(tab, e); }
  }

  /* ---------- day table ---------- */
  async function day(d) {
    const rows = dayRows(await list(d, d), d), ar = arranger();
    const n = (s) => rows.filter((r) => r.status === s).length;
    const oldWaiting = rows.filter((r) => r.status === 'waiting' && !r.form).length;   // the day button only arranges old-style leaves
    const away = new Set(rows.map((r) => r.orig_user)).size;
    const card = (label, v, tone, ic) => `<div class="stat card"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${esc(label)}</div><div class="val">${v}</div></div>`;
    const own = (r) => r.form && r.orig_user === Store.profile.id;   // owner (17 Dec 2026): the teacher manages their own leave here too
    const acts = (r) => own(r) && !ar ? `<a class="btn blue sm" href="#/sub/leave/${esc(r.leave_id)}">${icon('pencil', 'i16')}จัดการ / แก้ไข</a>` : !ar ? '' : r.form ? `<a class="btn blue sm" href="#/sub/leave/${esc(r.leave_id)}">${icon('list-checks', 'i16')}จัดที่หน้าการลา</a>` : `<div class="row-acts">
      <button class="btn ${r.status === 'assigned' ? 'secondary' : 'blue'} sm" data-pick="${esc(r.id)}">${icon('user-round-check', 'i16')}${r.status === 'assigned' ? 'เปลี่ยนครูแทน' : 'จัดครูแทน'}</button>
      ${r.status === 'waiting' ? `<button class="btn ghost sm" data-none="${esc(r.id)}">ไม่จัดครูแทน</button>` : `<button class="btn ghost sm" data-reset="${esc(r.id)}">กลับเป็นรอจัด</button>`}</div>`;
    // owner (17 Dec 2026): delete one period or the whole day; the leave's teacher or arrangers, a form leave only before it is confirmed
    const canDel = (r) => ar || own(r);
    const delBtn = (r) => canDel(r) ? `<button type="button" class="btn ghost sm" data-del="${esc(r.id)}" title="ลบคาบนี้" aria-label="ลบคาบ ${esc(periodText(r.period))} ${esc(cls(r))}">${icon('trash-2', 'i16')}</button>` : '';
    const dels = rows.filter(canDel);
    // owner (17 Dec 2026): the whole day of ONE teacher, not everyone's
    const byT = new Map(); for (const r of dels) { const k = r.orig_user || r.orig_name || ''; if (!byT.has(k)) byT.set(k, { name: r.orig_name || '', ids: [] }); byT.get(k).ids.push(r.id); }
    const tGroups = [...byT.values()];
    const tbl = rows.length ? `<div class="tbl-wrap"><table class="tbl" id="ss-day"><thead><tr>${dels.length ? `<th style="width:44px"><input type="checkbox" id="ss-del-all" aria-label="เลือกทุกคาบที่ลบได้"></th>` : ''}<th>คาบ</th><th>ห้อง / วิชา</th><th>ครูที่ลา</th><th>ครูสอนแทน</th><th>สถานะ</th>${ar || rows.some(own) ? '<th></th>' : ''}</tr></thead><tbody>
      ${rows.map((r) => `<tr>${dels.length ? `<td>${canDel(r) ? `<input type="checkbox" data-pick-del="${esc(r.id)}" aria-label="เลือก ${esc(periodText(r.period))} ${esc(cls(r))}">` : ''}</td>` : ''}<td>${esc(periodText(r.period))}</td><td><b>${esc(cls(r))}</b><div class="small">${esc(r.subject || '')}${r.place ? ` · ${esc(r.place)}` : ''}</div></td>
        <td>${esc(r.orig_name || '')}</td><td>${r.form ? choiceText(r) : r.sub_name ? `<b>${esc(r.sub_name)}</b>` : r.note ? `<span class="muted small">${esc(r.note)}</span>` : '-'}</td><td>${badge(r.status)}</td>${ar || rows.some(own) ? `<td><div class="row-acts">${acts(r)}${delBtn(r)}</div></td>` : ''}</tr>`).join('')}</tbody></table></div>`
      : UI.empty('ไม่มีคาบที่ต้องสอนแทนในวันนี้', 'calendar-check');
    const dayActs = (oldWaiting ? 1 : 0) + (rows.filter((r) => r.status === 'assigned' && !r.form).length >= 2 ? 1 : 0);
    out('day', `${ar && dayActs ? `<div class="page-head acts-only"><div class="actions">
        ${oldWaiting ? `<button class="btn green" id="ss-auto">${icon('wand-sparkles')}จัดครูแทนอัตโนมัติทั้งวัน (${oldWaiting})</button>` : ''}
        ${rows.filter((r) => r.status === 'assigned' && !r.form).length >= 2 ? `<button class="btn amber" id="ss-swap">${icon('arrow-left-right')}สลับครูแทน</button>` : ''}</div></div>` : ''}
      <div class="cards-row">${card('รอจัด', n('waiting'), 'amber', 'hourglass')}${card('จัดแล้ว', n('assigned'), 'green', 'circle-check')}${card('ไม่จัดครูแทน', n('none'), '', 'circle-slash')}${card('ครูลา / ไปราชการ', away, 'red', 'user-round-x')}</div>
      <div class="card" style="margin-top:12px"><div class="card-body">
        <div class="toolbar"><div class="field"><label>วันที่</label><input class="input" type="date" id="ss-d" value="${esc(d)}"></div>
          <div class="field"><label>&nbsp;</label><button class="btn secondary" id="ss-print">${icon('printer', 'i16')}พิมพ์ตารางสอนแทน</button></div>
          ${dels.length ? `<div class="field"><label>&nbsp;</label><button class="btn amber" id="ss-del-day" style="white-space:normal;height:auto;min-height:44px;text-align:left;max-width:100%">${icon('trash-2', 'i16')}${tGroups.length === 1 ? `ลบทั้งวันของ ${esc(tGroups[0].name)} (${dels.length})` : 'ลบทั้งวัน (เลือกครู)'}</button></div>` : ''}</div>
        <div class="muted small" style="margin:4px 0 8px">${fmtDate(d)}</div>
        <div class="bulk-bar" id="ss-del-bar" hidden><span id="ss-del-n"></span><button type="button" class="btn accent" id="ss-del-sel">${icon('trash-2', 'i16')}ลบที่เลือก</button><button type="button" class="btn ghost" id="ss-del-clr">ล้างที่เลือก</button></div>${tbl}</div></div>`);
    $('#ss-d').addEventListener('change', (e) => e.target.value && App.go('#/sub?tab=day&d=' + e.target.value));
    $('#ss-print').addEventListener('click', () => printSheet(daySheet(d, rows)));
    const delItems = async (ids, text, btn) => {
      const signed = rows.some((r) => ids.includes(r.id) && r.form && r.flow !== 'draft');
      if (!(await UI.confirm(text + ' คาบที่ลบจะหายจากการลาและแบบฟอร์ม ครูแทนที่เคยได้รับแจ้งจะได้รับแจ้งว่ายกเลิก' + (signed ? ' · แบบฟอร์มนี้ยืนยันแล้ว: ลายมือชื่อหัวหน้ากลุ่มสาระ / รองผู้อำนวยการจะถูกล้าง ต้องลงนามใหม่' : ''), { title: 'ลบคาบสอนแทน', ok: 'ลบ', tone: 'danger' }))) return false;
      if (btn) btn.disabled = true;
      try { const r = await Store.rpc('ss_item_delete', { p_ids: ids }); UI.toast(`ลบแล้ว ${r.deleted} คาบ`, 'success'); App.render(); }
      catch (err) { UI.toast(err.message, 'error'); if (btn) btn.disabled = false; return false; }
    };
    const tday = $('#ss-day');
    if (tday) tday.addEventListener('click', (e) => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      const r = rows.find((x) => x.id === b.dataset.del);
      delItems([r.id], `ลบ ${periodText(r.period)} ${cls(r)} ของ ${r.orig_name || ''}?`, b);
    });
    // owner (17 Dec 2026): tick several periods, delete in one go (ticks include rows on other pager pages)
    const picks = () => [...document.querySelectorAll('#ss-day [data-pick-del]:checked')].map((c) => c.dataset.pickDel);
    const syncBar = () => { const n = picks().length, bar = $('#ss-del-bar'); if (!bar) return; bar.hidden = !n; $('#ss-del-n').textContent = `เลือก ${n} คาบ`;
      const all = $('#ss-del-all'); if (all) { all.checked = n === dels.length; all.indeterminate = n > 0 && n < dels.length; } };
    if (tday) tday.addEventListener('change', (e) => {
      if (e.target.id === 'ss-del-all') tday.querySelectorAll('[data-pick-del]').forEach((c) => { c.checked = e.target.checked; });
      if (e.target.id === 'ss-del-all' || e.target.dataset.pickDel) syncBar();
    });
    const dsel = $('#ss-del-sel');
    if (dsel) dsel.addEventListener('click', () => { const ids = picks(); if (ids.length) delItems(ids, `ลบ ${ids.length} คาบที่เลือก วันที่ ${fmtDate(d)}?`, dsel); });
    const dclr = $('#ss-del-clr');
    if (dclr) dclr.addEventListener('click', () => { tday.querySelectorAll('[data-pick-del]').forEach((c) => { c.checked = false; }); syncBar(); });
    const dd = $('#ss-del-day');
    if (dd) dd.addEventListener('click', () => {
      if (tGroups.length === 1) return delItems(tGroups[0].ids, `ลบทุกคาบของ ${tGroups[0].name} วันที่ ${fmtDate(d)} (${dels.length} คาบ)?`, dd);
      UI.dialog({ title: `ลบทั้งวัน · ${fmtDate(d)}`, submitLabel: 'ลบ', submitClass: 'accent',
        body: `<p class="muted small" style="margin:0 0 8px">เลือกครูที่จะลบทุกคาบของวันนี้</p>${tGroups.map((g, i) => `<label class="check" style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="radio" name="t" value="${i}" ${i ? '' : 'checked'}> ${esc(g.name)} <span class="muted small">(${g.ids.length} คาบ)</span></label>`).join('')}
          <label class="check" style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="radio" name="t" value="all"> ครูทุกคนในวันนี้ <span class="muted small">(${dels.length} คาบ)</span></label>`,
        onSubmit: async (v) => {
          const g = v.t === 'all' ? { name: 'ครูทุกคน', ids: dels.map((r) => r.id) } : tGroups[+v.t];
          return delItems(g.ids, `ลบทุกคาบของ ${g.name} วันที่ ${fmtDate(d)} (${g.ids.length} คาบ)?`, null);
        } });
    });
    if (!ar) return;
    const auto = $('#ss-auto');
    if (auto) auto.addEventListener('click', async () => {
      if (!(await UI.confirm(`ให้ระบบเลือกครูที่ว่างและเหมาะสมที่สุดให้ทุกคาบที่รอจัดของ${fmtDate(d)}?`, { title: 'จัดครูแทนอัตโนมัติ', ok: 'จัดอัตโนมัติ' }))) return;
      auto.disabled = true;
      try { const r = await Store.rpc('ss_auto', { p_day: d }); UI.toast(`จัดครูแทนแล้ว ${r.assigned} คาบ${r.missing ? ` · ไม่พบครูว่าง ${r.missing} คาบ` : ''}`, r.missing ? 'warn' : 'success'); App.render(); }
      catch (e) { UI.toast(e.message, 'error'); auto.disabled = false; }
    });
    const sw = $('#ss-swap');
    if (sw) sw.addEventListener('click', () => swapDialog(rows.filter((r) => r.status === 'assigned' && !r.form)));
    $('#ss-day') && $('#ss-day').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-pick],[data-none],[data-reset]'); if (!b) return;
      const r = rows.find((x) => x.id === (b.dataset.pick || b.dataset.none || b.dataset.reset));
      if (b.dataset.pick) return pickDialog(r);
      if (b.dataset.none) return noneDialog(r);
      if (!(await UI.confirm(`เอาครูแทนออก ให้คาบนี้กลับเป็น "รอจัด"?`, { title: `${cls(r)} ${periodText(r.period)}`, ok: 'ยืนยัน', tone: 'warn' }))) return;
      try { await Store.rpc('ss_assign', { p_id: r.id, p_user: null, p_none: null }); UI.toast('กลับเป็นรอจัดแล้ว', 'success'); App.render(); } catch (err) { UI.toast(err.message, 'error'); }
    });
  }

  async function pickDialog(r) {
    const d = UI.dialog({ title: `จัดครูแทน · ${cls(r)} ${periodText(r.period)}`, size: 'lg', body: 'กำลังวิเคราะห์ความเหมาะสมของครู…', footer: '<button type="button" class="btn ghost" data-close>ปิด</button>' });
    let c;
    try { c = await Store.rpc('ss_candidates', { p_id: r.id }); } catch (e) { d.close(); return UI.toast(e.message, 'error'); }
    const free = c.filter((x) => !x.busy), busy = c.filter((x) => x.busy);
    const row = (x) => `<div class="list-row ss-cand" data-s="${esc(String(x.name || '').toLowerCase())}"><div class="grow"><b>${esc(x.name || '')}</b>${x.dept ? `<span class="muted small"> · ${esc(x.dept)}</span>` : ''}
        <div class="ss-tags">${tagsOf(x).map((t) => `<span class="badge ${t.tone}">${esc(t.text)}</span>`).join('')}</div></div>
      <div class="ss-score" title="คะแนนความเหมาะสม">${x.score}%</div>${x.busy ? '' : `<button type="button" class="btn blue sm" data-u="${esc(x.user_id)}">เลือก</button>`}</div>`;
    d.form.querySelector('.dialog-body').innerHTML = `<div class="muted small">${esc(r.subject || '')} · ครูที่ลา ${esc(r.orig_name || '')} · ${fmtDate(r.day)}</div>
      <div class="field" style="margin:8px 0"><label>ค้นหาชื่อครู</label><input class="input" id="ss-f" placeholder="ชื่อครู"></div>
      <div class="muted small">รายชื่อครูเรียงตามความเหมาะสม · ว่าง ${free.length} คน</div>${free.map(row).join('') || UI.empty('ไม่มีครูว่างคาบนี้', 'user-round-x')}
      ${busy.length ? `<details style="margin-top:8px"><summary>ครูที่ไม่ว่างคาบนี้ (${busy.length})</summary>${busy.map(row).join('')}</details>` : ''}`;
    UI.refreshIcons();
    d.form.querySelector('#ss-f').addEventListener('input', (e) => { const s = e.target.value.trim().toLowerCase(); d.form.querySelectorAll('.ss-cand').forEach((x) => { x.hidden = !!s && !x.dataset.s.includes(s); }); });
    d.form.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-u]'); if (!b) return;
      b.disabled = true;
      try { await Store.rpc('ss_assign', { p_id: r.id, p_user: b.dataset.u, p_none: null }); d.close(); UI.toast('จัดครูแทนแล้ว · ครูได้รับแจ้งเตือน', 'success'); App.render(); }
      catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
    });
  }
  function noneDialog(r, ask) {   // ask = new-flow arrange view (ss_choose); without it the old day table (ss_assign)
    UI.dialog({ title: `ไม่จัดครูแทน · ${cls(r)} ${periodText(r.period)}`, submitLabel: 'บันทึก',
      body: `<div class="field"><label>เหตุผล *</label><textarea class="input" name="note" required minlength="3" maxlength="200" rows="3" placeholder="เช่น นักเรียนทำใบงานที่ห้องสมุด / ไปทัศนศึกษา"></textarea></div>`,
      onSubmit: async (v) => {
        if (ask) { if (!(await ask())) return; await Store.rpc('ss_choose', { p_id: r.id, p: { kind: 'none', note: v.note } }); reasons.delete(r.id); }
        else await Store.rpc('ss_assign', { p_id: r.id, p_user: null, p_none: v.note });
        App.render();
      } });
  }
  function swapDialog(rows) {
    const opt = (r) => `<option value="${esc(r.id)}">${esc(`คาบ ${r.period} ${cls(r)} · ${r.sub_name || ''}`)}</option>`;
    UI.dialog({ title: 'สลับครูผู้สอนแทน', submitLabel: 'ยืนยันการสลับ',
      body: `<div class="notice info">${icon('info', 'i16')}<div>ครูแทนของสองรายการจะสลับกัน ระบบตรวจว่าทั้งสองคนว่างในคาบใหม่</div></div>
        <div class="field"><label>รายการที่ 1 *</label><select class="input" name="a" required>${rows.map(opt).join('')}</select></div>
        <div class="field"><label>รายการที่ 2 *</label><select class="input" name="b" required>${rows.map(opt).reverse().join('')}</select></div>`,
      onSubmit: async (v) => { if (v.a === v.b) throw new Error('เลือก 2 รายการที่ต่างกัน'); await Store.rpc('ss_swap', { p_a: v.a, p_b: v.b }); App.render(); } });
  }

  /* ---------- leaves ---------- */
  // the paper form covers ไปราชการ / ลากิจ / ศึกษาดูงาน (subject_kind); ลาป่วย / อื่น ๆ are arranged the same way without a form
  const TYPES = [['personal', 'ลากิจ'], ['duty', 'ไปราชการ'], ['study', 'ศึกษาดูงาน'], ['sick', 'ลาป่วย'], ['other', 'อื่น ๆ']];
  const WAYS = [['sub', 'กลุ่มสาระที่มีบุคลากรครูผู้สอนไปราชการให้จัดสอนแทน', 'ครูกลุ่มสาระเดียวกันที่ว่างคาบนั้น ในวันเดียวกัน'],
    ['swap', 'ให้บุคลากรครูผู้สอนที่ลากิจหรือไปราชการแลกคาบ', 'ครูที่สอนห้องเดียวกัน แลกคาบกันในสัปดาห์นี้หรือสัปดาห์ถัดไป'],
    ['worksheet', 'มีใบงาน / ใบกิจกรรม พร้อมใบความรู้ หรือสรุปเนื้อหา', 'เลือกเพิ่มได้ · ให้ครูต่างกลุ่มสาระที่ว่างคาบนั้นเข้าแทนได้ด้วย']];
  const typeOf = (l) => (l ? l.subject_kind || l.kind : 'personal');
  async function leaveDialog(l, d, own) {
    let ppl = [], ls = [];
    const self = own || !arranger();   // a teacher records only their own leave (the database checks it too)
    try { if (!self) ppl = await loadPeople(); ls = await Store.rpc('ss_leave_list'); } catch (e) { return UI.toast(e.message, 'error'); }
    const teachers = ppl.filter((p) => p.id);
    // owner (11 Dec 2026): pick the กลุ่มสาระ first, then the teacher list shows only that group
    const cnt = {}; teachers.forEach((p) => { cnt[p.dept || ''] = (cnt[p.dept || ''] || 0) + 1; });
    const depts = [...DEPTS.filter((x) => cnt[x]), ...Object.keys(cnt).filter((x) => x && !DEPTS.includes(x)), ...(cnt[''] ? [''] : [])].map((k) => [k, cnt[k]]);
    const teacherOpts = (dept) => `<option value="">— เลือกครู —</option>${teachers.filter((p) => dept === '*' || (p.dept || '') === dept).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.tt === false ? ' (ยังไม่มีตารางสอน)' : ''}</option>`).join('')}`;
    // ตำแหน่ง / วิทยฐานะ: from the teacher's newest leave that has them
    const last = (uid) => ls.find((x) => x.user_id === uid && (x.position || x.rank)) || {};
    // owner (18 Dec 2026): จัดสอนแทน OR แลกคาบ (old leaves with both keep the first) · ใบงาน is an extra tick
    const lw = (l && l.ways) || ['sub'], way = lw.includes('swap') && !lw.includes('sub') ? 'swap' : 'sub', ws = lw.includes('worksheet');
    const legacy = l && !l.form;
    const dlg = UI.dialog({ title: l ? 'แก้ไขการลา · ' + l.name : self ? 'บันทึกการลา / ไปราชการ ของฉัน' : 'บันทึกการลา / ไปราชการ', submitLabel: l ? 'บันทึก' : 'บันทึกแล้วไปจัดคาบ',
      body: `<div class="form-grid">
        ${l || self ? '' : `<div class="field" style="grid-column:1/-1"><label for="ss-dept">กลุ่มสาระ</label><select class="input" id="ss-dept"><option value="*">ทุกกลุ่มสาระ (${teachers.length} คน)</option>${depts.map(([k, n]) => `<option value="${esc(k)}">${esc(k || 'ยังไม่ระบุกลุ่มสาระ')} (${n} คน)</option>`).join('')}</select></div>`}
        <div class="field" style="grid-column:1/-1"><label>ครูผู้ลา *</label>${l || self ? `<input class="input" value="${esc(l ? l.name : Store.profile.name || '')}" disabled>` : `<div class="find-sel"><select class="input" name="user_id" id="ss-teacher" required>${teacherOpts('*')}</select></div>`}</div>
        <div class="field"><label>ประเภท *</label><select class="input" name="type" id="ss-type" required>${(legacy ? Object.entries(KIND) : TYPES).map(([k, t]) => `<option value="${k}" ${typeOf(l) === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="field"></div>
        <div class="field"><label>วันที่เริ่มต้น *</label><input class="input" type="date" name="from_date" required min="${addDays(today(), -7)}" max="${addDays(today(), 60)}" value="${esc(l ? l.from_date : d || today())}" ${l && l.flow && l.flow !== 'draft' ? 'disabled' : ''}></div>
        <div class="field"><label>วันที่สิ้นสุด *</label><input class="input" type="date" name="to_date" required min="${addDays(today(), -7)}" max="${addDays(today(), 60)}" value="${esc(l ? l.to_date : d || today())}" ${l && l.flow && l.flow !== 'draft' ? 'disabled' : ''}></div>
        <div class="field" style="grid-column:1/-1"><label>เหตุผล / หมายเหตุ</label><textarea class="input" name="note" maxlength="300" rows="2">${esc(l && l.note || '')}</textarea></div></div>
        ${legacy ? '' : `<fieldset class="ss-formhead" id="ss-fh"><legend>หัวแบบฟอร์มจัดสอนแทน / แลกคาบ</legend><div class="form-grid">
          <div class="field"><label>ตำแหน่ง</label><input class="input" name="position" maxlength="100" value="${esc(l && l.position || '')}"></div>
          <div class="field"><label>วิทยฐานะ</label><input class="input" name="rank" maxlength="100" value="${esc(l && l.rank || '')}"></div>
          <div class="field"><label>อ้างถึงคำสั่งที่ (ถ้ามี)</label><input class="input" name="order_no" maxlength="20" placeholder="เช่น 123/2569" value="${esc(l && l.order_no || '')}"></div>
          <div class="field"><label>สั่ง ณ วันที่ (ถ้ามี)</label><input class="input" type="date" name="order_date" value="${esc(l && l.order_date || '')}"></div></div>
          <div class="muted small" style="margin:6px 0">ความประสงค์ (เลือกจัดสอนแทน หรือแลกคาบ 1 แนวทาง · ใบงานเลือกเพิ่มได้)</div>
          ${WAYS.map(([k, t, h]) => `<label class="ss-way"><input type="${k === 'worksheet' ? 'checkbox' : 'radio'}" name="${k === 'worksheet' ? 'way_worksheet' : 'way'}" value="${k}" ${(k === 'worksheet' ? ws : way === k) ? 'checked' : ''}> <span>${esc(t)}<span class="muted small" style="display:block">${esc(h)}</span></span></label>`).join('')}</fieldset>`}
        <div class="muted small">ระบบสร้างรายการคาบจากตารางสอนของครูคนนี้ (เฉพาะวันจันทร์–ศุกร์) · ครูที่มีวงเล็บ "ยังไม่มีตารางสอน" ต้องจับคู่ชื่อที่ ตารางสอน → จับคู่ชื่อครู ก่อน</div>`,
      onSubmit: async (v) => {
        const from = v.from_date || (l && l.from_date), to = v.to_date || (l && l.to_date);
        if (to < from) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น');
        const sk = ['personal', 'duty', 'study'].includes(v.type) ? v.type : '';
        const p = { id: l ? l.id : null, user_id: l ? l.user_id : self ? Store.profile.id : v.user_id, from_date: from, to_date: to, note: v.note,
          kind: sk ? '' : v.type, subject_kind: legacy ? '' : sk, form: !legacy,
          position: v.position || '', rank: v.rank || '', order_no: v.order_no || '', order_date: v.order_date || '',
          ways: [v.way, v.way_worksheet ? 'worksheet' : ''].filter(Boolean) };
        if (legacy) { p.kind = v.type; delete p.subject_kind; }
        const r = await Store.rpc('ss_leave_save', { p });
        if (!r.items) UI.toast('บันทึกการลาแล้ว แต่ไม่มีคาบที่ต้องจัด (ครูคนนี้ยังไม่มีตารางสอนในระบบ หรือไม่มีคาบในวันที่เลือก)', 'info');
        if (legacy) { App.go(`#/sub?tab=day&d=${from}`); App.render(); } else App.go('#/sub/leave/' + r.id);
      } });
    const dsel = document.getElementById('ss-dept'), tsel = document.getElementById('ss-teacher'), ty = document.getElementById('ss-type');
    if (dsel) dsel.addEventListener('change', () => { tsel.innerHTML = teacherOpts(dsel.value); });
    if (tsel) tsel.addEventListener('change', () => {
      const x = last(tsel.value), f = dlg.form;
      if (!f.position.value && x.position) f.position.value = x.position;
      if (!f.rank.value && x.rank) f.rank.value = x.rank;
    });
    if (self && !l) { const x = last(Store.profile.id), f = dlg.form; if (x.position) f.position.value = x.position; if (x.rank) f.rank.value = x.rank; }
    const fh = document.getElementById('ss-fh');
    const showHead = () => { if (fh) fh.hidden = !['personal', 'duty', 'study'].includes(ty.value); };
    if (ty) { ty.addEventListener('change', showHead); showHead(); }
  }
  async function leaves() {
    const ar = arranger(), ls = ((await Store.rpc('ss_leave_list')) || []).filter((l) => ar || l.user_id === Store.profile.id);
    out('leaves', `${ar ? '' : `<div class="notice info" style="margin-bottom:12px">${icon('info', 'i16')}<div>บันทึกการลาของคุณ แล้วกด "จัดคาบ" เลือกครูสอนแทน / แลกคาบเอง (ระบบเรียงครูที่เหมาะให้) จากนั้นตรวจทานและประกาศ ครูที่รับคาบ หัวหน้ากลุ่มสาระ และรองผู้อำนวยการจะได้รับแจ้งให้ลงชื่อ</div></div>`}
      <div class="card"><div class="card-body">${ls.length ? `<div class="tbl-wrap"><table class="tbl" id="ss-lv"><thead><tr><th>ครู</th><th>ประเภท</th><th>วันที่</th><th>คาบ</th><th>สถานะ</th><th></th></tr></thead><tbody>
      ${ls.map((l) => `<tr><td><b>${esc(l.name)}</b>${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</td><td>${esc(l.subject_kind ? (TYPES.find((x) => x[0] === l.subject_kind) || [])[1] : KIND[l.kind] || l.kind)}${l.form ? ` ${flowBadge(l.flow)}` : ''}</td>
        <td>${fmtDate(l.from_date)}${l.to_date !== l.from_date ? ' – ' + fmtDate(l.to_date) : ''}</td><td>${l.items}${l.waiting ? ` <span class="badge b-warning">รอจัด ${l.waiting}</span>` : ''}</td>
        <td>${l.status === 'active' ? '<span class="badge b-success">ใช้งาน</span>' : '<span class="badge b-neutral">ยกเลิกแล้ว</span>'}</td>
        <td>${l.status === 'active' && (ar || l.form) ? `<div class="row-acts">${l.form ? `<a class="btn primary sm" href="#/sub/leave/${esc(l.id)}">${icon('list-checks', 'i16')}จัดคาบ</a>` : `<a class="btn secondary sm" href="#/sub?tab=day&d=${esc(l.from_date)}">${icon('eye', 'i16')}ดู</a>`}<button class="btn blue sm" data-edit="${esc(l.id)}">${icon('pencil', 'i16')}แก้ไข</button><button class="btn ghost sm" data-cancel="${esc(l.id)}">ยกเลิก</button></div>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : UI.empty(ar ? 'ยังไม่มีการลาที่บันทึก' : 'คุณยังไม่มีการลาที่บันทึก', 'calendar-x')}</div></div>`);
    const t = $('#ss-lv'); if (!t) return;
    t.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-edit],[data-cancel]'); if (!b) return;
      const l = ls.find((x) => x.id === (b.dataset.edit || b.dataset.cancel));
      if (b.dataset.edit) return leaveDialog(l);
      if (!(await UI.confirm(`ยกเลิกการลาของ ${l.name}? คาบสอนแทนทั้งหมดของการลานี้จะถูกยกเลิก และครูแทนได้รับแจ้ง`, { title: 'ยกเลิกการลา', ok: 'ยกเลิกการลา', tone: 'danger' }))) return;
      try { await Store.rpc('ss_leave_cancel', { p_id: l.id }); UI.toast('ยกเลิกแล้ว', 'success'); App.render(); } catch (err) { UI.toast(err.message, 'error'); }
    });
  }

  /* ---------- arrange one leave (new flow) ---------- */
  async function arrange(id) {
    const f = await Store.rpc('ss_form', { p_leave: id }), l = f.leave, items = f.items || [];
    if (!arranger() && l.user_id !== Store.profile.id) return out('leaves', `<div class="card"><div class="card-body">${UI.empty('จัดได้เฉพาะการลาของตัวเอง', 'lock')}</div></div>`);
    const pub = l.flow !== 'draft', days = [...new Set(items.map((x) => x.day))];
    const waiting = items.filter((x) => x.status === 'waiting').length;
    const row = (x) => `<tr data-id="${esc(x.id)}"><td>${esc(periodText(x.period))}</td><td><b>${esc(cls(x))}</b><div class="small">${esc(x.subject || '')}</div></td>
      <td>${x.status === 'waiting' ? '<span class="badge b-warning">รอจัด</span>' : choiceText(x)}${excBadge({ ...x, flow: l.flow })}${x.status === 'assigned' && x.run > f.max_run ? ` <span class="badge b-warning">สอนติดกัน ${Number(x.run)} คาบ</span>` : ''}
        ${x.signed_at ? ' <span class="badge b-success">ลงชื่อแล้ว</span>' : ''}${reasons.has(x.id) ? `<div class="muted small">${esc(reasons.get(x.id))}</div>` : ''}</td>
      <td><button type="button" class="btn ${x.locked ? 'amber' : 'ghost'} sm" data-lock aria-pressed="${x.locked ? 'true' : 'false'}" title="ล็อกแล้วจัดอัตโนมัติจะไม่เปลี่ยนคาบนี้">${icon(x.locked ? 'lock' : 'lock-open', 'i16')}${x.locked ? 'ล็อก' : 'ไม่ล็อก'}</button></td>
      <td><div class="row-acts"><button type="button" class="btn blue sm" data-choose>${icon('user-round-check', 'i16')}เลือก</button><button type="button" class="btn ghost sm" data-none>ไม่จัด</button>
        ${x.status !== 'waiting' ? '<button type="button" class="btn ghost sm" data-clear>ล้าง</button>' : ''}${pub ? '' : `<button type="button" class="btn secondary sm" data-one title="จัดอัตโนมัติคาบนี้" aria-label="จัดอัตโนมัติคาบนี้">${icon('wand-sparkles', 'i16')}</button>`}</div></td></tr>`;
    out('leaves', `<div class="page-head acts-only"><div class="actions">
        <a class="btn ghost" href="#/sub?tab=leaves">${icon('arrow-left')}${arranger() ? 'การลาทั้งหมด' : 'การลาของฉัน'}</a>
        ${pub ? '' : `<button class="btn green" id="ss-auto-all">${icon('wand-sparkles')}จัดอัตโนมัติทั้งหมด</button>`}
        ${l.status === 'active' ? `<button class="btn blue" id="ss-edit-leave">${icon('pencil')}แก้ไขการลา</button><button class="btn amber" id="ss-cancel-leave">${icon('trash-2')}ยกเลิกการลา</button>` : ''}
        <a class="btn primary" href="#/sub/form/${esc(l.id)}">${icon('file-signature')}${pub ? 'ดูแบบฟอร์ม / ลงชื่อ' : l.user_id === Store.profile.id && l.subject_kind ? 'ตรวจทานและยืนยัน' : 'ตรวจทานและประกาศ'}</a></div></div>
      ${!pub && l.returned_note ? `<div class="notice danger" style="margin-bottom:12px">${icon('circle-x', 'i16')}<div><b>ไม่อนุมัติ · ส่งกลับให้แก้ไข</b> โดย ${esc(l.returned_by || '')}<br>เหตุผล: ${esc(l.returned_note)}<br>แก้ไขคาบ / การลาแล้วกด "ตรวจทานและยืนยัน" อีกครั้ง</div></div>` : ''}
      <div class="card"><div class="card-body"><b>${esc(l.name || '')}</b> · ${esc((TYPES.find((x) => x[0] === (l.subject_kind || l.kind)) || [])[1] || '')} · ${range(l.from_date, l.to_date)} ${flowBadge(l.flow)}
        <div class="muted small">คาบทั้งหมด ${items.length} · รอจัด ${waiting} · ล็อกไว้ ${items.filter((x) => x.locked).length} · เรียงครูแทน: กลุ่มสาระเดียวกันก่อน แล้วดูคาบสอนในวัน คาบติดกัน (ไม่เกิน ${Number(f.max_run)}) และจำนวนครั้งที่สอนแทน</div>
        ${pub ? `<div class="notice warn" style="margin-top:8px">${icon('triangle-alert', 'i16')}<div>ประกาศแล้ว · จัดอัตโนมัติไม่ได้แล้ว เปลี่ยนครูทีละคาบ · ถ้าเปลี่ยนคาบใด ครูแถวนั้น หัวหน้ากลุ่มสาระ และรองผู้อำนวยการต้องลงชื่อใหม่</div></div>` : `<div class="muted small" style="margin-top:6px">จัดอัตโนมัติเป็นฉบับร่าง ยังไม่ส่งถึงใคร · ตรวจ / เปลี่ยนครูได้ก่อนกด "ตรวจทานและ${l.user_id === Store.profile.id && l.subject_kind ? 'ยืนยัน' : 'ประกาศ'}"</div>`}</div></div>
      ${days.map((d) => `<div class="card" style="margin-top:12px"><div class="card-body"><div class="ss-dayhead"><h3>${fmtDate(d)}</h3>${pub ? '' : `<button type="button" class="btn secondary sm" data-day="${esc(d)}">${icon('wand-sparkles', 'i16')}จัดอัตโนมัติวันนี้</button>`}</div>
        <div class="tbl-wrap"><table class="tbl ss-arr" data-no-page><thead><tr><th>คาบ</th><th>ห้อง / วิชา</th><th>ที่จัดไว้</th><th>ล็อก</th><th></th></tr></thead><tbody>${items.filter((x) => x.day === d).map(row).join('')}</tbody></table></div></div></div>`).join('')
        || `<div class="card" style="margin-top:12px"><div class="card-body">${UI.empty('ไม่มีคาบที่ต้องจัด', 'calendar-check')}</div></div>`}`);
    const editLeave = async () => { try { const z = ((await Store.rpc('ss_leave_list')) || []).find((y) => y.id === l.id); if (z) leaveDialog(z); } catch (err) { UI.toast(err.message, 'error'); } };
    const ask = async () => !pub || UI.confirm('ประกาศแล้ว เปลี่ยนแล้วครูแถวนี้ หัวหน้ากลุ่มสาระ และรองผู้อำนวยการต้องลงชื่อใหม่ ทำต่อไหม?', { title: 'แก้หลังประกาศ', ok: 'ทำต่อ', tone: 'warn' });
    const runAuto = async (dayList, item) => {
      let ok = 0, sw = 0, miss = 0;
      for (const d of dayList) {
        const r = await Store.rpc('ss_auto', { p_leave: id, p_day: d, p_item: item || null, p_skip: [...skipOf(id)] });   // one day per call keeps each call short
        (r.items || []).forEach((x) => { if (x.kind === 'sub') ok++; else if (x.kind === 'swap') sw++; else { miss++; reasons.set(x.id, (x.reasons && x.reasons.skipped_all ? 'ครูในกลุ่มที่เหลือถูกข้ามทั้งหมด · ใช้ "ขอเลือกครูต่างกลุ่มสาระ" ในหน้าต่างเลือก · ' : '') + reasonText(x.reasons)); } if (x.kind) reasons.delete(x.id); });
      }
      UI.toast(`จัดครูแทน ${ok} · แลกคาบ ${sw}${miss ? ` · ไม่พบครูที่เหมาะ ${miss} คาบ (ดูเหตุผลใต้คาบ)` : ''}`, miss ? 'warn' : 'success');
      App.render();
    };
    const edit = $('#ss-edit-leave');
    if (edit) edit.addEventListener('click', async () => {
      try { const x = ((await Store.rpc('ss_leave_list')) || []).find((y) => y.id === l.id); if (x) leaveDialog(x); else UI.toast('ไม่พบการลานี้', 'error'); } catch (err) { UI.toast(err.message, 'error'); }
    });
    const cancel = $('#ss-cancel-leave');
    if (cancel) cancel.addEventListener('click', async () => {
      if (!(await UI.confirm(`ยกเลิกการลาของ ${l.name || ''}? คาบสอนแทนทั้งหมดของการลานี้จะถูกยกเลิก และครูแทนได้รับแจ้ง`, { title: 'ยกเลิกการลา', ok: 'ยกเลิกการลา', tone: 'danger' }))) return;
      try { await Store.rpc('ss_leave_cancel', { p_id: l.id }); UI.toast('ยกเลิกแล้ว', 'success'); App.go('#/sub?tab=leaves'); } catch (err) { UI.toast(err.message, 'error'); }
    });
    const autoAll = $('#ss-auto-all');   // not drawn after publishing (C3)
    if (autoAll) autoAll.addEventListener('click', async (e) => {
      if (!(await UI.confirm('ให้ระบบจัดทุกคาบที่ไม่ได้ล็อก (คาบที่เลือกเองถูกล็อกไว้แล้ว ไม่เปลี่ยน)?', { title: 'จัดอัตโนมัติทั้งหมด', ok: 'จัดอัตโนมัติ' })) || !(await ask())) return;
      const b = e.currentTarget; b.disabled = true;
      try { await runAuto(days); } catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
    });
    document.getElementById('content').querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await ask())) return;
      b.disabled = true;
      try { await runAuto([b.dataset.day]); } catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
    }));
    document.getElementById('content').querySelectorAll('.ss-arr').forEach((t) => t.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const x = items.find((y) => y.id === b.closest('tr').dataset.id); if (!x) return;
      try {
        if (b.hasAttribute('data-lock')) { b.disabled = true; await Store.rpc('ss_lock', { p_id: x.id, p_on: !x.locked }); return App.render(); }
        if (b.hasAttribute('data-choose')) return chooseDialog(x, f, ask, editLeave);
        if (b.hasAttribute('data-none')) return noneDialog(x, ask);
        if (b.hasAttribute('data-clear')) {
          if (!(await ask())) return;
          await Store.rpc('ss_choose', { p_id: x.id, p: { kind: null } }); reasons.delete(x.id); return App.render();
        }
        if (b.hasAttribute('data-one')) { if (!(await ask())) return; b.disabled = true; return await runAuto([x.day], x.id); }
      } catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
    }));
  }

  async function chooseDialog(x, f, ask, editLeave) {
    const d = UI.dialog({ title: `จัดคาบ · ${cls(x)} ${periodText(x.period)}`, size: 'lg', body: 'กำลังหาครูที่เหมาะสม…', undo: false, footer: '<button type="button" class="btn ghost" data-close>ปิด</button>' });
    let c;
    try { c = await Store.rpc('ss_choices', { p_id: x.id }); } catch (e) { d.close(); return UI.toast(e.message, 'error'); }
    // spec 19 Dec 2026: 1 สอนแทนอย่างเดียว = same group only · 2 สอนแทน + ใบงาน / 3 แลกคาบ = same group first, other groups only when
    // nobody there passes or through "ขอเลือกครูต่างกลุ่มสาระ" (an exception the head approves); the database checks the same
    const w = c.ways || [], any = !w.some((k) => ['sub', 'swap', 'worksheet'].includes(k));
    const canSub = any || w.includes('sub') || w.includes('worksheet'), canSwap = any || w.includes('swap');
    const type1 = !any && !w.includes('worksheet') && !w.includes('swap');
    const lid = f.leave.id, skip = skipOf(lid);
    const free = c.sub.filter((k) => !k.busy);
    let exc = false, reason = '', note = '', tab = canSub ? 'sub' : 'swap';
    if (c.exception && c.exception.on) { exc = true; reason = c.exception.reason || ''; note = c.exception.note || ''; }
    const body = d.form.querySelector('.dialog-body');
    const light = (rows) => new Set(rows.slice().sort((a, b) => (a.periods_today + a.subs_month) - (b.periods_today + b.subs_month)).slice(0, 3).map((k) => k.user_id));
    const subRow = (k, low) => `<div class="list-row ss-cand${skip.has(k.user_id) ? ' ss-skipped' : ''}" data-s="${esc(String(k.name || '').toLowerCase())}">
      ${UI.staffAvatar(k.user_id, k.name || '', 'ss-av')}<div class="grow"><b>${esc(k.name || '')}</b>${low.has(k.user_id) ? ' <span class="badge b-success">ภาระน้อย</span>' : ''}
        <div class="muted small">${esc(k.dept || 'ไม่ระบุกลุ่มสาระ')} · ว่างคาบนี้${k.has_tt ? '' : ' (ยังไม่มีตารางสอนในระบบ · ตรวจเองว่าว่าง)'}</div>
        <div class="ss-tags"><span class="badge b-neutral">วันนี้สอน ${Number(k.periods_today)} คาบ</span><span class="badge b-neutral">เดือนนี้สอนแทน ${Number(k.subs_month || 0)} คาบ</span>${k.run_if > c.max_run ? `<span class="badge b-warning">ติดกัน ${Number(k.run_if)} คาบ (เกิน ${Number(c.max_run)})</span>` : ''}${k.duty ? `<span class="badge b-warning">มีภาระงาน: ${esc(k.duty)}</span>` : ''}</div></div>
      <div class="ss-pick">${skip.has(k.user_id) ? `<button type="button" class="btn ghost sm" data-unskip="${esc(k.user_id)}">ยกเลิกการข้าม</button>`
        : `<button type="button" class="btn blue sm" data-u="${esc(k.user_id)}">เลือกครูคนนี้</button><button type="button" class="btn ghost sm" data-skip="${esc(k.user_id)}">ข้ามรายชื่อครั้งนี้</button>`}</div></div>`;
    const swRow = (o) => `<div class="list-row ss-cand${skip.has(o.user_id) ? ' ss-skipped' : ''}" data-s="${esc(String(o.name || '').toLowerCase())}">
      ${UI.staffAvatar(o.user_id, o.name || '', 'ss-av')}<div class="grow"><b>${esc(o.name || '')}</b><div class="muted small">${esc(o.dept || 'ไม่ระบุกลุ่มสาระ')}</div>
        <div class="small">แลกกับ ${fmtDate(o.swap_day)} คาบ ${Number(o.swap_period)}${o.starts ? ` (${esc(o.starts)}–${esc(o.ends)})` : ''} · ${esc(o.subject || '')} ${esc(`ม.${o.grade}/${o.room}`)}${o.place ? ` · ห้อง ${esc(o.place)}` : ''}</div>
        <div class="muted small">ครู${esc(o.name || '')}มาสอนวิชาตัวเองคาบนี้ · ครูผู้ลาไปสอนวิชาตัวเองคาบ ${Number(o.swap_period)} ของ${fmtDate(o.swap_day)}</div></div>
      <div class="ss-pick">${skip.has(o.user_id) ? `<button type="button" class="btn ghost sm" data-unskip="${esc(o.user_id)}">ยกเลิกการข้าม</button>`
        : `<button type="button" class="btn green sm" data-sw="${esc(o.user_id)}|${esc(o.swap_day)}|${Number(o.swap_period)}">เลือกคู่แลก</button><button type="button" class="btn ghost sm" data-skip="${esc(o.user_id)}">ข้ามรายชื่อครั้งนี้</button>`}</div></div>`;
    const draw = () => {
      const isSub = tab === 'sub', rows = isSub ? free : c.swap;
      const p = poolOf(rows, isSub ? 'sub' : 'swap', w, exc), shown = p.list.filter((k) => !skip.has(k.user_id)), skipped = p.list.filter((k) => skip.has(k.user_id));
      const low = isSub ? light(shown) : new Set();
      const canExc = !any && !p.type1 && p.inGroup > 0 && !exc && (isSub ? w.includes('worksheet') : true);
      body.innerHTML = `<div class="muted small">${esc(x.subject || '')} · ${fmtDate(x.day)} · ตอนนี้: ${choiceText(x)}${x.exception ? ' <span class="badge b-warning">ข้อยกเว้น</span>' : ''}</div>
        ${canSub && canSwap ? `<div class="seg" style="margin:8px 0" role="tablist"><button type="button" role="tab" data-tab="sub" class="${isSub ? 'on' : ''}" aria-selected="${isSub}">สอนแทน</button><button type="button" role="tab" data-tab="swap" class="${isSub ? '' : 'on'}" aria-selected="${!isSub}">แลกคาบ</button></div>` : ''}
        ${any ? '' : `<div class="muted small">การลานี้เลือก: ${esc(WAYS.filter(([k]) => w.includes(k)).map((y) => y[2]).join(' · '))}</div>`}
        <div class="notice info" style="margin:8px 0">${icon('info', 'i16')}<div>${exc ? 'ข้อยกเว้น: แสดงครูต่างกลุ่มสาระ · หัวหน้ากลุ่มสาระอนุมัติตอนลงนาม · คาบนี้ยังไม่เข้าตารางจริงจนกว่าตอบรับและอนุมัติครบ'
          : p.type1 ? `สอนแทนอย่างเดียว: เฉพาะครูกลุ่มสาระ${esc(c.orig_dept || 'เดียวกัน')}ที่ว่าง`
          : p.opened ? 'ไม่พบครูภายในกลุ่มสาระที่สามารถจัดคาบได้ ระบบจึงเปิดให้ค้นหาครูต่างกลุ่มสาระ'
          : any ? 'เลือกครูที่ว่างได้ทุกกลุ่มสาระ (การลาแบบเดิม)' : `แสดงเฉพาะครูกลุ่มสาระ${esc(c.orig_dept || 'เดียวกัน')}ที่${isSub ? 'ว่าง' : 'แลกได้'}`} · เลือกใครก็ได้ในรายชื่อ ระบบแค่แนะนำ</div></div>
        ${exc ? `<div class="form-grid"><div class="field"><label for="ss-exr">เหตุผลขอข้อยกเว้น</label><select class="input" id="ss-exr" required><option value="">— เลือกเหตุผล —</option>${EXC.map(([k, t]) => `<option value="${k}" ${k === reason ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
          <div class="field" id="ss-exn-f" ${reason === 'other' ? '' : 'hidden'}><label for="ss-exn">ระบุเหตุผล</label><input class="input" id="ss-exn" maxlength="200" value="${esc(note)}"></div></div>
          <button type="button" class="btn ghost sm" data-noexc>${icon('arrow-left', 'i16')}กลับไปเลือกครูในกลุ่มสาระ</button>` : ''}
        <div class="field" style="margin:8px 0"><label for="ss-f">ค้นหาชื่อครู</label><input class="input" id="ss-f" placeholder="ชื่อครู"></div>
        ${shown.map((k) => (isSub ? subRow(k, low) : swRow(k))).join('') || `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>${p.type1
          ? `ไม่มีครูกลุ่มสาระเดียวกันให้เลือก${skipped.length ? ' (ข้ามไว้ ' + skipped.length + ' คน)' : ''} · แนะนำแก้การลา เพิ่ม "ใบงาน" จึงเลือกครูต่างกลุ่มได้`
          : skipped.length && !exc ? `ข้ามครูในกลุ่มสาระไว้ครบแล้ว (${skipped.length} คน) · กด "ยกเลิกการข้าม" ด้านล่าง หรือ "ขอเลือกครูต่างกลุ่มสาระ"`
          : `ไม่มี${isSub ? 'ครูว่าง' : 'คู่แลก'}ให้เลือก · ${esc(reasonText(c.reasons))}`}</div></div>`}
        ${p.type1 && !shown.length && editLeave ? '<button type="button" class="btn amber" data-addws>แก้การลา เพิ่มใบงาน</button>' : ''}
        ${skipped.length ? `<details style="margin-top:8px"><summary>ข้ามไว้ในคำขอนี้ (${skipped.length})</summary>${skipped.map((k) => (isSub ? subRow(k, new Set()) : swRow(k))).join('')}</details>` : ''}
        ${canExc ? `<div class="ss-exc"><div class="muted small">ประสานงานในกลุ่มสาระไม่ได้ / ไม่สะดวก?</div><button type="button" class="btn amber" data-exc>${icon('shuffle', 'i16')}ขอเลือกครูต่างกลุ่มสาระ</button></div>` : ''}
        ${!any && p.type1 && free.some((k) => !k.same_dept) ? '<div class="muted small" style="margin-top:8px">สอนแทนอย่างเดียวขอข้อยกเว้นไม่ได้ ถ้าจะให้ครูต่างกลุ่มสอนแทน ต้องมีใบงาน</div>' : ''}`;
      UI.refreshIcons(); UI.hydratePhotos(body);
      const fi = body.querySelector('#ss-f');
      fi.addEventListener('input', (e) => { const s = e.target.value.trim().toLowerCase(); body.querySelectorAll('.ss-cand').forEach((y) => { y.hidden = !!s && !y.dataset.s.includes(s); }); });
      const exr = body.querySelector('#ss-exr');
      if (exr) exr.addEventListener('change', () => { reason = exr.value; body.querySelector('#ss-exn-f').hidden = reason !== 'other'; });
      const exn = body.querySelector('#ss-exn'); if (exn) exn.addEventListener('input', () => { note = exn.value; });
    };
    draw();
    body.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; return draw(); }
      if (e.target.closest('[data-exc]')) { exc = true; return draw(); }
      if (e.target.closest('[data-noexc]')) { exc = false; reason = ''; note = ''; return draw(); }
      if (e.target.closest('[data-addws]')) { d.close(); return editLeave(); }
      const sk = e.target.closest('[data-skip],[data-unskip]');
      if (sk) { if (sk.dataset.skip) skip.add(sk.dataset.skip); else skip.delete(sk.dataset.unskip); skipSet(lid, skip); return draw(); }
      const b = e.target.closest('[data-u],[data-sw]'); if (!b) return;
      if (exc && (!reason || (reason === 'other' && note.trim().length < 3))) { UI.toast(reason ? 'ระบุเหตุผลอื่น 3–200 ตัวอักษร' : 'เลือกเหตุผลขอข้อยกเว้น', 'error'); return body.querySelector(reason ? '#ss-exn' : '#ss-exr').focus(); }
      if (!(await ask())) return;
      b.disabled = true;
      const ex = exc ? { exception: { reason, note: reason === 'other' ? note.trim() : '' } } : {};
      try {
        if (b.dataset.u) await Store.rpc('ss_choose', { p_id: x.id, p: { kind: 'sub', user: b.dataset.u, ...ex } });
        else { const [u, day, per] = b.dataset.sw.split('|'); await Store.rpc('ss_choose', { p_id: x.id, p: { kind: 'swap', user: u, swap_day: day, swap_period: Number(per), ...ex } }); }
        reasons.delete(x.id); d.close(); UI.toast(exc ? 'บันทึกแล้ว · คาบนี้รออนุมัติข้อยกเว้น' : 'บันทึกแล้ว (ล็อกคาบนี้ไว้ จัดอัตโนมัติจะไม่เปลี่ยน)', 'success'); App.render();
      } catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
    });
  }

  /* ---------- mine ---------- */
  async function mine() {
    const rows = myRows(await list(addDays(today(), -30), addDays(today(), 60)), Store.profile.id);
    const t = today(), up = rows.filter((r) => r.day >= t), past = rows.filter((r) => r.day < t).reverse();
    const tbl = (rs) => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>คาบ</th><th>ห้อง / วิชา</th><th>สอนแทน</th></tr></thead><tbody>
      ${rs.map((r) => `<tr><td>${fmtDate(r.day)}${r.day === t ? ' <span class="badge b-danger">วันนี้</span>' : ''}</td><td>${esc(periodText(r.period))}</td><td><b>${esc(cls(r))}</b><div class="small">${esc(r.subject || '')}${r.place ? ` · ${esc(r.place)}` : ''}</div></td><td>${esc(r.orig_name || '')}${r.id.endsWith(':back') ? ` <span class="badge b-info">${esc(r.note)}</span>` : r.kind === 'swap' ? ' <span class="badge b-info">แลกคาบ</span>' : ''}${r.form && r.flow === 'published' && !r.signed_at && !r.id.endsWith(':back') ? ` <a class="badge b-warning" href="#/sub/form/${esc(r.leave_id)}">รอคุณลงชื่อ</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    out('mine', `<div class="page-head acts-only"><div class="actions"><button class="btn primary" id="ss-my-leave">${icon('calendar-plus')}บันทึกการลา / ไปราชการ${arranger() ? '' : ' ของฉัน'}</button><a class="btn blue" href="#/sub?tab=leaves">${icon('list-checks')}${arranger() ? 'การลา / ไปราชการ' : 'การลาของฉัน / จัดคาบ'}</a></div></div>
      <div class="card"><div class="card-body"><h3 style="margin-top:0">คาบสอนแทนที่จะถึง (${up.length})</h3>${up.length ? tbl(up) : UI.empty('ไม่มีคาบสอนแทนที่จะถึง', 'calendar-check')}</div></div>
      <div class="card" style="margin-top:12px"><div class="card-body"><h3 style="margin-top:0">ที่ผ่านมา 30 วัน (${past.length})</h3>${past.length ? tbl(past) : UI.empty('ไม่มี', 'inbox')}</div></div>`);
    $('#ss-my-leave').addEventListener('click', () => (arranger() ? leaveDialog(null) : leaveDialog(null, null, true)));   // arrangers pick any teacher
  }

  /* ---------- report ---------- */
  async function report(q) {
    const t = today(), from = q.get('from') || t.slice(0, 8) + '01', to = q.get('to') || t, who = q.get('who') || '';
    let rows = await list(from, to);
    if (who) rows = rows.filter((r) => r.sub_user === who);
    const names = [...new Map((await list(from, to)).filter((r) => r.sub_user).map((r) => [r.sub_user, r.sub_name])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'th'));
    const pt = perTeacher(rows);
    out('report', `<div class="card"><div class="card-body"><div class="toolbar">
        <div class="field"><label>ตั้งแต่วันที่</label><input class="input" type="date" id="rp-from" value="${esc(from)}"></div>
        <div class="field"><label>ถึง</label><input class="input" type="date" id="rp-to" value="${esc(to)}"></div>
        <div class="field grow"><label>ครูผู้สอนแทน</label><div class="find-sel"><select class="input" id="rp-who"><option value="">ทุกคน</option>${names.map(([id, n]) => `<option value="${esc(id)}" ${id === who ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div></div></div>
      <div class="actions" style="margin:8px 0"><button class="btn primary" id="rp-memo">${icon('printer', 'i16')}บันทึกข้อความสรุปการจัดสอนแทน</button><button class="btn green" id="rp-load">${icon('printer', 'i16')}สรุปภาระงานสอนแทนรายบุคคล</button></div>
      <div class="muted small">คาบที่ต้องสอนแทน ${rows.length} · จัดครูแทนแล้ว ${rows.filter((r) => r.status === 'assigned').length} · ไม่จัด ${rows.filter((r) => r.status === 'none').length} · รอจัด ${rows.filter((r) => r.status === 'waiting').length}</div>
      ${pt.length ? `<div class="tbl-wrap" style="margin-top:8px"><table class="tbl"><thead><tr><th>ครูผู้สอนแทน</th><th>จำนวนคาบ</th></tr></thead><tbody>${pt.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.n}</td></tr>`).join('')}</tbody></table></div>` : UI.empty('ไม่มีการสอนแทนในช่วงนี้', 'inbox')}</div></div>`);
    const go = () => App.go(`#/sub?tab=report&from=${$('#rp-from').value}&to=${$('#rp-to').value}&who=${$('#rp-who').value}`);
    ['rp-from', 'rp-to', 'rp-who'].forEach((id) => $('#' + id).addEventListener('change', go));
    $('#rp-memo').addEventListener('click', () => printSheet(memoSheet(from, to, rows)));
    $('#rp-load').addEventListener('click', () => printSheet(loadSheet(from, to, rows)));
  }

  /* ---------- settings ---------- */
  async function settings() {
    const ppl = await loadPeople(true), admin = Store.isAdmin('sub');
    const [{ data: st }, { data: hs }, staff] = await Promise.all([Store.sb.from('ss_settings').select('*').eq('id', 1).maybeSingle(), Store.sb.from('ss_heads').select('dept,user_id'),
      admin ? Store.rpc('sv_staff_list') : Promise.resolve([])]);
    const nameOf = new Map((staff || []).map((u) => [u.id, u.name || u.email])); ppl.forEach((p) => nameOf.set(p.id, p.name));
    const set = st || { max_run: 3, deputy_name: 'นายยุทธนา กองโค' };
    const signCard = `<div class="card" style="margin-bottom:12px"><div class="card-body"><h3 style="margin-top:0">ผู้ลงนามแบบจัดสอนแทน / แลกคาบ</h3>
      <div class="notice info">${icon('info', 'i16')}<div>หัวหน้ากลุ่มสาระลงนาม "เห็นควรอนุญาต" ในแบบของครูกลุ่มสาระตัวเอง (กลุ่มที่ยังไม่ได้ตั้ง ผู้ดูแล TK-Academic ลงนามแทน) · รองผู้อำนวยการลงนาม "อนุญาต" ด้วยบัญชีที่เลือกด้านล่าง</div></div>
      ${admin ? `<div class="form-grid"><div class="field"><label for="st-dep">บัญชีรองผู้อำนวยการกลุ่มบริหารวิชาการ</label><div class="find-sel"><select class="input" id="st-dep"><option value="">— ยังไม่ตั้ง —</option>${(staff || []).map((u) => `<option value="${esc(u.id)}" ${u.id === set.deputy_user ? 'selected' : ''}>${esc(u.name || u.email)}</option>`).join('')}</select></div></div>
        <div class="field"><label for="st-depn">ชื่อที่พิมพ์ใต้ช่องลงนาม</label><input class="input" id="st-depn" maxlength="100" value="${esc(set.deputy_name || '')}"></div>
        <div class="field"><label for="st-run">คาบที่ครูแทนสอนติดกันได้สูงสุด</label><input class="input" id="st-run" type="number" min="1" max="8" value="${esc(set.max_run)}"></div>
        <div class="field"><label>&nbsp;</label><button class="btn primary" id="st-save">${icon('save', 'i16')}บันทึก</button></div></div>` : `<div class="muted small">รองผู้อำนวยการ: ${esc(nameOf.get(set.deputy_user) || 'ยังไม่ตั้ง')} · คาบติดกันสูงสุด ${Number(set.max_run)}</div>`}
      <div class="tbl-wrap" style="margin-top:8px"><table class="tbl" data-no-page id="st-heads"><thead><tr><th>กลุ่มสาระ</th><th>หัวหน้ากลุ่มสาระ (ลงนาม)</th></tr></thead><tbody>
      ${DEPTS.map((dp) => { const mine = (hs || []).filter((h) => h.dept === dp);
        return `<tr><td>${esc(dp)}</td><td><div class="ss-tags">${mine.map((h) => `<span class="badge b-purple">${esc(nameOf.get(h.user_id) || '-')}${admin ? ` <button type="button" class="btn ghost sm" data-hd="${esc(dp)}|${esc(h.user_id)}" aria-label="เอาออก">✕</button>` : ''}</span>`).join('') || '<span class="muted small">ยังไม่ตั้ง</span>'}</div>
          ${admin ? `<div class="find-sel" style="margin-top:6px;max-width:320px"><select class="input" data-ha="${esc(dp)}" aria-label="เพิ่มหัวหน้ากลุ่มสาระ ${esc(dp)}"><option value="">+ เพิ่มหัวหน้ากลุ่มสาระ</option>${ppl.filter((p) => p.dept === dp && !mine.some((h) => h.user_id === p.id)).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}</td></tr>`; }).join('')}</tbody></table></div></div></div>`;
    // places (owner, 19 Dec 2026): how many classes a place takes at the same time; not listed = 1 (never assumed shared)
    const { data: pls } = await Store.sb.from('ss_places').select('place,capacity,note').order('place');
    const placeCard = admin ? `<div class="card" style="margin-bottom:12px"><div class="card-body"><h3 style="margin-top:0">สถานที่ (ตรวจตอนแลกคาบ)</h3>
      <div class="notice info">${icon('info', 'i16')}<div>ทุกสถานที่ในตารางสอนรับได้ 1 ห้องเรียนต่อคาบ จนกว่าจะตั้งที่นี่ (เช่น สนาม / โดม ที่ใช้พร้อมกันหลายห้อง) · แลกคาบที่ทำให้สถานที่เกินจำนวนจะถูกปฏิเสธ</div></div>
      <form class="form-grid" id="pl-f"><div class="field"><label for="pl-p">สถานที่ (ตามตารางสอน)</label><input class="input" id="pl-p" list="pl-dl" maxlength="60" required></div>
        <div class="field"><label for="pl-c">ห้องเรียนพร้อมกันได้</label><input class="input" id="pl-c" type="number" min="1" max="50" value="2" required></div>
        <div class="field"><label for="pl-n">หมายเหตุ</label><input class="input" id="pl-n" maxlength="200"></div>
        <div class="field"><label>&nbsp;</label><button class="btn primary">${icon('save', 'i16')}บันทึก</button></div></form><datalist id="pl-dl"></datalist>
      ${(pls || []).length ? `<div class="tbl-wrap" style="margin-top:8px"><table class="tbl" data-no-page><thead><tr><th>สถานที่</th><th>ห้องเรียนพร้อมกัน</th><th>หมายเหตุ</th></tr></thead><tbody>${pls.map((x) => `<tr><td>${esc(x.place)}</td><td>${Number(x.capacity)}</td><td>${esc(x.note || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="muted small" style="margin-top:8px">ยังไม่ได้ตั้งสถานที่ใด</div>'}</div></div>` : '';
    out('settings', placeCard + signCard + `<div class="card"><div class="card-body"><div class="notice info">${icon('info', 'i16')}<div>กลุ่มสาระใช้ให้คะแนน "กลุ่มสาระเดียวกัน" (+10) ตอนเรียงรายชื่อครูแทน · ครูที่มีป้าย "ยังไม่มีตารางสอน" เลือกเป็นครูแทนได้ด้วยมือ แต่ปุ่มจัดอัตโนมัติจะไม่เลือก ให้จับคู่ชื่อที่ ตารางสอน → จับคู่ชื่อครู · ${admin ? 'ติ๊ก "ผู้จัดสอนแทน" ให้ครูที่บันทึกการลาและจัดครูแทนได้' : 'ผู้ดูแล TK-Academic เป็นคนให้สิทธิ์ผู้จัดสอนแทน'}</div></div>
      <div class="toolbar"><div class="field grow"><label>ค้นหา</label><input class="input" id="st-f" placeholder="ชื่อครู"></div></div>
      <div class="tbl-wrap"><table class="tbl" id="st-t"><thead><tr><th>ชื่อ</th><th>กลุ่มสาระ</th><th>ผู้จัดสอนแทน</th></tr></thead><tbody>
      ${ppl.map((p) => `<tr data-s="${esc(String(p.name || '').toLowerCase())}"><td>${esc(p.name)}${p.tt === false ? ' <span class="badge b-warning">ยังไม่มีตารางสอน</span>' : ''}</td>
        <td><select class="input" data-dept="${esc(p.id)}" aria-label="กลุ่มสาระของ ${esc(p.name)}"><option value="">— ไม่ระบุ —</option>${DEPTS.map((x) => `<option ${x === p.dept ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></td>
        <td>${p.acad ? '<span class="badge b-info">ผู้ดูแล</span>' : `<label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" data-role="${esc(p.id)}" ${p.arranger ? 'checked' : ''} ${admin ? '' : 'disabled'}> ผู้จัดสอนแทน</label>`}</td></tr>`).join('')}</tbody></table></div></div></div>`);
    const plf = $('#pl-f');
    if (plf) {
      const p0 = (periods || [])[0];
      if (p0) (async () => {   // place names from this term's timetable, for the datalist only
        const seen = new Set();
        for (let i = 0; i < 10; i++) {
          const { data, error } = await Store.sb.from('tt_slots').select('place').eq('year', p0.year).eq('term', p0.term).eq('kind', 'class').not('place', 'is', null).range(i * 1000, i * 1000 + 999);
          if (error || !data) break; data.forEach((r) => r.place && seen.add(r.place)); if (data.length < 1000) break;
        }
        const dl = $('#pl-dl'); if (dl) dl.innerHTML = [...seen].sort((a2, b2) => a2.localeCompare(b2, 'th')).map((v) => `<option value="${esc(v)}">`).join('');
      })();
      plf.addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await Store.rpc('ss_place_save', { p: { place: $('#pl-p').value, capacity: Number($('#pl-c').value), note: $('#pl-n').value } }); UI.toast('บันทึกสถานที่แล้ว', 'success'); App.render(); }
        catch (err) { UI.toast(err.message, 'error'); }
      });
    }
    const sv = $('#st-save');
    if (sv) sv.addEventListener('click', async () => {
      sv.disabled = true;
      try { await Store.rpc('ss_settings_save', { p: { max_run: Number($('#st-run').value), deputy_user: $('#st-dep').value || null, deputy_name: $('#st-depn').value } }); UI.toast('บันทึกแล้ว', 'success'); }
      catch (err) { UI.toast(err.message, 'error'); } finally { sv.disabled = false; }
    });
    const ht = $('#st-heads');
    ht.addEventListener('change', async (e) => {
      const s2 = e.target.closest('[data-ha]'); if (!s2 || !s2.value) return;
      try { await Store.rpc('ss_heads_set', { p_dept: s2.dataset.ha, p_user: s2.value, p_on: true }); UI.toast('เพิ่มหัวหน้ากลุ่มสาระแล้ว', 'success'); App.render(); } catch (err) { UI.toast(err.message, 'error'); }
    });
    ht.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-hd]'); if (!b) return;
      const [dp, u] = b.dataset.hd.split('|');
      if (!(await UI.confirm(`เอา ${nameOf.get(u) || ''} ออกจากหัวหน้ากลุ่มสาระ ${dp}?`, { title: 'หัวหน้ากลุ่มสาระ', ok: 'เอาออก', tone: 'warn' }))) return;
      try { await Store.rpc('ss_heads_set', { p_dept: dp, p_user: u, p_on: false }); App.render(); } catch (err) { UI.toast(err.message, 'error'); }
    });
    $('#st-f').addEventListener('input', (e) => { const s = e.target.value.trim().toLowerCase(); UI.filterRows($('#st-t'), (tr) => !s || tr.dataset.s.includes(s)); });
    $('#st-t').addEventListener('change', async (e) => {
      const s = e.target.closest('[data-dept]'), c = e.target.closest('[data-role]');
      try {
        if (s) { await Store.rpc('ss_dept_set', { p_user: s.dataset.dept, p_dept: s.value }); UI.toast('บันทึกกลุ่มสาระแล้ว', 'success'); }
        if (c) { await Store.rpc('ss_role_set', { p_user: c.dataset.role, p_on: c.checked }); UI.toast(c.checked ? 'ให้สิทธิ์ผู้จัดสอนแทนแล้ว' : 'เอาสิทธิ์ออกแล้ว', 'success'); }
        people = null;
      } catch (err) { UI.toast(err.message, 'error'); if (c) c.checked = !c.checked; }
    });
  }

  /* ---------- printed documents (drawn from the rows each time) ---------- */
  const head = (title) => `<div class="hd"><img src="img/school.png?v=20261224o" alt=""><div><h2>${esc(title)}</h2><div>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</div></div></div>`;
  const signs = (a, b) => `<div class="signs"><div><div class="ln">ลงชื่อ ......................................................</div><div>(......................................................)</div><div>${esc(a)}</div></div>
    <div><div class="ln">ลงชื่อ ......................................................</div><div>(......................................................)</div><div>${esc(b)}</div></div></div>`;
  const range = (f, t) => (f === t ? fmtDate(f) : `${fmtDate(f)} ถึง ${fmtDate(t)}`);
  const detailTable = (rows, withDay) => `<table><thead><tr>${withDay ? '<th style="width:22%">วันที่</th>' : ''}<th style="width:16%">คาบ</th><th>ห้อง / วิชา</th><th>ครูที่ลา</th><th>ครูสอนแทน</th></tr></thead><tbody>
    ${rows.map((r) => `<tr>${withDay ? `<td>${fmtDate(r.day)}</td>` : ''}<td>${esc(periodText(r.period))}</td><td>${esc(cls(r))} ${esc(r.subject || '')}</td><td>${esc(r.orig_name || '')}</td>
      <td>${r.status === 'assigned' ? esc(r.sub_name || '') : r.status === 'none' ? 'ไม่จัดครูแทน' + (r.note ? ` (${esc(r.note)})` : '') : 'รอจัด'}</td></tr>`).join('') || '<tr><td colspan="5">ไม่มีรายการ</td></tr>'}</tbody></table>`;
  const daySheet = (d, rows) => `<div class="svq">${head('ตารางสอนแทนประจำวัน')}<div style="text-align:center;margin:6px 0">${fmtDate(d)}</div>${detailTable(rows, false)}${signs('ผู้จัดสอนแทน', 'รองผู้อำนวยการกลุ่มบริหารวิชาการ')}</div>`;
  const memoSheet = (f, t, rows) => `<div class="svq"><h2 style="text-align:center">บันทึกข้อความ</h2>
    <table><tr><td><b>ส่วนราชการ</b> กลุ่มบริหารวิชาการ โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</td></tr><tr><td><b>วันที่</b> ${fmtDate(today())}</td></tr>
      <tr><td><b>เรื่อง</b> สรุปรายงานการจัดสอนแทน ระหว่างวันที่ ${range(f, t)}</td></tr></table>
    <p>เรียน ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p>
    <p style="text-indent:2em">ตามที่มีครูลาหรือไปราชการ ระหว่างวันที่ ${range(f, t)} กลุ่มบริหารวิชาการได้จัดครูสอนแทน รวม ${rows.filter((r) => r.status === 'assigned').length} คาบ จากคาบที่ต้องสอนแทนทั้งหมด ${rows.length} คาบ รายละเอียดดังนี้</p>
    <b>1. รายละเอียดการจัดสอนแทน</b>${detailTable(rows, true)}
    <b>2. สรุปผลการสอนแทนรายบุคคล</b><table><thead><tr><th>ครูผู้สอนแทน</th><th style="width:25%">จำนวนคาบ</th></tr></thead><tbody>${perTeacher(rows).map((p) => `<tr><td>${esc(p.name)}</td><td>${p.n}</td></tr>`).join('') || '<tr><td colspan="2">ไม่มี</td></tr>'}</tbody></table>
    <p style="text-indent:2em">จึงเรียนมาเพื่อโปรดทราบ</p>${signs('ผู้รายงาน', 'รองผู้อำนวยการกลุ่มบริหารวิชาการ')}</div>`;
  const loadSheet = (f, t, rows) => `<div class="svq">${head('สรุปภาระงานสอนแทนรายบุคคล')}<div style="text-align:center;margin:6px 0">ระหว่างวันที่ ${range(f, t)}</div>
    ${perTeacher(rows).map((p) => `<b>${esc(p.name)} · ${p.n} คาบ</b>${detailTable(rows.filter((r) => r.status === 'assigned' && (r.sub_name || '-') === p.name), true)}`).join('') || '<p>ไม่มีการสอนแทนในช่วงนี้</p>'}
    ${signs('ผู้จัดสอนแทน', 'รองผู้อำนวยการกลุ่มบริหารวิชาการ')}</div>`;
  // pick = { label, value, options: [[value, text]], html: (value) => sheet }: a select above the preview that swaps the sheet
  function printSheet(html, name = 'จัดสอนแทน', pick = null) {
    const base = name;
    const d = UI.dialog({ title: 'ตัวอย่างก่อนพิมพ์', size: 'lg', body: `${pick ? `<div class="field" style="margin-bottom:10px"><label>${esc(pick.label)}</label><select class="input" id="ss-pick">${pick.options.map(([v, l]) => `<option value="${esc(v)}" ${v === pick.value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>` : ''}<div class="sv-preview">${html}</div>`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button><button type="button" class="btn secondary" id="ss-pdf">${icon('download', 'i16')}ดาวน์โหลด PDF</button><button type="button" class="btn primary" id="ss-pr">${icon('printer', 'i16')}พิมพ์</button>` });
    UI.refreshIcons();
    if (pick) {
      const box = d.form.querySelector('.sv-preview'), sel = d.form.querySelector('#ss-pick');
      const show = () => {
        html = pick.html(sel.value); name = sel.value ? base + '_' + sel.value : base;
        box.innerHTML = html || UI.empty('ยังไม่มีงานที่ตรวจแล้วในกลุ่มนี้', 'inbox'); UI.refreshIcons();
        d.form.querySelectorAll('#ss-pr,#ss-pdf').forEach((b) => { b.disabled = !html; });
        const p = box.querySelector('.rsi'), z = p ? Math.max(0.6, Math.min(1, box.clientWidth / p.offsetWidth)) : 1;   // the whole landscape page is visible on a computer
        box.querySelectorAll('.rsi').forEach((x) => { x.style.zoom = z; });
      };
      sel.addEventListener('change', show); show();
    }
    d.form.querySelector('#ss-pr').addEventListener('click', () => {
      const s = $('#print-sheet'); s.innerHTML = html; document.body.classList.add('printing-sheet');
      const t0 = document.title; document.title = name + '_' + today() + ' · TK-Academic';   // "Save as PDF" file name + PDF title
      const done = () => { document.title = t0; document.body.classList.remove('printing-sheet'); s.innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done); window.print();
    });
    d.form.querySelector('#ss-pdf').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await SV.pdfOf(html, name + '_' + today() + '.pdf'); } catch (err) { UI.toast('สร้าง PDF ไม่สำเร็จ: ' + err.message, 'error'); } finally { b.disabled = false; }
    });
  }

  window.SUB = { page, choiceText, periodText: (p) => periodText(p), loadPeriods, printSheet, flowBadge, _test: { tagsOf, perTeacher, choiceText, reasonText, myRows, dayRows, daySheet: (d, rows, p) => { periods = p; return daySheet(d, rows); } } };
})();
