/* สมุดคะแนน / ปพ.5 (owner, 25 Dec 2026): one book per teacher, term and subject. Tab of TK Follow Up (js/followup.js calls GB.page and lends its helpers as L).
   ก่อนเรียน / กลางภาค are the same scores as in the follow-up report (fu_report_save writes them into the book). The grade is always worked out here, never stored. */
(function () {
  const { esc, icon, fmtDate } = UI, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const PART = [['pre', 'ก่อนเรียน'], ['mid', 'กลางภาค'], ['post', 'หลังกลางภาค'], ['final', 'ปลายภาค']], KEYS = [...PART, ['transfer', 'เทียบโอน']], GRADES = [4, 3.5, 3, 2.5, 2, 1.5, 1, 0, 'ร', 'มส.'];
  const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v)), r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  let L = null, B = null;   // B = the open book; B.students carry the typed values

  /* ---------- pure helpers (tests) ---------- */
  // the school's own steps (ตย.ปพ.5): up to 49 = 0, 54 = 1 … over 79 = 4
  const gradeOf = (t) => (t > 79 ? 4 : t > 74 ? 3.5 : t > 69 ? 3 : t > 64 ? 2.5 : t > 59 ? 2 : t > 54 ? 1.5 : t > 49 ? 1 : 0);
  // a subject without credit (แนะแนว …) is ผ / มผ, never a grade. full.zero says so everywhere a book is counted
  const PF = ['ผ', 'มผ'], PFN = { 'ผ': 'ผ่าน', 'มผ': 'ไม่ผ่าน' }, resultsOf = (full) => (full.zero ? PF : GRADES), full0 = (b) => Object.assign(b.full, { zero: !(Number(b.credit) > 0) });
  // one student: kept = ก่อน + กลางภาค + หลัง, total, grade. A part with a full score that is still empty = no grade yet, never a zero
  function result(p, full) {
    const v = (k) => num(p[k]), sum = (l) => (l.every((k) => v(k) == null) ? null : r2(l.reduce((a, k) => a + (v(k) || 0), 0)));
    const kept = sum(['pre', 'mid', 'post']), total = sum(['pre', 'mid', 'post', 'final', 'transfer']), ready = PART.reduce((a, [k]) => a + (num(full[k]) || 0), 0) === 100 && PART.every(([k]) => !num(full[k]) || v(k) != null);
    if (full.zero) return { kept, total, grade: p.flag && p.flag !== 'ผ' ? 'มผ' : 'ผ' };   // passes unless the teacher says not
    return { kept, total, grade: (PF.includes(p.flag) ? null : p.flag) || (ready ? gradeOf(total) : null) };
  }
  function stats(list, full) {
    const res = list.map((p) => ({ ...p, ...result(p, full) })), keys = ['pre', 'mid', 'post', 'kept', 'final', 'total'], F = { ...full, kept: ['pre', 'mid', 'post'].reduce((a, k) => a + (num(full[k]) || 0), 0), total: PART.reduce((a, [k]) => a + (num(full[k]) || 0), 0) }, col = {};
    [...keys, 'grade'].forEach((k) => {
      const l = res.map((p) => (k === 'grade' && typeof p.grade !== 'number' ? null : num(p[k]))).filter((x) => x != null), n = l.length, s = l.reduce((a, x) => a + x, 0), m = n ? s / n : null;
      col[k] = { n, sum: n ? r2(s) : null, avg: m, sd: n > 1 ? Math.sqrt(l.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) : null, pct: m != null && (k === 'grade' ? 4 : F[k]) ? m * 100 / (k === 'grade' ? 4 : F[k]) : null };
    });
    const t = res.map((p) => p.total).filter((x) => x != null), count = Object.fromEntries(resultsOf(full).map((g) => [g, res.filter((p) => p.grade === g).length]));
    return { res, col, count, all: res.length, wait: res.filter((p) => p.grade == null).length, max: t.length ? Math.max(...t) : null, min: t.length ? Math.min(...t) : null, F };
  }
  const f2 = (x) => (x == null ? '—' : x.toFixed(2)), show = (x) => (x == null ? '' : String(x));

  /* ---------- list ---------- */
  async function page(q, H, lib) {
    L = lib;
    if (q.get('b')) return book(q.get('b'), H);
    const term = H.rounds.find((r) => r.id === H.round).term, l = await Store.rpc('fu_books', { p_term: term }), mine = l.filter((x) => x.mine), others = l.filter((x) => !x.mine);
    const open = (x, t) => `<a class="btn ${t === 'ดู' ? 'secondary sm' : 'primary'}" href="#/fu?tab=book&b=${esc(x.id)}">${t}</a>`;
    L.out('book', `${L.card(`<div class="lp-head"><h3 style="margin:0">สมุดคะแนนของฉัน</h3>${H.rooms.length ? `<button class="btn primary" id="gb-new">${icon('plus', 'i16')}เปิดสมุดคะแนนวิชาอื่น</button>` : ''}</div>
        <div class="muted small">ภาคเรียนที่ ${esc(term)} · 1 เล่ม = 1 วิชา รวมทุกห้องที่สอน · วิชา ห้อง และคะแนนก่อนเรียน / กลางภาคที่ตั้งไว้ในรายงานของฉัน มาอยู่ที่นี่เอง</div>
        <div class="rs-list" style="margin-top:12px">${mine.map((x) => `<div class="rs-item"><div class="rs-main"><b>${esc(x.code)} ${esc(x.course)}</b><div class="small">${esc(L.roomsText(x.rooms))}</div><div class="muted small">${x.id ? `${Number(x.credit) > 0 ? `กรอกปลายภาคแล้ว ${x.done} / ${x.n} คน` : `ไม่มีหน่วยกิต · ผ่านอัตโนมัติ ${x.n} คน ยกเว้นคนที่เลือก มผ`} · แก้ล่าสุด ${fmtDate(x.updated_at, true)}` : `จากรายงานของฉัน · นักเรียน ${x.n} คน`}</div></div><div class="rs-act">${x.id ? open(x, 'เปิด') : `<button type="button" class="btn primary" data-gb-src="${esc(x.course_id)}">เปิด</button>`}</div></div>`).join('') || UI.empty(H.rooms.length ? 'ยังไม่มีสมุดคะแนน กดปุ่มด้านบนเพื่อเริ่ม' : 'ยังไม่พบห้องที่คุณสอนในตารางสอน แจ้งหัวหน้ากลุ่มสาระหรืองานวัดผลให้เพิ่มห้อง', 'book-open')}</div>`)}
      ${others.length ? L.card(`<h3 style="margin:0">สมุดคะแนนของครู (${others.length})</h3><div class="muted small">ดูได้อย่างเดียว</div><div class="field" style="max-width:320px;margin:10px 0"><label for="gb-q">ค้นหาครู วิชา หรือกลุ่มสาระ</label><input class="input" id="gb-q" type="search"></div>
        <div class="tbl-wrap"><table class="tbl" id="gb-o"><thead><tr><th>ครู</th><th>กลุ่มสาระ</th><th>วิชา</th><th>ห้อง</th><th>กรอกปลายภาคแล้ว</th><th></th></tr></thead><tbody>${others.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.dept || '—')}</td><td>${esc(x.code)} ${esc(x.course)}</td><td>${esc(L.roomsText(x.rooms))}</td><td>${x.done} / ${x.n}</td><td>${open(x, 'ดู')}</td></tr>`).join('')}</tbody></table></div>`, 'style="margin-top:12px"') : ''}`);
    if ($('#gb-new')) $('#gb-new').addEventListener('click', () => bookDialog({ ...H, courses: H.courses.filter((c) => !mine.some((x) => x.course_id === c.id)) }, term, null));
    $$('[data-gb-src]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { App.go('#/fu?tab=book&b=' + (await Store.rpc('fu_book_open', { p_term: term, p_course: b.dataset.gbSrc }))); } catch (e) { b.disabled = false; L.err(e); } }));
    if ($('#gb-q')) $('#gb-q').addEventListener('input', (e) => { const t = e.target.value.trim().toLowerCase(); UI.filterRows($('#gb-o'), (tr) => !t || tr.textContent.toLowerCase().includes(t)); });
  }
  function bookDialog(H, term, b) {
    const rooms = [...new Set([...H.rooms, ...(b ? b.rooms : [])])].sort(L.byRoom);
    const d = UI.dialog({ title: b ? 'แก้วิชาและห้อง' : 'เปิดสมุดคะแนนวิชาใหม่', submitLabel: b ? 'บันทึก' : 'เปิดสมุดคะแนน', body: `<div class="field"><label for="gb-c">รายวิชา</label><div class="find-sel"><select class="input" id="gb-c" aria-label="เลือกรายวิชา" data-find="พิมพ์รหัส ชื่อวิชา หรือกลุ่มสาระ"><option value="">+ เลือกรายวิชา</option>${L.cSort(H.courses, H.dept).map((x) => `<option value="${esc(x.id)}" ${b && x.id === b.course_id ? 'selected' : ''}>${esc(L.cText(x))} · ${Number(x.credit).toFixed(1)} หน่วยกิต</option>`).join('')}</select></div><div class="help">ไม่มีวิชาในรายการ เพิ่มได้ที่แท็บ รายงานของฉัน → เพิ่มรายงานวิชา</div></div>
      <div class="field" style="margin-top:12px"><label>ห้องที่สอนวิชานี้</label><div class="fu-rooms">${rooms.map((x) => `<label class="ev-opt"><input type="checkbox" value="${esc(x)}" ${b && b.rooms.includes(x) ? 'checked' : ''}><span>ม.${esc(x)}</span></label>`).join('')}</div>${b ? '<div class="help">เอาห้องออกแล้วคะแนนไม่หาย เพิ่มห้องกลับมาคะแนนก็กลับมา</div>' : ''}</div>`,
      onSubmit: async () => {
        const course = $('#gb-c', d.form).value, l = $$('.fu-rooms input:checked', d.form).map((x) => x.value); if (!course) throw new Error('เลือกรายวิชา'); if (!l.length) throw new Error('เลือกห้องอย่างน้อย 1 ห้อง');
        const r = await Store.rpc('fu_book_save', { p: { id: b ? b.id : null, seen: b ? b.updated_at : null, term, course, rooms: l } });
        if (b) { B = { ...r, room: B && B.room }; draw(H); } else App.go('#/fu?tab=book&b=' + r.id);
      } });
  }

  /* ---------- one book ---------- */
  async function book(id, H) { const r = await Store.rpc('fu_book', { p_id: id }); B = { ...r, room: null }; draw(H); }
  const roomOf = (p) => `${p.grade}/${p.room}`, inRoom = (x) => B.students.filter((p) => roomOf(p) === x);
  function draw(H) {
    const f = full0(B), own = B.mine, total = () => PART.reduce((a, [k]) => a + (num(f[k]) || 0), 0), rooms = [...B.rooms].sort(L.byRoom); if (!rooms.includes(B.room)) B.room = rooms[0];
    const manual = PART.filter(([k]) => !f.set[k]), me = B;
    L.out('book', `<a class="btn ghost" href="#/fu?tab=book${H.round ? '&r=' + esc(H.round) : ''}">${icon('arrow-left', 'i16')}สมุดคะแนนทั้งหมด</a>
      ${L.card(`<div class="lp-head"><h3 style="margin:0">${esc(B.code)} ${esc(B.course)}</h3>${own ? `<button class="btn secondary sm" id="gb-ed">${icon('pencil', 'i16')}แก้วิชา / ห้อง</button>` : '<span class="badge b-neutral">ดูอย่างเดียว</span>'}</div><div class="muted small">${esc(B.name)} · ภาคเรียนที่ ${esc(B.term)} · ${Number(B.credit).toFixed(1)} หน่วยกิต · ${esc(L.roomsText(B.rooms))}</div>
        <div class="gb-full" ${f.zero ? 'hidden' : ''}>${PART.map(([k, n]) => (own && !f.set[k] ? `<label>${n} เต็ม<input class="input" data-full="${k}" type="number" inputmode="decimal" min="1" max="500" step="0.01" value="${num(f[k]) ?? ''}"></label>` : `<span>${n} เต็ม <b>${num(f[k]) ?? '—'}</b></span>`)).join('')}<span id="gb-sum"></span></div>
        <div class="muted small" id="gb-hint"></div>
        <div class="fu-tabs" style="margin-top:14px">${rooms.map((x) => `<button type="button" class="btn ${x === B.room ? 'primary' : 'secondary'}" data-gr="${esc(x)}" aria-pressed="${x === B.room}">ม.${esc(x)} <small></small></button>`).join('')}</div>
        <div class="fu-acts">${own && !f.zero ? `<button type="button" class="btn primary" id="gb-fill">${icon('list-checks', 'i16')}ใส่คะแนนทั้งห้อง</button>${L.undoBtn}<button type="button" class="btn secondary" id="gb-up">${icon('file-up', 'i16')}อัปโหลด Excel</button><input type="file" id="gb-f" accept=".xlsx,.xls,.csv" hidden>` : ''}<button type="button" class="btn secondary" id="gb-x">${icon('file-down', 'i16')}ส่งออก ปพ.5 (Excel)</button><button type="button" class="btn blue" id="gb-p">${icon('printer', 'i16')}พิมพ์ห้องนี้</button><button type="button" class="btn secondary" id="gb-pc">${icon('printer', 'i16')}พิมพ์ปก ปพ.5</button><button type="button" class="btn secondary" id="gb-pa">${icon('printer', 'i16')}พิมพ์ทั้งเล่ม (ปก + ทุกห้อง)</button></div>
        ${own && f.zero ? '<div class="muted small as-say" style="margin-top:6px">บันทึกให้อัตโนมัติ</div>' : own ? '<div class="muted small" style="margin-top:6px">พิมพ์แล้วกด Enter ไปคนถัดไป · วางจาก Excel ได้ (Ctrl+V) · ไฟล์ที่ส่งออก กรอกแล้วอัปโหลดกลับได้ · <span class="as-say">บันทึกให้อัตโนมัติ</span></div>' : ''}
        ${own && !f.zero ? `<div class="notice info" style="margin-top:10px">${icon('info', 'i16')}<div>คะแนนก่อนเรียน กลางภาค และหลังกลางภาค ดึงจาก <a href="#/fu">รายงานของฉัน</a> · กรอกที่รายงานหรือที่นี่ก็ได้ อีกที่จะได้คะแนนเดียวกัน${B.students.some((p) => ['pre', 'mid', 'post'].some((k) => num(p[k]) != null)) ? '' : ' · <b>วิชานี้ยังไม่มีคะแนนในรายงาน</b>'}</div></div>` : ''}
        <div class="gb-box" id="gb-box"></div>
        ${own ? `<div class="fu-foot"><span class="muted small as-say" id="fu-dirty"></span><button type="button" class="btn ghost" id="gb-del">${icon('trash-2', 'i16')}ลบสมุดคะแนน</button><button type="button" class="btn primary" id="gb-save">${icon('save', 'i16')}บันทึกคะแนน</button></div>` : ''}`, 'style="margin-top:12px"')}`);
    const save = (b) => Store.rpc('fu_book_save', { p: { id: b.id, seen: b.updated_at, ...(manual.length ? { full: Object.fromEntries(PART.map(([k]) => [k, num(f[k])])) } : {}), rows: b.students.map((p) => ({ s: p.id, pre: p.pre, mid: p.mid, post: p.post, final: p.final, transfer: p.transfer, flag: p.flag, note: p.note })) } });
    const dirty = () => { B.dirty = true; L.autosave(async () => { me.dirty = false; try { me.updated_at = (await save(me)).updated_at; } catch (x) { me.dirty = true; throw x; } }); }; if (own && B.dirty) dirty();
    const head = () => {
      const t = total(), miss = PART.filter(([k]) => !num(f[k])).map(([, n]) => n);
      $('#gb-sum').innerHTML = `รวม <b class="${t === 100 ? '' : 'fu-bad'}">${r2(t)}</b> / 100`;
      $('#gb-hint').textContent = f.zero ? 'วิชานี้ไม่มีหน่วยกิต ทุกคนได้ ผ (ผ่าน) อัตโนมัติ เปลี่ยนเฉพาะคนที่ไม่ผ่านเป็น มผ · ใช้ผลเดียวกับรายงานของฉัน' : t === 100 ? (manual.length ? '' : 'คะแนนเต็มตั้งโดยกลุ่มสาระ') : `คะแนนเต็มรวมกันต้องได้ 100 ระบบจึงตัดเกรดให้${miss.length ? ' · ยังไม่มีคะแนนเต็มของ ' + miss.join(' / ') : ''}${manual.length ? ' · ตั้งให้ทั้งกลุ่มได้ที่แท็บ ตั้งค่า' : ''}`;
    };
    const tabs = () => $$('[data-gr]').forEach((b) => { const l = inRoom(b.dataset.gr); $('small', b).textContent = `${l.filter((p) => result(p, f).grade != null).length}/${l.length}`; });
    const line = (tr) => { if (f.zero) return; const p = B.students.find((x) => x.id === tr.dataset.s), r = result(p, f); $('[data-o=kept]', tr).textContent = show(r.kept); $('[data-o=total]', tr).textContent = show(r.total); $('[data-o=grade]', tr).textContent = show(r.grade); KEYS.forEach(([k]) => { const i = $(`[data-k=${k}]`, tr); if (i) i.classList.toggle('over', num(f[k]) != null && num(p[k]) > num(f[k])); }); };
    const foot = () => {
      const s = stats(inRoom(B.room), f), c = ['pre', 'mid', 'post', 'kept', 'final', '', 'total', 'grade'], row = (n, g) => `<tr><th colspan="2">${n}</th>${c.map((k) => `<td>${k ? g(s.col[k], k) : ''}</td>`).join('')}<td colspan="2"></td></tr>`;
      if (!f.zero) $('#gb-box tfoot').innerHTML = row('ค่าเฉลี่ย', (x) => f2(x.avg)) + row('S.D.', (x) => f2(x.sd)) + row('ร้อยละ', (x) => f2(x.pct));
      $('#gb-cnt').innerHTML = `${resultsOf(f).map((g) => `<span>เกรด ${g} <b>${s.count[g]}</b></span>`).join('')}<span>สูงสุด <b>${show(s.max) || '—'}</b></span><span>ต่ำสุด <b>${show(s.min) || '—'}</b></span>${s.wait ? `<span class="fu-bad">ยังไม่มีเกรด <b>${s.wait}</b></span>` : ''}`;
      if (f.zero) $('#gb-cnt').innerHTML = PF.map((g) => `<span>${PFN[g]} <b>${s.count[g]}</b> คน</span>`).join('');
    };
    const grid = () => {
      if (f.zero) {
        $('#gb-box').innerHTML = `<table class="gb-t pfz"><thead><tr><th>ที่</th><th>ชื่อ-นามสกุล</th><th>ผล</th><th>หมายเหตุ</th></tr></thead><tbody>${inRoom(B.room).map((p) => { const no = result(p, f).grade === 'มผ'; return `<tr data-s="${esc(p.id)}"><td>${p.no ?? '—'}</td><td class="nm">${esc(p.name)}<small>${esc(p.id)}</small></td><td>${own ? `<select class="input pf" data-k="flag" aria-label="ผล ${esc(p.name)}"><option value="">ผ</option><option value="มผ" ${no ? 'selected' : ''}>มผ</option></select>` : no ? 'มผ' : 'ผ'}</td><td class="nt">${own ? `<input class="input" data-k="note" maxlength="100" value="${esc(p.note || '')}" aria-label="หมายเหตุ ${esc(p.name)}">` : esc(p.note || '')}</td></tr>`; }).join('') || `<tr><td colspan="4">${UI.empty('ไม่มีรายชื่อในห้องนี้', 'users')}</td></tr>`}</tbody></table>`;
        foot(); tabs(); return;
      }
      const cell = (p, k, n) => (own ? `<input class="input" data-k="${k}" type="number" inputmode="decimal" min="0" step="any" value="${esc(show(num(p[k]) ?? p[k]))}" aria-label="${n} ${esc(p.name)}">` : esc(show(num(p[k]))));
      $('#gb-box').innerHTML = `<table class="gb-t"><thead><tr><th>ที่</th><th>ชื่อ-นามสกุล</th>${PART.slice(0, 3).map(([k, n]) => `<th>${n}<small>${num(f[k]) ?? '—'}</small></th>`).join('')}<th>รวมเก็บ<small>${r2(total() - (num(f.final) || 0))}</small></th><th>ปลายภาค<small>${num(f.final) ?? '—'}</small></th><th>เทียบโอน</th><th>รวม<small>${r2(total())}</small></th><th>เกรด</th><th>ร / มส.</th><th>หมายเหตุ</th></tr></thead>
        <tbody>${inRoom(B.room).map((p) => `<tr data-s="${esc(p.id)}"><td>${p.no ?? '—'}</td><td class="nm">${esc(p.name)}<small>${esc(p.id)}</small></td>${PART.slice(0, 3).map(([k, n]) => `<td>${cell(p, k, n)}</td>`).join('')}<td data-o="kept"></td><td>${cell(p, 'final', 'ปลายภาค')}</td><td>${cell(p, 'transfer', 'เทียบโอน')}</td><td data-o="total"></td><td data-o="grade"></td>
          <td>${own ? `<select class="input" data-k="flag" aria-label="ผล ${esc(p.name)}">${['', 'ร', 'มส.'].map((x) => `<option value="${x}" ${x === (p.flag || '') ? 'selected' : ''}>${x || '—'}</option>`).join('')}</select>` : esc(p.flag || '')}</td><td class="nt">${own ? `<input class="input" data-k="note" maxlength="100" value="${esc(p.note || '')}" aria-label="หมายเหตุ ${esc(p.name)}">` : esc(p.note || '')}</td></tr>`).join('') || `<tr><td colspan="12">${UI.empty('ไม่มีรายชื่อในห้องนี้', 'users')}</td></tr>`}</tbody><tfoot></tfoot></table>`;
      $$('#gb-box tr[data-s]').forEach(line); foot(); tabs();
    };
    $('#gb-box').insertAdjacentHTML('afterend', '<div class="gb-cnt" id="gb-cnt"></div>');
    const all = () => { head(); grid(); UI.refreshIcons(); }; all();
    $$('[data-gr]').forEach((b) => b.addEventListener('click', () => { B.room = b.dataset.gr; $$('[data-gr]').forEach((x) => { const on = x === b; x.className = 'btn ' + (on ? 'primary' : 'secondary'); x.setAttribute('aria-pressed', on); }); grid(); }));
    $('#gb-p').addEventListener('click', () => print([B.room], false)); $('#gb-pc').addEventListener('click', () => print([], true)); $('#gb-pa').addEventListener('click', () => print(rooms, true));
    $('#gb-x').addEventListener('click', async (e) => { const b = e.currentTarget; if (!(await complete('ส่งออก ปพ.5 (Excel)', 'ส่งออกเลย'))) return; if (B.dirty) UI.toast('ส่งออกจากคะแนนบนหน้าจอ ซึ่งยังไม่ได้บันทึก', 'warn'); b.disabled = true; try { await excel(rooms); } catch (x) { L.err(x); } finally { b.disabled = false; } });
    if (!own) return;
    $$('[data-full]').forEach((i) => { i.addEventListener('input', () => { f[i.dataset.full] = num(i.value); dirty(); head(); }); i.addEventListener('change', grid); });
    const box = $('#gb-box'), set = (el) => { const tr = el.closest('tr[data-s]'); if (!tr || !el.dataset.k) return null; B.students.find((x) => x.id === tr.dataset.s)[el.dataset.k] = el.value; dirty(); line(tr); return tr; };
    box.addEventListener('input', (e) => set(e.target)); box.addEventListener('change', (e) => { if (set(e.target)) { foot(); tabs(); } });
    box.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || !e.target.dataset.k) return; e.preventDefault(); const l = $$(`[data-k="${e.target.dataset.k}"]`, box), n = l[l.indexOf(e.target) + 1]; if (n) { n.focus(); if (n.select) n.select(); } else e.target.blur(); });
    const ids = () => new Set(B.students.map((p) => p.id)), max = () => ({ ...Object.fromEntries(PART.map(([k]) => [k, num(f[k])])), transfer: 100 });
    const put = async (P, k0, here, at) => {
      const sheet = Object.fromEntries(B.students.map((p) => [p.id, p]));
      if (await L.applyScores(P, { key: 'book|' + B.id, keys: KEYS, k0, here, at, sheet, max: max(), alive: () => B === me && !!$('#gb-box') })) { B.students = B.students.map((p) => sheet[p.id]); dirty(); grid(); L.undoUi('book|' + B.id); }
    };
    box.addEventListener('paste', (e) => {
      const k = e.target.dataset.k, text = e.clipboardData ? e.clipboardData.getData('text') : '', k0 = KEYS.findIndex(([x]) => x === k); if (k0 < 0 || !/[\t\n]/.test(text.trim())) return;
      e.preventDefault(); const P = L.parsePaste(text, KEYS.length - k0, ids()), here = inRoom(B.room);   // from the clicked column to the right
      if (P.byId) return UI.toast('ข้อมูลที่มีรหัสนักเรียนให้ใช้ปุ่ม อัปโหลด Excel · การวางใช้เฉพาะช่องคะแนน', 'warn');
      if (P.rows[0] && P.rows[0].v.length > KEYS.length - k0) return UI.toast('คัดลอกมาหลายคอลัมน์เกินไป คัดลอกเฉพาะช่องคะแนน', 'warn');
      if (k0 < 4 && P.rows[0] && k0 + P.rows[0].v.length > 3 && k0 < 3) return UI.toast('วางข้ามช่อง รวมเก็บ ไม่ได้ วางคะแนนเก็บกับปลายภาคแยกกัน', 'warn');
      put(P, k0, here, here.findIndex((p) => p.id === e.target.closest('tr').dataset.s));
    });
    const cell = () => { const by = new Map(B.students.map((p) => [p.id, p])); return { key: 'book|' + B.id, get: (i, k) => (by.get(i) || {})[k], put: (i, k, v) => { by.get(i)[k] = v; }, done: () => { dirty(); grid(); L.undoUi('book|' + B.id); } }; };
    if (!f.zero) { $('#gb-fill').addEventListener('click', () => L.fillRoom({ ...cell(), room: B.room, list: inRoom(B.room), keys: PART, max: max() })); $('#fill-undo').addEventListener('click', () => L.undoFill(cell())); L.undoUi('book|' + B.id);
    $('#gb-up').addEventListener('click', () => $('#gb-f').click());
    $('#gb-f').addEventListener('change', async (e) => {
      const x = e.target.files[0]; e.target.value = ''; if (!x) return;
      try { const P = await L.readScores(x, KEYS, ids()); if (B !== me) return; if (!P) return UI.toast('ไม่พบคอลัมน์รหัสนักเรียน หรือคอลัมน์คะแนน (ก่อน / กลางภาค / หลัง / ปลายภาค)', 'warn'); put(P, 0, [], 0); } catch (y) { L.err(y); }
    }); }
    $('#gb-ed').addEventListener('click', async () => { await L.flush(); if (B.dirty) UI.toast('บันทึกคะแนนก่อน', 'warn'); else bookDialog(H, B.term, B); });
    $('#gb-save').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        await L.settle(); const r = await save(B);
        UI.toast('บันทึกคะแนนแล้ว', 'success'); if (B === me && $('#gb-box')) { B = { ...r, room: me.room }; const y = scrollY; draw(H); scrollTo(0, y); }
      } catch (x) { L.err(x); if (b.isConnected) b.disabled = false; }
    });
    $('#gb-del').addEventListener('click', () => {
      const n = B.students.filter((p) => KEYS.some(([k]) => num(p[k]) != null)).length;
      UI.dialog({ title: 'ลบสมุดคะแนน', submitLabel: 'ลบสมุดคะแนน', submitClass: 'accent', body: `<div>${esc(B.code)} ${esc(B.course)} · ${esc(L.roomsText(B.rooms))}</div><div class="notice danger" style="margin-top:10px">${icon('triangle-alert', 'i16')}<div>คะแนนของนักเรียน ${n} คนจะถูกลบ กู้คืนเองไม่ได้ ส่งออก Excel เก็บไว้ก่อนได้ · รายงานติดตามที่ส่งแล้วไม่ถูกลบ</div></div>${n ? '<div class="field" style="margin-top:12px"><label for="gb-w">พิมพ์คำว่า ลบ เพื่อยืนยัน</label><input class="input" id="gb-w" name="w" required pattern="ลบ" autocomplete="off"></div>' : ''}`,
        onSubmit: async () => { await L.settle(); await Store.rpc('fu_book_delete', { p_id: B.id }); UI.toast('ลบสมุดคะแนนแล้ว', 'success'); B = null; App.go('#/fu?tab=book'); } });
    });
  }
  window.addEventListener('beforeunload', (e) => { if (B && B.dirty && $('#gb-box')) e.preventDefault(); });   // closing the tab with unsaved scores asks first

  /* ---------- print: one A4 page per room ---------- */
  function sheet(b, x) {
    if (full0(b).zero) return sheet0(b, x);
    const s = stats(b.students.filter((p) => roomOf(p) === x), b.full), F = s.F, c = ['pre', 'mid', 'post', 'kept', 'final', 'transfer', 'total', 'grade'], g = (n, fn) => `<tr class="st"><td colspan="3">${n}</td>${c.map((k) => `<td>${k === 'transfer' ? '' : fn(s.col[k])}</td>`).join('')}<td></td></tr>`;
    return `<div class="svq gbq"><h2>แบบบันทึกคะแนน ${esc(b.code)} ${esc(b.course)}</h2><p>ชั้น ม.${esc(x)} · ภาคเรียนที่ ${esc(b.term.split('/')[0])} ปีการศึกษา ${esc(b.term.split('/')[1])} · ครูผู้สอน ${esc(b.name)}</p>
      <table class="c"><thead><tr><th>เลขที่</th><th>เลขประจำตัว</th><th class="nm">ชื่อ - สกุล</th><th>ก่อน</th><th>กลางภาค</th><th>หลัง</th><th>รวมเก็บ</th><th>ปลายภาค</th><th>เทียบโอน</th><th>รวม</th><th>เกรด</th><th class="nt">หมายเหตุ</th></tr>
        <tr><th colspan="3">คะแนนเต็ม</th>${c.map((k) => `<th>${k === 'transfer' ? '' : k === 'grade' ? 4 : F[k] || '—'}</th>`).join('')}<th></th></tr></thead>
      <tbody>${s.res.map((p) => `<tr><td>${p.no ?? ''}</td><td>${esc(p.id)}</td><td class="nm">${esc(p.name)}</td>${c.map((k) => `<td>${esc(show(k === 'grade' ? p.grade : num(p[k])))}</td>`).join('')}<td class="nt">${esc(p.note || '')}</td></tr>`).join('')}
        ${g('รวม', (v) => show(v.sum))}${g('ค่าเฉลี่ย', (v) => f2(v.avg))}${g('S.D.', (v) => f2(v.sd))}${g('ร้อยละ', (v) => f2(v.pct))}</tbody></table>
      <table class="c sm"><tr><th>เกรด</th>${GRADES.map((x1) => `<th>${x1}</th>`).join('')}<th>ยังไม่มีเกรด</th><th>ทั้งหมด</th><th>สูงสุด</th><th>ต่ำสุด</th></tr><tr><td>จำนวน</td>${GRADES.map((x1) => `<td>${s.count[x1]}</td>`).join('')}<td>${s.wait}</td><td>${s.all}</td><td>${show(s.max)}</td><td>${show(s.min)}</td></tr><tr><td>ร้อยละ</td>${GRADES.map((x1) => `<td>${s.all ? f2(s.count[x1] * 100 / s.all) : ''}</td>`).join('')}<td>${s.all ? f2(s.wait * 100 / s.all) : ''}</td><td>${s.all ? '100' : ''}</td><td></td><td></td></tr></table></div>`;
  }
  function sheet0(b, x) {
    const s = stats(b.students.filter((p) => roomOf(p) === x), b.full), [t, y] = b.term.split('/');
    return `<div class="svq gbq"><h2>แบบบันทึกผลการเรียน ${esc(b.code)} ${esc(b.course)}</h2><p>ชั้น ม.${esc(x)} · ภาคเรียนที่ ${esc(t)} ปีการศึกษา ${esc(y)} · ครูผู้สอน ${esc(b.name)}</p>
      <table class="c"><thead><tr><th style="width:9%">เลขที่</th><th style="width:15%">เลขประจำตัว</th><th class="nm">ชื่อ - สกุล</th><th style="width:12%">ผล</th><th style="width:26%">หมายเหตุ</th></tr></thead><tbody>${s.res.map((p) => `<tr><td>${p.no ?? ''}</td><td>${esc(p.id)}</td><td class="nm">${esc(p.name)}</td><td>${p.grade}</td><td class="nt">${esc(p.note || '')}</td></tr>`).join('')}</tbody></table>
      <table class="c sm"><tr>${PF.map((g) => `<th>${PFN[g]} (คน)</th><th>${PFN[g]} (ร้อยละ)</th>`).join('')}<th>รวม</th></tr><tr>${PF.map((g) => `<td>${s.count[g]}</td><td>${pc0(s.count[g], s.all)}</td>`).join('')}<td>${s.all}</td></tr></table></div>`;
  }
  /* ---------- the cover (ปก): one per subject and class level, a line per room ---------- */
  const mean = (c) => { const n = GRADES.slice(0, 8).reduce((a, g) => a + c[g], 0); return n ? GRADES.slice(0, 8).reduce((a, g) => a + g * c[g], 0) / n : null; };
  function coverData(b, level) {
    const R = resultsOf(full0(b)), line = (x, c) => ({ x, c, all: R.reduce((a, g) => a + c[g], 0), ...(b.full.zero ? {} : { sat: GRADES.slice(0, 8).reduce((a, g) => a + c[g], 0), avg: mean(c) }) });
    const rows = b.rooms.filter((x) => x.split('/')[0] === level).sort((x, y) => x.split('/')[1] - y.split('/')[1]).map((x) => line(x, stats(b.students.filter((p) => roomOf(p) === x), b.full).count));
    return { rows, sum: line('รวม', Object.fromEntries(R.map((g) => [g, rows.reduce((a, r) => a + r.c[g], 0)]))) };
  }
  const levels = (b) => [...new Set(b.rooms.map((x) => x.split('/')[0]))].sort();
  const headOf = (b, level) => { const [t, y] = b.term.split('/'), cr = Number(b.credit); return { t, y, cr: cr ? cr.toFixed(1) : '-', hours: cr ? String(cr * 2) : '.....', rooms: 'ม.' + level + '/' + b.rooms.filter((x) => x.split('/')[0] === level).map((x) => Number(x.split('/')[1])).sort((p, q) => p - q).join(',') }; };
  const DOTS = '.................................................................................';
  const SIGN = [['h', 'การตรวจสอบความถูกต้อง'], ['s', 'ครูผู้สอน'], ['s', 'ครูผู้ตรวจสอบความถูกต้องระหว่างข้อมูลจาก Excel กับ SGS'], ['s', 'หัวหน้ากลุ่มสาระการเรียนรู้'], ['s', 'หัวหน้างานวัดผล'], ['h', 'การอนุมัติผลการเรียน'],
    ['t', '□  เห็นควรอนุมัติ ทั้งหมด    □  เห็นควรอนุมัติ เฉพาะ .................................................................'], ['t', '□  ไม่ควรอนุมัติ เพราะ ...............................................................................................'], ['s', 'รองผู้อำนวยการ กลุ่มบริหารวิชาการ'],
    ['t', '□  อนุมัติ ทั้งหมด     □  อนุมัติ เฉพาะ ..........................................................................................'], ['t', '□  ไม่อนุมัติ เพราะ ......................................................................................'], ['s', 'ผู้อำนวยการโรงเรียน'], ['t', '............ / .............. /......................']];
  // the guidance office's cover (ปกปพ5 ม.1.xlsx): pass / fail in people and percent
  const isGuide = (b) => /แนะแนว/.test(b.course) || /^ก/.test(b.code || '');
  const head0 = (b, level) => {   // 9,10,11 reads 9-11
    const n = b.rooms.filter((x) => x.split('/')[0] === level).map((x) => Number(x.split('/')[1])).sort((p, q) => p - q), l = []; n.forEach((x) => { const e = l[l.length - 1]; if (e && e[1] === x - 1) e[1] = x; else l.push([x, x]); }); const g = isGuide(b);
    return { ...headOf(b, level), rooms: 'ม.' + level + '/' + l.map(([p, q]) => (p === q ? p : p + '-' + q)).join(','), hours: '1', dept: g ? 'งานแนะแนว (กิจกรรมพัฒนาผู้เรียน)' : 'กลุ่มสาระการเรียนรู้' + (b.dept || '................................'), sign: SIGN.map(([k, t]) => [k, g && t === 'หัวหน้ากลุ่มสาระการเรียนรู้' ? 'หัวหน้างานแนะแนว' : t]) };
  };
  const signs = (l) => `<div class="sg">${l.map(([k, t]) => (k === 'h' ? `<div class="h">${t}</div>` : k === 's' ? `<div class="s"><span>ลงชื่อ</span><i></i><span>${t}</span></div>` : `<div>${t}</div>`)).join('')}</div>`;
  const pc0 = (n, all) => (all ? String(r2(n * 100 / all)) : '');
  function cover0(b, level) {
    const { rows, sum } = coverData(b, level), h = head0(b, level), tr = (r) => `<tr><th class="ct">${r.x === 'รวม' ? 'รวม' : 'ม.' + esc(r.x)}</th><td>${r.c['ผ']}</td><td>${pc0(r.c['ผ'], r.all)}</td><td>${r.c['มผ']}</td><td>${pc0(r.c['มผ'], r.all)}</td><td>${r.all}</td></tr>`, P = pc0(sum.c['ผ'], sum.all), N = pc0(sum.c['มผ'], sum.all);
    return `<div class="svq gbq gbc${rows.length > 18 ? ' many more' : rows.length > 8 ? ' many' : ''}"><div class="no">ปพ.5</div><h2>แบบบันทึกผลการพัฒนาคุณภาพผู้เรียน</h2><h2>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม  อำเภอคลองหลวง  จังหวัดปทุมธานี</h2><h2>ภาคเรียนที่ ${esc(h.t)}  ปีการศึกษา ${esc(h.y)}</h2>
      <div class="in"><div><b>${esc(h.dept)}</b></div><div><b>รายวิชา</b> ${esc(b.course)} <span><b>รหัสวิชา</b> ${esc(b.code || '................')}</span> <span><b>ระดับชั้น</b> ${esc(h.rooms)}</span></div><div><b>จำนวน</b> - หน่วยกิต <span><b>เวลาเรียน</b> ${h.hours} ชั่วโมง / สัปดาห์</span></div><div><b>ชื่อครูผู้สอน :</b> ${esc(b.name)}</div></div>
      <p class="l"><b>สรุปผลการประเมิน</b></p>
      <table class="c"><thead><tr><th rowspan="2">ชั้น</th><th colspan="4">ระดับผลการเรียน</th><th rowspan="2">รวม</th></tr><tr><th>ผ่าน (คน)</th><th>ผ่าน (ร้อยละ)</th><th>ไม่ผ่าน (คน)</th><th>ไม่ผ่าน (ร้อยละ)</th></tr></thead>
      <tbody>${rows.map(tr).join('')}${tr(sum)}<tr><th class="ct">ร้อยละ</th><td>${P}</td><td>${P}</td><td>${N}</td><td>${N}</td><td>${sum.all ? '100' : ''}</td></tr></tbody></table>
      ${signs(h.sign)}</div>`;
  }
  function cover(b, level) {
    if (full0(b).zero) return cover0(b, level);
    const { rows, sum } = coverData(b, level), h = headOf(b, level), pc = (n) => (sum.all ? (n * 100 / sum.all).toFixed(2) : ''), grp = (l) => l.reduce((a, g) => a + sum.c[g], 0);
    const tr = (r, cls = '') => `<tr class="${cls}"><th class="nm">${r.x === 'รวม' ? 'รวม' : 'ม.' + esc(r.x)}</th>${GRADES.map((g) => `<td>${r.c[g]}</td>`).join('')}<td class="y">${r.all}</td><td class="y">${r.sat}</td><td class="y">${r.avg == null ? '' : r.avg.toFixed(2)}</td></tr>`;
    return `<div class="svq gbq gbc${rows.length > 18 ? ' many more' : rows.length > 8 ? ' many' : ''}"><div class="no">ปพ.5</div><h2>แบบบันทึกผลการพัฒนาคุณภาพผู้เรียน</h2><h2>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม  อำเภอคลองหลวง  จังหวัดปทุมธานี</h2><h2>ภาคเรียนที่ ${esc(h.t)}  ปีการศึกษา ${esc(h.y)}</h2>
      <div class="in"><div><b>กลุ่มสาระการเรียนรู้</b> ${esc(b.dept || '................................')}</div><div><b>รายวิชา</b> ${esc(b.course)} <span><b>รหัสวิชา</b> ${esc(b.code || '................')}</span> <span><b>ระดับชั้น</b> ${esc(h.rooms)}</span></div><div><b>จำนวน</b> ${h.cr} หน่วยกิต <span><b>เวลาเรียน</b> ${h.hours} ชั่วโมง / สัปดาห์</span></div><div><b>ชื่อครูผู้สอน</b> ${esc(b.name)}</div></div>
      <p class="l"><b>สรุปผลการประเมิน</b></p>
      <table class="c"><colgroup><col style="width:12%">${GRADES.map(() => '<col style="width:5.6%">').join('')}<col style="width:11%"><col style="width:11%"><col style="width:10%"></colgroup><thead><tr><th rowspan="2">ชั้น</th><th colspan="11">ระดับผลการเรียน (จำนวนคน)</th><th rowspan="2" class="y">รวมเข้าสอบ</th><th rowspan="2" class="y">เกรดเฉลี่ย</th></tr><tr>${GRADES.map((g) => `<th>${g}</th>`).join('')}<th class="y">รวมทั้งหมด</th></tr></thead>
      <tbody>${rows.map((r) => tr(r)).join('')}${tr(sum, 'y')}<tr class="y"><th class="nm">ร้อยละ</th>${GRADES.map((g) => `<td>${pc(sum.c[g])}</td>`).join('')}<td>${sum.all ? '100.00' : ''}</td><td>${pc(sum.sat)}</td><td class="n"></td></tr>
        <tr class="y"><th class="nm">รวมร้อยละ</th><td colspan="3">${pc(grp([4, 3.5, 3]))}</td><td colspan="4">${pc(grp([2.5, 2, 1.5, 1]))}</td><td colspan="3">${pc(grp([0, 'ร', 'มส.']))}</td><td>${sum.all ? '100.00' : ''}</td><td class="n" colspan="2"></td></tr></tbody></table>
      ${signs(SIGN)}</div>`;
  }
  const fileName = (b, x) => `คะแนน_${(b.code || b.course).replace(/[\\/:*?"<>|]/g, '-')}${x ? '_ม' + x.replace('/', '-') : ''}`;
  // the cover counts grades only: say how many students would be missing before it leaves the page
  async function complete(title, ok) { const w = stats(B.students, B.full).wait; return !w || UI.confirm(`นักเรียนยังไม่มีเกรด ${w} จาก ${B.students.length} คน จำนวนคนบนปกจะยังไม่ครบ`, { title, tone: 'warn', ok }); }
  async function print(l, withCover) {
    const w = stats(B.students.filter((p) => l.includes(roomOf(p))), B.full).wait;
    if (withCover && !(await complete('พิมพ์ปก ปพ.5', 'พิมพ์เลย'))) return;
    if (B.dirty) UI.toast('พิมพ์จากคะแนนบนหน้าจอ ซึ่งยังไม่ได้บันทึก', 'warn'); else if (w && !withCover) UI.toast(`ยังไม่มีเกรด ${w} คน`, 'info');
    SUB.printSheet((withCover ? levels(B).map((g) => cover(B, g)).join('') : '') + l.map((x) => sheet(B, x)).join(''), withCover ? fileName(B).replace('คะแนน', l.length ? 'ปพ5' : 'ปก_ปพ5') : fileName(B, l[0]));
  }

  /* ---------- Excel like the school's file: one sheet per room, with live formulas ---------- */
  let xl = null;
  const loadExcel = () => xl || (xl = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js'; s.onload = () => ok(window.ExcelJS); s.onerror = () => { xl = null; no(new Error('โหลดตัวสร้างไฟล์ Excel ไม่สำเร็จ')); }; document.head.appendChild(s); }));
  function roomSheet(wb, b, x) {
    const s = stats(b.students.filter((p) => roomOf(p) === x), full0(b)), F = s.F, R = resultsOf(b.full), ws = wb.addWorksheet('ม.' + x.replace('/', '-'), { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 }, views: [{ state: 'frozen', ySplit: 4, xSplit: 3 }] });
    const thin = { style: 'thin' }, edge = { top: thin, left: thin, bottom: thin, right: thin }, fx = (formula, result) => ({ formula, ...(result == null ? { result: '' } : { result }) }), n = s.res.length, a = 5, z = a + Math.max(n, 1) - 1, fill = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
    ws.columns = [7, 13, 30, 9, 9, 9, 10, 9, 10, 9, 8, 18].map((width) => ({ width }));
    ws.getCell('A1').value = `รายวิชา ${b.code} ${b.course}`; ws.getCell('A2').value = `ม.${x} - ครูผู้สอน ${b.name} · ภาคเรียนที่ ${b.term}`; ['A1', 'A2'].forEach((c) => { ws.getCell(c).font = { bold: true }; });
    ws.getRow(3).values = ['เลขที่', 'เลขประจำตัว', 'ชื่อ - สกุล', 'ก่อน', 'กลางภาค', 'หลัง', 'รวมเก็บ', 'ปลายภาค', 'เทียบโอน', 'รวม', F.zero ? 'ผล' : 'เกรด', 'หมายเหตุ'];
    ws.getRow(4).values = ['', '', 'คะแนนเต็ม', num(F.pre), num(F.mid), num(F.post), fx('SUM(D4:F4)', F.kept), num(F.final), '', fx('G4+H4', F.total), F.zero ? '' : 4, ''];
    const need = [['pre', 'D'], ['mid', 'E'], ['post', 'F'], ['final', 'H']].filter(([k]) => num(F[k])).map(([, c]) => c);
    s.res.forEach((p, i) => {
      const r = a + i, G = `J${r}`, step = `IF(${G}>79,4,IF(${G}>74,3.5,IF(${G}>69,3,IF(${G}>64,2.5,IF(${G}>59,2,IF(${G}>54,1.5,IF(${G}>49,1,0)))))))`;
      ws.getRow(r).values = [p.no ?? '', /^\d+$/.test(p.id) ? Number(p.id) : p.id, p.name, num(p.pre), num(p.mid), num(p.post), fx(`IF(COUNT(D${r}:F${r})=0,"",SUM(D${r}:F${r}))`, p.kept), num(p.final), num(p.transfer), fx(`IF(COUNT(D${r}:F${r},H${r}:I${r})=0,"",SUM(D${r}:F${r},H${r}:I${r}))`, p.total),
        F.zero ? p.grade : p.flag && p.grade === p.flag ? p.grade : F.total === 100 ? fx(`IF(COUNT(${need.map((c) => c + r).join(',')})<${need.length},"",${step})`, p.grade) : '', p.note || ''];
    });
    if (F.zero) { for (let c = 4; c <= 10; c++) ws.getColumn(c).hidden = true; ws.getCell('C4').value = ''; }
    else [['รวม', 'SUM', 'sum'], ['ค่าเฉลี่ย', 'AVERAGE', 'avg'], ['S.D.', 'STDEV', 'sd'], ['ร้อยละ', '', 'pct']].forEach(([t, fn, k], i) => {
      const r = z + 1 + i, row = ['', '', t, ...['D', 'E', 'F', 'G', 'H', '', 'J', 'K'].map((c, j) => { const key = ['pre', 'mid', 'post', 'kept', 'final', '', 'total', 'grade'][j]; return c ? fx(`IFERROR(${fn ? `${fn}(${c}${a}:${c}${z})` : `${c}${z + 2}*100/${c}4`},"")`, s.col[key][k]) : ''; }), ''];
      ws.getRow(r).values = row; ws.getRow(r).font = { bold: true }; if (i) for (let c = 4; c <= 11; c++) ws.getCell(r, c).numFmt = '0.00';
    });
    for (let r = 3; r <= z + (F.zero ? 0 : 4); r++) for (let c = 1; c <= 12; c++) { const q = ws.getCell(r, c); q.border = edge; if (c !== 3 && c !== 12) q.alignment = { horizontal: 'center' }; if (r <= 4) { q.font = { bold: true }; q.fill = fill('FFE2EFDA'); } else if ((c === 7 || c === 10) && r <= z) q.fill = fill('FFFFF2CC'); }
    const h = z + 6; if (F.zero) return ws;   // the cover counts the rooms
    ws.getCell(h, 3).value = 'เกรด'; ws.getCell(h, 4).value = 'จำนวน'; ws.getCell(h, 5).value = 'ร้อยละ';
    R.forEach((g, i) => { const r = h + 1 + i; ws.getCell(r, 3).value = g; ws.getCell(r, 4).value = fx(`COUNTIF(K${a}:K${z},${typeof g === 'number' ? g : `"${g}"`})`, s.count[g]); ws.getCell(r, 5).value = fx(`IFERROR(D${r}*100/COUNTA(B${a}:B${z}),"")`, n ? s.count[g] * 100 / n : null); ws.getCell(r, 5).numFmt = '0.00'; });
    for (let r = h; r <= h + R.length; r++) for (let c = 3; c <= 5; c++) { ws.getCell(r, c).border = edge; ws.getCell(r, c).alignment = { horizontal: 'center' }; if (r === h) ws.getCell(r, c).font = { bold: true }; }
    ws.getCell(h, 7).value = 'คะแนนสูงสุด'; ws.getCell(h, 9).value = fx(`MAX(J${a}:J${z})`, s.max); ws.getCell(h + 1, 7).value = 'คะแนนต่ำสุด'; ws.getCell(h + 1, 9).value = fx(`MIN(J${a}:J${z})`, s.min);
    return ws;
  }
  // the school's cover, cell for cell; the counts read the room sheets, so a score corrected in Excel changes the cover too
  function coverSheet0(ws, b, level) {
    const { rows, sum } = coverData(b, level), h = head0(b, level), t = { style: 'thin' }, edge = { top: t, left: t, bottom: t, right: t }, a = 11, z = a + rows.length - 1, S = z + 1, P = z + 2, fx = (formula, v) => ({ formula, result: v }), put = (c, v, center = false, size = 16) => { const q = ws.getCell(c); q.value = v; q.font = { name: 'TH Sarabun New', size, bold: true }; q.alignment = { vertical: 'middle', ...(center ? { horizontal: 'center' } : {}) }; return q; }, pc = (n, all) => (all ? r2(n * 100 / all) : '');
    ws.columns = [5, 16, 16, 16, 16, 16, 13].map((width) => ({ width }));
    [['A1:F1', 'แบบบันทึกผลการพัฒนาคุณภาพผู้เรียน'], ['A2:G2', 'โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม อำเภอคลองหลวง จังหวัดปทุมธานี'], ['A3:G3', `ภาคเรียนที่ ${h.t}   ปีการศึกษา ${h.y}`]].forEach(([m, v]) => { ws.mergeCells(m); put(m.split(':')[0], v, true, 18); }); put('G1', 'ปพ.5', true, 18);
    put('A4', h.dept); put('A5', `รายวิชา ${b.course}  รหัสวิชา ${b.code || '................'}`); put('E5', 'ระดับชั้น ' + h.rooms); put('A6', `จำนวน  -  หน่วยกิต          เวลาเรียน ${h.hours}  ชั่วโมง / สัปดาห์`); put('A7', 'ชื่อครูผู้สอน :  ' + b.name); put('B8', 'สรุปผลการประเมิน');
    ['B9:B10', 'C9:F9', 'G9:G10'].forEach((m) => ws.mergeCells(m)); put('B9', 'ชั้น', true); put('C9', 'ระดับผลการเรียน', true); put('G9', 'รวม', true); ['ผ่าน (คน)', 'ผ่าน (ร้อยละ)', 'ไม่ผ่าน (คน)', 'ไม่ผ่าน (ร้อยละ)'].forEach((v, i) => put('CDEF'[i] + 10, v, true));
    const share = (n, r) => { put('D' + n, fx(`IFERROR(ROUND(C${n}*100/G${n},2),"")`, pc(r.c['ผ'], r.all)), true); put('F' + n, fx(`IFERROR(ROUND(E${n}*100/G${n},2),"")`, pc(r.c['มผ'], r.all)), true); };
    rows.forEach((r, i) => { const n = a + i, last = 4 + Math.max(1, b.students.filter((p) => roomOf(p) === r.x).length); put('B' + n, 'ม.' + r.x, true); PF.forEach((g, j) => put('CE'[j] + n, fx(`COUNTIF('ม.${r.x.replace('/', '-')}'!K5:K${last},"${g}")`, r.c[g]), true)); put('G' + n, fx(`C${n}+E${n}`, r.all), true); share(n, r); });
    put('B' + S, 'รวม', true); [['C', sum.c['ผ']], ['E', sum.c['มผ']], ['G', sum.all]].forEach(([c, v]) => put(c + S, fx(`SUM(${c}${a}:${c}${z})`, v), true)); share(S, sum);
    put('B' + P, 'ร้อยละ', true); [['C', 'D', 'ผ'], ['D', 'D', 'ผ'], ['E', 'F', 'มผ'], ['F', 'F', 'มผ']].forEach(([c, from, g]) => put(c + P, fx(from + S, pc(sum.c[g], sum.all)), true)); put('G' + P, fx(`IF(G${S}>0,100,"")`, sum.all ? 100 : ''), true);
    for (let r = 9; r <= P; r++) for (let c = 2; c <= 7; c++) { const q = ws.getCell(r, c); q.border = edge; }
    let r = P + 2; h.sign.forEach(([k, v]) => { put((k === 'h' ? 'A' : 'B') + r, k === 's' ? `ลงชื่อ ${DOTS.slice(0, 60)} ${v}` : v, false, 15); ws.getRow(r).height = 26; r++; });
    for (let i = 1; i <= P; i++) ws.getRow(i).height = 25; ws.getRow(P + 1).height = 10;
    Object.assign(ws.pageSetup, { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, printArea: `A1:H${r - 1}`, margins: { left: 0.3, right: 0.2, top: 0.35, bottom: 0.35, header: 0, footer: 0 } });
  }
  function coverSheet(ws, b, level) {
    if (full0(b).zero) return coverSheet0(ws, b, level);
    const { rows, sum } = coverData(b, level), h = headOf(b, level), thin = { style: 'thin' }, edge = { top: thin, left: thin, bottom: thin, right: thin }, Y = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } }, font = (o = {}) => ({ name: 'TH Sarabun New', size: 14, ...o }), blue = { argb: 'FF0000FF' };
    const C = 'CDEFGHIJKL'.split(''), a = 11, z = a + rows.length - 1, S = z + 1, P = z + 2, Q = z + 3, fx = (formula, result) => ({ formula, result: result == null ? '' : result }), put = (c, v, f, center) => { const q = ws.getCell(c); q.value = v; q.font = font(f); q.alignment = { vertical: 'middle', ...(center ? { horizontal: 'center' } : {}) }; return q; };
    ws.columns = [7.4, 13.9, ...Array(10).fill(5.7), 8.4, 8.4, 8.4].map((width) => ({ width }));
    [['B1:N1', 'แบบบันทึกผลการพัฒนาคุณภาพผู้เรียน'], ['B2:N2', 'โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม  อำเภอคลองหลวง  จังหวัดปทุมธานี'], ['B3:M3', `ภาคเรียนที่  ${h.t}   ปีการศึกษา ${h.y}`]].forEach(([m, v], i) => { ws.mergeCells(m); put(m.split(':')[0], v, { bold: true, ...(i === 2 ? { color: blue } : {}) }, true); });
    put('O1', 'ปพ.5'); put('A4', 'กลุ่มสาระการเรียนรู้', { bold: true }); put('C4', b.dept || '', { bold: true, color: blue }); put('A5', 'รายวิชา ' + b.course, { bold: true }); put('H5', 'รหัสวิชา ' + (b.code || '................')); put('K5', 'ระดับชั้น ' + h.rooms, { bold: true, color: blue });
    put('A6', `จำนวน ${h.cr} หน่วยกิต`, { bold: true }); put('D6', `เวลาเรียน ${h.hours} ชั่วโมง / สัปดาห์`); put('A7', 'ชื่อครูผู้สอน  ' + b.name, { bold: true }); put('B8', 'สรุปผลการประเมิน', { bold: true });
    ['B9:B10', 'C9:M9', 'N9:N10', 'O9:O10'].forEach((m) => ws.mergeCells(m)); put('B9', 'ชั้น', { bold: true }, true); put('C9', 'ระดับผลการเรียน (จำนวนคน)', { bold: true }, true); put('N9', 'รวมเข้าสอบ', { size: 12 }, true); put('O9', 'เกรดเฉลี่ย', { bold: true, size: 12, color: blue }, true);
    GRADES.forEach((g, i) => put(C[i] + 10, g, {}, true)); put('M10', 'รวมทั้งหมด', { bold: true, size: 12, color: blue }, true);
    const avg = (r) => `IFERROR((${GRADES.slice(0, 7).map((g, i) => `(${C[i]}${r}*${g})`).join('+')})/N${r},"")`;
    rows.forEach((r, i) => {
      const n = a + i, last = 4 + Math.max(1, b.students.filter((p) => roomOf(p) === r.x).length); put('B' + n, 'ม.' + r.x, { bold: true });
      GRADES.forEach((g, j) => put(C[j] + n, fx(`COUNTIF('ม.${r.x.replace('/', '-')}'!K5:K${last},${typeof g === 'number' ? g : `"${g}"`})`, r.c[g]), {}, true));
      put('M' + n, fx(`SUM(C${n}:L${n})`, r.all), { bold: true, color: blue }, true); put('N' + n, fx(`SUM(C${n}:J${n})`, r.sat), {}, true); put('O' + n, fx(avg(n), r.avg), { bold: true, color: blue }, true);
    });
    put('B' + S, 'รวม', { bold: true }); put('B' + P, 'ร้อยละ', { bold: true, color: blue }); put('B' + Q, 'รวมร้อยละ', { bold: true });
    const pct = (n) => (sum.all ? n * 100 / sum.all : null);
    [...C, 'M'].forEach((c, i) => { put(c + S, fx(`SUM(${c}${a}:${c}${z})`, i < 10 ? sum.c[GRADES[i]] : sum.all), { bold: true, ...(i === 10 ? { color: blue } : {}) }, true); put(c + P, i < 10 ? fx(`IFERROR(${c}${S}*100/M${S},"")`, pct(sum.c[GRADES[i]])) : fx(`SUM(C${P}:L${P})`, sum.all ? 100 : 0), { bold: true, color: blue }, true); });
    put('N' + S, fx(`SUM(C${S}:J${S})`, sum.sat), { bold: true }, true); put('O' + S, fx(avg(S), sum.avg), { bold: true, color: blue }, true); put('N' + P, fx(`IFERROR(N${S}*100/M${S},"")`, pct(sum.sat)), { bold: true }, true);
    [['C', 'E'], ['F', 'I'], ['J', 'L']].forEach(([x, y]) => { ws.mergeCells(`${x}${Q}:${y}${Q}`); const l = GRADES.slice(C.indexOf(x), C.indexOf(y) + 1); put(x + Q, fx(`SUM(${x}${P}:${y}${P})`, pct(l.reduce((t, g) => t + sum.c[g], 0))), { bold: true }, true); }); put('M' + Q, fx(`SUM(C${Q}:L${Q})`, sum.all ? 100 : 0), { bold: true }, true);
    for (let r = 9; r <= Q; r++) for (let c = 2; c <= 15; c++) { if ((r === P && c > 14) || (r === Q && c > 13)) continue; const q = ws.getCell(r, c); q.border = edge; if (r >= S || c >= 14 || (c === 13 && r >= 10)) q.fill = Y; if (c === 15 && r >= a || (r >= P && c > 2)) q.numFmt = '0.00'; }
    let r = Q + 2; SIGN.forEach(([k, t]) => { put((k === 'h' ? 'A' : 'B') + r, k === 's' ? `ลงชื่อ ${DOTS} ${t}` : (t.startsWith('.') ? '              ' : k === 't' ? '   ' : '') + t, { bold: k === 'h' }); ws.getRow(r).height = 29; r++; });
    for (let i = 1; i <= Q; i++) ws.getRow(i).height = 27; ws.getRow(Q + 1).height = 14;
    Object.assign(ws.pageSetup, { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, printArea: `A1:O${r - 1}`, margins: { left: 0.24, right: 0.04, top: 0.35, bottom: 0.35, header: 0, footer: 0 } });
  }
  async function excel(rooms) {
    const X = await loadExcel(), wb = new X.Workbook(); fillBook(wb, B, rooms);
    saveBook(wb, fileName(B).replace('คะแนน', 'ปพ5') + '.xlsx', await wb.xlsx.writeBuffer());
  }
  function saveBook(wb, name, data) {
    const u = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  }

  function fillBook(wb, b, rooms) {   // covers first, as in the school's file
    wb.calcProperties.fullCalcOnLoad = true; const L2 = levels(b), cs = L2.map((g) => [g, wb.addWorksheet(L2.length > 1 ? 'ปก ม.' + g : 'ปก')]);
    rooms.forEach((x) => roomSheet(wb, b, x)); wb.worksheets.slice(cs.length).forEach((ws) => ws.eachRow((r) => r.eachCell((c) => { c.font = { ...c.font, name: 'TH Sarabun New', size: 14 }; }))); cs.forEach(([g, ws]) => coverSheet(ws, b, g));
  }

  window.GB = { page, stats, loadExcel, saveBook, _test: { gradeOf, result, stats, sheet, cover, coverData, levels, fillBook } };
})();
