/* TK-Academic: วิจัยในชั้นเรียน (owner, 23 Dec 2026). One research per teacher per term (rs_works, PDF in bucket research);
   judges of the teacher's กลุ่มสาระ (rs_judges, set by admins) score it item by item from the term's rubric (rs_terms.rubric);
   ONE judge per work (24 Dec 2026): the first who saves closes it for the others; summary per judge = only the teachers they scored; teachers see it after the admin publishes. Rights + totals are decided in the database. */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const BUCKET = 'research', MAX_MB = 20;
  const RANKS = ['ครูผู้ช่วย', 'ครู (ยังไม่มีวิทยฐานะ)', 'ชำนาญการ', 'ชำนาญการพิเศษ', 'เชี่ยวชาญ', 'เชี่ยวชาญพิเศษ'];
  const DEPTS = ['ภาษาไทย', 'คณิตศาสตร์', 'วิทยาศาสตร์และเทคโนโลยี', 'สังคมศึกษา ศาสนา และวัฒนธรรม', 'สุขศึกษาและพลศึกษา', 'ศิลปะ', 'การงานอาชีพ', 'ภาษาต่างประเทศ', 'ภาษาต่างประเทศที่สอง', 'คอมพิวเตอร์', 'กิจกรรมพัฒนาผู้เรียน'];
  const NODEPT = 'ยังไม่ระบุกลุ่มสาระ';
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);   // Bangkok
  const rand = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  let terms = [], judges = [];

  /* ---------- pure helpers (tests) ---------- */
  const maxOf = (rubric) => (rubric || []).reduce((a, r) => a + Number(r.max || 0), 0);
  function scoreErrors(rubric, items) {
    const out = [];
    (rubric || []).forEach((r) => {
      const v = items[r.id];
      if (v === '' || v == null || !/^\d+(\.\d{1,2})?$/.test(String(v))) out.push(`ข้อ "${r.label}": ใส่คะแนน`);
      else if (Number(v) > Number(r.max)) out.push(`ข้อ "${r.label}": เกินคะแนนเต็ม ${r.max}`);
    });
    return out;
  }
  const sumItems = (rubric, items) => (rubric || []).reduce((a, r) => a + (Number(items[r.id]) || 0), 0);
  const avg = (xs) => { const v = xs.filter((x) => x != null && x !== '').map(Number); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 100) / 100 : null; };
  // per กลุ่มสาระ / วิทยฐานะ: teachers, sent, scored, average of the scored works
  function groupBy(rows, key) {
    const m = new Map();
    rows.forEach((r) => {
      const k = key(r) || NODEPT; const g = m.get(k) || { name: k, all: 0, sent: 0, scored: 0, avgs: [] };
      g.all++; if (r.status === 'sent') g.sent++; if (r.avg != null) { g.scored++; g.avgs.push(r.avg); }
      m.set(k, g);
    });
    return [...m.values()].map((g) => ({ ...g, avg: avg(g.avgs) }));
  }
  const byJudge = (rows, id) => (id ? rows.filter((r) => r.judge_id === id) : rows);
  const fmt = (n) => (n == null ? '—' : String(Number(n)));
  // ระดับคุณภาพ from the school's form (percent of the full score)
  const LEVELS = [[90, 5, 'ยอดเยี่ยม'], [80, 4, 'ดีมาก'], [70, 3, 'ดี'], [50, 2, 'ปานกลาง'], [-1, 1, 'กำลังพัฒนา']];
  const level = (score, max) => { if (score == null || !(max > 0)) return null; const p = Number(score) / max * 100, l = LEVELS.find((x) => p >= x[0]); return { n: l[1], name: l[2], text: `${l[1]} (${l[2]})` }; };
  const lvText = (score, max) => (level(score, max) || {}).text || '—';
  const chips = (max) => Number.isInteger(Number(max)) && max >= 1 && max <= 5;   // 5-4-3-2-1 ticks like the paper form
  const workLink = (id) => location.origin + location.pathname + '#/rs?f=' + encodeURIComponent(id);
  const readUrl = (id) => `${SA_CONFIG.supabaseUrl}/functions/v1/research-read?f=${encodeURIComponent(id)}`;   // no sign-in: the random work id is the key
  async function qrSvg(text) {
    if (!window.qrcode) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'; s.onload = ok; s.onerror = () => no(new Error('โหลดตัวสร้าง QR ไม่ได้')); document.head.appendChild(s); });
    const qr = window.qrcode(0, 'M'); qr.addData(text); qr.make(); return qr.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
  }

  async function load() {
    const [{ data: t, error }, { data: j }] = await Promise.all([
      Store.sb.from('rs_terms').select('*').order('created_at', { ascending: false }),
      Store.sb.from('rs_judges').select('dept,user_id')]);
    if (error) throw error;
    terms = t || []; judges = j || [];
  }
  const me = () => Store.profile.id;
  const isJudge = () => judges.some((j) => j.user_id === me());
  const writer = () => !Store.isExec();
  const reader = () => Store.isAdmin('rs') || Store.isExec() || isJudge();
  const termOf = (q) => terms.find((t) => t.term === q.get('term')) || terms.find((t) => t.open) || terms[0];

  const tabsBar = (cur, term) => {
    const t = [].concat(writer() ? [['mine', 'ส่งงานวิจัย']] : [], [['cover', 'ลิงก์สร้างหน้าปก']], (isJudge() || Store.isAdmin('rs')) ? [['check', 'ตรวจให้คะแนน']] : [],
      reader() ? [['summary', 'สรุปผล']] : [], Store.isAdmin('rs') ? [['settings', 'ตั้งค่า']] : []);
    const qs = (k) => '#/rs?' + new URLSearchParams({ ...(k === 'mine' ? {} : { tab: k }), ...(term ? { term: term.term } : {}) }).toString();
    return `<div class="tabs">${t.map(([k, l]) => `<a href="${esc(qs(k))}" class="${k === cur ? 'on' : ''}">${esc(l)}</a>`).join('')}${CL.tab('#/rs?tab=history', cur === 'history')}</div>`;
  };
  const termSel = (tab, term) => terms.length > 1 ? `<div class="toolbar"><div class="field"><label>ภาคเรียน</label><select class="input" id="rs-term" data-tab="${tab}">${terms.map((t) => `<option ${t.term === term.term ? 'selected' : ''}>${esc(t.term)}</option>`).join('')}</select></div></div>` : '';
  const out = (cur, term, html) => {
    App.setPage('วิจัยในชั้นเรียน', `${tabsBar(cur, term)}<div style="margin-top:12px">${term && cur !== 'history' && cur !== 'settings' ? termSel(cur, term) : ''}${html}</div>`);
    const s = $('#rs-term'); if (s) s.addEventListener('change', () => App.go('#/rs?' + new URLSearchParams({ ...(s.dataset.tab === 'mine' ? {} : { tab: s.dataset.tab }), term: s.value })));
  };
  const fail = (tab, e) => out(tab, null, `<div class="card"><div class="card-body">${UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert')}</div></div>`);

  async function page(q) {
    let tab = q.get('tab') || (writer() ? 'mine' : 'summary');
    if (tab === 'history') return out(tab, null, CL.html('rs'));
    out(tab, null, '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    if (q.get('f')) {   // QR on the printed form → the research PDF (app.js boot does the same before sign-in)
      location.replace(readUrl(q.get('f'))); return;
    }
    try {
      await load();
      const term = termOf(q);
      if (tab === 'settings' && Store.isAdmin('rs')) return settingsPage(term);
      if (!term) return out(tab, null, `<div class="card"><div class="card-body">${UI.empty('ยังไม่มีภาคเรียน · ผู้ดูแลเพิ่มได้ที่แท็บ ตั้งค่า', 'calendar')}</div></div>`);
      if (tab === 'cover') return out('cover', term, coverHtml(term));
      if (tab === 'check' && (isJudge() || Store.isAdmin('rs'))) return check(term);
      if (tab === 'summary' && reader()) return summary(term, q);
      if (!writer()) return summary(term, q);
      return mine(term);
    } catch (e) { fail(tab, e); }
  }

  /* ---------- files: opened only when clicked (signed link) ---------- */
  function openLinks(root) {
    root.querySelectorAll('a[data-f]').forEach((a) => {
      a.href = '#';
      a.addEventListener('click', async (e) => {
        e.preventDefault();
        const w = window.open('', '_blank');   // inside the click, so pop-up blockers allow it
        if (w) { w.opener = null; w.document.write('<p style="font-family:sans-serif">กำลังเปิดไฟล์…</p>'); }
        try {
          const u = (await Store.signedUrls(BUCKET, [a.dataset.f])).get(a.dataset.f);
          if (!u) throw new Error('เปิดไฟล์ไม่สำเร็จ');
          if (w) w.location.href = u; else { const t = document.createElement('a'); t.href = u; t.download = a.textContent; t.click(); }
        } catch (err) { if (w) w.close(); UI.toast(err.message, 'error'); }
      });
    });
  }
  // files/research/… = the school's blank forms shipped with the site; everything else is in the bucket
  const fileLink = (f) => f && /^files\/research\/[a-z0-9-]+\.(pdf|docx)$/.test(f.path) ? `<a href="${esc(f.path)}" download="${esc(f.name)}">${icon('download', 'i16')} ${esc(f.name)}</a>` : f ? `<a data-f="${esc(f.path)}">${icon('file-text', 'i16')} ${esc(f.name)}</a>` : '<span class="muted small">ยังไม่มีไฟล์</span>';
  const formsHtml = (t) => (t.forms || []).length ? `<div class="card" style="margin-bottom:12px"><div class="card-body"><h4 style="margin:0 0 6px">แบบฟอร์มสำหรับดาวน์โหลด</h4>
      <ul class="lp-files">${t.forms.map((f) => `<li>${fileLink(f)}</li>`).join('')}</ul></div></div>` : '';

  const coverOk = (u) => /^https:\/\/(canva\.link|www\.canva\.com)\//.test(u || '');
  const coverHtml = (t) => `<div class="card"><div class="card-body"><h3 style="margin:0 0 8px">สร้างหน้าปกงานวิจัยด้วย Canva</h3>
    ${coverOk(t.cover_url) ? `<ol style="margin:0 0 12px;padding-left:1.4em"><li>กดปุ่มด้านล่าง แล้วเข้าสู่ระบบ Canva</li>
        <li><b>ทำสำเนาก่อนแก้</b>: เมนู ไฟล์ (File) → ทำสำเนา (Make a copy)</li>
        <li>แก้ชื่อเรื่อง ชื่อผู้วิจัย และวิทยฐานะในสำเนาของตัวเอง</li>
        <li>ดาวน์โหลดเป็น PDF แล้วรวมเป็นหน้าแรกของเล่มงานวิจัย ก่อนส่งที่แท็บ ส่งงานวิจัย</li></ol>
      <div class="notice warn">${icon('triangle-alert', 'i16')}<div>อย่าพิมพ์แก้ในไฟล์ต้นฉบับ เพราะครูทุกคนใช้ไฟล์เดียวกัน</div></div>
      <a class="btn primary" style="margin-top:12px" href="${esc(t.cover_url)}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'i16')}เปิดแบบหน้าปกใน Canva</a>`
    : UI.empty('ยังไม่มีลิงก์หน้าปกของภาคเรียนนี้ · ผู้ดูแลใส่ได้ที่แท็บ ตั้งค่า', 'link')}</div></div>`;

  /* ---------- ส่งงานวิจัย ---------- */
  async function mine(term, edit) {
    const [{ data: w, error }, res, people] = await Promise.all([
      Store.sb.from('rs_works').select('*').eq('user_id', me()).eq('term', term.term).maybeSingle(),
      Store.rpc('rs_my_result', { p_term: term.term }).catch(() => null),
      Store.sb.from('ss_people').select('dept').eq('user_id', me()).maybeSingle()]);
    if (error) throw error;
    const myDept = (w && w.dept) || (people.data && people.data.dept) || '';
    const scored = !!(res && res.scored), ed = term.open && !scored, sent = !!(w && w.status === 'sent');
    const row = (l, v) => `<div style="margin-top:8px"><span class="muted small">${l}</span><div>${v}</div></div>`;
    const resultHtml = res && res.published ? `<div class="notice success">${icon('award', 'i16')}<div><b>ผลคะแนน: ${fmt(res.avg)} / ${maxOf(term.rubric)} · ระดับคุณภาพ ${esc(lvText(res.avg, maxOf(term.rubric)))}</b>
        <div class="tbl-wrap" style="margin-top:6px"><table class="tbl" data-no-page><thead><tr><th>ข้อ</th><th>รายการประเมิน</th><th>คะแนนเต็ม</th><th>ได้</th></tr></thead><tbody>
        ${(term.rubric || []).map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.label)}</td><td>${fmt(r.max)}</td><td>${fmt((res.items || {})[r.id])}</td></tr>`).join('')}</tbody></table></div>
        ${(res.notes || []).length ? `<div class="small"><b>ข้อเสนอแนะ:</b><ul>${res.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}</div></div>` : '';
    out('mine', term, `${formsHtml(term)}
      <div class="card"><div class="card-body">
        <div class="lp-head"><h3 style="margin:0">งานวิจัยในชั้นเรียน ภาคเรียน ${esc(term.term)}</h3>
          <div>${w && w.status === 'sent' ? `<span class="badge b-success">${scored ? 'ตรวจแล้ว' : 'ส่งแล้ว'}</span>` : '<span class="badge b-neutral">ยังไม่ส่ง</span>'}</div></div>
        <div class="muted small">${term.due ? `กำหนดส่ง ${fmtDate(term.due)} · ` : ''}${term.open ? 'เปิดรับงาน' : 'ปิดรับงานแล้ว'}${scored ? '' : ' · แก้ไขได้จนกว่ากรรมการจะเริ่มให้คะแนน'}</div>
        ${w && w.status === 'sent' && !scored ? `<div class="notice info">${icon('hourglass', 'i16')}<div>งานส่งถึงผู้ตรวจกลุ่มสาระ${esc(w.dept || '')}แล้ว · รอตรวจ · จะเห็นคะแนนรวมที่หน้านี้เมื่อตรวจเสร็จ</div></div>` : ''}
        ${scored && !res.published ? `<div class="notice success" id="rs-total-mine">${icon('award', 'i16')}<div><b>คะแนนรวม: ${fmt(res.avg)} / ${maxOf(term.rubric)} · ระดับคุณภาพ ${esc(lvText(res.avg, maxOf(term.rubric)))}</b><div class="small">ตรวจแล้ว แก้งานไม่ได้ · ผู้ตรวจยังปรับคะแนนได้จนกว่าจะประกาศผล · คะแนนรายข้อและข้อเสนอแนะดูได้หลังประกาศผล</div></div></div>` : ''}
        ${resultHtml}
        ${sent && !edit ? `<div id="rs-sent" style="overflow-wrap:anywhere">${row('ชื่อเรื่องงานวิจัย', `<b>${esc(w.title || '')}</b>`)}${row('ผู้วิจัย', `${esc(w.name || '')} · ${esc(w.rank || '')}`)}${row('กลุ่มสาระ', esc(w.dept || NODEPT))}${row('ไฟล์งานวิจัย', fileLink(w.file))}
          ${ed ? `<button type="button" class="btn secondary" id="rs-edit" style="margin-top:14px">${icon('pencil', 'i16')}แก้ไขงาน / เปลี่ยนไฟล์</button>` : ''}</div>` : `<form id="rs-form" class="form-grid" style="margin-top:12px">
          <div class="field full"><label>ชื่อเรื่องงานวิจัย</label><textarea class="input" name="title" rows="2" maxlength="300" required>${esc((w && w.title) || '')}</textarea></div>
          <div class="field"><label>ชื่อ-นามสกุล</label><input class="input" name="name" maxlength="150" required value="${esc((w && w.name) || Store.profile.name || '')}"></div>
          <div class="field"><label>วิทยฐานะ</label><select class="input" name="rank" required><option value="">— เลือกวิทยฐานะ —</option>${RANKS.map((r) => `<option ${w && w.rank === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></div>
          <div class="field"><label>กลุ่มสาระ</label><select class="input" name="dept" required><option value="">— เลือกกลุ่มสาระ —</option>${[...new Set([...DEPTS, ...(myDept ? [myDept] : [])])].map((d) => `<option ${d === myDept ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
          <div class="field full"><label>ไฟล์ PDF งานวิจัย (ไม่เกิน ${MAX_MB} MB)</label>
            <div id="rs-file">${fileLink(w && w.file)}</div>
            <input class="input" type="file" name="pdf" accept="application/pdf,.pdf" aria-label="เลือกไฟล์ PDF งานวิจัย"></div>
          <div class="full" style="display:flex;flex-wrap:wrap;gap:8px">${sent ? `<button type="button" class="btn ghost" id="rs-back">ยกเลิกการแก้ไข</button>` : `<button type="submit" class="btn ghost" data-send="0">${icon('save', 'i16')}บันทึกไว้ก่อน</button>`}
            <button type="submit" class="btn primary" data-send="1">${icon('send', 'i16')}${w && w.status === 'sent' ? 'ส่งงานวิจัยที่แก้ไข' : 'ส่งงานวิจัย'}</button></div>
        </form>`}</div></div>`);
    openLinks($('#content'));
    if ($('#rs-edit')) $('#rs-edit').addEventListener('click', () => mine(term, true));
    if ($('#rs-back')) $('#rs-back').addEventListener('click', () => mine(term));
    const f = $('#rs-form'); if (!f) return;   // sent = summary, no form
    if (!ed) f.querySelectorAll('input,select,textarea,button').forEach((x) => { x.disabled = true; });
    let sendFlag = false;
    f.addEventListener('click', (e) => { const b = e.target.closest('[data-send]'); if (b) sendFlag = b.dataset.send === '1'; });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = f.pdf.files[0], send = sendFlag;
      if (file && (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name))) return UI.toast('รับเฉพาะไฟล์ PDF', 'error');
      if (file && file.size > MAX_MB * 1048576) return UI.toast(`ไฟล์ใหญ่เกิน ${MAX_MB} MB`, 'error');
      if (send && !file && !(w && w.file)) return UI.toast('แนบไฟล์ PDF งานวิจัยก่อนส่ง', 'error');
      if (send && !(await UI.confirm(`ส่งงานวิจัย ภาคเรียน ${term.term} ให้กรรมการกลุ่มสาระ${f.dept.value}?`, { title: 'ส่งงานวิจัย', ok: 'ส่งงานวิจัย' }))) return;
      const btns = f.querySelectorAll('button'); btns.forEach((b) => { b.disabled = true; });
      let up = null;
      try {
        const base = { term: term.term, title: f.title.value, name: f.name.value, rank: f.rank.value, dept: f.dept.value };
        const row = w || await Store.rpc('rs_work_save', { p: { term: term.term } });
        if (file) {
          const path = `${row.id}/${rand()}.pdf`;
          const { error: ue } = await Store.sb.storage.from(BUCKET).upload(path, file, { contentType: 'application/pdf', upsert: false });
          if (ue) throw new Error('อัปโหลดไฟล์ไม่สำเร็จ: ' + ue.message);
          up = { path, name: file.name.slice(0, 200), size: file.size };
        }
        await Store.rpc('rs_work_save', { p: { ...base, ...(up ? { file: up } : {}), send } });
        if (up && w && w.file) await Store.sb.storage.from(BUCKET).remove([w.file.path]);   // the replaced file
        UI.toast(send ? 'ส่งงานวิจัยแล้ว' : 'บันทึกแล้ว', 'success'); mine(term);
      } catch (err) {
        if (up) await Store.sb.storage.from(BUCKET).remove([up.path]);
        btns.forEach((b) => { b.disabled = false; }); UI.toast(err.message, 'error');
      }
    });
  }

  /* ---------- ตรวจให้คะแนน ---------- */
  async function check(term) {
    const sent = ((await Store.rpc('rs_overview', { p_term: term.term })) || []).filter((r) => r.status === 'sent');
    const rows = sent.filter((r) => r.user_id !== me() && (r.mine != null || !r.judges));   // scored by someone else = finished
    const own = sent.filter((r) => r.user_id === me()), others = sent.length - rows.length - own.length;   // not to score here: say so instead of an empty page
    rows.sort((a, b) => (a.mine != null) - (b.mine != null));
    const left = rows.filter((r) => r.mine == null).length;
    out('check', term, `<div class="card"><div class="card-body">
      <div class="muted small" style="margin-bottom:8px">${Store.isAdmin('rs') ? 'ผู้ดูแลเห็นงานทุกกลุ่มสาระ' : 'งานวิจัยของครูในกลุ่มสาระที่คุณเป็นกรรมการ'} · รอตรวจ ${left} เรื่อง · คุณตรวจแล้ว ${rows.length - left} เรื่อง · กรรมการ 1 คนตรวจแล้วถือว่าเสร็จ · คะแนนเต็ม ${maxOf(term.rubric)}
        ${term.published_at ? ' · <b>ประกาศผลแล้ว แก้คะแนนไม่ได้</b>' : ''}</div>
      ${(term.rubric || []).length ? '' : `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>ผู้ดูแลยังไม่ได้ตั้งข้อประเมินของภาคเรียนนี้</div></div>`}
      ${rows.length ? `<div class="rs-list" id="rs-check">${rows.map((r) => `<div class="rs-item">
        <div class="rs-main"><b>${esc(r.title || '')}</b><div class="small">${esc(r.name || '')} · ${esc(r.rank || '')} · ${esc(r.dept || NODEPT)}</div><div class="small">${fileLink(r.file)}</div></div>
        <div class="rs-act">${r.mine == null ? '<span class="badge b-warning">ยังไม่ให้คะแนน</span>' : `<span class="badge b-success">ตรวจเสร็จแล้ว ${fmt(r.mine)} · ระดับ ${esc(lvText(r.mine, maxOf(term.rubric)))}</span>
          <button class="btn blue" data-pform="${esc(r.id)}">${icon('printer', 'i16')}พิมพ์แบบประเมิน</button>`}
          <button class="btn ${r.mine == null ? 'primary' : 'secondary'}" data-score="${esc(r.id)}" ${(term.rubric || []).length ? '' : 'disabled'}>${icon('clipboard-check', 'i16')}${r.mine == null ? 'ให้คะแนน' : 'ดู / แก้คะแนน'}</button></div></div>`).join('')}</div>`
        : UI.empty(sent.length ? 'ไม่มีงานวิจัยที่รอคุณตรวจ' : 'ยังไม่มีงานวิจัยส่งเข้ามา', 'inbox')}
      ${own.map((r) => `<div class="rs-item" style="margin-top:10px"><div class="rs-main"><b>${esc(r.title || '')}</b><div class="small">งานของคุณ · ${esc(r.dept || NODEPT)}</div><div class="small">${fileLink(r.file)}</div></div>
        <div class="rs-act"><span class="badge ${r.judges ? 'b-success' : 'b-warning'}">${r.judges ? 'ตรวจเสร็จแล้ว' : 'รอผู้ตรวจคนอื่นตรวจ'}</span><span class="muted small">ตรวจงานของตัวเองไม่ได้</span></div></div>`).join('')}
      ${others ? `<div class="muted small" style="margin-top:10px">อีก ${others} เรื่อง ผู้ตรวจคนอื่นตรวจเสร็จแล้ว · <a href="#/rs?tab=summary&term=${encodeURIComponent(term.term)}">ดูที่แท็บ สรุปผล</a></div>` : ''}</div></div>`);
    openLinks($('#content'));
    const t = $('#rs-check');
    if (t) t.addEventListener('click', (e) => {
      const b = e.target.closest('[data-score]'); if (b) return scoreDialog(term, rows.find((x) => x.id === b.dataset.score));
      const p = e.target.closest('[data-pform]'); if (p) printForm(term, rows.find((x) => x.id === p.dataset.pform), p);
    });
  }
  async function printForm(term, w, btn) {
    if (btn) btn.disabled = true;
    try {
      const { data: s, error } = await Store.sb.from('rs_scores').select('items,total,note,at,judge_name').eq('work_id', w.id).eq('judge_id', me()).maybeSingle();
      if (error) throw error; if (!s) throw new Error('ยังไม่ได้ให้คะแนนงานนี้');
      SUB.printSheet(formSheet(term, w, s, await qrSvg(workLink(w.id))), 'แบบประเมินงานวิจัย');
    } catch (err) { UI.toast(err.message, 'error'); } finally { if (btn) btn.disabled = false; }
  }
  // the school's "แบบประเมินคุณภาพงานวิจัยในชั้นเรียน" filled with one judge's ticks; everything on ONE A4 page (owner, 24 Dec 2026)
  function formSheet(term, w, s, qr) {
    const rub = term.rubric || [], max = maxOf(rub), it = s.items || {};
    const cols = [...new Set(rub.map((r) => Number(r.max)))].length === 1 && chips(rub[0] && rub[0].max) ? Array.from({ length: Number(rub[0].max) }, (_, i) => Number(rub[0].max) - i) : null;
    const lv = level(s.total, max), d = s.at ? new Date(s.at) : new Date();
    const th = (x) => d.toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', ...x });
    const dots = '<span class="rs-dots"></span>';
    const long = (s.note || '').length + (s.note || '').split('\n').length * 60 + (w.title || '').length > 700;   // a long note = slightly smaller type, still one page
    return `<div class="svq rsq${long ? ' rsq-sm' : ''}"><div class="rsq-qr">${qr || ''}<div>สแกนเปิดงานวิจัย</div></div>
      <div class="hd"><img src="img/school.png?v=20261224n" alt=""></div>
      <h2 style="text-align:center;margin-top:6px">แบบประเมินคุณภาพงานวิจัยในชั้นเรียน</h2>
      <p style="text-indent:2em;margin:4px 0">แบบประเมินฉบับนี้มีวัตถุประสงค์เพื่อประเมินความสมบูรณ์/ความถูกต้องของรายงานการวิจัยในชั้นเรียน</p>
      <p style="margin:2px 0"><b>ชื่อผู้วิจัย</b> ${esc(w.name || '')} &nbsp; <b>ปีการศึกษา</b> ${esc(String(term.term).split('/')[1] || '')} (ภาคเรียนที่ ${esc(term.term)})</p>
      <p style="margin:2px 0"><b>ชื่องานวิจัย</b> ${esc(w.title || '')}</p>
      <p style="margin:2px 0"><b>คำชี้แจง</b> โปรดทำเครื่องหมาย ✓ ลงในช่องที่ตรงกับลักษณะงานวิจัยที่ประเมิน</p>
      <table><colgroup><col style="width:7%"><col>${cols ? cols.map(() => '<col style="width:5.6%">').join('') : '<col style="width:16%">'}</colgroup><thead><tr><th rowspan="2" style="text-align:center">ข้อ</th><th rowspan="2" style="text-align:center">ลักษณะงานวิจัยที่ประเมิน</th>
        ${cols ? `<th colspan="${cols.length}" style="text-align:center">ผลการประเมิน</th></tr><tr>${cols.map((c) => `<th style="text-align:center">${c}</th>`).join('')}` : '<th style="width:12%;text-align:center">คะแนน</th></tr><tr><th style="text-align:center">(เต็ม)</th>'}</tr></thead><tbody>
      ${rub.map((r, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(r.label)}</td>${cols ? cols.map((c) => `<td style="text-align:center">${Number(it[r.id]) === c ? '✓' : ''}</td>`).join('') : `<td style="text-align:center">${fmt(it[r.id])} / ${fmt(r.max)}</td>`}</tr>`).join('')}
      ${cols ? `<tr><td colspan="2" style="text-align:center">รวม</td>${cols.map((c) => `<td style="text-align:center">${rub.filter((r) => Number(it[r.id]) === c).length * c || ''}</td>`).join('')}</tr>
        <tr><td colspan="2" style="text-align:center">คะแนนรวม</td><td colspan="${cols.length}" style="text-align:center"><b>${fmt(s.total)}</b></td></tr>` : `<tr><td colspan="2" style="text-align:center">คะแนนรวม</td><td style="text-align:center"><b>${fmt(s.total)} / ${max}</b></td></tr>`}</tbody></table>
      <div class="rsq-p2"><b>สรุปผลการประเมิน</b>
      <p style="text-indent:2em;margin:4px 0">คะแนนรวม <u>&nbsp;${fmt(s.total)} / ${max}&nbsp;</u> อยู่ในระดับคุณภาพ <u>&nbsp;${esc(lv ? lv.text : '—')}&nbsp;</u></p>
      <b>บันทึกเพิ่มเติม</b><p style="margin:4px 0;white-space:pre-wrap;min-height:1.6em">${s.note ? esc(s.note) : dots}</p>
      <div class="rsq-end"><div class="rsq-sign"><div class="ln">ลงชื่อ ......................................................</div><div>( ${esc(s.judge_name || Store.profile.name || '')} )</div><div>ผู้ประเมิน</div>
        <div>วันที่ ${th({ day: 'numeric' })} เดือน ${th({ month: 'long' })} พ.ศ. ${th({ year: 'numeric' }).replace(/\D/g, '')}</div></div>
      <div class="rsq-crit">เกณฑ์การพิจารณาระดับคุณภาพ
      <table><colgroup><col style="width:25%"><col></colgroup><thead><tr><th style="text-align:center">ระดับคุณภาพ</th><th style="text-align:center">คำอธิบาย</th></tr></thead><tbody>
        <tr><td>5 (ยอดเยี่ยม)</td><td>งานวิจัยได้คะแนนจากการประเมิน ตั้งแต่ร้อยละ 90 ขึ้นไป</td></tr>
        <tr><td>4 (ดีมาก)</td><td>งานวิจัยได้คะแนนจากการประเมิน ร้อยละ 80 – 89.99</td></tr>
        <tr><td>3 (ดี)</td><td>งานวิจัยได้คะแนนจากการประเมิน ร้อยละ 70 – 79.99</td></tr>
        <tr><td>2 (ปานกลาง)</td><td>งานวิจัยได้คะแนนจากการประเมิน ร้อยละ 50 – 69.99</td></tr>
        <tr><td>1 (กำลังพัฒนา)</td><td>งานวิจัยได้คะแนนจากการประเมิน ต่ำกว่าร้อยละ 50</td></tr></tbody></table></div></div></div></div>`;
  }
  async function scoreDialog(term, w) {
    const { data: old } = await Store.sb.from('rs_scores').select('items,note').eq('work_id', w.id).eq('judge_id', me()).maybeSingle();
    const items = (old && old.items) || {}, ro = !!term.published_at;
    const d = LP.reviewDialog({ files: w.file ? [w.file] : [] }, { bucket: BUCKET, label: 'งานวิจัย', wideRight: true, title: `ให้คะแนนงานวิจัย · ${w.name || ''}`, submitLabel: 'บันทึกคะแนน', cancelLabel: ro ? 'ปิด' : 'ยกเลิก',
      body: `<div><b>${esc(w.name || '')}</b><div class="muted small">ภาคเรียน ${esc(term.term)} · ${esc(w.dept || NODEPT)} · ${esc(w.rank || '')}</div><div>${esc(w.title || '')}</div></div><div class="lp-rv-list small">${fileLink(w.file)}</div>
        <div class="rs-qs">${term.rubric.map((r, i) => `<div class="rs-q"><div class="rs-ql">${i + 1}. ${esc(r.label)} <span class="muted small">(เต็ม ${fmt(r.max)})</span></div>
          ${chips(r.max) ? `<div class="rs-pts" role="radiogroup" aria-label="คะแนนข้อ ${i + 1}">${Array.from({ length: Number(r.max) }, (_, k) => Number(r.max) - k).map((c) =>
            `<label><input type="radio" name="i_${esc(r.id)}" value="${c}" ${Number(items[r.id]) === c ? 'checked' : ''} ${ro ? 'disabled' : 'required'}><span>${c}</span></label>`).join('')}</div>`
          : `<input class="input" type="number" inputmode="decimal" name="i_${esc(r.id)}" min="0" max="${Number(r.max)}" step="0.5" value="${items[r.id] != null ? esc(items[r.id]) : ''}" ${ro ? 'disabled' : 'required'} aria-label="คะแนนข้อ ${i + 1}" style="max-width:140px">`}</div>`).join('')}</div>
        <div class="rs-sum-bar">รวม <b id="rs-total">0 / ${maxOf(term.rubric)}</b> <span id="rs-lv" class="muted small"></span></div>
        <div class="field" style="margin-top:10px"><label>ข้อเสนอแนะถึงครู (ไม่บังคับ)</label><textarea class="input" name="note" rows="3" maxlength="1000" ${ro ? 'disabled' : ''}>${esc((old && old.note) || '')}</textarea></div>`,
      ...(ro ? {} : { onSubmit: async (v) => {
        const it = Object.fromEntries(term.rubric.map((r) => [r.id, v['i_' + r.id]]));
        const errs = scoreErrors(term.rubric, it); if (errs.length) throw new Error(errs[0]);
        await Store.rpc('rs_score_save', { p_work: w.id, p_items: Object.fromEntries(Object.entries(it).map(([k, x]) => [k, Number(x)])), p_note: v.note || '' });
        UI.toast('บันทึกคะแนนแล้ว', 'success'); check(term);
      } }) });   // the window opens its own file links
    const total = () => {
      const it = Object.fromEntries(term.rubric.map((r) => [r.id, d.form['i_' + r.id].value])), n = sumItems(term.rubric, it), done = term.rubric.filter((r) => it[r.id] !== '').length;
      $('#rs-total', d.form).textContent = `${n} / ${maxOf(term.rubric)}`;
      $('#rs-lv', d.form).textContent = done === term.rubric.length ? 'ระดับคุณภาพ ' + lvText(n, maxOf(term.rubric)) : `ตอบแล้ว ${done} / ${term.rubric.length} ข้อ`;
    };
    d.form.addEventListener('input', total); d.form.addEventListener('change', total); total();
  }

  /* ---------- สรุปผล ---------- */
  async function summary(term, q) {
    const all = (await Store.rpc('rs_overview', { p_term: term.term })) || [];
    const seesAll = Store.isAdmin('rs') || Store.isExec();
    const jds = [...new Map(all.filter((r) => r.judge_id).map((r) => [r.judge_id, r.judge || ''])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'th'));
    const jd = seesAll ? (jds.some(([id]) => id === q.get('judge')) ? q.get('judge') : '') : me();   // a judge = only the teachers they scored
    const jn = jd ? (jds.find(([id]) => id === jd) || [])[1] || Store.profile.name || '' : '';
    const rows = byJudge(all, jd);
    const dp = q.get('dept') || '';
    const shown = rows.filter((r) => !dp || (r.dept || NODEPT) === dp);
    const byDept = groupBy(rows, (r) => r.dept), byRank = groupBy(rows.filter((r) => r.status === 'sent'), (r) => r.rank || 'ไม่ระบุ');
    const n = (f) => rows.filter(f).length, max = maxOf(term.rubric);
    const card = (label, v, tone, ic) => `<div class="stat card"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${esc(label)}</div><div class="val">${v}</div></div>`;
    const grpTable = (title, list, col) => `<div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 8px">${title}</h4>
      <div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>${col}</th><th>ครู</th><th>ส่งแล้ว</th><th>ตรวจแล้ว</th><th>คะแนนเฉลี่ย</th></tr></thead><tbody>
      ${list.map((g) => `<tr><td>${esc(g.name)}</td><td>${g.all}</td><td>${g.sent}</td><td>${g.scored}</td><td>${fmt(g.avg)}</td></tr>`).join('') || `<tr><td colspan="5">${UI.empty('ไม่มีข้อมูล', 'inbox')}</td></tr>`}</tbody></table></div></div></div>`;
    out('summary', term, `<div class="toolbar">${seesAll ? `<div class="field"><label>ผู้ตรวจ</label><select class="input" id="rs-judge"><option value="">ทุกคน</option>${jds.map(([id, n2]) => `<option value="${esc(id)}" ${id === jd ? 'selected' : ''}>${esc(n2)} (${byJudge(all, id).length})</option>`).join('')}</select></div>` : ''}
        <div class="field">${seesAll ? '<label>&nbsp;</label>' : ''}<button class="btn primary" id="rs-person">${icon('table', 'i16')}สรุปรายบุคคล (รายข้อ)</button></div></div>
      ${jd ? `<div class="cards-row">${card('ครูที่ตรวจ', rows.length, 'green', 'circle-check')}${card('คะแนนเฉลี่ย', fmt(avg(rows.map((r) => r.avg))), 'blue', 'award')}</div>
      <div class="muted small" style="margin-top:8px">เฉพาะครูที่ ${esc(jn)} เป็นผู้ตรวจ</div>` : `<div class="cards-row">${card('ครูทั้งหมด', rows.length, '', 'users')}${card('ส่งแล้ว', n((r) => r.status === 'sent'), 'blue', 'send')}
        ${card('ตรวจแล้ว', n((r) => r.avg != null), 'green', 'circle-check')}${card('ยังไม่ส่ง', n((r) => r.status !== 'sent'), 'amber', 'hourglass')}</div>`}
      <div class="muted small" style="margin-top:8px">คะแนนเต็ม ${max} · กรรมการ 1 คนต่อ 1 เรื่อง · ${term.published_at ? `ประกาศผลแล้ว ${fmtDate(term.published_at, true)}` : 'ยังไม่ประกาศผล (ครูเห็นเฉพาะคะแนนรวมของตัวเอง)'}</div>
      ${grpTable('สรุปตามกลุ่มสาระ', byDept, 'กลุ่มสาระ')}${grpTable('สรุปตามวิทยฐานะ (เฉพาะงานที่ส่ง)', byRank, 'วิทยฐานะ')}
      <div class="card" style="margin-top:12px"><div class="card-body">
        <div class="toolbar"><div class="field"><label>กลุ่มสาระ</label><select class="input" id="rs-dept"><option value="">ทุกกลุ่มสาระ</option>${byDept.map((g) => `<option ${g.name === dp ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
          <div class="field"><label>&nbsp;</label><div class="row-acts"><button class="btn green" id="rs-xlsx">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button>
            <button class="btn blue" id="rs-print">${icon('printer', 'i16')}พิมพ์รายงาน</button></div></div></div>
        <div class="tbl-wrap"><table class="tbl" id="rs-sum"><thead><tr><th>ครู</th><th>กลุ่มสาระ</th><th>วิทยฐานะ</th><th>ชื่อเรื่อง</th><th>ผู้ตรวจ</th><th>คะแนน</th><th>ระดับคุณภาพ</th></tr></thead><tbody>
        ${shown.map((r) => `<tr><td>${esc(r.name || '')}</td><td>${esc(r.dept || NODEPT)}</td><td>${esc(r.rank || '—')}</td>
          <td>${r.status === 'sent' ? `${esc(r.title || '')}<div class="small">${fileLink(r.file)}</div>` : '<span class="badge b-neutral">ยังไม่ส่ง</span>'}</td>
          <td>${r.judge_id ? esc(r.judge || '') : r.status === 'sent' ? '<span class="badge b-warning">รอตรวจ</span>' : '—'}</td>
          <td><b>${fmt(r.avg)}</b></td><td>${esc(lvText(r.avg, max))}</td></tr>`).join('') || `<tr><td colspan="7">${UI.empty('ไม่มีรายชื่อ', 'users')}</td></tr>`}</tbody></table></div></div></div>`);
    openLinks($('#content'));
    const goto = () => { const j = $('#rs-judge'), d = $('#rs-dept').value; App.go('#/rs?' + new URLSearchParams({ tab: 'summary', term: term.term, ...(j && j.value ? { judge: j.value } : {}), ...(d ? { dept: d } : {}) })); };
    $('#rs-dept').addEventListener('change', goto);
    if ($('#rs-judge')) $('#rs-judge').addEventListener('change', () => { $('#rs-dept').value = ''; goto(); });
    $('#rs-xlsx').addEventListener('click', async () => {
      try {
        const XLSX = await UI.loadXlsx(), wb = XLSX.utils.book_new(), rub = term.rubric || [];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map((r) => {
          const o = { 'ครู': r.name, 'กลุ่มสาระ': r.dept || NODEPT, 'วิทยฐานะ': r.rank || '', 'ชื่อเรื่อง': r.title || '', 'สถานะ': r.status === 'sent' ? 'ส่งแล้ว' : 'ยังไม่ส่ง',
            'ผู้ตรวจ': r.judge || '', [`คะแนน (เต็ม ${max})`]: r.avg ?? '', 'ระดับคุณภาพ': r.avg == null ? '' : lvText(r.avg, max) };
          rub.forEach((x, i) => { o[`ข้อ ${i + 1} (เต็ม ${x.max})`] = avg((r.scores || []).map((s) => (s.items || {})[x.id])) ?? ''; });
          return o;
        })), 'รายบุคคล');
        const g = (list, col) => list.map((x) => ({ [col]: x.name, 'ครู': x.all, 'ส่งแล้ว': x.sent, 'ตรวจแล้ว': x.scored, 'คะแนนเฉลี่ย': x.avg ?? '' }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(g(byDept, 'กลุ่มสาระ')), 'กลุ่มสาระ');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(g(byRank, 'วิทยฐานะ')), 'วิทยฐานะ');
        XLSX.writeFile(wb, `วิจัยในชั้นเรียน_${term.term.replace('/', '-')}.xlsx`);
      } catch (err) { UI.toast(err.message, 'error'); }
    });
    $('#rs-person').addEventListener('click', () => {
      SUB.printSheet('', 'สรุปผลการตรวจงานวิจัยรายบุคคล', { label: 'กลุ่มสาระ', value: dp, html: (v) => personSheet(term, rows, v),
        options: [['', `ทุกกลุ่มสาระ (ตรวจแล้ว ${n((r) => r.avg != null)} คน)`], ...byDept.map((g) => [g.name, `${g.name} (${g.scored} คน)`])] });
    });
    $('#rs-print').addEventListener('click', () => SUB.printSheet(sheet(term, rows, byDept, dp, jn), 'วิจัยในชั้นเรียน'));
  }
  // the school's landscape form "สรุปผลการตรวจรายงานวิจัยในชั้นเรียนรายบุคคล" (owner, 24 Dec 2026): scored works only, one form per กลุ่มสาระ AND judge,
  // ผู้รายงาน = who scored them, head = ss_heads. Paged here (not by the browser), so print and the PDF button give the same pages
  const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
  const sd = (v) => { if (v.length < 2) return 0; const m = mean(v); return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)); };   // sample SD, like Excel STDEV
  function personPages(list) {
    const l = [...list], out = [];
    while (l.length > 22) out.push(l.splice(0, 22));
    if (l.length > 16) out.push(l.splice(0, l.length - 6));   // the signatures never stand on a page without names
    return [...out, l];
  }
  function personSheet(term, rows, dp) {
    const rub = term.rubric || [], max = maxOf(rub), f2 = (x) => (x == null ? '' : String(Math.round(x * 100) / 100));
    const done = rows.filter((r) => r.avg != null && r.scores && r.scores.length && (!dp || (r.dept || NODEPT) === dp));
    const items = (r) => rub.map((x) => Number((r.scores[0].items || {})[x.id]) || 0);
    const lv = (v) => { const l = level(v, max); return l ? l.name : ''; };
    const cells = (v, n, m, s) => `${v.map((x) => `<td>${f2(x)}</td>`).join('')}<td>${f2(n)}</td><td>${f2(m)}</td><td>${s.toFixed(2)}</td><td class="lv">${lv(n)}</td>`;
    const head = `<colgroup><col style="width:8mm"><col style="width:45mm">${rub.map(() => '<col>').join('')}<col style="width:11mm"><col style="width:10mm"><col style="width:11mm"><col style="width:20mm"></colgroup>
      <thead><tr><th rowspan="2">ที่</th><th rowspan="2">รายชื่อผู้ทำวิจัยในชั้นเรียน</th><th colspan="${rub.length}">คะแนนรายข้อ/รายบุคคล</th><th colspan="4">การแปลผล</th></tr>
      <tr>${rub.map((_, i) => `<th class="it">ข้อ${i + 1}</th>`).join('')}<th>N</th><th><span class="xb">X</span></th><th>SD</th><th>แปลผล</th></tr></thead>`;
    const sign = (name, role) => `<div><div>ลงชื่อ...................................................ผู้รายงาน</div><div>( ${name ? esc(name) : '.................................................'} )</div><div>${role}</div></div>`;
    const crit = `<table class="crit"><thead><tr><th style="width:38%">ระดับคุณภาพ</th><th>คำอธิบาย</th></tr></thead><tbody>${[['5 (ยอดเยี่ยม)', 'ตั้งแต่ร้อยละ 90 ขึ้นไป'], ['4 (ดีมาก)', 'ร้อยละ 80 – 89.99'], ['3 (ดี)', 'ร้อยละ 70 – 79.99'], ['2 (ปานกลาง)', 'ร้อยละ 50 – 69.99'], ['1 (กำลังพัฒนา)', 'ต่ำกว่าร้อยละ 50']]
      .map(([a, b]) => `<tr><td>${a}</td><td>งานวิจัยได้คะแนนจากการประเมิน ${b}</td></tr>`).join('')}</tbody></table>`;
    const sets = new Map();   // each judge reports only the teachers they scored
    done.forEach((r) => { const k = (r.dept || NODEPT) + '|' + r.judge_id; sets.set(k, [...(sets.get(k) || []), r]); });
    return [...sets.values()].map((list) => {
      const g = list[0].dept || NODEPT, pages = personPages(list), all = list.map(items);
      let no = 0;
      const last = pages[pages.length - 1].length > 8;   // no room under the signatures: the criteria take their own page, as in the school's file
      return pages.map((p, k) => {
        const end = k === pages.length - 1;
        return `<div class="rsi" data-pdf-page>${k ? '' : `<div class="ti">สรุปผลการตรวจรายงานวิจัยในชั้นเรียนรายบุคคล<br>ปีการศึกษา ${esc(String(term.term).split('/')[1] || '')} (ภาคเรียนที่ ${esc(term.term)})<br>กลุ่มสาระการเรียนรู้ ${esc(g)} จำนวน ${list.length} คน</div>`}
        <table>${head}<tbody>${p.map((r) => { const v = items(r); return `<tr><td>${++no}</td><td class="nm">${esc(r.name || '')}</td>${cells(v, r.avg, mean(v), sd(v))}</tr>`; }).join('')}
        ${end ? `<tr class="sum"><td colspan="2">รวม</td>${cells(rub.map((_, i) => mean(all.map((v) => v[i]))), mean(list.map((r) => Number(r.avg))), mean(all.flat()), sd(all.flat()))}</tr>` : ''}</tbody></table>
        ${end ? `<div class="sg">${sign(list[0].judge, 'งานวิจัยในชั้นเรียนกลุ่มสาระการเรียนรู้' + esc(g))}${sign(list[0].head, 'หัวหน้ากลุ่มสาระการเรียนรู้' + esc(g))}</div>${last ? '' : crit}` : ''}</div>`;
      }).join('') + (last ? `<div class="rsi" data-pdf-page>${crit}</div>` : '');
    }).join('');
  }
  // A4 report for the school, drawn from the rows each time
  function sheet(term, rows, byDept, dp, jn) {
    const list = rows.filter((r) => r.status === 'sent' && (!dp || (r.dept || NODEPT) === dp)), max = maxOf(term.rubric);
    const ln = '<div class="ln">ลงชื่อ ......................................................</div><div>(......................................................)</div>';
    return `<div class="svq"><div class="hd"><img src="img/school.png?v=20261224n" alt=""><div><h2>สรุปผลการประเมินงานวิจัยในชั้นเรียน ภาคเรียนที่ ${esc(term.term)}</h2><div>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม${dp ? ' · กลุ่มสาระ' + esc(dp) : ''}${jn ? ' · ผู้ตรวจ ' + esc(jn) : ''}</div></div></div>
      <b>1. สรุปตามกลุ่มสาระ</b><table><thead><tr><th>กลุ่มสาระ</th><th style="width:12%">ครู</th><th style="width:12%">ส่งแล้ว</th><th style="width:12%">ตรวจแล้ว</th><th style="width:16%">คะแนนเฉลี่ย</th></tr></thead><tbody>
      ${byDept.filter((g) => !dp || g.name === dp).map((g) => `<tr><td>${esc(g.name)}</td><td>${g.all}</td><td>${g.sent}</td><td>${g.scored}</td><td>${fmt(g.avg)}</td></tr>`).join('')}</tbody></table>
      <b>2. ผลการประเมินรายบุคคล (คะแนนเต็ม ${max})</b><table><thead><tr><th style="width:6%">ที่</th><th style="width:24%">ชื่อ-นามสกุล</th><th>ชื่อเรื่อง</th><th style="width:14%">วิทยฐานะ</th><th style="width:9%">คะแนน</th><th style="width:13%">ระดับคุณภาพ</th></tr></thead><tbody>
      ${list.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name || '')}<div style="font-size:11px">${esc(r.dept || '')}</div></td><td>${esc(r.title || '')}</td><td>${esc(r.rank || '')}</td><td>${fmt(r.avg)}</td><td>${esc(lvText(r.avg, max))}</td></tr>`).join('') || '<tr><td colspan="6">ไม่มีงานที่ส่ง</td></tr>'}</tbody></table>
      <div class="signs"><div>${ln}<div>${jn ? 'ผู้ประเมิน' : 'ประธานกรรมการ'}</div></div><div>${ln}<div>รองผู้อำนวยการกลุ่มบริหารวิชาการ</div></div></div></div>`;
  }

  /* ---------- ตั้งค่า (ผู้ดูแล) ---------- */
  async function settingsPage(term) {
    const [people, staff] = await Promise.all([Store.rpc('ss_people'), Store.rpc('sv_staff_list')]);
    const name = new Map((staff || []).map((s) => [s.id, s.name || s.email]));
    const depts = [...new Set([...DEPTS, ...(people || []).map((p) => p.dept).filter(Boolean)])];
    const rubric = (term && term.rubric) || [];
    const itemRow = (r, i) => `<tr><td>${i + 1}</td><td><input class="input" name="label" maxlength="300" value="${esc(r.label || '')}" aria-label="รายการประเมินข้อ ${i + 1}"></td>
      <td><input class="input" name="max" type="number" min="0.5" max="100" step="0.5" value="${esc(r.max ?? '')}" aria-label="คะแนนเต็มข้อ ${i + 1}"><input type="hidden" name="id" value="${esc(r.id || '')}"></td>
      <td><button type="button" class="icon-btn" data-rm-item aria-label="ลบข้อ ${i + 1}">${icon('trash-2', 'i16')}</button></td></tr>`;
    out('settings', term, `<div class="card"><div class="card-body"><h4 style="margin:0 0 8px">ภาคเรียน</h4>
        <div class="toolbar"><div class="field"><label>เลือกภาคเรียนที่ตั้งค่า</label><select class="input" id="rs-st-term">${terms.map((t) => `<option ${term && t.term === term.term ? 'selected' : ''}>${esc(t.term)}</option>`).join('')}</select></div>
          <form id="rs-add-term" class="toolbar" style="margin:0"><div class="field"><label>เพิ่มภาคเรียนใหม่</label><input class="input" name="term" required pattern="[12]/25[0-9]{2}" placeholder="1/2570"></div>
            <div class="field"><label>&nbsp;</label><button class="btn blue" type="submit">${icon('plus', 'i16')}เพิ่มภาคเรียน</button></div></form></div>
        ${term ? `<form id="rs-term-set" class="toolbar"><label class="lp-remind"><input type="checkbox" name="open" ${term.open ? 'checked' : ''}> เปิดรับงานวิจัย</label>
          <div class="field"><label>กำหนดส่ง</label><input class="input" type="date" name="due" value="${esc(term.due || '')}"></div>
          <label class="lp-remind"><input type="checkbox" name="published" ${term.published_at ? 'checked' : ''}> ประกาศผล (ครูเห็นคะแนนรายข้อและข้อเสนอแนะของตัวเอง กรรมการแก้คะแนนไม่ได้)</label>
          <div class="field"><label>&nbsp;</label><button class="btn primary" type="submit">${icon('save', 'i16')}บันทึก</button></div></form>` : ''}</div></div>
      ${term ? `<div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 4px">แบบฟอร์มให้ครูดาวน์โหลด (PDF / Word)</h4>
        <ul class="lp-files" id="rs-forms">${(term.forms || []).map((f) => `<li>${fileLink(f)}<button type="button" class="icon-btn" data-rm-form="${esc(f.path)}" aria-label="ลบ ${esc(f.name)}">${icon('trash-2', 'i16')}</button></li>`).join('') || '<li class="muted small">ยังไม่มี</li>'}</ul>
        <label class="btn secondary" style="margin-top:8px">${icon('file-plus', 'i16')}เพิ่มแบบฟอร์ม<input type="file" id="rs-form-add" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden></label>
        <form id="rs-cover" class="toolbar" style="margin:12px 0 0"><div class="field" style="flex:1 1 260px"><label>ลิงก์สร้างหน้าปก (Canva)</label><input class="input" type="url" name="cover" maxlength="500" placeholder="https://canva.link/…" value="${esc(term.cover_url || '')}"></div>
          <div class="field"><label>&nbsp;</label><button class="btn primary" type="submit">${icon('save', 'i16')}บันทึกลิงก์</button></div></form></div></div>
      <div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 4px">ข้อประเมิน · คะแนนเต็มรวม <span id="rs-max">${maxOf(rubric)}</span></h4>
        <div class="muted small" style="margin-bottom:8px">แก้ได้จนกว่ากรรมการจะเริ่มให้คะแนนในภาคเรียนนี้ · ภาคเรียนใหม่คัดลอกข้อประเมินจากภาคล่าสุด</div>
        <form id="rs-rubric"><div class="tbl-wrap"><table class="tbl rs-rub" data-no-page><thead><tr><th>ข้อ</th><th>รายการประเมิน</th><th>คะแนนเต็ม</th><th></th></tr></thead><tbody id="rs-items">${rubric.map(itemRow).join('')}</tbody></table></div>
          <div class="row-acts" style="margin-top:8px"><button type="button" class="btn secondary" id="rs-add-item">${icon('plus', 'i16')}เพิ่มข้อ</button><button type="submit" class="btn primary">${icon('save', 'i16')}บันทึกข้อประเมิน</button></div></form></div></div>` : ''}
      <div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 4px">กรรมการตรวจงานวิจัยของแต่ละกลุ่มสาระ</h4>
        <div class="notice info">${icon('info', 'i16')}<div>กรรมการตรวจงานของครูในกลุ่มสาระที่ได้รับมอบหมาย (ไม่ตรวจงานของตัวเอง) · กลุ่มที่ยังไม่มีกรรมการ งานไปหาผู้ดูแลเว็บ</div></div>
        <div class="tbl-wrap"><table class="tbl" id="rs-jd" data-no-page><thead><tr><th>กลุ่มสาระ</th><th>กรรมการ</th><th>เพิ่มกรรมการ</th></tr></thead><tbody>
        ${depts.map((d) => { const js = judges.filter((j) => j.dept === d);
          return `<tr><td><b>${esc(d)}</b></td><td>${js.map((j) => `<span class="chip">${esc(name.get(j.user_id) || 'บัญชีที่ถูกลบ')}<button type="button" class="icon-btn" data-rm="${esc(j.user_id)}" data-d="${esc(d)}" aria-label="เอาออก">${icon('x', 'i16')}</button></span>`).join(' ') || '<span class="badge b-warning">ยังไม่มีกรรมการ</span>'}</td>
            <td><div class="find-sel"><select class="input" data-add="${esc(d)}" aria-label="เพิ่มกรรมการ ${esc(d)}"><option value="">+ เลือกครู</option>${(staff || []).filter((s) => !js.some((j) => j.user_id === s.id)).map((s) => `<option value="${esc(s.id)}">${esc(s.name || s.email)}${(people || []).find((p) => p.id === s.id && p.dept === d) ? ' ★' : ''}</option>`).join('')}</select></div></td></tr>`; }).join('')}
        </tbody></table></div><div class="muted small">★ = ครูในกลุ่มสาระนั้น</div></div></div>`);
    openLinks($('#content'));
    const reload = (t) => page(new URLSearchParams({ tab: 'settings', term: t || (term && term.term) || '' }));
    const run = async (fn, msg, t) => { try { await fn(); UI.toast(msg, 'success'); reload(t); } catch (err) { UI.toast(err.message, 'error'); } };
    $('#rs-st-term').addEventListener('change', (e) => reload(e.target.value));
    $('#rs-add-term').addEventListener('submit', (e) => { e.preventDefault(); const v = e.target.term.value.trim(); run(() => Store.rpc('rs_term_save', { p: { term: v } }), 'เพิ่มภาคเรียนแล้ว', v); });
    if (!term) return;
    $('#rs-term-set').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      if (f.published.checked && !term.published_at && !(await UI.confirm(`ประกาศผลภาคเรียน ${term.term}? ครูที่ส่งงานจะเห็นคะแนนรายข้อ ข้อเสนอแนะ และได้รับแจ้งเตือน กรรมการแก้คะแนนไม่ได้`, { title: 'ประกาศผล', ok: 'ประกาศผล' }))) return;
      run(() => Store.rpc('rs_term_save', { p: { term: term.term, open: f.open.checked, due: f.due.value, published: f.published.checked } }), 'บันทึกแล้ว');
    });
    const items = $('#rs-items');
    const recount = () => { $('#rs-max').textContent = [...items.querySelectorAll('[name=max]')].reduce((a, x) => a + (Number(x.value) || 0), 0); items.querySelectorAll('tr').forEach((tr, i) => { tr.cells[0].textContent = i + 1; }); };
    $('#rs-add-item').addEventListener('click', () => { items.insertAdjacentHTML('beforeend', itemRow({}, items.rows.length)); UI.refreshIcons(); recount(); items.lastElementChild.querySelector('[name=label]').focus(); });
    items.addEventListener('click', (e) => { if (e.target.closest('[data-rm-item]')) { e.target.closest('tr').remove(); recount(); } });
    items.addEventListener('input', recount);
    $('#rs-rubric').addEventListener('submit', (e) => {
      e.preventDefault();
      const used = new Set([...items.querySelectorAll('[name=id]')].map((x) => x.value).filter(Boolean));
      let k = 1; const nextId = () => { while (used.has('i' + k)) k++; used.add('i' + k); return 'i' + k; };
      const rub = [...items.rows].map((tr) => ({ id: tr.querySelector('[name=id]').value || nextId(), label: tr.querySelector('[name=label]').value.trim(), max: tr.querySelector('[name=max]').value }))
        .filter((r) => r.label || r.max);
      if (!rub.length) return UI.toast('เพิ่มข้อประเมินอย่างน้อย 1 ข้อ', 'error');
      run(() => Store.rpc('rs_term_save', { p: { term: term.term, rubric: rub } }), 'บันทึกข้อประเมินแล้ว');
    });
    $('#rs-cover').addEventListener('submit', (e) => { e.preventDefault(); run(() => Store.rpc('rs_term_save', { p: { term: term.term, cover_url: e.target.cover.value.trim() } }), 'บันทึกลิงก์หน้าปกแล้ว'); });
    $('#rs-form-add').addEventListener('change', async (e) => {
      const file = e.target.files[0]; e.target.value = ''; if (!file) return;
      const ext = (file.name.match(/\.(pdf|docx|doc)$/i) || [])[1];
      if (!ext) return UI.toast('รับเฉพาะไฟล์ PDF หรือ Word', 'error');
      if (file.size > 10 * 1048576) return UI.toast('ไฟล์ใหญ่เกิน 10 MB', 'error');
      const path = `forms/${rand()}.${ext.toLowerCase()}`;
      const { error } = await Store.sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) return UI.toast('อัปโหลดไม่สำเร็จ: ' + error.message, 'error');
      run(() => Store.rpc('rs_term_save', { p: { term: term.term, forms: [...(term.forms || []), { path, name: file.name.slice(0, 200), size: file.size }] } }), 'เพิ่มแบบฟอร์มแล้ว');
    });
    $('#rs-forms').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rm-form]'); if (!b) return;
      if (!(await UI.confirm('เอาแบบฟอร์มนี้ออก?', { title: 'แบบฟอร์ม', tone: 'danger', ok: 'เอาออก' }))) return;
      run(async () => { await Store.rpc('rs_term_save', { p: { term: term.term, forms: (term.forms || []).filter((f) => f.path !== b.dataset.rmForm) } }); if (b.dataset.rmForm.startsWith('forms/') && !terms.some((t) => t.term !== term.term && (t.forms || []).some((f) => f.path === b.dataset.rmForm))) await Store.sb.storage.from(BUCKET).remove([b.dataset.rmForm]); }, 'เอาแบบฟอร์มออกแล้ว');
    });
    const t = $('#rs-jd');
    t.addEventListener('change', (e) => { const s = e.target.closest('[data-add]'); if (s && s.value) run(() => Store.rpc('rs_judge_set', { p_dept: s.dataset.add, p_user: s.value, p_on: true }), 'เพิ่มกรรมการแล้ว'); });
    t.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      if (!(await UI.confirm(`เอา ${name.get(b.dataset.rm) || ''} ออกจากกรรมการกลุ่ม ${b.dataset.d}?`, { title: 'กรรมการตรวจงานวิจัย', tone: 'danger', ok: 'เอาออก' }))) return;
      run(() => Store.rpc('rs_judge_set', { p_dept: b.dataset.d, p_user: b.dataset.rm, p_on: false }), 'เอาออกแล้ว');
    });
  }

  window.RS = { page, _test: { byJudge, coverHtml, fileLink, maxOf, scoreErrors, sumItems, avg, groupBy, sheet, level, formSheet, personSheet, personPages, sd } };
})();
