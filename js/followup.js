/* TK Follow Up to Success (menu fu; owner, 24 Dec 2026). Part 1: teachers report students below the score criterion / short of class time per subject;
   งานวัดผล opens the rounds, heads + งานวัดผล see who has sent and may send a report back. Student scores: only through the fu_* functions, the tables cannot be read.
   Part 2: heads / วัดผลกลุ่มสาระ check the reports, see the group's dashboard, print the group memo and send it to งานวัดผล.
   Part 3: งานวัดผล receives or returns the group reports, whole-school summary, students at risk, every round side by side. */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  // a round follows ก่อนเรียน + กลางภาค, or หลังกลางภาค (part 'post': its reports keep that score in the mid fields, score_type 'post')
  const post = () => !!H && !!H.rounds && (H.rounds.find((r) => r.id === H.round) || {}).part === 'post', hasPre = (t) => t === 'pre' || t === 'both', midL = (t) => (t === 'post' ? 'หลังกลางภาค' : t === 'pass' ? 'ผล' : 'กลางภาค');
  // a subject of 0 credit (score_type 'pass'): everybody passes, mid = 0 marks the ones who do not (full 1, criterion 1)
  const passTxt = (v) => (num(v) === 0 ? 'มผ' : 'ผ');
  const KIND = { get score() { return post() ? 'คะแนนหลังกลางภาค' : 'คะแนนก่อนเรียนและคะแนนกลางภาค'; }, time: 'เวลาเรียน' }, KI = { score: 'award', time: 'clock' };
  const TYPE = { pre: 'ก่อนเรียน', mid: 'กลางภาค', both: 'ทั้งสองรายการ' };
  const ST = { draft: ['b-neutral', 'ยังไม่ส่ง'], sent: ['b-warning', 'ส่งแล้ว รอตรวจ'], passed: ['b-success', 'ตรวจผ่านแล้ว'], returned: ['b-danger', 'ส่งกลับให้แก้'] };
  let lastPct = false;   // how the teacher typed class time last: percent or periods missed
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
  // class time typed as a percentage -> whole periods missed. Rounded to the nearest period, but never across the 80 % line
  function pctAbsent(pct, done) {
    if (pct == null || !done || pct > 100) return null;
    let came = Math.round(pct * done / 100); const line = Math.ceil(done * 0.8 - 1e-9);
    if (pct < 80 && came >= line) came = line - 1; else if (pct >= 80 && came < line) came = line;
    return done - came;
  }
  const risk = (t) => (!t ? '' : t.left != null && t.left < 0 ? 'หมดสิทธิ์สอบ (ขาดเกิน 20% ของทั้งภาค)' : t.pct < 80 ? 'ต่ำกว่า 80%' : 'เฝ้าระวัง');
  // e = the report with its criteria, w = { pre, mid, absent } of one student: must this student be followed?
  function below(e, w) {
    if (e.kind === 'time') { const t = timeOf(num(w.absent), num(e.done_periods), num(e.total_periods)); return !!t && (t.pct < 80 || (t.left != null && t.left < 0)); }
    return (hasPre(e.score_type) && lack(num(e.pre_min), num(w.pre)) > 0) || (e.score_type !== 'pre' && lack(num(e.mid_min), num(w.mid)) > 0);
  }
  // cells copied from Excel. A column of student ids (ids = the students of the ticked rooms) → matched by id, the scores are the last n columns; else line by line.
  // Blank or non-number cells stay null so the lines keep their places; a heading line is dropped.
  // a whole file: the student id and score columns are found by their headings, so extra columns or another order do no harm. null = not such a file
  function parseFile(rows, keys, ids) {
    const T = (x) => String(x ?? '').trim(), h = rows.slice(0, 10).findIndex((r) => (r || []).some((x) => /^(รหัส|เลขประจำตัว)/.test(T(x)))); if (h < 0) return null;
    const head = rows[h].map(T), heads = rows.slice(0, h + 1).map((r) => (r || []).map(T)), hit = (x, n) => x && (x.startsWith(n) || (x.length >= 4 && n.startsWith(x))), wide = Math.max(...heads.map((r) => r.length)), id = head.findIndex((x) => /^(รหัส|เลขประจำตัว)/.test(x)), col = keys.map(([, n]) => [...Array(wide).keys()].findIndex((c) => c !== id && heads.some((r) => hit(r[c], n.split(' ')[0])))); if (col.every((c) => c < 0)) return null;
    const val = (x) => { const v = T(x) === '' ? null : num(T(x).replace(/[,%]/g, '')); return v != null && v >= 0 ? v : null; }, l = rows.slice(h + 1).filter((r) => r && /^\d{5}$/.test(T(r[id])));
    return { byId: true, rows: l.filter((r) => ids.has(T(r[id]))).map((r) => ({ id: T(r[id]), v: col.map((c) => (c < 0 ? null : val(r[c]))) })), other: l.filter((r) => !ids.has(T(r[id]))).length };
  }
  function parsePaste(text, n, ids) {
    const rows = String(text).replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t').map((x) => x.trim())), val = (x) => { const v = num((x || '').replace(/[,%]/g, '')); return v != null && v >= 0 ? v : null; };
    const w = Math.max(...rows.map((r) => r.length)), col = [...Array(w).keys()].find((c) => rows.filter((r) => ids.has(r[c])).length * 2 >= rows.length);
    if (col != null && w - col > 1) { const from = Math.max(col + 1, w - n); return { byId: true, rows: rows.filter((r) => ids.has(r[col])).map((r) => ({ id: r[col], v: [...Array(Math.min(n, w - from)).keys()].map((i) => val(r[from + i])) })), other: rows.filter((r) => /^\d{5}$/.test(r[col] || '') && !ids.has(r[col])).length }; }
    if (rows.length > 1 && rows[0].some((x) => /คะแนน|ก่อน|กลาง|เต็ม|ขาด \(|คาบ|เวลาเรียน/.test(x))) rows.shift();
    return { byId: false, rows: rows.map((r) => ({ v: r.map(val) })), other: 0 };
  }
  // what the group has set decides the type of a score report; nothing set = the teacher chooses (null)
  const typeOf = (c) => { const has = (k) => c[k + '_pct'] != null || c[k + '_full'] != null; return has('pre') ? (has('mid') ? 'both' : 'pre') : has('mid') ? 'mid' : null; };
  /* saves by itself 2.5 s after the last change. One save at a time; page() waits for flush(), so the next screen reads what was just typed */
  const AS = { job: null, t: 0, run: null, told: '' };
  function say(k, m = '') {
    const at = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
    $$('.as-say').forEach((x) => { x.textContent = { wait: 'กำลังบันทึก…', ok: 'บันทึกอัตโนมัติแล้ว ' + at + ' น.', idle: 'ยังไม่บันทึก · กรอกคะแนนต่อ หรือกดบันทึก', err: 'ยังบันทึกไม่ได้: ' + m }[k]; x.classList.toggle('fu-bad', k === 'err'); });
    if (k === 'err' && m !== AS.told) UI.toast('ยังบันทึกไม่ได้: ' + m, 'error'); AS.told = k === 'err' ? m : k === 'ok' ? '' : AS.told;
  }
  function autosave(job) { AS.job = job; clearTimeout(AS.t); AS.t = setTimeout(flush, 2500); say('wait'); }
  async function flush() {
    clearTimeout(AS.t); while (AS.run) await AS.run; if (!AS.job) return;
    const job = AS.job; AS.job = null;
    AS.run = (async () => { try { await job(); if (!AS.job) say('ok'); } catch (x) { say('err', x.message || String(x)); } finally { AS.run = null; } })();
    await AS.run;
  }
  async function settle() { clearTimeout(AS.t); AS.job = null; while (AS.run) await AS.run; }   // before a save / delete by hand
  // undo of ใส่คะแนนทั้งห้อง, a paste or an uploaded file: the last 20 of one report / book (key).
  // cells = [student, column, score before, score put in]. Only boxes that still hold the filled score go back: what was corrected since stays
  const UN = { key: '', l: [] };
  const undoBtn = `<button type="button" class="btn secondary" id="fill-undo" hidden></button>`;
  function remember(key, name, cells) { if (!cells.length) return; if (UN.key !== key) Object.assign(UN, { key, l: [] }); UN.l.push({ name, cells }); UN.l.splice(0, UN.l.length - 20); }
  function undoUi(key) { const b = $('#fill-undo'), n = UN.key === key ? UN.l.length : 0; if (!b) return; b.hidden = !n; b.innerHTML = icon('undo-2', 'i16') + `ย้อนกลับ ${n ? esc(UN.l[n - 1].name) : ''} (${n})`; UI.refreshIcons(); }
  function undoFill({ key, get, put, done }) {
    const u = UN.key === key && UN.l.pop(); if (!u) return;
    const l = u.cells.filter(([id, k, , v]) => num(get(id, k)) === v), kept = u.cells.length - l.length; l.forEach(([id, k, old]) => put(id, k, old ?? ''));
    UI.toast(`ย้อนกลับ ${u.name} แล้ว ${l.length} ช่อง${kept ? ` · ${kept} ช่องที่แก้ไปแล้วคงไว้` : ''}`, 'success'); done();
  }
  // one score for everybody in the room; a box left empty changes nothing
  function fillRoom({ key, room, list, keys, max, get, put, what = 'คะแนน', done }) {
    const d = UI.dialog({ title: `ใส่${what}ทั้งห้อง ม.${room}`, submitLabel: 'ใส่ทั้งห้อง', body: `<div class="muted small">${list.length} คน · กรอกเฉพาะช่องที่ต้องการ แล้วแก้รายคนต่อได้</div><div class="fu-row" style="margin-top:10px">${keys.map(([k, n]) => `<div class="field"><label for="fr-${k}">${n}${max[k] != null ? ` (เต็ม ${max[k]})` : ''}</label><input class="input" id="fr-${k}" data-fr="${k}" type="number" inputmode="decimal" min="0" step="any" ${max[k] != null ? `max="${max[k]}"` : ''}></div>`).join('')}</div>
      <div class="ev-opts" style="margin-top:10px"><label class="ev-opt"><input type="radio" name="fr" value="empty" checked><span>ใส่เฉพาะคนที่ยังว่าง</span></label><label class="ev-opt"><input type="radio" name="fr" value="all"><span>ใส่ทุกคน (ทับ${what}เดิม)</span></label></div>`,
      onSubmit: async () => {
        const all = $('[name=fr]:checked', d.form).value === 'all', l = $$('[data-fr]', d.form).map((x) => [x.dataset.fr, num(x.value)]).filter(([, v]) => v != null); if (!l.length) throw new Error('กรอกอย่างน้อย 1 ช่อง');
        const set = new Set(), cells = []; l.forEach(([k, v]) => { if (v < 0 || (max[k] != null && v > max[k])) throw new Error('ตัวเลขเกินที่กำหนด'); }); l.forEach(([k, v]) => list.forEach((p) => { const old = num(get(p.id, k)); if (all ? old !== v : old == null) { cells.push([p.id, k, old, v]); put(p.id, k, v); set.add(p.id); } }));
        remember(key, 'ม.' + room, cells);
        UI.toast(set.size ? `ใส่${what}แล้ว ${set.size} คน` : 'ไม่มีช่องที่ต้องเปลี่ยน', set.size ? 'success' : 'info'); if (set.size) done();
      } });
  }
  // put scores from a paste / a file into sheet[id][key]; asks before changing typed ones. true = done
  async function applyScores(P, { key, keys, k0 = 0, here = [], at = 0, sheet, max, alive }) {
    const l = [], cells = (id, v, from) => v.forEach((x, i) => { if (x != null && keys[from + i]) l.push([id, keys[from + i][0], x]); });
    if (P.byId) P.rows.forEach((r) => cells(r.id, r.v, r.v.length < keys.length ? k0 : 0));
    else P.rows.slice(0, here.length - at).forEach((r, i) => cells(here[at + i].id, r.v, k0));
    if (!l.length) { UI.toast(P.other ? `ไม่มีคะแนนของห้องที่เลือกไว้ (พบนักเรียนห้องอื่น ${P.other} คน)` : 'ไม่พบคะแนนในข้อมูลนี้', 'warn'); return false; }
    const over = l.filter(([id, x, v]) => { const o = num((sheet[id] || {})[x]); return o != null && o !== v; }).length;
    if (over && !(await UI.confirm(`มีคะแนนเดิม ${over} ช่องที่จะถูกเปลี่ยน`, { title: 'ใส่ทับคะแนนเดิม', tone: 'warn', ok: 'ใส่ทับ' }))) return false;
    if (!alive()) return false;
    const was = new Map(); l.forEach(([id, x, v]) => { const c = was.get(id + x); was.set(id + x, [id, x, c ? c[2] : num((sheet[id] || {})[x]), v]); sheet[id] = { ...sheet[id], [x]: v }; });
    remember(key, here.length ? 'การวาง' : 'การอัปโหลด', [...was.values()].filter(([, , o, v]) => o !== v));
    const people = new Set(l.map(([id]) => id)).size, extra = P.byId ? P.other : Math.max(0, P.rows.length - (here.length - at)), big = l.filter(([, x, v]) => max[x] != null && v > max[x]).length;
    UI.toast(`ใส่คะแนนแล้ว ${people} คน${P.byId ? ' (จับคู่ด้วยรหัสนักเรียน)' : ` เริ่มเลขที่ ${here[at].no ?? '—'} · ตรวจว่าเรียงลำดับตรงกับ Excel`}${extra ? ` · เกินมา ${extra} แถว ไม่ได้ใส่` : ''}${big ? ` · มี ${big} ช่องเกินคะแนนเต็ม` : ''}`, extra || big ? 'warn' : 'success');
    return true;
  }
  // every sheet of the file that has student ids and score columns
  async function readScores(file, keys, ids) { const l = (await UI.readSheets(file, true)).map((x) => parseFile(x.rows, keys, ids)).filter(Boolean); return l.length ? { byId: true, rows: l.flatMap((p) => p.rows), other: l.reduce((n, p) => n + p.other, 0) } : null; }
  const parseRooms = (s) => [...new Set(String(s || '').replace(/ม\.?/g, '').split(/[\s,;]+/).filter(Boolean))];
  const badRooms = (l) => l.filter((x) => !/^[1-6]\/\d{1,2}$/.test(x));
  // students of several reports, one line each, with what they fall short of (score: a = ก่อนเรียน, b = กลางภาค; time: a = under 80 %, b = no exam right left)
  function flat(reports) {
    return reports.flatMap((r) => r.rows.map((w) => {
      const t = r.kind === 'time' ? timeOf(w.absent, r.done_periods, r.total_periods) : null;
      if (r.score_type === 'post' || (r.score_type === 'pass' && post())) return { r, w, a: lack(r.mid_min, w.mid) > 0, b: false };
      return { r, w, a: t ? t.pct < 80 : lack(r.pre_min, w.pre) > 0, b: t ? t.left != null && t.left < 0 : lack(r.mid_min, w.mid) > 0 };
    }));
  }
  const uniq = (l) => new Set(l.map((x) => x.w.student_id)).size;
  function tally(l, key) {   // [{ name, n (with repeats), u (without), a, b }]
    const m = new Map(); l.forEach((x) => { const k = key(x); m.set(k, [...(m.get(k) || []), x]); });
    return [...m].map(([name, v]) => ({ name, n: v.length, u: uniq(v), a: v.filter((x) => x.a).length, b: v.filter((x) => x.b).length }));
  }
  // whole school: students at risk in scores, in class time and in both. n = every subject, the others = each student once
  const sid = (x) => x.w.student_id;
  function counts(l) {
    const s = new Set(l.filter((x) => x.r.kind === 'score').map(sid)), t = new Set(l.filter((x) => x.r.kind === 'time').map(sid));
    return { score: s.size, time: t.size, both: [...s].filter((x) => t.has(x)).length, any: new Set(l.map(sid)).size, n: l.length, sn: l.filter((x) => x.r.kind === 'score').length, tn: l.filter((x) => x.r.kind === 'time').length };
  }
  function by(l, key) { const m = new Map(); l.forEach((x) => { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return [...m].map(([name, v]) => ({ name, ...counts(v) })); }
  function people(l, risk = 'any') {   // one line per student, room by room
    const m = new Map(); l.forEach((x) => { if (!m.has(sid(x))) m.set(sid(x), { w: x.w, score: [], time: [] }); m.get(sid(x))[x.r.kind].push(x); });
    return [...m.values()].filter((p) => (risk === 'any' ? true : risk === 'both' ? p.score.length && p.time.length : p[risk].length)).sort((a, b) => a.w.grade - b.w.grade || a.w.room - b.w.room || (a.w.no ?? 999) - (b.w.no ?? 999));
  }
  // which subjects of a teacher are still missing for a kind: the subjects set for them, or (none set) ['?'] when nothing was sent
  const missingOf = (p, reports, kind) => { const have = new Set(reports.filter((r) => r.user === p.id && r.kind === kind && (r.status === 'sent' || r.status === 'passed')).map((r) => r.course_id)); return p.loads.length ? p.loads.filter((c) => !have.has(c)) : have.size ? [] : ['?']; };
  const byRoom = (a, b) => { const [g, r] = a.split('/').map(Number), [h, s] = b.split('/').map(Number); return g - h || r - s; };
  const roomsText = (l) => [...l].sort(byRoom).map((x) => 'ม.' + x).join(', ');
  const roundName = (r) => `ครั้งที่ ${r.no} ภาคเรียนที่ ${r.term.split('/')[0]} ปีการศึกษา ${r.term.split('/')[1]}`;
  const thDate = (d) => new Date(d).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'long', year: 'numeric' });

  /* ---------- page ---------- */
  const admin = () => Store.isAdmin('fu'), head = () => !!(H && H.heads.length), reader = () => admin() || Store.isExec() || head();
  const bar = (cur) => `<div class="tabs">${[['mine', 'รายงานของฉัน'], ['book', 'สมุดคะแนน / ปพ.5'], ['plan', 'ประกอบรายงานแผน']].concat(reader() ? [['status', 'สถานะการส่ง'], ['group', 'สรุปกลุ่มสาระ']] : [], admin() || Store.isExec() ? [['school', 'สรุปทั้งโรงเรียน']] : [], admin() || head() ? [['settings', 'ตั้งค่า']] : [])
    .map(([k, l]) => `<a href="#/fu${k === 'mine' ? '' : '?tab=' + k}" class="${k === cur ? 'on' : ''}">${l}</a>`).join('')}${CL.tab('#/fu?tab=history', cur === 'history')}</div>`;
  const out = (cur, html) => App.setPage('TK Follow Up to Success', `${bar(cur)}<div style="margin-top:12px">${html}</div>`);
  const card = (h, x = '') => `<div class="card" ${x}><div class="card-body">${h}</div></div>`;
  const badge = (s) => `<span class="badge ${ST[s][0]}">${ST[s][1]}</span>`;
  const rnd = () => H.rounds.find((r) => r.id === H.round);
  // subjects in the order of the school's own list: group · type · code · name · credit; my group first
  const CK = ['พื้นฐาน', 'เพิ่มเติม', 'เลือกเสรี'];
  const cText = (c) => [c.dept, c.kind, c.code || 'ยังไม่มีรหัส', c.name].filter(Boolean).join(' · ');
  const cSort = (l, mine) => [...l].sort((a, b) => (b.dept === mine) - (a.dept === mine) || (a.dept || 'ฮฮ').localeCompare(b.dept || 'ฮฮ', 'th') || CK.indexOf(a.kind) - CK.indexOf(b.kind) || !a.code - !b.code || a.code.localeCompare(b.code, 'th') || a.name.localeCompare(b.name, 'th'));
  const periods = (c) => Number(c.credit) * 40 || 20;   // no credit (แนะแนว …) = 1 hour a week, the same 20 periods as 0.5 credit
  const isOpen = (k) => { const r = rnd(); return !!r && (k === 'score' ? r.open_score : r.open_time); };
  const roundSel = (tab) => `<div class="field"><label>รอบการติดตาม</label><select class="input" id="fu-round" data-tab="${tab}">${H.rounds.map((r) => `<option value="${esc(r.id)}" ${r.id === H.round ? 'selected' : ''}>${esc(roundName(r))} · ${r.part === 'post' ? 'หลังกลางภาค' : 'ก่อนเรียน + กลางภาค'}</option>`).join('')}</select></div>`;
  const bindRound = () => { const s = $('#fu-round'); if (s) s.addEventListener('change', () => App.go('#/fu?' + new URLSearchParams({ ...(s.dataset.tab === 'mine' ? {} : { tab: s.dataset.tab }), r: s.value }))); };
  const err = (e) => UI.toast(e.message || String(e), 'error');

  async function page(q) {
    const tab = q.get('tab') || 'mine';
    if (tab === 'history') return out(tab, CL.html('fu'));
    await flush();
    App.setPage('TK Follow Up to Success', card('กำลังโหลด…'));
    try {
      H = await Store.rpc('fu_home', { p_round: q.get('r') || null });
      if (!H.round) return out(tab, card(UI.empty('งานวัดผลยังไม่เปิดรอบการติดตาม', 'calendar')));
      if (q.get('e')) return await open(q.get('e'));
      const k = q.get('new'); if (KIND[k] && isOpen(k) && !H.locked[k] && H.rooms.length) return blank(k, (q.get('rooms') || '').split(','), q.get('c'));
      if (tab === 'plan') return await PR.page(q, H, { out, card, err, roomsText });
      if (tab === 'book') return await GB.page(q, H, { out, card, err, cSort, cText, byRoom, roomsText, parsePaste, applyScores, readScores, autosave, flush, settle, fillRoom, undoBtn, undoUi, undoFill });
      if (tab === 'status' && reader()) return await status(q);
      if (tab === 'group' && reader()) return await group(q);
      if (tab === 'school' && (admin() || Store.isExec())) return await school(q);
      if (tab === 'settings' && (admin() || head())) return await settings();
      mine();
    } catch (e) { out(tab, card(UI.empty('โหลดไม่สำเร็จ: ' + (e.message || e), 'triangle-alert'))); }
  }

  /* ---------- รายงานของฉัน ---------- */
  function mine() {
    ed = null;
    const r = rnd(), box = (k) => {
      const l = H.reports.filter((x) => x.kind === k), lock = H.locked[k], on = isOpen(k) && !lock, sent = l.filter((x) => x.status === 'sent' || x.status === 'passed'), ready = k === 'time' && on ? H.reports.filter((x) => x.kind === 'score' && !l.some((y) => y.course_id === x.course_id)) : [], miss = H.loads.filter((c) => ![...l, ...ready].some((x) => x.course_id === c)).map((c) => H.courses.find((x) => x.id === c)).filter(Boolean);
      return card(`<div class="lp-head"><h3 style="margin:0;display:flex;gap:8px;align-items:center">${icon(KI[k])}การติดตาม${KIND[k]}</h3><span class="badge ${on ? 'b-success' : 'b-neutral'}">${on ? 'เปิดรับ' : lock ? 'กลุ่มสาระส่งงานวัดผลแล้ว' : 'ปิดรับ'}</span></div>
        ${miss.length ? `<div class="notice warn" style="margin-top:8px">${icon('triangle-alert', 'i16')}<div>ยังไม่มีรายงานของวิชา: ${esc(miss.map((x) => x.code + ' ' + x.name).join(', '))}</div></div>` : ''}
        <div class="rs-list" style="margin-top:12px">${l.map((x) => `<div class="rs-item"><div class="rs-main"><b>${esc(x.code)} ${esc(x.course)}</b><div class="small">${esc(roomsText(x.rooms))}</div><div class="muted small">${x.none ? 'ไม่มีนักเรียนที่ต้องติดตาม' : x.n + ' คน'}${x.sent_at ? ' · ส่งเมื่อ ' + fmtDate(x.sent_at, true) : ''}</div>${x.status === 'returned' ? `<div class="notice danger" style="margin-top:6px">${icon('undo-2', 'i16')}<div>${esc(x.note || '')}</div></div>` : ''}</div>
          <div class="rs-act">${badge(x.status)}<a class="btn secondary" href="#/fu?e=${esc(x.id)}">${x.status === 'sent' || x.status === 'passed' || !on ? 'ดู' : 'แก้ไข / ส่ง'}</a></div></div>`).join('') || (ready.length ? '' : `<div class="muted small">${k === 'time' ? 'ยังไม่มีรายวิชา · เพิ่มวิชาที่การ์ดการติดตามคะแนน แล้ววิชาและห้องจะขึ้นที่นี่ให้เอง' : 'ยังไม่มีรายงาน · ทำ 1 รายงานต่อ 1 วิชา (รวมได้หลายห้อง)'}</div>`)}
          ${ready.length ? `<div class="muted small">วิชาและห้องจากการติดตามคะแนน กดกรอกได้เลย</div>${ready.map((x) => `<div class="rs-item"><div class="rs-main"><b>${esc(x.code)} ${esc(x.course)}</b><div class="small">${esc(roomsText(x.rooms))}</div></div><div class="rs-act"><span class="badge b-neutral">ยังไม่ได้กรอก</span><a class="btn primary" href="${esc('#/fu?' + new URLSearchParams({ new: 'time', r: H.round, c: x.course_id, rooms: x.rooms.join(',') }))}">${icon('clock', 'i16')}กรอกเวลาเรียน</a></div></div>`).join('')}` : ''}</div>
        <div class="fu-acts">${on && k === 'score' && H.rooms.length ? `<button class="btn primary" data-new="${k}">${icon('plus', 'i16')}เพิ่มรายงานวิชา</button>` : ''}${sent.length ? `<button class="btn blue" data-print="${k}">${icon('printer', 'i16')}พิมพ์บันทึกข้อความ (${sent.length} วิชา)</button>` : ''}</div>`);
    };
    out('mine', `<div class="toolbar">${roundSel('mine')}</div>
      ${card(`<b>${esc(Store.profile.name || '')}</b><div class="muted small">${H.dept ? 'กลุ่มสาระการเรียนรู้' + esc(H.dept) : 'ยังไม่ได้ระบุกลุ่มสาระ'} · ${r.ref_date ? 'ข้อมูล ณ วันที่ ' + fmtDate(r.ref_date) + ' · ' : ''}${r.due ? 'กำหนดส่ง ' + fmtDate(r.due) : 'ยังไม่กำหนดวันส่ง'}</div>
        ${H.rooms.length ? `<div class="small" style="margin-top:6px">ห้องที่สอน: ${esc(roomsText(H.rooms))}</div>` : `<div class="notice warn" style="margin-top:8px">${icon('triangle-alert', 'i16')}<div>ยังไม่พบห้องที่คุณสอนในตารางสอน แจ้งหัวหน้ากลุ่มสาระหรืองานวัดผลให้เพิ่มห้อง (แท็บ สถานะการส่ง) ก่อนกรอกรายงาน</div></div>`}`)}
      <div class="fu-two">${box('score')}${box('time')}</div>`);
    bindRound();
    // the form has its own address, or its "back" link would point at the address already open and do nothing
    $$('[data-new]').forEach((b) => b.addEventListener('click', () => App.go('#/fu?' + new URLSearchParams({ new: b.dataset.new, r: H.round }))));
    $$('[data-print]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { const l = await Promise.all(H.reports.filter((x) => x.kind === b.dataset.print && (x.status === 'sent' || x.status === 'passed')).map((x) => Store.rpc('fu_report', { p_id: x.id }))); SUB.printSheet(memo(l, rnd()), 'บันทึกข้อความ_ติดตาม' + (b.dataset.print === 'score' ? 'คะแนน' : 'เวลาเรียน')); } catch (e) { err(e); } finally { b.disabled = false; }
    }));
  }
  function blank(kind, rooms, course) {
    const c = H.courses.find((x) => x.id === course);
    ed = { id: null, round_id: H.round, kind, course_id: c ? c.id : '', rooms: H.rooms.length === 1 ? [...H.rooms] : H.rooms.filter((x) => rooms.includes(x)), score_type: post() ? 'post' : 'both', pre_full: '', pre_min: '', mid_full: '', mid_min: '', total_periods: c && kind === 'time' ? periods(c) : '', done_periods: '', none: false, rows: [], sheet: {}, stash: {}, status: 'draft', pct: lastPct };
    editor();
  }
  const moreUrl = (r) => '#/fu?' + new URLSearchParams({ new: r.kind, r: H.round, rooms: r.rooms.join(',') });
  function load(r) {   // own = put in the list by the teacher (time: เฝ้าระวัง), not by the criterion
    ed = { ...r, stash: {}, room: ed && ed.id === r.id ? ed.room : null, sheet: { ...Object.fromEntries(r.rows.map((w) => [w.student_id, { pre: w.pre, mid: w.mid, absent: w.absent }])), ...(r.sheet || {}) } };
    if (r.kind === 'score') { ed.booked = true; ed.bookVals = r.book || {}; Object.entries(ed.bookVals).forEach(([i, v]) => { ed.sheet[i] = { ...ed.sheet[i], pre: v.pre, mid: v.mid }; }); }
    if (r.kind === 'time') ed.pct = Object.keys(ed.sheet).length ? Object.values(ed.sheet).some((v) => v.pct != null) : lastPct;
    ed.rows = r.rows.map((w) => ({ ...w, own: r.kind === 'time' && !below(r, w) }));
  }
  async function open(id) {
    const r = await Store.rpc('fu_report', { p_id: id });
    if (r.round_id !== H.round) H = await Store.rpc('fu_home', { p_round: r.round_id });
    if (r.mine && (r.status === 'draft' || r.status === 'returned') && isOpen(r.kind) && !H.locked[r.kind]) { load(r); return editor(); }
    view(r);
  }

  /* ---------- one report, read only ---------- */
  const headCells = (r) => (r.kind === 'time' ? ['เข้าเรียน', 'ขาดเรียน', 'ร้อยละ', 'สถานะ'] : r.score_type === 'pass' ? ['ผล']
    : [...(hasPre(r.score_type) ? ['ก่อนเรียน', 'ขาดอีก'] : []), ...(r.score_type !== 'pre' ? [midL(r.score_type), 'ขาดอีก'] : [])]);
  function cells(r, w) {
    if (r.kind === 'time') { const t = timeOf(w.absent, r.done_periods, r.total_periods); return [t ? t.came : '—', w.absent ?? '—', t ? t.pct.toFixed(2) : '—', risk(t)]; }
    if (r.score_type === 'pass') return [passTxt(w.mid)];
    const two = (got, min) => { const l = lack(min, got); return [got ?? '—', l == null ? '—' : l || 'ถึงเกณฑ์']; };
    return [...(hasPre(r.score_type) ? two(w.pre, r.pre_min) : []), ...(r.score_type !== 'pre' ? two(w.mid, r.mid_min) : [])];
  }
  const facts = (r) => (r.kind === 'time' ? `คาบเรียนทั้งหมด ${r.total_periods ?? '—'} คาบ · สอนถึงวันติดตาม ${r.done_periods ?? '—'} คาบ` : r.score_type === 'pass' ? 'วิชาไม่มีหน่วยกิต ใช้ผล ผ / มผ'
    : [hasPre(r.score_type) && `ก่อนเรียน เต็ม ${r.pre_full ?? '—'} เกณฑ์ ${r.pre_min ?? '—'}`, r.score_type !== 'pre' && `${midL(r.score_type)} เต็ม ${r.mid_full ?? '—'} เกณฑ์ ${r.mid_min ?? '—'}`].filter(Boolean).join(' · '));
  const table = (r, cls) => `<table class="${cls}"><thead><tr><th>ที่</th><th>เลขประจำตัว</th><th>ชื่อ-นามสกุล</th><th>ชั้น/ห้อง</th><th>เลขที่</th>${headCells(r).map((x) => `<th>${x}</th>`).join('')}<th>สาเหตุ</th><th>แนวทางแก้ไข</th></tr></thead><tbody>
    ${r.rows.map((w, i) => `<tr><td>${i + 1}</td><td>${esc(w.student_id)}</td><td class="l">${esc(w.name)}</td><td>ม.${w.grade}/${w.room}</td><td>${w.no ?? '—'}</td>${cells(r, w).map((x) => `<td>${esc(x)}</td>`).join('')}<td class="l">${esc(w.cause || '')}</td><td class="l">${esc(w.fix || '')}</td></tr>`).join('')}</tbody></table>`;
  function view(r) {
    const can = (r.status === 'sent' || r.status === 'passed') && (admin() || H.heads.includes(r.dept));
    out(r.mine ? 'mine' : 'status', `<a class="btn ghost" href="#/fu?${new URLSearchParams({ ...(r.mine ? {} : { tab: 'status' }), r: H.round })}">${icon('arrow-left', 'i16')}กลับ</a>
      ${card(`<div class="lp-head"><h3 style="margin:0">${esc(r.code)} ${esc(r.course)}</h3>${badge(r.status)}</div>
        <div class="muted small">การติดตาม${KIND[r.kind]} · ${esc(roundName(rnd()))}</div><div>${esc(r.name)}${r.dept ? ' · ' + esc(r.dept) : ''} · ${Number(r.credit).toFixed(1)} หน่วยกิต</div><div>${esc(roomsText(r.rooms))}</div><div>${esc(facts(r))}</div>
        ${r.status === 'returned' ? `<div class="notice danger" style="margin-top:8px">${icon('undo-2', 'i16')}<div>${esc(r.note || '')}</div></div>` : ''}
        <div style="margin-top:12px">${r.none ? `<div class="notice success">${icon('circle-check', 'i16')}<div>ยืนยันว่าไม่มีนักเรียนที่ต้องติดตาม</div></div>` : `<div class="tbl-wrap">${table(r, 'tbl fu-t')}</div>`}</div>
        ${r.passed_name ? `<div class="muted small" style="margin-top:8px">ตรวจผ่านโดย ${esc(r.passed_name)} · ${fmtDate(r.passed_at, true)}</div>` : ''}
        <div class="fu-acts">${can && r.status === 'sent' ? `<button class="btn green" id="fu-pass">${icon('circle-check', 'i16')}ตรวจผ่าน</button>` : ''}${r.mine && r.status === 'sent' && isOpen(r.kind) ? `<button class="btn secondary" id="fu-recall">${icon('undo-2', 'i16')}ดึงกลับมาแก้</button>` : ''}${r.mine && isOpen(r.kind) && !H.locked[r.kind] ? `<a class="btn primary" href="${esc(moreUrl(r))}">${icon('plus', 'i16')}เพิ่มวิชาอื่น (ห้องเดิม)</a>` : ''}${can ? `<button class="btn accent" id="fu-return">${icon('undo-2', 'i16')}ส่งกลับให้แก้</button>` : ''}${r.status === 'sent' || r.status === 'passed' ? `<button class="btn blue" id="fu-print">${icon('printer', 'i16')}พิมพ์บันทึกข้อความ</button>` : ''}</div>`, 'style="margin-top:12px"')}`);
    const act = async (a, note) => Store.rpc('fu_report_action', { p_id: r.id, p_action: a, p_note: note || null });
    if ($('#fu-print')) $('#fu-print').addEventListener('click', () => SUB.printSheet(memo([r], rnd()), 'บันทึกข้อความ_' + (r.code || r.course)));
    if ($('#fu-pass')) $('#fu-pass').addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { await Store.rpc('fu_pass', { p_items: [{ id: r.id, seen: r.updated_at }] }); UI.toast('ตรวจผ่านแล้ว', 'success'); Store.loadEv(); open(r.id); } catch (x) { b.disabled = false; err(x); } });
    if ($('#fu-recall')) $('#fu-recall').addEventListener('click', async () => { if (!(await UI.confirm('ดึงรายงานกลับมาแก้? แก้เสร็จแล้วต้องกดส่งใหม่', { title: r.code + ' ' + r.course, ok: 'ดึงกลับ' }))) return; try { await act('recall'); open(r.id); } catch (e) { err(e); } });
    if ($('#fu-return')) $('#fu-return').addEventListener('click', () => UI.dialog({ title: 'ส่งกลับให้แก้', submitLabel: 'ส่งกลับ', submitClass: 'accent',
      body: `<div>${esc(r.name)} · ${esc(r.code)} ${esc(r.course)}</div><div class="field" style="margin-top:10px"><label for="fu-why">เหตุผล / สิ่งที่ต้องแก้ (ครูจะได้รับแจ้งเตือน)</label><textarea class="input" id="fu-why" name="note" rows="3" maxlength="300" required></textarea><div class="help">ไม่ต้องใส่ชื่อนักเรียน</div></div>`,
      onSubmit: async (v) => { await act('return', v.note); UI.toast('ส่งกลับแล้ว', 'success'); App.go('#/fu?' + new URLSearchParams({ tab: 'status', r: H.round })); } }));
  }

  /* ---------- editor ---------- */
  const ros = {};   // class lists already read: round|room -> students
  const inRoom = (x) => ros[H.round + '|' + x] || [];
  const typed = (i, e = ed) => { const v = e.sheet[i]; return !!v && ['pre', 'mid', 'absent', 'pct'].some((k) => num(v[k]) != null); };
  const saveReport = (e, send) => Store.rpc('fu_report_save', { p: { id: e.id, seen: e.updated_at, round: e.round_id, kind: e.kind, course: e.course_id, rooms: e.rooms, score_type: e.score_type, pre_full: e.pre_full, pre_min: e.pre_min, mid_full: e.mid_full, mid_min: e.mid_min,
    total_periods: e.total_periods, done_periods: e.done_periods, none: e.none, send, book: !!e.booked, sheet: Object.fromEntries(Object.entries(e.sheet).filter(([i]) => typed(i, e)).map(([i, v]) => [i, num(v.pct) != null ? { ...v, pct: r2(num(v.pct)) } : v])), rows: e.rows.map((w) => ({ s: w.student_id, pre: w.pre, mid: w.mid, absent: w.absent, cause: w.cause, fix: w.fix })) } });
  // the save without a button: nothing is drawn again, the teacher may be typing
  const saver = (e) => async () => {
    if (e.loading) await e.loading;
    e.dirty = false;
    try {
      const r = await saveReport(e, false), fresh = !e.id; e.id = r.id; e.updated_at = r.updated_at;
      if (fresh && ed === e && $('#fu-sheet')) { history.replaceState(null, '', '#/fu?e=' + r.id); $$('.fu-id').forEach((x) => { x.hidden = false; }); }
    } catch (x) { e.dirty = true; throw x; }
  };
  window.addEventListener('beforeunload', (x) => { if (AS.job || AS.run || (ed && ed.dirty && $('#fu-sheet'))) x.preventDefault(); });
  async function loadRoster() {
    const rd = H.round, miss = ed.rooms.filter((x) => !ros[rd + '|' + x]); if (!miss.length) return;
    const l = await Store.rpc('fu_roster', { p_round: rd, p_rooms: miss }); miss.forEach((x) => { ros[rd + '|' + x] = l.filter((p) => `${p.grade}/${p.room}` === x); });
  }
  const crit = () => { if (ed && ed.score_type === 'pass') return {}; const c = H.criteria.find((x) => x.dept === H.dept) || {}; return post() ? { ...c, pre_pct: null, pre_full: null, mid_pct: c.post_pct, mid_full: c.post_full } : c; };
  const full = () => { const c = crit(); return { pre_min: minOf(ed.pre_full, c.pre_pct, ed.pre_min), mid_min: minOf(ed.mid_full, c.mid_pct, ed.mid_min) }; };
  function calc(w) {
    if (ed.kind === 'time') { if (num(w.pct) > 100) return '<b class="fu-bad">ร้อยละต้องไม่เกิน 100</b>'; if (num(ed.done_periods) && num(w.absent) > num(ed.done_periods)) return `<b class="fu-bad">ขาดเกินคาบที่สอนไปแล้ว (${num(ed.done_periods)} คาบ)</b> ช่องนี้ใส่จำนวนคาบที่ขาด ไม่ใช่ร้อยละ`; const t = timeOf(num(w.absent), num(ed.done_periods), num(ed.total_periods)); if (t && num(w.pct) != null) return `คิดเป็นขาด <b class="${t.pct < 80 ? 'fu-bad' : ''}">${num(w.absent)}</b> จาก ${num(ed.done_periods)} คาบ${t.left == null ? '' : t.left < 0 ? ` · <b class="fu-bad">${risk(t)}</b>` : ` · ขาดได้อีก ${t.left} คาบ`}`; return t ? `เข้าเรียน <b>${t.came}</b> คาบ · ร้อยละ <b class="${t.pct < 80 ? 'fu-bad' : ''}">${t.pct.toFixed(2)}</b>${t.left != null ? ` · ${t.left < 0 ? `<b class="fu-bad">${risk(t)}</b>` : `ขาดได้อีก ${t.left} คาบ`}` : ''}` : ''; }
    if (ed.score_type === 'pass') return num(w.mid) === 0 ? '<b class="fu-bad">ไม่ผ่าน</b>' : '';
    const m = full(), one = (l, min, got) => { const x = lack(min, num(got)); return x == null ? '' : x ? `${l} ขาดอีก <b class="fu-bad">${x}</b>` : `${l} ถึงเกณฑ์แล้ว`; };
    return [hasPre(ed.score_type) && one('ก่อนเรียน', m.pre_min, w.pre), ed.score_type !== 'pre' && one(midL(ed.score_type), m.mid_min, w.mid)].filter(Boolean).join(' · ');
  }
  const nInput = (id, label, v, extra = '') => `<div class="field"><label for="${id}">${label}</label><input class="input" id="${id}" data-f="${id.slice(3)}" type="number" inputmode="decimal" min="0" step="any" value="${esc(v ?? '')}" ${extra}></div>`;
  // ผ / มผ and scores never mix: another sort of subject gets its own sheet, the first one waits
  function sortOf(course) {
    const want = course ? (Number(course.credit) > 0 ? 'num' : 'pass') : ed.mode || 'num', was = ed.mode || (ed.score_type === 'pass' ? 'pass' : 'num'); ed.mode = want;
    if (was !== want) { ed.sheets = { ...ed.sheets, [was]: ed.sheet }; ed.sheet = ed.sheets[want] || {}; ed.rows.forEach((w) => { ed.stash[w.student_id] = w; }); ed.rows = []; ed.none = false; }
    if (want === 'pass') Object.assign(ed, { score_type: 'pass', pre_full: '', pre_min: '', mid_full: 1, mid_min: 1 });
    else if (ed.score_type === 'pass') Object.assign(ed, { score_type: post() ? 'post' : 'both', mid_full: '', mid_min: '' });
  }
  function editor() {
    if (ed.kind === 'score') sortOf(H.courses.find((x) => x.id === ed.course_id));
    const c = crit(), s = ed.kind === 'score', ps = ed.score_type === 'pass', byGroup = s && !ps && (post() ? 'post' : typeOf(c));
    if (byGroup) { ed.score_type = byGroup; ['pre_full', 'mid_full'].forEach((k) => { if (c[k] != null) ed[k] = Number(c[k]); }); }
    const m = full(), T = ed.score_type;
    const minField = (k, l) => (c[k + '_pct'] ? `<div class="field"><label>เกณฑ์${l} (${Number(c[k + '_pct'])}% ของคะแนนเต็ม)</label><div class="fu-fix" data-min="${k}">${m[k + '_min'] ?? '—'}</div></div>` : nInput('fu-' + k + '_min', 'เกณฑ์' + l, ed[k + '_min']));
    const part = (k, l) => (c[k + '_full'] != null && c[k + '_pct'] ? `<div class="fu-set"><b>${l}</b><span>เต็ม ${Number(c[k + '_full'])} คะแนน</span><span>ต้องได้อย่างน้อย <b>${m[k + '_min']}</b> คะแนน (${Number(c[k + '_pct'])}%)</span></div>`
      : `<div class="fu-row">${c[k + '_full'] != null ? `<div class="field"><label>คะแนนเต็ม${l}</label><div class="fu-fix">${Number(c[k + '_full'])}</div></div>` : nInput('fu-' + k + '_full', 'คะแนนเต็ม' + l, ed[k + '_full'])}${minField(k, l)}</div>`);
    out('mine', `<a class="btn ghost" href="#/fu?r=${esc(H.round)}">${icon('arrow-left', 'i16')}กลับ</a>
      ${card(`<div class="lp-head"><h3 style="margin:0">การติดตาม${KIND[ed.kind]}</h3>${badge(ed.status)}</div><div class="muted small">${esc(roundName(rnd()))}</div>
        ${ed.status === 'returned' ? `<div class="notice danger" style="margin-top:8px">${icon('undo-2', 'i16')}<div>${esc(ed.note || '')}</div></div>` : ''}
        <h4 class="ev-side">1. รายวิชาและห้องที่สอน</h4>
        <div class="fu-row"><div class="field" style="flex:1 1 320px;min-width:0"><label for="fu-course">รายวิชา</label><div class="find-sel"><select class="input" id="fu-course" aria-label="เลือกรายวิชา" data-find="พิมพ์รหัส ชื่อวิชา หรือกลุ่มสาระ"><option value="">+ เลือกรายวิชา</option>${cSort(H.courses, H.dept).sort((x, y) => H.loads.includes(y.id) - H.loads.includes(x.id)).map((x) => `<option value="${esc(x.id)}" ${x.id === ed.course_id ? 'selected' : ''}>${esc(cText(x))} · ${Number(x.credit).toFixed(1)} หน่วยกิต</option>`).join('')}</select></div></div>
          <button type="button" class="btn secondary" id="fu-addc">${icon('plus', 'i16')}ไม่มีในรายการ เพิ่มวิชา</button></div>
        <div class="muted small" style="margin-top:6px">1 รายงาน = 1 วิชา · สอนหลายวิชาในห้องเดียวกัน ให้บันทึกวิชานี้ก่อน แล้วกด "เพิ่มวิชาอื่น (ห้องเดิม)"</div>
        <div class="field" style="margin-top:10px"><label>ห้องที่สอนวิชานี้ (เลือกได้มากกว่า 1 ห้อง)</label><div class="fu-rooms">${[...H.rooms].sort(byRoom).map((x) => `<label class="ev-opt"><input type="checkbox" data-room="${esc(x)}" ${ed.rooms.includes(x) ? 'checked' : ''}><span>ม.${esc(x)}</span></label>`).join('')}</div></div>
        <h4 class="ev-side">2. ${ps ? 'ผลการเรียน' : s ? (byGroup && typeOf(c) ? 'เกณฑ์ที่กลุ่มสาระตั้งไว้' : byGroup ? 'คะแนนเต็มและเกณฑ์' : 'ประเภทคะแนนและเกณฑ์') : 'จำนวนคาบเรียน'}</h4>
        ${ps ? '<div>วิชานี้ไม่มีหน่วยกิต <b>ทุกคนผ่านอัตโนมัติ</b> ไม่ต้องกรอกคะแนน · มีคนไม่ผ่าน ให้เลือก มผ เฉพาะคนนั้นในข้อ 3</div>' : s ? `${byGroup ? '' : `<div class="ev-opts" style="margin-bottom:10px">${Object.entries(TYPE).map(([k, l]) => `<label class="ev-opt"><input type="radio" name="fu-type" value="${k}" ${T === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`}
          <div class="fu-parts">${hasPre(T) ? part('pre', 'ก่อนเรียน') : ''}${T !== 'pre' ? part('mid', midL(T)) : ''}</div>`
        : `<div class="ev-opts" style="margin-bottom:10px">${[['', 'กรอกเป็นจำนวนคาบที่ขาด'], ['1', 'กรอกเป็นร้อยละเวลาเรียน (%)']].map(([v, l]) => `<label class="ev-opt"><input type="radio" name="fu-pct" value="${v}" ${!!v === !!ed.pct ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div><div class="fu-row">${nInput('fu-total_periods', 'คาบทั้งหมดตามโครงสร้างรายวิชา', ed.total_periods, 'step="1"')}${nInput('fu-done_periods', `คาบที่สอนถึงวันติดตาม${rnd().ref_date ? ' (' + fmtDate(rnd().ref_date) + ')' : ''}`, ed.done_periods, 'step="1"')}</div><div class="muted small">คาบทั้งหมดเติมให้จากหน่วยกิต (1.0 หน่วยกิต = 40 คาบ · ไม่มีหน่วยกิต = 1 ชั่วโมง / สัปดาห์ 20 คาบ) แก้ได้</div>`}
        ${ed.rooms.length ? '' : `<div class="notice info" style="margin-top:14px">${icon('info', 'i16')}<div>เลือกวิชาและติ๊กห้องในข้อ 1 แล้วรายชื่อนักเรียนจะขึ้นให้กรอก</div></div>`}<div ${ed.rooms.length ? '' : 'hidden'}>
        <h4 class="ev-side">3. ${ps ? 'เลือกผลรายคน' : s ? 'กรอกคะแนนนักเรียน' : ed.pct ? 'กรอกร้อยละเวลาเรียน' : 'กรอกคาบที่ขาดเรียน'} <span class="muted small as-say"></span></h4><div id="fu-sheet"></div>
        <h4 class="ev-side">4. นักเรียนที่ต้องติดตาม <span class="muted small" id="fu-n"></span></h4>
        <label class="ev-opt" style="max-width:420px"><input type="checkbox" id="fu-none" ${ed.none ? 'checked' : ''}><span>ไม่มีนักเรียนที่ต้องติดตาม</span></label>
        <div class="muted small" style="margin-top:6px">${ps ? 'ระบบนำคนที่เลือก มผ มาไว้ที่นี่ให้เอง ใส่สาเหตุและแนวทางแก้ไขทุกคนก่อนส่ง' : s ? 'ระบบนำคนที่คะแนนไม่ถึงเกณฑ์มาไว้ที่นี่ให้เอง ใส่สาเหตุและแนวทางแก้ไขทุกคนก่อนส่ง' : 'ระบบนำคนที่เวลาเรียนต่ำกว่า 80% มาไว้ที่นี่ให้เอง เพิ่มคนที่ต้องเฝ้าระวังได้'}</div>
        ${s ? '' : `<div class="fu-acts"><button type="button" class="btn blue" id="fu-pick">${icon('list-checks', 'i16')}เพิ่มนักเรียนที่ต้องเฝ้าระวัง</button></div>`}<div id="fu-rows"></div></div>
        <div class="fu-foot"><span class="muted small as-say" id="fu-dirty"></span><span class="fu-id" ${ed.id ? '' : 'hidden'}><button type="button" class="btn ghost" id="fu-del">${icon('trash-2', 'i16')}ลบรายงาน</button><button type="button" class="btn secondary" id="fu-more">${icon('plus', 'i16')}เพิ่มวิชาอื่น (ห้องเดิม)</button></span><button type="button" class="btn secondary" id="fu-save">${icon('save', 'i16')}บันทึก</button><button type="button" class="btn primary" id="fu-send">${icon('send', 'i16')}ส่งรายงาน</button></div>`, 'style="margin-top:12px"')}`);
    // touched = something was really typed. Choosing another subject or room waits for that, or for the button: a wrong choice must not reach the score book by itself
    const dirty = () => { ed.dirty = true; if (ed.touched && ed.course_id && ed.rooms.length) autosave(saver(ed)); else say('idle'); }, touch = () => { ed.touched = true; dirty(); };
    if (ed.dirty) dirty();
    const redraw = () => { ed.dirty = true; const y = scrollY; editor(); scrollTo(0, y); };
    const keys = s ? [hasPre(T) && ['pre', 'ก่อนเรียน'], T !== 'pre' && ['mid', midL(T)]].filter(Boolean) : ed.pct ? [['pct', 'เวลาเรียน (%)']] : [['absent', 'ขาด (คาบ)']], whatT = ed.pct ? 'ร้อยละเวลาเรียน' : 'คาบที่ขาด';
    // percent mode: the percentage rules and absent follows it; a student who has only periods gets the percentage of those
    const conv = (v) => { if (s || !ed.pct) return; const n = num(ed.done_periods); if (v.pct == null) { const t = timeOf(num(v.absent), n, 0); if (t) v.pct = t.pct; } else v.absent = pctAbsent(num(v.pct), n) ?? ''; };
    const mark = (x) => { const v = ed.sheet[x.dataset.s] || {}; conv(v); $('[data-calc]', x).innerHTML = calc(v); const low = below({ ...ed, ...(s ? full() : {}) }, v); x.classList.toggle('low', low); const n = $('.fu-note', x); if (n) n.hidden = !low; };
    // หมายเหตุ beside a student under 80 % = the same text as แนวทางแก้ไข in section 4
    const setNote = (id, v) => { let i = ed.rows.findIndex((w) => w.student_id === id); if (i < 0) { sync(); drawFollow(); i = ed.rows.findIndex((w) => w.student_id === id); } if (i < 0) return; ed.rows[i].fix = v; $(`#fu-r${i}f`).value = v; touch(); };
    const waits = () => { const f = full(); return s ? keys.some(([k]) => f[k + '_min'] == null) : !timeOf(0, num(ed.done_periods), 1); };
    const recalc = () => { const f = full(); if ($('#fu-wait')) $('#fu-wait').style.display = waits() ? '' : 'none'; $$('[data-min]').forEach((x) => { x.textContent = f[x.dataset.min + '_min'] ?? '—'; }); $$('.fu-sr[data-s]').forEach(mark); };
    $('#fu-course').addEventListener('change', async (e) => { const v = e.target.value; await flush(); ed.touched = false; ed.course_id = v; const x = H.courses.find((y) => y.id === ed.course_id); if (x && ed.kind === 'time') { ed.total_periods = periods(x); const o = H.reports.find((y) => y.kind === 'score' && y.course_id === v); if (o && !ed.rooms.length) ed.rooms = o.rooms.filter((y) => H.rooms.includes(y)); } if (s) ed.loading = fromBook(ed); redraw(); });
    $('#fu-addc').addEventListener('click', () => addCourse());
    $$('[data-room]').forEach((b) => b.addEventListener('change', async () => {
      const x = b.dataset.room, ids = new Set([...inRoom(x).map((w) => w.id), ...ed.rows.filter((w) => `${w.grade}/${w.room}` === x).map((w) => w.student_id)]), l = [...ids].filter((i) => typed(i) || ed.rows.some((w) => w.student_id === i));
      if (!b.checked && l.length && !(await UI.confirm(`เอาห้อง ม.${x} ออก ข้อมูลที่กรอกของห้องนี้ ${l.length} คนจะหายไปด้วย`, { title: 'เอาห้องออก', tone: 'warn', ok: 'เอาออก' }))) { b.checked = true; return; }
      ed.touched = false; ed.rooms = b.checked ? [...ed.rooms, x] : ed.rooms.filter((y) => y !== x); if (!b.checked) { ids.forEach((i) => { delete ed.sheet[i]; }); ed.rows = ed.rows.filter((w) => !ids.has(w.student_id)); } redraw();
    }));
    $$('[name=fu-pct]').forEach((b) => b.addEventListener('change', () => { ed.pct = lastPct = !!b.value; if (ed.pct) sync(); else Object.values(ed.sheet).forEach((v) => { v.pct = null; }); redraw(); }));
    $$('[name=fu-type]').forEach((b) => b.addEventListener('change', () => { ed.score_type = b.value; redraw(); }));
    $$('[data-f]').forEach((b) => b.addEventListener('input', () => { ed[b.dataset.f] = b.value; touch(); recalc(); }));
    $$('[data-f]').forEach((b) => b.addEventListener('change', () => { sync(); drawFollow(); dirty(); }));
    $('#fu-none').addEventListener('change', async (e) => {
      if (e.target.checked && ed.rows.some((w) => !w.own)) { e.target.checked = false; return UI.toast(s ? 'มีนักเรียนที่คะแนนไม่ถึงเกณฑ์อยู่ในรายการ' : 'มีนักเรียนที่เวลาเรียนต่ำกว่า 80% อยู่ในรายการ', 'warn'); }
      if (e.target.checked && ed.rows.length && !(await UI.confirm(`รายชื่อที่กรอกไว้ ${ed.rows.length} คนจะถูกล้าง`, { title: 'ไม่มีนักเรียนที่ต้องติดตาม', tone: 'warn', ok: 'ล้างรายชื่อ' }))) { e.target.checked = false; return; }
      ed.none = e.target.checked; ed.touched = true; if (ed.none) ed.rows = []; redraw();
    });
    if ($('#fu-pick')) $('#fu-pick').addEventListener('click', () => (ed.rooms.length ? pickStudents(() => { ed.touched = true; redraw(); }) : UI.toast('เลือกห้องที่สอนก่อน', 'warn')));
    if ($('#fu-more')) $('#fu-more').addEventListener('click', async () => { await flush(); if (ed.dirty) UI.toast('กดบันทึกวิชานี้ก่อน', 'warn'); else App.go(moreUrl(ed)); });
    // the students to follow = everybody under the criterion + those the teacher added; what was written about a student is kept while scores change
    function sync() {
      Object.values(ed.sheet).forEach(conv);
      const e = { ...ed, ...(s ? full() : {}) }, old = new Map(ed.rows.map((w) => [w.student_id, w])), l = [];
      [...ed.rooms].sort(byRoom).forEach((x) => inRoom(x).forEach((p) => {
        const v = ed.sheet[p.id] || {}, b = below(e, v), o = old.get(p.id); old.delete(p.id);
        if (b || (o && o.own)) l.push({ ...(o || ed.stash[p.id] || { student_id: p.id, name: p.name, grade: p.grade, room: p.room, no: p.no, cause: '', fix: '' }), pre: v.pre, mid: v.mid, absent: v.absent });
        else if (o) ed.stash[p.id] = o;
      }));
      ed.rows = [...l, ...old.values()]; if (ed.rows.length) ed.none = false;
    }
    function drawFollow() {
      $('#fu-n').textContent = `(${ed.rows.length} คน)`; $('#fu-none').checked = ed.none;
      $('#fu-rows').innerHTML = ed.rows.map((w, i) => `<div class="fu-stu" data-i="${i}"><div class="fu-sh"><div><b>${esc(w.name)}</b><div class="muted small">${esc(w.student_id)} · ม.${w.grade}/${w.room} เลขที่ ${w.no ?? '—'}</div></div>${w.own || !below({ ...ed, ...(s ? full() : {}) }, w) ? `<button type="button" class="icon-btn" data-del="${i}" aria-label="เอา ${esc(w.name)} ออก">${icon('x')}</button>` : ''}</div>
          <div class="fu-calc">${ps ? calc(w) : `${(s ? keys : [['absent', 'ขาด (คาบ)']]).map(([k, n]) => `${n} <b>${esc(w[k] ?? '—')}</b>`).join(' · ')} · ${calc(w)}`}</div>
          <div class="fu-row"><div class="field" style="flex:1 1 240px"><label for="fu-r${i}c">สาเหตุ</label><textarea class="input" id="fu-r${i}c" data-k="cause" rows="2" maxlength="500">${esc(w.cause || '')}</textarea></div>
            <div class="field" style="flex:1 1 240px"><label for="fu-r${i}f">แนวทางแก้ไข${s ? '' : ' (หมายเหตุ)'}</label><textarea class="input" id="fu-r${i}f" data-k="fix" rows="2" maxlength="500">${esc(w.fix || '')}</textarea></div></div></div>`).join('');
      UI.refreshIcons();
    }
    const done = (x) => inRoom(x).filter((p) => ps || keys.every(([k]) => num((ed.sheet[p.id] || {})[k]) != null)).length;
    function drawTabs() { if ($('#fu-clr')) $('#fu-clr').hidden = !inRoom(ed.room).some((p) => keys.some(([k]) => num((ed.sheet[p.id] || {})[k]) != null)); $$('[data-sr]').forEach((b) => { $('small', b).textContent = `${done(b.dataset.sr)}/${inRoom(b.dataset.sr).length}`; }); }
    function drawSheet() {
      const l = [...ed.rooms].sort(byRoom); if (!l.includes(ed.room)) ed.room = l[0];
      $('#fu-sheet').innerHTML = !l.length ? '<div class="muted small">เลือกห้องที่สอนในข้อ 1 ก่อน รายชื่อนักเรียนจะขึ้นที่นี่</div>' : `<div class="fu-tabs">${l.map((x) => `<button type="button" class="btn ${x === ed.room ? 'primary' : 'secondary'}" data-sr="${esc(x)}" aria-pressed="${x === ed.room}">ม.${esc(x)} <small></small></button>`).join('')}</div>
        <div class="muted small" style="margin:8px 0">${ps ? 'ทุกคนเป็น ผ (ผ่าน) อยู่แล้ว เปลี่ยนเฉพาะคนที่ไม่ผ่านเป็น มผ' : s ? 'พิมพ์คะแนนแล้วกด Enter เพื่อไปคนถัดไป' : (ed.pct ? 'พิมพ์ร้อยละเวลาเรียน เช่น 77 แล้วกด Enter เพื่อไปคนถัดไป ระบบแปลงเป็นคาบที่ขาดให้' : 'พิมพ์คาบที่ขาดแล้วกด Enter เพื่อไปคนถัดไป') + ' · เว้นว่าง = ไม่ขาดเรียน · คนที่ต่ำกว่า 80% มีช่องหมายเหตุขึ้นใต้ชื่อ'}</div>${ps ? '' : `<div class="fu-acts" style="margin:0 0 8px;align-items:center"><button type="button" class="btn primary" id="fu-fill">${icon('list-checks', 'i16')}${s ? 'ใส่คะแนนทั้งห้อง' : `ใส่${whatT}ทั้งห้อง`}</button><button type="button" class="btn secondary" id="fu-clr" hidden>${icon('x', 'i16')}ยกเลิกทั้งหมด ม.${esc(ed.room)}</button>${undoBtn}<button type="button" class="btn secondary" id="fu-xt">${icon('file-down', 'i16')}ดาวน์โหลดแบบฟอร์ม Excel</button><button type="button" class="btn secondary" id="fu-xu">${icon('file-up', 'i16')}อัปโหลดไฟล์ที่กรอกแล้ว</button><input type="file" id="fu-xf" accept=".xlsx,.xls,.csv" hidden><span class="muted small" style="flex:1 1 260px">มีรหัสและชื่อนักเรียนทุกห้องที่ติ๊กไว้ · กรอกแล้วอัปโหลดกลับ หรือคัดลอกมาวาง (Ctrl+V) ในช่องคะแนนก็ได้</span></div>`}<div class="notice warn" id="fu-wait" style="margin-bottom:8px;${waits() ? '' : 'display:none'}">${icon('triangle-alert', 'i16')}<div>${s ? 'ใส่คะแนนเต็มและเกณฑ์ในข้อ 2 ก่อน ระบบจึงบอกได้ว่าใครไม่ถึงเกณฑ์' : 'ใส่จำนวนคาบในข้อ 2 ก่อน ระบบจึงคิดร้อยละเวลาเรียนได้'}</div></div>
        <div class="fu-sl ${ps ? '' : keys.length > 1 ? 'tm two' : 'tm'}" style="--n:${keys.length}"><div class="fu-sr head"><span>ที่</span><span>ชื่อ-นามสกุล</span>${keys.map(([, n]) => `<span>${n}</span>`).join('')}${ps ? '' : '<span></span>'}</div>${inRoom(ed.room).map((p) => { const v = ed.sheet[p.id] || {}; return `<div class="fu-sr" data-s="${esc(p.id)}"><span>${p.no ?? '—'}</span><div><b>${esc(p.name)}</b><div class="small" data-calc></div></div>${ps ? `<select class="input" data-k="mid" aria-label="ผล ${esc(p.name)}"><option value="">ผ</option><option value="0" ${num(v.mid) === 0 ? 'selected' : ''}>มผ</option></select>` : keys.map(([k, n]) => `<input class="input" data-k="${k}" type="number" inputmode="decimal" min="0" step="any" placeholder=" " value="${esc(v[k] ?? '')}" aria-label="${n} ${esc(p.name)}">`).join('')}${ps ? '' : `<button type="button" class="btn ghost" data-xc aria-label="ยกเลิกเลขที่กรอกของ ${esc(p.name)}">${icon('x', 'i16')}<span>ยกเลิก</span></button>`}${s ? '' : `<div class="fu-note" hidden><label for="fu-nt${esc(p.id)}">หมายเหตุ</label><input class="input" id="fu-nt${esc(p.id)}" data-note maxlength="500" placeholder="เช่น เรียนซ่อมเสริม" value="${esc((ed.rows.find((w) => w.student_id === p.id) || {}).fix || '')}"><button type="button" class="btn secondary" data-nq>เรียนซ่อมเสริม</button></div>`}</div>`; }).join('') || UI.empty('ไม่มีรายชื่อในห้องนี้', 'users')}</div>`;
      $$('.fu-sr[data-s]').forEach(mark); drawTabs(); UI.refreshIcons(); undoUi(cell().key);
    }
    async function clearRoom() {   // everybody's number in the room on screen; ย้อนกลับ brings them back
      const me = ed, C = cell(), room = ed.room, l = inRoom(room).flatMap((p) => keys.map(([k]) => [p.id, k, num(C.get(p.id, k)), null])).filter((x) => x[2] != null), n = new Set(l.map((x) => x[0])).size;
      if (!l.length || !(await UI.confirm(`ล้าง${s ? `คะแนน${keys.map((x) => x[1]).join('และ')}` : 'ตัวเลขที่กรอก'}ของห้อง ม.${room} ทั้ง ${n} คน ห้องอื่นไม่เปลี่ยน${s ? ' · คะแนนช่องเดียวกันในสมุดคะแนน / ปพ.5 ถูกล้างด้วย' : ''} · ล้างแล้วกด "ย้อนกลับ" ได้`, { title: 'ยกเลิกทั้งหมด ม.' + room, tone: 'warn', ok: 'ล้างทั้งหมด' })) || ed !== me) return;
      l.forEach(([id, k]) => C.put(id, k, '')); remember(C.key, 'ที่ล้าง ม.' + room, l); C.done(); UI.toast(`ล้างแล้ว ${n} คน`, 'success');
    }
    const cell = () => ({ key: [ed.kind, ed.round_id, ed.course_id, ed.pct ? 'pct' : ''].join('|'), get: (i, k) => (ed.sheet[i] || {})[k], put: (i, k, v) => { ed.sheet[i] = { ...ed.sheet[i], [k]: v }; }, done: () => { touch(); fill(); } });
    const fill = () => { sync(); drawSheet(); drawFollow(); };
    const me = ed; if (ed.rooms.every((x) => ros[H.round + '|' + x])) fill();
    else { $('#fu-sheet').innerHTML = '<div class="muted small">กำลังโหลดรายชื่อ…</div>'; loadRoster().then(() => { if (ed === me && $('#fu-sheet')) fill(); }).catch((e) => { err(e); if (ed === me && $('#fu-sheet')) fill(); }); }
    $('#fu-sheet').addEventListener('click', (e) => { const q = e.target.closest('[data-nq]'); if (q) { const x = q.closest('.fu-sr'); $('[data-note]', x).value = q.textContent; return setNote(x.dataset.s, q.textContent); } const xc = e.target.closest('[data-xc]'); if (xc) { const l = $$('[data-k]', xc.closest('.fu-sr')); l.forEach((i) => { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }); l[0].dispatchEvent(new Event('change', { bubbles: true })); return l[0].focus(); } if (e.target.closest('#fu-fill')) return fillRoom({ ...cell(), room: ed.room, list: inRoom(ed.room), keys, max: { pre: num(ed.pre_full), mid: num(ed.mid_full), absent: num(ed.done_periods), pct: 100 }, what: s ? 'คะแนน' : whatT }); if (e.target.closest('#fu-clr')) return clearRoom(); if (e.target.closest('#fill-undo')) return undoFill(cell()); if (e.target.closest('#fu-xt')) return template(e.target.closest('#fu-xt')); if (e.target.closest('#fu-xu')) return $('#fu-xf').click(); const b = e.target.closest('[data-sr]'); if (b) { ed.room = b.dataset.sr; drawSheet(); } });
    $('#fu-sheet').addEventListener('input', (e) => { const x = e.target.closest('.fu-sr'); if (!x) return; if ('note' in e.target.dataset) return setNote(x.dataset.s, e.target.value); ed.sheet[x.dataset.s] = { ...ed.sheet[x.dataset.s], [e.target.dataset.k]: e.target.value }; touch(); mark(x); });
    // the form to fill in Excel: scores last, so the whole sheet can be pasted back (parsePaste, by student id)
    async function template(b) {
      b.disabled = true;
      try {
        const X = await UI.loadXlsx(), c = H.courses.find((x) => x.id === ed.course_id), max = { pre: num(ed.pre_full), mid: num(ed.mid_full), absent: num(ed.done_periods), pct: 100 };
        const rows = [['ห้อง', 'เลขที่', 'รหัสนักเรียน', 'ชื่อ-นามสกุล', ...keys.map(([k, n]) => n + (max[k] != null ? ` ${k === 'absent' ? 'สอนแล้ว' : 'เต็ม'} ${max[k]}` : ''))],
          ...[...ed.rooms].sort(byRoom).flatMap((x) => inRoom(x).map((q) => ['ม.' + x, q.no, q.id, q.name, ...keys.map(([k]) => num((ed.sheet[q.id] || {})[k]))]))];
        const ws = X.utils.aoa_to_sheet(rows), wb = X.utils.book_new(); ws['!cols'] = [8, 7, 14, 34, ...keys.map(() => 18)].map((wch) => ({ wch }));
        X.utils.book_append_sheet(wb, ws, s ? 'คะแนน' : whatT); X.writeFile(wb, `แบบกรอก${s ? 'คะแนน' : whatT}${c ? '_' + (c.code || c.name).replace(/[\\/:*?"<>|]/g, '-') : ''}.xlsx`);
      } catch (x) { err(x); } finally { b.disabled = false; }
    }
    $('#fu-sheet').addEventListener('paste', async (e) => {
      const k = e.target.dataset.k, text = (e.clipboardData || {}).getData ? e.clipboardData.getData('text') : ''; if (!k || !/[\t\n]/.test(text.trim())) return;   // one value: the browser's own paste
      e.preventDefault();
      const all = ed.rooms.flatMap(inRoom), here = inRoom(ed.room), at = here.findIndex((p) => p.id === e.target.closest('.fu-sr').dataset.s), k0 = keys.findIndex(([x]) => x === k), P = parsePaste(text, keys.length, new Set(all.map((p) => p.id)));
      if (!P.byId && P.rows[0] && P.rows[0].v.length > keys.length - k0) return UI.toast(`คัดลอกมา ${P.rows[0].v.length} คอลัมน์ แต่วางตรงนี้ได้ ${keys.length - k0} คอลัมน์ · คัดลอกเฉพาะช่องคะแนน หรือรวมคอลัมน์รหัสนักเรียน 5 หลักมาด้วย`, 'warn');
      put(P, k0, here, at);
    });
    $('#fu-sheet').addEventListener('change', async (e) => {
      if (e.target.id !== 'fu-xf') return; const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const me = ed; try { const P = await readScores(f, keys, new Set(ed.rooms.flatMap(inRoom).map((p) => p.id))); if (ed !== me) return; if (!P) return UI.toast(`ไม่พบคอลัมน์รหัสนักเรียน หรือคอลัมน์ ${keys.map(([, n]) => n).join(' / ')} · ใช้ไฟล์จากปุ่ม ดาวน์โหลดแบบฟอร์ม Excel`, 'warn');
        if (!s && ed.pct && P.rows.some((x) => x.v[0] > 0) && P.rows.every((x) => x.v[0] == null || x.v[0] <= 1)) P.rows.forEach((x) => { if (x.v[0] != null) x.v[0] = r2(x.v[0] * 100); });   // cells formatted as % arrive as 0.77
        put(P, 0, [], 0); } catch (x) { err(x); }
    });
    // P = parsePaste / parseFile; k0 = first score column, at = first student (line by line only)
    async function put(P, k0, here, at) {
      const me = ed;
      if (await applyScores(P, { key: cell().key, keys, k0, here, at, sheet: ed.sheet, max: { pre: num(ed.pre_full), mid: num(ed.mid_full), absent: num(ed.done_periods), pct: 100 }, alive: () => ed === me && !!$('#fu-sheet') })) { touch(); fill(); }
    }
    $('#fu-sheet').addEventListener('change', (e) => { if (!e.target.dataset.k) return; sync(); drawFollow(); drawTabs(); touch(); });
    $('#fu-sheet').addEventListener('keydown', (e) => { if (e.key !== 'Enter' || !e.target.dataset.k) return; e.preventDefault(); const l = $$(`#fu-sheet [data-k="${e.target.dataset.k}"]`), n = l[l.indexOf(e.target) + 1]; if (n) { n.focus(); n.select(); } else e.target.blur(); });
    {
      $('#fu-rows').addEventListener('input', (e) => { const x = e.target.closest('.fu-stu'); if (!x || !e.target.dataset.k) return; const w = ed.rows[+x.dataset.i]; w[e.target.dataset.k] = e.target.value; const n = document.getElementById('fu-nt' + w.student_id); if (n && e.target.dataset.k === 'fix') n.value = w.fix; touch(); });
      $('#fu-rows').addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (b) { ed.rows.splice(+b.dataset.del, 1); touch(); drawFollow(); } });
    }
    const save = async (send, b) => {
      b.disabled = true;
      try {
        await settle(); const r = await saveReport(ed, send);
        UI.toast(send ? 'ส่งรายงานแล้ว' : 'บันทึกแล้ว', 'success');
        history.replaceState(null, '', '#/fu?e=' + r.id);   // a reload opens this report, not a blank form
        if (send) { ed = null; return view(r); }
        load(r); editor();
      } catch (e) { err(e); if (b.isConnected) b.disabled = false; }
    };
    $('#fu-save').addEventListener('click', (e) => save(false, e.currentTarget));
    $('#fu-send').addEventListener('click', async (e) => { const b = e.currentTarget, left = s ? ed.rooms.reduce((n, x) => n + inRoom(x).length - done(x), 0) : 0; if (s && !left && !ed.rows.length) ed.none = true; if (await UI.confirm((left ? `ยังไม่ได้กรอกคะแนนอีก ${left} คน · ` : '') + (ed.none ? 'ยืนยันว่าไม่มีนักเรียนที่ต้องติดตามในวิชานี้ แล้วส่งรายงาน?' : `ส่งรายงานนักเรียนที่ต้องติดตาม ${ed.rows.length} คน?`), { title: 'ส่งรายงาน', ok: 'ส่งรายงาน' })) save(true, b); });
    if ($('#fu-del')) $('#fu-del').addEventListener('click', async () => { if (!(await UI.confirm('ลบรายงานนี้? กู้คืนไม่ได้', { title: 'ลบรายงาน', tone: 'danger', ok: 'ลบ' }))) return; try { await settle(); await Store.rpc('fu_report_action', { p_id: ed.id, p_action: 'delete', p_note: null }); ed = null; UI.toast('ลบแล้ว', 'success'); App.go('#/fu?r=' + H.round); } catch (x) { err(x); } });
  }
  // from the editor (after = null): the new subject is chosen; from ตั้งค่า: add or correct (o)
  function addCourse(o = null, after = null) {
    UI.dialog({ title: o ? 'แก้รายวิชา' : 'เพิ่มรายวิชา', submitLabel: o ? 'บันทึก' : 'เพิ่ม', body: `<div class="field"><label for="fu-cc">รหัสวิชา</label><input class="input" id="fu-cc" name="code" maxlength="10" ${o && !o.code ? '' : 'required'} placeholder="เช่น ค31102" value="${esc(o ? o.code : '')}"></div>
      <div class="field"><label for="fu-cn">ชื่อวิชา</label><input class="input" id="fu-cn" name="name" maxlength="120" required placeholder="เช่น คณิตศาสตร์พื้นฐาน 2" value="${esc(o ? o.name : '')}"></div>
      <div class="field"><label for="fu-cr">หน่วยกิต</label><select class="input" id="fu-cr" name="credit">${[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map((x) => `<option value="${x}" ${x === (o ? Number(o.credit) : 1) ? 'selected' : ''}>${x.toFixed(1)}</option>`).join('')}</select><div class="help">เพิ่มครั้งเดียว ครูคนอื่นเลือกใช้ต่อได้</div></div>
      <div class="field"><label for="fu-cg">กลุ่มสาระ</label><select class="input" id="fu-cg" name="dept"><option value="">ไม่ระบุ</option>${[...new Set([...H.courses.map((x) => x.dept), H.dept].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th')).map((x) => `<option ${x === (o ? o.dept : H.dept) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      <div class="field"><label for="fu-ck">กลุ่มวิชา</label><select class="input" id="fu-ck" name="kind"><option value="">ไม่ระบุ</option>${CK.map((x) => `<option ${o && x === o.kind ? 'selected' : ''}>${x}</option>`).join('')}</select></div>`,
      onSubmit: async (v) => {
        const c = await Store.rpc('fu_course_save', { p_code: v.code, p_name: v.name, p_credit: Number(v.credit), p_id: o ? o.id : null, p_dept: v.dept, p_kind: v.kind });
        if (after) { UI.toast('บันทึกวิชาแล้ว', 'success'); return after(); }
        H.courses = [...H.courses.filter((x) => x.id !== c.id), c]; ed.course_id = c.id; if (ed.kind === 'time') ed.total_periods = periods(c); ed.dirty = true; ed.touched = false; if (ed.kind === 'score') ed.loading = fromBook(ed);
        if (c.name !== v.name.trim()) UI.toast(`มีรหัสนี้แล้ว: ${c.code} ${c.name}`, 'info'); editor();
      } });
  }
  // another subject was chosen: take out the scores that came from the last subject's book, fill in this one's (typed scores stay)
  async function fromBook(e) {
    const same = (i, k) => num((e.sheet[i] || {})[k]) != null && num(e.sheet[i][k]) === num(((e.bookVals || {})[i] || {})[k]), course = e.course_id;
    Object.keys(e.bookVals || {}).forEach((i) => ['pre', 'mid'].forEach((k) => { if (same(i, k)) e.sheet[i] = { ...e.sheet[i], [k]: '' }; }));
    e.booked = false; e.bookVals = {}; if (!course) return;
    try { const l = (await Store.rpc('fu_book_scores', { p_round: H.round, p_course: course })) || {}; if (ed !== e || e.course_id !== course) return;
      e.bookVals = l; e.booked = true; Object.entries(l).forEach(([i, v]) => ['pre', 'mid'].forEach((k) => { if (v[k] != null && num((e.sheet[i] || {})[k]) == null) e.sheet[i] = { ...e.sheet[i], [k]: v[k] }; }));
      if (Object.keys(l).length && $('#fu-sheet')) editor(); } catch (x) { err(x); }
  }
  async function pickStudents(done) {
    let l; try { l = await Store.rpc('fu_roster', { p_round: H.round, p_rooms: ed.rooms }); } catch (e) { return err(e); }
    const have = new Set(ed.rows.map((w) => w.student_id)), rooms = [...new Set(l.map((s) => `${s.grade}/${s.room}`))].sort(byRoom);
    const d = UI.dialog({ title: 'เพิ่มนักเรียนที่ต้องเฝ้าระวัง', size: 'lg', submitLabel: 'ใช้รายชื่อที่เลือก',
      body: `<div class="fu-row"><div class="field" style="flex:1 1 220px"><label for="fu-q">ค้นหาชื่อ / เลขประจำตัว / เลขที่</label><input class="input" id="fu-q" type="search"></div>${rooms.length > 1 ? `<div class="field"><label for="fu-qr">ห้อง</label><select class="input" id="fu-qr"><option value="">ทุกห้อง</option>${rooms.map((x) => `<option value="${x}">ม.${x}</option>`).join('')}</select></div>` : ''}</div>
        <div class="muted small" id="fu-qn"></div><div class="fu-pick">${l.map((s) => `<label class="ev-opt" data-r="${s.grade}/${s.room}"><input type="checkbox" value="${esc(s.id)}" ${have.has(s.id) ? 'checked' : ''}><span><b>${s.no ?? '—'}.</b> ${esc(s.name)} <small class="muted">${esc(s.id)} · ม.${s.grade}/${s.room}</small></span></label>`).join('') || UI.empty('ไม่มีรายชื่อในห้องที่เลือก', 'users')}</div>`,
      onSubmit: async () => {
        const on = new Set($$('.fu-pick input:checked', d.form).map((x) => x.value)), keep = new Map(ed.rows.map((w) => [w.student_id, w]));
        ed.rows = l.filter((s) => on.has(s.id)).map((s) => keep.get(s.id) || { student_id: s.id, name: s.name, grade: s.grade, room: s.room, no: s.no, pre: '', mid: '', absent: '', cause: '', fix: '', own: true }); done();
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
    const scope = S.people.filter((p) => !dp || (p.dept || 'ไม่ระบุกลุ่มสาระ') === dp), teach = scope.filter((p) => p.rooms.length), ok = (p, k) => !missingOf(p, S.reports, k).length, toCheck = S.reports.filter((r) => r.status === 'sent' && (!dp || (r.dept || 'ไม่ระบุกลุ่มสาระ') === dp) && (admin() || H.heads.includes(r.dept)));
    const done = (p) => (!isOpen('score') || ok(p, 'score')) && (!isOpen('time') || ok(p, 'time'));
    const list = scope.filter((p) => (only === 'check' ? toCheck.some((r) => r.user === p.id) : only === 'wait' ? p.rooms.length && !done(p) : only === 'none' ? !p.rooms.length : p.rooms.length || S.reports.some((r) => r.user === p.id)));
    const stat = (l, v, tone, ic, k) => `<a class="stat card" href="#/fu?${new URLSearchParams({ tab: 'status', r: H.round, ...(dp ? { dept: dp } : {}), ...(k ? { s: k } : {}) })}"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${l}</div><div class="val">${v}</div></a>`;
    const cell = (p, k) => of(p, k).map((r) => `<div style="margin:2px 0"><a class="btn secondary sm" href="#/fu?e=${esc(r.id)}">${esc(r.code)} · ${r.none ? 'ไม่มี' : r.n + ' คน'}</a> ${badge(r.status)}</div>`).join('') + missingOf(p, S.reports, k).filter((c) => !of(p, k).some((r) => r.course_id === c || c === '?')).map((c) => { const x = H.courses.find((y) => y.id === c); return `<div style="margin:2px 0"><span class="badge b-neutral">${x ? esc(x.code) + ' ' : ''}ยังไม่ส่ง</span></div>`; }).join('');
    out('status', `<div class="toolbar">${roundSel('status')}${depts.length > 1 ? `<div class="field"><label>กลุ่มสาระ</label><select class="input" id="fu-dept"><option value="">ทุกกลุ่มสาระ</option>${depts.map((x) => `<option ${x === dp ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>` : ''}
        ${admin() ? `<div style="align-self:flex-end"><button class="btn blue" id="fu-bell" ${isOpen('score') || isOpen('time') ? '' : 'disabled'}>${icon('bell', 'i16')}แจ้งเตือนครูที่ยังไม่ส่ง</button></div>` : ''}${toCheck.length ? `<div style="align-self:flex-end"><button class="btn green" id="fu-passall">${icon('check-check', 'i16')}ตรวจผ่านทั้งหมดที่รอ (${toCheck.length})</button></div>` : ''}</div>
      <div class="cards-row">${stat('ครูที่สอนรอบนี้', teach.length, '', 'users', '')}${stat('ส่งคะแนนแล้ว', teach.filter((p) => ok(p, 'score')).length, 'green', 'award', '')}${stat('ส่งเวลาเรียนแล้ว', teach.filter((p) => ok(p, 'time')).length, 'green', 'clock', '')}${stat('รอตรวจ', toCheck.length, 'blue', 'clipboard-check', 'check')}${stat('ยังส่งไม่ครบ', teach.filter((p) => !done(p)).length, 'amber', 'hourglass', 'wait')}${stat('ยังไม่มีห้องที่สอน', scope.length - teach.length, '', 'door-closed', 'none')}</div>
      ${card(`${only ? `<div class="muted small" style="margin-bottom:8px">กำลังแสดง: ${only === 'check' ? 'ครูที่มีรายงานรอตรวจ' : only === 'wait' ? 'ครูที่ยังส่งไม่ครบ' : 'ครูที่ยังไม่มีห้องที่สอนในตาราง'} · <a href="#/fu?${new URLSearchParams({ tab: 'status', r: H.round, ...(dp ? { dept: dp } : {}) })}">ดูทั้งหมด</a></div>` : ''}
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ครู</th><th>ห้อง / วิชาที่สอน</th><th>คะแนน</th><th>เวลาเรียน</th></tr></thead><tbody>${list.map((p) => `<tr><td>${esc(p.name)}<div class="muted small">${esc(p.dept || 'ไม่ระบุกลุ่มสาระ')}${drafts.has(p.id) ? ' · ทำไว้แล้ว ยังไม่ส่ง' : ''}</div></td>
          <td>${p.rooms.length ? `${p.rooms.length} ห้อง` : '—'}${p.loads.length ? ` · ${p.loads.length} วิชา` : ''} ${Store.isExec() ? '' : `<button class="icon-btn" data-rooms="${esc(p.id)}" aria-label="ห้องและวิชาที่สอนของ ${esc(p.name)}">${icon('pencil', 'i16')}</button>`}</td><td>${cell(p, 'score')}</td><td>${cell(p, 'time')}</td></tr>`).join('') || `<tr><td colspan="4">${UI.empty('ไม่มีรายชื่อ', 'users')}</td></tr>`}</tbody></table></div>
        <div class="muted small" style="margin-top:8px">กดรูปดินสอเพื่อกำหนดวิชาที่ครูแต่ละคนสอน แล้วระบบจะบอกว่าขาดวิชาไหน · คนที่ยังไม่กำหนดวิชา นับว่าส่งแล้วเมื่อส่งอย่างน้อย 1 วิชา</div>`)}`);
    bindRound();
    if ($('#fu-dept')) $('#fu-dept').addEventListener('change', (e) => App.go('#/fu?' + new URLSearchParams({ tab: 'status', r: H.round, ...(e.target.value ? { dept: e.target.value } : {}) })));
    if ($('#fu-bell')) $('#fu-bell').addEventListener('click', async () => { if (!(await UI.confirm('ส่งแจ้งเตือนถึงครูทุกคนที่มีห้องสอนและยังส่งไม่ครบ (กระดิ่งและมือถือ)?', { title: 'แจ้งเตือน', tone: 'warn', ok: 'ส่งแจ้งเตือน' }))) return; try { UI.toast(`ส่งแจ้งเตือนแล้ว ${await Store.rpc('fu_notify', { p_round: H.round })} คน`, 'success'); } catch (e) { err(e); } });
    if ($('#fu-passall')) $('#fu-passall').addEventListener('click', async (e) => {
      const b = e.currentTarget; if (!(await UI.confirm(`ตรวจผ่านรายงาน ${toCheck.length} ฉบับพร้อมกัน โดยไม่ได้เปิดดูทีละฉบับ?`, { title: 'ตรวจผ่านทั้งหมด', tone: 'warn', ok: 'ตรวจผ่านทั้งหมด' }))) return;
      b.disabled = true; try { UI.toast(`ตรวจผ่านแล้ว ${await Store.rpc('fu_pass', { p_items: toCheck.map((r) => ({ id: r.id, seen: r.updated_at })) })} ฉบับ`, 'success'); Store.loadEv(); status(q); } catch (x) { b.disabled = false; err(x); }
    });
    $$('[data-rooms]').forEach((x) => x.addEventListener('click', onRooms));
    function onRooms(e) {
      const b = e.currentTarget, p = S.people.find((x) => x.id === b.dataset.rooms), tt = p.rooms.filter((x) => !p.added.includes(x));
      const d = UI.dialog({ title: 'ห้องและวิชาที่สอน', size: 'lg', body: `<b>${esc(p.name)}</b><div class="small" style="margin:8px 0">จากตารางสอน: ${tt.length ? esc(roomsText(tt)) : 'ไม่มี'}</div><div class="field"><label for="fu-ra">ห้องที่เพิ่มเอง (คั่นด้วยจุลภาค)</label><input class="input" id="fu-ra" name="rooms" value="${esc([...p.added].sort(byRoom).join(', '))}" placeholder="เช่น 1/1, 4/12"><div class="help">ครูจะเห็นรายชื่อนักเรียนของห้องเหล่านี้ในเมนูนี้</div></div>
        <div class="field" style="margin-top:12px"><label for="fu-lq">วิชาที่ต้องส่งรายงาน (ติ๊ก) · ค้นหารหัสหรือชื่อ</label><input class="input" id="fu-lq" type="search"></div><div class="fu-pick" id="fu-lc">${cSort(H.courses, p.dept).map((c) => `<label class="ev-opt"><input type="checkbox" value="${esc(c.id)}" ${p.loads.includes(c.id) ? 'checked' : ''}><span>${esc(cText(c))}</span></label>`).join('') || '<div class="muted small">ยังไม่มีรายวิชาในระบบ เพิ่มได้ที่แท็บ ตั้งค่า</div>'}</div>`,
        onSubmit: async (v) => { const l = parseRooms(v.rooms), x = badRooms(l); if (x.length) throw new Error('ห้องไม่ถูกต้อง: ' + x.join(', ')); const c = $$('#fu-lc input:checked', d.form).map((y) => y.value), same = (y, z) => [...y].sort().join() === [...z].sort().join(); if (!same(l, p.added)) await Store.rpc('fu_rooms_set', { p_term: rnd().term, p_user: p.id, p_rooms: l }); if (!same(c, p.loads)) await Store.rpc('fu_loads_set', { p_term: rnd().term, p_user: p.id, p_courses: c }); UI.toast('บันทึกแล้ว', 'success'); status(q); } });
      $('#fu-lq', d.form).addEventListener('input', (y) => { const t = y.target.value.trim().toLowerCase(); $$('#fu-lc label', d.form).forEach((z) => { z.hidden = !!t && !z.textContent.toLowerCase().includes(t); }); });
      $('#fu-lq', d.form).addEventListener('keydown', (y) => { if (y.key === 'Enter') y.preventDefault(); });
    }
  }

  /* ---------- สรุปกลุ่มสาระ ---------- */
  const COLS = { get score() { return post() ? ['หลังกลางภาคไม่ถึงเกณฑ์'] : ['ก่อนเรียนไม่ถึงเกณฑ์', 'กลางภาคไม่ถึงเกณฑ์']; }, time: ['เวลาเรียนต่ำกว่า 80%', 'หมดสิทธิ์สอบแล้ว'] };
  const GS = { sent: ['b-warning', 'ส่งงานวัดผลแล้ว รอตรวจรับ'], received: ['b-success', 'งานวัดผลรับแล้ว'], returned: ['b-danger', 'งานวัดผลส่งกลับ'] };
  const gradeOf = (x) => 'ม.' + x.w.grade, roomOf = (x) => `${x.w.grade}/${x.w.room}`;
  const sides = (l) => [['ครูผู้สอน', tally(l, (x) => x.r.name)], ['รายวิชา', tally(l, (x) => x.r.code + ' ' + x.r.course)], ['ระดับชั้น', tally(l, gradeOf).sort((a, b) => a.name.localeCompare(b.name))], ['ห้องเรียน', tally(l, roomOf).sort((a, b) => byRoom(a.name, b.name)).map((x) => ({ ...x, name: 'ม.' + x.name }))]];
  // แบบฟอร์มสรุป มส. (the school's Excel form): the students under 80 %, one line per student and subject. over = periods missed beyond 20 % of those taught so far
  const msRows = (reports) => flat(reports).filter((x) => x.a || x.b).map(({ r, w }) => ({ teacher: r.name, course: [r.code, r.course].filter(Boolean).join(' '), name: w.name, id: w.student_id, room: `ม.${w.grade}/${w.room}`, absent: w.absent, over: w.absent - Math.floor(r.done_periods * 0.2 + 1e-9), cause: w.cause || '' }));
  const MSH = ['ที่', 'ชื่อครูผู้สอน', 'ชื่อรายวิชา', 'ชื่อ – สกุลนักเรียน', 'เลขประจำตัวนักเรียน', 'ชั้น / ห้อง', 'ขาดเรียนทั้งหมด(คาบ)', 'ขาดเรียนเกินเกณฑ์(คาบ)', 'เหตุผลการขาดเรียน'];
  const msLine = (x, i) => [i + 1, x.teacher, x.course, x.name, x.id, x.room, x.absent, x.over, x.cause];
  function msBook(wb, dept, term, rows) {
    const ws = wb.addWorksheet(('สรุป มส ' + dept).replace(/[\\/*?:[\]]/g, ' ').slice(0, 31)), t = { style: 'thin' }, font = (size, bold) => ({ name: 'TH Sarabun New', size, bold, charset: 222 }), [no, y] = term.split('/');
    ws.columns = [6, 30, 34, 31, 19, 10, 20, 21, 32].map((width) => ({ width }));
    [`สรุปรายชื่อนักเรียนที่คาดว่ามีเวลาเรียนไม่ครบ 80% ภาคเรียนที่ ${no} ปีการศึกษา ${y}`, 'กลุ่มสาระการเรียนรู้' + dept].forEach((v, i) => { ws.mergeCells(i + 1, 1, i + 1, 9); const c = ws.getCell(i + 1, 1); c.value = v; c.font = font(19, true); c.alignment = { horizontal: 'center', vertical: 'middle' }; ws.getRow(i + 1).height = 32; });
    [MSH, ...rows.map(msLine)].forEach((l, i) => { const r = ws.getRow(i + 3); if (!i) r.height = 39; l.forEach((v, k) => { const c = r.getCell(k + 1); c.value = v; c.font = font(i || [0, 1, 2, 3, 8].includes(k) ? 16 : 14, !i); c.border = { top: t, left: t, bottom: t, right: t }; c.alignment = { vertical: 'middle', wrapText: true, horizontal: i && [1, 2, 3, 8].includes(k) ? 'left' : 'center' }; }); });   // no height for the students' rows: Excel fits them to the longest cell
    Object.assign(ws.pageSetup, { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:3', margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } });
  }
  async function msPage(dept, head) {
    const M = await Store.rpc('fu_ms', { p_round: H.round, p_dept: dept }), rows = msRows(M.reports), term = rnd().term, n = new Set(rows.map((x) => x.id)).size;
    out('group', `${head}${card(`<div class="lp-head"><h3 style="margin:0">แบบฟอร์มสรุป มส. · ${esc(dept)}</h3><span class="badge b-neutral">เห็นเฉพาะครูวัดผลกลุ่มสาระ</span></div>
        <div class="muted small">รายชื่อนักเรียนที่คาดว่ามีเวลาเรียนไม่ครบ 80% · จากรายงานเวลาเรียนที่ตรวจผ่านแล้ว ${M.reports.length} ฉบับ</div>
        <div style="margin-top:8px">นักเรียน <b>${n}</b> คน (${rows.length} รายการ)</div>
        <div class="fu-acts"><button class="btn green" id="ms-x" ${rows.length ? '' : 'disabled'}>${icon('file-spreadsheet', 'i16')}ดาวน์โหลดแบบฟอร์มสรุป มส. (Excel)</button><a class="btn blue" href="files/followup/memo-ms-2-2569.docx" download="บันทึกข้อความสรุปรายงาน มส 2-69.docx">${icon('file-text', 'i16')}บันทึกข้อความสรุปรายงาน มส. (Word)</a></div>
        <div class="muted small">บันทึกข้อความเป็นแบบของภาคเรียนที่ 2/2569 · เติมกลุ่มสาระ${esc(dept)} และจำนวน ${n} คน · ขาดเรียนเกินเกณฑ์ = คาบที่ขาดเกิน 20% ของคาบที่สอนถึงวันติดตาม</div>`, 'style="margin-top:12px"')}
      ${M.wait ? `<div class="notice warn" style="margin:12px 0">${icon('triangle-alert', 'i16')}<div>ยังมีรายงานเวลาเรียนรอตรวจ ${M.wait} ฉบับ ยังไม่รวมในรายชื่อนี้ · <a href="#/fu?${esc(String(new URLSearchParams({ tab: 'status', r: H.round, dept, s: 'check' })))}">ไปตรวจ</a></div></div>` : ''}
      ${card(rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr>${MSH.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map((x, i) => `<tr>${msLine(x, i).map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : UI.empty(M.reports.length ? 'ไม่มีนักเรียนที่คาดว่าเวลาเรียนไม่ครบ 80%' : 'ยังไม่มีรายงานเวลาเรียนที่ตรวจผ่าน', 'inbox'), 'style="margin-top:12px"')}`);
    bindRound();
    $('#ms-x').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { const X = await GB.loadExcel(), wb = new X.Workbook(); msBook(wb, dept, term, rows); GB.saveBook(wb, `แบบฟอร์มสรุป มส_${dept}_${term.replace('/', '-')}.xlsx`, await wb.xlsx.writeBuffer()); } catch (x) { err(x); } finally { b.disabled = false; }
    });
  }
  async function group(q) {
    const S = await Store.rpc('fu_status', { p_round: H.round }), depts = admin() || Store.isExec() ? [...new Set(S.people.map((p) => p.dept).filter(Boolean))] : H.heads;
    const dept = depts.includes(q.get('dept')) ? q.get('dept') : depts.includes(H.dept) ? H.dept : depts[0], kind = q.get('k') === 'time' ? 'time' : 'score';
    if (!dept) return out('group', card(UI.empty('ยังไม่มีกลุ่มสาระที่ดูแล', 'users')));
    const ms = S.staff.some((x) => x.dept === dept && x.id === Store.profile.id), gurl = (k, d = dept) => '#/fu?' + new URLSearchParams({ tab: 'group', r: H.round, dept: d, k });
    const top = `<div class="toolbar">${roundSel('group')}${depts.length > 1 ? `<div class="field"><label>กลุ่มสาระ</label><select class="input" id="fu-gd">${depts.map((x) => `<option ${x === dept ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>` : ''}</div>
      <div class="tabs" style="flex-wrap:wrap">${[...Object.keys(KIND).map((k) => [k, KIND[k]]), ...(ms ? [['ms', 'สรุป มส.']] : [])].map(([k, n]) => `<a href="${esc(gurl(k))}" class="${k === (ms && q.get('k') === 'ms' ? 'ms' : kind) ? 'on' : ''}">${n}</a>`).join('')}</div>`;
    if (ms && q.get('k') === 'ms') { await msPage(dept, top); if ($('#fu-gd')) $('#fu-gd').addEventListener('change', (e) => App.go(gurl('ms', e.target.value))); return; }
    const [G, hist] = await Promise.all([Store.rpc('fu_group', { p_round: H.round, p_dept: dept }), Store.rpc('fu_history', { p_dept: dept })]), mine = G.reports.filter((r) => r.kind === kind), l = flat(mine), passed = mine.filter((r) => r.status === 'passed');
    const other = new Set(flat(G.reports.filter((r) => r.kind !== kind)).map((x) => x.w.student_id)), both = new Set(l.map((x) => x.w.student_id).filter((x) => other.has(x))).size;
    const g = G.groups.find((x) => x.kind === kind) || { status: 'open' }, can = admin() || H.heads.includes(dept), wait = mine.length - passed.length;
    const late = S.people.filter((p) => p.dept === dept && p.rooms.length).map((p) => ({ p, m: missingOf(p, S.reports, kind) })).filter((x) => x.m.length);
    const stat = (t, v, tone, ic) => `<div class="stat card"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${t}</div><div class="val">${v}</div></div>`, url = (o) => '#/fu?' + new URLSearchParams({ tab: 'group', r: H.round, dept, k: kind, ...o });
    out('group', `${top}
      ${card(`<div class="lp-head"><h3 style="margin:0">${esc(dept)}</h3>${GS[g.status] ? `<span class="badge ${GS[g.status][0]}">${GS[g.status][1]}</span>` : '<span class="badge b-neutral">ยังไม่ส่งงานวัดผล</span>'}</div>
        ${g.sent_at ? `<div class="muted small">ส่งโดย ${esc(g.sent_name || '')} · ${fmtDate(g.sent_at, true)}${g.comment ? ' · ' + esc(g.comment) : ''}</div>` : ''}${g.received_at ? `<div class="muted small">งานวัดผลรับโดย ${esc(g.received_name || '')} · ${fmtDate(g.received_at, true)}</div>` : ''}${g.status === 'returned' ? `<div class="notice danger" style="margin-top:8px">${icon('undo-2', 'i16')}<div>${esc(g.note || '')}</div></div>` : ''}
        <div class="fu-acts">${passed.length ? `<button class="btn primary" id="fu-gm">${icon('file-text', 'i16')}บันทึกข้อความสรุปกลุ่ม</button><button class="btn blue" id="fu-tm">${icon('files', 'i16')}รวมบันทึกข้อความครู</button>` : ''}${mine.length ? `<button class="btn green" id="fu-gx">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button>` : ''}
          ${can && (g.status === 'open' || g.status === 'returned') && mine.length ? `<button class="btn accent" id="fu-gs">${icon('send', 'i16')}ยืนยันส่งงานวัดผล</button>` : ''}${can && g.status === 'sent' ? `<button class="btn secondary" id="fu-gr">${icon('undo-2', 'i16')}ดึงรายงานกลุ่มกลับ</button>` : ''}${officeBtns(dept, kind, g)}</div>`, 'style="margin-top:12px"')}
      <div class="cards-row" style="margin-top:12px">${stat('ตรวจผ่านแล้ว', `${passed.length}<small> / ${mine.length} ฉบับ</small>`, 'green', 'circle-check')}${stat('นักเรียน (ไม่นับซ้ำ)', uniq(l), 'amber', 'users')}${stat('รายการ (นับซ้ำทุกวิชา)', l.length, '', 'list')}${stat('มีปัญหาทั้งคะแนนและเวลาเรียน', both, 'red', 'triangle-alert')}</div>
      ${wait ? `<div class="notice warn" style="margin-bottom:12px">${icon('triangle-alert', 'i16')}<div>ตัวเลขนี้รวมรายงานที่ยังรอตรวจ ${wait} ฉบับ · <a href="#/fu?${esc(String(new URLSearchParams({ tab: 'status', r: H.round, dept, s: 'check' })))}">ไปตรวจ</a></div></div>` : ''}
      ${l.length ? `<div class="fu-two">${sides(l).map(([t, v]) => card(`<h4 style="margin:0 0 8px">จำแนกตาม${t}</h4><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t}</th><th>คน</th><th>รายการ</th><th>${COLS[kind][0]}</th>${COLS[kind][1] ? `<th>${COLS[kind][1]}</th>` : ''}</tr></thead><tbody>${v.map((x) => `<tr><td>${esc(x.name)}</td><td><b>${x.u}</b></td><td>${x.n}</td><td>${x.a}</td>${COLS[kind][1] ? `<td>${x.b}</td>` : ''}</tr>`).join('')}</tbody></table></div>`)).join('')}</div>` : card(UI.empty(mine.length ? 'รายงานที่ส่งมา ไม่มีนักเรียนที่ต้องติดตาม' : 'ยังไม่มีครูส่งรายงาน', 'inbox'))}
      ${late.length ? `<details class="card" style="margin-top:12px"><summary class="card-body" style="cursor:pointer"><b>ครูที่ยังส่งไม่ครบ ${late.length} คน</b></summary><div class="card-body">${late.map((x) => `<div style="margin-bottom:6px">${esc(x.p.name)} <span class="muted small">${x.m[0] === '?' ? 'ยังไม่ส่งเลย' : 'ขาด ' + esc(x.m.map((c) => (H.courses.find((y) => y.id === c) || {}).code || '').join(', '))}</span></div>`).join('')}</div></details>` : ''}
      ${histCard(hist, (r) => url({ r }))}`);
    bindRound(); bindOffice([g], () => group(q));
    if ($('#fu-gd')) $('#fu-gd').addEventListener('change', (e) => App.go(url({ dept: e.target.value })));
    const file = (kind === 'score' ? 'คะแนน' : 'เวลาเรียน') + '_' + dept;
    if ($('#fu-gm')) $('#fu-gm').addEventListener('click', () => SUB.printSheet(groupMemo(passed, rnd(), dept, G.head, late.length, g.comment), 'สรุปติดตาม' + file));
    if ($('#fu-tm')) $('#fu-tm').addEventListener('click', () => { const by = new Map(); passed.forEach((r) => by.set(r.user, [...(by.get(r.user) || []), r])); SUB.printSheet([...by.values()].map((x) => memo(x, rnd())).join(''), 'รวมบันทึกข้อความ' + file); });
    if ($('#fu-gx')) $('#fu-gx').addEventListener('click', async () => {
      try {
        const X = await UI.loadXlsx(), wb = X.utils.book_new(), add = (rows, n) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), n);
        add(l.map(xlRow), 'รายชื่อ');
        sides(l).forEach(([t, v]) => add(v.map((x) => ({ [t]: x.name, 'คน (ไม่ซ้ำ)': x.u, 'รายการ (นับซ้ำ)': x.n, [COLS[kind][0]]: x.a, ...(COLS[kind][1] ? { [COLS[kind][1]]: x.b } : {}) })), t));
        add(mine.map((r) => ({ 'ครูผู้สอน': r.name, 'รหัสวิชา': r.code, 'รายวิชา': r.course, 'ห้อง': roomsText(r.rooms), 'จำนวนนักเรียน': r.rows.length, 'สถานะ': ST[r.status][1] })), 'รายงานที่ส่ง');
        X.writeFile(wb, 'ติดตาม' + file + '.xlsx');
      } catch (e) { err(e); }
    });
    const act = (a, c) => Store.rpc('fu_group_action', { p_round: H.round, p_dept: dept, p_kind: kind, p_action: a, p_comment: c || null });
    if ($('#fu-gs')) $('#fu-gs').addEventListener('click', () => {
      if (wait) return UI.toast(`ยังมีรายงานรอตรวจ ${wait} ฉบับ ตรวจให้ครบก่อน`, 'warn');
      UI.dialog({ title: 'ยืนยันส่งงานวัดผล', submitLabel: 'ส่งรายงานกลุ่ม', body: `<div>${esc(dept)} · ${KIND[kind]} · ${passed.length} ฉบับ · นักเรียน ${uniq(l)} คน</div>${late.length ? `<div class="notice warn" style="margin-top:8px">${icon('triangle-alert', 'i16')}<div>ยังมีครูส่งไม่ครบ ${late.length} คน ส่งแล้วครูจะส่งเพิ่มไม่ได้จนกว่าจะดึงรายงานกลุ่มกลับ</div></div>` : ''}<div class="field" style="margin-top:10px"><label for="fu-gc">สรุป / ความเห็นของกลุ่มสาระ (ไม่บังคับ จะอยู่ในบันทึกข้อความ)</label><textarea class="input" id="fu-gc" name="c" rows="4" maxlength="1000">${esc(g.comment || '')}</textarea></div>`,
        onSubmit: async (v) => { await act('submit', v.c); UI.toast('ส่งงานวัดผลแล้ว', 'success'); group(q); } });
    });
    if ($('#fu-gr')) $('#fu-gr').addEventListener('click', async () => { if (!(await UI.confirm('ดึงรายงานกลุ่มกลับมาแก้? แก้เสร็จต้องกดส่งใหม่', { title: dept, ok: 'ดึงกลับ' }))) return; try { await act('recall'); UI.toast('ดึงกลับแล้ว', 'success'); group(q); } catch (e) { err(e); } });
  }

  // one line of the detail sheet in Excel (one student in one subject)
  function xlRow({ r, w }) {
    const o = { 'เลขประจำตัว': w.student_id, 'ชื่อ-นามสกุล': w.name, 'ชั้น/ห้อง': `ม.${w.grade}/${w.room}`, 'เลขที่': w.no, 'กลุ่มสาระ': r.dept, 'รหัสวิชา': r.code, 'รายวิชา': r.course, 'ครูผู้สอน': r.name, 'สถานะรายงาน': ST[r.status][1] };
    if (r.kind === 'time') { const t = timeOf(w.absent, r.done_periods, r.total_periods); Object.assign(o, { 'คาบถึงวันติดตาม': r.done_periods, 'เข้าเรียน': t && t.came, 'ขาดเรียน': w.absent, 'ร้อยละ': t && t.pct, 'ผล': risk(t) }); }
    else if (r.score_type === 'pass') o['ผล'] = passTxt(w.mid);
    else if (r.score_type === 'post') Object.assign(o, { 'หลังกลางภาค': w.mid, 'เกณฑ์หลังกลางภาค': r.mid_min, 'หลังกลางภาคขาดอีก': lack(r.mid_min, w.mid) });
    else Object.assign(o, { 'ก่อนเรียน': w.pre, 'เกณฑ์ก่อนเรียน': r.pre_min, 'ก่อนเรียนขาดอีก': lack(r.pre_min, w.pre), 'กลางภาค': w.mid, 'เกณฑ์กลางภาค': r.mid_min, 'กลางภาคขาดอีก': lack(r.mid_min, w.mid) });
    return { ...o, 'สาเหตุ': w.cause, 'แนวทางแก้ไข': w.fix };
  }
  // งานวัดผล: receive a group report or send it back (in the group tab and the school tab)
  const officeBtns = (dept, kind, g) => (!admin() || !['sent', 'received'].includes(g.status) ? '' : (g.status === 'sent' ? `<button class="btn green" data-recv="${esc(dept)}" data-k="${kind}">${icon('circle-check', 'i16')}รับรายงาน</button>` : '')
    + `<button class="btn secondary" data-give="${esc(dept)}" data-k="${kind}">${icon('undo-2', 'i16')}ส่งกลับ</button>`);
  function bindOffice(groups, reload) {
    const act = (b, a, c) => { const d = b.dataset.recv || b.dataset.give, k = b.dataset.k; return Store.rpc('fu_group_action', { p_round: H.round, p_dept: d, p_kind: k, p_action: a, p_comment: c || null, p_seen: groups.find((g) => g.dept === d && g.kind === k).updated_at }); };
    $$('[data-recv]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await UI.confirm(`รับรายงาน${KIND[b.dataset.k]} ของกลุ่มสาระ${b.dataset.recv}?`, { title: 'รับรายงานกลุ่มสาระ', ok: 'รับรายงาน' }))) return;
      try { await act(b, 'receive'); UI.toast('รับรายงานแล้ว', 'success'); Store.loadEv(); reload(); } catch (e) { err(e); }
    }));
    $$('[data-give]').forEach((b) => b.addEventListener('click', () => UI.dialog({ title: 'ส่งรายงานกลุ่มกลับให้แก้', submitLabel: 'ส่งกลับ', body: `<div>${esc(b.dataset.give)} · ${KIND[b.dataset.k]}</div><div class="field" style="margin-top:10px"><label for="fu-gn">เหตุผล / สิ่งที่ต้องแก้</label><textarea class="input" id="fu-gn" name="n" rows="4" maxlength="1000" required></textarea><div class="help">หัวหน้ากลุ่มสาระและวัดผลกลุ่มสาระจะได้แจ้งเตือน แก้แล้วส่งมาใหม่ได้</div></div>`,
      onSubmit: async (v) => { await act(b, 'return', v.n); UI.toast('ส่งกลับแล้ว', 'success'); Store.loadEv(); reload(); } })));
  }
  const histCard = (l, link) => card(`<h4 style="margin:0 0 8px">เปรียบเทียบย้อนหลังทุกรอบ</h4><div class="muted small" style="margin-bottom:8px">จำนวนนักเรียนไม่นับซ้ำ · กดชื่อรอบเพื่อเปิดดูรอบนั้น</div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>รอบ</th><th>รายงาน</th><th>ด้านคะแนน</th><th>ด้านเวลาเรียน</th><th>ทั้งสองด้าน</th><th>รวม</th><th>งานวัดผลรับแล้ว</th></tr></thead><tbody>${l.map((r) => `<tr><td>${r.id === H.round ? `<b>${esc(roundName(r))}</b>` : `<a href="${esc(link(r.id))}">${esc(roundName(r))}</a>`}</td><td>${r.reports}</td><td>${r.score}</td><td>${r.time}</td><td>${r.both}</td><td><b>${r.any}</b></td><td>${r.received}</td></tr>`).join('')}</tbody></table></div>`, 'style="margin-top:12px"');

  /* ---------- สรุปทั้งโรงเรียน ---------- */
  const RISK = { any: 'กลุ่มเสี่ยงทั้งหมด', score: 'เสี่ยงด้านคะแนน', time: 'เสี่ยงด้านเวลาเรียน', both: 'เสี่ยงทั้งสองด้าน' }, NODEPT = 'ไม่ระบุกลุ่มสาระ', SHOW = 300;
  const cutsOf = (l) => [['กลุ่มสาระ', by(l, (x) => x.r.dept || NODEPT)], ['ระดับชั้น', by(l, gradeOf).sort((a, b) => a.name.localeCompare(b.name))], ['ห้องเรียน', by(l, roomOf).sort((a, b) => byRoom(a.name, b.name)).map((x) => ({ ...x, name: 'ม.' + x.name }))], ['รายวิชา', by(l, (x) => x.r.code + ' ' + x.r.course).sort((a, b) => b.any - a.any)]];
  const subj = (l) => [...new Set(l.map((x) => x.r.code || x.r.course))].join(', ') || '—';
  async function school(q) {
    const [A, S, hist] = await Promise.all([Store.rpc('fu_school', { p_round: H.round }), Store.rpc('fu_status', { p_round: H.round }), Store.rpc('fu_history', { p_dept: null })]);
    const gr = (d, k) => A.groups.find((g) => g.dept === d && g.kind === k) || { status: 'open' }, only = q.get('src') === 'received', dept = q.get('dept') || '', grade = q.get('g') || '', rk = RISK[q.get('risk')] ? q.get('risk') : 'any';
    const depts = [...new Set([...S.people.map((p) => p.dept), ...A.reports.map((r) => r.dept)].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const reps = A.reports.filter((r) => (!only || gr(r.dept, r.kind).status === 'received') && (!dept || r.dept === dept)), l = flat(reps).filter((x) => !grade || x.w.grade === Number(grade)), c = counts(l), ppl = people(l, rk);
    const url = (o) => '#/fu?' + new URLSearchParams(Object.entries({ tab: 'school', r: H.round, src: only ? 'received' : '', dept, g: grade, risk: rk === 'any' ? '' : rk, ...o }).filter(([, v]) => v));
    const sel = (id, label, v, opts) => `<div class="field"><label for="${id}">${label}</label><select class="input" id="${id}">${opts.map(([x, t]) => `<option value="${esc(x)}" ${x === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
    const stat = (k, v, n, tone, ic) => `<a class="stat card link${rk === k ? ' on' : ''}" href="${esc(url({ risk: k, go: 1 }))}"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${RISK[k]}</div><div class="val">${v}<small> คน${n == null ? '' : ` · ${n} รายการ`}</small></div></a>`;
    const cell = (d, k) => { const g = gr(d, k), all = A.reports.filter((r) => r.dept === d && r.kind === k); return `<td data-l="${k === 'score' ? 'คะแนน' : 'เวลาเรียน'}"><span class="badge ${GS[g.status] ? GS[g.status][0] : 'b-neutral'}">${GS[g.status] ? GS[g.status][1] : 'ยังไม่ส่ง'}</span><div class="muted small">ตรวจผ่าน ${all.filter((r) => r.status === 'passed').length} / ${all.length} ฉบับ</div><div class="fu-acts" style="margin-top:6px">${all.length ? `<a class="btn secondary" href="#/fu?${esc(String(new URLSearchParams({ tab: 'group', r: H.round, dept: d, k })))}">เปิดดู</a>` : ''}${officeBtns(d, k, g)}</div></td>`; };
    const got = depts.reduce((n, d) => n + ['score', 'time'].filter((k) => gr(d, k).status === 'received').length, 0), scope = [dept && 'กลุ่มสาระ' + dept, grade && 'ม.' + grade, only ? 'เฉพาะรายงานที่งานวัดผลรับแล้ว' : 'ทุกรายงานที่ครูส่งแล้ว'].filter(Boolean).join(' · ');
    out('school', `<div class="toolbar">${roundSel('school')}${sel('fu-sd', 'กลุ่มสาระ', dept, [['', 'ทุกกลุ่มสาระ'], ...depts.map((d) => [d, d])])}${sel('fu-sg', 'ระดับชั้น', grade, [['', 'ทุกระดับ'], ...[1, 2, 3, 4, 5, 6].map((n) => [String(n), 'ม.' + n])])}${sel('fu-ss', 'นับจาก', only ? 'received' : '', [['', 'ทุกรายงานที่ครูส่งแล้ว'], ['received', 'เฉพาะที่งานวัดผลรับแล้ว']])}</div>
      <div class="fu-acts" style="margin-bottom:12px"><button class="btn primary" id="fu-sm">${icon('file-text', 'i16')}บันทึกข้อความสรุปโรงเรียน</button><button class="btn blue" id="fu-sl">${icon('list', 'i16')}พิมพ์รายชื่อ${RISK[rk]}</button><button class="btn green" id="fu-sx">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button></div>
      <div class="cards-row">${stat('any', c.any, c.n, 'amber', 'users')}${stat('score', c.score, c.sn, '', 'award')}${stat('time', c.time, c.tn, '', 'clock')}${stat('both', c.both, null, 'red', 'triangle-alert')}</div>
      <div class="muted small" style="margin:-2px 0 12px">คน = นับนักเรียน 1 คนครั้งเดียว · รายการ = นับซ้ำทุกวิชาที่ถูกรายงาน · ${esc(scope)}</div>
      ${card(`<div class="lp-head"><h4 style="margin:0">การรับรายงานของกลุ่มสาระ</h4><span class="badge b-neutral">รับแล้ว ${got} / ${depts.length * 2}</span></div><div class="tbl-wrap" style="margin-top:8px"><table class="tbl fu-of" data-no-page><thead><tr><th>กลุ่มสาระ</th><th>คะแนน</th><th>เวลาเรียน</th></tr></thead><tbody>${depts.map((d) => `<tr><td>${esc(d)}</td>${cell(d, 'score')}${cell(d, 'time')}</tr>`).join('')}</tbody></table></div>`)}
      ${l.length ? `<div class="fu-two">${cutsOf(l).map(([t, v]) => card(`<h4 style="margin:0 0 8px">จำแนกตาม${t}</h4><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t}</th><th>คะแนน</th><th>เวลาเรียน</th><th>ทั้งสองด้าน</th><th>รวม (คน)</th><th>รายการ</th></tr></thead><tbody>${v.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.score}</td><td>${x.time}</td><td>${x.both}</td><td><b>${x.any}</b></td><td>${x.n}</td></tr>`).join('')}</tbody></table></div>`)).join('')}</div>` : ''}
      <div id="fu-risk">${card(`<div class="lp-head"><h4 style="margin:0">${RISK[rk]} (${ppl.length} คน)</h4></div>${ppl.length ? `<div class="field" style="margin:10px 0;max-width:320px"><label for="fu-rq">ค้นหาชื่อ เลขประจำตัว หรือห้อง</label><input class="input" id="fu-rq" type="search"></div><div id="fu-rl"></div>` : UI.empty(reps.length ? 'ไม่มีนักเรียนในกลุ่มนี้' : 'ยังไม่มีรายงานในเงื่อนไขที่เลือก', 'inbox')}`, 'style="margin-top:12px"')}</div>
      ${histCard(hist, (r) => url({ r }))}`);
    bindRound(); bindOffice(A.groups, () => school(q));
    if (q.get('go')) { q.delete('go'); $('#fu-risk').scrollIntoView({ block: 'start' }); }   // a card opens its list of names
    [['#fu-sd', 'dept'], ['#fu-sg', 'g'], ['#fu-ss', 'src']].forEach(([s, k]) => $(s).addEventListener('change', (e) => App.go(url({ [k]: e.target.value }))));
    if (ppl.length) {
      const draw = () => {
        const t = $('#fu-rq').value.trim().toLowerCase().replace(/^ม\./, ''), hit = ppl.filter((p) => !t || `${p.w.student_id} ${p.w.name} ${p.w.grade}/${p.w.room}`.toLowerCase().includes(t));
        $('#fu-rl').innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>เลขประจำตัว</th><th>ชื่อ-นามสกุล</th><th>ชั้น/ห้อง</th><th>เลขที่</th><th>วิชาที่คะแนนไม่ถึง</th><th>วิชาที่เวลาเรียนไม่พอ</th></tr></thead><tbody>${hit.slice(0, SHOW).map((p) => `<tr><td>${esc(p.w.student_id)}</td><td>${esc(p.w.name)}</td><td>ม.${p.w.grade}/${p.w.room}</td><td>${p.w.no ?? '—'}</td><td>${esc(subj(p.score))}</td><td>${esc(subj(p.time))}</td></tr>`).join('') || `<tr><td colspan="6">ไม่พบ</td></tr>`}</tbody></table></div>${hit.length > SHOW ? `<div class="muted small" style="margin-top:6px">แสดง ${SHOW} คนแรกจาก ${hit.length} คน ใช้ช่องค้นหาหรือตัวกรอง · การพิมพ์และ Excel ออกครบทุกคน</div>` : ''}`;
        UI.paginate($('#fu-rl'));
      };
      $('#fu-rq').addEventListener('input', draw); draw();
    }
    const file = 'ติดตามทั้งโรงเรียน_' + rnd().term.replace('/', '-') + '_ครั้งที่' + rnd().no;
    $('#fu-sm').addEventListener('click', () => SUB.printSheet(schoolMemo(l, reps, rnd(), scope, { got, all: depts.length * 2 }), 'สรุป' + file));
    $('#fu-sl').addEventListener('click', () => (ppl.length ? SUB.printSheet(riskSheet(ppl, rnd(), RISK[rk], scope), RISK[rk] + '_' + file) : UI.toast('ไม่มีรายชื่อในเงื่อนไขที่เลือก', 'warn')));
    $('#fu-sx').addEventListener('click', async () => {
      try {
        const X = await UI.loadXlsx(), wb = X.utils.book_new(), add = (rows, n) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), n);
        add(ppl.map((p) => ({ 'เลขประจำตัว': p.w.student_id, 'ชื่อ-นามสกุล': p.w.name, 'ชั้น/ห้อง': `ม.${p.w.grade}/${p.w.room}`, 'เลขที่': p.w.no, 'เสี่ยงด้านคะแนน': p.score.length ? 'ใช่' : '', 'วิชาที่คะแนนไม่ถึง': p.score.length ? subj(p.score) : '', 'เสี่ยงด้านเวลาเรียน': p.time.length ? 'ใช่' : '', 'วิชาที่เวลาเรียนไม่พอ': p.time.length ? subj(p.time) : '', 'จำนวนรายการ': p.score.length + p.time.length })), RISK[rk]);
        ['score', 'time'].forEach((k) => add(l.filter((x) => x.r.kind === k).map(xlRow), k === 'score' ? 'รายละเอียดคะแนน' : 'รายละเอียดเวลาเรียน'));
        cutsOf(l).forEach(([t, v]) => add(v.map((x) => ({ [t]: x.name, 'เสี่ยงด้านคะแนน (คน)': x.score, 'เสี่ยงด้านเวลาเรียน (คน)': x.time, 'ทั้งสองด้าน (คน)': x.both, 'รวม (คน ไม่ซ้ำ)': x.any, 'รายการ (นับซ้ำ)': x.n })), t));
        add(hist.map((r) => ({ 'รอบ': roundName(r), 'รายงาน': r.reports, 'เสี่ยงด้านคะแนน (คน)': r.score, 'เสี่ยงด้านเวลาเรียน (คน)': r.time, 'ทั้งสองด้าน (คน)': r.both, 'รวม (คน ไม่ซ้ำ)': r.any })), 'ย้อนหลัง');
        X.writeFile(wb, file + '.xlsx');
      } catch (e) { err(e); }
    });
  }

  /* ---------- ตั้งค่า ---------- */
  const partSel = (id, v) => `<div class="field"><label for="${id}">คะแนนที่ติดตาม</label><select class="input" id="${id}" name="part">${[['mid', 'ก่อนเรียน และกลางภาค'], ['post', 'หลังกลางภาค']].map(([k, l]) => `<option value="${k}" ${k === (v || 'mid') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  async function settings() {
    const r = rnd(), S = await Store.rpc('fu_status', { p_round: H.round });
    const mayStaff = (d) => admin() || (H.is_head && H.heads.includes(d));
    const depts = admin() ? [...new Set(S.people.map((p) => p.dept).filter(Boolean))] : H.heads;
    out('settings', `<div class="toolbar">${roundSel('settings')}${admin() ? `<div style="align-self:flex-end"><button class="btn secondary" id="fu-new">${icon('plus', 'i16')}เพิ่มรอบใหม่</button></div>` : ''}</div>
      ${admin() ? card(`<h4 style="margin:0 0 10px">${esc(roundName(r))}</h4><form id="fu-rf"><div class="fu-row">${partSel('fu-part', r.part)}<div class="field"><label for="fu-ref">ข้อมูล ณ วันที่</label><input class="input" type="date" id="fu-ref" value="${esc(r.ref_date || '')}"></div><div class="field"><label for="fu-due">กำหนดส่งรายงาน</label><input class="input" type="date" id="fu-due" value="${esc(r.due || '')}"></div></div>
        <div class="ev-opts" style="margin:12px 0"><label class="ev-opt"><input type="checkbox" id="fu-os" ${r.open_score ? 'checked' : ''}><span>เปิดรับ การติดตามคะแนน</span></label><label class="ev-opt"><input type="checkbox" id="fu-ot" ${r.open_time ? 'checked' : ''}><span>เปิดรับ การติดตามเวลาเรียน</span></label></div>
        <button class="btn primary">${icon('save', 'i16')}บันทึก</button> <span class="muted small">การเปิดรับไม่ส่งแจ้งเตือนเอง กดแจ้งเตือนได้ที่แท็บ สถานะการส่ง</span></form>`) : ''}
      ${card(`<h4 style="margin:0 0 4px">เกณฑ์คะแนนและวัดผลกลุ่มสาระ</h4><div class="muted small" style="margin-bottom:10px">ครูในกลุ่มใช้ค่าที่ตั้งนี้ทันที ไม่ต้องกรอกเอง · คะแนนเต็ม 4 ช่วงรวมกันต้องได้ 100 (ใช้ตัดเกรดในสมุดคะแนน) · เว้นว่างทั้งคะแนนเต็มและเกณฑ์ = ไม่ติดตามรายการนั้น · เว้นว่างทั้งแถว = ครูกรอกเอง · ครูวัดผลช่วยหัวหน้ากลุ่มตั้งเกณฑ์และตรวจรายงาน</div>
        <form id="fu-crs"><table class="fu-g"><thead><tr><th rowspan="2">กลุ่มสาระ</th><th colspan="2">ก่อนเรียน</th><th colspan="2">กลางภาค</th><th colspan="2">หลังกลางภาค</th><th>ปลายภาค</th><th rowspan="2">ครูวัดผลกลุ่มสาระ</th></tr><tr><th>คะแนนเต็ม</th><th>เกณฑ์ %</th><th>คะแนนเต็ม</th><th>เกณฑ์ %</th><th>คะแนนเต็ม</th><th>เกณฑ์ %</th><th>คะแนนเต็ม</th></tr></thead><tbody>${depts.map((d) => { const c = H.criteria.find((x) => x.dept === d) || {}, inp = (k, l, max) => `<td data-l="${l}"><input class="input" data-c="${k}" type="number" inputmode="decimal" min="1" max="${max}" step="0.01" value="${c[k] != null ? Number(c[k]) : ''}" aria-label="${l} ${esc(d)}"></td>`;
          return `<tr data-dept="${esc(d)}"><th scope="row">${esc(d)}</th>${inp('pre_full', 'ก่อนเรียน เต็ม', 500)}${inp('pre_pct', 'ก่อนเรียน %', 100)}${inp('mid_full', 'กลางภาค เต็ม', 500)}${inp('mid_pct', 'กลางภาค %', 100)}${inp('post_full', 'หลัง เต็ม', 500)}${inp('post_pct', 'หลัง %', 100)}${inp('final_full', 'ปลายภาค เต็ม', 500)}<td class="st"><div class="fu-dps">${S.staff.filter((x) => x.dept === d).map((x) => `<span class="fu-nm">${esc(x.name)}${mayStaff(d) ? `<button type="button" class="icon-btn" data-unstaff="${esc(x.id)}" data-d="${esc(d)}" aria-label="เอา ${esc(x.name)} ออก">${icon('x', 'i16')}</button>` : ''}</span>`).join('')}${mayStaff(d) ? `<div class="find-sel"><select class="input" data-staff="${esc(d)}" aria-label="เพิ่มวัดผลกลุ่มสาระ ${esc(d)}"><option value="">+ เพิ่มครู</option>${S.people.filter((p) => p.dept === d && !S.staff.some((x) => x.dept === d && x.id === p.id)).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>` : S.staff.some((x) => x.dept === d) ? '' : '<span class="muted small">ยังไม่ตั้ง</span>'}</div></td></tr>`; }).join('')}</tbody></table>
        <div class="fu-acts"><button class="btn primary">${icon('save', 'i16')}บันทึกเกณฑ์</button></div></form>`, 'style="margin-top:12px"')}`);
    $('#content').insertAdjacentHTML('beforeend', `${card(`<div class="lp-head"><h4 style="margin:0">รายวิชา (${H.courses.length})</h4><button class="btn secondary" id="fu-cadd">${icon('plus', 'i16')}เพิ่มวิชา</button></div><div class="field" style="margin:10px 0;max-width:320px"><label for="fu-cq">ค้นหา</label><input class="input" id="fu-cq" type="search"></div>
        <div class="tbl-wrap"><table class="tbl" id="fu-ct"><thead><tr><th>กลุ่มสาระ</th><th>กลุ่มวิชา</th><th>รหัส</th><th>ชื่อวิชา</th><th>หน่วยกิต</th><th></th></tr></thead><tbody>${cSort(H.courses).map((c) => `<tr><td>${esc(c.dept || '—')}</td><td>${esc(c.kind || '—')}</td><td>${c.code ? esc(c.code) : '<span class="badge b-warning">ยังไม่มีรหัส</span>'}</td><td>${esc(c.name)}</td><td>${Number(c.credit).toFixed(1)}</td><td><button class="icon-btn" data-cedit="${esc(c.id)}" aria-label="แก้ ${esc(c.code)}">${icon('pencil', 'i16')}</button><button class="icon-btn" data-cdel="${esc(c.id)}" aria-label="ลบ ${esc(c.code)}">${icon('trash-2', 'i16')}</button></td></tr>`).join('') || `<tr><td colspan="6">${UI.empty('ยังไม่มีรายวิชา ครูเพิ่มเองได้ตอนกรอกรายงาน', 'book-open')}</td></tr>`}</tbody></table></div>`, 'style="margin-top:12px"')}`);
    UI.refreshIcons(); UI.paginate($('#content')); bindRound();
    // percentages typed but not saved yet stay when a teacher is added or removed
    const reload = async () => { const typed = $$('#fu-crs [data-c]').map((x) => x.value); H = await Store.rpc('fu_home', { p_round: H.round }); await settings(); $$('#fu-crs [data-c]').forEach((x, i) => { x.value = typed[i] ?? x.value; }); };
    if ($('#fu-rf')) $('#fu-rf').addEventListener('submit', async (e) => { e.preventDefault(); try { await Store.rpc('fu_round_save', { p: { id: r.id, part: $('#fu-part').value, ref_date: $('#fu-ref').value, due: $('#fu-due').value, open_score: $('#fu-os').checked, open_time: $('#fu-ot').checked } }); UI.toast('บันทึกแล้ว', 'success'); reload(); } catch (x) { err(x); } });
    if ($('#fu-new')) $('#fu-new').addEventListener('click', () => UI.dialog({ title: 'เพิ่มรอบใหม่', submitLabel: 'เพิ่ม', body: `<div class="field"><label for="fu-nt">ภาคเรียน / ปีการศึกษา</label><input class="input" id="fu-nt" name="term" required pattern="[12]/25[0-9]{2}" value="${esc(r.term)}"></div><div class="field"><label for="fu-nn">ครั้งที่</label><input class="input" id="fu-nn" name="no" type="number" min="1" max="9" required value="${Math.min(9, r.no + 1)}"></div>${partSel('fu-np', 'post')}<div class="help">เกณฑ์ของทุกกลุ่มสาระจากรอบก่อนในภาคเรียนเดียวกันตามมาให้เอง</div>`,
      onSubmit: async (v) => { const n = await Store.rpc('fu_round_save', { p: { term: v.term, no: v.no, part: v.part } }); UI.toast('เพิ่มรอบแล้ว (ยังปิดรับ)', 'success'); App.go('#/fu?tab=settings&r=' + n.id); } }));
    $$('[data-staff]').forEach((s) => s.addEventListener('change', async () => { if (!s.value) return; try { await Store.rpc('fu_staff_set', { p_dept: s.dataset.staff, p_user: s.value, p_on: true }); UI.toast('เพิ่มแล้ว', 'success'); reload(); } catch (x) { err(x); } }));
    $$('[data-unstaff]').forEach((b) => b.addEventListener('click', async () => { if (!(await UI.confirm('เอาออกจากวัดผลกลุ่มสาระ?', { title: b.dataset.d, tone: 'danger', ok: 'เอาออก' }))) return; try { await Store.rpc('fu_staff_set', { p_dept: b.dataset.d, p_user: b.dataset.unstaff, p_on: false }); reload(); } catch (x) { err(x); } }));
    $('#fu-cadd').addEventListener('click', () => addCourse(null, reload));
    $$('[data-cedit]').forEach((b) => b.addEventListener('click', () => addCourse(H.courses.find((c) => c.id === b.dataset.cedit), reload)));
    $$('[data-cdel]').forEach((b) => b.addEventListener('click', async () => { const c = H.courses.find((x) => x.id === b.dataset.cdel); if (!(await UI.confirm(`ลบวิชา ${c.code} ${c.name}?`, { title: 'ลบรายวิชา', tone: 'danger', ok: 'ลบ' }))) return; try { await Store.rpc('fu_course_delete', { p_id: c.id }); UI.toast('ลบแล้ว', 'success'); reload(); } catch (x) { err(x); } }));
    $('#fu-cq').addEventListener('input', (e) => { const t = e.target.value.trim().toLowerCase(); UI.filterRows($('#fu-ct'), (tr) => !t || tr.textContent.toLowerCase().includes(t)); });
    $('#fu-crs').addEventListener('submit', async (e) => {
      e.preventDefault(); const b = $('#fu-crs .btn.primary'), l = $$('#fu-crs tbody tr').map((t) => ({ d: t.dataset.dept, v: Object.fromEntries($$('[data-c]', t).map((x) => [x.dataset.c, num(x.value)])) })).filter(({ d, v }) => { const c = H.criteria.find((x) => x.dept === d) || {}; return Object.keys(v).some((k) => v[k] !== num(c[k])); });
      if (!l.length) return UI.toast('ไม่มีอะไรเปลี่ยน', 'info');
      b.disabled = true;
      try { for (const { d, v } of l) await Store.rpc('fu_criteria_set', { p_round: r.id, p_dept: d, p_pre: v.pre_pct, p_mid: v.mid_pct, p_pre_full: v.pre_full, p_mid_full: v.mid_full, p_post_full: v.post_full, p_final_full: v.final_full, p_post: v.post_pct }); UI.toast(`บันทึกเกณฑ์แล้ว ${l.length} กลุ่มสาระ`, 'success'); } catch (x) { err(x); }
      try { H = await Store.rpc('fu_home', { p_round: H.round }); } catch (x) { err(x); } b.disabled = false;
    });
  }

  /* ---------- บันทึกข้อความ + เอกสารแนบ (general government memo until the school's own form arrives) ---------- */
  function memo(list, round) {
    const a = list[0], sc = a.kind === 'score', all = list.reduce((s, r) => s + r.rows.length, 0), ids = new Set(list.flatMap((r) => r.rows.map((w) => w.student_id))).size;
    const subj = `รายงานการติดตาม${KIND[a.kind]}ของนักเรียน ${roundName(round)}`, sg = (name, role, op = '') => `<div>${op ? `<div class="l">${op}</div>` : ''}<div class="ln">ลงชื่อ ................................................</div><div>( ${name ? esc(name) : '................................................'} )</div><div>${role}</div></div>`;
    return `<div class="svq evq fuq"><div class="mh"><img src="img/garuda.png?v=20261227d" alt=""><h2>บันทึกข้อความ</h2></div>
      <p><b>ส่วนราชการ</b> ${a.dept ? 'กลุ่มสาระการเรียนรู้' + esc(a.dept) : ''} โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p><p class="two"><span><b>ที่</b> ........................................</span><span><b>วันที่</b> ${thDate(Date.now())}</span></p><p><b>เรื่อง</b> ${esc(subj)}</p><hr>
      <p><b>เรียน</b> ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p>
      <p class="in">ตามที่งานวัดผล กลุ่มบริหารวิชาการ ได้กำหนดให้ครูผู้สอนติดตาม${KIND[a.kind]}ของนักเรียน ${esc(roundName(round))}${round.ref_date ? ` ข้อมูล ณ วันที่ ${thDate(round.ref_date)}` : ''} นั้น ข้าพเจ้า ${esc(a.name)} ครูผู้สอน${a.dept ? 'กลุ่มสาระการเรียนรู้' + esc(a.dept) : ''} ขอรายงานผลการติดตาม จำนวน ${list.length} รายวิชา ${all ? `พบนักเรียน${sc ? 'ที่มีคะแนนไม่ถึงเกณฑ์การประกันคะแนนระหว่างเรียน' : 'ที่คาดว่าจะมีเวลาเรียนไม่ครบตามเกณฑ์การมีสิทธิ์เข้าสอบปลายภาค'} จำนวน ${ids} คน${all !== ids ? ` (${all} รายการ)` : ''}` : 'ไม่พบนักเรียนที่ต้องติดตาม'} ดังนี้</p>
      <table class="c"><thead><tr><th>ที่</th><th>รหัสวิชา</th><th>รายวิชา</th><th>หน่วยกิต</th><th>ชั้น/ห้อง</th><th>จำนวนนักเรียน</th></tr></thead><tbody>${list.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.code)}</td><td class="l">${esc(r.course)}</td><td>${Number(r.credit).toFixed(1)}</td><td>${esc(roomsText(r.rooms))}</td><td>${r.none ? 'ไม่มี' : r.rows.length + ' คน'}</td></tr>`).join('')}</tbody></table>
      <p class="in">จึงเรียนมาเพื่อโปรดทราบ</p><div class="one">${sg(a.name, 'ครูผู้สอน')}</div>
      <div class="ops">${sg(a.head, 'หัวหน้ากลุ่มสาระการเรียนรู้', 'ความเห็นหัวหน้ากลุ่มสาระฯ ................................')}${sg('', 'หัวหน้างานวัดผล', 'ความเห็นงานวัดผล ............................................')}${sg('', 'รองผู้อำนวยการกลุ่มบริหารวิชาการ', 'ความเห็นรองผู้อำนวยการ ..................................')}${sg('', 'ผู้อำนวยการโรงเรียน', 'ข้อพิจารณา .....................................................')}</div>
      ${list.filter((r) => r.rows.length).map((r, i) => `<div class="att"><h3>เอกสารแนบ ${i + 1} · ${esc(r.code)} ${esc(r.course)} (${Number(r.credit).toFixed(1)} หน่วยกิต)</h3><p>${esc(roomsText(r.rooms))} · ${esc(facts(r))} · ครูผู้สอน ${esc(r.name)}</p>${table(r, 'c')}</div>`).join('')}</div>`;
  }
  function groupMemo(list, round, dept, head, late, comment) {
    const kind = list[0].kind, l = flat(list), by = tally(l, gradeOf).sort((a, b) => a.name.localeCompare(b.name)), sg = (name, role, op) => `<div>${op ? `<div class="l">${op}</div>` : ''}<div class="ln">ลงชื่อ ................................................</div><div>( ${name ? esc(name) : '................................................'} )</div><div>${role}</div></div>`;
    return `<div class="svq evq fuq"><div class="mh"><img src="img/garuda.png?v=20261227d" alt=""><h2>บันทึกข้อความ</h2></div>
      <p><b>ส่วนราชการ</b> กลุ่มสาระการเรียนรู้${esc(dept)} โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p><p class="two"><span><b>ที่</b> ........................................</span><span><b>วันที่</b> ${thDate(Date.now())}</span></p><p><b>เรื่อง</b> สรุปผลการติดตาม${KIND[kind]}ของนักเรียน ระดับกลุ่มสาระการเรียนรู้ ${esc(roundName(round))}</p><hr>
      <p><b>เรียน</b> ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p>
      <p class="in">ตามที่งานวัดผล กลุ่มบริหารวิชาการ ได้กำหนดให้ติดตาม${KIND[kind]}ของนักเรียน ${esc(roundName(round))}${round.ref_date ? ` ข้อมูล ณ วันที่ ${thDate(round.ref_date)}` : ''} นั้น กลุ่มสาระการเรียนรู้${esc(dept)} ได้รวบรวมและตรวจสอบรายงานของครูผู้สอน ${new Set(list.map((r) => r.user)).size} คน จำนวน ${list.length} รายวิชา ${l.length ? `พบนักเรียนที่ต้องติดตาม ${uniq(l)} คน (${l.length} รายการ)` : 'ไม่พบนักเรียนที่ต้องติดตาม'}${late ? ` และมีครูที่ยังส่งรายงานไม่ครบ ${late} คน` : ''} ดังนี้</p>
      <table class="c"><thead><tr><th>ที่</th><th>ครูผู้สอน</th><th>รหัสวิชา</th><th>รายวิชา</th><th>ชั้น/ห้อง</th><th>จำนวนนักเรียน</th></tr></thead><tbody>${list.map((r, i) => `<tr><td>${i + 1}</td><td class="l">${esc(r.name)}</td><td>${esc(r.code)}</td><td class="l">${esc(r.course)}</td><td>${esc(roomsText(r.rooms))}</td><td>${r.rows.length ? r.rows.length + ' คน' : 'ไม่มี'}</td></tr>`).join('')}</tbody></table>
      ${by.length ? `<table class="c"><thead><tr><th>ระดับชั้น</th><th>นักเรียน (ไม่นับซ้ำ)</th><th>รายการ (นับซ้ำ)</th><th>${COLS[kind][0]}</th>${COLS[kind][1] ? `<th>${COLS[kind][1]}</th>` : ''}</tr></thead><tbody>${by.map((x) => `<tr><td>${x.name}</td><td>${x.u}</td><td>${x.n}</td><td>${x.a}</td>${COLS[kind][1] ? `<td>${x.b}</td>` : ''}</tr>`).join('')}<tr><td><b>รวม</b></td><td><b>${uniq(l)}</b></td><td><b>${l.length}</b></td><td><b>${l.filter((x) => x.a).length}</b></td>${COLS[kind][1] ? `<td><b>${l.filter((x) => x.b).length}</b></td>` : ''}</tr></tbody></table>` : ''}
      ${comment ? `<p class="in">${esc(comment)}</p>` : ''}<p class="in">จึงเรียนมาเพื่อโปรดทราบ</p><div class="one">${sg(head, 'หัวหน้ากลุ่มสาระการเรียนรู้')}</div>
      <div class="ops">${sg('', 'หัวหน้างานวัดผล', 'ความเห็นงานวัดผล ............................................')}${sg('', 'รองผู้อำนวยการกลุ่มบริหารวิชาการ', 'ความเห็นรองผู้อำนวยการ ..................................')}${sg('', 'ผู้อำนวยการโรงเรียน', 'ข้อพิจารณา .....................................................')}</div>
      ${l.length ? `<div class="att"><h3>เอกสารแนบ รายชื่อนักเรียนที่ต้องติดตาม${KIND[kind]}</h3>${list.filter((r) => r.rows.length).map((r, i) => `<p style="margin-top:10px"><b>${i + 1}. ${esc(r.code)} ${esc(r.course)}</b> · ${esc(r.name)} · ${esc(roomsText(r.rooms))} · ${esc(facts(r))}</p>${table(r, 'c')}`).join('')}</div>` : ''}</div>`;
  }
  function schoolMemo(l, reps, round, scope, g) {
    const c = counts(l), sg = (role, op) => `<div>${op ? `<div class="l">${op}</div>` : ''}<div class="ln">ลงชื่อ ................................................</div><div>( ................................................ )</div><div>${role}</div></div>`;
    const tb = (t, v) => `<table class="c"><thead><tr><th>${t}</th><th>เสี่ยงด้านคะแนน</th><th>เสี่ยงด้านเวลาเรียน</th><th>ทั้งสองด้าน</th><th>รวม (ไม่นับซ้ำ)</th><th>รายการ (นับซ้ำ)</th></tr></thead><tbody>${v.map((x) => `<tr><td class="l">${esc(x.name)}</td><td>${x.score}</td><td>${x.time}</td><td>${x.both}</td><td>${x.any}</td><td>${x.n}</td></tr>`).join('')}<tr><td><b>ทั้งหมด (ไม่นับซ้ำ)</b></td><td><b>${c.score}</b></td><td><b>${c.time}</b></td><td><b>${c.both}</b></td><td><b>${c.any}</b></td><td><b>${c.n}</b></td></tr></tbody></table>`;
    return `<div class="svq evq fuq"><div class="mh"><img src="img/garuda.png?v=20261227d" alt=""><h2>บันทึกข้อความ</h2></div>
      <p><b>ส่วนราชการ</b> งานวัดผล กลุ่มบริหารวิชาการ โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p><p class="two"><span><b>ที่</b> ........................................</span><span><b>วันที่</b> ${thDate(Date.now())}</span></p><p><b>เรื่อง</b> สรุปผลการติดตามคะแนนและเวลาเรียนของนักเรียน ${esc(roundName(round))}</p><hr>
      <p><b>เรียน</b> ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p>
      <p class="in">ตามที่งานวัดผลได้ติดตามคะแนนระหว่างเรียนและเวลาเรียนของนักเรียน ${esc(roundName(round))}${round.ref_date ? ` ข้อมูล ณ วันที่ ${thDate(round.ref_date)}` : ''} (${esc(scope)}) จากรายงานของครูผู้สอน ${new Set(reps.map((r) => r.user)).size} คน จำนวน ${reps.length} ฉบับ งานวัดผลรับรายงานกลุ่มสาระแล้ว ${g.got} จาก ${g.all} รายการ ${c.any ? `พบนักเรียนกลุ่มเสี่ยง ${c.any} คน เป็นด้านคะแนน ${c.score} คน ด้านเวลาเรียน ${c.time} คน และทั้งสองด้าน ${c.both} คน` : 'ไม่พบนักเรียนกลุ่มเสี่ยง'} ดังนี้</p>
      ${c.any ? tb('กลุ่มสาระการเรียนรู้', by(l, (x) => x.r.dept || NODEPT)) + tb('ระดับชั้น', by(l, gradeOf).sort((a, b) => a.name.localeCompare(b.name))) + '<p class="small">นักเรียน 1 คนอาจอยู่ในหลายกลุ่มสาระ ผลรวมแต่ละแถวจึงอาจมากกว่ายอดทั้งหมด</p>' : ''}
      <p class="in">จึงเรียนมาเพื่อโปรดทราบ</p><div class="one">${sg('หัวหน้างานวัดผล')}</div><div class="ops">${sg('รองผู้อำนวยการกลุ่มบริหารวิชาการ', 'ความเห็นรองผู้อำนวยการ ..................................')}${sg('ผู้อำนวยการโรงเรียน', 'ข้อพิจารณา .....................................................')}</div></div>`;
  }
  // names of the students at risk, one sheet per grade (a page = one grade, so a long list stays sharp in the PDF)
  function riskSheet(ppl, round, title, scope) {
    return [...new Set(ppl.map((p) => p.w.grade))].map((g) => { const v = ppl.filter((p) => p.w.grade === g);
      return `<div class="svq evq fuq"><h2 style="text-align:center;font-size:18px">รายชื่อนักเรียน${title} ชั้นมัธยมศึกษาปีที่ ${g}</h2><p style="text-align:center">${esc(roundName(round))} · ${esc(scope)} · ${v.length} คน</p>
        <table class="c"><thead><tr><th>ที่</th><th>เลขประจำตัว</th><th>ชื่อ-นามสกุล</th><th>ชั้น/ห้อง</th><th>เลขที่</th><th>วิชาที่คะแนนไม่ถึง</th><th>วิชาที่เวลาเรียนไม่พอ</th></tr></thead><tbody>${v.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.w.student_id)}</td><td class="l">${esc(p.w.name)}</td><td>ม.${p.w.grade}/${p.w.room}</td><td>${p.w.no ?? '—'}</td><td class="l">${esc(subj(p.score))}</td><td class="l">${esc(subj(p.time))}</td></tr>`).join('')}</tbody></table></div>`; }).join('');
  }
  window.FU = { page, _test: { pctAbsent, headCells, cells, msRows, msBook, applyScores, undoFill, parseFile, typeOf, parsePaste, below, counts, by, people, schoolMemo, riskSheet, flat, uniq, tally, missingOf, groupMemo, minOf, lack, timeOf, risk, parseRooms, badRooms, byRoom, memo } };
})();
