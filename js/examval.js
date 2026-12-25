/* ประเมินการจัดสอบ (menu ev; owner, 24 Dec 2026). ANONYMOUS: the database gives totals only, never who answered what (ev_summary), and nothing below 3 answers.
   Everything goes through ev_* functions; the tables cannot be read. Design: docs/superpowers/specs/2026-12-24-exam-evaluation-design.md */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const SCALE = [[5, 'มากที่สุด'], [4, 'มาก'], [3, 'ปานกลาง'], [2, 'น้อย'], [1, 'น้อยที่สุด']];
  // กลุ่มสาระ in the system → the name on this form
  const DEPT = { 'วิทยาศาสตร์และเทคโนโลยี': 'วิทยาศาสตร์', 'คอมพิวเตอร์': 'เทคโนโลยี (คอมพิวเตอร์)', 'ภาษาต่างประเทศ': 'ภาษาอังกฤษ', 'กิจกรรมพัฒนาผู้เรียน': 'งานแนะแนว' };
  let forms = [], draft = null;   // draft = { id, step, a: answer, had: answered before }

  /* ---------- pure helpers (tests) ---------- */
  const itemsOf = (f) => f.sides.flatMap((s) => s.items);
  // counts = [n1, n2, n3, n4, n5] → mean and sample SD (n−1), 2 decimals
  function stat(c) {
    const n = c.reduce((a, b) => a + b, 0); if (!n) return { n: 0, mean: null, sd: null };
    const m = c.reduce((a, x, i) => a + x * (i + 1), 0) / n, v = n > 1 ? c.reduce((a, x, i) => a + x * (i + 1 - m) ** 2, 0) / (n - 1) : 0;
    return { n, mean: Math.round(m * 100) / 100, sd: Math.round(Math.sqrt(v) * 100) / 100 };
  }
  const levelOf = (m) => (m == null ? '—' : m >= 4.51 ? 'มากที่สุด' : m >= 3.51 ? 'มาก' : m >= 2.51 ? 'ปานกลาง' : m >= 1.51 ? 'น้อย' : 'น้อยที่สุด');
  const add = (list) => list.reduce((a, c) => a.map((x, i) => x + c[i]), [0, 0, 0, 0, 0]);
  // per side: its items with stats + the side itself (all its scores together); overall = every score
  function results(form, counts) {
    let i = 0;
    const sides = form.sides.map((s) => { const cs = s.items.map(() => counts[i++]); return { name: s.name, items: s.items.map((label, k) => ({ label, counts: cs[k], ...stat(cs[k]) })), ...stat(add(cs)) }; });
    return { sides, all: stat(add(counts)) };
  }
  function pickProblem(list, v, none) {   // ไม่พบปัญหา stands alone
    if (list.includes(v)) return list.filter((x) => x !== v);
    return v === none ? [v] : [...list.filter((x) => x !== none), v];
  }
  const emptyAnswer = (form, dept) => ({ statuses: [], dept: form.depts.includes(dept) ? dept : '', scores: itemsOf(form).map(() => null), problems: [], problem_note: '', texts: form.texts.map(() => '') });
  // the first thing missing: { step, sel, msg } or null
  function missing(form, a) {
    if (!a.statuses.length) return { step: 1, sel: '#ev-st', msg: 'เลือกสถานะผู้ตอบอย่างน้อย 1 ข้อ' };
    if (!a.dept) return { step: 1, sel: '#ev-dept', msg: 'เลือกกลุ่มสาระ / หน่วยงาน' };
    const i = a.scores.findIndex((x) => !x); if (i >= 0) return { step: 2, sel: '#ev-q' + i, msg: `ยังไม่ได้ตอบข้อ ${i + 1}` };
    if (!a.problems.length) return { step: 3, sel: '#ev-pr', msg: 'ตอนที่ 3 เลือกอย่างน้อย 1 ข้อ (ถ้าไม่มีให้เลือก "ไม่พบปัญหา")' };
    return null;
  }
  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const f2 = (x) => (x == null ? '—' : x.toFixed(2));

  /* ---------- page ---------- */
  const reader = () => Store.isAdmin('ev') || Store.isExec();
  const bar = (cur) => `<div class="tabs">${[['mine', 'ตอบแบบประเมิน']].concat(reader() ? [['summary', 'สรุปผล']] : [], Store.isAdmin('ev') ? [['settings', 'ตั้งค่า']] : [])
    .map(([k, l]) => `<a href="#/ev${k === 'mine' ? '' : '?tab=' + k}" class="${k === cur ? 'on' : ''}">${l}</a>`).join('')}${CL.tab('#/ev?tab=history', cur === 'history')}</div>`;
  const out = (cur, html) => App.setPage('ประเมินการจัดสอบ', `${bar(cur)}<div style="margin-top:12px">${html}</div>`);
  const card = (h) => `<div class="card"><div class="card-body">${h}</div></div>`;
  const load = async () => { forms = (await Store.rpc('ev_list')) || []; };
  const formSel = (id) => `<div class="field"><label>แบบประเมิน</label><select class="input" id="ev-form">${forms.map((f) => `<option value="${esc(f.id)}" ${f.id === id ? 'selected' : ''}>${esc(f.subtitle || f.title)}</option>`).join('')}</select></div>`;

  async function page(q) {
    const tab = q.get('tab') || 'mine';
    if (tab === 'history') return out(tab, CL.html('ev'));
    out(tab, card('กำลังโหลด…'));
    try {
      await load();
      const f = forms.find((x) => x.id === q.get('f')) || forms[0];
      if (tab === 'summary' && reader()) return f ? await summary(f, q) : out(tab, card(UI.empty('ยังไม่มีแบบประเมิน', 'clipboard-list')));
      if (tab === 'settings' && Store.isAdmin('ev')) return f ? settings(f) : out(tab, card(UI.empty('ยังไม่มีแบบประเมิน', 'clipboard-list')));
      return await mine(q.get('f'));
    } catch (e) { out(tab, card(UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert'))); }
  }

  /* ---------- answering ---------- */
  const key = (id) => 'ev-draft:' + id;
  const keep = () => { try { sessionStorage.setItem(key(draft.id), JSON.stringify({ a: draft.a, step: draft.step })); } catch (e) { /* private mode */ } };
  async function mine(id) {
    const list = forms.filter((f) => f.now || f.done);
    if (!list.length) return out('mine', card(UI.empty('ตอนนี้ยังไม่มีแบบประเมินที่เปิดรับ', 'clipboard-list')));
    const f = list.find((x) => x.id === id) || list.find((x) => x.now && !x.done) || list[0];
    if (f.done && !(draft && draft.id === f.id)) return thanks(f, list);
    if (!f.now) { draft = null; return thanks(f, list); }
    if (!draft || draft.id !== f.id) {
      let s = null; try { s = JSON.parse(sessionStorage.getItem(key(f.id)) || 'null'); } catch (e) { /* unreadable draft */ }
      const p = Store.profile, dept = p.role === 'executive' ? f.form.depts[f.form.depts.length - 1] : DEPT[p.dept] || p.dept;
      draft = { id: f.id, step: 1, a: emptyAnswer(f.form, dept), had: false };
      if (s && s.a && s.a.scores && s.a.scores.length === draft.a.scores.length) { draft.a = s.a; draft.step = s.step || 1; }
    }
    form(f, list);
  }
  const pick = (f, list) => (list.length > 1 ? `<div class="toolbar"><div class="field"><label>แบบประเมิน</label><select class="input" id="ev-form">${list.map((x) => `<option value="${esc(x.id)}" ${x.id === f.id ? 'selected' : ''}>${esc(x.subtitle || x.title)}${x.done ? ' (ตอบแล้ว)' : ''}</option>`).join('')}</select></div></div>` : '');
  const bindPick = (tab) => { const s = $('#ev-form'); if (s) s.addEventListener('change', () => { draft = null; App.go('#/ev?' + new URLSearchParams({ ...(tab ? { tab } : {}), f: s.value })); }); };
  function thanks(f, list) {
    out('mine', `${pick(f, list)}${card(`<div class="ev-ty">${icon(f.done ? 'circle-check' : 'lock')}<h3>${f.done ? 'ขอบคุณที่ให้ความร่วมมือในการประเมิน' : 'ปิดรับแล้ว'}</h3>
      <div>${esc(f.title)}</div><div class="muted">${esc(f.subtitle)}</div>
      ${f.done && f.now ? `<div class="muted small">แก้คำตอบได้จนกว่าจะปิดรับ${f.due ? ' (วันสุดท้าย ' + fmtDate(f.due) + ')' : ''}</div><button class="btn secondary" id="ev-edit">${icon('pencil', 'i16')}แก้คำตอบ</button>` : ''}</div>`)}`);
    bindPick('');
    const b = $('#ev-edit'); if (b) b.addEventListener('click', async () => {
      b.disabled = true;
      try { const a = await Store.rpc('ev_mine', { p_form: f.id }); draft = { id: f.id, step: 1, a: { ...a, problem_note: a.problem_note || '' }, had: true }; form(f, list); } catch (e) { b.disabled = false; UI.toast(e.message, 'error'); }
    });
  }
  function form(f, list) {
    const F = f.form, a = draft.a, st = draft.step, n = a.scores.filter(Boolean).length, N = a.scores.length;
    const names = ['ข้อมูลทั่วไป', 'ผลการประเมิน', 'ปัญหาที่พบ', 'ข้อเสนอแนะ'];
    const chk = (nm, v, on, type = 'checkbox') => `<label class="ev-opt"><input type="${type}" name="${nm}" value="${esc(v)}" ${on ? 'checked' : ''}><span>${esc(v)}</span></label>`;
    let i = 0;
    const body = st === 1 ? `<p>${esc(f.intro)}</p>
        <fieldset id="ev-st"><legend>1. สถานะผู้ตอบแบบประเมิน <span class="muted small">(เลือกได้มากกว่า 1 ข้อ)</span></legend><div class="ev-opts">${F.statuses.map((x) => chk('st', x, a.statuses.includes(x))).join('')}</div></fieldset>
        <fieldset id="ev-dept"><legend>2. กลุ่มสาระการเรียนรู้ / หน่วยงาน</legend><div class="ev-opts">${F.depts.map((x) => chk('dept', x, a.dept === x, 'radio')).join('')}</div></fieldset>`
      : st === 2 ? F.sides.map((s, k) => `<h4 class="ev-side">ด้านที่ ${k + 1} ${esc(s.name)}</h4>${s.items.map((x) => { const q = i++; return `<fieldset class="ev-q" id="ev-q${q}"><legend>${q + 1}. ${esc(x)}</legend>
          <div class="ev-sc">${SCALE.map(([v, l]) => `<label><input type="radio" name="q${q}" value="${v}" ${a.scores[q] === v ? 'checked' : ''}><span><b>${v}</b><small>${l}</small></span></label>`).join('')}</div></fieldset>`; }).join('')}`).join('')
      : st === 3 ? `<fieldset id="ev-pr"><legend>1. ท่านพบปัญหาหรืออุปสรรคในขั้นตอนใดบ้าง <span class="muted small">(เลือกได้มากกว่า 1 ข้อ)</span></legend><div class="ev-opts one">${F.problems.map((x) => chk('pr', x, a.problems.includes(x))).join('')}</div></fieldset>
        <div class="field"><label for="ev-note">2. ปัญหาที่พบเพิ่มเติม (โปรดระบุ)</label><textarea class="input" id="ev-note" rows="3" maxlength="1000">${esc(a.problem_note)}</textarea></div>`
      : `<div class="muted small" style="margin-bottom:8px">ไม่บังคับ เว้นว่างได้</div>${F.texts.map((x, k) => `<div class="field" style="margin-bottom:12px"><label for="ev-t${k}">${k + 1}. ${esc(x)}</label><textarea class="input" id="ev-t${k}" data-t="${k}" rows="3" maxlength="1000">${esc(a.texts[k] || '')}</textarea></div>`).join('')}`;
    out('mine', `${pick(f, list)}${card(`<h3 style="margin:0">${esc(f.title)}</h3><div class="muted">${esc(f.subtitle)}${f.due ? ' · ตอบได้ถึง ' + fmtDate(f.due) : ''}</div>
      <div class="notice info" style="margin:10px 0">${icon('shield-check', 'i16')}<div>คำตอบของคุณไม่แสดงชื่อ ผู้ดูแลเห็นเพียงว่าใครตอบแล้ว และเห็นผลเป็นยอดรวมเท่านั้น</div></div>
      <div class="ev-steps">${names.map((x, k) => `<button type="button" data-step="${k + 1}" class="${st === k + 1 ? 'on' : ''}" ${st === k + 1 ? 'aria-current="step"' : ''}><b>${k + 1}</b><span>${x}</span></button>`).join('')}</div>
      <div id="ev-body">${body}</div>
      <div class="ev-foot"><button type="button" class="btn ghost" id="ev-prev" ${st === 1 ? 'disabled' : ''}>${icon('arrow-left', 'i16')}ก่อนหน้า</button><span class="muted small" id="ev-n">ตอบแล้ว ${n} / ${N} ข้อ</span>
        ${st < 4 ? `<button type="button" class="btn primary" id="ev-next">ถัดไป${icon('arrow-right', 'i16')}</button>` : `<button type="button" class="btn primary" id="ev-send">${icon('send', 'i16')}${draft.had ? 'บันทึกการแก้ไข' : 'ส่งแบบประเมิน'}</button>`}</div>`)}`);
    bindPick('');
    const go = (s, m) => {
      draft.step = s; keep(); form(f, list);
      const el = m && $(m.sel); if (el) { el.classList.add('need'); el.scrollIntoView({ block: 'center' }); } else $('.ev-steps').scrollIntoView({ block: 'start' });
    };
    $('.ev-steps').addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b) go(+b.dataset.step); });
    $('#ev-prev').addEventListener('click', () => go(st - 1));
    if ($('#ev-next')) $('#ev-next').addEventListener('click', () => { const m = missing(F, a); if (m && m.step === st) { UI.toast(m.msg, 'warn'); return go(st, m); } go(st + 1); });
    $('#ev-body').addEventListener('change', (e) => {
      const t = e.target, fs = t.closest('fieldset'); if (fs) fs.classList.remove('need');
      if (t.name === 'st') a.statuses = $$('[name=st]:checked').map((x) => x.value);
      else if (t.name === 'dept') a.dept = t.value;
      else if (t.name === 'pr') { a.problems = pickProblem(a.problems, t.value, F.none); $$('[name=pr]').forEach((x) => { x.checked = a.problems.includes(x.value); }); }
      else if (/^q\d+$/.test(t.name)) { a.scores[+t.name.slice(1)] = +t.value; $('#ev-n').textContent = `ตอบแล้ว ${a.scores.filter(Boolean).length} / ${N} ข้อ`; }
      keep();
    });
    $('#ev-body').addEventListener('input', (e) => { const t = e.target; if (t.id === 'ev-note') a.problem_note = t.value; else if (t.dataset.t) a.texts[+t.dataset.t] = t.value; else return; keep(); });
    if ($('#ev-send')) $('#ev-send').addEventListener('click', async (e) => {
      const m = missing(F, a); if (m) { UI.toast(m.msg, 'warn'); return go(m.step, m); }
      const b = e.currentTarget; b.disabled = true;
      try {
        await Store.rpc('ev_answer_save', { p_form: f.id, p: a });
        try { sessionStorage.removeItem(key(f.id)); } catch (x) { /* private mode */ }
        draft = null; UI.toast('ส่งแบบประเมินแล้ว ขอบคุณครับ', 'success'); Store.loadEv(); await load(); mine(f.id);
      } catch (x) { b.disabled = false; UI.toast(x.message, 'error'); }
    });
  }

  /* ---------- สรุปผล ---------- */
  async function summary(f, q) {
    const st = q.get('st') || '', dp = q.get('dept') || '', F = f.form;
    const [r, who] = await Promise.all([Store.rpc('ev_summary', { p_form: f.id, p_status: st || null, p_dept: dp || null }), Store.rpc('ev_who', { p_form: f.id })]);
    const done = who.filter((x) => x.done).length, sel = (id, label, all, list, cur) => `<div class="field"><label>${label}</label><select class="input" id="${id}"><option value="">${all}</option>${list.map((x) => `<option ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>`;
    const res = r.hidden ? null : results(F, r.counts), stat1 = (l, v, tone, ic, hint) => `<div class="stat card"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${l}</div><div class="val">${v}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
    const btns = r.hidden ? '' : `<div style="display:flex;flex-wrap:wrap;gap:8px;align-self:flex-end"><button class="btn green" id="ev-xlsx">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button><button class="btn blue" id="ev-print">${icon('printer', 'i16')}พิมพ์รายงาน</button></div>`;
    const whoTable = `<details class="card" style="margin-top:12px"><summary class="card-body" style="cursor:pointer"><b>ใครตอบแล้ว / ยังไม่ตอบ</b> <span class="muted small">(บอกเฉพาะว่าตอบหรือยัง ไม่บอกว่าตอบอะไร)</span></summary><div class="card-body">
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ</th><th>กลุ่มสาระ</th><th>สถานะ</th></tr></thead><tbody>${[...who].sort((x, y) => x.done - y.done).map((x) => `<tr><td>${esc(x.name || '')}</td><td>${esc(x.dept || '—')}</td><td><span class="badge ${x.done ? 'b-success' : 'b-warning'}">${x.done ? 'ตอบแล้ว' : 'ยังไม่ตอบ'}</span></td></tr>`).join('')}</tbody></table></div></div></details>`;
    const head = `<div class="toolbar">${formSel(f.id)}${sel('ev-fst', 'สถานะผู้ตอบ', 'ทุกสถานะ', F.statuses, st)}${sel('ev-fdp', 'กลุ่มสาระ / หน่วยงาน', 'ทุกกลุ่ม', F.depts, dp)}${btns}</div>
      <div class="cards-row">${stat1('ผู้ตอบ', `${done}<small> / ${who.length} คน</small>`, 'blue', 'users', who.length ? Math.round(done / who.length * 100) + '%' : '')}${res ? stat1('ค่าเฉลี่ยรวม', f2(res.all.mean), 'green', 'award', 'SD ' + f2(res.all.sd)) + stat1('แปลผล', levelOf(res.all.mean), '', 'chart-column') + stat1(st || dp ? 'ผู้ตอบตามตัวกรอง' : 'คำตอบที่นำมาคิด', r.n, 'amber', 'filter') : ''}</div>`;
    const probs = res && F.problems.map((x) => [x, r.problems[x] || 0]).sort((x, y) => y[1] - x[1]).filter((x) => x[1]);
    const texts = res && [['ปัญหาที่พบเพิ่มเติม', r.notes], ...F.texts.map((x, i) => [x, r.texts[i] || []])];
    out('summary', head + (r.hidden ? card(UI.empty(st || dp ? 'กลุ่มที่เลือกมีผู้ตอบไม่ถึง 3 คน จึงไม่แสดงผล เพื่อไม่ให้รู้ว่าใครตอบอะไร' : 'แสดงผลเมื่อมีผู้ตอบอย่างน้อย 3 คน เพื่อไม่ให้รู้ว่าใครตอบอะไร', 'shield-check'))
      : `${card(`<h4 style="margin:0 0 8px">ผลการประเมินการดำเนินงานจัดสอบ</h4><div class="tbl-wrap"><table class="tbl ev-t" data-no-page><thead><tr><th>รายการประเมิน</th>${SCALE.map(([v]) => `<th>${v}</th>`).join('')}<th><span class="ev-xb">X</span></th><th>SD</th><th>แปลผล</th></tr></thead><tbody>${rowsHtml(res)}</tbody></table></div>
          <div class="muted small" style="margin-top:6px">เกณฑ์: 4.51–5.00 มากที่สุด · 3.51–4.50 มาก · 2.51–3.50 ปานกลาง · 1.51–2.50 น้อย · 1.00–1.50 น้อยที่สุด · SD แบบ n−1</div>`)}
        <div style="margin-top:12px">${card(`<h4 style="margin:0 0 8px">ปัญหาและอุปสรรคที่พบ</h4>${probs.map(([x, n]) => `<div class="ev-bar"><div>${esc(x)}</div><div class="tr"><i style="width:${Math.round(n / r.n * 100)}%"></i></div><b>${n} คน (${Math.round(n / r.n * 100)}%)</b></div>`).join('')}`)}</div>
        <div style="margin-top:12px">${card(`<h4 style="margin:0 0 8px">ข้อเสนอแนะ</h4>${texts.map(([x, l]) => `<div style="margin-bottom:12px"><b>${esc(x)}</b> <span class="muted small">(${l.length})</span>${l.length ? `<ul class="ev-ul">${l.map((y) => `<li>${esc(y)}</li>`).join('')}</ul>` : '<div class="muted small">ไม่มีผู้เสนอ</div>'}</div>`).join('')}`)}</div>`) + whoTable);
    bindPick('summary');
    const goto = () => App.go('#/ev?' + new URLSearchParams({ tab: 'summary', f: f.id, ...($('#ev-fst').value ? { st: $('#ev-fst').value } : {}), ...($('#ev-fdp').value ? { dept: $('#ev-fdp').value } : {}) }));
    $('#ev-fst').addEventListener('change', goto); $('#ev-fdp').addEventListener('change', goto);
    if (r.hidden) return;
    $('#ev-print').addEventListener('click', () => SUB.printSheet(sheet(f, r, res, { st, dp, staff: who.length, done }), 'ผลประเมินการจัดสอบ'));
    $('#ev-xlsx').addEventListener('click', async () => {
      try {
        const X = await UI.loadXlsx(), wb = X.utils.book_new(), sh = (rows, nm) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), nm); let no = 0;
        const row = (n, l, x) => ({ 'ข้อ': n, 'รายการประเมิน': l, ...(x.counts ? Object.fromEntries(SCALE.map(([v, t]) => [`${v} ${t}`, x.counts[v - 1]])) : {}), 'ค่าเฉลี่ย': x.mean, 'SD': x.sd, 'แปลผล': levelOf(x.mean) });
        sh([...res.sides.flatMap((s, k) => [...s.items.map((x) => row(++no, x.label, x)), row('', `รวมด้านที่ ${k + 1} ${s.name}`, s)]), row('', 'รวมทุกด้าน', res.all)], 'ผลการประเมิน');
        sh(probs.map(([x, n]) => ({ 'ปัญหา': x, 'จำนวนคน': n, 'ร้อยละ': Math.round(n / r.n * 1000) / 10 })), 'ปัญหา');
        sh(texts.flatMap(([x, l]) => l.map((y) => ({ 'หัวข้อ': x, 'ข้อความ': y }))), 'ข้อเสนอแนะ');
        sh([...Object.entries(r.statuses).map(([x, n]) => ({ 'ประเภท': 'สถานะ', 'รายการ': x, 'จำนวนคน': n })), ...Object.entries(r.depts).map(([x, n]) => ({ 'ประเภท': 'กลุ่มสาระ / หน่วยงาน', 'รายการ': x, 'จำนวนคน': n }))], 'ผู้ตอบ');
        X.writeFile(wb, 'ผลประเมินการจัดสอบ.xlsx');
      } catch (e) { UI.toast(e.message, 'error'); }
    });
  }
  function rowsHtml(res) {
    let no = 0; const tail = (x) => `<td><b>${f2(x.mean)}</b></td><td>${f2(x.sd)}</td><td>${levelOf(x.mean)}</td>`;
    return res.sides.map((s, k) => `<tr class="ev-h"><td colspan="9">ด้านที่ ${k + 1} ${esc(s.name)}</td></tr>${s.items.map((x) => `<tr><td>${++no}. ${esc(x.label)}</td>${SCALE.map(([v]) => `<td>${x.counts[v - 1]}</td>`).join('')}${tail(x)}</tr>`).join('')}<tr class="ev-s"><td colspan="6">รวมด้านที่ ${k + 1}</td>${tail(s)}</tr>`).join('') + `<tr class="ev-s"><td colspan="6">รวมทุกด้าน</td>${tail(res.all)}</tr>`;
  }
  // A4 report for งานวัดผล
  function sheet(f, r, res, o) {
    const F = f.form, pct = (n) => (n / r.n * 100).toFixed(1), tab = (title, list, m) => `<table><thead><tr><th>${title}</th><th class="c">จำนวน (คน)</th><th class="c">ร้อยละ</th></tr></thead><tbody>${list.filter((x) => m[x]).map((x) => `<tr><td>${esc(x)}</td><td class="c">${m[x]}</td><td class="c">${pct(m[x])}</td></tr>`).join('')}</tbody></table>`;
    const best = res.sides.reduce((a, b) => (b.mean > a.mean ? b : a)), low = res.sides.reduce((a, b) => (b.mean < a.mean ? b : a));
    const ln = '<div class="ln">ลงชื่อ ......................................................</div><div>(......................................................)</div>';
    return `<div class="svq evq"><div class="hd"><img src="img/school.png?v=20261227c" alt=""><div><h2>รายงาน${esc(f.title.replace(/^แบบ/, 'ผลการ').replace('ผลการประเมินผล', 'ผลการประเมิน'))}</h2><div>${esc(f.subtitle)}</div><div>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</div></div></div>
      <p>ผู้ตอบแบบประเมิน ${o.done} คน จากบุคลากร ${o.staff} คน${o.st || o.dp ? ` · รายงานเฉพาะ ${esc([o.st, o.dp].filter(Boolean).join(' / '))} จำนวน ${r.n} คน` : ''} ผลการประเมินในภาพรวมอยู่ในระดับ<b>${levelOf(res.all.mean)}</b> (ค่าเฉลี่ย ${f2(res.all.mean)}, SD ${f2(res.all.sd)}) ด้านที่มีค่าเฉลี่ยสูงสุด คือ ${esc(best.name)} (${f2(best.mean)}) และด้านที่มีค่าเฉลี่ยต่ำสุด คือ ${esc(low.name)} (${f2(low.mean)})</p>
      <h3>ตอนที่ 1 ข้อมูลทั่วไปของผู้ตอบแบบประเมิน</h3>${tab('สถานะ (ตอบได้มากกว่า 1 ข้อ)', F.statuses, r.statuses)}${tab('กลุ่มสาระการเรียนรู้ / หน่วยงาน', F.depts, r.depts)}
      <h3>ตอนที่ 2 ผลการประเมินการดำเนินงานจัดสอบ</h3><table class="ev-t"><colgroup><col>${'<col style="width:6%">'.repeat(5)}<col style="width:8%"><col style="width:8%"><col style="width:13%"></colgroup><thead><tr><th>รายการประเมิน</th>${SCALE.map(([v]) => `<th>${v}</th>`).join('')}<th><span class="ev-xb">X</span></th><th>SD</th><th>แปลผล</th></tr></thead><tbody>${rowsHtml(res)}</tbody></table>
      <p class="sm">เกณฑ์แปลผล: 4.51–5.00 มากที่สุด, 3.51–4.50 มาก, 2.51–3.50 ปานกลาง, 1.51–2.50 น้อย, 1.00–1.50 น้อยที่สุด</p>
      <h3>ตอนที่ 3 ปัญหาและอุปสรรคที่พบในการดำเนินงาน</h3>${tab('ขั้นตอนที่พบปัญหา (ตอบได้มากกว่า 1 ข้อ)', [...F.problems].sort((x, y) => (r.problems[y] || 0) - (r.problems[x] || 0)), r.problems)}${r.notes.length ? `<b>ปัญหาที่พบเพิ่มเติม</b><ul>${r.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <h3>ตอนที่ 4 ข้อเสนอแนะเพื่อการพัฒนา</h3>${F.texts.map((x, i) => `<b>${i + 1}. ${esc(x)}</b><ul>${(r.texts[i] || []).map((y) => `<li>${esc(y)}</li>`).join('') || '<li>ไม่มีผู้เสนอ</li>'}</ul>`).join('')}
      <div class="signs"><div>${ln}<div>ผู้รายงาน (งานวัดผล)</div></div><div>${ln}<div>รองผู้อำนวยการกลุ่มบริหารวิชาการ</div></div></div></div>`;
  }

  /* ---------- ตั้งค่า ---------- */
  function settings(f) {
    const F = f.form, lock = f.n > 0, ta = (id, label, v, rows, extra = '') => `<div class="field" style="margin-bottom:10px"><label for="${id}">${label}</label><textarea class="input" id="${id}" rows="${rows}" ${lock ? 'disabled' : ''} ${extra}>${esc(v)}</textarea></div>`;
    out('settings', `<div class="toolbar">${formSel(f.id)}<div style="align-self:flex-end"><button class="btn secondary" id="ev-copy">${icon('copy', 'i16')}สร้างแบบใหม่ (คัดลอกจากอันนี้)</button></div>${forms.length > 1 ? `<div style="align-self:flex-end"><button class="btn accent" id="ev-del">${icon('trash-2', 'i16')}ลบแบบประเมินนี้</button></div>` : ''}</div>
      ${card(`<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px"><span class="badge ${f.now ? 'b-success' : 'b-neutral'}">${f.now ? 'เปิดรับอยู่' : f.open ? 'เลยวันสุดท้ายแล้ว' : 'ปิดรับ'}</span><span class="muted small">ตอบแล้ว ${f.n} คน${f.notified_at ? ' · แจ้งเตือนล่าสุด ' + fmtDate(f.notified_at, true) : ''}</span></div>
        <form id="ev-set"><div class="field" style="margin-bottom:10px"><label for="ev-ti">ชื่อแบบประเมิน</label><input class="input" id="ev-ti" maxlength="200" required value="${esc(f.title)}"></div>
        <div class="field" style="margin-bottom:10px"><label for="ev-su">การสอบครั้งที่ประเมิน</label><input class="input" id="ev-su" maxlength="300" required value="${esc(f.subtitle)}"></div>
        <div class="field" style="margin-bottom:10px"><label for="ev-in">คำชี้แจง</label><textarea class="input" id="ev-in" rows="4" maxlength="2000">${esc(f.intro)}</textarea></div>
        <div class="field" style="margin-bottom:10px;max-width:240px"><label for="ev-du">วันสุดท้ายที่ตอบได้ (ไม่บังคับ)</label><input class="input" type="date" id="ev-du" value="${esc(f.due || '')}"></div>
        <div style="display:flex;flex-wrap:wrap;gap:8px"><button class="btn primary">${icon('save', 'i16')}บันทึก</button>
          <button type="button" class="btn ${f.open ? 'secondary' : 'green'}" id="ev-open">${icon(f.open ? 'lock' : 'lock-open', 'i16')}${f.open ? 'ปิดรับ' : 'เปิดรับแบบประเมิน'}</button>
          <button type="button" class="btn blue" id="ev-bell" ${f.now ? '' : 'disabled'}>${icon('bell', 'i16')}แจ้งเตือนคนที่ยังไม่ตอบ</button></div></form>`)}
      <details class="card" style="margin-top:12px"><summary class="card-body" style="cursor:pointer"><b>แก้ข้อคำถาม</b> <span class="muted small">${lock ? '(มีผู้ตอบแล้ว แก้ไม่ได้ ให้สร้างแบบใหม่)' : '(1 บรรทัด = 1 ข้อ)'}</span></summary><div class="card-body"><form id="ev-qs">
        ${ta('ev-e-st', 'ตอนที่ 1 สถานะผู้ตอบ', F.statuses.join('\n'), 7)}${ta('ev-e-dp', 'ตอนที่ 1 กลุ่มสาระ / หน่วยงาน', F.depts.join('\n'), 8)}
        ${F.sides.map((s, k) => `<div class="field"><label for="ev-e-n${k}">ตอนที่ 2 ด้านที่ ${k + 1}</label><input class="input" id="ev-e-n${k}" data-side="${k}" maxlength="200" value="${esc(s.name)}" ${lock ? 'disabled' : ''}></div>${ta('ev-e-i' + k, 'รายการของด้านนี้ (ลบทุกบรรทัด = เอาด้านนี้ออก)', s.items.join('\n'), 5)}`).join('')}
        ${lock ? '' : `<div class="field"><label for="ev-e-n${F.sides.length}">เพิ่มด้านใหม่ (ไม่บังคับ)</label><input class="input" id="ev-e-n${F.sides.length}" data-side="${F.sides.length}" maxlength="200"></div>${ta('ev-e-i' + F.sides.length, 'รายการของด้านใหม่', '', 3)}`}
        ${ta('ev-e-pr', `ตอนที่ 3 ขั้นตอนที่พบปัญหา (ต้องมีบรรทัด "${esc(F.none)}")`, F.problems.join('\n'), 8)}${ta('ev-e-tx', 'ตอนที่ 4 หัวข้อข้อเสนอแนะ', F.texts.join('\n'), 4)}
        ${lock ? '' : `<button class="btn primary">${icon('save', 'i16')}บันทึกข้อคำถาม</button>`}</form></div></details>`);
    bindPick('settings');
    const run = async (p, msg, go) => { try { const r = await Store.rpc('ev_form_save', { p }); UI.toast(msg, 'success'); if (go) return App.go('#/ev?tab=settings&f=' + r.id); await load(); Store.loadEv(); settings(forms.find((x) => x.id === f.id)); } catch (e) { UI.toast(e.message, 'error'); } };
    const top = () => ({ id: f.id, title: $('#ev-ti').value, subtitle: $('#ev-su').value, intro: $('#ev-in').value, due: $('#ev-du').value });
    $('#ev-set').addEventListener('submit', (e) => { e.preventDefault(); run(top(), 'บันทึกแล้ว'); });
    $('#ev-open').addEventListener('click', async () => {
      if (await UI.confirm(f.open ? 'ปิดรับแล้ว ครูจะตอบหรือแก้คำตอบไม่ได้ ปิดรับเลยไหม?' : 'เปิดรับแล้ว ครูและบุคลากรทุกคนจะเห็นและตอบได้ (ยังไม่ส่งแจ้งเตือน) เปิดเลยไหม?', { title: f.subtitle, ok: f.open ? 'ปิดรับ' : 'เปิดรับ' })) run({ ...top(), open: !f.open }, f.open ? 'ปิดรับแล้ว' : 'เปิดรับแล้ว');
    });
    $('#ev-copy').addEventListener('click', async () => { if (await UI.confirm('สร้างแบบประเมินใหม่โดยคัดลอกข้อคำถามจากอันนี้? (ยังไม่เปิดรับ และไม่มีคำตอบเดิมติดไป)', { title: 'สร้างแบบใหม่', ok: 'สร้าง' })) run({ copy: f.id }, 'สร้างแบบใหม่แล้ว แก้ชื่อการสอบก่อนเปิดรับ', true); });
    if ($('#ev-del')) $('#ev-del').addEventListener('click', () => UI.dialog({ title: 'ลบแบบประเมิน', submitLabel: 'ลบถาวร', body: `<div><b>${esc(f.subtitle)}</b></div><div class="notice ${f.n ? 'danger' : 'warn'}" style="margin-top:10px">${icon('triangle-alert', 'i16')}<div>${f.n ? `มีผู้ตอบแล้ว ${f.n} คน คำตอบทั้งหมดจะหายไปด้วย ` : 'ยังไม่มีผู้ตอบ '}ลบแล้วกู้คืนไม่ได้</div></div>${f.n ? '<div class="field" style="margin-top:10px"><label for="ev-dw">พิมพ์คำว่า <b>ลบ</b> เพื่อยืนยัน</label><input class="input" id="ev-dw" name="w" required autocomplete="off"></div>' : ''}`,
      onSubmit: async (v) => { if (f.n && v.w.trim() !== 'ลบ') throw new Error('พิมพ์คำว่า ลบ ให้ตรง'); await Store.rpc('ev_form_delete', { p_form: f.id, p_answers: f.n }); UI.toast('ลบแบบประเมินแล้ว', 'success'); Store.loadEv(); await load(); settings(forms[0]); } }));
    $('#ev-bell').addEventListener('click', async () => {
      if (!(await UI.confirm('ส่งแจ้งเตือนถึงครูและบุคลากรทุกคนที่ยังไม่ตอบ (กระดิ่งและมือถือ) ส่งเลยไหม?', { title: 'แจ้งเตือน', tone: 'warn', ok: 'ส่งแจ้งเตือน' }))) return;
      try { const n = await Store.rpc('ev_notify', { p_form: f.id }); UI.toast(`ส่งแจ้งเตือนแล้ว ${n} คน`, 'success'); await load(); settings(forms.find((x) => x.id === f.id)); } catch (e) { UI.toast(e.message, 'error'); }
    });
    $('#ev-qs').addEventListener('submit', (e) => {
      e.preventDefault();
      const sides = $$('[data-side]').map((x) => ({ name: x.value.trim(), items: lines($('#ev-e-i' + x.dataset.side).value) })).filter((s) => s.items.length);
      run({ id: f.id, form: { statuses: lines($('#ev-e-st').value), depts: lines($('#ev-e-dp').value), sides, problems: lines($('#ev-e-pr').value), none: F.none, texts: lines($('#ev-e-tx').value) } }, 'บันทึกข้อคำถามแล้ว');
    });
  }
  window.EV = { page, _test: { stat, levelOf, results, pickProblem, emptyAnswer, missing, lines, sheet } };
})();
