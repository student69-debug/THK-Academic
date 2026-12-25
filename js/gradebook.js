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
  // one student: kept = ก่อน + กลางภาค + หลัง, total, grade. A part with a full score that is still empty = no grade yet, never a zero
  function result(p, full) {
    const v = (k) => num(p[k]), sum = (l) => (l.every((k) => v(k) == null) ? null : r2(l.reduce((a, k) => a + (v(k) || 0), 0)));
    const kept = sum(['pre', 'mid', 'post']), total = sum(['pre', 'mid', 'post', 'final', 'transfer']), ready = PART.reduce((a, [k]) => a + (num(full[k]) || 0), 0) === 100 && PART.every(([k]) => !num(full[k]) || v(k) != null);
    return { kept, total, grade: p.flag || (ready ? gradeOf(total) : null) };
  }
  function stats(list, full) {
    const res = list.map((p) => ({ ...p, ...result(p, full) })), keys = ['pre', 'mid', 'post', 'kept', 'final', 'total'], F = { ...full, kept: ['pre', 'mid', 'post'].reduce((a, k) => a + (num(full[k]) || 0), 0), total: PART.reduce((a, [k]) => a + (num(full[k]) || 0), 0) }, col = {};
    [...keys, 'grade'].forEach((k) => {
      const l = res.map((p) => (k === 'grade' && typeof p.grade !== 'number' ? null : num(p[k]))).filter((x) => x != null), n = l.length, s = l.reduce((a, x) => a + x, 0), m = n ? s / n : null;
      col[k] = { n, sum: n ? r2(s) : null, avg: m, sd: n > 1 ? Math.sqrt(l.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) : null, pct: m != null && (k === 'grade' ? 4 : F[k]) ? m * 100 / (k === 'grade' ? 4 : F[k]) : null };
    });
    const t = res.map((p) => p.total).filter((x) => x != null), count = Object.fromEntries(GRADES.map((g) => [g, res.filter((p) => p.grade === g).length]));
    return { res, col, count, all: res.length, wait: res.filter((p) => p.grade == null).length, max: t.length ? Math.max(...t) : null, min: t.length ? Math.min(...t) : null, F };
  }
  const f2 = (x) => (x == null ? '—' : x.toFixed(2)), show = (x) => (x == null ? '' : String(x));

  /* ---------- list ---------- */
  async function page(q, H, lib) {
    L = lib;
    if (q.get('b')) return book(q.get('b'), H);
    const term = H.rounds.find((r) => r.id === H.round).term, l = await Store.rpc('fu_books', { p_term: term }), mine = l.filter((x) => x.mine), others = l.filter((x) => !x.mine);
    const open = (x, t) => `<a class="btn ${t === 'ดู' ? 'secondary sm' : 'primary'}" href="#/fu?tab=book&b=${esc(x.id)}">${t}</a>`;
    L.out('book', `${L.card(`<div class="lp-head"><h3 style="margin:0">สมุดคะแนนของฉัน</h3>${H.rooms.length ? `<button class="btn primary" id="gb-new">${icon('plus', 'i16')}เปิดสมุดคะแนนวิชาใหม่</button>` : ''}</div>
        <div class="muted small">ภาคเรียนที่ ${esc(term)} · 1 เล่ม = 1 วิชา รวมทุกห้องที่สอน · คะแนนก่อนเรียนและกลางภาคที่กรอกตอนติดตามจะมาอยู่ที่นี่เอง</div>
        <div class="rs-list" style="margin-top:12px">${mine.map((x) => `<div class="rs-item"><div class="rs-main"><b>${esc(x.code)} ${esc(x.course)}</b><div class="small">${esc(L.roomsText(x.rooms))}</div><div class="muted small">กรอกปลายภาคแล้ว ${x.done} / ${x.n} คน · แก้ล่าสุด ${fmtDate(x.updated_at, true)}</div></div><div class="rs-act">${open(x, 'เปิด')}</div></div>`).join('') || UI.empty(H.rooms.length ? 'ยังไม่มีสมุดคะแนน กดปุ่มด้านบนเพื่อเริ่ม' : 'ยังไม่พบห้องที่คุณสอนในตารางสอน แจ้งหัวหน้ากลุ่มสาระหรืองานวัดผลให้เพิ่มห้อง', 'book-open')}</div>`)}
      ${others.length ? L.card(`<h3 style="margin:0">สมุดคะแนนของครู (${others.length})</h3><div class="muted small">ดูได้อย่างเดียว</div><div class="field" style="max-width:320px;margin:10px 0"><label for="gb-q">ค้นหาครู วิชา หรือกลุ่มสาระ</label><input class="input" id="gb-q" type="search"></div>
        <div class="tbl-wrap"><table class="tbl" id="gb-o"><thead><tr><th>ครู</th><th>กลุ่มสาระ</th><th>วิชา</th><th>ห้อง</th><th>กรอกปลายภาคแล้ว</th><th></th></tr></thead><tbody>${others.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.dept || '—')}</td><td>${esc(x.code)} ${esc(x.course)}</td><td>${esc(L.roomsText(x.rooms))}</td><td>${x.done} / ${x.n}</td><td>${open(x, 'ดู')}</td></tr>`).join('')}</tbody></table></div>`, 'style="margin-top:12px"') : ''}`);
    if ($('#gb-new')) $('#gb-new').addEventListener('click', () => bookDialog(H, term, null));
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
    const f = B.full, own = B.mine, total = () => PART.reduce((a, [k]) => a + (num(f[k]) || 0), 0), rooms = [...B.rooms].sort(L.byRoom); if (!rooms.includes(B.room)) B.room = rooms[0];
    const manual = PART.filter(([k]) => !f.set[k]), me = B;
    L.out('book', `<a class="btn ghost" href="#/fu?tab=book${H.round ? '&r=' + esc(H.round) : ''}">${icon('arrow-left', 'i16')}สมุดคะแนนทั้งหมด</a>
      ${L.card(`<div class="lp-head"><h3 style="margin:0">${esc(B.code)} ${esc(B.course)}</h3>${own ? `<button class="btn secondary sm" id="gb-ed">${icon('pencil', 'i16')}แก้วิชา / ห้อง</button>` : '<span class="badge b-neutral">ดูอย่างเดียว</span>'}</div><div class="muted small">${esc(B.name)} · ภาคเรียนที่ ${esc(B.term)} · ${Number(B.credit).toFixed(1)} หน่วยกิต · ${esc(L.roomsText(B.rooms))}</div>
        <div class="gb-full">${PART.map(([k, n]) => (own && !f.set[k] ? `<label>${n} เต็ม<input class="input" data-full="${k}" type="number" inputmode="decimal" min="1" max="500" step="0.01" value="${num(f[k]) ?? ''}"></label>` : `<span>${n} เต็ม <b>${num(f[k]) ?? '—'}</b></span>`)).join('')}<span id="gb-sum"></span></div>
        <div class="muted small" id="gb-hint"></div>
        <div class="fu-tabs" style="margin-top:14px">${rooms.map((x) => `<button type="button" class="btn ${x === B.room ? 'primary' : 'secondary'}" data-gr="${esc(x)}" aria-pressed="${x === B.room}">ม.${esc(x)} <small></small></button>`).join('')}</div>
        <div class="fu-acts">${own ? `<button type="button" class="btn secondary" id="gb-up">${icon('file-up', 'i16')}อัปโหลด Excel</button><input type="file" id="gb-f" accept=".xlsx,.xls,.csv" hidden>` : ''}<button type="button" class="btn secondary" id="gb-x">${icon('file-down', 'i16')}ส่งออก Excel ทุกห้อง</button><button type="button" class="btn blue" id="gb-p">${icon('printer', 'i16')}พิมพ์ห้องนี้</button>${rooms.length > 1 ? `<button type="button" class="btn secondary" id="gb-pa">${icon('printer', 'i16')}พิมพ์ทุกห้อง</button>` : ''}</div>
        ${own ? '<div class="muted small" style="margin-top:6px">พิมพ์แล้วกด Enter ไปคนถัดไป · วางจาก Excel ได้ (Ctrl+V) · ไฟล์ที่ส่งออก กรอกแล้วอัปโหลดกลับได้</div>' : ''}
        <div class="gb-box" id="gb-box"></div>
        ${own ? `<div class="fu-foot"><span class="muted small" id="fu-dirty"></span><button type="button" class="btn ghost" id="gb-del">${icon('trash-2', 'i16')}ลบสมุดคะแนน</button><button type="button" class="btn primary" id="gb-save">${icon('save', 'i16')}บันทึกคะแนน</button></div>` : ''}`, 'style="margin-top:12px"')}`);
    const dirty = () => { B.dirty = true; $('#fu-dirty').textContent = 'มีการแก้ไขที่ยังไม่บันทึก'; }; if (own && B.dirty) dirty();
    const head = () => {
      const t = total(), miss = PART.filter(([k]) => !num(f[k])).map(([, n]) => n);
      $('#gb-sum').innerHTML = `รวม <b class="${t === 100 ? '' : 'fu-bad'}">${r2(t)}</b> / 100`;
      $('#gb-hint').textContent = t === 100 ? (manual.length ? '' : 'คะแนนเต็มตั้งโดยกลุ่มสาระ') : `คะแนนเต็มรวมกันต้องได้ 100 ระบบจึงตัดเกรดให้${miss.length ? ' · ยังไม่มีคะแนนเต็มของ ' + miss.join(' / ') : ''}${manual.length ? ' · ตั้งให้ทั้งกลุ่มได้ที่แท็บ ตั้งค่า' : ''}`;
    };
    const tabs = () => $$('[data-gr]').forEach((b) => { const l = inRoom(b.dataset.gr); $('small', b).textContent = `${l.filter((p) => result(p, f).grade != null).length}/${l.length}`; });
    const line = (tr) => { const p = B.students.find((x) => x.id === tr.dataset.s), r = result(p, f); $('[data-o=kept]', tr).textContent = show(r.kept); $('[data-o=total]', tr).textContent = show(r.total); $('[data-o=grade]', tr).textContent = show(r.grade); KEYS.forEach(([k]) => { const i = $(`[data-k=${k}]`, tr); if (i) i.classList.toggle('over', num(f[k]) != null && num(p[k]) > num(f[k])); }); };
    const foot = () => {
      const s = stats(inRoom(B.room), f), c = ['pre', 'mid', 'post', 'kept', 'final', '', 'total', 'grade'], row = (n, g) => `<tr><th colspan="2">${n}</th>${c.map((k) => `<td>${k ? g(s.col[k], k) : ''}</td>`).join('')}<td colspan="2"></td></tr>`;
      $('#gb-box tfoot').innerHTML = row('ค่าเฉลี่ย', (x) => f2(x.avg)) + row('S.D.', (x) => f2(x.sd)) + row('ร้อยละ', (x) => f2(x.pct));
      $('#gb-cnt').innerHTML = `${GRADES.map((g) => `<span>เกรด ${g} <b>${s.count[g]}</b></span>`).join('')}<span>สูงสุด <b>${show(s.max) || '—'}</b></span><span>ต่ำสุด <b>${show(s.min) || '—'}</b></span>${s.wait ? `<span class="fu-bad">ยังไม่มีเกรด <b>${s.wait}</b></span>` : ''}`;
    };
    const grid = () => {
      const cell = (p, k, n) => (own ? `<input class="input" data-k="${k}" type="number" inputmode="decimal" min="0" step="any" value="${esc(show(num(p[k]) ?? p[k]))}" aria-label="${n} ${esc(p.name)}">` : esc(show(num(p[k]))));
      $('#gb-box').innerHTML = `<table class="gb-t"><thead><tr><th>ที่</th><th>ชื่อ-นามสกุล</th>${PART.slice(0, 3).map(([k, n]) => `<th>${n}<small>${num(f[k]) ?? '—'}</small></th>`).join('')}<th>รวมเก็บ<small>${r2(total() - (num(f.final) || 0))}</small></th><th>ปลายภาค<small>${num(f.final) ?? '—'}</small></th><th>เทียบโอน</th><th>รวม<small>${r2(total())}</small></th><th>เกรด</th><th>ร / มส.</th><th>หมายเหตุ</th></tr></thead>
        <tbody>${inRoom(B.room).map((p) => `<tr data-s="${esc(p.id)}"><td>${p.no ?? '—'}</td><td class="nm">${esc(p.name)}<small>${esc(p.id)}</small></td>${PART.slice(0, 3).map(([k, n]) => `<td>${cell(p, k, n)}</td>`).join('')}<td data-o="kept"></td><td>${cell(p, 'final', 'ปลายภาค')}</td><td>${cell(p, 'transfer', 'เทียบโอน')}</td><td data-o="total"></td><td data-o="grade"></td>
          <td>${own ? `<select class="input" data-k="flag" aria-label="ผล ${esc(p.name)}">${['', 'ร', 'มส.'].map((x) => `<option value="${x}" ${x === (p.flag || '') ? 'selected' : ''}>${x || '—'}</option>`).join('')}</select>` : esc(p.flag || '')}</td><td class="nt">${own ? `<input class="input" data-k="note" maxlength="100" value="${esc(p.note || '')}" aria-label="หมายเหตุ ${esc(p.name)}">` : esc(p.note || '')}</td></tr>`).join('') || `<tr><td colspan="12">${UI.empty('ไม่มีรายชื่อในห้องนี้', 'users')}</td></tr>`}</tbody><tfoot></tfoot></table>`;
      $$('#gb-box tr[data-s]').forEach(line); foot(); tabs();
    };
    $('#gb-box').insertAdjacentHTML('afterend', '<div class="gb-cnt" id="gb-cnt"></div>');
    const all = () => { head(); grid(); UI.refreshIcons(); }; all();
    $$('[data-gr]').forEach((b) => b.addEventListener('click', () => { B.room = b.dataset.gr; $$('[data-gr]').forEach((x) => { const on = x === b; x.className = 'btn ' + (on ? 'primary' : 'secondary'); x.setAttribute('aria-pressed', on); }); grid(); }));
    $('#gb-p').addEventListener('click', () => print([B.room])); if ($('#gb-pa')) $('#gb-pa').addEventListener('click', () => print(rooms));
    $('#gb-x').addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { await excel(rooms); } catch (x) { L.err(x); } finally { b.disabled = false; } });
    if (!own) return;
    $$('[data-full]').forEach((i) => { i.addEventListener('input', () => { f[i.dataset.full] = num(i.value); dirty(); head(); }); i.addEventListener('change', grid); });
    const box = $('#gb-box'), set = (el) => { const tr = el.closest('tr[data-s]'); if (!tr || !el.dataset.k) return null; B.students.find((x) => x.id === tr.dataset.s)[el.dataset.k] = el.value; dirty(); line(tr); return tr; };
    box.addEventListener('input', (e) => set(e.target)); box.addEventListener('change', (e) => { if (set(e.target)) { foot(); tabs(); } });
    box.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || !e.target.dataset.k) return; e.preventDefault(); const l = $$(`[data-k="${e.target.dataset.k}"]`, box), n = l[l.indexOf(e.target) + 1]; if (n) { n.focus(); if (n.select) n.select(); } else e.target.blur(); });
    const ids = () => new Set(B.students.map((p) => p.id)), max = () => ({ ...Object.fromEntries(PART.map(([k]) => [k, num(f[k])])), transfer: 100 });
    const put = async (P, k0, here, at) => {
      const sheet = Object.fromEntries(B.students.map((p) => [p.id, p]));
      if (await L.applyScores(P, { keys: KEYS, k0, here, at, sheet, max: max(), alive: () => B === me && !!$('#gb-box') })) { B.students = B.students.map((p) => sheet[p.id]); dirty(); grid(); }
    };
    box.addEventListener('paste', (e) => {
      const k = e.target.dataset.k, text = e.clipboardData ? e.clipboardData.getData('text') : '', k0 = KEYS.findIndex(([x]) => x === k); if (k0 < 0 || !/[\t\n]/.test(text.trim())) return;
      e.preventDefault(); const P = L.parsePaste(text, KEYS.length - k0, ids()), here = inRoom(B.room);   // from the clicked column to the right
      if (P.byId) return UI.toast('ข้อมูลที่มีรหัสนักเรียนให้ใช้ปุ่ม อัปโหลด Excel · การวางใช้เฉพาะช่องคะแนน', 'warn');
      if (P.rows[0] && P.rows[0].v.length > KEYS.length - k0) return UI.toast('คัดลอกมาหลายคอลัมน์เกินไป คัดลอกเฉพาะช่องคะแนน', 'warn');
      if (k0 < 4 && P.rows[0] && k0 + P.rows[0].v.length > 3 && k0 < 3) return UI.toast('วางข้ามช่อง รวมเก็บ ไม่ได้ วางคะแนนเก็บกับปลายภาคแยกกัน', 'warn');
      put(P, k0, here, here.findIndex((p) => p.id === e.target.closest('tr').dataset.s));
    });
    $('#gb-up').addEventListener('click', () => $('#gb-f').click());
    $('#gb-f').addEventListener('change', async (e) => {
      const x = e.target.files[0]; e.target.value = ''; if (!x) return;
      try { const P = await L.readScores(x, KEYS, ids()); if (B !== me) return; if (!P) return UI.toast('ไม่พบคอลัมน์รหัสนักเรียน หรือคอลัมน์คะแนน (ก่อน / กลางภาค / หลัง / ปลายภาค)', 'warn'); put(P, 0, [], 0); } catch (y) { L.err(y); }
    });
    $('#gb-ed').addEventListener('click', () => (B.dirty ? UI.toast('บันทึกคะแนนก่อน', 'warn') : bookDialog(H, B.term, B)));
    $('#gb-save').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const r = await Store.rpc('fu_book_save', { p: { id: B.id, seen: B.updated_at, ...(manual.length ? { full: Object.fromEntries(PART.map(([k]) => [k, num(f[k])])) } : {}), rows: B.students.map((p) => ({ s: p.id, pre: p.pre, mid: p.mid, post: p.post, final: p.final, transfer: p.transfer, flag: p.flag, note: p.note })) } });
        UI.toast('บันทึกคะแนนแล้ว', 'success'); if (B === me && $('#gb-box')) { B = { ...r, room: me.room }; const y = scrollY; draw(H); scrollTo(0, y); }
      } catch (x) { L.err(x); if (b.isConnected) b.disabled = false; }
    });
    $('#gb-del').addEventListener('click', () => {
      const n = B.students.filter((p) => KEYS.some(([k]) => num(p[k]) != null)).length;
      UI.dialog({ title: 'ลบสมุดคะแนน', submitLabel: 'ลบสมุดคะแนน', submitClass: 'accent', body: `<div>${esc(B.code)} ${esc(B.course)} · ${esc(L.roomsText(B.rooms))}</div><div class="notice danger" style="margin-top:10px">${icon('triangle-alert', 'i16')}<div>คะแนนของนักเรียน ${n} คนจะถูกลบ กู้คืนเองไม่ได้ ส่งออก Excel เก็บไว้ก่อนได้ · รายงานติดตามที่ส่งแล้วไม่ถูกลบ</div></div>${n ? '<div class="field" style="margin-top:12px"><label for="gb-w">พิมพ์คำว่า ลบ เพื่อยืนยัน</label><input class="input" id="gb-w" name="w" required pattern="ลบ" autocomplete="off"></div>' : ''}`,
        onSubmit: async () => { await Store.rpc('fu_book_delete', { p_id: B.id }); UI.toast('ลบสมุดคะแนนแล้ว', 'success'); B = null; App.go('#/fu?tab=book'); } });
    });
  }
  window.addEventListener('beforeunload', (e) => { if (B && B.dirty && $('#gb-box')) e.preventDefault(); });   // closing the tab with unsaved scores asks first

  /* ---------- print: one A4 page per room ---------- */
  function sheet(b, x) {
    const s = stats(b.students.filter((p) => roomOf(p) === x), b.full), F = s.F, c = ['pre', 'mid', 'post', 'kept', 'final', 'transfer', 'total', 'grade'], g = (n, fn) => `<tr class="st"><td colspan="3">${n}</td>${c.map((k) => `<td>${k === 'transfer' ? '' : fn(s.col[k])}</td>`).join('')}<td></td></tr>`;
    return `<div class="svq gbq"><h2>แบบบันทึกคะแนน ${esc(b.code)} ${esc(b.course)}</h2><p>ชั้น ม.${esc(x)} · ภาคเรียนที่ ${esc(b.term.split('/')[0])} ปีการศึกษา ${esc(b.term.split('/')[1])} · ครูผู้สอน ${esc(b.name)}</p>
      <table class="c"><thead><tr><th>เลขที่</th><th>เลขประจำตัว</th><th class="nm">ชื่อ - สกุล</th><th>ก่อน</th><th>กลางภาค</th><th>หลัง</th><th>รวมเก็บ</th><th>ปลายภาค</th><th>เทียบโอน</th><th>รวม</th><th>เกรด</th><th class="nt">หมายเหตุ</th></tr>
        <tr><th colspan="3">คะแนนเต็ม</th>${c.map((k) => `<th>${k === 'transfer' ? '' : k === 'grade' ? 4 : F[k] || '—'}</th>`).join('')}<th></th></tr></thead>
      <tbody>${s.res.map((p) => `<tr><td>${p.no ?? ''}</td><td>${esc(p.id)}</td><td class="nm">${esc(p.name)}</td>${c.map((k) => `<td>${esc(show(k === 'grade' ? p.grade : num(p[k])))}</td>`).join('')}<td class="nt">${esc(p.note || '')}</td></tr>`).join('')}
        ${g('รวม', (v) => show(v.sum))}${g('ค่าเฉลี่ย', (v) => f2(v.avg))}${g('S.D.', (v) => f2(v.sd))}${g('ร้อยละ', (v) => f2(v.pct))}</tbody></table>
      <table class="c sm"><tr><th>เกรด</th>${GRADES.map((x1) => `<th>${x1}</th>`).join('')}<th>ยังไม่มีเกรด</th><th>ทั้งหมด</th><th>สูงสุด</th><th>ต่ำสุด</th></tr><tr><td>จำนวน</td>${GRADES.map((x1) => `<td>${s.count[x1]}</td>`).join('')}<td>${s.wait}</td><td>${s.all}</td><td>${show(s.max)}</td><td>${show(s.min)}</td></tr><tr><td>ร้อยละ</td>${GRADES.map((x1) => `<td>${s.all ? f2(s.count[x1] * 100 / s.all) : ''}</td>`).join('')}<td>${s.all ? f2(s.wait * 100 / s.all) : ''}</td><td>${s.all ? '100' : ''}</td><td></td><td></td></tr></table></div>`;
  }
  const fileName = (b, x) => `คะแนน_${(b.code || b.course).replace(/[\\/:*?"<>|]/g, '-')}${x ? '_ม' + x.replace('/', '-') : ''}`;
  function print(l) {
    const w = stats(B.students.filter((p) => l.includes(roomOf(p))), B.full).wait;
    if (B.dirty) UI.toast('พิมพ์จากคะแนนบนหน้าจอ ซึ่งยังไม่ได้บันทึก', 'warn'); else if (w) UI.toast(`ยังไม่มีเกรด ${w} คน`, 'info');
    SUB.printSheet(l.map((x) => sheet(B, x)).join(''), fileName(B, l.length === 1 ? l[0] : ''));
  }

  /* ---------- Excel like the school's file: one sheet per room, with live formulas ---------- */
  let xl = null;
  const loadExcel = () => xl || (xl = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js'; s.onload = () => ok(window.ExcelJS); s.onerror = () => { xl = null; no(new Error('โหลดตัวสร้างไฟล์ Excel ไม่สำเร็จ')); }; document.head.appendChild(s); }));
  function roomSheet(wb, b, x) {
    const s = stats(b.students.filter((p) => roomOf(p) === x), b.full), F = s.F, ws = wb.addWorksheet('ม.' + x.replace('/', '-'), { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 }, views: [{ state: 'frozen', ySplit: 4, xSplit: 3 }] });
    const thin = { style: 'thin' }, edge = { top: thin, left: thin, bottom: thin, right: thin }, fx = (formula, result) => ({ formula, ...(result == null ? { result: '' } : { result }) }), n = s.res.length, a = 5, z = a + Math.max(n, 1) - 1, fill = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
    ws.columns = [7, 13, 30, 9, 9, 9, 10, 9, 10, 9, 8, 18].map((width) => ({ width }));
    ws.getCell('A1').value = `รายวิชา ${b.code} ${b.course}`; ws.getCell('A2').value = `ม.${x} - ครูผู้สอน ${b.name} · ภาคเรียนที่ ${b.term}`; ['A1', 'A2'].forEach((c) => { ws.getCell(c).font = { bold: true }; });
    ws.getRow(3).values = ['เลขที่', 'เลขประจำตัว', 'ชื่อ - สกุล', 'ก่อน', 'กลางภาค', 'หลัง', 'รวมเก็บ', 'ปลายภาค', 'เทียบโอน', 'รวม', 'เกรด', 'หมายเหตุ'];
    ws.getRow(4).values = ['', '', 'คะแนนเต็ม', num(F.pre), num(F.mid), num(F.post), fx('SUM(D4:F4)', F.kept), num(F.final), '', fx('G4+H4', F.total), 4, ''];
    const need = [['pre', 'D'], ['mid', 'E'], ['post', 'F'], ['final', 'H']].filter(([k]) => num(F[k])).map(([, c]) => c);
    s.res.forEach((p, i) => {
      const r = a + i, G = `J${r}`, step = `IF(${G}>79,4,IF(${G}>74,3.5,IF(${G}>69,3,IF(${G}>64,2.5,IF(${G}>59,2,IF(${G}>54,1.5,IF(${G}>49,1,0)))))))`;
      ws.getRow(r).values = [p.no ?? '', /^\d+$/.test(p.id) ? Number(p.id) : p.id, p.name, num(p.pre), num(p.mid), num(p.post), fx(`IF(COUNT(D${r}:F${r})=0,"",SUM(D${r}:F${r}))`, p.kept), num(p.final), num(p.transfer), fx(`IF(COUNT(D${r}:F${r},H${r}:I${r})=0,"",SUM(D${r}:F${r},H${r}:I${r}))`, p.total),
        p.flag ? p.flag : F.total === 100 ? fx(`IF(COUNT(${need.map((c) => c + r).join(',')})<${need.length},"",${step})`, p.grade) : '', p.note || ''];
    });
    [['รวม', 'SUM', 'sum'], ['ค่าเฉลี่ย', 'AVERAGE', 'avg'], ['S.D.', 'STDEV', 'sd'], ['ร้อยละ', '', 'pct']].forEach(([t, fn, k], i) => {
      const r = z + 1 + i, row = ['', '', t, ...['D', 'E', 'F', 'G', 'H', '', 'J', 'K'].map((c, j) => { const key = ['pre', 'mid', 'post', 'kept', 'final', '', 'total', 'grade'][j]; return c ? fx(`IFERROR(${fn ? `${fn}(${c}${a}:${c}${z})` : `${c}${z + 2}*100/${c}4`},"")`, s.col[key][k]) : ''; }), ''];
      ws.getRow(r).values = row; ws.getRow(r).font = { bold: true }; if (i) for (let c = 4; c <= 11; c++) ws.getCell(r, c).numFmt = '0.00';
    });
    for (let r = 3; r <= z + 4; r++) for (let c = 1; c <= 12; c++) { const q = ws.getCell(r, c); q.border = edge; if (c !== 3 && c !== 12) q.alignment = { horizontal: 'center' }; if (r <= 4) { q.font = { bold: true }; q.fill = fill('FFE2EFDA'); } else if ((c === 7 || c === 10) && r <= z) q.fill = fill('FFFFF2CC'); }
    const h = z + 6; ws.getCell(h, 3).value = 'เกรด'; ws.getCell(h, 4).value = 'จำนวน'; ws.getCell(h, 5).value = 'ร้อยละ';
    GRADES.forEach((g, i) => { const r = h + 1 + i; ws.getCell(r, 3).value = g; ws.getCell(r, 4).value = fx(`COUNTIF(K${a}:K${z},${typeof g === 'number' ? g : `"${g}"`})`, s.count[g]); ws.getCell(r, 5).value = fx(`IFERROR(D${r}*100/COUNTA(B${a}:B${z}),"")`, n ? s.count[g] * 100 / n : null); ws.getCell(r, 5).numFmt = '0.00'; });
    for (let r = h; r <= h + GRADES.length; r++) for (let c = 3; c <= 5; c++) { ws.getCell(r, c).border = edge; ws.getCell(r, c).alignment = { horizontal: 'center' }; if (r === h) ws.getCell(r, c).font = { bold: true }; }
    ws.getCell(h, 7).value = 'คะแนนสูงสุด'; ws.getCell(h, 9).value = fx(`MAX(J${a}:J${z})`, s.max); ws.getCell(h + 1, 7).value = 'คะแนนต่ำสุด'; ws.getCell(h + 1, 9).value = fx(`MIN(J${a}:J${z})`, s.min);
    return ws;
  }
  async function excel(rooms) {
    const X = await loadExcel(), wb = new X.Workbook(); wb.calcProperties.fullCalcOnLoad = true; rooms.forEach((x) => roomSheet(wb, B, x));
    const u = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), a = document.createElement('a'); a.href = u; a.download = fileName(B) + '.xlsx'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  }

  window.GB = { page, _test: { gradeOf, result, stats, sheet, roomSheet } };
})();
