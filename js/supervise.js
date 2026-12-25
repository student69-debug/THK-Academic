/* THK-Academic · นิเทศบรรยากาศห้องเรียน: form, check page + A4 report, results + Excel, settings.
   Pure helpers are on SV._test (tests/run.mjs). Every value from the database goes through esc(). */
(function () {
  const { esc, icon, fmtDate } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const ST = { ok: ['ปกติ', 'b-success'], open: ['พบปัญหา · รอแก้ไข', 'b-danger'], fixed: ['แก้ไขแล้ว', 'b-info'], cancelled: ['ยกเลิก', 'b-neutral'] };
  const badge = (s) => `<span class="badge ${(ST[s] || ['', 'b-neutral'])[1]}">${esc((ST[s] || [s])[0])}</span>`;
  const pic = (p, attrs = 'alt="" loading="lazy"') => UI.picImg('sv-photos', p, attrs);
  let termCache = null;   // checks of one term for the results page; dropped after any change
  const pending = new Map();   // check id → photo blobs that failed to send (this session only)
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);   // Bangkok date
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const homesText = (h) => (h && h.length ? 'ห้องประจำ ' + h.map((x) => 'ม.' + x).join(', ') : 'ห้องพิเศษ (ไม่มีห้องประจำ)');
  const roomLabel = (r) => `${r.code}${r.name ? ' ' + r.name : ''}${r.homes && r.homes.length ? ' · ' + r.homes.map((x) => 'ม.' + x).join(' ') : ''}`;

  /* ---------- pure helpers ---------- */
  // picks of one aspect = { optionId: {count, other} }; an "all fine" option stands alone
  function togglePick(aspect, picks, optionId) {
    const out = { ...picks }, opt = aspect.options.find((o) => o.id === optionId);
    if (!opt) return out;
    if (out[optionId]) { delete out[optionId]; return out; }
    if (opt.all) return { [optionId]: {} };
    aspect.options.forEach((o) => { if (o.all) delete out[o.id]; });
    out[optionId] = {};
    return out;
  }
  const statusOf = (items) => (items.some((a) => (a.picks || []).some((p) => !p.ok)) ? 'open' : 'ok');
  function formErrors(form, picks) {
    const err = [];
    form.forEach((a) => {
      const mine = picks[a.id] || {}, ids = Object.keys(mine);
      if (!ids.length) { err.push(`ยังไม่ได้เลือกด้าน "${a.title}"`); return; }
      ids.forEach((id) => {
        const o = a.options.find((x) => x.id === id) || {}, v = mine[id] || {};
        if (o.count_unit && !(/^\d{1,2}$/.test(String(v.count || '')) && v.count >= 1)) err.push(`ใส่จำนวน "${o.label}" (1–99 ${o.count_unit})`);
        if (o.other && !String(v.other || '').trim()) err.push(`ระบุรายละเอียด "อื่น ๆ" ในด้าน "${a.title}"`);
        if (o.other && String(v.other || '').trim().length > 300) err.push('รายละเอียด "อื่น ๆ" ยาวเกิน 300 ตัวอักษร');
      });
    });
    return err;
  }
  // per aspect: rooms fine / with a problem; broken things with a unit summed (cancelled checks left out)
  function summary(checks, form) {
    const live = checks.filter((c) => c.status !== 'cancelled'), aspects = form.map((a) => ({ id: a.id, title: a.title, ok: 0, bad: 0 })), broken = new Map();
    live.forEach((c) => (c.items || []).forEach((it) => {
      const a = aspects.find((x) => x.id === it.id);
      if (a) { if (it.ok) a.ok++; else a.bad++; }
      (it.picks || []).forEach((p) => {
        if (!p.unit || !p.count) return;
        const k = p.label + '|' + p.unit, b = broken.get(k) || { label: p.label, unit: p.unit, total: 0, rooms: [] };
        b.total += Number(p.count); if (!b.rooms.includes(c.room_code)) b.rooms.push(c.room_code);
        broken.set(k, b);
      });
    }));
    return { aspects, broken: [...broken.values()].sort((x, y) => y.total - x.total) };
  }
  const pickText = (p) => p.label + (p.count ? ` ${p.count} ${p.unit || ''}` : '') + (p.other ? `: ${p.other}` : '');

  /* ---------- home (the lower part; js/home.js draws the cards and charts above it) ---------- */
  function homeParts() {
    const S = Store, me = S.profile.id, st = S.settings, t = today();
    const open = !!st && t >= st.open_from && t <= st.open_to;
    const wait = S.recent.filter((c) => c.status === 'open' && (c.homes || []).some((h) => S.myHomes.includes(h)));
    const mine = S.recent.filter((c) => c.by_user === me);
    const row = (c) => `<tr><td>${fmtDate(c.at_date)}${c.at_time ? ` <span class="muted small">${esc(c.at_time.slice(0, 5))}</span>` : ''}</td><td>${esc(c.room_code)}<div class="muted small">${esc(homesText(c.homes))}</div></td><td>${esc(c.by_name)}</td><td>${badge(c.status)}</td><td><a class="btn ${c.status === 'open' ? 'primary' : 'secondary'} sm" href="#/sv/${esc(c.id)}">${icon(c.status === 'open' ? 'arrow-right' : 'eye', 'i16')}เปิดดู</a></td></tr>`;
    const table = (l, empty) => (l.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>ห้อง</th><th>ผู้นิเทศ</th><th>สถานะ</th><th></th></tr></thead><tbody>${l.map(row).join('')}</tbody></table></div>` : UI.empty(empty, 'inbox'));
    return `<div class="notice ${open ? 'info' : 'warn'}">${icon('calendar', 'i16')}<div>นิเทศบรรยากาศห้องเรียน ภาคเรียน ${esc(st ? st.term : '-')} · ${open ? 'เปิดอยู่' : 'ยังไม่เปิด / ปิดแล้ว'} (${st ? fmtDate(st.open_from) + ' – ' + fmtDate(st.open_to) : '-'})</div></div>
      ${S.myHomes.length ? `<div class="card"><div class="card-head"><h3>${icon('bell-ring')} ห้องประจำของฉันที่พบเรื่องต้องปรับปรุง</h3></div><div class="card-body">${table(wait, 'ไม่มีเรื่องที่รอแก้ไข')}</div></div>` : ''}
      <div class="card"><div class="card-head"><h3>${icon('history')} ที่ฉันนิเทศล่าสุด</h3></div><div class="card-body">${table(mine.slice(0, 30), 'ยังไม่ได้นิเทศ · กด "นิเทศบรรยากาศห้องเรียน" เพื่อเริ่ม')}</div></div>`;
  }
  // checks of one term, shared with the results page (same cache, dropped after any change)
  async function termList(term) {
    if (!termCache || termCache.term !== term) termCache = { term, list: await Store.termChecks(term) };
    return termCache.list;
  }

  /* ---------- form ---------- */
  let formUrls = [];   // blob previews of the open form / fix dialog, freed when the next one opens
  function form() {
    const S = Store, st = S.settings;
    if (!st) return App.setPage('นิเทศบรรยากาศห้องเรียน', `<div class="card"><div class="card-body">${UI.empty('ผู้ดูแลยังไม่ได้ตั้งค่าแบบนิเทศ', 'settings')}</div></div>`);
    const id = crypto.randomUUID(), F = st.form, picks = {}, adv = new Set();
    formUrls.forEach((u) => URL.revokeObjectURL(u)); formUrls = [];   // previews of a form left without saving
    let photos = [];
    const t = today(), now = new Date(Date.now() + 7 * 36e5).toISOString().slice(11, 16), pos = S.ls.get('sv-pos') || '';
    const open = t >= st.open_from && t <= st.open_to;
    const active = S.rooms.filter((r) => r.active);
    App.setPage('นิเทศบรรยากาศห้องเรียน', `${CL.bar(['#/sv/new', 'บันทึกนิเทศ'], '#/sv/results?tab=history', false)}<form class="card" id="sv-form" novalidate style="margin-top:12px"><div class="card-body">
      ${open ? '' : `<div class="notice warn" style="margin-bottom:12px">${icon('calendar-x', 'i16')}<div>ยังไม่เปิด / ปิดการนิเทศแล้ว (${fmtDate(st.open_from)} – ${fmtDate(st.open_to)})${S.isAdmin('sv') ? ' · ผู้ดูแลบันทึกนอกช่วงได้' : ' · บันทึกไม่ได้'}</div></div>`}
      <div class="form-grid">
        <div class="field full"><label>ห้องที่นิเทศ <span class="req">*</span></label><input class="input" id="sv-room" list="sv-rooms" autocomplete="off" placeholder="พิมพ์เลขห้อง หรือ ม.1/1" required>
          <datalist id="sv-rooms">${active.map((r) => `<option value="${esc(roomLabel(r))}"></option>`).join('')}</datalist><div class="sv-hint" id="sv-hint"></div></div>
        <div class="field"><label>วันที่ <span class="req">*</span></label><input class="input" type="date" id="sv-date" value="${t}" min="${addDays(t, -7)}" max="${t}" required></div>
        <div class="field"><label>เวลา</label><input class="input" type="time" id="sv-time" value="${now}"></div>
        <div class="field full"><label>ผู้นิเทศ</label><input class="input" value="${esc(S.profile.name)}" disabled></div>
        <div class="field full"><label>ตำแหน่งผู้นิเทศ <span class="req">*</span></label><div class="sv-chips" id="sv-pos">${(st.positions || []).map((p) => `<label class="sv-chip ${p === pos ? 'on' : ''}"><input type="radio" name="position" value="${esc(p)}" ${p === pos ? 'checked' : ''}>${esc(p)}</label>`).join('')}</div></div>
      </div>
      <h3 style="margin:20px 0 10px">${icon('list-checks')} ผลการนิเทศ 5 ด้าน</h3>
      <div id="sv-aspects">${F.map((a, i) => `<div class="sv-aspect" data-a="${esc(a.id)}"><h4>${i + 1}. ${esc(a.title)}</h4><div class="sv-chips">${a.options.map((o) => `<button type="button" class="sv-chip ${o.ok ? 'ok' : 'bad'}" data-o="${esc(o.id)}" aria-pressed="false">${esc(o.label)}</button>`).join('')}</div><div class="sv-extra"></div></div>`).join('')}</div>
      <h3 style="margin:20px 0 10px">${icon('message-square-text')} ข้อเสนอแนะ</h3>
      <div class="sv-chips" id="sv-adv">${(st.advice || []).map((a) => `<button type="button" class="sv-chip" data-v="${esc(a.id)}" aria-pressed="false">${esc(a.label)}</button>`).join('')}</div>
      <div class="field" style="margin-top:10px"><label>ข้อเสนอแนะเพิ่มเติม</label><textarea class="input" id="sv-note" rows="3" maxlength="1000"></textarea></div>
      <h3 style="margin:20px 0 10px">${icon('camera')} รูปประกอบ (ไม่เกิน 6 รูป)</h3>
      <div class="sv-photos" id="sv-ph"></div>
      <label class="btn secondary" style="margin-top:8px;width:max-content;min-height:44px">${icon('camera', 'i16')}ถ่าย / เลือกรูป<input type="file" accept="image/*" multiple hidden id="sv-file"></label>
      <div class="actions sv-actions" style="justify-content:flex-end;flex-wrap:wrap;margin-top:20px"><a class="btn ghost" href="#/">ยกเลิก</a><button type="submit" class="btn primary">${icon('save', 'i16')}บันทึกผลการนิเทศ</button></div>
    </div></form>`);
    const f = $('#sv-form'), roomIn = $('#sv-room');
    const findRoom = () => { const v = roomIn.value.trim(); if (!v) return null; const code = v.split(' ')[0]; return active.find((r) => r.code === code)
      || active.find((r) => (r.homes || []).some((h) => v.replace(/^ม\.?/, '') === h)) || null; };
    let hintSeq = 0;
    roomIn.addEventListener('change', async () => {
      const r = findRoom(), box = $('#sv-hint'), seq = ++hintSeq;
      if (!r) { box.textContent = roomIn.value.trim() ? 'ไม่พบห้องนี้ในรายชื่อห้องที่นิเทศ' : ''; return; }
      roomIn.value = roomLabel(r);
      box.textContent = [r.building, homesText(r.homes)].filter(Boolean).join(' · ');
      if (!(r.homes || []).length) return;
      try { const ppl = await Store.rpc('sv_room_people', { p_code: r.code }); if (seq === hintSeq && ppl && ppl.length) box.textContent += ' · ครูที่ปรึกษา ' + ppl.map((p) => p.name).join(', '); } catch (e) { /* hint only */ }
    });
    $('#sv-pos').addEventListener('change', () => $('#sv-pos').querySelectorAll('.sv-chip').forEach((c) => c.classList.toggle('on', c.querySelector('input').checked)));
    const drawAspect = (box) => {
      const a = F.find((x) => x.id === box.dataset.a), mine = picks[a.id] || {};
      box.querySelectorAll('[data-o]').forEach((b) => { const on = !!mine[b.dataset.o]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      box.querySelector('.sv-extra').innerHTML = a.options.filter((o) => mine[o.id] && (o.count_unit || o.other)).map((o) => o.count_unit
        ? `<div class="field"><label>${esc(o.label)} (${esc(o.count_unit)})</label><input class="input" data-c="${esc(o.id)}" type="number" inputmode="numeric" min="1" max="99" value="${esc(mine[o.id].count || '')}"></div>`
        : `<div class="field other" style="flex:1 1 260px"><label>อื่น ๆ (ระบุ)</label><input class="input" data-x="${esc(o.id)}" maxlength="300" value="${esc(mine[o.id].other || '')}"></div>`).join('');
      box.classList.remove('miss');
    };
    $('#sv-aspects').addEventListener('click', (e) => {
      const b = e.target.closest('[data-o]'); if (!b) return;
      const box = b.closest('.sv-aspect'), a = F.find((x) => x.id === box.dataset.a);
      picks[a.id] = togglePick(a, picks[a.id] || {}, b.dataset.o); drawAspect(box);
      const nx = box.querySelector('[data-c],[data-x]'); if (nx && !nx.value) nx.focus();
    });
    $('#sv-aspects').addEventListener('input', (e) => {
      const box = e.target.closest('.sv-aspect'); if (!box) return;
      const m = picks[box.dataset.a] || {};
      if (e.target.dataset.c && m[e.target.dataset.c]) m[e.target.dataset.c].count = Number(e.target.value) || '';
      if (e.target.dataset.x && m[e.target.dataset.x]) m[e.target.dataset.x].other = e.target.value;
    });
    $('#sv-adv').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; const v = b.dataset.v; if (adv.has(v)) adv.delete(v); else adv.add(v); b.classList.toggle('on', adv.has(v)); b.setAttribute('aria-pressed', adv.has(v)); });
    const drawPh = () => {
      $('#sv-ph').innerHTML = photos.map((p, i) => `<span class="sv-ph"><img src="${p.url}" alt="รูปที่ ${i + 1}"><button type="button" data-rm="${i}" aria-label="เอารูปออก">✕</button></span>`).join('') || '<span class="muted small">ยังไม่มีรูป</span>';
      $('#sv-ph').querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { URL.revokeObjectURL(photos[b.dataset.rm].url); photos.splice(Number(b.dataset.rm), 1); drawPh(); }));
    };
    drawPh();
    $('#sv-file').addEventListener('change', async (e) => {
      const files = [...e.target.files]; e.target.value = '';
      if (photos.length + files.length > 6) UI.toast('แนบรูปได้ไม่เกิน 6 รูป', 'error');
      for (const file of files.slice(0, 6 - photos.length)) {
        try { const blob = await UI.shrinkImage(file, 1280, 0.82); const url = URL.createObjectURL(blob); formUrls.push(url); photos.push({ blob, url }); } catch (err) { UI.toast('อ่านรูปไม่ได้', 'error'); }
      }
      drawPh();
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = findRoom(), date = $('#sv-date').value, position = (f.querySelector('[name=position]:checked') || {}).value;
      const err = [];
      if (!r) err.push('เลือกห้องที่นิเทศจากรายการ');
      if (!date || date > t || date < addDays(t, -7)) err.push('วันที่นิเทศต้องเป็นวันนี้หรือย้อนหลังไม่เกิน 7 วัน');
      if (!position) err.push('เลือกตำแหน่งผู้นิเทศ');
      const fe = formErrors(F, picks); err.push(...fe);
      F.forEach((a) => { if (!Object.keys(picks[a.id] || {}).length) f.querySelector(`[data-a="${a.id}"]`).classList.add('miss'); });
      if (err.length) { UI.toast(err[0] + (err.length > 1 ? ` (และอีก ${err.length - 1} ข้อ)` : ''), 'error'); return; }
      if (S.recent.some((c) => c.by_user === S.profile.id && c.room_code === r.code && c.at_date === date && c.status !== 'cancelled')
        && !(await UI.confirm(`คุณบันทึกห้อง ${r.code} วันนี้ไปแล้ว บันทึกอีกใบไหม`, { title: 'บันทึกซ้ำ', ok: 'บันทึกอีกใบ', tone: 'warn' }))) return;
      S.ls.set('sv-pos', position);
      const btn = f.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'กำลังบันทึก…';
      const p = { id, room: r.code, date, time: $('#sv-time').value, position, advice: [...adv], advice_note: $('#sv-note').value,
        picks: Object.fromEntries(F.map((a) => [a.id, Object.entries(picks[a.id] || {}).map(([oid, v]) => ({ id: oid, count: v.count || null, other: v.other || null }))])) };
      try { await S.rpc('sv_room_save', { p }); } catch (err2) { btn.disabled = false; btn.innerHTML = `${icon('save', 'i16')}บันทึกผลการนิเทศ`; UI.refreshIcons(); UI.toast('บันทึกไม่สำเร็จ: ' + err2.message, 'error'); return; }
      const left = await sendPhotos(id, photos.map((x) => x.blob));
      if (left.length) pending.set(id, left);
      termCache = null;
      await S.loadRecent().catch(() => {});
      UI.toast(left.length ? `บันทึกผลแล้ว แต่รูปยังส่งไม่ครบ ${left.length} รูป · กดลองส่งใหม่ในใบนี้` : 'บันทึกผลการนิเทศแล้ว', left.length ? 'error' : 'success');
      location.hash = '#/sv/' + id;
    });
  }
  // upload one by one, then attach what arrived; returns the blobs that did not make it
  async function sendPhotos(id, blobs) {
    const paths = [], left = [];
    for (const b of blobs) { try { paths.push(await Store.upload(id, 'p', b)); } catch (e) { left.push(b); } }
    if (paths.length) {
      try { await Store.rpc('sv_room_photos', { p_id: id, p_paths: paths }); paths.forEach((p) => Store.driveSync(p)); } catch (e) { return blobs; }
    }
    return left;
  }

  /* ---------- check page ---------- */
  const canFix = (c) => c.status === 'open' && Store.canWrite() && (Store.leader || c.by_user === Store.profile.id || (c.homes || []).some((h) => Store.myHomes.includes(h)));
  async function detail(id) {
    App.setPage('ผลการนิเทศ', `<div class="card"><div class="card-body">กำลังโหลด…</div></div>`);
    let c;
    try { c = await Store.check(id); } catch (e) { return UI.toast(e.message, 'error'); }
    if (!c) return App.setPage('ไม่พบรายการ', `<div class="card"><div class="card-body">${UI.empty('ไม่พบใบนี้ หรือคุณไม่มีสิทธิ์ดู', 'search-x')}</div></div>`);
    const kv = (k, v) => (v ? `<div>${esc(k)}</div><div>${v}</div>` : '');
    const mineLeft = pending.get(c.id) || [];
    const btns = [`<button class="btn primary" data-a="report">${icon('file-text', 'i16')}ใบรายงาน / พิมพ์ / PDF</button>`];
    if (canFix(c)) btns.push(`<button class="btn green" data-a="fix">${icon('circle-check', 'i16')}แก้ไขแล้ว</button>`);
    if (mineLeft.length && c.by_user === Store.profile.id) btns.push(`<button class="btn amber" data-a="retry">${icon('refresh-cw', 'i16')}ลองส่งรูปใหม่ (${mineLeft.length})</button>`);
    if (Store.isAdmin('sv') && c.status !== 'cancelled') btns.push(`<button class="btn ghost" data-a="cancel">${icon('ban', 'i16')}ยกเลิกใบนี้</button>`);
    const ACT = { save: 'บันทึกผลการนิเทศ', fix: 'แก้ไขแล้ว', cancel: 'ยกเลิก' };
    App.setPage('ผลการนิเทศห้อง ' + c.room_code, `${CL.bar(['#/sv/' + c.id, 'ใบนิเทศห้อง ' + c.room_code], '#/sv/results?tab=history', false)}<div class="page-head acts-only" style="margin-top:12px"><div class="actions sv-actions" style="flex-wrap:wrap">${btns.join('')}</div></div>
      ${mineLeft.length ? `<div class="notice warn">${icon('image-off', 'i16')}<div>รูปยังส่งไม่ครบ ${mineLeft.length} รูป · กด "ลองส่งรูปใหม่" (ต้องเปิดหน้านี้ค้างไว้ ถ้าปิดหน้าไปรูปที่ค้างจะหาย)</div></div>` : ''}
      <div class="card" style="margin-top:12px"><div class="card-head"><h3>${icon('door-open')} ห้อง ${esc(c.room_code)}${c.room_name ? ' · ' + esc(c.room_name) : ''}</h3>${badge(c.status)}</div><div class="card-body"><div class="sv-kv">
        ${kv('อาคาร', esc(c.building || ''))}${kv('ห้องประจำ', esc(homesText(c.homes)))}${kv('วันที่ เวลา', fmtDate(c.at_date) + (c.at_time ? ' ' + esc(c.at_time.slice(0, 5)) + ' น.' : ''))}
        ${kv('ผู้นิเทศ', esc(c.by_name) + ' · ' + esc(c.position))}${kv('ภาคเรียน', esc(c.term))}
        ${(c.items || []).map((it, i) => kv(`${i + 1}. ${it.title}`, `${it.ok ? '<span class="badge b-success">ปกติ</span>' : '<span class="badge b-danger">พบปัญหา</span>'} ${it.picks.map((p) => esc(pickText(p))).join(' · ')}`)).join('')}
        ${kv('ข้อเสนอแนะ', [...(c.advice || []).map((a) => esc(a.label)), c.advice_note ? esc(c.advice_note) : ''].filter(Boolean).join('<br>'))}
        ${kv('การแก้ไข', c.fixed_at ? `${esc(c.fixed_note || '')}<div class="muted small">โดย ${esc(c.fixed_name || '')} · ${fmtDate(c.fixed_at, true)}</div>` : '')}
        ${kv('เหตุผลที่ยกเลิก', esc(c.status === 'cancelled' ? c.cancel_note || '' : ''))}
      </div>
      ${(c.photos || []).length ? `<h4>รูปประกอบ</h4><div class="sv-photos">${c.photos.map((p) => pic(p)).join('')}</div>` : ''}
      ${(c.fixed_photos || []).length ? `<h4>รูปหลังแก้ไข</h4><div class="sv-photos">${c.fixed_photos.map((p) => pic(p)).join('')}</div>` : ''}
      </div></div>
      <div class="card" style="margin-top:12px"><div class="card-head"><h3>${icon('history')} ประวัติ</h3></div><div class="card-body"><ul class="sv-log">
        ${(c.log || []).slice().reverse().map((l) => `<li><b>${esc(ACT[l.action] || l.action)}</b> · ${esc(l.by || '')} · <span class="muted small">${fmtDate(l.at, true)}</span>${l.note ? `<div class="muted">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul></div></div>`);
    $('#content').querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => act(c, b.dataset.a, b)));
  }
  async function act(c, a, btn) {
    if (a !== 'report') termCache = null;
    try {
      if (a === 'report') return showReport(c);
      if (a === 'retry') {
        btn.disabled = true;
        const left = await sendPhotos(c.id, pending.get(c.id) || []);
        if (left.length) pending.set(c.id, left); else pending.delete(c.id);
        UI.toast(left.length ? `ยังส่งไม่ได้ ${left.length} รูป ลองอีกครั้ง` : 'ส่งรูปครบแล้ว', left.length ? 'error' : 'success');
        return detail(c.id);
      }
      if (a === 'cancel') {
        UI.dialog({ title: 'ยกเลิกใบนิเทศห้อง ' + c.room_code, submitLabel: 'ยกเลิกใบนี้', submitClass: 'accent', cancelLabel: 'ปิด',
          body: `<div class="notice warn">ใบที่ยกเลิกยังเก็บไว้เป็นหลักฐาน แต่ไม่นับในผลสรุป</div><div class="field"><label>เหตุผล <span class="req">*</span></label><textarea class="input" name="note" rows="3" maxlength="500" required minlength="3"></textarea></div>`,
          onSubmit: async (v) => { await Store.rpc('sv_room_cancel', { p_id: c.id, p_note: v.note }); await Store.loadRecent().catch(() => {}); detail(c.id); } });
        return;
      }
      if (a === 'fix') {
        formUrls.forEach((u) => URL.revokeObjectURL(u)); formUrls = [];
        let blobs = [];
        const d = UI.dialog({ title: 'แก้ไขแล้ว · ห้อง ' + c.room_code, submitLabel: 'บันทึกว่าแก้ไขแล้ว',
          body: `<div class="field"><label>แก้ไขอะไรไปแล้ว <span class="req">*</span></label><textarea class="input" name="note" rows="3" maxlength="1000" required minlength="3" placeholder="เช่น เปลี่ยนหลอดไฟ 2 หลอดแล้ว"></textarea></div>
            <div class="field"><label>รูปหลังแก้ไข (ไม่บังคับ ไม่เกิน 6 รูป)</label><div class="sv-photos" id="fx-ph"><span class="muted small">ยังไม่มีรูป</span></div>
            <label class="btn secondary" style="margin-top:8px;width:max-content;min-height:44px">${icon('camera', 'i16')}ถ่าย / เลือกรูป<input type="file" accept="image/*" multiple hidden id="fx-file"></label></div>`,
          onSubmit: async (v) => {
            const paths = [];
            for (const b of blobs) paths.push(await Store.upload(c.id, 'fix', b));
            await Store.rpc('sv_room_fix', { p_id: c.id, p_note: v.note, p_photos: paths });
            paths.forEach((p) => Store.driveSync(p));
            await Store.loadRecent().catch(() => {});
            detail(c.id);
          } });
        d.form.querySelector('#fx-file').addEventListener('change', async (e) => {
          for (const file of [...e.target.files].slice(0, 6 - blobs.length)) { try { blobs.push(await UI.shrinkImage(file, 1280, 0.82)); } catch (err) { /* skip */ } }
          e.target.value = '';
          const ph = d.form.querySelector('#fx-ph');
          ph.querySelectorAll('img').forEach((im) => URL.revokeObjectURL(im.src));   // free the previous previews
          ph.innerHTML = blobs.map((b) => { const u = URL.createObjectURL(b); formUrls.push(u); return `<img src="${u}" alt="">`; }).join('');
        });
        UI.refreshIcons();
      }
    } catch (err) { UI.toast(err.message, 'error'); }
  }

  /* ---------- A4 report (one page, drawn from the saved text) ---------- */
  function sheet(c) {
    const st = (it) => (it.ok ? '✓ ปกติ' : '⚠ พบปัญหา');
    return `<div class="svq"><div class="hd"><img src="img/school.png?v=20261227a" alt=""><div><h2>แบบนิเทศบรรยากาศภายในห้องเรียนเพื่อส่งเสริมการเรียนรู้ของนักเรียน</h2>
      <div>ภาคเรียนที่ ${esc(c.term)} · โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</div></div></div>
      <table><tr><td>ห้อง <b>${esc(c.room_code)}</b>${c.room_name ? ' ' + esc(c.room_name) : ''}${c.building ? ' · ' + esc(c.building) : ''} · ${esc(homesText(c.homes))}</td>
        <td style="width:38%">วันที่ ${fmtDate(c.at_date)}${c.at_time ? ' เวลา ' + esc(c.at_time.slice(0, 5)) + ' น.' : ''}</td></tr>
        <tr><td colspan="2">ผู้นิเทศ ${esc(c.by_name)} · ตำแหน่ง ${esc(c.position)}${c.status === 'cancelled' ? ' · <b>ใบนี้ถูกยกเลิก</b>' : ''}</td></tr></table>
      <table><thead><tr><th style="width:34%">รายการ</th><th>ผลการนิเทศ</th><th class="st">สภาพ</th></tr></thead><tbody>
        ${(c.items || []).map((it, i) => `<tr><td>${i + 1}. ${esc(it.title)}</td><td><div class="clip">${it.picks.map((p) => esc(pickText(p))).join(' · ')}</div></td><td class="st">${st(it)}</td></tr>`).join('')}</tbody></table>
      <table><tr><td><b>ข้อเสนอแนะ</b> <div class="clip">${[...(c.advice || []).map((a) => esc(a.label)), c.advice_note ? esc(c.advice_note) : ''].filter(Boolean).join(' · ') || '-'}</div></td></tr>
        ${c.fixed_at ? `<tr><td><b>การแก้ไข</b> <div class="clip">${esc(c.fixed_note || '')} (${esc(c.fixed_name || '')} · ${fmtDate(c.fixed_at)})</div></td></tr>` : ''}</table>
      ${(c.photos || []).length ? `<div class="pics">${c.photos.slice(0, 6).map((p) => pic(p, 'alt=""')).join('')}</div>` : ''}
      <div class="signs"><div><div class="ln">ลงชื่อ ......................................................</div><div>(${esc(c.by_name)})</div><div>ผู้นิเทศ</div></div>
        <div><div class="ln">ลงชื่อ ......................................................</div><div>(......................................................)</div><div>ผู้รับทราบผลการนิเทศ</div></div></div></div>`;
  }
  const waitImgs = (root) => Promise.all([...root.querySelectorAll('img')].map((i) => (i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; }))));
  function showReport(c) {
    const d = UI.dialog({ title: 'ใบรายงานการนิเทศ · ห้อง ' + c.room_code, size: 'lg', body: `<div class="sv-preview">${sheet(c)}</div>`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button><button type="button" class="btn secondary" id="rp-pdf">${icon('download', 'i16')}ดาวน์โหลด PDF</button><button type="button" class="btn primary" id="rp-print">${icon('printer', 'i16')}พิมพ์</button>` });
    UI.hydratePhotos(d.form); UI.refreshIcons();
    d.form.querySelector('#rp-print').addEventListener('click', async () => {
      const s = $('#print-sheet'); s.innerHTML = sheet(c); await UI.hydratePhotos(s); await waitImgs(s);
      document.body.classList.add('printing-sheet');
      const t0 = document.title; document.title = `นิเทศห้อง_${c.room_code}_${c.at_date} · TK-Academic`;   // "Save as PDF" file name + PDF title
      const done = () => { document.title = t0; document.body.classList.remove('printing-sheet'); s.innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done); window.print();
    });
    d.form.querySelector('#rp-pdf').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await pdf(c); } catch (err) { UI.toast('สร้าง PDF ไม่สำเร็จ: ' + err.message, 'error'); } finally { b.disabled = false; }
    });
  }
  const loadScript = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('โหลดตัวช่วยไม่ได้')); document.head.appendChild(s); });
  const pdf = (c) => pdfOf(sheet(c), `นิเทศห้อง_${c.room_code}_${c.at_date}.pdf`);
  // any A4 sheet → PDF; a long sheet is cut into pages (also used by จัดสอนแทน)
  async function pdfOf(html, name, asBlob = false) {   // asBlob: give the file back instead of saving it on this computer
    if (!window.html2canvas) await loadScript('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js');
    if (!window.jspdf) await loadScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js');
    const stage = document.createElement('div');
    stage.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#fff;padding:38px';   // A4 at 96 dpi
    stage.innerHTML = html; document.body.appendChild(stage);
    try {
      await UI.hydratePhotos(stage); await waitImgs(stage);
      const title = name.replace(/\.pdf$/, '') + ' · TK-Academic';
      const props = { title, subject: title, author: 'TK-Academic', creator: 'TK-Academic' };   // title the PDF viewer shows
      const pages = [...stage.querySelectorAll('[data-pdf-page]')];   // a sheet that brings its own A4 landscape pages
      if (pages.length) {
        const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
        for (const [i, el] of pages.entries()) {
          const c = await window.html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#fff' });
          if (i) doc.addPage();
          doc.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 297, c.height * 297 / c.width);
        }
        doc.setProperties(props); if (asBlob) return doc.output('blob'); doc.save(name); return;
      }
      // several sheets in one file (one memo per teacher) = one canvas each; a very long sheet gets a smaller scale, because browsers stop at ~32,000 px
      const sheets = [...stage.children].map((x) => x.outerHTML), doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' }); let first = true;
      for (const h of sheets) {
        if (sheets.length > 1) { stage.innerHTML = h; await waitImgs(stage); }
        const k = Math.min(2, 30000 / stage.offsetHeight), canvas = await window.html2canvas(stage, { scale: k, useCORS: true, backgroundColor: '#fff' }), pagePx = Math.floor(canvas.width * 297 / 210);
        // cut between rows / lines, never through one; pages after the first start 10 mm down
        const top = stage.getBoundingClientRect().top, ends = [...stage.querySelectorAll('tr,p,li,h2,h3,.signs,.pics,.ops')].map((x) => Math.ceil((x.getBoundingClientRect().bottom - top) * k) + 2), gap = Math.round(canvas.width * 10 / 210);
        for (let y = 0; y < canvas.height;) {
          const room = y ? pagePx - 2 * gap : pagePx; let end = Math.min(canvas.height, y + room);
          if (end < canvas.height) end = Math.max(...ends.filter((e) => e <= y + room - (y ? 0 : gap) && e > y + room / 2), 0) || end;
          const part = document.createElement('canvas'); part.width = canvas.width; part.height = end - y;
          part.getContext('2d').drawImage(canvas, 0, -y);
          if (!first) doc.addPage();
          first = false;
          doc.addImage(part.toDataURL('image/jpeg', 0.9), 'JPEG', 0, y ? 10 : 0, 210, part.height * 210 / canvas.width);
          y = end;
        }
      }
      doc.setProperties(props);
      if (asBlob) return doc.output('blob');
      doc.save(name);
    } finally { stage.remove(); }
  }

  /* ---------- results ---------- */
  async function results(q) {
    const hb = (on) => CL.bar(['#/sv/results', 'ผลการนิเทศ'], '#/sv/results?tab=history', on);
    if (q.get('tab') === 'history') return App.setPage('ผลการนิเทศ', `${hb(true)}<div style="margin-top:12px">${CL.html('sv')}</div>`);
    const S = Store, term = q.get('term') || (S.settings ? S.settings.term : '');
    if (!termCache || termCache.term !== term) {
      App.setPage('ผลการนิเทศ', `<div class="card"><div class="card-body">กำลังโหลด…</div></div>`);
      try { termCache = { term, list: await S.termChecks(term) }; } catch (e) { return UI.toast(e.message, 'error'); }
    }
    const all = termCache.list, form = S.settings ? S.settings.form : [];
    const from = q.get('from') || '', to = q.get('to') || '', bld = q.get('b') || '', room = (q.get('room') || '').trim(), who = q.get('who') || '', stf = q.get('st') || '';
    const live = all.filter((c) => c.status !== 'cancelled');
    let list = all.filter((c) => (!from || c.at_date >= from) && (!to || c.at_date <= to) && (!bld || c.building === bld)
      && (!room || c.room_code === room || (c.homes || []).some((h) => room.replace(/^ม\.?/, '') === h)) && (!who || c.by_name === who));
    const checked = new Set(live.map((c) => c.room_code));
    const notYet = S.rooms.filter((r) => r.active && !checked.has(r.code) && (!bld || r.building === bld));
    if (stf === 'open' || stf === 'fixed' || stf === 'ok' || stf === 'cancelled') list = list.filter((c) => c.status === stf);
    else list = list.filter((c) => c.status !== 'cancelled' || stf === 'all');
    const sm = summary(list, form);
    const link = (p) => { const u = new URLSearchParams(q); Object.entries(p).forEach(([k, v]) => (v ? u.set(k, v) : u.delete(k))); return '#/sv/results?' + u; };
    const card = (label, n, href, tone, ic, on) => `<a class="stat card link ${on ? 'on' : ''}" href="${esc(href)}"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${esc(label)}</div><div class="val">${n}</div></a>`;
    const cards = [card('ห้องที่นิเทศแล้ว', checked.size, link({ st: '' }), '', 'door-open', !stf), card('จำนวนครั้ง', live.length, link({ st: '' }), '', 'clipboard-check', false),
      card('พบปัญหา ยังไม่แก้', live.filter((c) => c.status === 'open').length, link({ st: 'open' }), 'red', 'triangle-alert', stf === 'open'),
      card('แก้ไขแล้ว', live.filter((c) => c.status === 'fixed').length, link({ st: 'fixed' }), 'green', 'circle-check', stf === 'fixed')];
    if (S.seesAll()) cards.push(card('ยังไม่ได้นิเทศ', S.rooms.filter((r) => r.active && !checked.has(r.code)).length, link({ st: 'none' }), 'amber', 'circle-dashed', stf === 'none'));
    const blds = [...new Set(S.rooms.map((r) => r.building).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
    const whos = [...new Set(all.map((c) => c.by_name))].sort((a, b) => a.localeCompare(b, 'th'));
    const terms = [...new Set([S.settings && S.settings.term, term].filter(Boolean))];
    const bars = sm.aspects.map((a) => { const n = a.ok + a.bad || 1; return `<div class="row"><div>${esc(a.title)}</div><div><div class="bar" title="ปกติ ${a.ok} · พบปัญหา ${a.bad}"><i class="g" style="width:${a.ok * 100 / n}%"></i><i class="r" style="width:${a.bad * 100 / n}%"></i></div><div class="muted small">ปกติ ${a.ok} · พบปัญหา ${a.bad}</div></div></div>`; }).join('');
    const tbl = stf === 'none'
      ? (notYet.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>ห้อง</th><th>อาคาร</th><th>ห้องประจำ</th></tr></thead><tbody>${notYet.map((r) => `<tr><td>${esc(r.code)}${r.name ? ' · ' + esc(r.name) : ''}</td><td>${esc(r.building || '')}</td><td>${esc(homesText(r.homes))}</td></tr>`).join('')}</tbody></table></div>` : UI.empty('นิเทศครบทุกห้องแล้ว', 'party-popper'))
      : (list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>ห้อง</th><th>ผู้นิเทศ</th><th>ด้านที่พบปัญหา</th><th>สถานะ</th><th></th></tr></thead><tbody>
        ${list.map((c) => `<tr><td>${fmtDate(c.at_date)}</td><td>${esc(c.room_code)}<div class="muted small">${esc(homesText(c.homes))}</div></td><td>${esc(c.by_name)}<div class="muted small">${esc(c.position)}</div></td>
          <td>${(c.items || []).map((it, i) => (it.ok ? '' : 'ด้าน ' + (i + 1))).filter(Boolean).join(', ') || '-'}</td><td>${badge(c.status)}</td><td><a class="btn secondary sm" href="#/sv/${esc(c.id)}">${icon('eye', 'i16')}เปิด</a></td></tr>`).join('')}</tbody></table></div>` : UI.empty('ไม่มีรายการตามตัวกรอง', 'inbox'));
    App.setPage('ผลการนิเทศ', `${hb(false)}<div class="page-head acts-only"><div class="actions"><button class="btn green" id="sv-xlsx">${icon('file-spreadsheet', 'i16')}ส่งออก Excel</button></div></div>
      ${S.seesAll() ? '' : `<div class="notice info">${icon('info', 'i16')}<div>เห็นเฉพาะใบที่คุณนิเทศ และห้องประจำของคุณ</div></div>`}
      <div class="cards-row" style="margin-top:12px">${cards.join('')}</div>
      <div class="grid g2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:16px">
        <div class="card"><div class="card-head"><h3>${icon('chart-bar')} สรุป 5 ด้าน</h3></div><div class="card-body sv-bars">${bars || UI.empty('ยังไม่มีข้อมูล', 'inbox')}</div></div>
        <div class="card"><div class="card-head"><h3>${icon('wrench')} อุปกรณ์ชำรุด (รวม)</h3></div><div class="card-body">${sm.broken.length ? `<div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>รายการ</th><th>รวม</th><th>ห้อง</th></tr></thead><tbody>${sm.broken.map((b) => `<tr><td>${esc(b.label)}</td><td>${b.total} ${esc(b.unit)}</td><td>${esc(b.rooms.join(', '))}</td></tr>`).join('')}</tbody></table></div>` : UI.empty('ไม่พบอุปกรณ์ชำรุด', 'circle-check')}</div></div></div>
      <div class="card" style="margin-top:16px"><form class="toolbar" id="sv-flt">
        <div class="field"><label>ภาคเรียน</label><select class="select" name="term">${terms.map((t) => `<option ${t === term ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="field"><label>ตั้งแต่</label><input class="input" type="date" name="from" value="${esc(from)}"></div>
        <div class="field"><label>ถึง</label><input class="input" type="date" name="to" value="${esc(to)}"></div>
        <div class="field"><label>อาคาร</label><select class="select" name="b"><option value="">ทุกอาคาร</option>${blds.map((b) => `<option ${b === bld ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></div>
        <div class="field"><label>ห้อง</label><input class="input" name="room" value="${esc(room)}" placeholder="247 หรือ 1/1" style="width:120px"></div>
        <div class="field"><label>ผู้นิเทศ</label><select class="select" name="who"><option value="">ทุกคน</option>${whos.map((w) => `<option ${w === who ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></div>
        <div class="field"><label>สถานะ</label><select class="select" name="st">${[['', 'ทุกสถานะ (ไม่รวมยกเลิก)'], ['ok', 'ปกติ'], ['open', 'พบปัญหา · รอแก้ไข'], ['fixed', 'แก้ไขแล้ว'], ['cancelled', 'ยกเลิก'], ['all', 'ทั้งหมด']].concat(S.seesAll() ? [['none', 'ห้องที่ยังไม่ได้นิเทศ']] : []).map(([k, l]) => `<option value="${k}" ${k === stf ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </form><div class="card-body">${tbl}</div></div>`);
    const f = $('#sv-flt');
    const go = () => { const u = new URLSearchParams(); ['term', 'from', 'to', 'b', 'room', 'who', 'st'].forEach((k) => { if (f[k].value) u.set(k, f[k].value.trim()); }); location.hash = '#/sv/results' + (u.toString() ? '?' + u : ''); };
    f.addEventListener('change', go); f.addEventListener('submit', (e) => { e.preventDefault(); go(); });
    $('#sv-xlsx').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const XLSX = await UI.loadXlsx(), wb = XLSX.utils.book_new();
        const rows = list.map((c) => Object.assign({ 'วันที่': c.at_date, 'เวลา': (c.at_time || '').slice(0, 5), 'ห้อง': c.room_code, 'อาคาร': c.building || '', 'ห้องประจำ': (c.homes || []).map((h) => 'ม.' + h).join(' '), 'ผู้นิเทศ': c.by_name, 'ตำแหน่ง': c.position },
          Object.fromEntries((c.items || []).map((it, i) => [`${i + 1}. ${it.title}`, (it.ok ? '' : '[พบปัญหา] ') + it.picks.map(pickText).join(' · ')])),
          { 'ข้อเสนอแนะ': [...(c.advice || []).map((a) => a.label), c.advice_note || ''].filter(Boolean).join(' · '), 'สถานะ': (ST[c.status] || [c.status])[0], 'การแก้ไข': c.fixed_note || '', 'แก้ไขโดย': c.fixed_name || '' }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'ไม่มีรายการ': '' }]), 'รายการ');
        const sum = sm.aspects.map((a) => ({ 'หัวข้อ': a.title, 'ปกติ (ครั้ง)': a.ok, 'พบปัญหา (ครั้ง)': a.bad })).concat([{}], sm.broken.map((x) => ({ 'หัวข้อ': x.label, 'ปกติ (ครั้ง)': `${x.total} ${x.unit}`, 'พบปัญหา (ครั้ง)': 'ห้อง ' + x.rooms.join(', ') })));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sum), 'สรุป');
        XLSX.writeFile(wb, `ผลนิเทศบรรยากาศห้องเรียน_${term.replace('/', '-')}.xlsx`);
      } catch (err) { UI.toast('ส่งออกไม่สำเร็จ: ' + err.message, 'error'); } finally { b.disabled = false; }
    });
  }

  /* ---------- settings (admin) ---------- */
  async function settings(q) {
    const tab = q.get('tab') || 'general', st = Store.settings;
    const tabs = `<div class="tabs">${[['general', 'ช่วงเปิดนิเทศ'], ['form', 'แบบนิเทศ'], ['rooms', 'ห้องที่นิเทศ'], ['leaders', 'ผู้บริหาร (นิเทศ)']].map(([k, l]) => `<a href="#/sv/settings?tab=${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}${CL.tab('#/sv/settings?tab=history', tab === 'history')}</div>`;
    if (tab === 'history') return App.setPage('ตั้งค่านิเทศ', `${tabs}<div style="margin-top:12px">${CL.html('sv')}</div>`);
    const save = async (patch) => {
      await Store.rpc('sv_settings_save', { p: { open_from: st.open_from, open_to: st.open_to, term: st.term, form: st.form, advice: st.advice, positions: st.positions, ...patch } });
      const { data } = await Store.sb.from('sv_settings').select('*').eq('id', 1).maybeSingle(); Store.settings = data;
      UI.toast('บันทึกแล้ว', 'success'); App.render();
    };
    if (tab === 'general') {
      App.setPage('ตั้งค่านิเทศ', `${tabs}<form class="card" id="sg" style="margin-top:12px"><div class="card-body form-grid">
        <div class="field"><label>เปิดนิเทศตั้งแต่ <span class="req">*</span></label><input class="input" type="date" name="open_from" value="${esc(st.open_from)}" required></div>
        <div class="field"><label>ถึง <span class="req">*</span></label><input class="input" type="date" name="open_to" value="${esc(st.open_to)}" required></div>
        <div class="field"><label>ภาคเรียน <span class="req">*</span></label><input class="input" name="term" value="${esc(st.term)}" pattern="[12]/25[0-9]{2}" required placeholder="2/2569"></div>
        <div class="field full"><label>ตำแหน่งผู้นิเทศ (บรรทัดละ 1 ตำแหน่ง)</label><textarea class="input" name="positions" rows="5">${esc((st.positions || []).join('\n'))}</textarea></div>
        <div class="actions full" style="justify-content:flex-end"><button class="btn primary">${icon('save', 'i16')}บันทึก</button></div></div></form>`);
      $('#sg').addEventListener('submit', async (e) => {
        e.preventDefault(); const f = e.target; if (!f.checkValidity()) return f.reportValidity();
        try { await save({ open_from: f.open_from.value, open_to: f.open_to.value, term: f.term.value.trim(), positions: f.positions.value.split('\n').map((s) => s.trim()).filter(Boolean) }); } catch (err) { UI.toast(err.message, 'error'); }
      });
      return;
    }
    if (tab === 'form') {
      const optRow = (aid, o = {}) => `<div class="sv-opt-row" data-id="${esc(o.id || '')}"><input class="input" data-k="label" maxlength="200" value="${esc(o.label || '')}" placeholder="ข้อความตัวเลือก (เว้นว่าง = ลบ)" aria-label="ข้อความตัวเลือก">
        <label><input type="checkbox" data-k="ok" ${o.ok ? 'checked' : ''}> ปกติ</label><label><input type="checkbox" data-k="all" ${o.all ? 'checked' : ''}> ดีทั้งด้าน</label>
        <input class="input" data-k="count_unit" maxlength="20" value="${esc(o.count_unit || '')}" placeholder="หน่วย" aria-label="หน่วยนับ"><label><input type="checkbox" data-k="other" ${o.other ? 'checked' : ''}> ให้ระบุ</label></div>`;
      App.setPage('ตั้งค่านิเทศ', `${tabs}<div class="notice info" style="margin-top:12px">${icon('info', 'i16')}<div>แก้ได้ตลอด · ใบที่บันทึกแล้วเก็บข้อความเดิมไว้ พิมพ์ได้เหมือนเดิม · "ปกติ" = ไม่นับเป็นปัญหา · "ดีทั้งด้าน" = เลือกแล้วล้างข้ออื่นในด้านนั้น · ใส่หน่วย = ต้องกรอกจำนวน · "ให้ระบุ" = ต้องพิมพ์รายละเอียด</div></div>
        <form id="sf">${st.form.map((a, i) => `<div class="card sv-fa" data-a="${esc(a.id)}" style="margin-top:12px"><div class="card-body"><div class="field"><label>ด้านที่ ${i + 1}</label><input class="input" data-k="title" maxlength="200" value="${esc(a.title)}" required></div>
          <div class="sv-opts">${a.options.map((o) => optRow(a.id, o)).join('')}</div><button type="button" class="btn ghost sm" data-add>${icon('plus', 'i16')}เพิ่มตัวเลือก</button></div></div>`).join('')}
        <div class="card" style="margin-top:12px"><div class="card-body"><div class="field"><label>ข้อเสนอแนะสำเร็จรูป (บรรทัดละ 1 ข้อ)</label><textarea class="input" id="sf-adv" rows="6">${esc((st.advice || []).map((a) => a.label).join('\n'))}</textarea></div></div></div>
        <div class="actions" style="justify-content:flex-end;margin-top:12px"><button class="btn primary">${icon('save', 'i16')}บันทึกแบบนิเทศ</button></div></form>`);
      $('#sf').addEventListener('click', (e) => { const b = e.target.closest('[data-add]'); if (b) { b.previousElementSibling.insertAdjacentHTML('beforeend', optRow(b.closest('.sv-fa').dataset.a)); } });
      $('#sf').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = [...document.querySelectorAll('.sv-fa')].map((box) => {
          const aid = box.dataset.a, used = new Set();
          const rows = [...box.querySelectorAll('.sv-opt-row')].map((r) => ({ r, label: r.querySelector('[data-k=label]').value.trim() })).filter((x) => x.label);
          rows.forEach((x) => { if (x.r.dataset.id) used.add(x.r.dataset.id); });
          let n = 1;
          return { id: aid, title: box.querySelector('[data-k=title]').value.trim(), options: rows.map(({ r, label }) => {
            let oid = r.dataset.id; while (!oid) { const c = aid[0] + 'n' + n++; if (!used.has(c)) { oid = c; used.add(c); } }
            const unit = r.querySelector('[data-k=count_unit]').value.trim();
            return { id: oid, label, ok: r.querySelector('[data-k=ok]').checked, all: r.querySelector('[data-k=all]').checked, count_unit: unit || null, other: r.querySelector('[data-k=other]').checked };
          }) };
        });
        const old = st.advice || [], lines = $('#sf-adv').value.split('\n').map((s) => s.trim()).filter(Boolean);
        let n = old.length + 1;
        const advice = lines.map((label) => { const o = old.find((x) => x.label === label); return o || { id: 'v' + n++, label }; });
        try { await save({ form, advice }); } catch (err) { UI.toast(err.message, 'error'); }
      });
      return;
    }
    if (tab === 'rooms') {
      const rooms = Store.rooms;
      App.setPage('ตั้งค่านิเทศ', `${tabs}<div class="card" style="margin-top:12px"><div class="toolbar"><div class="field grow"><label>ค้นหา</label><input class="input" id="rf" placeholder="เลขห้อง อาคาร ม.1/1"></div>
        <button class="btn primary" data-room="">${icon('plus', 'i16')}เพิ่มห้อง</button></div><div class="card-body"><div class="tbl-wrap"><table class="tbl" id="rt"><thead><tr><th>ห้อง</th><th>อาคาร</th><th>ห้องประจำ</th><th>สถานะ</th><th></th></tr></thead><tbody>
        ${rooms.map((r) => `<tr data-s="${esc([r.code, r.building, r.name, ...(r.homes || []).map((h) => 'ม.' + h)].join(' ').toLowerCase())}"><td>${esc(r.code)}${r.name ? ' · ' + esc(r.name) : ''}</td><td>${esc(r.building || '')}</td><td>${esc((r.homes || []).map((h) => 'ม.' + h).join(' ') || '-')}</td>
          <td>${r.active ? '<span class="badge b-success">นิเทศ</span>' : '<span class="badge b-neutral">ปิด</span>'}</td><td><button class="btn secondary sm" data-room="${esc(r.code)}" aria-label="แก้ไขห้อง ${esc(r.code)}">${icon('pencil', 'i16')}</button></td></tr>`).join('')}</tbody></table></div></div></div>`);
      $('#rf').addEventListener('input', (e) => { const s = e.target.value.trim().toLowerCase(); UI.filterRows($('#rt'), (tr) => !s || tr.dataset.s.includes(s)); });
      $('#rt').closest('.card').addEventListener('click', (e) => {
        const b = e.target.closest('[data-room]'); if (!b) return;
        const r = rooms.find((x) => x.code === b.dataset.room) || { code: '', homes: [], active: true };
        UI.dialog({ title: r.code ? 'แก้ไขห้อง ' + r.code : 'เพิ่มห้อง', body: `<div class="form-grid">
          <div class="field"><label>เลขห้อง <span class="req">*</span></label><input class="input" name="code" maxlength="20" value="${esc(r.code)}" ${r.code ? 'readonly' : ''} required></div>
          <div class="field"><label>อาคาร</label><input class="input" name="building" maxlength="100" value="${esc(r.building || '')}"></div>
          <div class="field"><label>ชื่อห้อง</label><input class="input" name="name" maxlength="100" value="${esc(r.name || '')}"></div>
          <div class="field"><label>ห้องประจำของชั้น (เว้นวรรค เช่น 1/1 4/1)</label><input class="input" name="homes" value="${esc((r.homes || []).join(' '))}" pattern="(\\s*[1-6]/[1-9][0-9]?)*\\s*"></div>
          <div class="field full"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="active" ${r.active ? 'checked' : ''}> ใช้ในการนิเทศ</label></div></div>`,
          onSubmit: async (v) => {
            await Store.rpc('sv_room_upsert', { p: { code: v.code, building: v.building, name: v.name, homes: v.homes.split(/\s+/).filter(Boolean), active: !!v.active } });
            const { data } = await Store.sb.from('sv_rooms').select('code,building,name,homes,active').order('code'); Store.rooms = data || [];
            App.render();
          } });
      });
      return;
    }
    App.setPage('ตั้งค่านิเทศ', `${tabs}<div class="card" style="margin-top:12px"><div class="card-body">กำลังโหลด…</div></div>`);
    let staff;
    try { staff = await Store.rpc('sv_staff_list'); } catch (e) { return UI.toast(e.message, 'error'); }
    App.setPage('ตั้งค่านิเทศ', `${tabs}<div class="card" style="margin-top:12px"><div class="card-body"><div class="notice info">${icon('info', 'i16')}<div>ผู้ที่ติ๊ก = เห็นผลนิเทศทุกห้อง บันทึกนิเทศได้ และกด "แก้ไขแล้ว" ได้ทุกห้อง (ผู้ดูแล TK-Academic ได้อยู่แล้ว) · บัญชีผู้บริหาร (ดูอย่างเดียว) ที่ติ๊กจะบันทึกนิเทศได้</div></div>
      <div class="toolbar"><div class="field grow"><label>ค้นหา</label><input class="input" id="lf" placeholder="ชื่อ / อีเมล"></div></div>
      <div class="tbl-wrap"><table class="tbl" id="lt"><thead><tr><th>ชื่อ</th><th>บทบาท</th><th>ผู้บริหาร (นิเทศ)</th></tr></thead><tbody>
      ${(staff || []).map((u) => `<tr data-s="${esc(((u.name || '') + ' ' + (u.email || '')).toLowerCase())}"><td>${esc(u.name || u.email)}<div class="muted small">${esc(u.email || '')}</div></td><td>${esc(u.role)}</td>
        <td><label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" data-u="${esc(u.id)}" ${u.leader ? 'checked' : ''}> ให้สิทธิ์</label></td></tr>`).join('')}</tbody></table></div></div></div>`);
    $('#lf').addEventListener('input', (e) => { const s = e.target.value.trim().toLowerCase(); UI.filterRows($('#lt'), (tr) => !s || tr.dataset.s.includes(s)); });
    $('#lt').addEventListener('change', async (e) => {
      const c = e.target.closest('[data-u]'); if (!c) return;
      c.disabled = true;
      try { await Store.rpc('sv_role_set', { p_user: c.dataset.u, p_on: c.checked }); UI.toast(c.checked ? 'ให้สิทธิ์แล้ว' : 'เอาสิทธิ์ออกแล้ว', 'success'); } catch (err) { c.checked = !c.checked; UI.toast(err.message, 'error'); } finally { c.disabled = false; }
    });
  }

  window.SV = { homeParts, termList, form, detail, results, settings, pdfOf, _test: { togglePick, statusOf, formErrors, summary, pickText }, summary };
})();
