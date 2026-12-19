/* TK-Academic: แบบฟอร์มจัดสอนแทน / แลกคาบ (#/sub/form/<leave id>). Review → ยืนยันและประกาศ (arranger), then each person signs
   on screen in their own account: requester, every ครูผู้รับแลก / แทน on their row, หัวหน้ากลุ่มสาระ, รองผู้อำนวยการ.
   Who may sign what is decided in the database (ss_form.can, ss_sign). The printed sheet follows the school's paper form:
   2 days = page-1 layout (2 tables), 3 days = page-2 layout (3 tables), 4 days = page 1 twice; more days = 3s then 2s. */
(function () {
  const { esc, icon } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const TH = '๐๑๒๓๔๕๖๗๘๙', thd = (n) => String(n).replace(/\d/g, (d) => TH[d]);
  const MON = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const WD = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const dp = (s) => { const d = new Date(s + 'T00:00:00Z'); return { wd: WD[d.getUTCDay()], d: d.getUTCDate(), m: MON[d.getUTCMonth()], y: d.getUTCFullYear() + 543, mi: d.getUTCMonth() }; };
  const dayText = (s) => { const x = dp(s); return `วัน${x.wd} ที่ ${x.d} เดือน ${x.m} พ.ศ. ${x.y}`; };
  const shortDay = (s) => { const x = dp(s); return `${x.d} ${MON[x.mi].slice(0, 3)}. ${String(x.y).slice(2)}`; };
  const sizes = (n) => (n <= 3 ? [Math.max(n, 1)] : n === 4 ? [2, 2] : [3, ...sizes(n - 3)]);
  const layoutOf = (k) => (k === 3 ? 2 : 1);
  const tick = (on) => (on ? '( / )' : '(&nbsp;&nbsp;&nbsp;)');
  const weekdays = (from, to) => { const out = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) { const d = new Date(t), w = d.getUTCDay(); if (w >= 1 && w <= 5) out.push(d.toISOString().slice(0, 10)); } return out; };
  const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

  /* ---------- the printed sheet (drawn from the data each time) ---------- */
  function sheet(f, urls) {
    const l = f.leave, days = weekdays(l.from_date, l.to_date), ways = l.ways || [];
    // owner (18 Dec 2026): the sheet follows what the teacher chose · old leaves without a choice print the full list as on the paper
    const chosen = ways.some((k) => ['sub', 'swap', 'worksheet'].includes(k));
    const act = ways.includes('swap') && !ways.includes('sub') ? 'การแลกคาบ' : ways.includes('sub') && !ways.includes('swap') ? 'การจัดสอนแทน' : 'การจัดสอนแทน/แลกคาบ';
    const subOnly = act === 'การจัดสอนแทน';   // owner (18 Dec 2026): no swap columns when the leave chose จัดสอนแทน
    const WAYLINES = [['sub', 'กลุ่มสาระการเรียนที่มีบุคลากรครูผู้สอนไปราชการให้จัดสอนแทน'], ['swap', 'ให้บุคลากรครูผู้สอนที่ลากิจหรือไปราชการแลกคาบ'],
      ['worksheet', 'มี ใบงาน / ใบกิจกรรม พร้อมใบความรู้ หรือสรุปเนื้อหา</div><div>โดยมอบหมายให้ครูต่างกลุ่มสาระการเรียนรู้เข้าปฏิบัติหน้าที่แทน']];
    const ay = (() => { const x = dp(l.from_date); return x.y - (x.mi < 4 ? 1 : 0); })();   // ปีการศึกษา starts in May
    const img = (p) => (p && urls.get(p) ? `<img class="ssf-sig" src="${esc(urls.get(p))}" alt="ลายมือชื่อ">` : '');
    const sg = (role) => (f.signs || []).find((s) => s.role === role) || {};
    const req = sg('requester'), head = sg('head'), dep = sg('deputy');
    const rows = (d) => f.items.filter((x) => x.day === d);
    const table = (d, k) => {
      const rs = rows(d), pad = Math.max(0, (layoutOf(k) === 1 ? 5 : 4) - rs.length);
      return `<p class="ssf-day">${tick(rs.length > 0)} ${act} ${d ? esc(dayText(d)) : 'วัน........... ที่ ........ เดือน ..................... พ.ศ. ........'} โดยมีผู้ปฏิบัติหน้าที่แทนเรียบร้อยแล้ว พร้อมลงลายมือชื่อรับทราบและรับปฏิบัติ ดังนี้</p>
        <table class="ssf-t${subOnly ? ' ssf-sub' : ''}"><thead><tr><th>คาบที่</th><th>เวลา</th><th>ห้องเรียน</th><th>วิชา</th><th>ระดับชั้น / ห้องเรียน</th><th>ผู้ปฏิบัติหน้าที่แทน (ตัวบรรจง)</th>${subOnly ? '' : '<th>วันที่แลกคาบ</th><th>คาบที่</th><th>วิชา / ห้อง (คาบที่แลก)</th>'}<th>ลงชื่อ (${subOnly ? 'ครูผู้รับสอนแทน' : 'ครูผู้รับแลก'})</th></tr></thead><tbody>
        ${rs.map((x) => `<tr class="ssf-row"><td>${esc(x.period)}</td><td>${esc(x.starts || '')}${x.ends ? '–' + esc(x.ends) : ''}</td><td>${esc(x.place || '')}</td><td>${esc(x.subject || '')}</td><td>ม.${esc(x.grade)}/${esc(x.room)}</td>
          <td>${x.status === 'assigned' ? esc(x.sub_name || '') + (x.exception ? ' (ข้อยกเว้น)' : '') : x.status === 'none' ? 'ไม่จัด' + (x.note ? ` (${esc(x.note)})` : '') : ''}</td>
          ${subOnly ? '' : `<td>${x.kind === 'swap' && x.swap_day ? esc(shortDay(x.swap_day)) : ''}</td><td>${x.kind === 'swap' ? esc(x.swap_period) : ''}</td><td>${x.kind === 'swap' ? `${esc(x.swap_subject || '')}${x.swap_grade ? ` ม.${esc(x.swap_grade)}/${esc(x.swap_room)}` : ''}${x.swap_place ? ` ห้อง ${esc(x.swap_place)}` : ''}` : ''}</td>`}<td>${img(x.sign_path)}</td></tr>`).join('')}
        ${Array.from({ length: pad }, () => `<tr class="ssf-pad">${'<td>&nbsp;</td>'.repeat(subOnly ? 7 : 10)}</tr>`).join('')}</tbody></table>`;
    };
    const top = `<h2 class="ssf-title">แบบฟอร์มจัดสอนแทน/แลกคาบ กรณีลากิจหรือไปราชการหรือศึกษาดูงาน ปีการศึกษา ${thd(ay)}</h2>
      <p><b>เรื่อง</b> การจัดสอนแทน/แลกคาบ กรณีลากิจหรือไปราชการหรือศึกษาดูงาน<br><b>เรียน</b> ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม<br>
      <b>อ้างถึง</b> คำสั่งโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม ที่ ${l.order_no ? esc(l.order_no) : '........../25.......'} สั่ง ณ วันที่ ${l.order_date ? esc(dayText(l.order_date).replace(/^วัน\S+ ที่ /, '')) : '..................................'} (ถ้ามี)<br>
      <b>สิ่งที่ส่งมาด้วย</b> ตารางสอนครู</p>
      <p class="ssf-in">ข้าพเจ้า ${esc(l.name || '')} ตำแหน่ง ${esc(l.position || '..........')} วิทยฐานะ ${esc(l.rank || '..........')}
        กลุ่มสาระการเรียนรู้ ${esc(l.dept || '..........')} ${tick(l.subject_kind === 'duty' || l.subject_kind === 'study')} ได้รับมอบหมายให้ไปราชการหรือศึกษาดูงาน ตามคำสั่งที่อ้างถึง ${tick(l.subject_kind === 'personal')} ลากิจ
        ตั้งแต่${esc(dayText(l.from_date))} ถึง${esc(dayText(l.to_date))} จำนวน ${days.length} วัน</p>
      <p class="ssf-in">ในการนี้ ข้าพเจ้า มีความประสงค์${chosen ? '' : ' (เลือกได้หลายแนวทาง)'} ขออนุญาตดำเนินการ ดังนี้</p>
      <div class="ssf-ways">${WAYLINES.filter(([k]) => !chosen || ways.includes(k)).map(([k, t]) => `<div>${tick(ways.includes(k))} ${t}</div>`).join('')}</div>`;
    const foot = `<p class="ssf-in">จึงเรียนมาเพื่อโปรดทราบและพิจารณา</p>
      <div class="ssf-req"><div>(ลงชื่อ) ${img(req.sign_path) || '........................................'} ผู้ขออนุญาต</div><div>( ${esc(l.name || '')} )</div></div>
      <div class="ssf-opin"><div><b>ความเห็นของหัวหน้ากลุ่มสาระการเรียนรู้/หัวหน้างาน</b><div>${tick(head.decision === 'allow')} เห็นควรอนุญาต ${tick(head.decision === 'other')} ${head.decision === 'other' ? esc(head.note || '') : '........................'}</div>
          <div class="ssf-ln">(ลงชื่อ) ${img(head.sign_path) || '........................................'}</div><div>( ${esc(head.name || (f.heads || []).join(' / ') || '........................................')} )</div><div>หัวหน้ากลุ่มสาระฯ</div></div>
        <div><b>ความเห็นของรองผู้อำนวยการกลุ่มบริหารวิชาการ</b><div>${tick(dep.decision === 'allow')} อนุญาต ${tick(dep.decision === 'other')} ${dep.decision === 'other' ? esc(dep.note || '') : '........................'}</div>
          <div class="ssf-ln">(ลงชื่อ) ${img(dep.sign_path) || '........................................'}</div><div>( ${esc((f.deputy && f.deputy.name) || '')} )</div><div>รองผู้อำนวยการปฏิบัติราชการแทนผู้อำนวยการฯ</div></div></div>`;
    let i = 0;
    return sizes(days.length).map((k) => { const part = days.slice(i, i + k); i += k;
      // the paper's first page always has two day tables: a one-day form keeps the second one empty
      return `<div class="ssf-page">${top}${part.map((d) => table(d, k)).join('')}${k === 1 ? table(null, 1) : ''}${foot}</div>`; }).join('');
  }

  /* ---------- page ---------- */
  const ROLE_TH = { requester: 'ผู้ขออนุญาต', head: 'หัวหน้ากลุ่มสาระ', deputy: 'รองผู้อำนวยการ' };
  async function page(id) {
    App.setPage('แบบจัดสอนแทน / แลกคาบ', '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    let f, urls;
    try {
      await SUB.loadPeriods();
      f = await Store.rpc('ss_form', { p_leave: id });
      const paths = [...(f.signs || []).map((s) => s.sign_path), ...f.items.map((x) => x.sign_path)].filter(Boolean);
      urls = paths.length ? await Store.signedUrls('ss-signs', paths) : new Map();
    } catch (e) { return App.setPage('แบบจัดสอนแทน / แลกคาบ', `<div class="card"><div class="card-body">${UI.empty(String(e.message || e).includes('forbidden') ? 'คุณไม่มีสิทธิ์ดูแบบฟอร์มนี้' : 'โหลดไม่สำเร็จ: ' + (e.message || e), 'lock')}</div></div>`); }
    const l = f.leave, c = f.can || {}, html = sheet(f, urls);
    const waiting = f.items.filter((x) => x.status === 'waiting').length, over = f.items.filter((x) => x.status === 'assigned' && x.run > f.max_run).length;
    const rowsMine = f.items.filter((x) => (c.rows || []).includes(x.id));
    const signedRows = f.items.filter((x) => x.status === 'assigned' && x.signed_at).length, needRows = f.items.filter((x) => x.status === 'assigned').length;
    const has = (r) => (f.signs || []).some((s) => s.role === r);
    const excRows = f.items.filter((x) => x.exception && x.status === 'assigned');
    const myRole = c.requester ? 'requester' : c.head ? 'head' : c.deputy ? 'deputy' : rowsMine.length ? 'row' : '';
    const status = l.flow === 'draft' ? '' : `<div class="ssf-status">
        <span class="badge ${has('requester') ? 'b-success' : 'b-neutral'}">ผู้ขออนุญาต ${has('requester') ? 'ลงชื่อแล้ว' : 'ยังไม่ลงชื่อ'}</span>
        <span class="badge ${signedRows === needRows ? 'b-success' : 'b-neutral'}">ครูผู้รับแลก / แทน ${signedRows} / ${needRows}</span>
        <span class="badge ${has('head') ? 'b-success' : 'b-neutral'}">หัวหน้ากลุ่มสาระ ${has('head') ? 'ลงนามแล้ว' : 'รอ'}${f.heads && f.heads.length ? ` (${esc(f.heads.join(', '))})` : ' (ยังไม่ได้ตั้ง · ผู้ดูแลลงนามแทน)'}</span>
        <span class="badge ${has('deputy') ? 'b-success' : 'b-neutral'}">รองผู้อำนวยการ ${has('deputy') ? 'ลงนามแล้ว' : 'รอ'}${f.deputy && !f.deputy.set ? ' (ยังไม่ได้ตั้งบัญชี)' : ''}</span></div>`;
    const selfConfirm = c.own && !!l.subject_kind;   // owner (17 Dec 2026): the teacher confirms and signs in one step
    const review = c.arrange && l.flow === 'draft' ? `<div class="card" style="margin-bottom:12px"><div class="card-body">
        <h3 style="margin-top:0">ตรวจทานก่อนประกาศ</h3>
        ${waiting ? `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>ยังมีคาบรอจัด ${waiting} คาบ · จัดให้ครบ หรือเลือก "ไม่จัด" ก่อนประกาศ</div></div>` : ''}
        ${over ? `<div class="notice warn">${icon('triangle-alert', 'i16')}<div>มี ${over} คาบที่ครูแทนต้องสอนติดกันเกิน ${Number(f.max_run)} คาบ</div></div>` : ''}
        ${!l.subject_kind ? `<div class="notice info">${icon('info', 'i16')}<div>ลาป่วย / อื่น ๆ ไม่มีแบบฟอร์มลงนาม · ประกาศแล้วครูแทนได้รับแจ้งเตือน</div></div>` : ''}
        ${l.returned_note ? `<div class="notice danger">${icon('circle-x', 'i16')}<div><b>ไม่อนุมัติ · ส่งกลับให้แก้ไข</b> โดย ${esc(l.returned_by || '')}<br>เหตุผล: ${esc(l.returned_note)}</div></div>` : ''}
        ${selfConfirm ? `<div class="muted small" style="margin:6px 0">ตรวจคาบให้ถูกต้อง แล้วลงลายมือชื่อผู้ขออนุญาต กดยืนยันแล้วครูที่รับคาบได้รับแจ้งให้ลงชื่อรับทราบ และหัวหน้ากลุ่มสาระได้รับแจ้งให้ลงนาม (แก้ไขหลังยืนยันแล้วต้องลงชื่อกันใหม่)</div>
          <div id="ssf-cpad">${SignPad.field('ผู้ขออนุญาต')}</div>` : ''}
        <div class="actions" style="flex-wrap:wrap"><a class="btn ghost" href="#/sub/leave/${esc(l.id)}">${icon('arrow-left')}กลับไปจัดคาบ / แก้ไข</a>
          ${selfConfirm ? `<button class="btn primary" id="ssf-confirm" ${waiting ? 'disabled' : ''}>${icon('circle-check')}ยืนยัน (ไม่มีการเปลี่ยนแปลงแล้ว) และลงชื่อ</button>`
            : `<button class="btn primary" id="ssf-pub" ${waiting ? 'disabled' : ''}>${icon('megaphone')}ยืนยันและประกาศ</button>`}</div></div></div>` : '';
    const signBox = myRole ? `<div class="card" style="margin-bottom:12px"><div class="card-body">
        <h3 style="margin-top:0">ลงลายมือชื่อ · ${esc(myRole === 'row' ? 'ครูผู้รับแลก / ผู้ปฏิบัติหน้าที่แทน' : ROLE_TH[myRole])}</h3>
        ${myRole === 'row' ? `<div class="muted small">คาบของคุณ: ${rowsMine.map((x) => esc(`${UI.fmtDate(x.day)} คาบ ${x.period} ม.${x.grade}/${x.room}`) + (x.kind === 'swap' ? ` (แลกไปสอนคาบ ${esc(x.swap_period)} ${esc(shortDay(x.swap_day))})` : '')).join(' · ')}</div>` : ''}
        ${myRole === 'head' || myRole === 'deputy' ? `<div class="field"><label>ความเห็น *</label><div class="seg" role="radiogroup">
            <label class="ssf-opt"><input type="radio" name="ssf-dec" value="allow" checked> ${myRole === 'head' ? 'เห็นควรอนุญาต' : 'อนุญาต'}</label>
            <label class="ssf-opt"><input type="radio" name="ssf-dec" value="other"> อื่น ๆ</label>
            <label class="ssf-opt"><input type="radio" name="ssf-dec" value="deny"> ไม่อนุมัติ (ส่งกลับให้ครูแก้)</label></div>
          <input class="input" id="ssf-note" maxlength="200" placeholder="ระบุความเห็นอื่น / เหตุผลที่ไม่อนุมัติ (3–200 ตัวอักษร)" hidden></div>` : ''}
        ${myRole === 'head' && excRows.length ? `<div class="notice warn" style="margin:8px 0">${icon('triangle-alert', 'i16')}<div><b>คาบที่ขอข้อยกเว้น (เลือกครูต่างกลุ่มสาระ)</b> · ลงนามเห็นควรอนุญาต = อนุมัติข้อยกเว้น
          ${excRows.map((x) => `<div class="ssf-exc"><span>${esc(`${UI.fmtDate(x.day)} คาบ ${x.period} ม.${x.grade}/${x.room} · ${x.sub_name || ''}`)}${x.exc_reason ? ` · เหตุผล: ${esc(x.exc_reason)}${x.exc_note ? ` (${esc(x.exc_note)})` : ''}` : ''}</span>
            <button type="button" class="btn ghost sm" data-ssf-dexc="${esc(x.id)}">ไม่อนุมัติข้อยกเว้นคาบนี้</button></div>`).join('')}</div></div>` : ''}
        <div id="ssf-pad">${SignPad.field(myRole === 'row' ? 'ครูผู้รับแลก' : ROLE_TH[myRole])}</div>
        <div class="actions" style="flex-wrap:wrap"><button class="btn primary" id="ssf-sign">${icon('pen-line')}ลงลายมือชื่อ${myRole === 'row' ? ' (ตกลง)' : ''}</button>
          ${myRole === 'row' ? rowsMine.map((x) => `<button class="btn accent" data-ssf-reject="${esc(x.id)}">${icon('circle-x')}ปฏิเสธ${rowsMine.length > 1 ? ` คาบ ${esc(x.period)} ${esc(shortDay(x.day))}` : ''}</button>`).join('') : ''}</div></div></div>` : '';
    App.setPage('แบบจัดสอนแทน / แลกคาบ', `<div class="page-head acts-only"><div class="actions">
        ${c.arrange ? `<a class="btn ghost" href="#/sub/leave/${esc(l.id)}">${icon('arrow-left')}จัดคาบ</a>` : `<a class="btn ghost" href="#/sub">${icon('arrow-left')}จัดสอนแทน</a>`}
        <button class="btn secondary" id="ssf-print">${icon('printer')}พิมพ์ / PDF</button></div></div>
      <div class="card" style="margin-bottom:12px"><div class="card-body"><b>${esc(l.name || '')}</b> · ${esc(UI.fmtDate(l.from_date))}${l.to_date !== l.from_date ? ' – ' + esc(UI.fmtDate(l.to_date)) : ''} ${SUB.flowBadge(l.flow)}${status}</div></div>
      ${review}${signBox}<div class="card"><div class="card-body"><div class="sv-preview"><div class="svq ssf">${html}</div></div></div></div>`);
    $('#ssf-print').addEventListener('click', () => SUB.printSheet(`<div class="svq ssf">${html}</div>`));
    const pub = $('#ssf-pub');
    if (pub) pub.addEventListener('click', async () => {
      if (!(await UI.confirm('ประกาศแล้วครูแทน / ครูผู้รับแลก ผู้ขออนุญาต ได้รับแจ้งเตือนให้ลงชื่อ ยืนยันไหม?', { title: 'ยืนยันและประกาศ', ok: 'ประกาศ' }))) return;
      pub.disabled = true;
      try { await Store.rpc('ss_publish', { p_leave: l.id }); UI.toast('ประกาศแล้ว · ส่งแจ้งเตือนให้ลงชื่อแล้ว', 'success'); page(id); }
      catch (e) { UI.toast(e.message, 'error'); pub.disabled = false; }
    });
    const conf = $('#ssf-confirm');
    if (conf) {
      const cp = SignPad.pad($('#ssf-cpad'));
      conf.addEventListener('click', async () => {
        if (cp.empty()) return UI.toast('วาดลายมือชื่อผู้ขออนุญาตในกรอบก่อน', 'error');
        if (!(await UI.confirm('ยืนยันว่าไม่มีการเปลี่ยนแปลงแล้ว? ครูที่รับคาบได้รับแจ้งให้ลงชื่อรับทราบ และหัวหน้ากลุ่มสาระได้รับแจ้งให้ลงนาม', { title: 'ยืนยันแบบจัดสอนแทน', ok: 'ยืนยันและส่ง' }))) return;
        conf.disabled = true;
        try {
          const blob = await cp.blob();
          await Store.rpc('ss_publish', { p_leave: l.id });
          const f2 = await Store.rpc('ss_form', { p_leave: l.id });   // publishing raised the revision
          const path = `${l.id}/requester-${rand()}.jpg`;
          const { error } = await Store.sb.storage.from('ss-signs').upload(path, blob, { contentType: 'image/jpeg' });
          if (error) throw new Error('ยืนยันแล้ว แต่อัปโหลดลายมือชื่อไม่สำเร็จ ลงชื่อใหม่ในหน้านี้: ' + error.message);
          await Store.rpc('ss_sign', { p_leave: l.id, p_role: 'requester', p_item: null, p_decision: null, p_note: null, p_path: path, p_rev: f2.leave.rev });
          Store.driveSync(path, 'ss-signs');
          UI.toast('ยืนยันแล้ว · ส่งให้หัวหน้ากลุ่มสาระลงนามแล้ว', 'success'); page(id);
        } catch (err) { UI.toast(err.message, 'error'); page(id); }
      });
    }
    if (!myRole) return;
    const sp = SignPad.pad($('#ssf-pad')), note = $('#ssf-note');
    document.querySelectorAll('[name="ssf-dec"]').forEach((r) => r.addEventListener('change', () => { if (note && r.checked) note.hidden = r.value === 'allow'; }));
    // owner (19 Dec 2026): the partner / substitute may refuse a period with a reason; it goes back to รอจัด for the leave teacher
    document.querySelectorAll('[data-ssf-reject]').forEach((b) => b.addEventListener('click', () => {
      const x = rowsMine.find((r) => r.id === b.dataset.ssfReject);
      UI.dialog({
        title: x.kind === 'swap' ? 'ปฏิเสธการแลกคาบ' : 'ปฏิเสธคาบสอนแทน',
        body: `<div class="muted small" style="margin-bottom:8px">${esc(`${UI.fmtDate(x.day)} คาบ ${x.period} ม.${x.grade}/${x.room}`)} · คาบนี้จะกลับเป็น "รอจัด" และครูผู้ลาได้รับแจ้งเหตุผลเพื่อเลือกครูใหม่</div>
          <div class="field"><label>เหตุผล (ไม่บังคับ)</label><input class="input" name="note" maxlength="200" placeholder="เช่น ติดประชุมคาบนั้น"></div>`,
        submitLabel: 'ปฏิเสธ', submitClass: 'accent',
        onSubmit: async (v) => {
          await Store.rpc('ss_sign', { p_leave: l.id, p_role: 'row', p_item: x.id, p_decision: 'deny', p_note: v.note || null, p_path: null, p_rev: l.rev });
          UI.toast('ปฏิเสธแล้ว · แจ้งครูผู้ลาแล้ว', 'success'); page(id);
        },
      });
    }));
    // owner (19 Dec 2026): the head turns down the exception of ONE period; only that period goes back, the others keep their signatures
    document.querySelectorAll('[data-ssf-dexc]').forEach((b) => b.addEventListener('click', () => {
      const x = excRows.find((r) => r.id === b.dataset.ssfDexc);
      UI.dialog({
        title: 'ไม่อนุมัติข้อยกเว้น',
        body: `<div class="muted small" style="margin-bottom:8px">${esc(`${UI.fmtDate(x.day)} คาบ ${x.period} ม.${x.grade}/${x.room}`)} · คาบนี้จะกลับเป็น "รอจัด" ครูผู้ลาได้รับแจ้งให้เลือกครูใหม่ คาบอื่นคงไว้</div>
          <div class="field"><label>เหตุผล (ไม่บังคับ)</label><input class="input" name="note" maxlength="200"></div>`,
        submitLabel: 'ไม่อนุมัติข้อยกเว้น', submitClass: 'accent',
        onSubmit: async (v) => {
          await Store.rpc('ss_sign', { p_leave: l.id, p_role: 'head', p_item: x.id, p_decision: 'deny_exc', p_note: v.note || null, p_path: null, p_rev: l.rev });
          UI.toast('ส่งคาบนี้กลับให้ครูผู้ลาเลือกใหม่แล้ว', 'success'); page(id);
        },
      });
    }));
    $('#ssf-sign').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      const dec = (document.querySelector('[name="ssf-dec"]:checked') || {}).value || null;
      if (dec === 'deny') {   // ไม่อนุมัติ: no signature, back to the teacher
        if (!note || note.value.trim().length < 3) return UI.toast('ระบุเหตุผลที่ไม่อนุมัติ 3–200 ตัวอักษร', 'error');
        if (!(await UI.confirm('ส่งกลับให้ครูผู้ลาแก้ไข ลายมือชื่อที่ลงไว้แล้วในแบบฟอร์มนี้จะถูกล้าง และครูที่รับคาบได้รับแจ้งว่าไม่อนุมัติ', { title: 'ไม่อนุมัติ', ok: 'ไม่อนุมัติ · ส่งกลับ', tone: 'danger' }))) return;
        b.disabled = true;
        try { await Store.rpc('ss_sign', { p_leave: l.id, p_role: myRole, p_item: null, p_decision: 'deny', p_note: note.value, p_path: null, p_rev: l.rev }); UI.toast('ส่งกลับให้ครูแก้ไขแล้ว', 'success'); page(id); }
        catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
        return;
      }
      if (sp.empty()) return UI.toast('วาดลายมือชื่อในกรอบก่อน', 'error');
      if (dec === 'other' && (!note || note.value.trim().length < 3)) return UI.toast('ระบุความเห็นอื่น 3–200 ตัวอักษร', 'error');
      b.disabled = true;
      try {
        const blob = await sp.blob();
        const parts = myRole === 'row' ? rowsMine.map((x) => x.id) : [myRole];
        for (const part of parts) {
          const path = `${l.id}/${part}-${rand()}.jpg`;
          const { error } = await Store.sb.storage.from('ss-signs').upload(path, blob, { contentType: 'image/jpeg' });
          if (error) throw new Error('อัปโหลดลายมือชื่อไม่สำเร็จ: ' + error.message);
          await Store.rpc('ss_sign', { p_leave: l.id, p_role: myRole === 'row' ? 'row' : myRole, p_item: myRole === 'row' ? part : null, p_decision: dec, p_note: note ? note.value : null, p_path: path, p_rev: l.rev });
          Store.driveSync(path, 'ss-signs');
        }
        UI.toast('ลงลายมือชื่อแล้ว', 'success'); page(id);
      } catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
    });
  }

  window.SUBF = { page, sheet, _test: { sizes, layoutOf, sheet } };
})();
