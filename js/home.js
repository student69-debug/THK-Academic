/* THK-Academic · หน้าแรก: greeting, 4 number cards, charts of this term's supervision, today's substitute periods,
   then the supervision lists (SV.homeParts). Data = what the person may already read (RLS decides); nothing new is fetched
   except this term's checks, shared with the results page (SV.termList). Every value from the database goes through esc(). */
(function () {
  const { esc, icon } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);   // Bangkok date
  const DAY = 864e5;

  /* ---------- pure helpers (tests/run.mjs) ---------- */
  // checks per week, the last n weeks ending with the week of `t` (weeks start Monday); cancelled left out
  function weekCounts(checks, t, n = 8) {
    const d = new Date(t + 'T00:00:00Z'), mon = Date.parse(t + 'T00:00:00Z') - ((d.getUTCDay() + 6) % 7) * DAY;
    const out = Array.from({ length: n }, (_, i) => ({ from: new Date(mon - (n - 1 - i) * 7 * DAY).toISOString().slice(0, 10), n: 0 }));
    checks.forEach((c) => {
      if (c.status === 'cancelled') return;
      const k = Math.floor((Date.parse(c.at_date + 'T00:00:00Z') - (mon - (n - 1) * 7 * DAY)) / (7 * DAY));
      if (k >= 0 && k < n) out[k].n++;
    });
    return out;
  }
  // header line "แผนก <กลุ่มสาระ> - <ตำแหน่ง>": executives = ผู้บริหาร; either part may be missing
  const roleLine = (p) => [(p.role === 'executive' ? 'ผู้บริหาร' : p.dept) ? 'แผนก ' + (p.role === 'executive' ? 'ผู้บริหาร' : p.dept) : '', p.position || ''].filter(Boolean).join(' - ');
  // distinct rooms with at least one live check
  const roomsDone = (checks) => new Set(checks.filter((c) => c.status !== 'cancelled').map((c) => c.room_code)).size;

  /* ---------- drawing ---------- */
  const kpi = (tone, label, val, unit, hint, href) => `<a class="kpi ${tone}" href="${esc(href)}"><div class="kpi-l">${esc(label)}</div>
    <div class="kpi-v">${val}${unit ? `<small> ${esc(unit)}</small>` : ''}</div><div class="kpi-h">${hint}</div></a>`;
  const loading = '<span class="muted" aria-label="กำลังโหลด">…</span>';
  const ST = { waiting: ['รอจัด', 'b-warning'], assigned: ['จัดแล้ว', 'b-success'], none: ['ไม่จัดครูแทน', 'b-neutral'] };

  function gauge(pct) {
    const c = 2 * Math.PI * 54, d = Math.round(c * Math.min(1, pct) * 10) / 10;
    return `<svg class="hm-gauge" role="img" aria-label="นิเทศแล้ว ${Math.round(pct * 100)} เปอร์เซ็นต์ของห้องทั้งหมด" width="140" height="140" viewBox="0 0 140 140">
      <circle cx="70" cy="70" r="54" fill="none" stroke="var(--ink-100)" stroke-width="14"/>
      <circle cx="70" cy="70" r="54" fill="none" stroke="var(--navy-800)" stroke-width="14" stroke-linecap="round" stroke-dasharray="${d} ${Math.ceil(c)}" transform="rotate(-90 70 70)"/>
      <text x="70" y="79" text-anchor="middle" font-family="Kanit,sans-serif" font-size="28" fill="var(--ink-900)">${Math.round(pct * 100)}%</text></svg>`;
  }
  function charts(checks) {
    const S = Store, active = S.rooms.filter((r) => r.active).length, done = roomsDone(checks), t = today();
    const wk = weekCounts(checks, t), max = Math.max(1, ...wk.map((w) => w.n));
    const asp = (SV.summary(checks, (S.settings && S.settings.form) || []).aspects || []), amax = Math.max(1, ...asp.map((a) => a.bad));
    const g = S.seesAll() && active ? `<div class="card hm-chart"><h3>นิเทศครบแล้ว</h3><div class="hm-gwrap">${gauge(done / active)}
      <div class="muted small hm-glines"><div>ห้องทั้งหมด ${active}</div><div>นิเทศแล้ว ${done}</div><div>ยังไม่ได้นิเทศ ${Math.max(0, active - done)}</div></div></div></div>` : '';
    const bars = `<div class="card hm-chart"><h3>ใบนิเทศ รายสัปดาห์</h3><div class="hm-bars" role="img" aria-label="จำนวนใบนิเทศ 8 สัปดาห์ล่าสุด ${wk.map((w) => w.n).join(', ')}">
      ${wk.map((w, i) => `<div class="hm-bar"><span class="small">${w.n}</span><i style="height:${Math.round(w.n / max * 100)}px"${i === wk.length - 1 ? ' class="now"' : ''}></i><span class="small muted">${esc(UI.fmtDate(w.from).replace(/ \d{4}$/, ''))}</span></div>`).join('')}</div></div>`;
    const aspects = `<div class="card hm-chart"><h3>ห้องที่พบปัญหา ตามด้าน</h3>${asp.length ? asp.map((a) => `<div class="hm-arow"><span title="${esc(a.title)}">${esc(a.title)}</span>
      <div class="hm-track"><i style="width:${Math.round(a.bad / amax * 100)}%"></i></div><b>${a.bad}</b></div>`).join('') : UI.empty('ยังไม่มีแบบนิเทศ', 'list-checks')}</div>`;
    return g + bars + aspects;
  }
  function subsCard(rows) {
    const list = rows.slice().sort((a, b) => a.period - b.period || String(a.grade).localeCompare(String(b.grade)));
    const badge = (s) => { const [t, c] = ST[s] || [s, 'b-neutral']; return `<span class="badge ${c}">${esc(t)}</span>`; };
    return `<div class="card"><div class="card-head"><h3>${icon('user-round-check')} สอนแทนวันนี้</h3><div class="actions"><a class="btn secondary sm" href="#/sub">ดูทั้งหมด ${icon('arrow-right', 'i16')}</a></div></div><div class="card-body">
      ${list.length ? `<div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>คาบ</th><th>ห้อง</th><th>วิชา</th><th>ครูที่ลา</th><th>ครูแทน</th><th>สถานะ</th></tr></thead><tbody>
      ${list.slice(0, 8).map((r) => `<tr><td>${esc(r.period)}</td><td>ม.${esc(r.grade)}/${esc(r.room)}</td><td>${esc(r.subject || '-')}</td><td>${esc(r.orig_name || '')}</td><td>${r.sub_name ? `<b>${esc(r.sub_name)}</b>` : '-'}</td><td>${badge(r.status)}</td></tr>`).join('')}
      </tbody></table></div>${list.length > 8 ? `<div class="muted small" style="margin-top:8px">และอีก ${list.length - 8} คาบ</div>` : ''}` : UI.empty('วันนี้ไม่มีคาบสอนแทน', 'calendar-check')}</div></div>`;
  }

  function render() {
    const S = Store, me = S.profile.id, all = S.seesAll(), st = S.settings;
    const subs = S.subsToday.filter((r) => r.status !== 'cancelled');
    const wait = S.recent.filter((c) => c.status === 'open' && (c.homes || []).some((h) => S.myHomes.includes(h)));
    const openAll = S.recent.filter((c) => c.status === 'open').length;
    const mySubs = subs.filter((r) => r.status === 'assigned' && r.sub_user === me).length;
    const away = new Set(subs.map((r) => r.orig_user)).size, toPick = subs.filter((r) => r.status === 'waiting').length;
    const date = new Date().toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const cards = [
      all ? kpi('t1', 'ห้องที่นิเทศแล้ว', `<span id="hm-done">${loading}</span>`, `/ ${S.rooms.filter((r) => r.active).length} ห้อง`, `ภาคเรียน ${esc(st ? st.term : '-')}`, '#/sv/results')
        : kpi('t1', 'ที่ฉันนิเทศ ภาคเรียนนี้', `<span id="hm-mine">${loading}</span>`, 'ครั้ง', `ภาคเรียน ${esc(st ? st.term : '-')}`, '#/sv/results'),
      all ? kpi('t4', 'พบปัญหา ยังไม่แก้', openAll, 'ห้อง', 'รอครูประจำห้องแก้ไข', '#/sv/results?st=open')
        : kpi('t4', 'ห้องประจำของฉัน รอแก้ไข', wait.length, 'เรื่อง', S.myHomes.length ? 'จากใบนิเทศห้องประจำของฉัน' : 'คุณไม่มีห้องประจำ', '#/sv/results?st=open'),
      kpi('t3', 'คาบสอนแทนวันนี้', subs.length, 'คาบ', toPick ? `รอจัดครูแทน ${toPick} คาบ` : 'จัดครบแล้ว', '#/sub'),
      S.arranger || all ? kpi('t2', 'ครูลา / ไปราชการวันนี้', away, 'คน', 'เฉพาะครูที่มีคาบสอน', '#/sub')
        : kpi('t2', 'คาบสอนแทนของฉันวันนี้', mySubs, 'คาบ', mySubs ? 'ดูห้องและเวลาที่ สอนแทนของฉัน' : 'วันนี้ไม่มี', '#/sub/mine'),
    ].join('');
    App.setPage('หน้าแรก', `${CL.bar(['#/', 'ภาพรวม'], '#/?tab=history', false)}<div style="margin-top:12px"></div>${window.Push ? Push.slot() : ''}
      <div class="hm-hello"><div class="hm-me"><button type="button" class="hm-avbtn" data-action="my-photo" aria-label="เปลี่ยนรูปโปรไฟล์">${UI.staffAvatar(me, S.profile.name, 'hm-av')}</button>
        <div class="hm-me-t"><h2>สวัสดี, ${esc(S.profile.name)}</h2>
          <div class="hm-pos">${roleLine(S.profile) ? `<span>${esc(roleLine(S.profile))}</span>` : '<span class="muted">ยังไม่ได้ตั้งตำแหน่ง</span>'}
            <button type="button" class="btn ghost sm hm-pos-edit" data-hm-pos aria-label="แก้ไขตำแหน่งของฉัน" title="แก้ไขตำแหน่งของฉัน">${icon('pencil', 'i16')}${S.profile.position ? '' : 'ตั้งตำแหน่ง'}</button></div>
          <div class="hm-school">โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</div><div class="muted small">${esc(date)}</div></div></div>
        ${S.canWrite() ? `<div class="actions"><a class="btn primary" href="#/sv/new">${icon('clipboard-check')}นิเทศบรรยากาศห้องเรียน</a><a class="btn secondary" href="#/sv/results">${icon('chart-column')}ผลการนิเทศ</a></div>` : ''}</div>
      ${News.homeHtml()}
      <section class="hm-kpis" aria-label="ตัวเลขสรุป">${cards}</section>
      <section class="hm-charts" id="hm-charts"><div class="card hm-chart"><div class="card-body muted">กำลังโหลดกราฟ…</div></div></section>
      ${subsCard(subs)}
      ${SV.homeParts()}`);
    UI.hydratePhotos($('.hm-me'));
    News.homeFill();
    $('[data-hm-pos]').addEventListener('click', positionDialog);
    if (!st) return void ($('#hm-charts').innerHTML = '');
    const seq = (render.seq = (render.seq || 0) + 1);
    SV.termList(st.term).then((checks) => {
      if (seq !== render.seq || !$('#hm-charts')) return;   // another page (or a newer home) is showing
      const d = $('#hm-done'), m = $('#hm-mine');
      if (d) d.textContent = String(roomsDone(checks));
      if (m) m.textContent = String(checks.filter((c) => c.by_user === me && c.status !== 'cancelled').length);
      $('#hm-charts').innerHTML = charts(checks);
    }).catch((e) => { if ($('#hm-charts')) $('#hm-charts').innerHTML = `<div class="card hm-chart"><div class="card-body">${UI.empty('โหลดกราฟไม่สำเร็จ: ' + (e.message || e), 'triangle-alert')}</div></div>`; });
  }

  // each person sets their own position (acad_position_set: own row only, ≤ 100 characters, logged)
  function positionDialog() {
    const P = Store.profile;
    UI.dialog({ title: 'ตำแหน่งของฉัน', size: 'sm', submitLabel: 'บันทึก',
      body: `<div class="field"><label>ตำแหน่ง (แสดงที่หน้าแรกต่อจากกลุ่มสาระ)</label>
        <input class="input" name="position" maxlength="100" value="${esc(P.position)}" placeholder="เช่น ครูผู้สอน, หัวหน้ากลุ่มสาระ…, รองผู้อำนวยการกลุ่มบริหารวิชาการ"></div>
        <div class="muted small">กลุ่มสาระมาจากเมนู จัดสอนแทน → ตั้งค่า · เว้นว่างแล้วบันทึก = ลบตำแหน่ง</div>`,
      onSubmit: async (v) => {
        const r = await Store.rpc('acad_position_set', { p_position: v.position || '' });
        P.position = (r && r.position) || '';
        render();
      } });
  }

  window.Home = { render, _test: { weekCounts, roomsDone, roleLine } };
})();
