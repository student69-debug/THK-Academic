/* THK-Academic: ส่งแผนการสอน + บันทึกหลังแผน (lp_settings / lp_checkers / lp_plans). Per ภาคเรียน each teacher sends one
   แผนการสอน and, after it passes, one บันทึกหลังแผน (kind plan | post), PDF files in bucket lesson-plans; the checkers of the
   teacher's กลุ่มสาระ (chosen by THK-Academic admins) pass or send back. Rights are decided in the database (RLS + lp_* RPCs). */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const BUCKET = 'lesson-plans', MAX_MB = 20, MAX_FILES = 10;
  const KIND = { plan: 'แผนการสอน', post: 'บันทึกหลังแผน' };
  const STATUS = { none: ['ยังไม่ส่ง', 'b-neutral'], draft: ['ยังไม่ส่ง', 'b-neutral'], sent: ['รอตรวจ', 'b-warning'], passed: ['ผ่าน', 'b-success'], returned: ['ส่งกลับให้แก้', 'b-danger'] };
  const ACT = { send: 'ส่งให้ผู้ตรวจ', pass: 'ผ่าน', return: 'ส่งกลับให้แก้', reopen: 'ผู้ดูแลเปิดให้แก้' };
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);   // Bangkok
  const bkkDay = (ts) => ts ? new Date(Date.parse(ts) + 7 * 36e5).toISOString().slice(0, 10) : null;
  const mb = (n) => (Number(n || 0) / 1048576).toFixed(1) + ' MB';
  const badge = (s) => { const [t, c] = STATUS[s] || [s, 'b-neutral']; return `<span class="badge ${c}">${esc(t)}</span>`; };
  let settings = null, checkers = null, managers = null, prevInfo = null;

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
  const canStartPost = (plan) => !!plan && plan.status === 'passed';
  const late = (p, due) => !!due && (p && p.sent_at ? bkkDay(p.sent_at) > due : today() > due && (!p || ['none', 'draft'].includes(p.status)));
  // the current term and the three before it (term select of the overview)
  function terms(cur) {
    const [t, y] = cur.split('/').map(Number), out = [];
    for (let i = 0, tt = t, yy = y; i < 4; i++) { out.push(`${tt}/${yy}`); if (tt === 2) tt = 1; else { tt = 2; yy -= 1; } }
    return out;
  }

  async function loadSettings() {
    const [{ data: s, error }, { data: c }, { data: m }] = await Promise.all([
      Store.sb.from('lp_settings').select('*').eq('id', 1).maybeSingle(),
      Store.sb.from('lp_checkers').select('dept,user_id'),
      Store.sb.from('lp_managers').select('user_id')]);
    if (error) throw error;
    settings = s || { term: '2/2569', plan_due: null, post_due: null }; checkers = c || []; managers = m || [];
  }
  const dueOf = (k) => settings[k + '_due'];
  const me = () => Store.profile.id;
  const isChecker = () => (checkers || []).some((c) => c.user_id === me());
  const isManager = () => Store.isAdmin() || (managers || []).some((m) => m.user_id === me());   // DB: private.lp_manager()
  const writer = () => !Store.isExec();
  const reader = () => Store.isAdmin() || Store.isExec() || isChecker();

  const tabsBar = (cur) => {
    const t = [].concat(writer() ? [['mine', 'ของฉัน']] : [], (isChecker() || Store.isAdmin()) ? [['check', 'รอฉันตรวจ']] : [],
      reader() ? [['overview', 'ภาพรวม']] : [], isManager() ? [['settings', 'ตั้งค่า']] : []);
    return `<div class="tabs">${t.map(([k, l]) => `<a href="#/lp${k === 'mine' ? '' : '?tab=' + k}" class="${k === cur ? 'on' : ''}">${esc(l)}</a>`).join('')}${CL.tab('#/lp?tab=history', cur === 'history')}</div>`;
  };
  const out = (cur, html) => App.setPage('แผนการสอน', `${tabsBar(cur)}<div style="margin-top:12px">${html}</div>`);
  const card = (label, v, tone, ic, href, on) => `<a class="stat card${on ? ' on' : ''}" ${href ? `href="${esc(href)}"` : ''}><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${esc(label)}</div><div class="val">${v}</div></a>`;
  const dueLine = () => `ภาคเรียน ${esc(settings.term)}${settings.plan_due ? ` · กำหนดส่งแผน ${fmtDate(settings.plan_due)}` : ''}${settings.post_due ? ` · กำหนดส่งบันทึกหลังแผน ${fmtDate(settings.post_due)}` : ''}`;

  async function page(q) {
    let tab = q.get('tab') || (writer() ? 'mine' : 'overview');
    out(tab, '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    if (tab === 'history') return out(tab, CL.html('lp'));
    try {
      await loadSettings();
      if (tab === 'check' && (isChecker() || Store.isAdmin())) return check();
      if (tab === 'overview' && reader()) return overview(q);
      if (tab === 'settings' && isManager()) return Store.isAdmin() ? settingsPage() : duePage();
      if (!writer()) { tab = 'overview'; return overview(q); }
      return mine();
    } catch (e) { out(tab, `<div class="card"><div class="card-body">${UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert')}</div></div>`); }
  }

  /* ---------- file links (signed, 50 minutes) ---------- */
  const fileList = (p, del) => (p.files || []).length ? `<ul class="lp-files">${p.files.map((f) => `<li>${icon('file-text', 'i16')}
      <a data-f="${esc(f.path)}" target="_blank" rel="noopener">${esc(f.name)}</a><span class="muted small">${mb(f.size)}</span>
      ${del ? `<button type="button" class="icon-btn" data-del="${esc(f.path)}" aria-label="ลบไฟล์ ${esc(f.name)}">${icon('trash-2', 'i16')}</button>` : ''}</li>`).join('')}</ul>`
    : '<div class="muted small">ยังไม่มีไฟล์</div>';
  // PDFs come from Google Drive only when clicked (no download of every file when the list is drawn)
  function signLinks(root) {
    root.querySelectorAll('a[data-f]').forEach((a) => {
      a.href = '#'; a.removeAttribute('target');
      a.addEventListener('click', async (e) => {
        e.preventDefault();
        const w = window.open('', '_blank'); // opened inside the click, so pop-up blockers allow it
        if (w) { w.opener = null; w.document.write('<p style="font-family:sans-serif">กำลังเปิดไฟล์…</p>'); }
        try {
          const u = (await Store.signedUrls(BUCKET, [a.dataset.f])).get(a.dataset.f);
          if (!u) throw new Error('เปิดไฟล์ไม่สำเร็จ');
          if (w) w.location.href = u; else { const t = document.createElement('a'); t.href = u; t.download = a.textContent; t.click(); }
        } catch (err) { if (w) w.close(); UI.toast(err.message, 'error'); }
      });
    });
  }
  const logHtml = (p) => (p.log || []).length ? `<details class="lp-log"><summary>ประวัติ (${p.log.length})</summary><ul>${p.log.slice().reverse().map((l) =>
    `<li><b>${esc(ACT[l.action] || l.action)}</b> · ${esc(l.by || '')} · ${fmtDate(l.at, true)}${l.note ? `<div class="small">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul></details>` : '';

  /* ---------- ตรวจ / ดูเอกสาร: one window, PDF left + details right (owner, 22 Dec 2026: "ไม่ต้องโหลด … ดูไฟล์ซ้าย … ขวาแบบประเมิน")
     Computers (WIDE) read the PDF inside the window with the browser's own viewer; narrower screens keep the file list
     (each file opens in the phone's viewer) because a phone is too narrow and iPhone shows only page 1 of a PDF in a frame. */
  const WIDE = '(min-width: 1000px)';
  const viewerHtml = (p) => {
    const fs = p.files || [];
    if (!fs.length) return '<section class="lp-rv-left"><div class="lp-rv-wait muted">ยังไม่มีไฟล์</div></section>';
    return `<section class="lp-rv-left" aria-label="ไฟล์${esc(KIND[p.kind] || '')}">
      <div class="lp-rv-bar">${fs.length > 1 ? `<div class="lp-rv-tabs">${fs.map((f, i) => `<button type="button" class="chip" data-pv="${i}" aria-pressed="false" title="${esc(f.name)}">${icon('file-text', 'i16')}<span>${esc(f.name)}</span></button>`).join('')}</div>`
        : `<div class="lp-rv-name">${icon('file-text', 'i16')}<span>${esc(fs[0].name)}</span></div>`}
        <a class="btn ghost sm lp-rv-out" data-f="${esc(fs[0].path)}" title="เปิดไฟล์นี้ในแท็บใหม่">${icon('external-link', 'i16')}เปิดในแท็บใหม่</a></div>
      <div class="lp-rv-frame"><div class="lp-rv-wait muted">กำลังเปิดไฟล์…</div><iframe title="ไฟล์${esc(KIND[p.kind] || '')}" hidden></iframe></div></section>`;
  };
  function reviewDialog(p, o) {
    const mq = window.matchMedia(WIDE);
    let d, cur = -1, ask = 0;
    const show = async (i) => {
      const f = (p.files || [])[i], root = d && d.form; if (!f || !root) return;
      cur = i;
      root.querySelectorAll('[data-pv]').forEach((b) => { const on = Number(b.dataset.pv) === i; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      const out = root.querySelector('.lp-rv-out'); if (out) out.dataset.f = f.path;
      const fr = root.querySelector('.lp-rv-frame iframe'), wait = root.querySelector('.lp-rv-wait');
      fr.hidden = true; wait.hidden = false; wait.textContent = 'กำลังเปิดไฟล์…';
      const n = ++ask;
      try {
        const u = (await Store.signedUrls(BUCKET, [f.path])).get(f.path);
        if (n !== ask || !d.form.isConnected) return;   // another file was chosen / the window closed meanwhile
        if (!u) throw new Error('เปิดไฟล์ไม่สำเร็จ');
        fr.src = u; fr.hidden = false; wait.hidden = true;
      } catch (err) { if (n === ask) wait.textContent = err.message + ' · ลองกด "เปิดในแท็บใหม่"'; }
    };
    const wide = () => { if (mq.matches && cur < 0 && (p.files || []).length) show(0); };
    d = UI.dialog({ ...o, size: 'lp-rv-dlg', onClose: () => mq.removeEventListener('change', wide),
      body: `<div class="lp-rv${o.wideRight ? ' lp-rv-form' : ''}">${viewerHtml(p)}<section class="lp-rv-right">${o.body}</section></div>` });
    signLinks(d.form);
    d.form.querySelector('.lp-rv-left').addEventListener('click', (e) => { const b = e.target.closest('[data-pv]'); if (b) show(Number(b.dataset.pv)); });
    mq.addEventListener('change', wide);
    wide();
    return d;
  }
  const metaHtml = (p, withStatus) => `<div>${withStatus ? badge(p.status) + ' ' : ''}<b>${esc(p.name || '')}</b><div class="muted small">${esc(KIND[p.kind] || '')} · ภาคเรียน ${esc(p.term)} · ${esc(p.dept || 'ยังไม่ระบุกลุ่มสาระ')} · ส่งเมื่อ ${fmtDate(p.sent_at, true)}</div></div>`;

  /* ---------- ของฉัน: two boxes (แผนการสอน, บันทึกหลังแผน) ---------- */
  function box(k, p, locked) {
    const ed = !locked && canEdit(p), st = p ? p.status : 'none';
    return `<div class="card lp-box" data-k="${k}"><div class="card-body">
      <div class="lp-head"><h3 style="margin:0">${KIND[k]}</h3><div>${badge(st)} ${late(p, dueOf(k)) ? '<span class="badge b-danger">ส่งช้า</span>' : ''}</div></div>
      <div class="muted small">${dueOf(k) ? `กำหนดส่ง ${fmtDate(dueOf(k))}` : 'ยังไม่ได้ตั้งกำหนดส่ง'}</div>
      ${locked ? `<div class="notice info" style="margin-top:10px">${icon('lock', 'i16')}<div>ส่งบันทึกหลังแผนได้เมื่อแผนการสอนของภาคเรียนนี้ผ่านแล้ว</div></div>` : `
      ${st === 'returned' && p.check_note ? `<div class="notice danger">${icon('message-square-warning', 'i16')}<div><b>ข้อเสนอแนะจากผู้ตรวจ</b> (${esc(p.checked_name || 'ผู้ดูแล')})<div>${esc(p.check_note)}</div></div></div>` : ''}
      ${st === 'passed' ? `<div class="notice success">${icon('circle-check', 'i16')}<div>ผ่านแล้ว โดย ${esc(p.checked_name || '')} · ${fmtDate(p.checked_at, true)}${p.check_note ? `<div>${esc(p.check_note)}</div>` : ''}</div></div>` : ''}
      ${st === 'sent' ? `<div class="notice info">${icon('hourglass', 'i16')}<div>ส่งแล้ว ${fmtDate(p.sent_at, true)} · รอผู้ตรวจของกลุ่มสาระ${p.dept ? ' ' + esc(p.dept) : ''}</div></div>` : ''}
      ${k === 'plan' && p && p.review && p.review.items && st !== 'sent' ? `<div class="lp-resbox">${LPF.resultHtml(p)}<button type="button" class="btn secondary sm lp-print-form" style="margin-top:8px">${icon('printer', 'i16')}พิมพ์แบบบันทึกผลการตรวจสอบ</button></div>` : ''}
      ${k === 'plan' ? LPF.infoHtml((p && p.info && p.info.subject) ? p.info : (prevInfo || (p && p.info)), ed) : ''}
      <h4 style="margin:12px 0 6px">ไฟล์ (PDF ไม่เกิน ${MAX_MB} MB ต่อไฟล์ สูงสุด ${MAX_FILES} ไฟล์)</h4>
      <div class="lp-flist">${p ? fileList(p, ed) : '<div class="muted small">ยังไม่มีไฟล์</div>'}</div>
      ${ed ? `<label class="btn secondary" style="margin-top:8px">${icon('file-plus', 'i16')}เพิ่มไฟล์ PDF<input type="file" class="lp-add" accept="application/pdf,.pdf" multiple hidden></label>` : ''}
      <div class="field" style="margin-top:14px"><label>หมายเหตุถึงผู้ตรวจ (ไม่บังคับ)</label>
        <textarea class="input lp-note" rows="3" maxlength="500" ${ed ? '' : 'disabled'} aria-label="หมายเหตุ ${KIND[k]}">${esc((p && p.note) || '')}</textarea></div>
      ${ed ? `<div class="row-acts" style="margin-top:10px"><button class="btn ghost lp-save-note">${icon('save', 'i16')}${k === 'plan' ? 'บันทึกข้อมูล' : 'บันทึกหมายเหตุ'}</button>
        <button class="btn primary lp-send" ${canSend(p) ? '' : 'disabled title="แนบไฟล์ PDF ก่อนส่ง"'}>${icon('send', 'i16')}ส่งให้ผู้ตรวจ</button></div>` : ''}
      ${p ? logHtml(p) : ''}`}</div></div>`;
  }
  async function mine() {
    const { data, error } = await Store.sb.from('lp_plans').select('*').eq('user_id', me()).eq('term', settings.term);
    if (error) throw error;
    const by = { plan: (data || []).find((x) => x.kind === 'plan'), post: (data || []).find((x) => x.kind === 'post') };
    // แบบบันทึกผลการตรวจสอบ: รายวิชา / รหัส / ตำแหน่ง / วิทยฐานะ — empty this term → the teacher's last plan fills them in
    prevInfo = null;
    if (!(by.plan && by.plan.info && by.plan.info.subject)) {
      const { data: last } = await Store.sb.from('lp_plans').select('info').eq('user_id', me()).eq('kind', 'plan').not('info', 'is', null).order('updated_at', { ascending: false }).limit(1);
      prevInfo = last && last[0] ? last[0].info : null;
    }
    out('mine', `<div class="muted small" style="margin-bottom:8px">${dueLine()}</div>
      <div class="lp-boxes">${box('plan', by.plan, false)}${box('post', by.post, !by.post && !canStartPost(by.plan))}</div>`);
    signLinks($('#content'));
    document.querySelectorAll('.lp-box').forEach((el) => bindBox(el, el.dataset.k, by[el.dataset.k]));
  }
  function bindBox(el, k, p) {
    const pr = el.querySelector('.lp-print-form'); if (pr) pr.addEventListener('click', () => LPF.printForm(p));
    const add = el.querySelector('.lp-add'); if (!add) return;
    const note = () => el.querySelector('.lp-note').value;
    // plan only: the teacher's own fields of the form (sent with every save; the database trims / checks them)
    const extra = () => (k === 'plan' ? { info: LPF.infoValue(el) } : {});
    add.addEventListener('change', async () => {
      const files = [...add.files]; add.value = '';
      const errs = fileErrors(files, p ? p.files.length : 0);
      if (errs.length) return UI.toast(errs.join(' · '), 'error');
      add.disabled = true; UI.toast('กำลังอัปโหลด…');
      const up = [];
      try {
        const row = p || await Store.rpc('lp_save', { p: { kind: k } });
        for (const f of files) {
          const path = `${row.id}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.pdf`;
          const { error: ue } = await Store.sb.storage.from(BUCKET).upload(path, f, { contentType: 'application/pdf', upsert: false });
          if (ue) throw new Error('อัปโหลด ' + f.name + ' ไม่สำเร็จ: ' + ue.message);
          up.push({ path, name: f.name.slice(0, 200), size: f.size });
        }
        // add = appended to the list the database has now (another tab's files are kept)
        const saved = await Store.rpc('lp_save', { p: { kind: k, add: up } });
        const has = (r, x) => (r.files || []).some((y) => y.path === x.path);
        // shortcut: database before migration lp_files_add_remove ignores 'add' -> send the fresh list once; drop after it is installed
        if (!up.every((x) => has(saved, x))) await Store.rpc('lp_save', { p: { kind: k, files: (saved.files || []).concat(up.filter((x) => !has(saved, x))) } });
        up.forEach((f) => Store.driveSync(f.path, BUCKET));
        UI.toast('เพิ่มไฟล์แล้ว', 'success'); mine();
      } catch (e) {
        if (up.length) {
          const { data, error } = await Store.sb.storage.from(BUCKET).remove(up.map((f) => f.path));
          if (error || (data || []).length < up.length) console.warn('lesson plan: uploaded files left in the bucket', error || data);
        }
        UI.toast(e.message, 'error');
      } finally { add.disabled = false; }
    });
    el.querySelector('.lp-flist').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      const f = p.files.find((x) => x.path === b.dataset.del); if (!f) return;
      if (!(await UI.confirm(`ลบไฟล์ ${f.name}?`, { title: 'ลบไฟล์', tone: 'danger', ok: 'ลบไฟล์' }))) return;
      try {
        const saved = await Store.rpc('lp_save', { p: { kind: k, remove: [f.path] } });
        if ((saved.files || []).some((y) => y.path === f.path)) await Store.rpc('lp_save', { p: { kind: k, files: saved.files.filter((y) => y.path !== f.path) } });
        const { error } = await Store.sb.storage.from(BUCKET).remove([f.path]);
        // the file is off the plan either way; a copy already moved to Drive has no bucket row (data = [])
        if (error) { console.warn('lesson plan: remove', error); UI.toast('เอาไฟล์ออกจากแผนแล้ว แต่ลบสำเนาในที่เก็บไม่สำเร็จ', 'info'); }
        else UI.toast('ลบไฟล์แล้ว', 'success');
        mine();
      } catch (err) { UI.toast(err.message, 'error'); }
    });
    el.querySelector('.lp-save-note').addEventListener('click', async () => {
      try { await Store.rpc('lp_save', { p: { kind: k, note: note(), ...extra() } }); UI.toast(k === 'plan' ? 'บันทึกข้อมูลแล้ว' : 'บันทึกหมายเหตุแล้ว', 'success'); } catch (e) { UI.toast(e.message, 'error'); }
    });
    el.querySelector('.lp-send').addEventListener('click', async () => {
      if (!canSend(p)) return;
      if (k === 'plan') {
        const miss = LPF.infoMissing(LPF.infoValue(el));
        if (miss.length) { const f = el.querySelector('[data-lpi]:not([disabled])'); const first = [...el.querySelectorAll('[data-lpi]')].find((x) => !x.value.trim()) || f; if (first) first.focus(); return UI.toast('กรอก ' + miss.join(' / ') + ' ก่อนส่ง', 'error'); }
      }
      if (!(await UI.confirm(`ส่ง${KIND[k]} ภาคเรียน ${settings.term} (${p.files.length} ไฟล์) ให้ผู้ตรวจ? ระหว่างรอตรวจจะแก้ไขไม่ได้`, { title: 'ส่ง' + KIND[k], ok: 'ส่งให้ผู้ตรวจ' }))) return;
      try {
        await Store.rpc('lp_save', { p: { kind: k, note: note(), ...extra() } });
        await Store.rpc('lp_send', { p_id: p.id });
        UI.toast('ส่งให้ผู้ตรวจแล้ว', 'success'); Store.loadLp && Store.loadLp(); mine();
      } catch (e) { UI.toast(e.message, 'error'); }
    });
  }

  /* ---------- รอฉันตรวจ ---------- */
  async function check() {
    const { data, error } = await Store.sb.from('lp_plans').select('*').eq('term', settings.term).eq('status', 'sent').neq('user_id', me()).order('sent_at');
    if (error) throw error;
    const rows = data || [];
    out('check', `<div class="card"><div class="card-body"><div class="muted small" style="margin-bottom:8px">${dueLine()} · ${Store.isAdmin() ? 'ผู้ดูแลเห็นเอกสารที่รอตรวจทุกกลุ่ม' : 'เอกสารของครูในกลุ่มสาระที่คุณตรวจ'}</div>
      ${rows.length ? `<div class="tbl-wrap"><table class="tbl" id="lp-check"><thead><tr><th>ครู</th><th>เอกสาร</th><th>กลุ่มสาระ</th><th>ส่งเมื่อ</th><th></th></tr></thead><tbody>
      ${rows.map((p) => `<tr><td><b>${esc(p.name || '')}</b></td><td>${KIND[p.kind] || ''}<div class="muted small">${(p.files || []).length} ไฟล์</div></td><td>${esc(p.dept || 'ยังไม่ระบุ')}</td>
        <td>${fmtDate(p.sent_at, true)}${late(p, dueOf(p.kind)) ? ' <span class="badge b-danger">ส่งช้า</span>' : ''}</td><td><button class="btn primary sm" data-open="${esc(p.id)}">${icon('clipboard-check', 'i16')}ตรวจ</button></td></tr>`).join('')}</tbody></table></div>`
        : UI.empty('ไม่มีเอกสารที่รอคุณตรวจ', 'circle-check')}</div></div>`);
    const t = $('#lp-check');
    if (t) t.addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) checkDialog(rows.find((x) => x.id === b.dataset.open)); });
  }
  function checkDialog(p) {
    if (p.kind === 'plan') return formDialog(p);
    const d = reviewDialog(p, { title: `ตรวจ${KIND[p.kind] || ''} · ${p.name || ''}`,
      body: `${metaHtml(p)}<div class="lp-rv-list">${fileList(p, false)}</div>${p.note ? `<div class="notice info" style="margin-top:8px">${icon('message-square', 'i16')}<div><b>หมายเหตุจากครู</b><div>${esc(p.note)}</div></div></div>` : ''}
        <div class="field" style="margin-top:12px"><label>ข้อเสนอแนะ (ส่งกลับต้องใส่เหตุผล)</label><textarea class="input" name="note" rows="4" maxlength="1000"></textarea></div>${logHtml(p)}`,
      footer: `<button type="button" class="btn ghost" data-close>ยกเลิก</button>
        <button type="button" class="btn amber" data-r="0">${icon('undo-2', 'i16')}ส่งกลับให้แก้</button>
        <button type="button" class="btn green" data-r="1">${icon('circle-check', 'i16')}ผ่าน</button>` });
    d.form.querySelector('.dialog-foot').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      const ok = b.dataset.r === '1', note = d.form.note.value.trim();
      if (!ok && note.length < 3) { d.form.note.focus(); return UI.toast('ใส่เหตุผลที่ส่งกลับ', 'error'); }
      b.disabled = true;
      try { await Store.rpc('lp_check', { p_id: p.id, p_ok: ok, p_note: note }); d.close(); UI.toast(ok ? 'บันทึกผล: ผ่าน' : 'ส่งกลับให้ครูแก้แล้ว', 'success'); Store.loadLp && Store.loadLp(); check(); }
      catch (err) { b.disabled = false; UI.toast(err.message, 'error'); }
    });
  }

  /* แผนการสอน = แบบบันทึกผลการตรวจสอบแผนการจัดการเรียนรู้ 21 ข้อ (owner, 22 Dec 2026); the database counts and decides (lp_review) */
  function formDialog(p) {
    const d = reviewDialog(p, { title: `ตรวจแผนการสอน · ${p.name || ''}`, wideRight: true,
      body: `${metaHtml(p)}${LPF.infoView(p.info)}<div class="lp-rv-list">${fileList(p, false)}</div>${p.note ? `<div class="notice info">${icon('message-square', 'i16')}<div><b>หมายเหตุจากครู</b><div>${esc(p.note)}</div></div></div>` : ''}
        ${LPF.formHtml(p.review)}${logHtml(p)}`,
      footer: `<button type="button" class="btn ghost" data-close>ยกเลิก</button>
        <button type="button" class="btn primary" data-lpf-save>${icon('clipboard-check', 'i16')}บันทึกผลการตรวจ</button>` });
    const f = LPF.bindForm(d.form);
    d.form.querySelector('[data-lpf-save]').addEventListener('click', async (e) => {
      const b = e.currentTarget, v = f.value();
      if (v.missing.length) { f.focus(v.missing[0]); return UI.toast(`ยังไม่ได้ตรวจ ${v.missing.length} ข้อ (ข้อ ${v.missing.slice(0, 5).join(', ')}${v.missing.length > 5 ? ' …' : ''})`, 'error'); }
      const pass = v.yes >= LPF.PASS;
      if (!pass && v.improve.length < 3) { d.form.querySelector('[data-lpf-imp]').focus(); return UI.toast('ใส่หัวข้อที่เห็นควรปรับปรุง', 'error'); }
      if (!(await UI.confirm(`มี ${v.yes} / ${LPF.KEYS.length} ข้อ → ${pass ? 'นำไปใช้สอนได้ (ผ่าน)' : 'เห็นควรปรับปรุง (ส่งกลับให้ครูแก้)'}`, { title: 'บันทึกผลการตรวจ', tone: pass ? 'info' : 'warn', ok: 'บันทึก' }))) return;
      b.disabled = true;
      try {
        const r = await Store.rpc('lp_review', { p_id: p.id, p: { items: v.items, notes: v.notes, style: v.style, improve: v.improve } });
        d.close(); UI.toast(r && r.passed ? 'บันทึกผล: นำไปใช้สอนได้' : 'บันทึกผล: ส่งกลับให้ครูปรับปรุง', 'success'); Store.loadLp && Store.loadLp(); check();
      } catch (err) { b.disabled = false; UI.toast(err.message, 'error'); }
    });
  }

  /* ---------- ภาพรวม (term + kind chosen in the address) ---------- */
  async function overview(q) {
    const term = terms(settings.term).includes(q.get('term')) ? q.get('term') : settings.term;
    const k = q.get('k') === 'post' ? 'post' : 'plan';
    const rows = (await Store.rpc('lp_overview', { p_term: term })) || [];
    const st = q.get('st') || '', dp = q.get('dept') || '';
    const stOf = (r, kk) => { const s = kk === 'post' ? r.post_status : r.status; return s === 'draft' ? 'none' : (s || 'none'); };
    const key = (r) => stOf(r, k);
    const n = (s) => rows.filter((r) => key(r) === s).length;
    const depts = [...new Set(rows.map((r) => r.dept || 'ยังไม่ระบุกลุ่มสาระ'))];
    const shown = rows.filter((r) => (!st || key(r) === st) && (!dp || (r.dept || 'ยังไม่ระบุกลุ่มสาระ') === dp));
    const base = (o) => { const p = new URLSearchParams({ tab: 'overview', term, k, ...(st ? { st } : {}), ...(dp ? { dept: dp } : {}), ...o });
      [...p.keys()].forEach((x) => { if (!p.get(x)) p.delete(x); }); return '#/lp?' + p.toString(); };
    const sum = depts.map((d) => { const x = rows.filter((r) => (r.dept || 'ยังไม่ระบุกลุ่มสาระ') === d);
      const c = (s) => x.filter((r) => key(r) === s).length;
      return `<tr><td><a href="${esc(base({ dept: d, st: '' }))}">${esc(d)}</a></td><td>${x.length}</td><td>${c('none')}</td><td>${c('sent')}</td><td>${c('returned')}</td><td>${c('passed')}</td>
        <td>${(checkers || []).filter((kk) => kk.dept === d).length || '<span class="badge b-warning">ยังไม่มีผู้ตรวจ</span>'}</td></tr>`; }).join('');
    const view = (id, s) => id && s !== 'draft' ? `<button class="btn secondary sm" data-view="${esc(id)}" aria-label="ดู">${icon('eye', 'i16')}</button>` : '';
    out('overview', `<div class="toolbar">
        <div class="field"><label>ภาคเรียน</label><select class="input" id="lp-term">${terms(settings.term).map((t) => `<option ${t === term ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="field"><label>เอกสาร</label><div class="lp-seg">${['plan', 'post'].map((kk) => `<a href="${esc(base({ k: kk, st: '' }))}" class="${kk === k ? 'on' : ''}">${KIND[kk]}</a>`).join('')}</div></div></div>
      <div class="muted small" style="margin-bottom:8px">${KIND[k]} · ภาคเรียน ${esc(term)}${term === settings.term && dueOf(k) ? ` · กำหนดส่ง ${fmtDate(dueOf(k))}` : ''}</div>
      <div class="cards-row">${card('ครูทั้งหมด', rows.length, '', 'users', base({ st: '' }), !st)}${card('ยังไม่ส่ง', n('none'), 'amber', 'hourglass', base({ st: 'none' }), st === 'none')}
        ${card('รอตรวจ', n('sent'), 'blue', 'inbox', base({ st: 'sent' }), st === 'sent')}${card('ส่งกลับ', n('returned'), 'red', 'undo-2', base({ st: 'returned' }), st === 'returned')}${card('ผ่าน', n('passed'), 'green', 'circle-check', base({ st: 'passed' }), st === 'passed')}</div>
      <div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 8px">แยกตามกลุ่มสาระ (${KIND[k]})</h4>
        <div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>กลุ่มสาระ</th><th>ครู</th><th>ยังไม่ส่ง</th><th>รอตรวจ</th><th>ส่งกลับ</th><th>ผ่าน</th><th>ผู้ตรวจ</th></tr></thead><tbody>${sum}</tbody></table></div></div></div>
      <div class="card" style="margin-top:12px"><div class="card-body">
        <div class="toolbar"><div class="field"><label>กลุ่มสาระ</label><select class="input" id="lp-dept"><option value="">ทุกกลุ่มสาระ</option>${depts.map((d) => `<option ${d === dp ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
          <div class="field"><label>&nbsp;</label><button class="btn green" id="lp-xlsx">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button></div></div>
        <div class="tbl-wrap"><table class="tbl" id="lp-ov"><thead><tr><th>ครู</th><th>กลุ่มสาระ</th><th>แผนการสอน</th><th>บันทึกหลังแผน</th></tr></thead><tbody>
        ${shown.map((r) => `<tr><td>${esc(r.name || '')}</td><td>${esc(r.dept || 'ยังไม่ระบุ')}</td>
          <td><div class="lp-st">${badge(stOf(r, 'plan'))}${view(r.plan_id, r.status)}</div></td><td><div class="lp-st">${badge(stOf(r, 'post'))}${view(r.post_id, r.post_status)}</div></td></tr>`).join('') || `<tr><td colspan="4">${UI.empty('ไม่มีรายชื่อ', 'users')}</td></tr>`}</tbody></table></div></div></div>`);
    $('#lp-term').addEventListener('change', (e) => App.go(base({ term: e.target.value, st: '', dept: '' })));
    $('#lp-dept').addEventListener('change', (e) => App.go(base({ dept: e.target.value })));
    $('#lp-ov').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) viewDialog(b.dataset.view); });
    $('#lp-xlsx').addEventListener('click', async () => {
      try {
        const XLSX = await UI.loadXlsx(), wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map((r) => ({ 'ครู': r.name, 'กลุ่มสาระ': r.dept || 'ยังไม่ระบุ',
          'แผนการสอน': STATUS[stOf(r, 'plan')][0], 'ส่งแผนเมื่อ': bkkDay(r.sent_at) || '', 'แผนตรวจเมื่อ': bkkDay(r.checked_at) || '',
          'บันทึกหลังแผน': STATUS[stOf(r, 'post')][0], 'ส่งบันทึกเมื่อ': bkkDay(r.post_sent_at) || '', 'บันทึกตรวจเมื่อ': bkkDay(r.post_checked_at) || '' }))), 'รายชื่อ');
        XLSX.writeFile(wb, `แผนการสอน_${term.replace('/', '-')}.xlsx`);
      } catch (err) { UI.toast(err.message, 'error'); }
    });
  }
  async function viewDialog(id) {
    const { data: p, error } = await Store.sb.from('lp_plans').select('*').eq('id', id).maybeSingle();
    if (error || !p) return UI.toast('เปิดเอกสารนี้ไม่ได้', 'error');
    const reopen = Store.isAdmin() && p.status === 'passed';
    const d = reviewDialog(p, { title: `${KIND[p.kind] || ''} · ${p.name || ''}`, cancelLabel: 'ปิด',
      body: `${metaHtml(p, true)}<div class="lp-rv-list">${fileList(p, false)}</div>${p.note ? `<div class="small" style="margin-top:8px"><b>หมายเหตุจากครู:</b> ${esc(p.note)}</div>` : ''}
        ${p.kind === 'plan' ? LPF.infoView(p.info) : ''}
        ${p.kind === 'plan' && p.review && p.review.items ? `${LPF.resultHtml(p)}<div><button type="button" class="btn secondary sm" data-lpq-open>${icon('printer', 'i16')}พิมพ์แบบบันทึกผลการตรวจสอบ</button></div>`
          : p.check_note ? `<div class="small" style="margin-top:6px"><b>ข้อเสนอแนะ (${esc(p.checked_name || '')}):</b> ${esc(p.check_note)}</div>` : ''}
        ${reopen ? `<div class="field" style="margin-top:12px"><label>เหตุผลที่เปิดให้แก้ (ผู้ดูแล)</label><textarea class="input" name="note" rows="3" maxlength="1000"></textarea></div>` : ''}${logHtml(p)}`,
      ...(reopen ? { submitLabel: 'เปิดให้แก้', submitClass: 'amber', onSubmit: async (v) => {
        if ((v.note || '').trim().length < 3) throw new Error('ใส่เหตุผลที่เปิดให้แก้');
        await Store.rpc('lp_reopen', { p_id: p.id, p_note: v.note }); App.render(); } } : {}) });
    const pb = d.form.querySelector('[data-lpq-open]'); if (pb) pb.addEventListener('click', () => LPF.printForm(p));
  }

  /* ---------- ตั้งค่า (ผู้ดูแล) ---------- */
  async function settingsPage() {
    const [people, staff] = await Promise.all([Store.rpc('ss_people'), Store.rpc('sv_staff_list')]);
    const name = new Map((staff || []).map((s) => [s.id, s.name || s.email]));
    const depts = [...new Set((people || []).map((p) => p.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const noDept = (people || []).filter((p) => !p.dept).length;
    out('settings', `<div class="card"><div class="card-body"><h4 style="margin:0 0 8px">ภาคเรียนและกำหนดส่ง</h4>
        <form id="lp-set" class="toolbar"><div class="field"><label>ภาคเรียน</label><input class="input" name="term" required pattern="[12]/25[0-9]{2}" placeholder="2/2569" value="${esc(settings.term)}"></div>
          <div class="field"><label>กำหนดส่งแผนการสอน</label><input class="input" name="plan_due" type="date" value="${esc(settings.plan_due || '')}"></div>
          <div class="field"><label>กำหนดส่งบันทึกหลังแผน</label><input class="input" name="post_due" type="date" value="${esc(settings.post_due || '')}"></div>
          <div class="field"><label>&nbsp;</label><button class="btn primary" type="submit">${icon('save', 'i16')}บันทึก</button></div>
          <label class="lp-remind"><input type="checkbox" name="remind" ${settings.remind !== false ? 'checked' : ''}> เตือนครูที่ยังไม่ส่ง 7, 3, 1 วันก่อนกำหนดส่ง และวันกำหนดส่ง (08:00 น.)</label></form>
        <div class="muted small">เปลี่ยนภาคเรียนแล้ว ครูเริ่มส่งของภาคใหม่ ของภาคก่อนเก็บไว้ดูในภาพรวม · ไม่ตั้งกำหนดส่ง = ไม่เตือน</div></div></div>
      <div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 4px">ผู้กำหนดเวลาส่ง</h4>
        <div class="muted small" style="margin-bottom:8px">คนที่เลือกไว้ตั้งกำหนดส่งแผนการสอน / บันทึกหลังแผนได้ (ภาคเรียน การเตือน และผู้ตรวจยังเป็นของผู้ดูแลเว็บ)</div>
        <div id="lp-mg">${(managers || []).map((m) => `<span class="chip">${esc(name.get(m.user_id) || 'บัญชีที่ถูกลบ')}<button type="button" class="icon-btn" data-mrm="${esc(m.user_id)}" aria-label="เอาสิทธิ์ออก">${icon('x', 'i16')}</button></span>`).join(' ') || '<span class="muted small">ยังไม่มี</span>'}</div>
        <select class="input" id="lp-mg-add" style="margin-top:8px;max-width:420px" aria-label="เพิ่มผู้กำหนดเวลาส่ง"><option value="">+ เลือกครู</option>${(staff || []).filter((s) => !(managers || []).some((m) => m.user_id === s.id)).map((s) => `<option value="${esc(s.id)}">${esc(s.name || s.email)}</option>`).join('')}</select></div></div>
      <div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 4px">ผู้ตรวจของแต่ละกลุ่มสาระ</h4>
        <div class="notice info">${icon('info', 'i16')}<div>แผนการสอนและบันทึกหลังแผนไปหาผู้ตรวจของกลุ่มสาระของครูคนนั้น (ผู้ตรวจไม่ตรวจของตัวเอง) · กลุ่มที่ยังไม่มีผู้ตรวจ และครูที่ยังไม่มีกลุ่มสาระ${noDept ? ` (${noDept} คน)` : ''} ไปหาผู้ดูแลเว็บ · กลุ่มสาระของครูแก้ที่ จัดสอนแทน → ตั้งค่า</div></div>
        <div class="tbl-wrap"><table class="tbl" id="lp-ck" data-no-page><thead><tr><th>กลุ่มสาระ</th><th>ผู้ตรวจ</th><th>เพิ่มผู้ตรวจ</th></tr></thead><tbody>
        ${depts.map((d) => { const ks = (checkers || []).filter((k) => k.dept === d);
          return `<tr><td><b>${esc(d)}</b><div class="muted small">ครู ${(people || []).filter((p) => p.dept === d).length} คน</div></td>
            <td>${ks.length ? ks.map((k) => `<span class="chip">${esc(name.get(k.user_id) || 'บัญชีที่ถูกลบ')}<button type="button" class="icon-btn" data-rm="${esc(k.user_id)}" data-d="${esc(d)}" aria-label="เอาออก">${icon('x', 'i16')}</button></span>`).join(' ') : '<span class="badge b-warning">ยังไม่มีผู้ตรวจ</span>'}</td>
            <td><select class="input" data-add="${esc(d)}" aria-label="เพิ่มผู้ตรวจ ${esc(d)}"><option value="">+ เลือกครูกลุ่ม${esc(d)}</option>${(people || []).filter((p) => p.dept === d && !ks.some((k) => k.user_id === p.id)).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'th')).map((p) => `<option value="${esc(p.id)}">${esc(p.name || '')}</option>`).join('')}</select></td></tr>`; }).join('')}
        </tbody></table></div></div></div>`);
    $('#lp-set').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      if (!f.checkValidity()) return f.reportValidity();
      try { await Store.rpc('lp_settings_save', { p: { term: f.term.value.trim(), plan_due: f.plan_due.value, post_due: f.post_due.value, remind: f.remind.checked } }); UI.toast('บันทึกแล้ว', 'success'); page(new URLSearchParams('tab=settings')); } catch (err) { UI.toast(err.message, 'error'); }
    });
    $('#lp-mg-add').addEventListener('change', async (e) => {
      if (!e.target.value) return;
      try { await Store.rpc('lp_manager_set', { p_user: e.target.value, p_on: true }); UI.toast('ให้สิทธิ์แล้ว', 'success'); page(new URLSearchParams('tab=settings')); } catch (err) { e.target.value = ''; UI.toast(err.message, 'error'); }
    });
    $('#lp-mg').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-mrm]'); if (!b) return;
      if (!(await UI.confirm(`เอาสิทธิ์ผู้กำหนดเวลาส่งของ ${name.get(b.dataset.mrm) || ''} ออก?`, { title: 'ผู้กำหนดเวลาส่ง', tone: 'danger', ok: 'เอาสิทธิ์ออก' }))) return;
      try { await Store.rpc('lp_manager_set', { p_user: b.dataset.mrm, p_on: false }); UI.toast('เอาสิทธิ์ออกแล้ว', 'success'); page(new URLSearchParams('tab=settings')); } catch (err) { UI.toast(err.message, 'error'); }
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

  /* ---------- ตั้งค่า (ผู้กำหนดเวลาส่ง: due dates only) ---------- */
  function duePage() {
    out('settings', `<div class="card"><div class="card-body"><h4 style="margin:0 0 8px">กำหนดส่ง · ภาคเรียน ${esc(settings.term)}</h4>
        <form id="lp-due" class="toolbar"><div class="field"><label>กำหนดส่งแผนการสอน</label><input class="input" name="plan_due" type="date" value="${esc(settings.plan_due || '')}"></div>
          <div class="field"><label>กำหนดส่งบันทึกหลังแผน</label><input class="input" name="post_due" type="date" value="${esc(settings.post_due || '')}"></div>
          <div class="field"><label>&nbsp;</label><button class="btn primary" type="submit">${icon('save', 'i16')}บันทึก</button></div></form>
        <div class="muted small">ระบบเตือนครูที่ยังไม่ส่ง 7, 3, 1 วันก่อนกำหนด และวันกำหนดส่ง (08:00 น.)${settings.remind === false ? ' · ตอนนี้ผู้ดูแลปิดการเตือนไว้' : ''} · เว้นว่าง = ไม่มีกำหนดส่ง</div></div></div>`);
    $('#lp-due').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      try { await Store.rpc('lp_due_save', { p: { plan_due: f.plan_due.value, post_due: f.post_due.value } }); UI.toast('บันทึกกำหนดส่งแล้ว', 'success'); page(new URLSearchParams('tab=settings')); } catch (err) { UI.toast(err.message, 'error'); }
    });
  }

  window.LP = { page, _test: { fileErrors, canSend, canEdit, canStartPost, late, fileList, terms } };
})();
