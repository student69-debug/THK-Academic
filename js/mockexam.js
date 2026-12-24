/* TK-Academic: ศูนย์สอบจำลอง (owner, 16 Dec 2026, from the Google Site "tktpat3"; small version = no exam-taking).
   Staff page #/mx: ภาพรวม (everyone) · รอบสอบ / ผู้สมัครและผลสอบ (managers; executives read) · ตั้งค่า · ประวัติ.
   Students register / confirm / cancel / see results in the student module (js/student-module.js, section "mx").
   DB: mx_rounds, mx_regs, mx_settings, mx_staff; writes only through mx_* functions, which check the right themselves. */
(function () {
  const { esc, icon } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const T = 'ศูนย์สอบจำลอง';
  let mgr = null;   // am I a manager (TK-Academic admin or in mx_staff)?
  const isMgr = async () => {
    if (mgr === null) {
      if (Store.isAdmin('mx')) mgr = true;
      else { const { data } = await Store.sb.from('mx_staff').select('user_id').eq('user_id', Store.profile.id); mgr = !!(data && data.length); }
    }
    return mgr;
  };
  const sees = () => mgr || Store.isExec();   // the list of registered students: managers + executives (RLS decides the same)
  const d2 = (s) => s ? UI.fmtDate(s + 'T00:00:00') : '—';
  const hm = (t) => String(t || '').slice(0, 5);
  const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);   // Bangkok date
  const norm = (s) => String(s || '').replace(/^(นาย|นางสาว|นาง|ครู|ดร\.)\s*/, '').replace(/\s+/g, '').toLowerCase();

  async function rounds() {
    const { data, error } = await Store.sb.from('mx_rounds').select('*').order('exam_date', { ascending: false }).order('start_time').limit(300);
    if (error) throw error;
    return data || [];
  }
  async function takenOf(ids) {   // active registrations per round (managers / executives only; others get nothing back)
    if (!sees() || !ids.length) return new Map();
    const { data } = await Store.sb.from('mx_regs').select('round_id').in('round_id', ids).neq('status', 'cancelled');
    const m = new Map(); (data || []).forEach((r) => m.set(r.round_id, (m.get(r.round_id) || 0) + 1));
    return m;
  }

  const tabs = (cur, m) => `<div class="tabs"><a href="#/mx" class="${cur === 'home' ? 'on' : ''}">ภาพรวม</a>
    ${m ? `<a href="#/mx?tab=rounds" class="${cur === 'rounds' ? 'on' : ''}">รอบสอบ</a>` : ''}
    ${m || Store.isExec() ? `<a href="#/mx?tab=regs" class="${cur === 'regs' ? 'on' : ''}">ผู้สมัครและผลสอบ</a>` : ''}
    ${m ? `<a href="#/mx?tab=settings" class="${cur === 'settings' ? 'on' : ''}">ตั้งค่า</a>` : ''}${CL.tab('#/mx?tab=history', cur === 'history')}</div>`;
  const out = (cur, html) => App.setPage(T, `${tabs(cur, mgr)}<div style="margin-top:12px">${html}</div>`);
  const fail = (cur, e) => out(cur, `<div class="card"><div class="card-body">${UI.empty('โหลดไม่สำเร็จ: ' + (e.message || ''), 'triangle-alert')}</div></div>`);

  async function page(q) {
    App.setPage(T, '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    mgr = null;   // read the right again each time (a tick given / taken away shows without a reload)
    try { await isMgr(); } catch (e) { mgr = false; }
    const tab = q.get('tab') || 'home';
    if (tab === 'history') return out('history', CL.html('mx'));
    if (tab === 'rounds') return mgr ? roundsPage() : out('rounds', UI.empty('เฉพาะผู้ดูแลศูนย์สอบจำลอง', 'lock'));
    if (tab === 'regs') return sees() ? regsPage(q) : out('regs', UI.empty('เฉพาะผู้ดูแลศูนย์สอบจำลองและผู้บริหาร', 'lock'));
    if (tab === 'settings') return mgr ? settingsPage() : out('settings', UI.empty('เฉพาะผู้ดูแลศูนย์สอบจำลอง', 'lock'));
    return home();
  }

  function roundCard(r, taken) {
    const n = taken.get(r.id), pct = n == null ? 0 : Math.min(100, Math.round(n * 100 / r.seats));
    return `<div class="mx-card"><div class="mx-top"><span class="badge b-info">${esc(r.subject)}</span>
        ${r.open ? '<span class="badge b-success">เปิดรับสมัคร</span>' : '<span class="badge b-neutral">ปิดรับสมัคร</span>'}</div>
      <b class="mx-title">${esc(r.title)}</b>
      <div class="muted small">${icon('calendar', 'i16')} ${d2(r.exam_date)} · ${hm(r.start_time)}–${hm(r.end_time)} น. · ${esc(r.place)}</div>
      <div class="muted small">ระดับ ${r.grades.map((g) => 'ม.' + g).join(' ')}</div>
      ${n == null ? `<div class="small">${r.seats} ที่นั่ง</div>` : `<div class="mx-seat"><span>สมัครแล้ว <b>${n}</b>/${r.seats}</span><span class="${n >= r.seats ? 'mx-full' : 'mx-free'}">${n >= r.seats ? 'เต็ม' : 'ว่าง ' + (r.seats - n) + ' ที่นั่ง'}</span></div>
        <div class="mx-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${r.seats}" aria-valuenow="${n}" aria-label="ที่นั่งที่สมัครแล้ว"><span style="width:${pct}%"></span></div>`}
      ${sees() ? `<a class="btn secondary sm" href="#/mx?tab=regs&r=${esc(r.id)}">${icon('users', 'i16')}ผู้สมัคร</a>` : ''}</div>`;
  }

  async function home() {
    let list, intro = '', taken;
    try {
      list = await rounds();
      const { data } = await Store.sb.from('mx_settings').select('intro').eq('id', 1).maybeSingle();
      intro = (data && data.intro) || '';
    } catch (e) { return fail('home', e); }
    const t = today(), up = list.filter((r) => r.exam_date >= t).sort((a, b) => (a.exam_date + a.start_time).localeCompare(b.exam_date + b.start_time)), past = list.filter((r) => r.exam_date < t).slice(0, 8);
    taken = await takenOf(up.map((r) => r.id));
    out('home', `<div class="card"><div class="card-body"><h3 style="margin:0 0 6px">${icon('graduation-cap', 'i16')} ศูนย์สอบจำลอง (Mock Exam Center)</h3>
        <div class="mx-intro">${esc(intro)}</div>
        <div class="notice info" style="margin-top:10px">${icon('info', 'i16')}<div>นักเรียนสมัคร ยืนยันสิทธิ์ และดูผลสอบได้เองที่หน้านักเรียน (เข้าด้วยรหัสนักเรียน + เลขประจำตัวประชาชน ทั้งใน TK-Academic และ TK Life)</div></div></div></div>
      <h4 style="margin:16px 0 8px">รอบสอบที่กำลังจะถึง (${up.length})</h4>
      <div class="mx-grid">${up.length ? up.map((r) => roundCard(r, taken)).join('') : UI.empty('ยังไม่มีรอบสอบที่กำลังจะถึง', 'calendar')}</div>
      ${past.length ? `<h4 style="margin:16px 0 8px">รอบที่ผ่านมา</h4><div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>วิชา</th><th>ผลสอบ</th></tr></thead><tbody>
        ${past.map((r) => `<tr><td>${d2(r.exam_date)}</td><td><b>${esc(r.subject)}</b> ${esc(r.title)}</td><td>${r.results_at ? '<span class="badge b-success">ประกาศผลแล้ว</span>' : '<span class="badge b-neutral">ยังไม่ประกาศ</span>'}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`);
  }

  /* ---------- รอบสอบ (managers) ---------- */
  async function roundsPage() {
    let list, taken;
    try { list = await rounds(); taken = await takenOf(list.map((r) => r.id)); } catch (e) { return fail('rounds', e); }
    out('rounds', `<div class="page-head acts-only"><div class="actions"><button class="btn primary" id="mx-add">${icon('plus', 'i16')}เพิ่มรอบสอบ</button></div></div>
      <div class="card" id="mx-rl"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>วิชา</th><th>ระดับ</th><th>สมัคร / ที่นั่ง</th><th>สถานะ</th><th></th></tr></thead><tbody>
      ${list.map((r) => `<tr><td>${d2(r.exam_date)}<div class="muted small">${hm(r.start_time)}–${hm(r.end_time)} · ${esc(r.place)}</div></td>
        <td><b>${esc(r.subject)}</b><div class="small">${esc(r.title)}</div></td><td>${r.grades.map((g) => 'ม.' + g).join(' ')}</td>
        <td>${taken.get(r.id) || 0} / ${r.seats}</td>
        <td>${r.open ? '<span class="badge b-success">เปิดรับ</span>' : '<span class="badge b-neutral">ปิดรับ</span>'}${r.results_at ? ' <span class="badge b-info">ประกาศผลแล้ว</span>' : ''}</td>
        <td><div class="row-acts"><button type="button" class="btn ghost sm" data-ed="${esc(r.id)}" aria-label="แก้รอบ ${esc(r.subject)}">${icon('pencil', 'i16')}แก้</button>
          ${taken.get(r.id) ? '' : `<button type="button" class="btn ghost sm" data-del="${esc(r.id)}" aria-label="ลบรอบ ${esc(r.subject)}">${icon('trash-2', 'i16')}ลบ</button>`}</div></td></tr>`).join('')
        || `<tr><td colspan="6">${UI.empty('ยังไม่มีรอบสอบ กด "เพิ่มรอบสอบ"', 'calendar')}</td></tr>`}</tbody></table></div></div>`);
    $('#mx-add').addEventListener('click', () => roundDialog(null));
    $('#mx-rl').addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-ed]'), del = e.target.closest('[data-del]');
      if (ed) roundDialog(list.find((r) => r.id === ed.dataset.ed));
      if (del) {
        const r = list.find((x) => x.id === del.dataset.del);
        if (!(await UI.confirm(`ลบรอบ ${r.subject} วันที่ ${d2(r.exam_date)}?`, { title: 'ลบรอบสอบ', tone: 'danger', ok: 'ลบ' }))) return;
        try { await Store.rpc('mx_round_delete', { p_id: r.id }); UI.toast('ลบรอบสอบแล้ว', 'success'); roundsPage(); } catch (err) { UI.toast(err.message, 'error'); }
      }
    });
  }

  const SUBJECTS = [['TPAT1', 'TPAT1 วิชาเฉพาะ กสพท / ความถนัดแพทย์'], ['TPAT3', 'TPAT3 ความถนัดวิทยาศาสตร์ เทคโนโลยี และวิศวกรรมศาสตร์'],
    ['TGAT', 'TGAT การทดสอบความถนัดทั่วไป'], ['A-Level', 'A-Level วิชาการประยุกต์']];
  function roundDialog(r) {
    const g = r ? r.grades : [4, 5, 6];
    UI.dialog({ title: r ? 'แก้รอบสอบ' : 'เพิ่มรอบสอบ', submitLabel: 'บันทึก',
      body: `<div class="form-grid">
        <div class="field"><label>ชื่อย่อวิชา <span class="req">*</span></label><input class="input" name="subject" required maxlength="30" list="mx-subj" value="${esc(r ? r.subject : '')}" placeholder="เช่น TPAT1">
          <datalist id="mx-subj">${SUBJECTS.map(([k]) => `<option value="${k}">`).join('')}</datalist></div>
        <div class="field"><label>ชื่อวิชา <span class="req">*</span></label><input class="input" name="title" required maxlength="150" value="${esc(r ? r.title : '')}"></div>
        <div class="field"><label>วันสอบ <span class="req">*</span></label><input class="input" type="date" name="exam_date" required value="${esc(r ? r.exam_date : '')}"></div>
        <div class="field"><label>สถานที่</label><input class="input" name="place" maxlength="100" value="${esc(r ? r.place : 'ห้อง 351')}"></div>
        <div class="field"><label>เริ่ม</label><input class="input" type="time" name="start_time" value="${esc(r ? hm(r.start_time) : '14:20')}"></div>
        <div class="field"><label>สิ้นสุด</label><input class="input" type="time" name="end_time" value="${esc(r ? hm(r.end_time) : '16:00')}"></div>
        <div class="field"><label>จำนวนที่นั่ง</label><input class="input" type="number" name="seats" min="1" max="300" value="${r ? r.seats : 40}"></div>
        <div class="field"><label>คะแนนเต็ม</label><input class="input" type="number" name="full_score" min="1" max="1000" step="any" value="${r && r.full_score != null ? r.full_score : ''}" placeholder="เช่น 100"></div></div>
        <fieldset class="field" style="border:0;padding:0;margin:0"><legend style="font-weight:500;margin-bottom:4px">ระดับชั้นที่สมัครได้</legend><div class="mx-ticks">
          ${[1, 2, 3, 4, 5, 6].map((x) => `<label class="chip-tick"><input type="checkbox" name="g${x}" ${g.includes(x) ? 'checked' : ''}> ม.${x}</label>`).join('')}</div></fieldset>
        <label class="chip-tick" style="margin-top:8px"><input type="checkbox" name="open" ${!r || r.open ? 'checked' : ''}> เปิดรับสมัคร</label>
        <div class="field" style="margin-top:8px"><label>หมายเหตุถึงนักเรียน</label><textarea class="input" name="note" rows="2" maxlength="1000">${esc(r && r.note ? r.note : '')}</textarea></div>`,
      onSubmit: async (d, form) => {
        const grades = [1, 2, 3, 4, 5, 6].filter((x) => form.querySelector(`[name=g${x}]`).checked);
        if (!grades.length) { UI.toast('เลือกระดับชั้นอย่างน้อย 1 ระดับ', 'error'); return false; }
        await Store.rpc('mx_round_save', { p: { id: r ? r.id : null, subject: d.subject, title: d.title, exam_date: d.exam_date, place: d.place,
          start_time: d.start_time, end_time: d.end_time, seats: d.seats, full_score: d.full_score, grades, open: form.querySelector('[name=open]').checked, note: d.note } });
        UI.toast('บันทึกรอบสอบแล้ว', 'success'); roundsPage();
      } });
    // the title follows a known short name until the person types their own
    const f = document.querySelector('#dialog-root form'), s = f && f.querySelector('[name=subject]'), t = f && f.querySelector('[name=title]');
    if (s) s.addEventListener('change', () => { const k = SUBJECTS.find(([x]) => x === s.value.trim()); if (k && !t.value.trim()) t.value = k[1]; });
  }

  /* ---------- ผู้สมัครและผลสอบ ---------- */
  const ST = { registered: ['สมัครแล้ว · ยังไม่ยืนยัน', 'b-warning'], confirmed: ['ยืนยันสิทธิ์แล้ว', 'b-success'] };
  let regsSeq = 0;
  async function regsPage(q) {
    const seq = ++regsSeq;   // a slower answer for an earlier round must not draw over the newer one
    let list;
    try { list = await rounds(); } catch (e) { return fail('regs', e); }
    if (!list.length) return out('regs', UI.empty('ยังไม่มีรอบสอบ', 'calendar'));
    const t = today(), pick = list.find((r) => r.id === q.get('r')) || list.filter((r) => r.exam_date >= t).sort((a, b) => a.exam_date.localeCompare(b.exam_date))[0] || list[0];
    const { data, error } = await Store.sb.from('mx_regs').select('*').eq('round_id', pick.id).neq('status', 'cancelled').order('grade').order('room').order('no');
    if (seq !== regsSeq) return;
    if (error) return fail('regs', error);
    const regs = data || [], ro = !mgr, t0 = today(), canPub = pick.exam_date <= t0 && pick.full_score != null;
    out('regs', `<div class="card"><div class="card-body"><div class="toolbar">
        <div class="field grow"><label for="mx-r">รอบสอบ</label><select class="input" id="mx-r">${list.map((r) => `<option value="${esc(r.id)}" ${r.id === pick.id ? 'selected' : ''}>${d2(r.exam_date)} · ${esc(r.subject)}</option>`).join('')}</select></div>
        <div class="field"><label>&nbsp;</label><button class="btn green" id="mx-xlsx" type="button">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button></div></div>
      <div class="muted small">สมัคร ${regs.length} / ${pick.seats} ที่นั่ง · ยืนยันสิทธิ์ ${regs.filter((x) => x.status === 'confirmed').length} คน${pick.full_score != null ? ' · คะแนนเต็ม ' + pick.full_score : ''}
        ${pick.results_at ? ' · <span class="badge b-success">ประกาศผลแล้ว</span>' : ''}</div></div></div>
      <div class="card" style="margin-top:12px"><div class="tbl-wrap"><table class="tbl" id="mx-t" data-no-page><thead><tr><th>#</th><th>ชื่อ</th><th>ชั้น / เลขที่</th><th>สถานะ</th><th>มาสอบ</th><th>คะแนน</th></tr></thead><tbody>
      ${regs.map((x, i) => `<tr data-id="${esc(x.id)}"><td>${i + 1}</td><td>${esc(x.name || '')}<div class="muted small">${esc(x.student_id)}</div></td><td>ม.${esc(x.grade)}/${esc(x.room)} · ${esc(x.no ?? '')}</td>
        <td><span class="badge ${ST[x.status][1]}">${ST[x.status][0]}</span></td>
        <td><select class="input mx-att" data-att ${ro ? 'disabled' : ''} aria-label="มาสอบ ${esc(x.name || '')}"><option value="">—</option><option value="1" ${x.attended === true ? 'selected' : ''}>มา</option><option value="0" ${x.attended === false ? 'selected' : ''}>ไม่มา</option></select></td>
        <td><input class="input mx-score" type="number" min="0" ${pick.full_score != null ? `max="${pick.full_score}"` : ''} step="any" data-score value="${x.score ?? ''}" ${ro ? 'disabled' : ''} aria-label="คะแนน ${esc(x.name || '')}"></td></tr>`).join('')
        || `<tr><td colspan="6">${UI.empty('ยังไม่มีผู้สมัครรอบนี้', 'users')}</td></tr>`}</tbody></table></div>
      ${!ro && regs.length ? `<div class="card-body"><label class="chip-tick"><input type="checkbox" id="mx-pub" ${pick.results_at ? 'checked' : ''} ${canPub || pick.results_at ? '' : 'disabled'}> ประกาศผลให้นักเรียนเห็นคะแนนและพิมพ์เกียรติบัตรได้ (แจ้งเตือนนักเรียนที่มาสอบครั้งเดียว)</label>
        ${canPub || pick.results_at ? '' : `<div class="muted small">${pick.full_score == null ? 'ตั้งคะแนนเต็มของรอบนี้ (แท็บ รอบสอบ) ก่อนบันทึกคะแนน · ' : ''}ประกาศผลได้ตั้งแต่วันสอบ</div>`}
        <div style="margin-top:10px"><button class="btn primary" id="mx-save" type="button">${icon('save', 'i16')}บันทึกผลสอบ</button></div></div>` : ''}</div>`);
    $('#mx-r').addEventListener('change', (e) => App.go('#/mx?tab=regs&r=' + encodeURIComponent(e.target.value)));
    $('#mx-xlsx').addEventListener('click', async () => {
      try {
        const XLSX = await UI.loadXlsx(), wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(regs.map((x, i) => ({ 'ลำดับ': i + 1, 'รหัสนักเรียน': x.student_id, 'ชื่อ': x.name, 'ชั้น': `ม.${x.grade}/${x.room}`, 'เลขที่': x.no,
          'สถานะ': ST[x.status][0], 'มาสอบ': x.attended ? 'มา' : x.attended === false ? 'ไม่มา' : '', 'คะแนน': x.score ?? '' }))), 'ผู้สมัคร');
        XLSX.writeFile(wb, `ศูนย์สอบจำลอง_${pick.subject}_${pick.exam_date}.xlsx`);
      } catch (err) { UI.toast(err.message, 'error'); }
    });
    if ($('#mx-save')) $('#mx-save').addEventListener('click', async (e) => {
      const btn = e.currentTarget, byId = new Map(regs.map((x) => [x.id, x])), all = [...document.querySelectorAll('#mx-t tbody tr[data-id]')];
      const bad = all.find((tr) => tr.querySelector('[data-score]').validity.badInput);   // a typo would otherwise arrive as an empty score
      if (bad) { UI.toast('คะแนนของ ' + (byId.get(bad.dataset.id).name || '') + ' ไม่ใช่ตัวเลข แก้ก่อนบันทึก', 'error'); bad.querySelector('[data-score]').focus(); return; }
      const read = (tr) => ({ id: tr.dataset.id, attended: { 1: true, 0: false }[tr.querySelector('[data-att]').value] ?? null, score: tr.querySelector('[data-score]').value.trim() });
      const noAtt = all.map(read).find((r) => r.score !== '' && r.attended !== true);
      if (noAtt) { UI.toast('ใส่คะแนนได้เฉพาะคนที่เลือก "มา" · ' + (byId.get(noAtt.id).name || ''), 'error'); return; }
      // only the rows changed on this page, each with the values it loaded: the database refuses a row another manager saved meanwhile
      const rows = all.map(read).filter((r) => { const x = byId.get(r.id); return r.attended !== (x.attended ?? null) || r.score !== (x.score == null ? '' : String(x.score)); })
        .map((r) => { const x = byId.get(r.id); return Object.assign(r, { was_att: x.attended ?? null, was_score: x.score == null ? '' : String(x.score) }); });
      const pub = $('#mx-pub').checked, empty = all.map(read).filter((r) => r.attended === null).length;
      if (pub && !pick.results_at && !(await UI.confirm('ประกาศผลแล้วนักเรียนที่มาสอบจะได้รับแจ้งเตือนและเห็นคะแนนของตัวเอง'
        + (empty ? `\nยังมี ${empty} คนที่ยังไม่ได้เลือกมา / ไม่มา (ถ้าเลือก "มา" ภายหลัง ระบบแจ้งเตือนคนนั้นตอนบันทึก)` : ''), { title: 'ประกาศผล?', ok: 'บันทึกและประกาศผล', tone: empty ? 'warn' : 'info' }))) return;
      if (!pub && pick.results_at && !(await UI.confirm('ถอนประกาศผลแล้วนักเรียนจะไม่เห็นคะแนนและเกียรติบัตรจนกว่าจะประกาศใหม่', { title: 'ถอนประกาศผล?', ok: 'ถอนประกาศผล', tone: 'warn' }))) return;
      if (!rows.length && pub === !!pick.results_at) { UI.toast('ไม่มีอะไรเปลี่ยน', 'info'); return; }
      btn.disabled = true;
      try { const r = await Store.rpc('mx_results_save', { p_round: pick.id, p_rows: rows, p_publish: pub, p_was_pub: !!pick.results_at }); UI.toast(`บันทึกผลแล้ว ${r.saved} คน`, 'success'); regsPage(q); }
      catch (err) { UI.toast(err.message, 'error'); btn.disabled = false; }
    });
  }

  /* ---------- ตั้งค่า: รายละเอียดโครงการ (managers) + ผู้ดูแลศูนย์สอบจำลอง (TK-Academic admins) ---------- */
  async function settingsPage() {
    let intro = '', staff = [], list = [];
    try {
      const { data } = await Store.sb.from('mx_settings').select('intro').eq('id', 1).maybeSingle(); intro = (data && data.intro) || '';
      if (Store.isAdmin('mx')) {
        staff = (await Store.rpc('sv_staff_list')) || [];
        const r = await Store.sb.from('mx_staff').select('user_id'); list = r.data || [];
      }
    } catch (e) { return fail('settings', e); }
    const name = new Map(staff.map((s) => [s.id, s.name || s.email]));
    out('settings', `<div class="card"><div class="card-body"><h4 style="margin:0 0 6px">รายละเอียดโครงการ (นักเรียนเห็นในหน้านักเรียน)</h4>
        <textarea class="input" id="mx-intro" rows="7" maxlength="4000">${esc(intro)}</textarea>
        <div style="margin-top:10px"><button class="btn primary" id="mx-isave" type="button">${icon('save', 'i16')}บันทึก</button></div></div></div>
      ${Store.isAdmin('mx') ? `<div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 6px">ผู้ดูแลศูนย์สอบจำลอง</h4>
        <div class="muted small" style="margin-bottom:8px">ผู้ดูแล TK-Academic ดูแลได้อยู่แล้ว · คนที่เพิ่มที่นี่เพิ่มรอบสอบ บันทึกผล และประกาศผลได้</div>
        <div>${list.map((e) => `<span class="chip">${esc(name.get(e.user_id) || 'บัญชีที่ถูกลบ')}<button type="button" class="icon-btn" data-rm="${esc(e.user_id)}" aria-label="เอาสิทธิ์ออก">${icon('x', 'i16')}</button></span>`).join(' ') || '<span class="muted small">ยังไม่มี</span>'}</div>
        <div class="ed-find"><input class="input" type="search" id="mx-q" placeholder="พิมพ์ชื่อหรืออีเมลเพื่อค้นหา แล้วกด เพิ่ม" aria-label="ค้นหาครูเพื่อเพิ่มเป็นผู้ดูแลศูนย์สอบจำลอง" autocomplete="off">
          <div id="mx-res" class="ed-res" aria-live="polite"></div></div></div></div>` : ''}`);
    $('#mx-isave').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { await Store.rpc('mx_settings_save', { p_intro: $('#mx-intro').value }); UI.toast('บันทึกแล้ว', 'success'); } catch (err) { UI.toast(err.message, 'error'); }
      btn.disabled = false;
    });
    if (!Store.isAdmin('mx')) return;
    const set = async (u, on) => { try { await Store.rpc('mx_staff_set', { p_user: u, p_on: on }); UI.toast(on ? 'ให้สิทธิ์แล้ว' : 'เอาสิทธิ์ออกแล้ว', 'success'); settingsPage(); } catch (err) { UI.toast(err.message, 'error'); } };
    const pool = staff.filter((s) => !list.some((e) => e.user_id === s.id));
    $('#mx-q').addEventListener('input', () => {
      const t = norm($('#mx-q').value);
      const hit = t ? pool.filter((s) => norm(s.name).includes(t) || String(s.email || '').toLowerCase().includes(t)).slice(0, 12) : [];
      $('#mx-res').innerHTML = !t ? '' : hit.length ? hit.map((s) => `<div class="ed-row"><span><b>${esc(s.name || s.email)}</b><span class="muted small"> ${esc(s.email || '')}</span></span>
        <button type="button" class="btn primary sm" data-add="${esc(s.id)}">${icon('plus', 'i16')}เพิ่ม</button></div>`).join('') : '<div class="muted small">ไม่พบชื่อนี้</div>';
      UI.refreshIcons();
    });
    $('#mx-res').addEventListener('click', (e) => { const b = e.target.closest('[data-add]'); if (b) { b.disabled = true; set(b.dataset.add, true); } });
    document.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
      if (await UI.confirm(`เอาสิทธิ์ผู้ดูแลศูนย์สอบจำลองของ ${name.get(b.dataset.rm) || 'บัญชีนี้'} ออก?`, { title: 'เอาสิทธิ์ออก?', ok: 'เอาออก' })) set(b.dataset.rm, false);
    }));
  }

  window.MX = { page, _test: { roundCard, today, SUBJECTS }, _reset: () => { mgr = null; } };
})();
