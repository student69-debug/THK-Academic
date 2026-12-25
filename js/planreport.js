/* TK Follow Up, tab ประกอบรายงานแผน (owner, 25 Dec 2026): three tables of one subject for the teacher's lesson-plan report:
   grades per room (people, %, mean, S.D.), E1/E2, and the ten highest scores. Everything is counted from the score book (js/gradebook.js); nothing is stored. */
(function () {
  const { esc, icon } = UI, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const GR = [4, 3.5, 3, 2.5, 2, 1.5, 1, 0], f2 = (x) => (x == null ? '—' : x.toFixed(2)), XB = '<span class="xb">x̄</span>';

  /* ---------- counting (tests) ---------- */
  // one line: counts and % per grade. Zeros after the lowest grade given stay blank, like the school's table
  function line(res) {
    const g = res.filter((p) => typeof p.grade === 'number'), n = g.length, c = GR.map((x) => g.filter((p) => p.grade === x).length), last = c.reduce((a, x, i) => (x ? i : a), -1), m = n ? g.reduce((a, p) => a + p.grade, 0) / n : null;
    return { n, c: c.map((x, i) => (i > last ? null : x)), p: c.map((x, i) => (i > last || !n ? null : x * 100 / n)), avg: m, sd: n > 1 ? Math.sqrt(g.reduce((a, p) => a + (p.grade - m) ** 2, 0) / (n - 1)) : null, no: res.filter((p) => typeof p.grade === 'string').length };
  }
  function build(b) {
    // GB.stats puts the result into p.grade, over the class level: keep the class first
    const s = GB.stats(b.students.map((p) => ({ ...p, at: p.grade + '/' + p.room })), b.full), rooms = [...b.rooms].sort((x, y) => x.split('/')[0] - y.split('/')[0] || x.split('/')[1] - y.split('/')[1]).map((r) => ({ room: r, ...line(s.res.filter((p) => p.at === r)) })), all = line(s.res), top34 = all.c.slice(0, 3).reduce((a, x) => a + (x || 0), 0);
    // E1 / E2: only students whose scores are complete, so both lines have the same n as the grades
    const done = GB.stats(s.res.filter((p) => typeof p.grade === 'number'), b.full), part = (k) => ({ n: done.col[k].n, full: done.F[k] || 0, avg: done.col[k].avg, sd: done.col[k].sd, pct: done.col[k].pct }), e1 = part('kept'), e2 = part('final');
    const rank = done.res.filter((p) => p.total != null).sort((x, y) => y.total - x.total || b.rooms.indexOf(x.at) - b.rooms.indexOf(y.at) || (x.no ?? 999) - (y.no ?? 999)), best = rank.slice(0, 10).map((p, i) => ({ i: i + 1, id: p.id, name: p.name, room: p.at, total: p.total }));
    return { rooms, all, top34, e1, e2, best, tie: best.length === 10 ? rank.slice(10).filter((p) => p.total === best[9].total).length : 0, wait: s.wait, total: s.all };
  }

  /* ---------- the three tables: page, A4 and Word use the same html ---------- */
  function tables(d) {
    const cells = (l, f) => l.map((x) => `<td>${x == null ? '' : f(x)}</td>`).join(''), rowsOf = (name, x, cls) => `<tr class="${cls}"><td>${name}</td>${cells(x.c, String)}<td>${x.n}</td><td rowspan="2">${f2(x.avg)}</td><td rowspan="2">${f2(x.sd)}</td><td rowspan="2">${x.no || ''}</td></tr><tr class="${cls}"><td>%</td>${cells(x.p, (v) => v.toFixed(2))}<td>${x.n ? 100 : ''}</td></tr>`;
    const e = (name, x, extra) => `<tr><td class="l">${name}</td><td>${x.n}</td><td>${x.full || '—'}</td><td>${f2(x.avg)}</td><td>${f2(x.sd)}</td><td>${f2(x.pct)}</td>${extra}</tr>`;
    return [
      ['ผลสัมฤทธิ์ทางการเรียนจำแนกตามระดับผลการเรียน', `<table class="g"><thead><tr><th rowspan="2">ชั้น</th><th colspan="8">จำนวนนักเรียน/ร้อยละจำนวนนักเรียน</th><th rowspan="2">รวม</th><th rowspan="2">${XB}</th><th rowspan="2">S.D.</th><th rowspan="2">ร/มส</th></tr><tr>${GR.map((g) => `<th class="gr">${g}</th>`).join('')}</tr></thead><tbody>${d.rooms.map((r) => rowsOf('ม.' + esc(r.room), r, '')).join('')}${rowsOf('รวม', d.all, 'b')}
        <tr class="b"><td>รวม 3-4</td><td colspan="3">${d.top34}</td><td colspan="9" rowspan="2" class="no"></td></tr><tr class="b"><td>%</td><td colspan="3">${d.all.n ? (d.top34 * 100 / d.all.n).toFixed(2) : '—'}</td></tr></tbody></table>`],
      ['ประสิทธิภาพของการจัดการเรียนรู้ (E<sub>1</sub>/E<sub>2</sub>)', `<table class="e"><thead><tr><th>คะแนน</th><th>n</th><th>คะแนนเต็ม</th><th>${XB}</th><th>S.D.</th><th>ร้อยละ</th><th>E<sub>1</sub>/E<sub>2</sub></th></tr></thead><tbody>${e('คะแนนระหว่างเรียน', d.e1, `<td rowspan="2">${f2(d.e1.pct)}/${f2(d.e2.pct)}</td>`)}${e('คะแนนการทดสอบหลังเรียน', d.e2, '')}</tbody></table>`],
      ['นักเรียนที่ได้คะแนนสูงสุด 10 อันดับแรก', `<table class="t"><thead><tr><th>อันดับที่</th><th>เลขประจำตัว</th><th>ชื่อ - สกุล</th><th>ชั้น</th><th>คะแนนที่ได้</th></tr></thead><tbody>${d.best.map((p) => `<tr><td>${p.i}</td><td>${esc(p.id)}</td><td class="l">${esc(p.name)}</td><td>${esc(p.room)}</td><td>${p.total}</td></tr>`).join('')}</tbody></table>`],
    ];
  }
  const sheet = (b, d) => `<div class="svq prq"><h2>${esc([b.code, b.course].filter(Boolean).join(' '))}</h2><p class="c">ภาคเรียนที่ ${esc(b.term)} · ครูผู้สอน ${esc(b.name)}</p>${tables(d).map(([t, h], i) => `<div class="pr"><p><b>ตารางที่ ${i + 1}</b> ${t}</p>${h}</div>`).join('')}</div>`;
  // (p.z in every cell: Word puts its own space after a paragraph otherwise)
  // a page Word opens as a document, so the teacher can move the tables into the report
  const word = (b, d) => `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(b.code)}</title><style>@page{size:21cm 29.7cm;margin:2cm}body,table{font-family:"TH Sarabun New","TH SarabunPSK",sans-serif;font-size:16pt}h2{font-size:18pt;text-align:center;margin:0}p{margin:6pt 0}table{border-collapse:collapse;width:100%;margin-bottom:12pt}td,th{border:1px solid #000;padding:1pt 3pt;text-align:center;vertical-align:middle}.g td,.g th{font-size:14pt}.gr{width:7.5%}.l{text-align:left}.b td{font-weight:bold}.no{border:none}.c{text-align:center}p.z{margin:0;line-height:100%}.xb{font-family:"Cambria Math","Times New Roman",serif}</style></head><body>${sheet(b, d).replace(/(<t[dh][^>]*>)(.*?)(<\/t[dh]>)/g, '$1<p class="z">$2</p>$3')}</body></html>`;

  /* ---------- page ---------- */
  async function page(q, H, L) {
    if (q.get('b')) return one(q.get('b'), L);
    const term = H.rounds.find((r) => r.id === H.round).term, l = (await Store.rpc('fu_books', { p_term: term })).filter((x) => x.mine);
    L.out('plan', L.card(`<h3 style="margin:0">ตารางประกอบรายงานแผน</h3><div class="muted small">ภาคเรียนที่ ${esc(term)} · เลือก 1 วิชา ได้ตารางผลการเรียนรายห้อง · E<sub>1</sub>/E<sub>2</sub> · คะแนนสูงสุด 10 อันดับ คิดจากสมุดคะแนนของวิชานั้น</div>
      <div class="rs-list" style="margin-top:12px">${l.map((x) => { const z = !(Number(x.credit) > 0); return `<div class="rs-item"><div class="rs-main"><b>${esc(x.code)} ${esc(x.course)}</b><div class="small">${esc(L.roomsText(x.rooms))}</div><div class="muted small">${z ? 'ไม่มีหน่วยกิต (ผ / มผ) จึงไม่มีตารางเกรด' : x.id ? `กรอกปลายภาคแล้ว ${x.done} / ${x.n} คน` : 'ยังไม่ได้เปิดสมุดคะแนน ระบบจะเปิดให้เมื่อเลือก'}</div></div>${z ? '' : `<div class="rs-act"><button type="button" class="btn primary" data-pr="${esc(x.id || '')}" data-c="${esc(x.course_id)}">${icon('table-2', 'i16')}เลือกวิชานี้</button></div>`}</div>`; }).join('') || UI.empty('ยังไม่มีวิชา เพิ่มที่ รายงานของฉัน หรือ สมุดคะแนน ก่อน', 'book-open')}</div>`));
    $$('[data-pr]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { App.go('#/fu?tab=plan&b=' + (b.dataset.pr || await Store.rpc('fu_book_open', { p_term: term, p_course: b.dataset.c }))); } catch (e) { b.disabled = false; L.err(e); } }));
  }
  async function one(id, L) {
    const b = await Store.rpc('fu_book', { p_id: id }), zero = !(Number(b.credit) > 0), d = zero ? null : build(b), file = `ประกอบรายงานแผน_${b.code || b.course}_${b.term.replace('/', '-')}`.replace(/[\\/:*?"<>|]/g, '_'), toBook = `<a href="#/fu?tab=book&b=${esc(b.id)}">สมุดคะแนน</a>`;
    L.out('plan', `<a class="btn ghost" href="#/fu?tab=plan">${icon('arrow-left', 'i16')}เลือกวิชาอื่น</a>${L.card(`<h3 style="margin:0">${esc(b.code)} ${esc(b.course)}</h3><div class="muted small">ภาคเรียนที่ ${esc(b.term)} · ${esc(L.roomsText(b.rooms))}</div>
      ${zero ? '<div class="notice info" style="margin-top:10px">วิชานี้ไม่มีหน่วยกิต ผลเป็น ผ / มผ จึงไม่มีตารางเกรด</div>' : !d.all.n ? UI.empty('ยังไม่มีนักเรียนที่คะแนนครบทุกช่อง', 'table-2') + `<div style="text-align:center">กรอกคะแนนให้ครบ (ก่อนเรียน กลางภาค หลังกลางภาค ปลายภาค รวมเต็ม 100) ที่ ${toBook} แล้วกลับมาที่แท็บนี้</div>`
        : `${d.wait ? `<div class="notice warn" style="margin-top:10px">${icon('triangle-alert', 'i16')}<div>ยังไม่มีเกรด ${d.wait} จาก ${d.total} คน ตารางคิดเฉพาะคนที่คะแนนครบ ${d.all.n} คน · กรอกต่อที่ ${toBook}</div></div>` : ''}${d.tie ? `<div class="muted small" style="margin-top:8px">มีอีก ${d.tie} คนที่ได้คะแนนเท่ากับอันดับที่ 10 · คะแนนเท่ากันเรียงตามห้องและเลขที่</div>` : ''}
        <div class="fu-acts"><button type="button" class="btn primary" id="pr-w">${icon('file-text', 'i16')}ดาวน์โหลด Word</button><button type="button" class="btn blue" id="pr-p">${icon('printer', 'i16')}พิมพ์ / PDF</button></div>`}`, 'style="margin-top:12px"')}${d && d.all.n ? L.card(`<div class="sv-preview">${sheet(b, d)}</div>`) : ''}`);
    if ($('#pr-p')) $('#pr-p').addEventListener('click', () => SUB.printSheet(sheet(b, d), file));
    if ($('#pr-w')) $('#pr-w').addEventListener('click', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + word(b, d)], { type: 'application/msword' })); a.download = file + '.doc'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); });
  }
  window.PR = { page, _test: { build, sheet, word } };
})();
