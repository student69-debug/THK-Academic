/* TK-Academic: นิเทศภายใน (named นิเทศการจัดการเรียนรู้ until 31 Dec 2026; owner, 25 Dec 2026), round 1 + 2 (requests and appointments): the teacher's documents, direct supervision on the school's 20-item form,
   one photo, PDF, 2 of 3 levels per term. A level supervised several times = the average of that level first, then the average of the levels (owner chose ก).
   Everything goes through the ns_* functions: rights, level and scores are decided in the database; the averages over several visits are computed here. */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const BUCKET = 'supervision', MAX_MB = 25;
  const SIDES = [
    ['s1', 'ด้าน 1 สภาพทั่วไป บุคลิกภาพ และการจัดการชั้นเรียน', ['การตรงต่อเวลา (เข้า/ออก ห้องสอน)', 'การแต่งกายเหมาะสมกับความเป็นครู', 'น้ำเสียงและภาษาที่ใช้ในการสอน', 'บรรยากาศในการเรียนรู้ระหว่างผู้สอนกับผู้เรียน', 'มีการจัดการชั้นเรียนให้มีความสะอาดและเรียบร้อย', 'ห้องเรียนมีความปลอดภัย']],
    ['s2', 'ด้าน 2 การจัดการเรียนการสอน', ['เนื้อหาสอดคล้องกับจุดประสงค์การเรียนรู้', 'เนื้อหาตรงตามแผนการเรียนรู้', 'มีกิจกรรมการเรียนรู้ตรงตามแผนการเรียนรู้', 'เทคนิควิธีสอนที่น่าสนใจ', 'ผู้เรียนมีส่วนร่วมในกิจกรรมการเรียนรู้']],
    ['s3', 'ด้าน 3 สื่อประกอบการเรียนการสอน', ['ประเภทของสื่อมีความหลากหลาย สื่อจริง, สื่อนำเสนอ, รวมถึงมีการใช้หนังสือหรือเอกสารประกอบการเรียนการสอน', 'สื่อมีความน่าสนใจ หลากหลายช่องทางการใช้งาน', 'ใช้เทคโนโลยีที่ทันสมัย', 'มีกิจกรรมส่งเสริมการเรียนได้ทุกที่ทุกเวลา (Anywhere Anytime)']],
    ['s4', 'ด้าน 4 การวัดและประเมินผลการเรียนรู้', ['มีเครื่องมือวัดที่สอดคล้องกับวัตถุประสงค์', 'มีเครื่องมือวัดที่หลากหลาย', 'การวัดและประเมินผลตามสภาพจริง', 'แจ้งคะแนนให้นักเรียน/ผู้เรียน หลังการวัดผล', 'ดำเนินการตามนโยบายประกันคะแนนระหว่างเรียน']]];
  let k0 = 0; const ITEMS = SIDES.flatMap(([s, , l]) => l.map((label) => ({ id: 'q' + (++k0), n: k0, s, label })));
  const LEVEL = { exec: 'ผู้บริหาร', head: 'หัวหน้ากลุ่มสาระ', peer: 'เพื่อนครู' }, LV = Object.keys(LEVEL);
  const PTS = [[5, 'ดีมาก'], [4, 'ดี'], [3, 'พอใช้'], [2, 'น้อย'], [1, 'ควรปรับปรุง']], DAY = ['', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.'];
  const RANKS = ['ครูผู้ช่วย', 'ชำนาญการ', 'ชำนาญการพิเศษ', 'เชี่ยวชาญ', 'เชี่ยวชาญพิเศษ'];
  // สรุปผล from the total of 100. 80 up = ดีมาก as in the 2/2568 summary; the lower limits are not from a school document yet
  const GRADES = [[80, 'ดีมาก'], [70, 'ดี'], [60, 'พอใช้'], [50, 'น้อย'], [-1, 'ควรปรับปรุง']];
  const EXT = { pdf: 'application/pdf', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
  let H = null;   // ns_home of the term on screen

  /* ---------- pure helpers (tests) ---------- */
  const r2 = (n) => Math.round(n * 100) / 100;
  const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
  const gradeOf = (t) => (t == null ? '—' : GRADES.find(([m]) => t >= m)[1]);
  const num2 = (n) => (n == null ? '—' : n.toFixed(2));
  // confirmed visits of ONE teacher in one term
  function sumUp(visits) {
    const lv = Object.fromEntries(LV.map((k) => { const l = visits.filter((v) => v.level === k && v.total != null).map((v) => v.total); return [k, { n: l.length, avg: mean(l) }]; }));
    const has = LV.filter((k) => lv[k].n), avg = mean(has.map((k) => lv[k].avg));
    return { lv, done: has.length, avg: avg == null ? null : r2(avg), pass: has.length >= 2 };
  }
  const sideSum = (items, s) => ITEMS.filter((i) => i.s === s).reduce((a, i) => a + (Number(items[i.id]) || 0), 0);
  const totalOf = (items) => SIDES.reduce((a, [s]) => a + sideSum(items, s), 0);
  const missing = (v) => {   // what stops ยืนยันผล, in the words of the form
    const l = ITEMS.filter((i) => !v.items[i.id]).map((i) => i.n), o = [];
    if (!v.course) o.push('รายวิชา'); if (!v.grade || !v.room) o.push('ชั้น / ห้อง'); if (!v.day) o.push('วันที่'); if (!v.starts || !v.ends || v.ends <= v.starts) o.push('เวลาเริ่มและสิ้นสุด');
    if (l.length) o.push(l.length > 6 ? `คะแนนอีก ${l.length} ข้อ` : 'คะแนนข้อ ' + l.join(', '));
    return o;
  };

  /* ---------- page ---------- */
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);   // Bangkok
  const rand = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const hm = (t) => String(t || '').slice(0, 5);
  const longDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const card = (h, x = '') => `<div class="card" style="margin-top:12px" ${x}><div class="card-body">${h}</div></div>`;
  const err = (e) => UI.toast(e.message || String(e), 'error');
  const admin = () => Store.isAdmin('ns'), reader = () => admin() || Store.isExec() || !!(H && H.me.heads.length), teacher = () => !Store.isExec();
  const url = (o) => '#/ns?' + new URLSearchParams({ ...(H ? { term: H.term } : {}), ...o });
  const lvBadge = (k) => `<span class="badge ${{ exec: 'b-info', head: 'b-warning', peer: 'b-neutral' }[k]}">${LEVEL[k]}</span>`;
  // beside a TEACHER's name the badge must say that it is the supervisor's role, not the teacher's (owner, 25 Dec 2026)
  const asBadge = (k) => lvBadge(k).replace('>' + LEVEL[k], '>นิเทศในฐานะ' + LEVEL[k]);
  const passBadge = (s) => `<span class="badge ${s.pass ? 'b-success' : 'b-neutral'}">${s.done}/3 ระดับ · ${s.pass ? 'ผ่านเงื่อนไข' : 'ยังไม่ผ่าน'}</span>`;
  const bar = (cur) => `<div class="tabs">${[].concat(teacher() ? [['mine', 'ผลและเอกสารของฉัน']] : [], [['visit', 'นิเทศครู'], ['plan', 'คำขอและนัดหมาย']], reader() ? [['status', 'ติดตามการนิเทศ'], ['report', 'สรุปและรายงาน']] : [], admin() ? [['settings', 'ตั้งค่า']] : [])
    .map(([k, l]) => `<a href="${esc(url({ tab: k }))}" class="${k === cur ? 'on' : ''}">${l}</a>`).join('')}${CL.tab('#/ns?tab=history', cur === 'history')}</div>`;
  function out(cur, html, one) {   // one = a single form / result: no term picker
    const sel = !one && H && H.rounds.length > 1 && ['mine', 'visit', 'plan', 'status', 'report'].includes(cur) ? `<div class="toolbar"><div class="field"><label for="ns-term">ภาคเรียน</label><select class="input" id="ns-term">${H.rounds.map((r) => `<option ${r.term === H.term ? 'selected' : ''}>${esc(r.term)}</option>`).join('')}</select></div></div>` : '';
    App.setPage('นิเทศภายใน', `${bar(cur)}<div style="margin-top:12px">${sel}${html}</div>`);
    if ($('#ns-term')) $('#ns-term').addEventListener('change', (e) => App.go('#/ns?' + new URLSearchParams({ tab: cur, term: e.target.value })));
  }
  const roundLine = () => { const r = H.rounds.find((x) => x.term === H.term) || {}; return H.on ? `<div class="muted small">ภาคเรียน ${esc(H.term)} · เปิดระบบอยู่${r.ends ? ' ถึง ' + fmtDate(r.ends) : ''}</div>` : `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>รอบการนิเทศภาคเรียน ${esc(H.term)} ${r.open && r.starts && r.starts > today() ? 'เริ่ม ' + fmtDate(r.starts) : 'ปิดอยู่'} · แนบไฟล์ ส่งคำขอ และให้คะแนนได้เมื่อเปิดรอบ${admin() ? ` · <a href="${esc(url({ tab: 'settings' }))}">เปิดรอบ</a>` : ''}</div></div>`; };

  // the buttons stay on screen while the round is closed (hidden ones looked like a missing function); pressing one says why
  const isOn = () => H.on || (UI.toast(`รอบการนิเทศภาคเรียน ${H.term} ยังไม่เปิด ${admin() ? 'เปิดได้ที่แท็บ ตั้งค่า' : 'รอหัวหน้างานนิเทศเปิดรอบ'}`, 'warn'), false);

  async function page(q) {
    let tab = q.get('tab') || (Store.isExec() ? 'visit' : 'mine');
    if (tab === 'history') return out('history', CL.html('ns'));
    out(tab, card('กำลังโหลด…'));
    try {
      if (live) { const v = live; live = null; if (v.dirty) await save(v); }   // left the form inside the 3 seconds
      await saving; H = await Store.rpc('ns_home', { p_term: q.get('term') || null });
      if (q.get('v')) return await openVisit(q.get('v'));
      if (q.get('new')) return await newVisit(q.get('new'), q.get('rq'));
      if (tab === 'settings' && admin()) return settings();
      if (tab === 'plan') return await planTab(q);
      if (tab === 'report' && reader()) return await NSR.tab(q, KIT);
      if (tab === 'status' && reader()) return await status(q);
      if (tab === 'mine' && teacher()) return mine();
      visitTab(q);
    } catch (e) { out(tab, card(UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert'))); }
  }

  // what js/coachreport.js uses of this file
  const KIT = { H: () => H, out, url, card, sumUp, gradeOf, num2, LEVEL, LV, SIDES, get RS() { return RS; }, today, roundLine: () => roundLine(), whole: () => admin() || Store.isExec() };

  /* ---------- files ---------- */
  const signed = async (path) => { const u = (await Store.signedUrls(BUCKET, [path])).get(path); if (!u) throw new Error('เปิดไฟล์ไม่สำเร็จ'); return u; };
  function bindFiles(root) {
    $$('[data-f]', root).forEach((a) => a.addEventListener('click', async (e) => {
      e.preventDefault(); const w = window.open('', '_blank');   // inside the click, so pop-up blockers allow it
      if (w) { w.opener = null; w.document.write('<p style="font-family:sans-serif">กำลังเปิดไฟล์…</p>'); }
      try { const u = await signed(a.dataset.f); if (w) w.location.href = u; else location.href = u; } catch (x) { if (w) w.close(); err(x); }
    }));
  }
  const size = (b) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b ? Math.ceil(b / 1e3) + ' KB' : '');
  const docLink = (d) => (d.file ? `<a href="#" data-f="${esc(d.file.path)}">${icon('file-text', 'i16')} ${esc(d.file.name)}</a> <span class="muted small">${size(d.file.size)}</span>` : /^https:\/\//.test(d.link || '') ? `<a href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'i16')} ${esc(d.link.replace(/^https:\/\//, '').slice(0, 60))}</a>` : '');
  const KIND = { plan: 'แผนการจัดการเรียนรู้', media: 'สื่อประกอบการสอน' };
  const docList = (docs, del, add) => ['plan', 'media'].map((k) => { const l = docs.filter((d) => d.kind === k); return `<div style="margin-top:10px"><div class="lp-head"><div><b>${KIND[k]}</b> <span class="muted small">(${l.length})</span></div>${add ? `<button type="button" class="btn ${k === 'plan' ? 'primary' : 'blue'}" data-add="${k}">${icon(k === 'plan' ? 'file-up' : 'presentation', 'i16')}${k === 'plan' ? 'แนบแผน' : 'แนบสื่อ'} (ไฟล์ / ลิงก์)</button>` : ''}</div>
    ${l.length ? `<ul class="ns-docs">${l.map((d) => `<li><div>${docLink(d)}<div class="muted small">${esc([d.code, d.course].filter(Boolean).join(' '))}</div></div>${del ? `<button type="button" class="icon-btn" data-del="${esc(d.id)}" aria-label="ลบ ${esc(d.file ? d.file.name : d.link)}">${icon('trash-2', 'i16')}</button>` : ''}</li>`).join('')}</ul>` : '<div class="muted small">ไม่มีไฟล์แนบ</div>'}</div>`; }).join('');

  /* ---------- ผลและเอกสารของฉัน ---------- */
  const levelBoxes = (s) => `<div class="ns-lv">${LV.map((k) => `<div class="${s.lv[k].n ? 'on' : ''}"><span>${LEVEL[k]}</span><b>${s.lv[k].n ? num2(s.lv[k].avg) : '—'}</b><small>${s.lv[k].n ? (s.lv[k].n > 1 ? `เฉลี่ยจาก ${s.lv[k].n} ครั้ง` : '1 ครั้ง') : 'ยังไม่ได้รับการนิเทศ'}</small></div>`).join('')}<div class="sum"><span>คะแนนเฉลี่ย</span><b>${num2(s.avg)}</b><small>${s.avg == null ? 'ยังไม่มีผล' : gradeOf(s.avg)}</small></div></div>`;
  const visitItem = (v, who) => `<div class="rs-item"><div class="rs-main"><b>${esc(who === 'by' ? v.by_name : v.name)}</b> ${who === 'by' ? lvBadge(v.level) : asBadge(v.level)}<div class="small">${esc([v.code, v.course].filter(Boolean).join(' ') || 'ยังไม่ได้เลือกวิชา')}${v.grade ? ` · ม.${v.grade}/${v.room}` : ''}</div><div class="muted small">${v.day ? fmtDate(v.day) + (v.starts ? ` ${hm(v.starts)}–${hm(v.ends)} น.` : '') : 'ยังไม่ระบุวันที่'}</div></div>
    <div class="rs-act">${v.status === 'draft' ? '<span class="badge b-warning">ร่าง</span>' : `<b>${v.total}/100</b><span class="badge b-success">${gradeOf(v.total)}</span>`}<a class="btn ${v.status === 'draft' ? 'primary' : 'secondary'}" href="${esc(url({ v: v.id }))}">${v.status === 'draft' ? 'ทำต่อ' : 'ดูผล / PDF'}</a></div></div>`;
  function mine() {
    const s = sumUp(H.got);
    out('mine', `${roundLine()}
      ${card(`<div class="lp-head"><h3 style="margin:0">ผลการนิเทศของฉัน ภาคเรียน ${esc(H.term)}</h3>${passBadge(s)}</div>
        <div class="muted small">ต้องได้รับการนิเทศอย่างน้อย 2 ใน 3 ระดับ · ระดับที่ยังไม่ได้รับไม่นำมาคิดเป็น 0</div>${levelBoxes(s)}
        <div class="rs-list" style="margin-top:12px">${H.got.map((v) => visitItem(v, 'by')).join('') || '<div class="muted small">ยังไม่มีผลที่ยืนยันแล้ว</div>'}</div><div class="fu-acts">${H.on && !s.pass ? `<a class="btn blue" href="${esc(url({ tab: 'plan' }))}">${icon('calendar-plus', 'i16')}ขอรับการนิเทศ</a>` : ''}${s.done ? `<button type="button" class="btn secondary" id="ns-own">${icon('printer', 'i16')}สรุปผลของฉัน (A4)</button>` : ''}</div>`)}
      ${card(`<div class="lp-head"><h3 style="margin:0">เอกสารประกอบการนิเทศ</h3></div><div class="muted small">ผู้นิเทศเปิดดูได้ก่อนเข้านิเทศ · ไฟล์ละไม่เกิน ${MAX_MB} MB หรือวางลิงก์แทน</div>
        ${docList(H.docs, H.on, true)}`)}`);
    const c = $('#content') || document; bindFiles(c);
    if ($('#ns-own')) $('#ns-own').addEventListener('click', () => NSR.printOne(KIT, H.term, { id: Store.profile.id, name: Store.profile.name, dept: H.me.dept || '' }, H.got));
    $$('[data-add]', c).forEach((b) => b.addEventListener('click', () => { if (isOn()) docDialog(b.dataset.add).catch(err); }));
    $$('[data-del]', c).forEach((b) => b.addEventListener('click', async () => {
      if (!(await UI.confirm('ลบเอกสารนี้? ผู้นิเทศจะเปิดดูไม่ได้อีก', { title: 'ลบเอกสาร', tone: 'danger', ok: 'ลบ' }))) return;
      try { const r = await Store.rpc('ns_doc_delete', { p_id: b.dataset.del }); if (r.path) await Store.sb.storage.from(BUCKET).remove([r.path]); H.docs = H.docs.filter((d) => d.id !== b.dataset.del); UI.toast('ลบแล้ว', 'success'); mine(); } catch (e) { err(e); }
    }));
  }
  const coursePick = (list, id) => `<div class="field"><label for="${id}">เลือกรายวิชา</label><div class="find-sel"><select class="input" id="${id}" data-find="พิมพ์รหัสหรือชื่อวิชา"><option value="">+ เลือกจากรายการ หรือพิมพ์เองด้านล่าง</option>${list.map((c, i) => `<option value="${i}">${c.own ? '★ ' : ''}${esc([c.code || 'ไม่มีรหัส', c.name].join(' · '))}</option>`).join('')}</select></div></div>`;
  async function docDialog(kind) {
    const info = await Store.rpc('ns_teacher', { p_term: H.term, p_user: Store.profile.id }), last = H.docs[H.docs.length - 1] || {};
    let plans = [];
    if (kind === 'plan') { const { data } = await Store.sb.from('lp_plans').select('files,info').eq('user_id', Store.profile.id).eq('term', H.term).eq('kind', 'plan'); plans = (data || []).flatMap((p) => (p.files || []).map((f) => ({ ...f, info: p.info || {} }))); }
    const d = UI.dialog({ title: 'เพิ่ม' + KIND[kind], submitLabel: 'ส่งเอกสาร', body: `${coursePick(info.courses, 'nd-c')}
      <div class="form-grid"><div class="field"><label for="nd-code">รหัสวิชา</label><input class="input" id="nd-code" name="code" maxlength="20" value="${esc(last.code || '')}"></div><div class="field"><label for="nd-course">ชื่อรายวิชา</label><input class="input" id="nd-course" name="course" maxlength="150" required value="${esc(last.course || '')}"></div></div>
      ${plans.length ? `<div class="field"><label for="nd-lp">ใช้แผนที่ส่งไว้ในเมนู แผนการสอน</label><select class="input" id="nd-lp"><option value="">ไม่ใช้ · แนบไฟล์ใหม่</option>${plans.map((f, i) => `<option value="${i}">${esc(f.name)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label for="nd-f">ไฟล์ (PDF, Word, PowerPoint, รูป ไม่เกิน ${MAX_MB} MB)</label><input class="input" id="nd-f" type="file" accept=".pdf,.ppt,.pptx,.doc,.docx,.jpg,.jpeg,.png"></div>
      <div class="field"><label for="nd-l">หรือวางลิงก์ (Canva, Google Slides, YouTube)</label><input class="input" id="nd-l" name="link" type="url" maxlength="500" placeholder="https://"><div class="help">ตั้งค่าลิงก์ให้ผู้นิเทศเปิดดูได้ด้วย</div></div>`,
      onSubmit: async (v) => {
        const id = crypto.randomUUID(), link = (v.link || '').trim(), pick = $('#nd-lp', d.form), lp = pick && pick.value !== '' ? plans[+pick.value] : null; let f = $('#nd-f', d.form).files[0], name = f && f.name;
        if (!(v.course || '').trim()) throw new Error('ใส่ชื่อรายวิชา'); if (!f && !link && !lp) throw new Error('เลือกไฟล์ หรือวางลิงก์'); if (f && link) throw new Error('เลือกไฟล์หรือลิงก์อย่างใดอย่างหนึ่ง');
        if (!f && lp) { const u = (await Store.signedUrls('lesson-plans', [lp.path])).get(lp.path); const res = u && await fetch(u); if (!res || !res.ok) throw new Error('ดึงไฟล์แผนไม่สำเร็จ ให้แนบไฟล์เองแทน'); f = await res.blob(); name = lp.name; }
        const p = { id, term: H.term, kind, code: v.code, course: v.course };
        if (f) {
          const ext = (String(name).split('.').pop() || '').toLowerCase(); if (!EXT[ext]) throw new Error('แนบได้เฉพาะ PDF, Word, PowerPoint หรือรูป'); if (f.size > MAX_MB * 1048576) throw new Error(`ไฟล์ใหญ่เกิน ${MAX_MB} MB ให้วางลิงก์แทน`);
          const path = `doc/${id}/${rand()}.${ext === 'jpeg' ? 'jpg' : ext}`; await upload(path, new Blob([f], { type: EXT[ext] })); p.file = { path, name, size: f.size };
          try { H.docs.push(await Store.rpc('ns_doc_save', { p })); } catch (e) { await Store.sb.storage.from(BUCKET).remove([path]); throw e; }
        } else { p.link = link; H.docs.push(await Store.rpc('ns_doc_save', { p })); }
        UI.toast('ส่งเอกสารแล้ว', 'success'); mine();
      } });
    $('#nd-c', d.form).addEventListener('change', (e) => { const c = info.courses[+e.target.value]; if (e.target.value !== '' && c) { $('#nd-code', d.form).value = c.code; $('#nd-course', d.form).value = c.name; } });
    if ($('#nd-lp', d.form)) $('#nd-lp', d.form).addEventListener('change', (e) => { const p = plans[+e.target.value]; if (e.target.value !== '' && p && p.info.subject) { $('#nd-code', d.form).value = p.info.code || ''; $('#nd-course', d.form).value = p.info.subject; } });
  }
  async function upload(path, blob) { const { error } = await Store.sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type }); if (error) throw new Error('อัปโหลดไม่สำเร็จ: ' + error.message); }

  /* ---------- นิเทศครู ---------- */
  function visitTab(q) {
    const depts = [...new Set(H.people.map((p) => p.dept))].sort((a, b) => a.localeCompare(b, 'th')), st = { q: '', dept: depts.includes(q.get('dept')) ? q.get('dept') : '' };
    const draft = new Map(H.made.filter((v) => v.status === 'draft').map((v) => [v.user_id, v])), cnt = (id) => H.made.filter((v) => v.user_id === id && v.status === 'confirmed').length;
    out('visit', `${roundLine()}${H.made.length ? card(`<h3 style="margin:0">รายการที่ฉันนิเทศ (${H.made.length})</h3><div class="rs-list" style="margin-top:10px">${H.made.map((v) => visitItem(v, 'to')).join('')}</div>`) : ''}
      ${card(`<h3 style="margin:0">เลือกครูผู้รับการนิเทศ</h3><div class="muted small">${H.me.exec ? 'ผู้บริหารนิเทศได้ทุกกลุ่มสาระ' : 'ครูในกลุ่มสาระของคุณ' + (H.me.dept ? ' (' + esc(H.me.dept) + ')' : '')} · แตะชื่อเพื่อเปิดไฟล์ของครูและแบบให้คะแนน</div>${H.people.length && new Set(H.people.map((p) => p.level)).size === 1 ? `<div class="small" style="margin-top:4px">คุณนิเทศครูเหล่านี้ในฐานะ <b>${LEVEL[H.people[0].level]}</b></div>` : ''}
        <div class="fu-row" style="margin-top:10px">${depts.length > 1 ? `<div class="field" style="flex:1 1 220px"><label for="ns-d">กลุ่มสาระ</label><select class="input" id="ns-d"><option value="">ทุกกลุ่มสาระ</option>${depts.map((x) => `<option ${x === st.dept ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>` : ''}<div class="field" style="flex:1 1 240px"><label for="ns-q">ค้นหาชื่อครู</label><input class="input" id="ns-q" type="search"></div></div>
        <div class="rs-list" id="ns-people" style="margin-top:10px"></div>`)}`);
    const mixed = new Set(H.people.map((p) => p.level)).size > 1;   // one role for everybody = said once above the list
    const draw = () => {
      const l = H.people.filter((p) => (!st.dept || p.dept === st.dept) && (!st.q || p.name.toLowerCase().includes(st.q))), top = l.slice(0, 30);
      $('#ns-people').innerHTML = (top.map((p) => { const dr = draft.get(p.id), n = cnt(p.id); return `<a class="rs-item ns-pick" href="${esc(url(dr ? { v: dr.id } : { new: p.id }))}"><span class="rs-main"><b>${esc(p.name)}</b>${mixed ? ' ' + asBadge(p.level) : ''}<span class="muted small">${esc(p.dept)} · แผน ${p.plan} · สื่อ ${p.media}${n ? ` · ฉันนิเทศแล้ว ${n} ครั้ง` : ''}</span></span><span class="btn ${n && !dr ? 'secondary' : 'primary'}">${icon('clipboard-check', 'i16')}${dr ? 'ทำร่างต่อ' : !H.on ? 'เปิดดู' : n ? 'นิเทศอีกครั้ง' : 'เริ่มนิเทศ'}</span></a>`; }).join('') || UI.empty(H.people.length ? 'ไม่พบชื่อนี้' : 'ยังไม่มีครูที่คุณนิเทศได้ · ตรวจว่าระบุกลุ่มสาระของคุณแล้ว', 'users'))
        + (l.length > top.length ? `<div class="muted small">แสดง ${top.length} จาก ${l.length} คน · พิมพ์ชื่อเพื่อค้นหา</div>` : '');
      UI.refreshIcons();
    };
    $('#ns-q').addEventListener('input', (e) => { st.q = e.target.value.trim().toLowerCase(); draw(); });
    if ($('#ns-d')) $('#ns-d').addEventListener('change', (e) => { st.dept = e.target.value; draw(); });
    draw();
  }

  /* ---------- คำขอและนัดหมาย (round 2) ---------- */
  const RS = { waiting: ['รอการตอบรับ', 'b-warning'], proposed: ['เสนอเวลาใหม่', 'b-info'], accepted: ['ตอบรับ', 'b-success'], rejected: ['ไม่ตอบรับ', 'b-danger'], cancelled: ['ยกเลิก', 'b-neutral'], done: ['นิเทศเสร็จสิ้น', 'b-success'] };
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10), dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay() || 7;   // 1 = Monday
  const DAYS = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'];
  const timeOf = (x) => fmtDate(x.day) + ' ' + hm(x.starts) + '–' + hm(x.ends) + ' น.';
  // agreed appointments that overlap r and share a person with it
  const overlaps = (items, r) => (r.status !== 'accepted' ? [] : items.filter((x) => x.id !== r.id && x.status === 'accepted' && x.day === r.day && x.starts < r.ends && x.ends > r.starts && [x.user_id, x.by_user].some((u) => u === r.user_id || u === r.by_user)));
  // the buttons one person gets on one request; the database checks the same again
  function actsOf(r, day, on) {
    const o = [], s = r.side; if (!s) return o;
    if (r.turn && on) o.push('accept'); if (r.turn && on && r.status === 'proposed') o.push('propose');   // a new request: accept or not (owner's drawing, 31 Dec 2026)
    if (r.turn && s === 'by') o.push('reject');
    if (r.status === 'accepted') { if (s === 'by' && on && r.day <= day) o.push('start'); if (on) o.push('move'); }
    if (r.status === 'accepted' || (s === 'to' && ['waiting', 'proposed'].includes(r.status)) || (r.status === 'proposed' && !r.turn)) o.push('cancel');
    return o;
  }
  const ACT = { accept: ['ตอบรับ', 'green', 'check'], propose: ['เสนอเวลาอื่น', 'blue', 'calendar-clock'], reject: ['ไม่ตอบรับ', 'accent', 'x'], start: ['เริ่มการนิเทศ', 'primary', 'clipboard-check'], move: ['เลื่อนนัด', 'secondary', 'calendar-clock'], cancel: ['ยกเลิก', 'ghost', 'ban'] };
  let P = null;
  const extra = (r) => { const ov = overlaps(P.items, r); return `${r.alt ? `<div class="notice info">${icon('calendar-clock', 'i16')}<div><b>${esc(r.alt_from)}</b> เสนอเวลาใหม่: <b>${timeOf(r.alt)}</b>${r.alt.place ? ' · ' + esc(r.alt.place) : ''}${r.alt.note ? ' · ' + esc(r.alt.note) : ''}</div></div>` : ''}
      ${r.reason ? `<div class="small">เหตุผล: ${esc(r.reason)}</div>` : ''}${ov.length ? `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>เวลาชนกับนัดอื่น: ${ov.map((x) => esc(x.name + ' – ' + x.by_name) + ' ' + hm(x.starts) + '–' + hm(x.ends)).join(' · ')}</div></div>` : ''}`; };
  const actBtns = (r) => `${actsOf(r, today(), H.on).map((a) => a === 'start' ? `<a class="btn primary" href="${esc(url({ new: r.user_id, rq: r.id }))}">${icon(ACT.start[2], 'i16')}${ACT.start[0]}</a>` : `<button type="button" class="btn ${ACT[a][1]}" data-act="${a}" data-id="${esc(r.id)}">${icon(ACT[a][2], 'i16')}${a === 'accept' && r.status === 'proposed' ? 'ยืนยันเวลาใหม่' : a === 'cancel' && r.status === 'accepted' ? 'ยกเลิกนัด' : ACT[a][0]}</button>`).join('')}`;
  function reqCard(r) {
    const [l, c] = RS[r.status];
    return `<div class="rs-item ns-req ${r.turn ? 'turn' : ''}"><div class="rs-main"><span class="badge ${c}">${l}</span> ${asBadge(r.level)}
      <div><b>${timeOf(r)}</b>${r.place ? ' · ' + esc(r.place) : ''}</div>
      <div class="small">ผู้รับการนิเทศ <b>${esc(r.name)}</b>${r.side === 'to' ? ' (ฉัน)' : ''} · ผู้นิเทศ <b>${esc(r.by_name)}</b>${r.side === 'by' ? ' (ฉัน)' : ''}</div>
      <div class="muted small">${esc([r.code, r.course].filter(Boolean).join(' '))} ${r.grade ? ` · ม.${r.grade}/${r.room}` : ''}${r.note ? ' · ' + esc(r.note) : ''}</div>
      ${extra(r)}</div>
      <div class="rs-act">${actBtns(r)}${r.visit_id && r.side ? `<a class="btn secondary" href="${esc(url({ v: r.visit_id }))}">ดูผล</a>` : ''}</div></div>`;
  }
  async function planTab(q, fresh = true) {
    if (fresh || !P) P = await Store.rpc('ns_plan', { p_term: H.term });
    if (!['view', 'st', 'dept', 'who', 'd'].some((k) => q.get(k))) return planHome(q);
    const wide = P.items.some((r) => !r.side) || reader(), all = wide && q.get('who') !== 'me', view = ['day', 'week', 'month'].includes(q.get('view')) ? q.get('view') : 'list', d = /^\d{4}-\d{2}-\d{2}$/.test(q.get('d') || '') ? q.get('d') : today(), st = RS[q.get('st')] ? q.get('st') : '';
    const dq = P.items.some((r) => r.dept === q.get('dept')) ? q.get('dept') : '', mineOnly = P.items.filter((r) => (all || r.side) && (!dq || r.dept === dq)), shown = mineOnly.filter((r) => !['rejected', 'cancelled'].includes(r.status)), go = (o) => url({ tab: 'plan', ...(view !== 'list' ? { view, d } : {}), ...(st ? { st } : {}), ...(dq ? { dept: dq } : {}), ...(wide && !all ? { who: 'me' } : {}), ...o });
    const seg = (list, cur, key) => `<div class="ns-seg">${list.map(([k, l]) => `<a class="btn ${k === cur ? 'primary' : 'secondary'}" ${k === cur ? 'aria-current="true"' : ''} href="${esc(go({ [key]: k, ...(key === 'view' ? { d } : {}) }))}">${l}</a>`).join('')}</div>`;
    const onDay = (x) => shown.filter((r) => r.day === x), chip = (r) => `<button type="button" class="nw-ev ns-${r.status}" data-see="${esc(r.id)}" title="${esc(r.name + ' – ' + r.by_name)}">${hm(r.starts)} <span>${esc(r.side === 'to' ? r.by_name : r.name)}</span></button>`;
    const head = (label, a, z) => `<div class="nw-month"><a class="btn secondary" href="${esc(go({ d: a }))}" aria-label="ก่อนหน้า">${icon('chevron-left', 'i16')}</a><h3>${label}</h3><a class="btn secondary" href="${esc(go({ d: z }))}" aria-label="ถัดไป">${icon('chevron-right', 'i16')}</a>${d === today() ? '' : `<a class="btn ghost" href="${esc(go({ d: today() }))}">วันนี้</a>`}</div>`;
    let body;
    if (view === 'month') {
      const ym = d.slice(0, 7), t = today();
      body = head(esc(News.monthTh(ym)), News.shiftMonth(ym, -1) + '-01', News.shiftMonth(ym, 1) + '-01') + `<div class="nw-cal" role="table" aria-label="ปฏิทินนัดนิเทศ"><div class="nw-wk" role="row">${['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'].map((x) => `<div role="columnheader">${x}</div>`).join('')}</div>${News.monthGrid(ym).map((w) => `<div class="nw-wk" role="row">${w.map((x) => { const l = x ? onDay(x) : []; return x ? `<div role="cell" class="nw-day${x === t ? ' today' : ''}"><a class="nw-dn" href="${esc(go({ view: 'day', d: x }))}" aria-label="ดูวันที่ ${Number(x.slice(8))}">${Number(x.slice(8))}</a>${l.slice(0, 3).map(chip).join('')}${l.length > 3 ? `<span class="muted small">+${l.length - 3}</span>` : ''}</div>` : '<div role="cell" class="nw-day off"></div>'; }).join('')}</div>`).join('')}</div>`;
    } else if (view === 'week') {
      const m = addDays(d, 1 - dow(d)); body = head(`${fmtDate(m)} – ${fmtDate(addDays(m, 6))}`, addDays(m, -7), addDays(m, 7)) + `<div class="ns-week">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const x = addDays(m, i), l = onDay(x); return `<div class="${x === today() ? 'today' : ''}"><b>${DAYS[i + 1]}</b> <span class="muted small">${fmtDate(x)}</span>${l.map(chip).join('') || '<div class="muted small">—</div>'}</div>`; }).join('')}</div>`;
    } else if (view === 'day') body = head(DAYS[dow(d)] + ' ' + fmtDate(d), addDays(d, -1), addDays(d, 1)) + `<div class="rs-list">${onDay(d).map(reqCard).join('') || UI.empty('วันนี้ไม่มีนัดนิเทศ', 'calendar')}</div>`;
    else {
      const l = mineOnly.filter((r) => !st || r.status === st), turn = l.filter((r) => r.turn), old = ['rejected', 'cancelled', 'done'], next = l.filter((r) => !r.turn && !old.includes(r.status)), past = l.filter((r) => old.includes(r.status)).reverse();
      const sec = (t, x) => (x.length ? `<h4 class="ev-side">${t} (${x.length})</h4><div class="rs-list">${x.map(reqCard).join('')}</div>` : '');
      body = `<div class="field" style="max-width:260px"><label for="np-st">สถานะ</label><select class="input" id="np-st"><option value="">ทุกสถานะ (${mineOnly.length})</option>${Object.entries(RS).map(([k, [t]]) => `<option value="${k}" ${k === st ? 'selected' : ''}>${t} (${mineOnly.filter((r) => r.status === k).length})</option>`).join('')}</select></div>` + (sec('รอคุณตอบ', turn) + sec('คำขอและนัดที่ยังไม่จบ', next) + sec('จบแล้ว', past) || UI.empty('ยังไม่มีคำขอหรือนัดหมาย', 'calendar'));
    }
    out('plan', `${roundLine()}<a class="btn ghost" href="${esc(url({ tab: 'plan' }))}">${icon('arrow-left', 'i16')}กลับไปคำขอและนัดหมาย</a><div class="nw-bar" style="margin-top:12px">${seg([['list', 'รายการ'], ['day', 'วัน'], ['week', 'สัปดาห์'], ['month', 'เดือน']], view, 'view')}${wide ? seg([['all', Store.isExec() || admin() ? 'ทั้งโรงเรียน' : 'ทั้งกลุ่มสาระ'], ['me', 'ของฉัน']], all ? 'all' : 'me', 'who') : ''}</div>
      <div class="muted small">คำขอและนัดหมายไม่นับเป็นการนิเทศ จนกว่าผู้นิเทศจะยืนยันผล · ไม่บังคับต้องขอก่อน · เตือนก่อนถึงนัด 1 วัน และ 1 ชั่วโมง</div>${dq ? `<div class="small" style="margin-top:6px">เฉพาะกลุ่มสาระ <b>${esc(dq)}</b> · <a href="${esc(url({ tab: 'plan', view: 'list' }))}">ดูทั้งหมด</a></div>` : ''}${card(body)}`);
    const c = $('#content') || document;
    if ($('#np-st')) $('#np-st').addEventListener('change', (e) => App.go(url({ tab: 'plan', view: 'list', ...(e.target.value ? { st: e.target.value } : {}), ...(dq ? { dept: dq } : {}), ...(wide && !all ? { who: 'me' } : {}) })));
    bindActs(c, q);
    $$('[data-see]', c).forEach((x) => x.addEventListener('click', () => { const d1 = UI.dialog({ title: 'นัดนิเทศ', body: `<div class="rs-list">${reqCard(P.items.find((r) => r.id === x.dataset.see))}</div>`, footer: '<button type="button" class="btn ghost" data-close>ปิด</button>' }); UI.refreshIcons(); bindActs(d1.form, q); $$('a[href^="#/ns"]', d1.form).forEach((a) => a.addEventListener('click', () => $('[data-close]', d1.form).click())); }));
  }
  const bindActs = (root, q) => $$('[data-act]', root).forEach((x) => x.addEventListener('click', async () => { x.disabled = true; try { await act(P.items.find((r) => r.id === x.dataset.id), x.dataset.act, q); } catch (e) { err(e); } finally { if (x.isConnected) x.disabled = false; } }));
  const other = (r) => (r.side === 'to' ? r.by_user : r.user_id);
  const clash = (who, t, skip, sup) => (t.day && t.starts && t.ends && t.ends > t.starts ? Store.rpc('ns_clash', { p_other: who, p_day: t.day, p_starts: t.starts, p_ends: t.ends, p_skip: skip || null, p_i_supervise: !!sup }) : Promise.resolve([]));
  async function send2(r, action, p, q) {
    try { const n = await Store.rpc('ns_request_act', { p_id: r.id, p_action: action, p_seen: r.updated_at, p: p || {} }); P.items = P.items.map((x) => (x.id === n.id ? n : x)); }
    catch (e) { if (e.code === 'PT409') { UI.toast(e.message, 'warn'); return planTab(q); } throw e; }
    UI.toast('บันทึกแล้ว อีกฝ่ายได้รับแจ้งเตือน', 'success'); return planTab(q, false);
  }
  async function act(r, a, q) {
    if (a === 'accept') {
      const t = r.alt || r, w = await clash(other(r), t, r.id, r.side === 'by').catch(() => []);
      if (await UI.confirm(`นัดนิเทศ ${timeOf(t)}${w.length ? ' · เวลาชน: ' + w.join(' · ') : ''}`, { title: w.length ? 'เวลานี้ชนกับรายการอื่น ยืนยันนัดไหม' : 'ยืนยันนัดนี้', ok: 'ยืนยันนัด', tone: w.length ? 'warn' : 'info' })) await send2(r, 'accept', null, q);
      return;
    }
    if (a === 'propose' || a === 'move') {
      const t = r.alt || r, dl = UI.dialog({ title: a === 'move' ? 'เลื่อนนัดนิเทศ' : 'เสนอเวลาอื่น', submitLabel: 'ส่งเวลาใหม่', body: `<div class="muted small">อีกฝ่ายต้องยืนยันก่อน เวลาใหม่จึงเป็นนัด</div>${timeFields(t, r.place)}<div class="field"><label for="nt-n">ข้อความถึงอีกฝ่าย</label><input class="input" id="nt-n" name="note" maxlength="300"></div>`, onSubmit: (v) => send2(r, 'propose', v, q) });
      return watchClash(dl.form, () => other(r), r.id, r.side === 'by');
    }
    const need = a === 'reject' || r.status === 'accepted';
    UI.dialog({ title: a === 'reject' ? 'ไม่ตอบรับคำขอ' : r.status === 'accepted' ? 'ยกเลิกนัดนิเทศ' : 'ยกเลิกคำขอ', submitLabel: a === 'reject' ? 'ไม่ตอบรับ' : 'ยืนยันการยกเลิก', body: `<div>${esc(r.name)} – ${esc(r.by_name)} · ${timeOf(r)}</div><div class="field" style="margin-top:10px"><label for="nx-n">เหตุผล${need ? '' : ' (ไม่บังคับ)'}</label><textarea class="input" id="nx-n" name="note" rows="3" maxlength="300" ${need ? 'required minlength="3"' : ''}></textarea></div>`, onSubmit: (v) => send2(r, a, v, q) });
  }
  const timeFields = (t, place) => `<div class="form-grid"><div class="field"><label for="nt-d">วันที่</label><input class="input" id="nt-d" type="date" name="day" required min="${today()}" value="${esc(t.day || '')}"></div><div class="field"><label for="nt-p">สถานที่</label><input class="input" id="nt-p" name="place" maxlength="100" value="${esc(t.place || place || '')}"></div>
    <div class="field"><label for="nt-s">เวลาเริ่ม</label><input class="input" id="nt-s" type="time" name="starts" required value="${hm(t.starts)}"></div><div class="field"><label for="nt-e">เวลาสิ้นสุด</label><input class="input" id="nt-e" type="time" name="ends" required value="${hm(t.ends)}"></div></div><div id="nt-w" aria-live="polite"></div>`;
  // the clash warning follows the date / time while it is typed; it never blocks
  function watchClash(form, who, skip, sup) {
    let no = 0, tm; const run = () => { clearTimeout(tm); tm = setTimeout(async () => { const n = ++no, g = (k) => $('#nt-' + k, form).value, box = $('#nt-w', form); let w = []; try { if (who()) w = await clash(who(), { day: g('d'), starts: g('s'), ends: g('e') }, skip, sup); } catch (e) { /* only a hint */ } if (n === no && box.isConnected) { box.innerHTML = w.length ? `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>เวลาชน: ${w.map(esc).join(' · ')} · ยังส่งได้ถ้าตกลงกันแล้ว</div></div>` : ''; UI.refreshIcons(); } }, 400); };
    ['d', 's', 'e'].forEach((k) => $('#nt-' + k, form).addEventListener('change', run)); run(); return run;
  }
  /* The owner's drawing (31 Dec 2026): 1 ask one person of each level (name, date, period 1–9, room), 2 what they answered, 3 requests to me */
  const periodOf = (r) => { const p = (P.periods || []).find((x) => hm(x.starts) === hm(r.starts)); return p ? 'คาบ ' + p.period : ''; };
  const roomText = (r) => [r.grade ? `ม.${r.grade}/${r.room}` : '', r.place || ''].filter(Boolean).join(' · ') || '—';
  // "ม.4/12 · 845" → class and place; a text without a class is the place. The subject comes along when it is the class of the timetable
  function roomOf(text, slot) {
    const t = String(text || '').trim(), m = t.match(/^(?:ม\.?\s*)?([1-6])\/([1-9]\d?)(?!\d)/); if (!m) return { course: '', grade: null, room: null, place: t };
    const g = +m[1], r = +m[2];
    return { course: slot && slot.grade === g && slot.room === r ? slot.subject || '' : '', grade: g, room: r, place: t.slice(m[0].length).replace(/^[\s·(]+|[\s)]+$/g, '') };
  }
  let ask = {}, mySlots = [];   // what is typed in part 1 survives the redraw after sending another line
  const rq = (r, lead) => `<div class="ns-rq ${r.turn ? 'turn' : ''}"><div>${lead}<b>${esc(r.side === 'to' ? r.by_name : r.name)}</b></div><div><small>วันที่</small>${fmtDate(r.day)}</div><div><small>คาบ</small>${periodOf(r)} <span class="muted small">${hm(r.starts)}–${hm(r.ends)}</span></div><div><small>ห้อง</small>${esc(roomText(r))}</div>
    <div class="rs-act">${r.side === 'by' && r.status === 'waiting' ? '' : `<span class="badge ${RS[r.status][1]}">${RS[r.status][0]}</span>`}${actBtns(r)}${r.visit_id ? `<a class="btn secondary" href="${esc(url({ v: r.visit_id }))}">ดูผล</a>` : ''}</div><div class="ns-more">${r.note ? `<div class="small">${esc(r.note)}</div>` : ''}${extra(r)}</div></div>`;
  async function planHome(q) {
    if (teacher()) mySlots = (await Store.rpc('ns_teacher', { p_term: H.term, p_user: Store.profile.id })).slots;
    const isOpen = (r) => ['waiting', 'proposed', 'accepted'].includes(r.status), late = (l) => l.slice().sort((a, b) => isOpen(b) - isOpen(a) || (b.at || '').localeCompare(a.at || ''));
    const sent = P.items.filter((r) => r.side === 'to'), got = P.items.filter((r) => r.side === 'by' && r.status !== 'cancelled'), busy = new Set(sent.filter(isOpen).map((r) => r.by_user));
    const form1 = (k) => { const l = P.sup.filter((x) => x.level === k), a = ask[k] || (ask[k] = {}); if (busy.has(a.by)) a.by = '';
      return `<h4 class="ev-side">${LEVEL[k]}</h4>${l.length ? `<form class="ns-ask" data-ask="${k}"><div class="field"><label for="na-by-${k}">ชื่อ</label><div class="find-sel"><select class="input" id="na-by-${k}" name="by" required data-find="พิมพ์ชื่อผู้นิเทศ"><option value="">+ เลือกชื่อ</option>${l.map((x) => `<option value="${esc(x.id)}" ${x.id === a.by ? 'selected' : ''} ${busy.has(x.id) ? 'disabled' : ''}>${esc(x.name)}${busy.has(x.id) ? ' (ส่งคำขอแล้ว)' : ''}</option>`).join('')}</select></div></div>
        <div class="field"><label for="na-d-${k}">วันที่</label><input class="input" id="na-d-${k}" name="day" type="date" required min="${today()}" value="${esc(a.day || '')}"></div><div class="field"><label for="na-p-${k}">คาบ</label><select class="input" id="na-p-${k}" name="period" required></select></div>
        <div class="field"><label for="na-r-${k}">ห้อง</label><input class="input" id="na-r-${k}" name="room" required maxlength="100" placeholder="เช่น ม.2/6 หรือ 845" value="${esc(a.room || '')}"></div><button class="btn primary">${icon('send', 'i16')}กดส่ง</button></form>` : `<div class="muted small">${k === 'head' ? 'กลุ่มสาระของคุณยังไม่ได้ตั้งหัวหน้า (จัดสอนแทน → ตั้งค่า) หรือคุณเป็นหัวหน้าเอง' : 'ยังไม่มีรายชื่อ'}</div>`}`; };
    out('plan', `${roundLine()}${teacher() ? card(`<h3 style="margin:0">1. นัดหมายรับการนิเทศ</h3><div class="muted small">เลือกวันที่และคาบ ระบบใส่ห้องจากตารางสอนของคุณให้ แก้ได้ · ส่งทีละแถว</div>${LV.map(form1).join('')}`)
      + card(`<h3 style="margin:0">2. สถานะการขอรับการนิเทศ</h3><div class="ns-rqs">${LV.map((k) => late(sent.filter((r) => r.level === k)).map((r) => rq(r, `<small>${LEVEL[k]}</small>`)).join('') || `<div class="ns-rq none"><div><small>${LEVEL[k]}</small><span class="muted">ยังไม่ได้ส่งคำขอ</span></div></div>`).join('')}</div>`) : ''}
      ${card(`<h3 style="margin:0">${teacher() ? '3. ' : ''}คำร้องขอรับการนิเทศ${got.some((r) => r.turn) ? ` <span class="badge b-warning">รอคุณตอบ ${got.filter((r) => r.turn).length}</span>` : ''}</h3><div class="muted small">ครูที่ขอให้คุณไปนิเทศ</div><div class="ns-rqs">${late(got).sort((a, b) => !!b.turn - !!a.turn).map((r) => rq(r, '<small>ชื่อครู</small>')).join('') || UI.empty('ยังไม่มีครูส่งคำร้องถึงคุณ', 'inbox')}</div>`)}
      <div class="fu-acts"><a class="btn ghost" href="${esc(url({ tab: 'plan', view: 'month' }))}">${icon('calendar', 'i16')}ปฏิทินนัดนิเทศ</a></div>`);
    const c = $('#content') || document; bindActs(c, q);
    $$('[data-ask]', c).forEach((f) => {
      const k = f.dataset.ask, a = ask[k], el = (n) => f.elements[n], slot = () => mySlots.find((x) => el('day').value && x.day === dow(el('day').value) && x.period === +el('period').value);
      const periods = () => { const d = el('day').value ? dow(el('day').value) : 0; el('period').innerHTML = '<option value="">+ เลือกคาบ</option>' + (P.periods || []).map((p) => { const x = mySlots.find((y) => y.day === d && y.period === p.period); return `<option value="${p.period}" ${String(p.period) === String(a.period || '') ? 'selected' : ''}>คาบ ${p.period} (${hm(p.starts)})${x ? ` · ม.${x.grade}/${x.room}` : ''}</option>`; }).join(''); };
      const fill = () => { const x = slot(); if (x && (!el('room').value.trim() || el('room').value === a.auto)) { a.auto = el('room').value = [`ม.${x.grade}/${x.room}`, x.place].filter(Boolean).join(' · '); } else if (!x && el('room').value === a.auto) el('room').value = a.auto = ''; };
      periods();
      f.addEventListener('change', (e) => { if (e.target.name === 'day') periods(); if (['day', 'period'].includes(e.target.name)) fill(); });
      ['input', 'change'].forEach((ev) => f.addEventListener(ev, () => ['by', 'day', 'period', 'room'].forEach((n) => { a[n] = el(n).value; })));
      f.addEventListener('submit', async (e) => {
        e.preventDefault(); if (!isOn()) return; const b = $('button.btn.primary', f), p = P.periods.find((x) => x.period === +el('period').value), who = P.sup.find((x) => x.id === el('by').value); if (!who || !p) return;
        b.disabled = true;
        try {
          const w = await clash(who.id, { day: el('day').value, starts: hm(p.starts), ends: hm(p.ends) }).catch(() => []);
          if (!(await UI.confirm(`${who.name} · ${fmtDate(el('day').value)} คาบ ${p.period} · ${el('room').value.trim()}${w.length ? ' · เวลาชน: ' + w.join(' · ') : ''}`, { title: w.length ? 'เวลานี้ชนกับรายการอื่น ส่งคำขอไหม' : 'ส่งคำขอรับการนิเทศ', ok: 'ส่งคำขอ', tone: w.length ? 'warn' : 'info' }))) return;
          P.items.push(await Store.rpc('ns_request_save', { p: { term: H.term, by: who.id, day: el('day').value, period: p.period, ...roomOf(el('room').value, slot()) } }));
          ask[k] = {}; UI.toast('ส่งคำขอแล้ว ผู้นิเทศได้รับแจ้งเตือน', 'success'); await planTab(q, false);
        } catch (x) { err(x); } finally { if (b.isConnected) b.disabled = false; }
      });
    });
  }

  /* ---------- the form ---------- */
  let saving = Promise.resolve(), timer = 0, live = null;   // live = the draft on screen; saves run one after another
  window.addEventListener('beforeunload', (e) => { if (live && live.dirty) e.preventDefault(); });
  async function newVisit(user, rq) {
    const p = H.people.find((x) => x.id === user), old = H.made.find((v) => v.user_id === user && v.status === 'draft');
    if (old) return openVisit(old.id);
    if (!p) return out('visit', card(UI.empty('คุณนิเทศครูคนนี้ไม่ได้', 'lock')));
    const [t, pl] = await Promise.all([Store.rpc('ns_teacher', { p_term: H.term, p_user: user }), rq ? Store.rpc('ns_plan', { p_term: H.term }) : null]);
    const r = (pl && pl.items.find((x) => x.id === rq && x.side === 'by' && x.user_id === user)) || {};   // started from an appointment: its details fill the form
    form({ id: crypto.randomUUID(), fresh: true, term: H.term, user_id: user, name: p.name, dept: p.dept, level: p.level, by_name: Store.profile.name, code: r.code || '', course: r.course || '', grade: r.grade || null, room: r.room || null, place: r.place || '', day: r.day && r.day < today() ? r.day : today(), starts: r.starts || '', ends: r.ends || '', items: {}, notes: {}, found: '', photo: null,
      info: { position: t.position || 'ครู', rank: t.rank, by_position: H.me.position || '', by_rank: H.me.rank }, mine: true, status: 'draft' }, t);
  }
  async function openVisit(id) {
    const v = await Store.rpc('ns_visit', { p_id: id });
    if (v.term !== H.term) H = await Store.rpc('ns_home', { p_term: v.term });
    if (v.status === 'draft' && v.mine) return form(v, await Store.rpc('ns_teacher', { p_term: v.term, p_user: v.user_id }));
    return view(v);
  }
  const send = (v, confirm) => Store.rpc('ns_visit_save', { p: { id: v.id, seen: v.updated_at || null, term: v.term, user: v.user_id, code: v.code, course: v.course, grade: v.grade, room: v.room, place: v.place, day: v.day, starts: v.starts, ends: v.ends, items: v.items, notes: v.notes, found: v.found, info: v.info, photo: v.photo, confirm } });
  const say = (t) => $$('.ns-say').forEach((x) => { x.textContent = t; });
  // one save at a time; v keeps what is typed, only the stamp comes back
  function save(v) {
    clearTimeout(timer);
    const run = saving.catch(() => {}).then(async () => { v.dirty = false; say('กำลังบันทึก…'); try { const r = await send(v, false); v.updated_at = r.updated_at; if (v.fresh) { v.fresh = false; if (live === v && $('#ns-save')) history.replaceState(null, '', url({ v: v.id })); } say('บันทึกร่างแล้ว ' + new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.'); } catch (e) { v.dirty = true; say('บันทึกไม่สำเร็จ: ' + e.message); throw e; } });
    saving = run.catch(() => {}); return run;
  }
  function touch(v) { v.dirty = true; say('ยังไม่บันทึก'); clearTimeout(timer); timer = setTimeout(() => save(v).catch(err), 3000); }
  function form(v, t) {
    const lock = !H.on; live = lock ? null : v; const f = (id, label, val, x = '') => `<div class="field"><label for="nf-${id}">${label}</label><input class="input" id="nf-${id}" data-v="${id}" value="${esc(val ?? '')}" ${x}></div>`;
    const inf = (k, label, list) => `<div class="field"><label for="nf-${k}">${label}</label><input class="input" id="nf-${k}" data-i="${k}" maxlength="80" ${list ? 'list="nf-ranks"' : ''} value="${esc(v.info[k] || '')}"></div>`;
    out('visit', `<a class="btn ghost" href="${esc(url({ tab: 'visit' }))}">${icon('arrow-left', 'i16')}กลับ</a>${H.on ? '' : roundLine()}
      ${card(`<div class="lp-head"><div><h3 style="margin:0">${esc(v.name)}</h3><div class="muted small">${esc(v.dept)} · ภาคเรียน ${esc(v.term)}</div></div>${asBadge(v.level)}</div><h4 class="ev-side">ไฟล์ที่ครูแนบมา</h4>${docList(t.docs, false)}`)}
      <fieldset class="ns-lock" ${lock ? 'disabled' : ''}>      ${card(`<h4 class="ev-side" style="margin-top:0">ตอนที่ 1 ข้อมูลทั่วไป</h4>
        ${t.slots.length ? `<div class="field"><label for="nf-slot">เลือกจากตารางสอน (เติมชั้น ห้อง สถานที่ และเวลาให้)</label><select class="input" id="nf-slot"><option value="">+ เลือกคาบ</option>${t.slots.map((s, i) => `<option value="${i}">${DAY[s.day] || ''} คาบ ${s.period} ${s.starts || ''}–${s.ends || ''} · ${esc(s.subject || '')} · ม.${s.grade}/${s.room}${s.place ? ' · ' + esc(s.place) : ''}</option>`).join('')}</select></div>` : ''}
        ${coursePick(t.courses, 'nf-c')}
        <div class="form-grid">${f('code', 'รหัสวิชา', v.code, 'maxlength="20"')}${f('course', 'รายวิชาที่สอน', v.course, 'maxlength="150"')}
          ${f('grade', 'ชั้น ม.', v.grade, 'type="number" inputmode="numeric" min="1" max="6"')}${f('room', 'ห้อง', v.room, 'type="number" inputmode="numeric" min="1" max="99"')}
          ${f('day', 'วันที่นิเทศ', v.day, `type="date" max="${today()}"`)}${f('place', 'สถานที่', v.place, 'maxlength="100"')}
          ${f('starts', 'เวลาเริ่ม', hm(v.starts), 'type="time"')}${f('ends', 'เวลาสิ้นสุด', hm(v.ends), 'type="time"')}</div>
        <details style="margin-top:8px"><summary>ตำแหน่ง / วิทยฐานะที่จะพิมพ์ในแบบฟอร์ม</summary><div class="form-grid" style="margin-top:8px">${inf('position', 'ตำแหน่งผู้รับการนิเทศ')}${inf('rank', 'วิทยฐานะผู้รับการนิเทศ', 1)}${inf('by_position', 'ตำแหน่งของฉัน')}${inf('by_rank', 'วิทยฐานะของฉัน', 1)}</div><datalist id="nf-ranks">${RANKS.map((r) => `<option value="${r}">`).join('')}</datalist></details>`)}
      ${card(`<h4 class="ev-side" style="margin-top:0">ตอนที่ 2 แบบประเมิน 20 ข้อ</h4><div class="muted small">${PTS.map(([n, l]) => `${n} = ${l}`).join(' · ')}</div>
        ${SIDES.map(([s, title]) => `<div class="ns-side"><b>${title}</b><span data-side="${s}"></span></div><div class="rs-qs">${ITEMS.filter((i) => i.s === s).map((i) => `<div class="rs-q"><div class="rs-ql">${i.n}. ${esc(i.label)}</div><div class="rs-pts" role="radiogroup" aria-label="คะแนนข้อ ${i.n}">${PTS.map(([p, l]) => `<label title="${l}"><input type="radio" name="${i.id}" value="${p}" aria-label="${p} ${l}" ${Number(v.items[i.id]) === p ? 'checked' : ''}><span>${p}</span></label>`).join('')}</div>
          <details class="ns-note" ${v.notes[i.id] ? 'open' : ''}><summary>หมายเหตุ</summary><input class="input" data-n="${i.id}" maxlength="200" value="${esc(v.notes[i.id] || '')}" aria-label="หมายเหตุข้อ ${i.n}"></details></div>`).join('')}</div>`).join('')}
        <div class="rs-sum-bar">รวม <b id="ns-total"></b> <span class="muted small" id="ns-left"></span></div>`)}
      ${card(`<h4 class="ev-side" style="margin-top:0">ตอนที่ 3 บันทึกเพิ่มเติม</h4><div class="field"><label for="nf-found">สิ่งที่พบจากการสังเกตการจัดการเรียนรู้</label><textarea class="input" id="nf-found" data-v="found" rows="5" maxlength="2000">${esc(v.found || '')}</textarea></div>
        <div class="field"><label for="nf-photo">ภาพบรรยากาศการจัดการเรียนรู้ (1 รูป)</label><input class="input" id="nf-photo" type="file" accept="image/*"><div id="ns-photo" style="margin-top:8px"></div></div>
        <div class="fu-foot"><span class="muted small ns-say"></span>${`<button type="button" class="btn ghost" id="ns-del">${icon('trash-2', 'i16')}ลบร่าง</button>`}<button type="button" class="btn secondary" id="ns-save">${icon('save', 'i16')}บันทึกร่าง</button><button type="button" class="btn primary" id="ns-ok">${icon('circle-check', 'i16')}ยืนยันผลการนิเทศ</button></div>`)}</fieldset>`, true);
    const c = $('#content') || document; bindFiles(c);
    const sums = () => { SIDES.forEach(([s, , l]) => { $(`[data-side=${s}]`).textContent = `${sideSum(v.items, s)} / ${l.length * 5}`; }); const left = ITEMS.filter((i) => !v.items[i.id]).length; $('#ns-total').textContent = totalOf(v.items) + ' / 100'; $('#ns-left').textContent = left ? `ยังไม่ให้คะแนนอีก ${left} ข้อ` : 'สรุปผล ' + gradeOf(totalOf(v.items)); };
    const put = (o) => { Object.assign(v, o); Object.entries(o).forEach(([k, x]) => { const e = $('#nf-' + k); if (e) e.value = x ?? ''; }); touch(v); };
    $$('[data-v]', c).forEach((e) => e.addEventListener('input', () => { v[e.dataset.v] = e.value; touch(v); }));
    $$('[data-i]', c).forEach((e) => e.addEventListener('input', () => { v.info[e.dataset.i] = e.value; touch(v); }));
    $$('[data-n]', c).forEach((e) => e.addEventListener('input', () => { v.notes[e.dataset.n] = e.value; touch(v); }));
    $$('.rs-pts input', c).forEach((e) => e.addEventListener('change', () => { v.items[e.name] = Number(e.value); sums(); touch(v); }));
    $('#nf-c').addEventListener('change', (e) => { const x = t.courses[+e.target.value]; if (e.target.value !== '' && x) put({ code: x.code, course: x.name }); });
    if ($('#nf-slot')) $('#nf-slot').addEventListener('change', (e) => { const s = t.slots[+e.target.value]; if (e.target.value !== '' && s) put({ grade: s.grade, room: s.room, place: s.place || '', starts: s.starts || '', ends: s.ends || '', ...(v.course ? {} : { course: s.subject || '' }) }); });
    const pic = async () => { const b = $('#ns-photo'); if (!v.photo) { b.innerHTML = ''; return; } try { const u = await signed(v.photo); b.innerHTML = `<img src="${esc(u)}" alt="ภาพบรรยากาศการนิเทศ" class="ns-pic"><button type="button" class="btn ghost" id="ns-px">${icon('x', 'i16')}เอารูปออก</button>`; UI.refreshIcons(); $('#ns-px').addEventListener('click', () => { v.photo = null; $('#nf-photo').value = ''; pic(); touch(v); }); } catch (e) { b.textContent = 'แสดงรูปไม่ได้ แต่ไฟล์ถูกบันทึกไว้แล้ว'; } };
    $('#nf-photo').addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return; e.target.disabled = true;
      try { if (v.fresh || v.dirty) await save(v); const path = `visit/${v.id}/photo-${rand()}.jpg`; await upload(path, await UI.shrinkImage(file, 1400, 0.85)); v.photo = path; await save(v); await pic(); UI.toast('แนบรูปแล้ว', 'success'); } catch (x) { err(x); } finally { e.target.disabled = false; e.target.value = ''; }
    });
    $('#ns-save').addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { await save(v); UI.toast('บันทึกร่างแล้ว', 'success'); } catch (x) { err(x); } finally { b.disabled = false; } });
    $('#ns-del').addEventListener('click', async () => {
      if (!(await UI.confirm(`ลบร่างการนิเทศของ ${v.name}? กู้คืนไม่ได้`, { title: 'ลบร่าง', tone: 'danger', ok: 'ลบร่าง' }))) return;
      try { clearTimeout(timer); await saving; if (!v.fresh) { const r = await Store.rpc('ns_visit_delete', { p_id: v.id }); if (r.path) await Store.sb.storage.from(BUCKET).remove([r.path]); } v.dirty = false; live = null; UI.toast('ลบร่างแล้ว', 'success'); App.go(url({ tab: 'visit' })); } catch (x) { err(x); }
    });
    $('#ns-ok').addEventListener('click', async (e) => {
      const b = e.currentTarget, m = missing(v); if (m.length) return UI.toast('ยังขาด: ' + m.join(' · '), 'warn');
      if (!(await UI.confirm(`คะแนนรวม ${totalOf(v.items)} / 100 (${gradeOf(totalOf(v.items))})${v.photo ? '' : ' · ยังไม่ได้แนบภาพ'} · ยืนยันแล้วแก้เองไม่ได้ ครูจะได้รับแจ้งเตือนและเห็นผลทันที`, { title: 'ยืนยันผลการนิเทศ', ok: 'ยืนยันผล' }))) return;
      b.disabled = true;
      try { clearTimeout(timer); await saving; const r = await send(v, true); v.dirty = false; live = null; UI.toast('ยืนยันผลแล้ว กำลังสร้าง PDF…', 'success'); history.replaceState(null, '', url({ v: r.id })); view(r); await makePdf(r).catch((x) => UI.toast('ยืนยันผลแล้ว แต่สร้าง PDF ไม่สำเร็จ: ' + x.message + ' · กดสร้าง PDF อีกครั้งได้', 'warn')); if ($('#ns-sheet')) view(r); } catch (x) { err(x); if (b.isConnected) b.disabled = false; }
    });
    sums(); pic(); say(v.fresh ? '' : 'ร่าง');
  }

  /* ---------- the school's form (แบบบันทึกการนิเทศการจัดการเรียนรู้), two A4 pages ---------- */
  function sheet(v, pic = '') {
    const head = '<tr><th rowspan="2" class="l">รายการประเมิน</th><th colspan="5">ระดับการปฏิบัติ</th><th rowspan="2" class="nt">หมายเหตุ</th></tr><tr>' + PTS.map(([n, l]) => `<th class="p">${l}<br>(${n})</th>`).join('') + '</tr>';
    const rows = (sides) => SIDES.filter(([s]) => sides.includes(s)).map(([s, title, l]) => `<tr class="sd"><td>${title}</td>${'<td></td>'.repeat(5)}<td class="c">${sideSum(v.items, s)} / ${l.length * 5}</td></tr>` + ITEMS.filter((i) => i.s === s).map((i) => `<tr><td>${i.n}. ${esc(i.label)}</td>${PTS.map(([p]) => `<td class="c">${Number(v.items[i.id]) === p ? '✓' : ''}</td>`).join('')}<td class="sm">${esc((v.notes || {})[i.id] || '')}</td></tr>`).join('')).join('');
    const col = PTS.map(([p]) => ITEMS.filter((i) => Number(v.items[i.id]) === p).length * p), t = totalOf(v.items), i = v.info || {}, u = (x) => `<u>&nbsp;${esc(x || '-')}&nbsp;</u>`;
    return `<div class="svq nsq"><div class="hd"><img src="img/school.png" alt=""></div><h2>แบบบันทึกการนิเทศการจัดการเรียนรู้</h2>
      <p><b>ตอนที่ 1 ข้อมูลทั่วไปของผู้รับการนิเทศ</b></p>
      <p>ชื่อผู้รับการนิเทศ ${u(v.name)} ตำแหน่ง ${u(i.position)} วิทยฐานะ ${u(i.rank)}</p><p>ชื่อผู้นิเทศ ${u(v.by_name)} ตำแหน่ง ${u(i.by_position)} วิทยฐานะ ${u(i.by_rank)}</p>
      <p>กลุ่มสาระการเรียนรู้ ${u(v.dept)} ระดับการนิเทศ ${u(LEVEL[v.level])} ภาคเรียนที่ ${u(v.term)}</p><p>รายวิชาที่สอน ${u(v.course)} รหัสวิชา ${u(v.code)} ชั้น ${u(`ม.${v.grade}/${v.room}`)}</p>
      <p>เวลา ${u(`${hm(v.starts).replace(':', '.')} – ${hm(v.ends).replace(':', '.')} น.`)} วัน เดือน ปีที่รับการนิเทศ ${u(longDate(v.day))}${v.place ? ` สถานที่ ${u(v.place)}` : ''}</p>
      <p style="margin-top:3mm"><b>ตอนที่ 2 แบบประเมินสมรรถนะการจัดการเรียนรู้ของผู้รับการนิเทศ</b></p>
      <p><b>คำชี้แจง</b> ให้ผู้นิเทศสังเกตกระบวนการจัดการเรียนรู้ของผู้รับการนิเทศทั้ง 4 ด้าน แล้วทำเครื่องหมาย ✓ ในช่องระดับการปฏิบัติ</p>
      <p>${PTS.map(([n, l]) => `${n} หมายถึง ${l}`).join(' &nbsp;&nbsp; ')}</p><table><tbody>${head}${rows(['s1', 's2'])}</tbody></table></div>
      <div class="svq nsq"><table><tbody>${head}${rows(['s3', 's4'])}
      <tr class="tt"><td>รวม</td>${col.map((x) => `<td class="c">${x || ''}</td>`).join('')}<td></td></tr><tr class="tt"><td>รวมทั้งหมด</td><td colspan="6" class="c">${t} / 100 คะแนน</td></tr><tr class="tt"><td>สรุปผล</td><td colspan="6" class="c">${gradeOf(t)}</td></tr></tbody></table>
      <p style="margin-top:4mm"><b>ตอนที่ 3 ผู้นิเทศบันทึกเพิ่มเติมการนิเทศการจัดการเรียนรู้</b></p><p>สิ่งที่พบจากการสังเกตการจัดการเรียนรู้ในชั้นเรียนของผู้รับการนิเทศ</p><p class="fd">${esc(v.found || '-')}</p>
      ${pic ? `<div class="pics"><img src="${esc(pic)}" alt="ภาพบรรยากาศการจัดการเรียนรู้"></div>` : ''}
      <div class="signs"><div>(ลงชื่อ) ........................................ ผู้นิเทศ<br>(${esc(v.by_name)})</div><div>(ลงชื่อ) ........................................ ผู้รับการนิเทศ<br>(${esc(v.name)})</div></div></div>`;
  }
  // the photo as a local copy, so drawing the PDF never depends on another site's rules
  async function photoOf(v) { if (!v.photo) return ''; const r = await fetch(await signed(v.photo)); if (!r.ok) throw new Error('โหลดภาพไม่สำเร็จ'); return URL.createObjectURL(await r.blob()); }
  const fileName = (v) => `นิเทศ_${v.name}_${LEVEL[v.level]}_${v.day}`.replace(/[\\/:*?"<>|]/g, '_');
  async function makePdf(v) {
    const pic = await photoOf(v);
    try { const blob = await SV.pdfOf(sheet(v, pic), fileName(v) + '.pdf', true), path = `visit/${v.id}/form-${rand()}.pdf`; await upload(path, blob); await Store.rpc('ns_visit_pdf', { p_id: v.id, p_path: path }); v.pdf = path; } finally { if (pic) URL.revokeObjectURL(pic); }
  }
  async function view(v) {
    const can = v.mine || admin(), back = v.mine ? 'visit' : v.user_id === Store.profile.id ? 'mine' : 'status';
    let pic = ''; const show = () => { const b = $('#ns-sheet'); if (b) b.innerHTML = sheet(v, pic); };
    out(back, `<a class="btn ghost" href="${esc(url({ tab: back }))}">${icon('arrow-left', 'i16')}กลับ</a>
      ${card(`<div class="lp-head"><div><h3 style="margin:0">${esc(v.name)}</h3><div class="muted small">${esc([v.code, v.course].filter(Boolean).join(' '))} · ม.${v.grade}/${v.room} · ${fmtDate(v.day)}</div><div class="small">ผู้นิเทศ ${esc(v.by_name)} ${lvBadge(v.level)}</div></div><div><b style="font-size:22px">${v.total}/100</b> <span class="badge b-success">${gradeOf(v.total)}</span></div></div>
        <div class="fu-acts">${v.pdf ? `<button type="button" class="btn primary" id="ns-dl">${icon('download', 'i16')}ดาวน์โหลด PDF</button>` : can ? `<button type="button" class="btn primary" id="ns-mk">${icon('file-plus-2', 'i16')}สร้าง PDF</button>` : '<span class="muted small">PDF กำลังสร้าง ลองเปิดใหม่ภายหลัง</span>'}<button type="button" class="btn secondary" id="ns-pr">${icon('printer', 'i16')}พิมพ์</button>${admin() && H.on ? `<button type="button" class="btn accent" id="ns-re">${icon('undo-2', 'i16')}เปิดให้แก้</button>` : ''}</div>`)}
      ${card('<div class="sv-preview" id="ns-sheet"></div>')}`, true);
    show(); photoOf(v).then((u) => { pic = u; show(); }, () => {});
    if ($('#ns-dl')) $('#ns-dl').addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await fetch(await signed(v.pdf)); if (!r.ok) throw new Error('โหลด PDF ไม่สำเร็จ'); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = fileName(v) + '.pdf'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); } catch (x) { err(x); } finally { b.disabled = false; } });
    if ($('#ns-mk')) $('#ns-mk').addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { await makePdf(v); UI.toast('สร้าง PDF แล้ว', 'success'); view(v); } catch (x) { err(x); if (b.isConnected) b.disabled = false; } });
    $('#ns-pr').addEventListener('click', () => SUB.printSheet(sheet(v, pic), fileName(v)));
    if ($('#ns-re')) $('#ns-re').addEventListener('click', () => UI.dialog({ title: 'เปิดให้ผู้นิเทศแก้ผล', submitLabel: 'เปิดให้แก้', body: `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>ผลนี้จะกลับเป็นร่างและไม่นับจนกว่า ${esc(v.by_name)} จะยืนยันใหม่</div></div><div class="field" style="margin-top:10px"><label for="nr-n">เหตุผล</label><textarea class="input" id="nr-n" name="note" rows="3" maxlength="300" required></textarea></div>`,
      onSubmit: async (x) => { await Store.rpc('ns_visit_reopen', { p_id: v.id, p_note: x.note }); UI.toast('เปิดให้แก้แล้ว ผู้นิเทศได้รับแจ้งเตือน', 'success'); App.go(url({ tab: 'status' })); } }));
  }

  /* ---------- ติดตามการนิเทศ ---------- */
  async function status(q) {
    const S = await Store.rpc('ns_status', { p_term: H.term }), by = new Map(); S.visits.forEach((v) => by.set(v.user_id, [...(by.get(v.user_id) || []), v]));
    const all = S.people.map((p) => ({ ...p, v: by.get(p.id) || [], s: sumUp(by.get(p.id) || []) })), depts = [...new Set(all.map((p) => p.dept))], dp = depts.includes(q.get('dept')) ? q.get('dept') : '', st = q.get('st') || '';
    const inDept = all.filter((p) => !dp || p.dept === dp), F = { some: (p) => p.s.done > 0, pass: (p) => p.s.pass, wait: (p) => !p.s.pass, nodoc: (p) => !p.plan || !p.media }, rows = F[st] ? inDept.filter(F[st]) : inDept;
    const pc = (n) => (inDept.length ? Math.round(n / inDept.length * 100) : 0), go = (o) => url({ tab: 'status', ...(dp ? { dept: dp } : {}), ...o });
    const stat = (k, l, tone, ic) => { const n = k ? inDept.filter(F[k]).length : inDept.length; return `<a class="stat card link ${st === k ? 'on' : ''}" href="${esc(go(k ? { st: k } : {}))}"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${l}</div><div class="val">${n}<small> คน${k ? ` (${pc(n)}%)` : ''}</small></div></a>`; };
    out('status', `${roundLine()}<div class="cards-row" style="margin-top:12px">${stat('', 'ครูทั้งหมด', '', 'users')}${stat('some', 'ได้รับการนิเทศแล้ว', 'blue', 'clipboard-check')}${stat('pass', 'ผ่านเงื่อนไข 2 ใน 3', 'green', 'circle-check')}${stat('wait', 'ยังไม่ครบตามเงื่อนไข', 'amber', 'hourglass')}${stat('nodoc', 'ส่งแผนหรือสื่อไม่ครบ', 'red', 'file-x')}</div>
      ${card(`<div class="fu-row">${depts.length > 1 ? `<div class="field" style="flex:1 1 220px"><label for="ns-sd">กลุ่มสาระ</label><select class="input" id="ns-sd"><option value="">ทุกกลุ่มสาระ</option>${depts.map((d) => `<option ${d === dp ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>` : ''}<div class="field" style="flex:1 1 240px"><label for="ns-sq">ค้นหาชื่อครู</label><input class="input" id="ns-sq" type="search"></div></div>
        <div class="tbl-wrap" style="margin-top:10px"><table class="tbl" id="ns-t"><thead><tr><th>ครู</th><th>แผน / สื่อ</th>${LV.map((k) => `<th>${LEVEL[k]}</th>`).join('')}<th>เฉลี่ย</th><th>สถานะ</th><th></th></tr></thead><tbody>${rows.map((p) => `<tr><td><b>${esc(p.name)}</b><div class="muted small">${esc(p.dept)}</div></td><td>${p.plan} / ${p.media}</td>${LV.map((k) => `<td>${p.s.lv[k].n ? num2(p.s.lv[k].avg) + (p.s.lv[k].n > 1 ? ` <span class="muted small">(${p.s.lv[k].n} ครั้ง)</span>` : '') : '—'}</td>`).join('')}<td><b>${num2(p.s.avg)}</b></td><td>${passBadge(p.s)}</td><td><button type="button" class="btn secondary" data-who="${esc(p.id)}">ดู</button></td></tr>`).join('') || `<tr><td colspan="8">${UI.empty('ไม่มีรายชื่อ', 'users')}</td></tr>`}</tbody></table></div>`)}`);
    if ($('#ns-sd')) $('#ns-sd').addEventListener('change', (e) => App.go(url({ tab: 'status', ...(e.target.value ? { dept: e.target.value } : {}), ...(st ? { st } : {}) })));
    $('#ns-sq').addEventListener('input', (e) => { const x = e.target.value.trim().toLowerCase(); UI.filterRows($('#ns-t'), (r) => !x || r.textContent.toLowerCase().includes(x)); });
    $('#ns-t').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-who]'); if (!b) return; const p = all.find((x) => x.id === b.dataset.who);
      try {
        const t = await Store.rpc('ns_teacher', { p_term: H.term, p_user: p.id });
        const d = UI.dialog({ title: p.name, size: 'lg', body: `<div class="lp-head"><span class="muted small">${esc(p.dept)} · ภาคเรียน ${esc(H.term)}</span>${passBadge(p.s)}</div>${levelBoxes(p.s)}<div class="rs-list" style="margin-top:12px">${p.v.map((v) => visitItem(v, 'by')).join('') || '<div class="muted small">ยังไม่มีผลที่ยืนยันแล้ว</div>'}</div><h4 class="ev-side">เอกสารที่ส่ง</h4>${docList(t.docs, false)}`, footer: '<button type="button" class="btn ghost" data-close>ปิด</button>' + (p.v.length ? `<button type="button" class="btn blue" id="nw-one">${icon('printer', 'i16')}รายงานรายบุคคล</button>` : '') });
        if ($('#nw-one', d.form)) $('#nw-one', d.form).addEventListener('click', () => NSR.printOne(KIT, H.term, p, p.v));
        UI.refreshIcons(); bindFiles(d.form); $$('a[href^="#/ns"]', d.form).forEach((a) => a.addEventListener('click', () => $('[data-close]', d.form).click()));
      } catch (x) { err(x); }
    });
  }

  /* ---------- ตั้งค่า ---------- */
  function settings() {
    const y = new Date().getFullYear() + 543, r0 = (r) => `<div class="rs-item"><div class="rs-main"><b>ภาคเรียน ${esc(r.term)}</b> <span class="badge ${r.open ? 'b-success' : 'b-neutral'}">${r.open ? 'เปิด' : 'ปิด'}</span><div class="muted small">${r.starts || r.ends ? `${r.starts ? fmtDate(r.starts) : '…'} – ${r.ends ? fmtDate(r.ends) : '…'}` : 'ยังไม่กำหนดวัน'}</div></div><div class="rs-act"><button type="button" class="btn secondary" data-r="${esc(r.term)}">${icon('pencil', 'i16')}แก้ไข</button></div></div>`;
    out('settings', `${card(`<div class="lp-head"><h3 style="margin:0">รอบการนิเทศ</h3><button type="button" class="btn primary" data-r="">${icon('plus', 'i16')}เพิ่มภาคเรียน</button></div><div class="muted small">ภาคเรียนละ 1 รอบ · ครูส่งเอกสารและผู้นิเทศบันทึกผลได้เฉพาะรอบที่เปิดและอยู่ในช่วงวันที่</div><div class="rs-list" style="margin-top:10px">${H.rounds.map(r0).join('')}</div>`)}
      ${card(`<h3 style="margin:0">ใครนิเทศใครได้</h3><ul style="margin:8px 0 0;padding-left:1.3em"><li><b>ผู้บริหาร</b> = บัญชีบทบาทผู้บริหาร นิเทศได้ทุกกลุ่มสาระ</li><li><b>หัวหน้ากลุ่มสาระ</b> = ตั้งที่ จัดสอนแทน → ตั้งค่า</li><li><b>เพื่อนครู</b> = ครูที่ระบุกลุ่มสาระเดียวกัน</li><li><b>หัวหน้างานนิเทศภายใน</b> = ผู้ดูแลเมนูนี้ ผู้ดูแลเว็บตั้งที่ ผู้ดูแลเว็บ → ผู้ดูแลแต่ละเมนู</li></ul>`)}`);
    $$('[data-r]').forEach((b) => b.addEventListener('click', () => {
      const r = H.rounds.find((x) => x.term === b.dataset.r) || {};
      UI.dialog({ title: r.term ? 'รอบภาคเรียน ' + r.term : 'เพิ่มภาคเรียน', body: `<div class="field"><label for="nr-t">ภาคเรียน / ปีการศึกษา</label><input class="input" id="nr-t" name="term" maxlength="6" required placeholder="เช่น 1/${y + 1}" value="${esc(r.term || '')}" ${r.term ? 'readonly' : ''}></div>
        <div class="form-grid"><div class="field"><label for="nr-s">วันเริ่มต้น</label><input class="input" id="nr-s" type="date" name="starts" value="${esc(r.starts || '')}"></div><div class="field"><label for="nr-e">วันสิ้นสุด</label><input class="input" id="nr-e" type="date" name="ends" value="${esc(r.ends || '')}"></div></div>
        <label class="ev-opt"><input type="checkbox" id="nr-o" ${r.open ? 'checked' : ''}><span>เปิดระบบการนิเทศรอบนี้</span></label>`,
        onSubmit: async (v) => { await Store.rpc('ns_round_save', { p: { ...v, open: $('#nr-o').checked } }); UI.toast('บันทึกแล้ว', 'success'); H = await Store.rpc('ns_home', { p_term: H.term }); settings(); } });
    }));
  }

  window.NS = { page, _test: { sumUp, gradeOf, missing, sheet, totalOf, sideSum, ITEMS, SIDES, overlaps, actsOf, roomOf, KIT } };
})();
