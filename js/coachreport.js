/* TK-Academic: นิเทศการจัดการเรียนรู้, round 3 (owner, 25 Dec 2026): dashboard and reports (person / group / school, Excel, A4).
   Everything is counted here from ns_status and ns_plan, so a person only ever sums up what the database let them read.
   Averages: inside one level first, then over the levels (one person); a group or the school = the mean of its supervised teachers. */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const mean = (l) => (l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length * 100) / 100 : null);
  const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
  let K = null, cache = new Map();   // K = the helpers of coach.js; cache = ns_status of the other terms

  /* ---------- counting (tests) ---------- */
  function person(p, visits) {
    const s = K.sumUp(visits), side = {};
    K.SIDES.forEach(([k]) => { side[k] = mean(K.LV.map((l) => mean(visits.filter((v) => v.level === l && v.sums && v.sums[k] != null).map((v) => Number(v.sums[k])))).filter((x) => x != null)); });
    return { ...p, v: visits, s, side };
  }
  // teachers of one term; somebody who has left the school since then still counts in the term they were supervised in
  function people(S) {
    const by = new Map(), known = new Set(S.people.map((p) => p.id)); S.visits.forEach((v) => by.set(v.user_id, [...(by.get(v.user_id) || []), v]));
    const gone = [...by].filter(([id]) => !known.has(id)).map(([id, v]) => ({ id, name: v[0].name, dept: v[0].dept, plan: 0, media: 0 }));
    return [...S.people, ...gone].map((p) => person(p, by.get(p.id) || []));
  }
  function group(l) {
    const has = l.filter((p) => p.s.done > 0), num = (f) => has.map(f).filter((x) => x != null);
    return { n: l.length, some: has.length, pass: l.filter((p) => p.s.pass).length, docs: l.filter((p) => p.plan && p.media).length, visits: l.reduce((a, p) => a + p.v.length, 0), avg: mean(num((p) => p.s.avg)),
      side: Object.fromEntries(K.SIDES.map(([k]) => [k, mean(num((p) => p.side[k]))])), lv: Object.fromEntries(K.LV.map((k) => [k, { n: l.filter((p) => p.s.lv[k].n).length, avg: mean(num((p) => p.s.lv[k].avg)) }])) };
  }
  const byDept = (l) => [...new Set(l.map((p) => p.dept))].sort((a, b) => a.localeCompare(b, 'th')).map((d) => ({ dept: d, ...group(l.filter((p) => p.dept === d)) }));
  // one line per term, and one per school year that has both terms: passed = passed in both
  function progress(terms) {
    const o = [], years = [...new Set(terms.map((t) => t.term.split('/')[1]))].sort().reverse();
    years.forEach((y) => {
      const ts = terms.filter((t) => t.term.endsWith('/' + y)).sort((a, b) => b.term.localeCompare(a.term));
      if (ts.length === 2) {
        const all = new Map(); ts.forEach((t) => t.l.forEach((p) => all.set(p.id, [...(all.get(p.id) || []), p])));
        const l = [...all.values()]; o.push({ label: 'ปีการศึกษา ' + y, year: true, n: l.length, some: l.filter((x) => x.some((p) => p.s.done)).length, pass: l.filter((x) => x.length === 2 && x.every((p) => p.s.pass)).length, avg: mean(l.map((x) => mean(x.map((p) => p.s.avg).filter((a) => a != null))).filter((a) => a != null)) });
      }
      ts.forEach((t) => o.push({ label: 'ภาคเรียน ' + t.term, ...group(t.l) }));
    });
    return o;
  }

  /* ---------- the tab ---------- */
  const sideName = (t) => t.replace(/^ด้าน \d /, '');
  async function tab(q, kit) {
    K = kit; const H = K.H(), others = H.rounds.map((r) => r.term).filter((t) => t !== H.term).slice(0, 5);
    const [S, plan] = await Promise.all([Store.rpc('ns_status', { p_term: H.term }), Store.rpc('ns_plan', { p_term: H.term }), ...others.filter((t) => !cache.has(t)).map(async (t) => cache.set(t, await Store.rpc('ns_status', { p_term: t })))]);
    const all = people(S), depts = [...new Set(all.map((p) => p.dept))].sort((a, b) => a.localeCompare(b, 'th')), dp = depts.includes(q.get('dept')) ? q.get('dept') : '';
    const inD = (x) => !dp || x.dept === dp, l = all.filter(inD), G = group(l), groups = byDept(l), heads = H.me.heads, scope = dp || (depts.length > 1 ? (K.whole() ? 'ทั้งโรงเรียน' : 'กลุ่มสาระที่ดูแล') : depts[0] || '');
    const req = plan.items.filter((r) => inD(r) && (K.whole() || heads.includes(r.dept))), today = K.today(), wait = req.filter((r) => ['waiting', 'proposed'].includes(r.status)), next = req.filter((r) => r.status === 'accepted' && r.day >= today);
    const prog = progress([{ term: H.term, l }, ...others.filter((t) => cache.has(t)).map((t) => ({ term: t, l: people(cache.get(t)).filter(inD) }))]);
    const d1 = dp ? { dept: dp } : {}, card = (href, lab, tone, ic, val, sub) => `<a class="stat card link" href="${esc(href)}"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${lab}</div><div class="val">${val}<small> ${sub}</small></div></a>`;
    const bar = (label, val, full, right) => `<div class="ev-bar"><span>${label}</span><span class="tr"><i style="width:${val == null ? 0 : Math.min(100, val / full * 100)}%"></i></span><b>${right}</b></div>`;
    K.out('report', `${K.roundLine()}<div class="nw-bar" style="margin-top:12px">${depts.length > 1 ? `<div class="field" style="flex:1 1 220px;max-width:360px"><label for="nr-dp">กลุ่มสาระ</label><select class="input" id="nr-dp"><option value="">${K.whole() ? 'ทั้งโรงเรียน' : 'ทุกกลุ่มที่ดูแล'}</option>${depts.map((d) => `<option ${d === dp ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>` : `<b>${esc(scope)}</b>`}
        <div class="ns-seg" style="align-self:flex-end"><button type="button" class="btn green" id="nr-x">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button><button type="button" class="btn blue" id="nr-s">${icon('printer', 'i16')}รายงานสรุป</button><button type="button" class="btn secondary" id="nr-p">${icon('user-round', 'i16')}รายงานรายบุคคล</button></div></div>
      <div class="cards-row ns-six" style="margin-top:12px">${card(K.url({ tab: 'status', ...d1 }), 'ครูทั้งหมด', '', 'users', G.n, 'คน')}${card(K.url({ tab: 'status', ...d1, st: 'some' }), 'ได้รับการนิเทศแล้ว', 'blue', 'clipboard-check', pct(G.some, G.n) + '%', `${G.some} คน`)}${card(K.url({ tab: 'status', ...d1, st: 'pass' }), 'ผ่านเงื่อนไข 2 ใน 3', 'green', 'circle-check', pct(G.pass, G.n) + '%', `${G.pass} คน`)}${card(K.url({ tab: 'status', ...d1, st: 'nodoc' }), 'ส่งแผนหรือสื่อไม่ครบ', 'red', 'file-x', G.n - G.docs, 'คน')}${card(K.url({ tab: 'plan', ...d1 }), 'คำขอรอการตอบ', 'amber', 'hourglass', wait.length, 'รายการ')}${card(K.url({ tab: 'plan', st: 'accepted', ...d1 }), 'นัดที่จะถึง', 'blue', 'calendar-check', next.length, 'นัด')}</div>
      <div class="ns-two">${K.card(`<h3 style="margin:0">คะแนนเฉลี่ย ${esc(scope)}</h3><div class="ns-big">${K.num2(G.avg)}<small> / 100 ${G.avg == null ? '' : '· ' + K.gradeOf(G.avg)}</small></div>
          <h4 class="ev-side">รายด้าน</h4>${K.SIDES.map(([k, t, it]) => bar(`${esc(sideName(t))}`, G.side[k], it.length * 5, `${K.num2(G.side[k])} / ${it.length * 5}`)).join('')}
          <h4 class="ev-side">ตามระดับผู้นิเทศ</h4>${K.LV.map((k) => bar(`${K.LEVEL[k]} <span class="muted small">(${G.lv[k].n} คน)</span>`, G.lv[k].avg, 100, K.num2(G.lv[k].avg))).join('')}
          <div class="muted small">รายบุคคล: เฉลี่ยในระดับเดียวกันก่อน แล้วเฉลี่ยข้ามระดับ · กลุ่ม / โรงเรียน: เฉลี่ยจากครูที่ได้รับการนิเทศแล้ว</div>`)}
        ${K.card(`<h3 style="margin:0">ความคืบหน้ารายภาคเรียน / ปีการศึกษา</h3>${prog.map((g) => `<div class="ns-prog ${g.year ? 'year' : ''}"><b>${esc(g.label)}</b><div class="muted small">นิเทศแล้ว ${g.some} จาก ${g.n} คน · เฉลี่ย ${K.num2(g.avg)}</div>${bar(g.year ? 'ผ่านทั้ง 2 ภาคเรียน' : 'ผ่านเงื่อนไข', pct(g.pass, g.n), 100, `${pct(g.pass, g.n)}%`)}</div>`).join('')}
          <h4 class="ev-side">นัดหมายที่จะถึง</h4>${next.slice(0, 6).map((r) => `<div class="ns-next"><b>${fmtDate(r.day)} ${r.starts.slice(0, 5)}</b> ${esc(r.name)} <span class="muted small">ผู้นิเทศ ${esc(r.by_name)}</span></div>`).join('') || '<div class="muted small">ยังไม่มีนัด</div>'}${next.length > 6 ? `<a href="${esc(K.url({ tab: 'plan', st: 'accepted', ...d1 }))}">ดูทั้งหมด ${next.length} นัด</a>` : ''}`)}</div>
      ${groups.length > 1 ? K.card(`<h3 style="margin:0">เปรียบเทียบกลุ่มสาระ</h3><div class="tbl-wrap" style="margin-top:10px"><table class="tbl" data-no-page><thead><tr><th>กลุ่มสาระ</th><th>ครู</th><th>นิเทศแล้ว</th><th>ผ่านเงื่อนไข</th><th>เฉลี่ย</th>${K.SIDES.map((x, i) => `<th title="${esc(x[1])}">ด้าน ${i + 1}</th>`).join('')}</tr></thead><tbody>${groups.map((g) => `<tr><td><a href="${esc(K.url({ tab: 'report', dept: g.dept }))}">${esc(g.dept)}</a></td><td>${g.n}</td><td>${g.some} (${pct(g.some, g.n)}%)</td><td>${g.pass} (${pct(g.pass, g.n)}%)</td><td><b>${K.num2(g.avg)}</b></td>${K.SIDES.map(([k]) => `<td>${K.num2(g.side[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`) : ''}
      ${K.card(`<h3 style="margin:0">รายบุคคล (${G.some} คนที่ได้รับการนิเทศแล้ว)</h3><div class="tbl-wrap" style="margin-top:10px"><table class="tbl"><thead><tr><th>ครู</th><th>ระดับ</th><th>เฉลี่ย</th>${K.SIDES.map((x, i) => `<th title="${esc(x[1])}">ด้าน ${i + 1}</th>`).join('')}<th></th></tr></thead><tbody>${l.filter((p) => p.s.done).map((p) => `<tr><td><b>${esc(p.name)}</b><div class="muted small">${esc(p.dept)}</div></td><td>${p.s.done}/3 ${p.s.pass ? 'ผ่าน' : 'ยังไม่ผ่าน'}</td><td><b>${K.num2(p.s.avg)}</b></td>${K.SIDES.map(([k]) => `<td>${K.num2(p.side[k])}</td>`).join('')}<td><button type="button" class="btn secondary" data-one="${esc(p.id)}" aria-label="รายงานของ ${esc(p.name)}">รายงาน</button></td></tr>`).join('') || `<tr><td colspan="8">${UI.empty('ยังไม่มีผลที่ยืนยันแล้ว', 'clipboard-check')}</td></tr>`}</tbody></table></div>`)}`);
    const c = $('#content') || document, file = `นิเทศการสอน_${H.term.replace('/', '-')}_${scope}`.replace(/[\\/:*?"<>|]/g, '_'), done = l.filter((p) => p.s.done);
    if ($('#nr-dp')) $('#nr-dp').addEventListener('change', (e) => App.go(K.url({ tab: 'report', ...(e.target.value ? { dept: e.target.value } : {}) })));
    $('#nr-s').addEventListener('click', () => SUB.printSheet(summary(H.term, scope, G, groups, l), 'สรุป' + file));
    $('#nr-p').addEventListener('click', () => (done.length ? SUB.printSheet(done.map((p) => one(H.term, p)).join(''), 'รายบุคคล' + file) : UI.toast('ยังไม่มีผลที่ยืนยันแล้ว', 'info')));
    c.querySelectorAll('[data-one]').forEach((b) => b.addEventListener('click', () => { const p = l.find((x) => x.id === b.dataset.one); SUB.printSheet(one(H.term, p), `สรุปผลการนิเทศ_${p.name}`); }));
    $('#nr-x').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const X = await UI.loadXlsx(), wb = X.utils.book_new(), add = (rows, n) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{ 'ไม่มีรายการ': '' }]), n), v = excel(l, groups, req, prog);
        Object.entries(v).forEach(([n, rows]) => add(rows, n)); X.writeFile(wb, file + '.xlsx');
      } catch (x) { UI.toast(x.message, 'error'); } finally { b.disabled = false; }
    });
  }

  /* ---------- Excel: rows of each sheet ---------- */
  function excel(l, groups, req, prog) {
    const n = (x) => (x == null ? '' : x), sides = (s) => Object.fromEntries(K.SIDES.map(([k, , it], i) => [`ด้าน ${i + 1} (${it.length * 5})`, n(s[k])])), t = (x) => String(x || '').slice(0, 5);
    return {
      'สรุปกลุ่มสาระ': groups.map((g) => ({ 'กลุ่มสาระ': g.dept, 'ครูทั้งหมด': g.n, 'นิเทศแล้ว': g.some, 'ร้อยละนิเทศแล้ว': pct(g.some, g.n), 'ผ่านเงื่อนไข': g.pass, 'ร้อยละผ่าน': pct(g.pass, g.n), 'ส่งแผนและสื่อครบ': g.docs, 'คะแนนเฉลี่ย': n(g.avg), ...sides(g.side) })),
      'รายบุคคล': l.map((p) => ({ 'กลุ่มสาระ': p.dept, 'ครู': p.name, 'แผน': p.plan, 'สื่อ': p.media, ...Object.fromEntries(K.LV.flatMap((k) => [[K.LEVEL[k] + ' (ครั้ง)', p.s.lv[k].n], [K.LEVEL[k] + ' (เฉลี่ย)', n(p.s.lv[k].avg)]])), 'จำนวนระดับ': p.s.done, 'สถานะ': p.s.pass ? 'ผ่าน' : 'ยังไม่ผ่าน', 'คะแนนเฉลี่ย': n(p.s.avg), 'สรุปผล': p.s.avg == null ? '' : K.gradeOf(p.s.avg), ...sides(p.side) })),
      'รายการนิเทศ': l.flatMap((p) => p.v.map((v) => ({ 'กลุ่มสาระ': p.dept, 'ผู้รับการนิเทศ': p.name, 'ผู้นิเทศ': v.by_name, 'ระดับ': K.LEVEL[v.level], 'วันที่': v.day, 'เวลา': t(v.starts) + '-' + t(v.ends), 'รหัสวิชา': v.code, 'รายวิชา': v.course, 'ชั้น': `ม.${v.grade}/${v.room}`, ...sides(v.sums || {}), 'รวม': v.total, 'สรุปผล': K.gradeOf(v.total) }))),
      'คำขอและนัดหมาย': req.map((r) => ({ 'กลุ่มสาระ': r.dept, 'ผู้รับการนิเทศ': r.name, 'ผู้นิเทศ': r.by_name, 'ระดับ': K.LEVEL[r.level], 'วันที่': r.day, 'เวลา': t(r.starts) + '-' + t(r.ends), 'รายวิชา': r.course, 'ชั้น': `ม.${r.grade}/${r.room}`, 'สถานะ': K.RS[r.status][0], 'เหตุผล': r.reason || '' })),
      'รายภาคเรียน': prog.map((g) => ({ 'ช่วง': g.label, 'ครูทั้งหมด': g.n, 'นิเทศแล้ว': g.some, 'ผ่านเงื่อนไข': g.pass, 'ร้อยละผ่าน': pct(g.pass, g.n), 'คะแนนเฉลี่ย': n(g.avg) })),
    };
  }

  /* ---------- A4 ---------- */
  const top = (t, sub) => `<div class="hd"><img src="img/school.png?v=20261227b" alt=""><div><h2>${t}</h2><div>${sub}</div><div>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</div></div></div>`;
  const signs = (l) => `<div class="signs">${l.map((x) => `<div><div class="ln">ลงชื่อ ..............................</div><div>(..............................)</div><div>${x}</div></div>`).join('')}</div>`;
  const sideRows = (s) => K.SIDES.map(([k, t, it]) => `<tr><td>${esc(t)}</td><td class="c">${it.length * 5}</td><td class="c">${K.num2(s[k])}</td><td class="c">${s[k] == null ? '—' : pct(s[k], it.length * 5) + '%'}</td></tr>`).join('');
  function summary(term, scope, G, groups, l) {
    const late = l.filter((p) => !p.s.pass);
    return `<div class="svq nsr">${top('รายงานสรุปผลการนิเทศการจัดการเรียนรู้', `ภาคเรียนที่ ${esc(term)} · ${esc(scope)}`)}
      <h3>1. ภาพรวม</h3><table><tbody><tr><th>ครูทั้งหมด</th><th>ได้รับการนิเทศแล้ว</th><th>ผ่านเงื่อนไข (2 ใน 3 ระดับ)</th><th>จำนวนครั้งที่นิเทศ</th><th>คะแนนเฉลี่ย</th></tr><tr><td class="c">${G.n} คน</td><td class="c">${G.some} คน (${pct(G.some, G.n)}%)</td><td class="c">${G.pass} คน (${pct(G.pass, G.n)}%)</td><td class="c">${G.visits}</td><td class="c">${K.num2(G.avg)}${G.avg == null ? '' : ' · ' + K.gradeOf(G.avg)}</td></tr></tbody></table>
      <h3>2. คะแนนเฉลี่ยรายด้าน</h3><table class="w"><tbody><tr><th>ด้าน</th><th>คะแนนเต็ม</th><th>เฉลี่ย</th><th>ร้อยละ</th></tr>${sideRows(G.side)}</tbody></table>
      <h3>3. ตามระดับผู้นิเทศ</h3><table class="w"><tbody><tr><th>ระดับ</th><th>ครูที่ได้รับ</th><th>เฉลี่ย</th><th>ร้อยละของครู</th></tr>${K.LV.map((k) => `<tr><td>${K.LEVEL[k]}</td><td class="c">${G.lv[k].n} คน</td><td class="c">${K.num2(G.lv[k].avg)}</td><td class="c">${pct(G.lv[k].n, G.n)}%</td></tr>`).join('')}</tbody></table>
      ${groups.length > 1 ? `<h3>4. รายกลุ่มสาระ</h3><table class="g"><tbody><tr><th>กลุ่มสาระ</th><th>ครู</th><th>นิเทศแล้ว</th><th>ผ่าน</th><th>ร้อยละผ่าน</th><th>เฉลี่ย</th>${K.SIDES.map((x, i) => `<th>ด้าน ${i + 1}</th>`).join('')}</tr>${groups.map((g) => `<tr><td>${esc(g.dept)}</td><td class="c">${g.n}</td><td class="c">${g.some}</td><td class="c">${g.pass}</td><td class="c">${pct(g.pass, g.n)}%</td><td class="c"><b>${K.num2(g.avg)}</b></td>${K.SIDES.map(([k]) => `<td class="c">${K.num2(g.side[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
      <p class="sm">คะแนนรายบุคคลเฉลี่ยในระดับเดียวกันก่อน แล้วเฉลี่ยข้ามระดับที่ได้รับ · กลุ่มสาระและโรงเรียนเฉลี่ยจากครูที่ได้รับการนิเทศแล้ว</p>${signs(['ผู้รายงาน', 'หัวหน้างานนิเทศภายใน', 'ผู้อำนวยการโรงเรียน'])}</div>
      ${late.length ? `<div class="svq nsr">${top('รายชื่อครูที่ยังไม่ครบตามเงื่อนไข', `ภาคเรียนที่ ${esc(term)} · ${esc(scope)} · ${late.length} คน`)}<table class="n"><tbody><tr><th>ที่</th><th>ชื่อ - สกุล</th><th>กลุ่มสาระ</th>${K.LV.map((k) => `<th>${K.LEVEL[k]}</th>`).join('')}<th>ได้รับ</th></tr>${late.map((p, i) => `<tr><td class="c">${i + 1}</td><td>${esc(p.name)}</td><td>${esc(p.dept)}</td>${K.LV.map((k) => `<td class="c">${p.s.lv[k].n ? K.num2(p.s.lv[k].avg) : '—'}</td>`).join('')}<td class="c">${p.s.done}/3</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  }
  function one(term, p) {
    return `<div class="svq nsr">${top('สรุปผลการนิเทศการจัดการเรียนรู้รายบุคคล', `ภาคเรียนที่ ${esc(term)}`)}
      <p><b>ชื่อผู้รับการนิเทศ</b> ${esc(p.name)} &nbsp; <b>กลุ่มสาระการเรียนรู้</b> ${esc(p.dept)}</p>
      <h3>ผลตามระดับผู้นิเทศ</h3><table class="w"><tbody><tr><th>ระดับ</th><th>จำนวนครั้ง</th><th>เฉลี่ย (100)</th><th>สรุปผล</th></tr>${K.LV.map((k) => { const x = p.s.lv[k]; return `<tr><td>${K.LEVEL[k]}</td><td class="c">${x.n || '—'}</td><td class="c">${K.num2(x.avg)}</td><td class="c">${x.n ? K.gradeOf(x.avg) : 'ยังไม่ได้รับ'}</td></tr>`; }).join('')}
      <tr><th>เฉลี่ยรวม (${p.s.done} จาก 3 ระดับ)</th><th class="c">${p.v.length}</th><th class="c">${K.num2(p.s.avg)}</th><th class="c">${p.s.avg == null ? '—' : K.gradeOf(p.s.avg)} · ${p.s.pass ? 'ผ่านเงื่อนไข' : 'ยังไม่ผ่านเงื่อนไข'}</th></tr></tbody></table>
      <h3>คะแนนเฉลี่ยรายด้าน</h3><table class="w"><tbody><tr><th>ด้าน</th><th>คะแนนเต็ม</th><th>เฉลี่ย</th><th>ร้อยละ</th></tr>${sideRows(p.side)}</tbody></table>
      <h3>รายการนิเทศ</h3><table class="v"><tbody><tr><th>วันที่</th><th>ผู้นิเทศ</th><th>ระดับ</th><th>รายวิชา / ชั้น</th><th>คะแนน</th></tr>${p.v.map((v) => `<tr><td>${fmtDate(v.day)}</td><td>${esc(v.by_name)}</td><td>${K.LEVEL[v.level]}</td><td>${esc([v.code, v.course].filter(Boolean).join(' '))} ม.${v.grade}/${v.room}</td><td class="c">${v.total}</td></tr>`).join('') || '<tr><td colspan="5" class="c">ยังไม่มีผลที่ยืนยันแล้ว</td></tr>'}</tbody></table>
      ${signs(['ผู้รับการนิเทศ', 'หัวหน้ากลุ่มสาระการเรียนรู้', 'หัวหน้างานนิเทศภายใน'])}</div>`;
  }
  // one teacher's own summary, from ผลและเอกสารของฉัน and the follow-up window
  const printOne = (kit, term, p, visits) => { K = kit; SUB.printSheet(one(term, person(p, visits)), `สรุปผลการนิเทศ_${p.name}`); };

  window.NSR = { tab, printOne, _test: { use: (k) => { K = k; }, person, people, group, byDept, progress, excel, summary, one } };
})();
