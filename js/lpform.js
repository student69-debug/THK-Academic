/* THK-Academic: แบบบันทึกผลการตรวจสอบแผนการจัดการเรียนรู้ (เอกสารหมายเลข 3 ของโรงเรียน, ฉบับปรับปรุง 27 ต.ค. 2569) — owner, 22 Dec 2026.
   21 items มี / ไม่มี + optional note each; >= 17 มี = นำไปใช้สอนได้ (the DATABASE counts again in lp_review); the teacher types
   รายวิชา / รหัสวิชา / ตำแหน่ง / วิทยฐานะ when sending (lp_plans.info). KEYS must equal private.lp_items() (test compares). */
(function () {
  const { esc, icon, fmtDate } = UI;
  const PASS = 17;
  const FORM = [
    [1, 'มาตรฐานการเรียนรู้ ตัวชี้วัด/ผลการเรียนรู้', [['1.1', 'มีมาตรฐานการเรียนรู้'], ['1.2', 'มีตัวชี้วัดระหว่างทาง/ตัวชี้วัดปลายทาง/ผลการเรียนรู้']]],
    [2, 'สาระสำคัญ/ความคิดรวบยอด', [['2.1', 'มีสาระสำคัญที่มุ่งแสดงความคิดรวบยอดหรือแก่นของเนื้อหา'], ['2.2', 'สาระสำคัญสอดคล้องกับจุดประสงค์การเรียนรู้']]],
    [3, 'จุดประสงค์การเรียนรู้', [['3.1', 'จุดประสงค์การเรียนรู้แสดงถึงพฤติกรรมการเรียนรู้ทางด้านความรู้ (K)'],
      ['3.2', 'จุดประสงค์การเรียนรู้แสดงถึงพฤติกรรมการเรียนรู้ทางด้านทักษะ/กระบวนการ (P)'], ['3.3', 'จุดประสงค์การเรียนรู้แสดงถึงพฤติกรรมการเรียนรู้ทางด้านเจตคติ (A)']]],
    [4, 'สาระการเรียนรู้', [['4', 'สาระการเรียนรู้แสดงรายละเอียดของเรื่องที่ใช้จัดกิจกรรมการเรียนรู้']]],
    [5, 'สมรรถนะสำคัญของผู้เรียน', [['5', 'กิจกรรมการเรียนรู้ของแผนการจัดการเรียนรู้ทำให้เกิดสมรรถนะสำคัญของผู้เรียน']]],
    [6, 'คุณลักษณะอันพึงประสงค์', [['6', 'กิจกรรมการเรียนรู้ของแผนการจัดการเรียนรู้ทำให้เกิดคุณลักษณะอันพึงประสงค์ต่อผู้เรียน']]],
    [7, 'การบูรณาการ', [['7.1', 'แผนการจัดการเรียนรู้มีการบูรณาการกับหลักสูตรโรงเรียนมาตรฐานสากล'], ['7.2', 'แผนการจัดการเรียนรู้มีการบูรณาการกับโครงการ/งานอื่น ๆ']]],
    [8, 'หลักฐานการเรียนรู้', [['8', 'แผนการจัดการเรียนรู้มีการจัดกิจกรรมการเรียนรู้ที่มีภาระงาน/ชิ้นงานให้นักเรียนได้ปฏิบัติ']]],
    [9, 'กิจกรรมการเรียนรู้ (ใช้ Active Learning โดยเจาะจงว่าใช้รูปแบบ/วิธีการ/เทคนิคแบบใด)', [['9.1', 'กิจกรรมการเรียนรู้สอดคล้องกับจุดประสงค์การเรียนรู้'],
      ['9.2', 'กิจกรรมการเรียนรู้เน้นให้นักเรียนฝึกทักษะ ได้ปฏิบัติจริง เน้นผู้เรียนเป็นสำคัญ'], ['9.3', 'ครูผู้สอนจัดกิจกรรมการเรียนรู้โดยใช้รูปแบบ']]],
    [10, 'สื่อและแหล่งการเรียนรู้', [['10.1', 'มีการใช้สื่ออุปกรณ์นวัตกรรมหรือแหล่งเรียนรู้เหมาะสมกับบทเรียน'], ['10.2', 'มีสื่ออุปกรณ์/นวัตกรรม/แหล่งเรียนรู้เหมาะสมกับผู้เรียน']]],
    [11, 'การวัดและประเมินผล', [['11.1', 'ระบุวิธีวัดและเครื่องมือวัดสอดคล้องกับกิจกรรมการเรียนรู้'], ['11.2', 'มีการใช้เครื่องมือวัดอย่างหลากหลาย'],
      ['11.3', 'มีเกณฑ์ในการวัดชัดเจนและสอดคล้องกับกิจกรรมการเรียนรู้']]],
  ];
  const ITEMS = FORM.flatMap(([, , xs]) => xs);
  const KEYS = ITEMS.map(([k]) => k);
  const TEXT = Object.fromEntries(ITEMS);
  const RANKS = ['ไม่มีวิทยฐานะ', 'ชำนาญการ', 'ชำนาญการพิเศษ', 'เชี่ยวชาญ', 'เชี่ยวชาญพิเศษ'];
  const POSITIONS = ['ครู', 'ครูผู้ช่วย', 'พนักงานราชการ', 'ครูอัตราจ้าง', 'ครูชาวต่างชาติ'];
  const INFO = [['subject', 'รายวิชา', 150, 'เช่น คณิตศาสตร์พื้นฐาน 1'], ['code', 'รหัสวิชา', 30, 'เช่น ค21101'], ['position', 'ตำแหน่ง', 80, 'เช่น ครู'], ['rank', 'วิทยฐานะ', 60, '']];

  const tidy = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const infoMissing = (i) => INFO.filter(([k]) => !tidy((i || {})[k])).map(([, l]) => l);
  const termText = (t) => { const m = /^(\d)\/(\d{4})$/.exec(t || ''); return m ? `ภาคเรียนที่ ${m[1]} ปีการศึกษา ${m[2]}` : `ภาคเรียน ${esc(t || '')}`; };
  // counts of a review's answers: {yes, no, miss}
  function count(items) {
    let yes = 0, no = 0;
    KEYS.forEach((k) => { if (items && items[k] === true) yes++; else if (items && items[k] === false) no++; });
    return { yes, no, miss: KEYS.length - yes - no };
  }
  const verdict = (c) => c.miss ? ['ยังตรวจไม่ครบ', 'b-neutral'] : c.yes >= PASS ? ['นำไปใช้สอนได้', 'b-success'] : ['เห็นควรปรับปรุง', 'b-danger'];
  const improveText = (items) => KEYS.filter((k) => items[k] === false).map((k) => `ข้อ ${k} ${TEXT[k]}`).join('\n').slice(0, 1000);

  /* ---------- the teacher's part (แผนการสอน box) ---------- */
  function infoHtml(info, ed) {
    const i = info || {}, dis = ed ? '' : 'disabled';
    return `<div class="lp-info"><h4 style="margin:12px 0 6px">ข้อมูลสำหรับแบบบันทึกผลการตรวจสอบ</h4>
      <div class="form-grid">${INFO.map(([k, l, max, ph]) => k === 'rank'
        ? `<div class="field"><label for="lpi-${k}">${l}</label><select class="input" id="lpi-${k}" data-lpi="${k}" ${dis}><option value="">— เลือก —</option>
            ${[...new Set([...RANKS, ...(i.rank && !RANKS.includes(i.rank) ? [i.rank] : [])])].map((r) => `<option ${r === i.rank ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></div>`
        : `<div class="field"><label for="lpi-${k}">${l}</label><input class="input" id="lpi-${k}" data-lpi="${k}" maxlength="${max}" value="${esc(i[k] || '')}"
            placeholder="${esc(ph)}" ${k === 'position' ? 'list="lpi-pos"' : ''} ${dis}></div>`).join('')}</div>
      <datalist id="lpi-pos">${POSITIONS.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <div class="muted small" style="margin-top:4px">ส่งแผน 1 รายวิชาต่อภาคเรียน · ระบบใส่ชื่อครูและกลุ่มสาระให้เอง</div></div>`;
  }
  const infoValue = (root) => Object.fromEntries(INFO.map(([k]) => { const el = root.querySelector(`[data-lpi="${k}"]`); return [k, el ? tidy(el.value) : ''];  }));
  const infoView = (info) => {
    const i = info || {};
    return infoMissing(i).length === INFO.length ? '<div class="muted small">ครูยังไม่ได้กรอกรายวิชา (ส่งก่อนมีแบบบันทึกผล)</div>'
      : `<div class="lp-infov small">${INFO.map(([k, l]) => `<span><b>${l}</b> ${esc(i[k] || '–')}</span>`).join('')}</div>`;
  };

  /* ---------- result for the teacher / view window ---------- */
  function resultHtml(p) {
    const r = p.review; if (!r || !r.items) return '';
    const c = count(r.items), [vt, vc] = verdict(c), no = KEYS.filter((k) => r.items[k] === false);
    return `<div class="lp-res"><div><span class="badge ${vc}">${esc(vt)}</span> <b>มี ${c.yes} / ${KEYS.length} ข้อ</b> (${Math.round(c.yes * 100 / KEYS.length)}%)
        <span class="muted small">· ${esc(r.by || p.checked_name || '')} · ${fmtDate(r.at || p.checked_at, true)}</span></div>
      ${no.length ? `<div class="small" style="margin-top:6px"><b>ข้อที่ยังไม่มี</b><ul class="lp-res-l">${no.map((k) => `<li>ข้อ ${esc(k)} ${esc(TEXT[k])}${r.notes && r.notes[k] ? `<div class="muted">ข้อเสนอแนะ: ${esc(r.notes[k])}</div>` : ''}</li>`).join('')}</ul></div>` : ''}
      ${r.style ? `<div class="small"><b>รูปแบบการสอน (9.3):</b> ${esc(r.style)}</div>` : ''}
      ${KEYS.some((k) => r.items[k] === true && r.notes && r.notes[k]) ? `<details class="small"><summary>ข้อเสนอแนะข้ออื่น</summary><ul class="lp-res-l">${KEYS.filter((k) => r.items[k] === true && r.notes && r.notes[k]).map((k) => `<li>ข้อ ${esc(k)}: ${esc(r.notes[k])}</li>`).join('')}</ul></details>` : ''}
      </div>`;
  }

  /* ---------- the checker's form (right side of the check window) ---------- */
  function formHtml(prev) {
    const it = (prev && prev.items) || {}, nt = (prev && prev.notes) || {};
    return `<div class="lpf" id="lpf"><div class="lpf-top"><b>แบบบันทึกผลการตรวจสอบ (${KEYS.length} ข้อ)</b>
        <span class="lpf-acts"><button type="button" class="btn secondary sm" data-lpf-all>${icon('check-check', 'i16')}มีทุกข้อ</button>
        <button type="button" class="btn ghost sm" data-lpf-clear>ล้าง</button></span></div>
      ${prev && prev.items ? '<div class="notice info small">' + icon('history', 'i16') + '<div>ผลการตรวจครั้งก่อนกรอกไว้ให้แล้ว แก้เฉพาะข้อที่เปลี่ยน</div></div>' : ''}
      ${FORM.map(([n, title, xs]) => `<section class="lpf-g"><h5>${n}. ${esc(title)}</h5>${xs.map(([k, t]) => `<div class="lpf-i" data-k="${k}">
        <div class="lpf-q"><b>${k}</b> ${esc(t)}</div>
        <div class="lpf-yn" role="radiogroup" aria-label="ข้อ ${k}">
          <label class="lpf-c yes"><input type="radio" name="lpf-${k}" value="1" ${it[k] === true ? 'checked' : ''}>มี</label>
          <label class="lpf-c no"><input type="radio" name="lpf-${k}" value="0" ${it[k] === false ? 'checked' : ''}>ไม่มี</label>
          <button type="button" class="lpf-nb" data-lpf-note="${k}" aria-expanded="${nt[k] ? 'true' : 'false'}">${icon('message-square-plus', 'i16')}ข้อเสนอแนะ</button></div>
        ${k === '9.3' ? `<input class="input lpf-style" data-lpf-style maxlength="300" placeholder="รูปแบบ / วิธีการ / เทคนิค เช่น 5E, Problem-based" value="${esc((prev && prev.style) || '')}" aria-label="รูปแบบการสอน ข้อ 9.3">` : ''}
        <input class="input lpf-note" data-note="${k}" maxlength="500" placeholder="ข้อเสนอแนะข้อ ${k} (ถ้ามี)" value="${esc(nt[k] || '')}" ${nt[k] ? '' : 'hidden'} aria-label="ข้อเสนอแนะข้อ ${k}">
        </div>`).join('')}</section>`).join('')}
      <div class="field"><label for="lpf-imp">เห็นควรปรับปรุงในหัวข้อต่อไปนี้ <span class="muted small">(ต้องกรอกเมื่อ "มี" ไม่ถึง ${PASS} ข้อ)</span></label>
        <textarea class="input" id="lpf-imp" data-lpf-imp rows="4" maxlength="1000">${esc((prev && prev.improve) || '')}</textarea></div>
      <div class="lpf-sum" data-lpf-sum aria-live="polite"></div></div>`;
  }
  function bindForm(root) {
    const box = root.querySelector('#lpf'), imp = box.querySelector('[data-lpf-imp]'), sum = box.querySelector('[data-lpf-sum]');
    let dirty = !!imp.value.trim();
    const items = () => Object.fromEntries(KEYS.map((k) => { const x = box.querySelector(`input[name="lpf-${k}"]:checked`); return [k, x ? x.value === '1' : undefined]; }));
    const draw = () => {
      const it = items(), c = count(it), [vt, vc] = verdict(c);
      if (!dirty) imp.value = c.yes < PASS ? improveText(it) : '';
      box.querySelectorAll('.lpf-i').forEach((el) => { const v = it[el.dataset.k]; el.classList.toggle('is-yes', v === true); el.classList.toggle('is-no', v === false); });
      sum.innerHTML = `<span class="badge ${vc}">${esc(vt)}</span> มี <b>${c.yes}</b> / ${KEYS.length} ข้อ (${Math.round(c.yes * 100 / KEYS.length)}%)
        · ไม่มี ${c.no}${c.miss ? ` · <b>ยังไม่ตรวจ ${c.miss} ข้อ</b>` : ''} <span class="muted small">· เกณฑ์ ${PASS} ข้อขึ้นไป</span>`;
    };
    box.addEventListener('change', (e) => { if (e.target.matches('input[type=radio]')) draw(); });
    imp.addEventListener('input', () => { dirty = !!imp.value.trim(); });
    box.addEventListener('click', (e) => {
      const n = e.target.closest('[data-lpf-note]');
      if (n) { const el = box.querySelector(`[data-note="${n.dataset.lpfNote}"]`); el.hidden = !el.hidden; n.setAttribute('aria-expanded', String(!el.hidden)); if (!el.hidden) el.focus(); return; }
      if (e.target.closest('[data-lpf-all]')) { KEYS.forEach((k) => { box.querySelector(`input[name="lpf-${k}"][value="1"]`).checked = true; }); draw(); return; }
      if (e.target.closest('[data-lpf-clear]')) { box.querySelectorAll('input[type=radio]').forEach((x) => { x.checked = false; }); draw(); }
    });
    draw();
    return {
      value() {
        const it = items(), c = count(it), notes = {};
        box.querySelectorAll('[data-note]').forEach((el) => { const v = tidy(el.value); if (v) notes[el.dataset.note] = v; });
        return { items: it, notes, style: tidy(box.querySelector('[data-lpf-style]').value), improve: imp.value.trim(), missing: KEYS.filter((k) => it[k] === undefined), ...c };
      },
      focus(k) { const el = box.querySelector(`.lpf-i[data-k="${k}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('need'); const r = el.querySelector('input[type=radio]'); if (r) r.focus(); } },
    };
  }

  /* ---------- printed form (drawn from the saved row each time) ---------- */
  function sheet(p) {
    const r = p.review || {}, it = r.items || {}, nt = r.notes || {}, i = p.info || {}, c = count(it), ok = !c.miss && c.yes >= PASS;
    const u = (v, w) => v ? `<span class="lpq-u">${esc(v)}</span>` : `<span class="lpq-u" style="min-width:${w}">&nbsp;</span>`;
    const tick = (v) => (v ? '✓' : '');
    const rows = FORM.map(([n, title, xs]) => xs.map(([k, t], j) => `<tr>${j ? '' : `<td rowspan="${xs.length}" class="c">${n}</td><td rowspan="${xs.length}">${esc(title)}</td>`}
      <td>${k} ${esc(t)}${k === '9.3' ? ' ' + (r.style ? `<u>${esc(r.style)}</u>` : '.................................') : ''}</td>
      <td class="c">${tick(it[k] === true)}</td><td class="c">${tick(it[k] === false)}</td><td>${esc(nt[k] || '')}</td></tr>`).join('')).join('');
    const date = r.at || p.checked_at;
    return `<div class="svq lpq">
      <div class="lpq-hd"><img src="img/school.png?v=20261226f" alt=""><h2>แบบบันทึกผลการตรวจสอบแผนการจัดการเรียนรู้</h2>${p.kind === 'post' ? '<div><b>เอกสารที่ตรวจ: บันทึกหลังแผน</b></div>' : ''}
        <div>กลุ่มสาระการเรียนรู้ ${u(p.dept, '60mm')}</div>
        <div>รายวิชา ${u(i.subject, '45mm')} รหัสวิชา ${u(i.code, '20mm')} ${termText(p.term)}</div>
        <div>ครูผู้สอน ${u(p.name, '50mm')} ตำแหน่ง ${u(i.position, '20mm')} วิทยฐานะ ${u(i.rank, '30mm')}</div></div>
      <table><colgroup><col style="width:5%"><col style="width:18%"><col><col style="width:6%"><col style="width:6%"><col style="width:18%"></colgroup>
        <thead><tr><th rowspan="2">ที่</th><th rowspan="2">องค์ประกอบ<br>แผนการจัดการเรียนรู้</th><th rowspan="2">ประเด็นการตรวจสอบ</th><th colspan="2">บันทึกผลการตรวจสอบ</th><th rowspan="2">ข้อเสนอแนะ<br>(ถ้ามี)</th></tr>
          <tr><th>มี</th><th>ไม่มี</th></tr></thead>
        <tbody>${rows}<tr><td colspan="3" class="c"><b>รวม ${KEYS.length} ข้อ</b></td><td class="c"><b>${r.items ? c.yes : ''}</b></td><td class="c"><b>${r.items ? c.no : ''}</b></td><td></td></tr></tbody></table>
      <div class="lpq-op"><b>บันทึกความเห็นของผู้ตรวจแผนการจัดการเรียนรู้</b>
        <div>( ${r.items && ok ? '✓' : '&nbsp;&nbsp;'} ) นำไปใช้สอนได้ (ร้อยละ 80 ขึ้นไป หรือมีประเด็นการตรวจสอบ จำนวน ${PASS} ข้อขึ้นไป)</div>
        <div>( ${r.items && !ok ? '✓' : '&nbsp;&nbsp;'} ) เห็นควรปรับปรุงในหัวข้อต่อไปนี้</div>
        <div class="lpq-imp">${r.improve && !ok ? esc(r.improve).replace(/\n/g, '<br>') : '.....................................................................................................................<br>.....................................................................................................................'}</div></div>
      <div class="lpq-signs">
        <div>ลงชื่อ....................................ผู้ตรวจแผนการจัดการเรียนรู้<br>( ${r.by || p.checked_name ? esc(r.by || p.checked_name) : '...............................................'} )<br>${date ? fmtDate(date) : '........ / ............................ / ..............'}</div>
        <div>ลงชื่อ....................................หัวหน้ากลุ่มสาระการเรียนรู้<br>( ............................................... )<br>........ / ............................ / ..............</div></div>
      <div class="lpq-keep">หัวหน้ากลุ่มสาระเก็บไว้</div></div>`;
  }
  function printForm(p) {
    const html = sheet(p), name = `แบบบันทึกผลตรวจ${p.kind === 'post' ? 'บันทึกหลังแผน' : 'แผน'}_${(p.name || '').replace(/\s+/g, '_')}_${(p.term || '').replace('/', '-')}`;
    const d = UI.dialog({ title: 'ตัวอย่างก่อนพิมพ์ · แบบบันทึกผลการตรวจสอบ', size: 'lg', body: `<div class="sv-preview">${html}</div>`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button><button type="button" class="btn secondary" data-lpq-pdf>${icon('download', 'i16')}ดาวน์โหลด PDF</button><button type="button" class="btn primary" data-lpq-print>${icon('printer', 'i16')}พิมพ์</button>` });
    UI.refreshIcons();
    d.form.querySelector('[data-lpq-print]').addEventListener('click', () => {
      const s = document.getElementById('print-sheet'); s.innerHTML = html; document.body.classList.add('printing-sheet');
      const t0 = document.title; document.title = name + ' · TK-Academic';
      const done = () => { document.title = t0; document.body.classList.remove('printing-sheet'); s.innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done); window.print();
    });
    d.form.querySelector('[data-lpq-pdf]').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await SV.pdfOf(html, name + '.pdf'); } catch (err) { UI.toast('สร้าง PDF ไม่สำเร็จ: ' + err.message, 'error'); } finally { b.disabled = false; }
    });
  }

  window.LPF = { PASS, KEYS, FORM, infoHtml, infoValue, infoMissing, infoView, resultHtml, formHtml, bindForm, sheet, printForm, _test: { count, verdict, improveText, termText } };
})();
