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

  const arranger = () => !!Store.arranger;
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

  const tabsBar = (cur) => {
    const t = [['day', 'ตารางสอนแทนรายวัน'], ['mine', 'สอนแทนของฉัน']].concat(arranger() ? [['leaves', 'การลา / ไปราชการ'], ['report', 'รายงาน'], ['settings', 'ตั้งค่า']] : []);
    return `<div class="tabs">${t.map(([k, l]) => `<a href="#/sub${k === 'day' ? '' : k === 'mine' ? '/mine' : '?tab=' + k}" class="${k === cur ? 'on' : ''}">${esc(l)}</a>`).join('')}${CL.tab('#/sub?tab=history', cur === 'history')}</div>`;
  };
  const out = (cur, html) => App.setPage('จัดสอนแทน', `${tabsBar(cur)}<div style="margin-top:12px">${html}</div>`);
  const fail = (cur, e) => out(cur, `<div class="card"><div class="card-body">${UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert')}</div></div>`);

  async function page(q, path) {
    const tab = path === 'sub/mine' ? 'mine' : (q.get('tab') || 'day');
    if (tab === 'history') return out(tab, CL.html('sub'));
    out(tab, '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    try {
      await loadPeriods();
      if (tab === 'mine') return mine();
      if (tab === 'leaves' && arranger()) return leaves();
      if (tab === 'report' && arranger()) return report(q);
      if (tab === 'settings' && arranger()) return settings();
      return day(q.get('d') || today());
    } catch (e) { fail(tab, e); }
  }

  /* ---------- day table ---------- */
  async function day(d) {
    const rows = await list(d, d), ar = arranger();
    const n = (s) => rows.filter((r) => r.status === s).length;
    const away = new Set(rows.map((r) => r.orig_user)).size;
    const card = (label, v, tone, ic) => `<div class="stat card"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${esc(label)}</div><div class="val">${v}</div></div>`;
    const acts = (r) => !ar ? '' : `<div class="row-acts">
      <button class="btn ${r.status === 'assigned' ? 'secondary' : 'blue'} sm" data-pick="${esc(r.id)}">${icon('user-round-check', 'i16')}${r.status === 'assigned' ? 'เปลี่ยนครูแทน' : 'จัดครูแทน'}</button>
      ${r.status === 'waiting' ? `<button class="btn ghost sm" data-none="${esc(r.id)}">ไม่จัดครูแทน</button>` : `<button class="btn ghost sm" data-reset="${esc(r.id)}">กลับเป็นรอจัด</button>`}</div>`;
    const tbl = rows.length ? `<div class="tbl-wrap"><table class="tbl" id="ss-day"><thead><tr><th>คาบ</th><th>ห้อง / วิชา</th><th>ครูที่ลา</th><th>ครูสอนแทน</th><th>สถานะ</th>${ar ? '<th></th>' : ''}</tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(periodText(r.period))}</td><td><b>${esc(cls(r))}</b><div class="small">${esc(r.subject || '')}${r.place ? ` · ${esc(r.place)}` : ''}</div></td>
        <td>${esc(r.orig_name || '')}</td><td>${r.sub_name ? `<b>${esc(r.sub_name)}</b>` : r.note ? `<span class="muted small">${esc(r.note)}</span>` : '-'}</td><td>${badge(r.status)}</td>${ar ? `<td>${acts(r)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`
      : UI.empty('ไม่มีคาบที่ต้องสอนแทนในวันนี้', 'calendar-check');
    out('day', `${ar ? `<div class="page-head acts-only"><div class="actions">
        <button class="btn primary" id="ss-leave">${icon('calendar-plus')}บันทึกการลา / ไปราชการ</button>
        ${n('waiting') ? `<button class="btn green" id="ss-auto">${icon('wand-sparkles')}จัดครูแทนอัตโนมัติทั้งวัน (${n('waiting')})</button>` : ''}
        ${n('assigned') >= 2 ? `<button class="btn amber" id="ss-swap">${icon('arrow-left-right')}สลับครูแทน</button>` : ''}</div></div>` : ''}
      <div class="cards-row">${card('รอจัด', n('waiting'), 'amber', 'hourglass')}${card('จัดแล้ว', n('assigned'), 'green', 'circle-check')}${card('ไม่จัดครูแทน', n('none'), '', 'circle-slash')}${card('ครูลา / ไปราชการ', away, 'red', 'user-round-x')}</div>
      <div class="card" style="margin-top:12px"><div class="card-body">
        <div class="toolbar"><div class="field"><label>วันที่</label><input class="input" type="date" id="ss-d" value="${esc(d)}"></div>
          <div class="field"><label>&nbsp;</label><button class="btn secondary" id="ss-print">${icon('printer', 'i16')}พิมพ์ตารางสอนแทน</button></div></div>
        <div class="muted small" style="margin:4px 0 8px">${fmtDate(d)}</div>${tbl}</div></div>`);
    $('#ss-d').addEventListener('change', (e) => e.target.value && App.go('#/sub?d=' + e.target.value));
    $('#ss-print').addEventListener('click', () => printSheet(daySheet(d, rows)));
    if (!ar) return;
    $('#ss-leave').addEventListener('click', () => leaveDialog(null, d));
    const auto = $('#ss-auto');
    if (auto) auto.addEventListener('click', async () => {
      if (!(await UI.confirm(`ให้ระบบเลือกครูที่ว่างและเหมาะสมที่สุดให้ทุกคาบที่รอจัดของ${fmtDate(d)}?`, { title: 'จัดครูแทนอัตโนมัติ', ok: 'จัดอัตโนมัติ' }))) return;
      auto.disabled = true;
      try { const r = await Store.rpc('ss_auto', { p_day: d }); UI.toast(`จัดครูแทนแล้ว ${r.assigned} คาบ${r.missing ? ` · ไม่พบครูว่าง ${r.missing} คาบ` : ''}`, r.missing ? 'warn' : 'success'); App.render(); }
      catch (e) { UI.toast(e.message, 'error'); auto.disabled = false; }
    });
    const sw = $('#ss-swap');
    if (sw) sw.addEventListener('click', () => swapDialog(rows.filter((r) => r.status === 'assigned')));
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
  function noneDialog(r) {
    UI.dialog({ title: `ไม่จัดครูแทน · ${cls(r)} ${periodText(r.period)}`, submitLabel: 'บันทึก',
      body: `<div class="field"><label>เหตุผล *</label><textarea class="input" name="note" required minlength="3" maxlength="200" rows="3" placeholder="เช่น นักเรียนทำใบงานที่ห้องสมุด / ไปทัศนศึกษา"></textarea></div>`,
      onSubmit: async (v) => { await Store.rpc('ss_assign', { p_id: r.id, p_user: null, p_none: v.note }); App.render(); } });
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
  async function leaveDialog(l, d) {
    let ppl;
    try { ppl = await loadPeople(); } catch (e) { return UI.toast(e.message, 'error'); }
    const teachers = ppl.filter((p) => p.id);
    // owner (11 Dec 2026): pick the กลุ่มสาระ first, then the teacher list shows only that group
    const cnt = {}; teachers.forEach((p) => { cnt[p.dept || ''] = (cnt[p.dept || ''] || 0) + 1; });
    const depts = [...DEPTS.filter((x) => cnt[x]), ...Object.keys(cnt).filter((x) => x && !DEPTS.includes(x)), ...(cnt[''] ? [''] : [])].map((k) => [k, cnt[k]]);
    const teacherOpts = (dept) => `<option value="">— เลือกครู —</option>${teachers.filter((p) => dept === '*' || (p.dept || '') === dept).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.tt === false ? ' (ยังไม่มีตารางสอน)' : ''}</option>`).join('')}`;
    UI.dialog({ title: l ? 'แก้ไขการลา · ' + l.name : 'บันทึกการลา / ไปราชการ', submitLabel: 'บันทึกและสร้างรายการสอนแทน',
      body: `<div class="form-grid">
        ${l ? '' : `<div class="field" style="grid-column:1/-1"><label for="ss-dept">กลุ่มสาระ</label><select class="input" id="ss-dept"><option value="*">ทุกกลุ่มสาระ (${teachers.length} คน)</option>${depts.map(([k, n]) => `<option value="${esc(k)}">${esc(k || 'ยังไม่ระบุกลุ่มสาระ')} (${n} คน)</option>`).join('')}</select></div>`}
        <div class="field" style="grid-column:1/-1"><label>ครูผู้ลา *</label>${l ? `<input class="input" value="${esc(l.name)}" disabled>` : `<select class="input" name="user_id" id="ss-teacher" required>${teacherOpts('*')}</select>`}</div>
        <div class="field"><label>ประเภทการลา *</label><select class="input" name="kind" required>${Object.entries(KIND).map(([k, t]) => `<option value="${k}" ${l && l.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"></div>
        <div class="field"><label>วันที่เริ่มต้น *</label><input class="input" type="date" name="from_date" required min="${addDays(today(), -7)}" max="${addDays(today(), 60)}" value="${esc(l ? l.from_date : d || today())}"></div>
        <div class="field"><label>วันที่สิ้นสุด *</label><input class="input" type="date" name="to_date" required min="${addDays(today(), -7)}" max="${addDays(today(), 60)}" value="${esc(l ? l.to_date : d || today())}"></div>
        <div class="field" style="grid-column:1/-1"><label>เหตุผล / หมายเหตุ</label><textarea class="input" name="note" maxlength="300" rows="2">${esc(l && l.note || '')}</textarea></div></div>
        <div class="muted small">ระบบสร้างรายการสอนแทนจากตารางสอนของครูคนนี้ (เฉพาะวันจันทร์–ศุกร์) · ครูที่มีวงเล็บ "ยังไม่มีตารางสอน" ต้องจับคู่ชื่อที่ ตารางสอน → จับคู่ชื่อครู ก่อน ระบบจึงสร้างคาบให้ได้</div>`,
      onSubmit: async (v) => {
        if (v.to_date < v.from_date) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น');
        const r = await Store.rpc('ss_leave_save', { p: { ...v, id: l ? l.id : null, user_id: l ? l.user_id : v.user_id } });
        if (r.items) UI.toast(`มีคาบที่ต้องจัดสอนแทน ${r.items} คาบ`, 'success');
        else UI.toast('บันทึกการลาแล้ว แต่ไม่มีคาบที่ต้องจัดสอนแทน (ครูคนนี้ยังไม่มีตารางสอนในระบบ หรือไม่มีคาบในวันที่เลือก)', 'info');
        App.go(`#/sub?d=${v.from_date}`); App.render();
      } });
    const dsel = document.getElementById('ss-dept');
    if (dsel) dsel.addEventListener('change', () => { document.getElementById('ss-teacher').innerHTML = teacherOpts(dsel.value); });
  }
  async function leaves() {
    const ls = await Store.rpc('ss_leave_list');
    out('leaves', `<div class="page-head acts-only"><div class="actions"><button class="btn primary" id="ss-leave">${icon('calendar-plus')}บันทึกการลา / ไปราชการ</button></div></div>
      <div class="card"><div class="card-body">${ls.length ? `<div class="tbl-wrap"><table class="tbl" id="ss-lv"><thead><tr><th>ครู</th><th>ประเภท</th><th>วันที่</th><th>คาบ</th><th>สถานะ</th><th></th></tr></thead><tbody>
      ${ls.map((l) => `<tr><td><b>${esc(l.name)}</b>${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</td><td>${esc(KIND[l.kind] || l.kind)}</td>
        <td>${fmtDate(l.from_date)}${l.to_date !== l.from_date ? ' – ' + fmtDate(l.to_date) : ''}</td><td>${l.items}${l.waiting ? ` <span class="badge b-warning">รอจัด ${l.waiting}</span>` : ''}</td>
        <td>${l.status === 'active' ? '<span class="badge b-success">ใช้งาน</span>' : '<span class="badge b-neutral">ยกเลิกแล้ว</span>'}</td>
        <td>${l.status === 'active' ? `<div class="row-acts"><a class="btn secondary sm" href="#/sub?d=${esc(l.from_date)}">${icon('eye', 'i16')}ดู</a><button class="btn blue sm" data-edit="${esc(l.id)}">${icon('pencil', 'i16')}แก้ไข</button><button class="btn ghost sm" data-cancel="${esc(l.id)}">ยกเลิก</button></div>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : UI.empty('ยังไม่มีการลาที่บันทึก', 'calendar-x')}</div></div>`);
    $('#ss-leave').addEventListener('click', () => leaveDialog(null));
    const t = $('#ss-lv'); if (!t) return;
    t.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-edit],[data-cancel]'); if (!b) return;
      const l = ls.find((x) => x.id === (b.dataset.edit || b.dataset.cancel));
      if (b.dataset.edit) return leaveDialog(l);
      if (!(await UI.confirm(`ยกเลิกการลาของ ${l.name}? คาบสอนแทนทั้งหมดของการลานี้จะถูกยกเลิก และครูแทนได้รับแจ้ง`, { title: 'ยกเลิกการลา', ok: 'ยกเลิกการลา', tone: 'danger' }))) return;
      try { await Store.rpc('ss_leave_cancel', { p_id: l.id }); UI.toast('ยกเลิกแล้ว', 'success'); App.render(); } catch (err) { UI.toast(err.message, 'error'); }
    });
  }

  /* ---------- mine ---------- */
  async function mine() {
    const rows = (await list(addDays(today(), -30), addDays(today(), 60))).filter((r) => r.sub_user === Store.profile.id && r.status === 'assigned');
    const t = today(), up = rows.filter((r) => r.day >= t), past = rows.filter((r) => r.day < t).reverse();
    const tbl = (rs) => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>คาบ</th><th>ห้อง / วิชา</th><th>สอนแทน</th></tr></thead><tbody>
      ${rs.map((r) => `<tr><td>${fmtDate(r.day)}${r.day === t ? ' <span class="badge b-danger">วันนี้</span>' : ''}</td><td>${esc(periodText(r.period))}</td><td><b>${esc(cls(r))}</b><div class="small">${esc(r.subject || '')}${r.place ? ` · ${esc(r.place)}` : ''}</div></td><td>${esc(r.orig_name || '')}</td></tr>`).join('')}</tbody></table></div>`;
    out('mine', `<div class="card"><div class="card-body"><h3 style="margin-top:0">คาบสอนแทนที่จะถึง (${up.length})</h3>${up.length ? tbl(up) : UI.empty('ไม่มีคาบสอนแทนที่จะถึง', 'calendar-check')}</div></div>
      <div class="card" style="margin-top:12px"><div class="card-body"><h3 style="margin-top:0">ที่ผ่านมา 30 วัน (${past.length})</h3>${past.length ? tbl(past) : UI.empty('ไม่มี', 'inbox')}</div></div>`);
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
        <div class="field grow"><label>ครูผู้สอนแทน</label><select class="input" id="rp-who"><option value="">ทุกคน</option>${names.map(([id, n]) => `<option value="${esc(id)}" ${id === who ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div></div>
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
    const ppl = await loadPeople(true), admin = Store.isAdmin();
    out('settings', `<div class="card"><div class="card-body"><div class="notice info">${icon('info', 'i16')}<div>กลุ่มสาระใช้ให้คะแนน "กลุ่มสาระเดียวกัน" (+10) ตอนเรียงรายชื่อครูแทน · ครูที่มีป้าย "ยังไม่มีตารางสอน" เลือกเป็นครูแทนได้ด้วยมือ แต่ปุ่มจัดอัตโนมัติจะไม่เลือก ให้จับคู่ชื่อที่ ตารางสอน → จับคู่ชื่อครู · ${admin ? 'ติ๊ก "ผู้จัดสอนแทน" ให้ครูที่บันทึกการลาและจัดครูแทนได้' : 'ผู้ดูแล TK-Academic เป็นคนให้สิทธิ์ผู้จัดสอนแทน'}</div></div>
      <div class="toolbar"><div class="field grow"><label>ค้นหา</label><input class="input" id="st-f" placeholder="ชื่อครู"></div></div>
      <div class="tbl-wrap"><table class="tbl" id="st-t"><thead><tr><th>ชื่อ</th><th>กลุ่มสาระ</th><th>ผู้จัดสอนแทน</th></tr></thead><tbody>
      ${ppl.map((p) => `<tr data-s="${esc(String(p.name || '').toLowerCase())}"><td>${esc(p.name)}${p.tt === false ? ' <span class="badge b-warning">ยังไม่มีตารางสอน</span>' : ''}</td>
        <td><select class="input" data-dept="${esc(p.id)}" aria-label="กลุ่มสาระของ ${esc(p.name)}"><option value="">— ไม่ระบุ —</option>${DEPTS.map((x) => `<option ${x === p.dept ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></td>
        <td>${p.acad ? '<span class="badge b-info">ผู้ดูแลเว็บ</span>' : `<label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" data-role="${esc(p.id)}" ${p.arranger ? 'checked' : ''} ${admin ? '' : 'disabled'}> ผู้จัดสอนแทน</label>`}</td></tr>`).join('')}</tbody></table></div></div></div>`);
    $('#st-f').addEventListener('input', (e) => { const s = e.target.value.trim().toLowerCase(); $('#st-t').querySelectorAll('tbody tr').forEach((tr) => tr.classList.toggle('pg-hide', !!s && !tr.dataset.s.includes(s))); });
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
  const head = (title) => `<div class="hd"><img src="img/logo.png?v=20261213j" alt=""><div><h2>${esc(title)}</h2><div>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</div></div></div>`;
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
  function printSheet(html) {
    const d = UI.dialog({ title: 'ตัวอย่างก่อนพิมพ์', size: 'lg', body: `<div class="sv-preview">${html}</div>`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button><button type="button" class="btn secondary" id="ss-pdf">${icon('download', 'i16')}ดาวน์โหลด PDF</button><button type="button" class="btn primary" id="ss-pr">${icon('printer', 'i16')}พิมพ์</button>` });
    UI.refreshIcons();
    d.form.querySelector('#ss-pr').addEventListener('click', () => {
      const s = $('#print-sheet'); s.innerHTML = html; document.body.classList.add('printing-sheet');
      const t0 = document.title; document.title = 'จัดสอนแทน_' + today() + ' · TK-Academic';   // "Save as PDF" file name + PDF title
      const done = () => { document.title = t0; document.body.classList.remove('printing-sheet'); s.innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done); window.print();
    });
    d.form.querySelector('#ss-pdf').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await SV.pdfOf(html, 'จัดสอนแทน_' + today() + '.pdf'); } catch (err) { UI.toast('สร้าง PDF ไม่สำเร็จ: ' + err.message, 'error'); } finally { b.disabled = false; }
    });
  }

  window.SUB = { page, _test: { tagsOf, perTeacher, daySheet: (d, rows, p) => { periods = p; return daySheet(d, rows); } } };
})();
