/* THK-Academic: ส่งแผนการสอน (lp_settings / lp_checkers / lp_plans). One plan per teacher per academic year, PDF files in bucket
   lesson-plans; the checkers of the teacher's กลุ่มสาระ (chosen by THK-Academic admins) pass it or send it back.
   Who sees / checks what is decided in the database (RLS + lp_* RPCs); this page only draws it. */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const BUCKET = 'lesson-plans', MAX_MB = 20, MAX_FILES = 10;
  const STATUS = { none: ['ยังไม่ส่ง', 'b-neutral'], draft: ['ยังไม่ส่ง', 'b-neutral'], sent: ['รอตรวจ', 'b-warning'], passed: ['ผ่าน', 'b-success'], returned: ['ส่งกลับให้แก้', 'b-danger'] };
  const ACT = { send: 'ส่งให้ผู้ตรวจ', pass: 'ผ่าน', return: 'ส่งกลับให้แก้', reopen: 'ผู้ดูแลเปิดให้แก้' };
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);   // Bangkok
  const bkkDay = (ts) => ts ? new Date(Date.parse(ts) + 7 * 36e5).toISOString().slice(0, 10) : null;
  const mb = (n) => (Number(n || 0) / 1048576).toFixed(1) + ' MB';
  const badge = (s) => { const [t, c] = STATUS[s] || [s, 'b-neutral']; return `<span class="badge ${c}">${esc(t)}</span>`; };
  let settings = null, checkers = null;

  // pure helpers (tests)
  function fileErrors(files, have = 0) {
    const out = [];
    if (have + files.length > MAX_FILES) out.push(`แนบได้ไม่เกิน ${MAX_FILES} ไฟล์`);
    files.forEach((f) => {
      if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name || '')) out.push(`${f.name || 'ไฟล์'}: รับเฉพาะไฟล์ PDF`);
      else if (f.size > MAX_MB * 1048576) out.push(`${f.name || 'ไฟล์'}: ใหญ่เกิน ${MAX_MB} MB`);
    });
    return out;
  }
  const canEdit = (p) => !p || p.status === 'draft' || p.status === 'returned';
  const canSend = (p) => !!p && canEdit(p) && (p.files || []).length > 0;
  const late = (p, due) => !!due && (p && p.sent_at ? bkkDay(p.sent_at) > due : today() > due && (!p || ['none', 'draft'].includes(p.status)));

  async function loadSettings() {
    const [{ data: s, error }, { data: c }] = await Promise.all([
      Store.sb.from('lp_settings').select('*').eq('id', 1).maybeSingle(),   // * : the remind column may not exist yet
      Store.sb.from('lp_checkers').select('dept,user_id')]);
    if (error) throw error;
    settings = s || { year: 2569, due: null }; checkers = c || [];
  }
  const me = () => Store.profile.id;
  const isChecker = () => (checkers || []).some((c) => c.user_id === me());
  const writer = () => !Store.isExec();
  const reader = () => Store.isAdmin() || Store.isExec() || isChecker();

  const tabsBar = (cur) => {
    const t = [].concat(writer() ? [['mine', 'แผนของฉัน']] : [], (isChecker() || Store.isAdmin()) ? [['check', 'รอฉันตรวจ']] : [],
      reader() ? [['overview', 'ภาพรวม']] : [], Store.isAdmin() ? [['settings', 'ตั้งค่า']] : []);
    return `<div class="tabs">${t.map(([k, l]) => `<a href="#/lp${k === 'mine' ? '' : '?tab=' + k}" class="${k === cur ? 'on' : ''}">${esc(l)}</a>`).join('')}</div>`;
  };
  const out = (cur, html) => App.setPage('แผนการสอน', `${tabsBar(cur)}<div style="margin-top:12px">${html}</div>`);
  const loading = (cur) => out(cur, '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
  const card = (label, v, tone, ic, href, on) => `<a class="stat card${on ? ' on' : ''}" ${href ? `href="${esc(href)}"` : ''}><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${esc(label)}</div><div class="val">${v}</div></a>`;
  const dueLine = () => `ปีการศึกษา ${esc(settings.year)}${settings.due ? ` · กำหนดส่ง ${fmtDate(settings.due)}` : ''}`;

  async function page(q) {
    let tab = q.get('tab') || (writer() ? 'mine' : 'overview');
    out(tab, '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    try {
      await loadSettings();
      if (tab === 'check' && (isChecker() || Store.isAdmin())) return check();
      if (tab === 'overview' && reader()) return overview(q);
      if (tab === 'settings' && Store.isAdmin()) return settingsPage();
      if (!writer()) { tab = 'overview'; return overview(q); }
      return mine();
    } catch (e) { out(tab, `<div class="card"><div class="card-body">${UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert')}</div></div>`); }
  }

  /* ---------- file links (signed, 50 minutes) ---------- */
  const fileList = (p, del) => (p.files || []).length ? `<ul class="lp-files">${p.files.map((f) => `<li>${icon('file-text', 'i16')}
      <a data-f="${esc(f.path)}" target="_blank" rel="noopener">${esc(f.name)}</a><span class="muted small">${mb(f.size)}</span>
      ${del ? `<button type="button" class="icon-btn" data-del="${esc(f.path)}" aria-label="ลบไฟล์ ${esc(f.name)}">${icon('trash-2', 'i16')}</button>` : ''}</li>`).join('')}</ul>`
    : '<div class="muted small">ยังไม่มีไฟล์</div>';
  async function signLinks(root) {
    const links = [...root.querySelectorAll('a[data-f]')]; if (!links.length) return;
    try { const m = await Store.signedUrls(BUCKET, links.map((a) => a.dataset.f)); links.forEach((a) => { const u = m.get(a.dataset.f); if (u) a.href = u; }); } catch (e) { /* links stay inert */ }
  }
  const logHtml = (p) => (p.log || []).length ? `<details class="lp-log"><summary>ประวัติ (${p.log.length})</summary><ul>${p.log.slice().reverse().map((l) =>
    `<li><b>${esc(ACT[l.action] || l.action)}</b> · ${esc(l.by || '')} · ${fmtDate(l.at, true)}${l.note ? `<div class="small">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul></details>` : '';

  /* ---------- แผนของฉัน ---------- */
  async function mine() {
    const { data: p, error } = await Store.sb.from('lp_plans').select('*').eq('user_id', me()).eq('year', settings.year).maybeSingle();
    if (error) throw error;
    const ed = canEdit(p), st = p ? p.status : 'none';
    out('mine', `<div class="card"><div class="card-body">
      <div class="lp-head"><div><div class="muted small">${dueLine()}</div><h3 style="margin:4px 0">แผนการสอนของฉัน</h3></div>
        <div>${badge(st)} ${late(p, settings.due) ? '<span class="badge b-danger">ส่งช้า</span>' : ''}</div></div>
      ${st === 'returned' && p.check_note ? `<div class="notice danger">${icon('message-square-warning', 'i16')}<div><b>ข้อเสนอแนะจากผู้ตรวจ</b> (${esc(p.checked_name || 'ผู้ดูแล')})<div>${esc(p.check_note)}</div></div></div>` : ''}
      ${st === 'passed' ? `<div class="notice success">${icon('circle-check', 'i16')}<div>ผ่านแล้ว โดย ${esc(p.checked_name || '')} · ${fmtDate(p.checked_at, true)}${p.check_note ? `<div>${esc(p.check_note)}</div>` : ''}</div></div>` : ''}
      ${st === 'sent' ? `<div class="notice info">${icon('hourglass', 'i16')}<div>ส่งแล้ว ${fmtDate(p.sent_at, true)} · รอผู้ตรวจของกลุ่มสาระ${p.dept ? ' ' + esc(p.dept) : ''}</div></div>` : ''}
      <h4 style="margin:16px 0 6px">ไฟล์แผนการสอน (PDF ไม่เกิน ${MAX_MB} MB ต่อไฟล์ สูงสุด ${MAX_FILES} ไฟล์)</h4>
      <div id="lp-files">${p ? fileList(p, ed) : '<div class="muted small">ยังไม่มีไฟล์</div>'}</div>
      ${ed ? `<label class="btn secondary" style="margin-top:8px">${icon('file-plus', 'i16')}เพิ่มไฟล์ PDF<input type="file" id="lp-add" accept="application/pdf,.pdf" multiple hidden></label>` : ''}
      <div class="field" style="margin-top:14px"><label>หมายเหตุถึงผู้ตรวจ (ไม่บังคับ)</label>
        <textarea class="input" id="lp-note" rows="3" maxlength="500" ${ed ? '' : 'disabled'} placeholder="เช่น รายวิชาที่สอนปีนี้">${esc((p && p.note) || '')}</textarea></div>
      ${ed ? `<div class="row-acts" style="margin-top:10px"><button class="btn ghost" id="lp-save-note">${icon('save', 'i16')}บันทึกหมายเหตุ</button>
        <button class="btn primary" id="lp-send" ${canSend(p) ? '' : 'disabled title="แนบไฟล์ PDF ก่อนส่ง"'}>${icon('send', 'i16')}ส่งให้ผู้ตรวจ</button></div>` : ''}
      ${p ? logHtml(p) : ''}</div></div>`);
    signLinks($('#content'));
    if (!ed) return;
    const add = $('#lp-add');
    add.addEventListener('change', async () => {
      const files = [...add.files]; add.value = '';
      const errs = fileErrors(files, p ? p.files.length : 0);
      if (errs.length) return UI.toast(errs.join(' · '), 'error');
      UI.toast('กำลังอัปโหลด…');
      try {
        const plan = p || await Store.rpc('lp_save', { p: {} });
        const list = (plan.files || []).slice();
        for (const f of files) {
          const path = `${plan.id}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.pdf`;
          const { error: ue } = await Store.sb.storage.from(BUCKET).upload(path, f, { contentType: 'application/pdf', upsert: false });
          if (ue) throw new Error('อัปโหลด ' + f.name + ' ไม่สำเร็จ: ' + ue.message);
          list.push({ path, name: f.name.slice(0, 200), size: f.size });
        }
        await Store.rpc('lp_save', { p: { files: list } });
        list.slice(-files.length).forEach((f) => Store.driveSync(f.path, BUCKET));
        UI.toast('เพิ่มไฟล์แล้ว', 'success'); mine();
      } catch (e) { UI.toast(e.message, 'error'); }
    });
    $('#lp-files').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      const f = p.files.find((x) => x.path === b.dataset.del);
      if (!(await UI.confirm(`ลบไฟล์ ${f.name}?`, { title: 'ลบไฟล์', tone: 'danger', ok: 'ลบไฟล์' }))) return;
      try {
        await Store.rpc('lp_save', { p: { files: p.files.filter((x) => x.path !== f.path) } });
        await Store.sb.storage.from(BUCKET).remove([f.path]);
        UI.toast('ลบไฟล์แล้ว', 'success'); mine();
      } catch (err) { UI.toast(err.message, 'error'); }
    });
    $('#lp-save-note').addEventListener('click', async () => {
      try { await Store.rpc('lp_save', { p: { note: $('#lp-note').value } }); UI.toast('บันทึกหมายเหตุแล้ว', 'success'); } catch (e) { UI.toast(e.message, 'error'); }
    });
    $('#lp-send').addEventListener('click', async () => {
      if (!canSend(p)) return;
      if (!(await UI.confirm(`ส่งแผนการสอนปีการศึกษา ${settings.year} (${p.files.length} ไฟล์) ให้ผู้ตรวจ? ระหว่างรอตรวจจะแก้ไขไม่ได้`, { title: 'ส่งแผนการสอน', ok: 'ส่งให้ผู้ตรวจ' }))) return;
      try {
        await Store.rpc('lp_save', { p: { note: $('#lp-note').value } });
        await Store.rpc('lp_send', { p_id: p.id });
        UI.toast('ส่งให้ผู้ตรวจแล้ว', 'success'); Store.loadLp && Store.loadLp(); mine();
      } catch (e) { UI.toast(e.message, 'error'); }
    });
  }

  /* ---------- รอฉันตรวจ ---------- */
  async function check() {
    const { data, error } = await Store.sb.from('lp_plans').select('*').eq('year', settings.year).eq('status', 'sent').neq('user_id', me()).order('sent_at');
    if (error) throw error;
    const rows = data || [];
    out('check', `<div class="card"><div class="card-body"><div class="muted small" style="margin-bottom:8px">${dueLine()} · ${Store.isAdmin() ? 'ผู้ดูแลเห็นแผนที่รอตรวจทุกกลุ่ม' : 'แผนของครูในกลุ่มสาระที่คุณตรวจ'}</div>
      ${rows.length ? `<div class="tbl-wrap"><table class="tbl" id="lp-check"><thead><tr><th>ครู</th><th>กลุ่มสาระ</th><th>ส่งเมื่อ</th><th>ไฟล์</th><th></th></tr></thead><tbody>
      ${rows.map((p) => `<tr><td><b>${esc(p.name || '')}</b></td><td>${esc(p.dept || 'ยังไม่ระบุ')}</td><td>${fmtDate(p.sent_at, true)}${late(p, settings.due) ? ' <span class="badge b-danger">ส่งช้า</span>' : ''}</td>
        <td>${(p.files || []).length}</td><td><button class="btn primary sm" data-open="${esc(p.id)}">${icon('clipboard-check', 'i16')}ตรวจ</button></td></tr>`).join('')}</tbody></table></div>`
        : UI.empty('ไม่มีแผนที่รอคุณตรวจ', 'circle-check')}</div></div>`);
    const t = $('#lp-check');
    if (t) t.addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) checkDialog(rows.find((x) => x.id === b.dataset.open)); });
  }
  function checkDialog(p) {
    const d = UI.dialog({ title: `ตรวจแผนการสอน · ${p.name || ''}`,
      body: `<div class="muted small">${esc(p.dept || 'ยังไม่ระบุกลุ่มสาระ')} · ส่งเมื่อ ${fmtDate(p.sent_at, true)}</div>
        ${fileList(p, false)}${p.note ? `<div class="notice info" style="margin-top:8px">${icon('message-square', 'i16')}<div><b>หมายเหตุจากครู</b><div>${esc(p.note)}</div></div></div>` : ''}
        <div class="field" style="margin-top:12px"><label>ข้อเสนอแนะ (ส่งกลับต้องใส่เหตุผล)</label><textarea class="input" name="note" rows="4" maxlength="1000"></textarea></div>${logHtml(p)}`,
      footer: `<button type="button" class="btn ghost" data-close>ยกเลิก</button>
        <button type="button" class="btn amber" data-r="0">${icon('undo-2', 'i16')}ส่งกลับให้แก้</button>
        <button type="button" class="btn green" data-r="1">${icon('circle-check', 'i16')}ผ่าน</button>` });
    signLinks(d.form);
    d.form.querySelector('.dialog-foot').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      const ok = b.dataset.r === '1', note = d.form.note.value.trim();
      if (!ok && note.length < 3) { d.form.note.focus(); return UI.toast('ใส่เหตุผลที่ส่งกลับ', 'error'); }
      b.disabled = true;
      try { await Store.rpc('lp_check', { p_id: p.id, p_ok: ok, p_note: note }); d.close(); UI.toast(ok ? 'บันทึกผล: ผ่าน' : 'ส่งกลับให้ครูแก้แล้ว', 'success'); Store.loadLp && Store.loadLp(); check(); }
      catch (err) { b.disabled = false; UI.toast(err.message, 'error'); }
    });
  }

  /* ---------- ภาพรวม ---------- */
  async function overview(q) {
    const rows = (await Store.rpc('lp_overview', { p_year: settings.year })) || [];
    const st = q.get('st') || '', dp = q.get('dept') || '';
    const key = (r) => (r.status === 'draft' ? 'none' : r.status);
    const n = (k) => rows.filter((r) => key(r) === k).length;
    const depts = [...new Set(rows.map((r) => r.dept || 'ยังไม่ระบุกลุ่มสาระ'))];
    const shown = rows.filter((r) => (!st || key(r) === st) && (!dp || (r.dept || 'ยังไม่ระบุกลุ่มสาระ') === dp));
    const href = (s) => '#/lp?tab=overview' + (s ? '&st=' + s : '') + (dp ? '&dept=' + encodeURIComponent(dp) : '');
    const sum = depts.map((d) => { const x = rows.filter((r) => (r.dept || 'ยังไม่ระบุกลุ่มสาระ') === d);
      const c = (k) => x.filter((r) => key(r) === k).length;
      return `<tr><td><a href="#/lp?tab=overview&dept=${encodeURIComponent(d)}">${esc(d)}</a></td><td>${x.length}</td><td>${c('none')}</td><td>${c('sent')}</td><td>${c('returned')}</td><td>${c('passed')}</td>
        <td>${(checkers || []).filter((k) => k.dept === d).length || '<span class="badge b-warning">ยังไม่มีผู้ตรวจ</span>'}</td></tr>`; }).join('');
    out('overview', `<div class="muted small" style="margin-bottom:8px">${dueLine()}</div>
      <div class="cards-row">${card('ครูทั้งหมด', rows.length, '', 'users', href(''), !st)}${card('ยังไม่ส่ง', n('none'), 'amber', 'hourglass', href('none'), st === 'none')}
        ${card('รอตรวจ', n('sent'), 'blue', 'inbox', href('sent'), st === 'sent')}${card('ส่งกลับ', n('returned'), 'red', 'undo-2', href('returned'), st === 'returned')}${card('ผ่าน', n('passed'), 'green', 'circle-check', href('passed'), st === 'passed')}</div>
      <div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 8px">แยกตามกลุ่มสาระ</h4>
        <div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>กลุ่มสาระ</th><th>ครู</th><th>ยังไม่ส่ง</th><th>รอตรวจ</th><th>ส่งกลับ</th><th>ผ่าน</th><th>ผู้ตรวจ</th></tr></thead><tbody>${sum}</tbody></table></div></div></div>
      <div class="card" style="margin-top:12px"><div class="card-body">
        <div class="toolbar"><div class="field"><label>กลุ่มสาระ</label><select class="input" id="lp-dept"><option value="">ทุกกลุ่มสาระ</option>${depts.map((d) => `<option ${d === dp ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
          <div class="field"><label>&nbsp;</label><button class="btn green" id="lp-xlsx">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button></div></div>
        <div class="tbl-wrap"><table class="tbl" id="lp-ov"><thead><tr><th>ครู</th><th>กลุ่มสาระ</th><th>สถานะ</th><th>ส่งเมื่อ</th><th></th></tr></thead><tbody>
        ${shown.map((r) => `<tr><td>${esc(r.name || '')}</td><td>${esc(r.dept || 'ยังไม่ระบุ')}</td><td>${badge(key(r))}${late(r.plan_id ? r : null, settings.due) && key(r) !== 'passed' ? ' <span class="badge b-danger">ส่งช้า</span>' : ''}</td>
          <td>${r.sent_at ? fmtDate(r.sent_at, true) : '-'}</td><td>${r.plan_id && r.status !== 'draft' ? `<button class="btn secondary sm" data-view="${esc(r.plan_id)}">${icon('eye', 'i16')}ดู</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="5">${UI.empty('ไม่มีรายชื่อ', 'users')}</td></tr>`}</tbody></table></div></div></div>`);
    $('#lp-dept').addEventListener('change', (e) => App.go('#/lp?tab=overview' + (st ? '&st=' + st : '') + (e.target.value ? '&dept=' + encodeURIComponent(e.target.value) : '')));
    $('#lp-ov').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) viewDialog(b.dataset.view); });
    $('#lp-xlsx').addEventListener('click', async () => {
      try {
        const XLSX = await UI.loadXlsx(), wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map((r) => ({ 'ครู': r.name, 'กลุ่มสาระ': r.dept || 'ยังไม่ระบุ', 'สถานะ': STATUS[key(r)][0], 'ส่งเมื่อ': r.sent_at ? bkkDay(r.sent_at) : '', 'ตรวจเมื่อ': r.checked_at ? bkkDay(r.checked_at) : '', 'ไฟล์': r.files }))), 'รายชื่อ');
        XLSX.writeFile(wb, `แผนการสอน_${settings.year}.xlsx`);
      } catch (err) { UI.toast(err.message, 'error'); }
    });
  }
  async function viewDialog(id) {
    const { data: p, error } = await Store.sb.from('lp_plans').select('*').eq('id', id).maybeSingle();
    if (error || !p) return UI.toast('เปิดแผนนี้ไม่ได้', 'error');
    const reopen = Store.isAdmin() && p.status === 'passed';
    const d = UI.dialog({ title: `แผนการสอน · ${p.name || ''}`, cancelLabel: 'ปิด',
      body: `<div>${badge(p.status)} <span class="muted small">${esc(p.dept || 'ยังไม่ระบุกลุ่มสาระ')} · ส่งเมื่อ ${fmtDate(p.sent_at, true)}</span></div>
        ${fileList(p, false)}${p.note ? `<div class="small" style="margin-top:8px"><b>หมายเหตุจากครู:</b> ${esc(p.note)}</div>` : ''}
        ${p.check_note ? `<div class="small" style="margin-top:6px"><b>ข้อเสนอแนะ (${esc(p.checked_name || '')}):</b> ${esc(p.check_note)}</div>` : ''}
        ${reopen ? `<div class="field" style="margin-top:12px"><label>เหตุผลที่เปิดให้แก้ (ผู้ดูแล)</label><textarea class="input" name="note" rows="3" maxlength="1000"></textarea></div>` : ''}${logHtml(p)}`,
      ...(reopen ? { submitLabel: 'เปิดให้แก้', submitClass: 'amber', onSubmit: async (v) => {
        if ((v.note || '').trim().length < 3) throw new Error('ใส่เหตุผลที่เปิดให้แก้');
        await Store.rpc('lp_reopen', { p_id: p.id, p_note: v.note }); App.render(); } } : {}) });
    signLinks(d.form);
  }

  /* ---------- ตั้งค่า (ผู้ดูแล) ---------- */
  async function settingsPage() {
    const [people, staff] = await Promise.all([Store.rpc('ss_people'), Store.rpc('sv_staff_list')]);
    const name = new Map((staff || []).map((s) => [s.id, s.name || s.email]));
    const depts = [...new Set((people || []).map((p) => p.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const noDept = (people || []).filter((p) => !p.dept).length;
    out('settings', `<div class="card"><div class="card-body"><h4 style="margin:0 0 8px">ปีการศึกษาและกำหนดส่ง</h4>
        <form id="lp-set" class="toolbar"><div class="field"><label>ปีการศึกษา (พ.ศ.)</label><input class="input" name="year" type="number" min="2560" max="2700" required value="${esc(settings.year)}"></div>
          <div class="field"><label>กำหนดส่ง (ไม่บังคับ)</label><input class="input" name="due" type="date" value="${esc(settings.due || '')}"></div>
          <div class="field"><label>&nbsp;</label><button class="btn primary" type="submit">${icon('save', 'i16')}บันทึก</button></div>
          ${'remind' in settings ? `<label class="lp-remind"><input type="checkbox" name="remind" ${settings.remind ? 'checked' : ''}> เตือนครูที่ยังไม่ส่งแผน 7, 3, 1 วันก่อนกำหนดส่ง และวันกำหนดส่ง (08:00 น.)</label>` : ''}</form>
        <div class="muted small">เปลี่ยนปีการศึกษาแล้ว ครูเริ่มส่งแผนของปีใหม่ แผนปีก่อนยังเก็บไว้${'remind' in settings && settings.remind && !settings.due ? ' · ตั้งวันกำหนดส่งก่อน ระบบจึงจะเตือนได้' : ''}</div></div></div>
      <div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 4px">ผู้ตรวจของแต่ละกลุ่มสาระ</h4>
        <div class="notice info">${icon('info', 'i16')}<div>แผนของครูไปหาผู้ตรวจของกลุ่มสาระของครูคนนั้น (ผู้ตรวจไม่ตรวจแผนของตัวเอง) · กลุ่มที่ยังไม่มีผู้ตรวจ และครูที่ยังไม่มีกลุ่มสาระ${noDept ? ` (${noDept} คน)` : ''} แผนจะไปหาผู้ดูแลเว็บ · กลุ่มสาระของครูแก้ที่ จัดสอนแทน → ตั้งค่า</div></div>
        <div class="tbl-wrap"><table class="tbl" id="lp-ck" data-no-page><thead><tr><th>กลุ่มสาระ</th><th>ผู้ตรวจ</th><th>เพิ่มผู้ตรวจ</th></tr></thead><tbody>
        ${depts.map((d) => { const ks = (checkers || []).filter((k) => k.dept === d);
          return `<tr><td><b>${esc(d)}</b><div class="muted small">ครู ${(people || []).filter((p) => p.dept === d).length} คน</div></td>
            <td>${ks.length ? ks.map((k) => `<span class="chip">${esc(name.get(k.user_id) || 'บัญชีที่ถูกลบ')}<button type="button" class="icon-btn" data-rm="${esc(k.user_id)}" data-d="${esc(d)}" aria-label="เอาออก">${icon('x', 'i16')}</button></span>`).join(' ') : '<span class="badge b-warning">ยังไม่มีผู้ตรวจ</span>'}</td>
            <td><select class="input" data-add="${esc(d)}" aria-label="เพิ่มผู้ตรวจ ${esc(d)}"><option value="">+ เลือกครู</option>${(staff || []).filter((s) => !ks.some((k) => k.user_id === s.id)).map((s) => `<option value="${esc(s.id)}">${esc(s.name || s.email)}</option>`).join('')}</select></td></tr>`; }).join('')}
        </tbody></table></div></div></div>`);
    $('#lp-set').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      try { await Store.rpc('lp_settings_save', { p: { year: f.year.value, due: f.due.value, ...(f.remind ? { remind: f.remind.checked } : {}) } }); UI.toast('บันทึกแล้ว', 'success'); page(new URLSearchParams('tab=settings')); } catch (err) { UI.toast(err.message, 'error'); }
    });
    const t = $('#lp-ck');
    t.addEventListener('change', async (e) => {
      const s = e.target.closest('[data-add]'); if (!s || !s.value) return;
      try { await Store.rpc('lp_checker_set', { p_dept: s.dataset.add, p_user: s.value, p_on: true }); UI.toast('เพิ่มผู้ตรวจแล้ว', 'success'); page(new URLSearchParams('tab=settings')); } catch (err) { s.value = ''; UI.toast(err.message, 'error'); }
    });
    t.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      if (!(await UI.confirm(`เอา ${name.get(b.dataset.rm) || ''} ออกจากผู้ตรวจกลุ่ม ${b.dataset.d}?`, { title: 'ผู้ตรวจแผนการสอน', tone: 'danger', ok: 'เอาออก' }))) return;
      try { await Store.rpc('lp_checker_set', { p_dept: b.dataset.d, p_user: b.dataset.rm, p_on: false }); UI.toast('เอาออกแล้ว', 'success'); page(new URLSearchParams('tab=settings')); } catch (err) { UI.toast(err.message, 'error'); }
    });
  }

  window.LP = { page, _test: { fileErrors, canSend, canEdit, late, fileList } };
})();
