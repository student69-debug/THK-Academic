/* TK Follow Up to Success (menu fu; owner, 24 Dec 2026). Part 1: teachers report students below the score criterion / short of class time per subject;
   งานวัดผล opens the rounds, heads + งานวัดผล see who has sent and may send a report back. Student scores: only through the fu_* functions, the tables cannot be read.
   Parts 2 (กลุ่มสาระ: approve, summary memo, dashboard) and 3 (whole school) come later. */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const KIND = { score: 'คะแนนก่อนเรียนและคะแนนกลางภาค', time: 'เวลาเรียน' }, KI = { score: 'award', time: 'clock' };
  const TYPE = { pre: 'ก่อนเรียน', mid: 'กลางภาค', both: 'ทั้งสองรายการ' };
  const ST = { draft: ['b-neutral', 'ฉบับร่าง'], sent: ['b-success', 'ส่งแล้ว'], returned: ['b-danger', 'ส่งกลับให้แก้'] };
  let H = null, ed = null;   // H = fu_home, ed = the report being edited

  /* ---------- pure helpers (tests) ---------- */
  const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const r2 = (n) => Math.round(n * 100) / 100;
  // criterion: the group's percentage of the full score, else what the teacher typed
  const minOf = (full, pct, own) => (pct && num(full) != null ? r2(num(full) * pct / 100) : num(own));
  const lack = (min, got) => (min == null || got == null ? null : got < min ? r2(min - got) : 0);
  // class time: % of the periods taught so far; left = how many more periods may be missed this term (80 % of the whole term is needed)
  function timeOf(absent, done, total) {
    if (absent == null || !done || absent > done) return null;
    return { came: done - absent, pct: r2((done - absent) / done * 100), left: total ? Math.floor(total * 0.2 + 1e-9) - absent : null };
  }
  const risk = (t) => (!t ? '' : t.left != null && t.left < 0 ? 'หมดสิทธิ์สอบ (ขาดเกิน 20% ของทั้งภาค)' : t.pct < 80 ? 'ต่ำกว่า 80%' : 'เฝ้าระวัง');
  const parseRooms = (s) => [...new Set(String(s || '').replace(/ม\.?/g, '').split(/[\s,;]+/).filter(Boolean))];
  const badRooms = (l) => l.filter((x) => !/^[1-6]\/\d{1,2}$/.test(x));
  const byRoom = (a, b) => { const [g, r] = a.split('/').map(Number), [h, s] = b.split('/').map(Number); return g - h || r - s; };
  const roomsText = (l) => [...l].sort(byRoom).map((x) => 'ม.' + x).join(', ');
  const roundName = (r) => `ครั้งที่ ${r.no} ภาคเรียนที่ ${r.term.split('/')[0]} ปีการศึกษา ${r.term.split('/')[1]}`;
  const thDate = (d) => new Date(d).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'long', year: 'numeric' });

  /* ---------- page ---------- */
  const admin = () => Store.isAdmin('fu'), head = () => !!(H && H.heads.length), reader = () => admin() || Store.isExec() || head();
  const bar = (cur) => `<div class="tabs">${[['mine', 'รายงานของฉัน']].concat(reader() ? [['status', 'สถานะการส่ง']] : [], admin() || head() ? [['settings', 'ตั้งค่า']] : [])
    .map(([k, l]) => `<a href="#/fu${k === 'mine' ? '' : '?tab=' + k}" class="${k === cur ? 'on' : ''}">${l}</a>`).join('')}${CL.tab('#/fu?tab=history', cur === 'history')}</div>`;
  const out = (cur, html) => App.setPage('TK Follow Up to Success', `${bar(cur)}<div style="margin-top:12px">${html}</div>`);
  const card = (h, x = '') => `<div class="card" ${x}><div class="card-body">${h}</div></div>`;
  const badge = (s) => `<span class="badge ${ST[s][0]}">${ST[s][1]}</span>`;
  const rnd = () => H.rounds.find((r) => r.id === H.round);
  const isOpen = (k) => { const r = rnd(); return !!r && (k === 'score' ? r.open_score : r.open_time); };
  const roundSel = (tab) => `<div class="field"><label>รอบการติดตาม</label><select class="input" id="fu-round" data-tab="${tab}">${H.rounds.map((r) => `<option value="${esc(r.id)}" ${r.id === H.round ? 'selected' : ''}>${esc(roundName(r))}</option>`).join('')}</select></div>`;
  const bindRound = () => { const s = $('#fu-round'); if (s) s.addEventListener('change', () => App.go('#/fu?' + new URLSearchParams({ ...(s.dataset.tab === 'mine' ? {} : { tab: s.dataset.tab }), r: s.value }))); };
  const err = (e) => UI.toast(e.message || String(e), 'error');

  async function page(q) {
    const tab = q.get('tab') || 'mine';
    if (tab === 'history') return out(tab, CL.html('fu'));
    App.setPage('TK Follow Up to Success', card('กำลังโหลด…'));
    try {
      H = await Store.rpc('fu_home', { p_round: q.get('r') || null });
      if (!H.round) return out(tab, card(UI.empty('งานวัดผลยังไม่เปิดรอบการติดตาม', 'calendar')));
      if (q.get('e')) return await open(q.get('e'));
      if (tab === 'status' && reader()) return await status(q);
      if (tab === 'settings' && (admin() || head())) return await settings();
      mine();
    } catch (e) { out(tab, card(UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert'))); }
  }

  /* ---------- รายงานของฉัน ---------- */
  function mine() {
    ed = null;
    const r = rnd(), box = (k) => {
      const l = H.reports.filter((x) => x.kind === k), on = isOpen(k), sent = l.filter((x) => x.status === 'sent');
      return card(`<div class="lp-head"><h3 style="margin:0;display:flex;gap:8px;align-items:center">${icon(KI[k])}การติดตาม${KIND[k]}</h3><span class="badge ${on ? 'b-success' : 'b-neutral'}">${on ? 'เปิดรับ' : 'ปิดรับ'}</span></div>
        <div class="rs-list" style="margin-top:12px">${l.map((x) => `<div class="rs-item"><div class="rs-main"><b>${esc(x.code)} ${esc(x.course)}</b><div class="small">${esc(roomsText(x.rooms))}</div><div class="muted small">${x.none ? 'ไม่มีนักเรียนที่ต้องติดตาม' : x.n + ' คน'}${x.sent_at ? ' · ส่งเมื่อ ' + fmtDate(x.sent_at, true) : ''}</div>${x.status === 'returned' ? `<div class="notice danger" style="margin-top:6px">${icon('undo-2', 'i16')}<div>${esc(x.note || '')}</div></div>` : ''}</div>
          <div class="rs-act">${badge(x.status)}<a class="btn secondary" href="#/fu?e=${esc(x.id)}">${x.status === 'sent' || !on ? 'ดู' : 'แก้ไข / ส่ง'}</a></div></div>`).join('') || `<div class="muted small">ยังไม่มีรายงาน · ทำ 1 รายงานต่อ 1 วิชา (รวมได้หลายห้อง)</div>`}</div>
        <div class="fu-acts">${on && H.rooms.length ? `<button class="btn primary" data-new="${k}">${icon('plus', 'i16')}เพิ่มรายงานวิชา</button>` : ''}${sent.length ? `<button class="btn blue" data-print="${k}">${icon('printer', 'i16')}พิมพ์บันทึกข้อความ (${sent.length} วิชา)</button>` : ''}</div>`);
    };
    out('mine', `<div class="toolbar">${roundSel('mine')}</div>
      ${card(`<b>${esc(Store.profile.name || '')}</b><div class="muted small">${H.dept ? 'กลุ่มสาระการเรียนรู้' + esc(H.dept) : 'ยังไม่ได้ระบุกลุ่มสาระ'} · ${r.ref_date ? 'ข้อมูล ณ วันที่ ' + fmtDate(r.ref_date) + ' · ' : ''}${r.due ? 'กำหนดส่ง ' + fmtDate(r.due) : 'ยังไม่กำหนดวันส่ง'}</div>
        ${H.rooms.length ? `<div class="small" style="margin-top:6px">ห้องที่สอน: ${esc(roomsText(H.rooms))}</div>` : `<div class="notice warn" style="margin-top:8px">${icon('triangle-alert', 'i16')}<div>ยังไม่พบห้องที่คุณสอนในตารางสอน แจ้งหัวหน้ากลุ่มสาระหรืองานวัดผลให้เพิ่มห้อง (แท็บ สถานะการส่ง) ก่อนกรอกรายงาน</div></div>`}`)}
      <div class="fu-two">${box('score')}${box('time')}</div>`);
    bindRound();
    $$('[data-new]').forEach((b) => b.addEventListener('click', () => {
      ed = { id: null, kind: b.dataset.new, course_id: '', rooms: H.rooms.length === 1 ? [...H.rooms] : [], score_type: 'both', pre_full: '', pre_min: '', mid_full: '', mid_min: '', total_periods: '', done_periods: '', none: false, rows: [], status: 'draft' };
      editor();
    }));
    $$('[data-print]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { const l = await Promise.all(H.reports.filter((x) => x.kind === b.dataset.print && x.status === 'sent').map((x) => Store.rpc('fu_report', { p_id: x.id }))); SUB.printSheet(memo(l, rnd()), 'บันทึกข้อความ_ติดตาม' + (b.dataset.print === 'score' ? 'คะแนน' : 'เวลาเรียน')); } catch (e) { err(e); } finally { b.disabled = false; }
    }));
  }
  async function open(id) {
    const r = await Store.rpc('fu_report', { p_id: id });
    if (r.round_id !== H.round) H = await Store.rpc('fu_home', { p_round: r.round_id });
    if (r.mine && r.status !== 'sent' && isOpen(r.kind)) { ed = { ...r, rows: r.rows.map((w) => ({ ...w })) }; return editor(); }
    view(r);
  }

  /* ---------- one report, read only ---------- */
  const headCells = (r) => (r.kind === 'time' ? ['เข้าเรียน', 'ขาดเรียน', 'ร้อยละ', 'สถานะ']
    : [...(r.score_type !== 'mid' ? ['ก่อนเรียน', 'ขาดอีก'] : []), ...(r.score_type !== 'pre' ? ['กลางภาค', 'ขาดอีก'] : [])]);
  function cells(r, w) {
    if (r.kind === 'time') { const t = timeOf(w.absent, r.done_periods, r.total_periods); return [t ? t.came : '—', w.absent ?? '—', t ? t.pct.toFixed(2) : '—', risk(t)]; }
    const two = (got, min) => { const l = lack(min, got); return [got ?? '—', l == null ? '—' : l || 'ถึงเกณฑ์']; };
    return [...(r.score_type !== 'mid' ? two(w.pre, r.pre_min) : []), ...(r.score_type !== 'pre' ? two(w.mid, r.mid_min) : [])];
  }
  const facts = (r) => (r.kind === 'time' ? `คาบเรียนทั้งหมด ${r.total_periods ?? '—'} คาบ · สอนถึงวันติดตาม ${r.done_periods ?? '—'} คาบ`
    : [r.score_type !== 'mid' && `ก่อนเรียน เต็ม ${r.pre_full ?? '—'} เกณฑ์ ${r.pre_min ?? '—'}`, r.score_type !== 'pre' && `กลางภาค เต็ม ${r.mid_full ?? '—'} เกณฑ์ ${r.mid_min ?? '—'}`].filter(Boolean).join(' · '));
  const table = (r, cls) => `<table class="${cls}"><thead><tr><th>ที่</th><th>เลขประจำตัว</th><th>ชื่อ-นามสกุล</th><th>ชั้น/ห้อง</th><th>เลขที่</th>${headCells(r).map((x) => `<th>${x}</th>`).join('')}<th>สาเหตุ</th><th>แนวทางแก้ไข</th></tr></thead><tbody>
    ${r.rows.map((w, i) => `<tr><td>${i + 1}</td><td>${esc(w.student_id)}</td><td class="l">${esc(w.name)}</td><td>ม.${w.grade}/${w.room}</td><td>${w.no ?? '—'}</td>${cells(r, w).map((x) => `<td>${esc(x)}</td>`).join('')}<td class="l">${esc(w.cause || '')}</td><td class="l">${esc(w.fix || '')}</td></tr>`).join('')}</tbody></table>`;
  function view(r) {
    const can = !r.mine && r.status === 'sent' && (admin() || H.heads.includes(r.dept));
    out(r.mine ? 'mine' : 'status', `<a class="btn ghost" href="#/fu?${new URLSearchParams({ ...(r.mine ? {} : { tab: 'status' }), r: H.round })}">${icon('arrow-left', 'i16')}กลับ</a>
      ${card(`<div class="lp-head"><h3 style="margin:0">${esc(r.code)} ${esc(r.course)}</h3>${badge(r.status)}</div>
        <div class="muted small">การติดตาม${KIND[r.kind]} · ${esc(roundName(rnd()))}</div><div>${esc(r.name)}${r.dept ? ' · ' + esc(r.dept) : ''} · ${Number(r.credit).toFixed(1)} หน่วยกิต</div><div>${esc(roomsText(r.rooms))}</div><div>${esc(facts(r))}</div>
        ${r.status === 'returned' ? `<div class="notice danger" style="margin-top:8px">${icon('undo-2', 'i16')}<div>${esc(r.note || '')}</div></div>` : ''}
        <div style="margin-top:12px">${r.none ? `<div class="notice success">${icon('circle-check', 'i16')}<div>ยืนยันว่าไม่มีนักเรียนที่ต้องติดตาม</div></div>` : `<div class="tbl-wrap">${table(r, 'tbl fu-t')}</div>`}</div>
        <div class="fu-acts">${r.mine && r.status === 'sent' && isOpen(r.kind) ? `<button class="btn secondary" id="fu-recall">${icon('undo-2', 'i16')}ดึงกลับมาแก้</button>` : ''}${can ? `<button class="btn accent" id="fu-return">${icon('undo-2', 'i16')}ส่งกลับให้แก้</button>` : ''}${r.status === 'sent' ? `<button class="btn blue" id="fu-print">${icon('printer', 'i16')}พิมพ์บันทึกข้อความ</button>` : ''}</div>`, 'style="margin-top:12px"')}`);
    const act = async (a, note) => Store.rpc('fu_report_action', { p_id: r.id, p_action: a, p_note: note || null });
    if ($('#fu-print')) $('#fu-print').addEventListener('click', () => SUB.printSheet(memo([r], rnd()), 'บันทึกข้อความ_' + r.code));
    if ($('#fu-recall')) $('#fu-recall').addEventListener('click', async () => { if (!(await UI.confirm('ดึงรายงานกลับมาแก้? แก้เสร็จแล้วต้องกดส่งใหม่', { title: r.code + ' ' + r.course, ok: 'ดึงกลับ' }))) return; try { await act('recall'); open(r.id); } catch (e) { err(e); } });
    if ($('#fu-return')) $('#fu-return').addEventListener('click', () => UI.dialog({ title: 'ส่งกลับให้แก้', submitLabel: 'ส่งกลับ', submitClass: 'accent',
      body: `<div>${esc(r.name)} · ${esc(r.code)} ${esc(r.course)}</div><div class="field" style="margin-top:10px"><label for="fu-why">เหตุผล / สิ่งที่ต้องแก้ (ครูจะได้รับแจ้งเตือน)</label><textarea class="input" id="fu-why" name="note" rows="3" maxlength="300" required></textarea><div class="help">ไม่ต้องใส่ชื่อนักเรียน</div></div>`,
      onSubmit: async (v) => { await act('return', v.note); UI.toast('ส่งกลับแล้ว', 'success'); App.go('#/fu?' + new URLSearchParams({ tab: 'status', r: H.round })); } }));
  }

  /* ---------- editor ---------- */
  const crit = () => H.criteria.find((c) => c.dept === H.dept) || {};
  const full = () => { const c = crit(); return { pre_min: minOf(ed.pre_full, c.pre_pct, ed.pre_min), mid_min: minOf(ed.mid_full, c.mid_pct, ed.mid_min) }; };
  function calc(w) {
    if (ed.kind === 'time') { const t = timeOf(num(w.absent), num(ed.done_periods), num(ed.total_periods)); return t ? `เข้าเรียน <b>${t.came}</b> คาบ · ร้อยละ <b class="${t.pct < 80 ? 'fu-bad' : ''}">${t.pct.toFixed(2)}</b>${t.left != null ? ` · ${t.left < 0 ? `<b class="fu-bad">${risk(t)}</b>` : `ขาดได้อีก ${t.left} คาบ`}` : ''}` : ''; }
    const m = full(), one = (l, min, got) => { const x = lack(min, num(got)); return x == null ? '' : x ? `${l} ขาดอีก <b class="fu-bad">${x}</b>` : `${l} ถึงเกณฑ์แล้ว`; };
    return [ed.score_type !== 'mid' && one('ก่อนเรียน', m.pre_min, w.pre), ed.score_type !== 'pre' && one('กลางภาค', m.mid_min, w.mid)].filter(Boolean).join(' · ');
  }
  const nInput = (id, label, v, extra = '') => `<div class="field"><label for="${id}">${label}</label><input class="input" id="${id}" data-f="${id.slice(3)}" type="number" inputmode="decimal" min="0" step="any" value="${esc(v ?? '')}" ${extra}></div>`;
  function editor() {
    const c = crit(), s = ed.kind === 'score', m = full(), T = ed.score_type;
    const minField = (k, l) => (c[k + '_pct'] ? `<div class="field"><label>เกณฑ์${l} (${Number(c[k + '_pct'])}% ของคะแนนเต็ม)</label><div class="fu-fix" data-min="${k}">${m[k + '_min'] ?? '—'}</div></div>` : nInput('fu-' + k + '_min', 'เกณฑ์' + l, ed[k + '_min']));
    out('mine', `<a class="btn ghost" href="#/fu?r=${esc(H.round)}">${icon('arrow-left', 'i16')}กลับ (ไม่บันทึก)</a>
      ${card(`<div class="lp-head"><h3 style="margin:0">การติดตาม${KIND[ed.kind]}</h3>${badge(ed.status)}</div><div class="muted small">${esc(roundName(rnd()))}</div>
        ${ed.status === 'returned' ? `<div class="notice danger" style="margin-top:8px">${icon('undo-2', 'i16')}<div>${esc(ed.note || '')}</div></div>` : ''}
        <h4 class="ev-side">1. รายวิชาและห้องที่สอน</h4>
        <div class="fu-row"><div class="field" style="flex:1 1 320px;min-width:0"><label for="fu-course">รายวิชา</label><div class="find-sel"><select class="input" id="fu-course" aria-label="เลือกรายวิชา"><option value="">+ เลือกรายวิชา</option>${H.courses.map((x) => `<option value="${esc(x.id)}" ${x.id === ed.course_id ? 'selected' : ''}>${esc(x.code)} ${esc(x.name)} (${Number(x.credit).toFixed(1)} หน่วยกิต)</option>`).join('')}</select></div></div>
          <button type="button" class="btn secondary" id="fu-addc">${icon('plus', 'i16')}ไม่มีในรายการ เพิ่มวิชา</button></div>
        <div class="field" style="margin-top:10px"><label>ห้องที่สอนวิชานี้ (เลือกได้มากกว่า 1 ห้อง)</label><div class="fu-rooms">${[...H.rooms].sort(byRoom).map((x) => `<label class="ev-opt"><input type="checkbox" data-room="${esc(x)}" ${ed.rooms.includes(x) ? 'checked' : ''}><span>ม.${esc(x)}</span></label>`).join('')}</div></div>
        <h4 class="ev-side">2. ${s ? 'ประเภทคะแนนและเกณฑ์' : 'จำนวนคาบเรียน'}</h4>
        ${s ? `<div class="ev-opts" style="margin-bottom:10px">${Object.entries(TYPE).map(([k, l]) => `<label class="ev-opt"><input type="radio" name="fu-type" value="${k}" ${T === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
          <div class="fu-row">${T !== 'mid' ? nInput('fu-pre_full', 'คะแนนเต็มก่อนเรียน', ed.pre_full) + minField('pre', 'ก่อนเรียน') : ''}${T !== 'pre' ? nInput('fu-mid_full', 'คะแนนเต็มกลางภาค', ed.mid_full) + minField('mid', 'กลางภาค') : ''}</div>`
        : `<div class="fu-row">${nInput('fu-total_periods', 'คาบทั้งหมดตามโครงสร้างรายวิชา', ed.total_periods, 'step="1"')}${nInput('fu-done_periods', `คาบที่สอนถึงวันติดตาม${rnd().ref_date ? ' (' + fmtDate(rnd().ref_date) + ')' : ''}`, ed.done_periods, 'step="1"')}</div><div class="muted small">คาบทั้งหมดเติมให้จากหน่วยกิต (1.0 หน่วยกิต = 40 คาบ) แก้ได้</div>`}
        <h4 class="ev-side">3. นักเรียนที่ต้องติดตาม <span class="muted small">(${ed.rows.length} คน)</span></h4>
        <label class="ev-opt" style="max-width:420px"><input type="checkbox" id="fu-none" ${ed.none ? 'checked' : ''}><span>ไม่มีนักเรียนที่ต้องติดตาม</span></label>
        ${ed.none ? '' : `<div class="fu-acts"><button type="button" class="btn blue" id="fu-pick">${icon('list-checks', 'i16')}เลือกนักเรียนจากห้องที่สอน</button></div>
        <div id="fu-rows">${ed.rows.map((w, i) => `<div class="fu-stu" data-i="${i}"><div class="fu-sh"><div><b>${esc(w.name)}</b><div class="muted small">${esc(w.student_id)} · ม.${w.grade}/${w.room} เลขที่ ${w.no ?? '—'}</div></div><button type="button" class="icon-btn" data-del="${i}" aria-label="เอา ${esc(w.name)} ออก">${icon('x')}</button></div>
          <div class="fu-row">${(s ? [T !== 'mid' && ['pre', 'คะแนนก่อนเรียน'], T !== 'pre' && ['mid', 'คะแนนกลางภาค']].filter(Boolean) : [['absent', 'คาบที่ขาดเรียน']]).map(([k, l]) => `<div class="field fu-num"><label for="fu-r${i}${k}">${l}</label><input class="input" id="fu-r${i}${k}" data-k="${k}" type="number" inputmode="decimal" min="0" step="any" value="${esc(w[k] ?? '')}"></div>`).join('')}
            <div class="fu-calc" data-calc>${calc(w)}</div></div>
          <div class="fu-row"><div class="field" style="flex:1 1 240px"><label for="fu-r${i}c">สาเหตุ</label><textarea class="input" id="fu-r${i}c" data-k="cause" rows="2" maxlength="500">${esc(w.cause || '')}</textarea></div>
            <div class="field" style="flex:1 1 240px"><label for="fu-r${i}f">แนวทางแก้ไข</label><textarea class="input" id="fu-r${i}f" data-k="fix" rows="2" maxlength="500">${esc(w.fix || '')}</textarea></div></div></div>`).join('')}</div>`}
        <div class="fu-foot"><span class="muted small" id="fu-dirty"></span>${ed.id ? `<button type="button" class="btn ghost" id="fu-del">${icon('trash-2', 'i16')}ลบร่าง</button>` : ''}<button type="button" class="btn secondary" id="fu-save">${icon('save', 'i16')}บันทึกฉบับร่าง</button><button type="button" class="btn primary" id="fu-send">${icon('send', 'i16')}ส่งรายงาน</button></div>`, 'style="margin-top:12px"')}`);
    const dirty = () => { ed.dirty = true; const x = $('#fu-dirty'); if (x) x.textContent = 'มีการแก้ไขที่ยังไม่บันทึก'; };
    if (ed.dirty) dirty();
    const redraw = () => { ed.dirty = true; const y = scrollY; editor(); scrollTo(0, y); };
    const recalc = () => { const f = full(); $$('[data-min]').forEach((x) => { x.textContent = f[x.dataset.min + '_min'] ?? '—'; }); $$('.fu-stu').forEach((x) => { $('[data-calc]', x).innerHTML = calc(ed.rows[+x.dataset.i]); }); };
    $('#fu-course').addEventListener('change', (e) => { ed.course_id = e.target.value; const x = H.courses.find((y) => y.id === ed.course_id); if (x && ed.kind === 'time') ed.total_periods = Number(x.credit) * 40; redraw(); });
    $('#fu-addc').addEventListener('click', addCourse);
    $$('[data-room]').forEach((b) => b.addEventListener('change', async () => {
      const x = b.dataset.room, l = ed.rows.filter((w) => `${w.grade}/${w.room}` === x);
      if (!b.checked && l.length && !(await UI.confirm(`เอาห้อง ม.${x} ออก นักเรียนของห้องนี้ ${l.length} คนจะหายจากรายการด้วย`, { title: 'เอาห้องออก', tone: 'warn', ok: 'เอาออก' }))) { b.checked = true; return; }
      ed.rooms = b.checked ? [...ed.rooms, x] : ed.rooms.filter((y) => y !== x); if (!b.checked) ed.rows = ed.rows.filter((w) => `${w.grade}/${w.room}` !== x); redraw();
    }));
    $$('[name=fu-type]').forEach((b) => b.addEventListener('change', () => { ed.score_type = b.value; redraw(); }));
    $$('[data-f]').forEach((b) => b.addEventListener('input', () => { ed[b.dataset.f] = b.value; dirty(); recalc(); }));
    $('#fu-none').addEventListener('change', async (e) => {
      if (e.target.checked && ed.rows.length && !(await UI.confirm(`รายชื่อที่กรอกไว้ ${ed.rows.length} คนจะถูกล้าง`, { title: 'ไม่มีนักเรียนที่ต้องติดตาม', tone: 'warn', ok: 'ล้างรายชื่อ' }))) { e.target.checked = false; return; }
      ed.none = e.target.checked; if (ed.none) ed.rows = []; redraw();
    });
    if ($('#fu-pick')) $('#fu-pick').addEventListener('click', () => (ed.rooms.length ? pickStudents(redraw) : UI.toast('เลือกห้องที่สอนก่อน', 'warn')));
    if ($('#fu-rows')) {
      $('#fu-rows').addEventListener('input', (e) => { const x = e.target.closest('.fu-stu'); if (!x || !e.target.dataset.k) return; const w = ed.rows[+x.dataset.i]; w[e.target.dataset.k] = e.target.value; dirty(); $('[data-calc]', x).innerHTML = calc(w); });
      $('#fu-rows').addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (b) { ed.rows.splice(+b.dataset.del, 1); redraw(); } });
    }
    const save = async (send, b) => {
      b.disabled = true;
      try {
        const r = await Store.rpc('fu_report_save', { p: { id: ed.id, seen: ed.updated_at, round: H.round, kind: ed.kind, course: ed.course_id, rooms: ed.rooms, score_type: ed.score_type, pre_full: ed.pre_full, pre_min: ed.pre_min, mid_full: ed.mid_full, mid_min: ed.mid_min,
          total_periods: ed.total_periods, done_periods: ed.done_periods, none: ed.none, send, rows: ed.rows.map((w) => ({ s: w.student_id, pre: w.pre, mid: w.mid, absent: w.absent, cause: w.cause, fix: w.fix })) } });
        UI.toast(send ? 'ส่งรายงานแล้ว' : 'บันทึกฉบับร่างแล้ว', 'success');
        if (send) { ed = null; return view(r); }
        ed = { ...r, rows: r.rows }; editor();
      } catch (e) { err(e); if (b.isConnected) b.disabled = false; }
    };
    $('#fu-save').addEventListener('click', (e) => save(false, e.currentTarget));
    $('#fu-send').addEventListener('click', async (e) => { const b = e.currentTarget; if (await UI.confirm(ed.none ? 'ยืนยันว่าไม่มีนักเรียนที่ต้องติดตามในวิชานี้ แล้วส่งรายงาน?' : `ส่งรายงานนักเรียน ${ed.rows.length} คน?`, { title: 'ส่งรายงาน', ok: 'ส่งรายงาน' })) save(true, b); });
    if ($('#fu-del')) $('#fu-del').addEventListener('click', async () => { if (!(await UI.confirm('ลบร่างรายงานนี้? กู้คืนไม่ได้', { title: 'ลบร่าง', tone: 'danger', ok: 'ลบ' }))) return; try { await Store.rpc('fu_report_action', { p_id: ed.id, p_action: 'delete', p_note: null }); ed = null; UI.toast('ลบแล้ว', 'success'); H = await Store.rpc('fu_home', { p_round: H.round }); mine(); } catch (x) { err(x); } });
  }
  function addCourse() {
    UI.dialog({ title: 'เพิ่มรายวิชา', submitLabel: 'เพิ่ม', body: `<div class="field"><label for="fu-cc">รหัสวิชา</label><input class="input" id="fu-cc" name="code" maxlength="10" required placeholder="เช่น ค31102"></div>
      <div class="field"><label for="fu-cn">ชื่อวิชา</label><input class="input" id="fu-cn" name="name" maxlength="120" required placeholder="เช่น คณิตศาสตร์พื้นฐาน 2"></div>
      <div class="field"><label for="fu-cr">หน่วยกิต</label><select class="input" id="fu-cr" name="credit">${[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map((x) => `<option value="${x}" ${x === 1 ? 'selected' : ''}>${x.toFixed(1)}</option>`).join('')}</select><div class="help">เพิ่มครั้งเดียว ครูคนอื่นเลือกใช้ต่อได้</div></div>`,
      onSubmit: async (v) => {
        const c = await Store.rpc('fu_course_save', { p_code: v.code, p_name: v.name, p_credit: Number(v.credit) });
        H.courses = [...H.courses.filter((x) => x.id !== c.id), c].sort((a, b) => a.code.localeCompare(b.code, 'th')); ed.course_id = c.id; if (ed.kind === 'time') ed.total_periods = Number(c.credit) * 40; ed.dirty = true;
        if (c.name !== v.name.trim()) UI.toast(`มีรหัสนี้แล้ว: ${c.code} ${c.name}`, 'info'); editor();
      } });
  }
  async function pickStudents(done) {
    let l; try { l = await Store.rpc('fu_roster', { p_round: H.round, p_rooms: ed.rooms }); } catch (e) { return err(e); }
    const have = new Set(ed.rows.map((w) => w.student_id)), rooms = [...new Set(l.map((s) => `${s.grade}/${s.room}`))].sort(byRoom);
    const d = UI.dialog({ title: 'เลือกนักเรียนที่ต้องติดตาม', size: 'lg', submitLabel: 'ใช้รายชื่อที่เลือก',
      body: `<div class="fu-row"><div class="field" style="flex:1 1 220px"><label for="fu-q">ค้นหาชื่อ / เลขประจำตัว / เลขที่</label><input class="input" id="fu-q" type="search"></div>${rooms.length > 1 ? `<div class="field"><label for="fu-qr">ห้อง</label><select class="input" id="fu-qr"><option value="">ทุกห้อง</option>${rooms.map((x) => `<option value="${x}">ม.${x}</option>`).join('')}</select></div>` : ''}</div>
        <div class="muted small" id="fu-qn"></div><div class="fu-pick">${l.map((s) => `<label class="ev-opt" data-r="${s.grade}/${s.room}"><input type="checkbox" value="${esc(s.id)}" ${have.has(s.id) ? 'checked' : ''}><span><b>${s.no ?? '—'}.</b> ${esc(s.name)} <small class="muted">${esc(s.id)} · ม.${s.grade}/${s.room}</small></span></label>`).join('') || UI.empty('ไม่มีรายชื่อในห้องที่เลือก', 'users')}</div>`,
      onSubmit: async () => {
        const on = new Set($$('.fu-pick input:checked', d.form).map((x) => x.value)), keep = new Map(ed.rows.map((w) => [w.student_id, w]));
        ed.rows = l.filter((s) => on.has(s.id)).map((s) => keep.get(s.id) || { student_id: s.id, name: s.name, grade: s.grade, room: s.room, no: s.no, pre: '', mid: '', absent: '', cause: '', fix: '' }); done();
      } });
    const f = () => { const t = $('#fu-q', d.form).value.trim().toLowerCase(), r = $('#fu-qr', d.form); $$('.fu-pick label', d.form).forEach((x) => { x.hidden = !((!r || !r.value || x.dataset.r === r.value) && (!t || x.textContent.toLowerCase().includes(t))); }); };
    const cnt = () => { $('#fu-qn', d.form).textContent = `เลือกแล้ว ${$$('.fu-pick input:checked', d.form).length} คน จาก ${l.length} คน`; };
    $('#fu-q', d.form).addEventListener('input', f); if ($('#fu-qr', d.form)) $('#fu-qr', d.form).addEventListener('change', f); $('.fu-pick', d.form).addEventListener('change', cnt); cnt();
    $('#fu-q', d.form).addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  }

  /* ---------- สถานะการส่ง ---------- */
  async function status(q) {
    const S = await Store.rpc('fu_status', { p_round: H.round }), dp = q.get('dept') || '', only = q.get('s') || '';
    const depts = [...new Set(S.people.map((p) => p.dept || 'ไม่ระบุกลุ่มสาระ'))], drafts = new Set(S.drafts), of = (p, k) => S.reports.filter((r) => r.user === p.id && r.kind === k);
    const scope = S.people.filter((p) => !dp || (p.dept || 'ไม่ระบุกลุ่มสาระ') === dp), teach = scope.filter((p) => p.rooms.length), ok = (p, k) => of(p, k).some((r) => r.status === 'sent');
    const done = (p) => (!isOpen('score') || ok(p, 'score')) && (!isOpen('time') || ok(p, 'time'));
    const list = scope.filter((p) => (only === 'wait' ? p.rooms.length && !done(p) : only === 'none' ? !p.rooms.length : p.rooms.length || S.reports.some((r) => r.user === p.id)));
    const stat = (l, v, tone, ic, k) => `<a class="stat card" href="#/fu?${new URLSearchParams({ tab: 'status', r: H.round, ...(dp ? { dept: dp } : {}), ...(k ? { s: k } : {}) })}"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${l}</div><div class="val">${v}</div></a>`;
    const cell = (p, k) => of(p, k).map((r) => `<div style="margin:2px 0"><a class="btn secondary sm" href="#/fu?e=${esc(r.id)}">${esc(r.code)} · ${r.none ? 'ไม่มี' : r.n + ' คน'}</a> ${r.status === 'returned' ? badge(r.status) : ''}</div>`).join('') || '<span class="badge b-warning">ยังไม่ส่ง</span>';
    out('status', `<div class="toolbar">${roundSel('status')}${depts.length > 1 ? `<div class="field"><label>กลุ่มสาระ</label><select class="input" id="fu-dept"><option value="">ทุกกลุ่มสาระ</option>${depts.map((x) => `<option ${x === dp ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>` : ''}
        ${admin() ? `<div style="align-self:flex-end"><button class="btn blue" id="fu-bell" ${isOpen('score') || isOpen('time') ? '' : 'disabled'}>${icon('bell', 'i16')}แจ้งเตือนครูที่ยังไม่ส่ง</button></div>` : ''}</div>
      <div class="cards-row">${stat('ครูที่สอนรอบนี้', teach.length, '', 'users', '')}${stat('ส่งคะแนนแล้ว', teach.filter((p) => ok(p, 'score')).length, 'green', 'award', '')}${stat('ส่งเวลาเรียนแล้ว', teach.filter((p) => ok(p, 'time')).length, 'green', 'clock', '')}${stat('ยังส่งไม่ครบ', teach.filter((p) => !done(p)).length, 'amber', 'hourglass', 'wait')}${stat('ยังไม่มีห้องที่สอน', scope.length - teach.length, '', 'door-closed', 'none')}</div>
      ${card(`${only ? `<div class="muted small" style="margin-bottom:8px">กำลังแสดง: ${only === 'wait' ? 'ครูที่ยังส่งไม่ครบ' : 'ครูที่ยังไม่มีห้องที่สอนในตาราง'} · <a href="#/fu?${new URLSearchParams({ tab: 'status', r: H.round, ...(dp ? { dept: dp } : {}) })}">ดูทั้งหมด</a></div>` : ''}
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ครู</th><th>ห้องที่สอน</th><th>คะแนน</th><th>เวลาเรียน</th></tr></thead><tbody>${list.map((p) => `<tr><td>${esc(p.name)}<div class="muted small">${esc(p.dept || 'ไม่ระบุกลุ่มสาระ')}${drafts.has(p.id) ? ' · มีฉบับร่าง' : ''}</div></td>
          <td>${p.rooms.length ? `${p.rooms.length} ห้อง` : '—'} ${Store.isExec() ? '' : `<button class="icon-btn" data-rooms="${esc(p.id)}" aria-label="ห้องที่สอนของ ${esc(p.name)}">${icon('pencil', 'i16')}</button>`}</td><td>${cell(p, 'score')}</td><td>${cell(p, 'time')}</td></tr>`).join('') || `<tr><td colspan="4">${UI.empty('ไม่มีรายชื่อ', 'users')}</td></tr>`}</tbody></table></div>
        <div class="muted small" style="margin-top:8px">ครู 1 คนอาจมีหลายวิชา ระบบไม่รู้ว่าครบทุกวิชาหรือยัง จึงนับว่า "ส่งแล้ว" เมื่อส่งอย่างน้อย 1 วิชา</div>`)}`);
    bindRound();
    if ($('#fu-dept')) $('#fu-dept').addEventListener('change', (e) => App.go('#/fu?' + new URLSearchParams({ tab: 'status', r: H.round, ...(e.target.value ? { dept: e.target.value } : {}) })));
    if ($('#fu-bell')) $('#fu-bell').addEventListener('click', async () => { if (!(await UI.confirm('ส่งแจ้งเตือนถึงครูทุกคนที่มีห้องสอนและยังส่งไม่ครบ (กระดิ่งและมือถือ)?', { title: 'แจ้งเตือน', tone: 'warn', ok: 'ส่งแจ้งเตือน' }))) return; try { UI.toast(`ส่งแจ้งเตือนแล้ว ${await Store.rpc('fu_notify', { p_round: H.round })} คน`, 'success'); } catch (e) { err(e); } });
    $$('[data-rooms]').forEach((x) => x.addEventListener('click', onRooms));
    function onRooms(e) {
      const b = e.currentTarget, p = S.people.find((x) => x.id === b.dataset.rooms), tt = p.rooms.filter((x) => !p.added.includes(x));
      UI.dialog({ title: 'ห้องที่สอน', body: `<b>${esc(p.name)}</b><div class="small" style="margin:8px 0">จากตารางสอน: ${tt.length ? esc(roomsText(tt)) : 'ไม่มี'}</div><div class="field"><label for="fu-ra">ห้องที่เพิ่มเอง (คั่นด้วยจุลภาค)</label><input class="input" id="fu-ra" name="rooms" value="${esc([...p.added].sort(byRoom).join(', '))}" placeholder="เช่น 1/1, 4/12"><div class="help">ครูจะเห็นรายชื่อนักเรียนของห้องเหล่านี้ในเมนูนี้</div></div>`,
        onSubmit: async (v) => { const l = parseRooms(v.rooms), x = badRooms(l); if (x.length) throw new Error('ห้องไม่ถูกต้อง: ' + x.join(', ')); await Store.rpc('fu_rooms_set', { p_term: rnd().term, p_user: p.id, p_rooms: l }); UI.toast('บันทึกแล้ว', 'success'); status(q); } });
    }
  }

  /* ---------- ตั้งค่า ---------- */
  async function settings() {
    const r = rnd(), S = await Store.rpc('fu_status', { p_round: H.round });
    const depts = admin() ? [...new Set(S.people.map((p) => p.dept).filter(Boolean))] : H.heads;
    out('settings', `<div class="toolbar">${roundSel('settings')}${admin() ? `<div style="align-self:flex-end"><button class="btn secondary" id="fu-new">${icon('plus', 'i16')}เพิ่มรอบใหม่</button></div>` : ''}</div>
      ${admin() ? card(`<h4 style="margin:0 0 10px">${esc(roundName(r))}</h4><form id="fu-rf"><div class="fu-row"><div class="field"><label for="fu-ref">ข้อมูล ณ วันที่</label><input class="input" type="date" id="fu-ref" value="${esc(r.ref_date || '')}"></div><div class="field"><label for="fu-due">กำหนดส่งรายงาน</label><input class="input" type="date" id="fu-due" value="${esc(r.due || '')}"></div></div>
        <div class="ev-opts" style="margin:12px 0"><label class="ev-opt"><input type="checkbox" id="fu-os" ${r.open_score ? 'checked' : ''}><span>เปิดรับ การติดตามคะแนน</span></label><label class="ev-opt"><input type="checkbox" id="fu-ot" ${r.open_time ? 'checked' : ''}><span>เปิดรับ การติดตามเวลาเรียน</span></label></div>
        <button class="btn primary">${icon('save', 'i16')}บันทึก</button> <span class="muted small">การเปิดรับไม่ส่งแจ้งเตือนเอง กดแจ้งเตือนได้ที่แท็บ สถานะการส่ง</span></form>`) : ''}
      ${card(`<h4 style="margin:0 0 6px">เกณฑ์การประกันคะแนนระหว่างเรียน</h4><div class="muted small" style="margin-bottom:10px">ร้อยละของคะแนนเต็ม · ตั้งแล้วระบบคิดคะแนนเกณฑ์ให้ครูทั้งกลุ่ม · เว้นว่าง = ให้ครูใส่เกณฑ์เอง · มีผลกับรายงานที่บันทึกหลังจากนี้</div>
        <div class="rs-list">${depts.map((d) => { const c = H.criteria.find((x) => x.dept === d) || {}; return `<form class="rs-item fu-cr" data-dept="${esc(d)}"><b class="rs-main">${esc(d)}</b><div class="fu-row"><div class="field fu-num"><label>ก่อนเรียน (%)</label><input class="input" name="pre" type="number" min="1" max="100" step="0.01" value="${c.pre_pct ?? ''}" aria-label="เกณฑ์ก่อนเรียน ${esc(d)}"></div><div class="field fu-num"><label>กลางภาค (%)</label><input class="input" name="mid" type="number" min="1" max="100" step="0.01" value="${c.mid_pct ?? ''}" aria-label="เกณฑ์กลางภาค ${esc(d)}"></div><button class="btn secondary" style="align-self:flex-end">บันทึก</button></div></form>`; }).join('')}</div>`, 'style="margin-top:12px"')}`);
    bindRound();
    const reload = async () => { H = await Store.rpc('fu_home', { p_round: H.round }); settings(); };
    if ($('#fu-rf')) $('#fu-rf').addEventListener('submit', async (e) => { e.preventDefault(); try { await Store.rpc('fu_round_save', { p: { id: r.id, ref_date: $('#fu-ref').value, due: $('#fu-due').value, open_score: $('#fu-os').checked, open_time: $('#fu-ot').checked } }); UI.toast('บันทึกแล้ว', 'success'); reload(); } catch (x) { err(x); } });
    if ($('#fu-new')) $('#fu-new').addEventListener('click', () => UI.dialog({ title: 'เพิ่มรอบใหม่', submitLabel: 'เพิ่ม', body: `<div class="field"><label for="fu-nt">ภาคเรียน / ปีการศึกษา</label><input class="input" id="fu-nt" name="term" required pattern="[12]/25[0-9]{2}" value="${esc(r.term)}"></div><div class="field"><label for="fu-nn">ครั้งที่</label><input class="input" id="fu-nn" name="no" type="number" min="1" max="9" required value="${Math.min(9, r.no + 1)}"></div>`,
      onSubmit: async (v) => { const n = await Store.rpc('fu_round_save', { p: { term: v.term, no: v.no } }); UI.toast('เพิ่มรอบแล้ว (ยังปิดรับ)', 'success'); App.go('#/fu?tab=settings&r=' + n.id); } }));
    $$('.fu-cr').forEach((f) => f.addEventListener('submit', async (e) => { e.preventDefault(); try { await Store.rpc('fu_criteria_set', { p_round: r.id, p_dept: f.dataset.dept, p_pre: num(f.pre.value), p_mid: num(f.mid.value) }); UI.toast('บันทึกเกณฑ์แล้ว', 'success'); H = await Store.rpc('fu_home', { p_round: H.round }); } catch (x) { err(x); } }));
  }

  /* ---------- บันทึกข้อความ + เอกสารแนบ (general government memo until the school's own form arrives) ---------- */
  function memo(list, round) {
    const a = list[0], sc = a.kind === 'score', all = list.reduce((s, r) => s + r.rows.length, 0), ids = new Set(list.flatMap((r) => r.rows.map((w) => w.student_id))).size;
    const subj = `รายงานการติดตาม${KIND[a.kind]}ของนักเรียน ${roundName(round)}`, sg = (name, role, op = '') => `<div>${op ? `<div class="l">${op}</div>` : ''}<div class="ln">ลงชื่อ ................................................</div><div>( ${name ? esc(name) : '................................................'} )</div><div>${role}</div></div>`;
    return `<div class="svq evq fuq"><div class="mh"><img src="img/garuda.png?v=20261224r" alt=""><h2>บันทึกข้อความ</h2></div>
      <p><b>ส่วนราชการ</b> ${a.dept ? 'กลุ่มสาระการเรียนรู้' + esc(a.dept) : ''} โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p><p class="two"><span><b>ที่</b> ........................................</span><span><b>วันที่</b> ${thDate(Date.now())}</span></p><p><b>เรื่อง</b> ${esc(subj)}</p><hr>
      <p><b>เรียน</b> ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p>
      <p class="in">ตามที่งานวัดผล กลุ่มบริหารวิชาการ ได้กำหนดให้ครูผู้สอนติดตาม${KIND[a.kind]}ของนักเรียน ${esc(roundName(round))}${round.ref_date ? ` ข้อมูล ณ วันที่ ${thDate(round.ref_date)}` : ''} นั้น ข้าพเจ้า ${esc(a.name)} ครูผู้สอน${a.dept ? 'กลุ่มสาระการเรียนรู้' + esc(a.dept) : ''} ขอรายงานผลการติดตาม จำนวน ${list.length} รายวิชา ${all ? `พบนักเรียน${sc ? 'ที่มีคะแนนไม่ถึงเกณฑ์การประกันคะแนนระหว่างเรียน' : 'ที่คาดว่าจะมีเวลาเรียนไม่ครบตามเกณฑ์การมีสิทธิ์เข้าสอบปลายภาค'} จำนวน ${ids} คน${all !== ids ? ` (${all} รายการ)` : ''}` : 'ไม่พบนักเรียนที่ต้องติดตาม'} ดังนี้</p>
      <table class="c"><thead><tr><th>ที่</th><th>รหัสวิชา</th><th>รายวิชา</th><th>หน่วยกิต</th><th>ชั้น/ห้อง</th><th>จำนวนนักเรียน</th></tr></thead><tbody>${list.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.code)}</td><td class="l">${esc(r.course)}</td><td>${Number(r.credit).toFixed(1)}</td><td>${esc(roomsText(r.rooms))}</td><td>${r.none ? 'ไม่มี' : r.rows.length + ' คน'}</td></tr>`).join('')}</tbody></table>
      <p class="in">จึงเรียนมาเพื่อโปรดทราบ</p><div class="one">${sg(a.name, 'ครูผู้สอน')}</div>
      <div class="ops">${sg(a.head, 'หัวหน้ากลุ่มสาระการเรียนรู้', 'ความเห็นหัวหน้ากลุ่มสาระฯ ................................')}${sg('', 'หัวหน้างานวัดผล', 'ความเห็นงานวัดผล ............................................')}${sg('', 'รองผู้อำนวยการกลุ่มบริหารวิชาการ', 'ความเห็นรองผู้อำนวยการ ..................................')}${sg('', 'ผู้อำนวยการโรงเรียน', 'ข้อพิจารณา .....................................................')}</div>
      ${list.filter((r) => r.rows.length).map((r, i) => `<div class="att"><h3>เอกสารแนบ ${i + 1} · ${esc(r.code)} ${esc(r.course)} (${Number(r.credit).toFixed(1)} หน่วยกิต)</h3><p>${esc(roomsText(r.rooms))} · ${esc(facts(r))} · ครูผู้สอน ${esc(r.name)}</p>${table(r, 'c')}</div>`).join('')}</div>`;
  }
  window.FU = { page, _test: { minOf, lack, timeOf, risk, parseRooms, badRooms, byRoom, memo } };
})();
