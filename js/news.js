/* THK-Academic: ข่าวสารและประกาศ (#/news) + ปฏิทิน (#/cal) + the two home-page cards (owner, 13 Dec 2026, posters = "ข":
   TK-Academic admins + people ticked as ผู้ลงข่าว / ปฏิทิน). Readers = staff (RLS). Writes only through acad_news_save / _delete,
   acad_event_save / _delete, acad_editor_set — the database checks the right. Attachments (JPEG / PDF) go to bucket acad-news,
   then acad-drive moves them into Google Drive. Every value from the database goes through esc(). */
(function () {
  const { esc, icon } = UI;
  const $ = (s, r = document) => r.querySelector(s);
  const BUCKET = 'acad-news';
  const KIND = { exam: 'สอบ', activity: 'กิจกรรม', meeting: 'ประชุม', holiday: 'วันหยุด', other: 'อื่น ๆ' };
  const TH_M = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);   // Bangkok date
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const missing = (e) => e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/.test(e.message || ''));
  const NOT_READY_ = () => UI.empty('ระบบข่าวสารและปฏิทินยังไม่ได้ติดตั้งในฐานข้อมูล (ผู้ดูแลรันไฟล์ติดตั้งก่อน)', 'database');
  let editors = null, members = null;
  // สมาชิกวิชาการ (owner, 16 Dec 2026): a news can be shown to / notify only these accounts; DB: acad_members + private.acad_member()
  async function loadMembers(fresh) {
    if (members && !fresh) return members;
    const { data, error } = await Store.sb.from('acad_members').select('user_id');
    if (error) throw error;
    return (members = data || []);
  }

  /* ---------- pure helpers (tests/run.mjs) ---------- */
  // events that touch the day d (multi-day events show on every day)
  const onDay = (events, d) => events.filter((e) => e.start_date <= d && e.end_date >= d);
  // Monday-first month grid of YYYY-MM: weeks of 7 dates, '' outside the month
  function monthGrid(ym) {
    const [y, m] = ym.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = Array((first.getUTCDay() + 6) % 7).fill('').concat(Array.from({ length: days }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`));
    while (cells.length % 7) cells.push('');
    return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  }
  const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const monthTh = (ym) => `${TH_M[Number(ym.slice(5, 7)) - 1]} ${Number(ym.slice(0, 4)) + 543}`;
  function when(e) {
    const t = e.start_time ? ` · ${e.start_time.slice(0, 5)}${e.end_time ? '–' + e.end_time.slice(0, 5) : ''} น.` : '';
    return (e.start_date === e.end_date ? UI.fmtDate(e.start_date) : `${UI.fmtDate(e.start_date)} – ${UI.fmtDate(e.end_date)}`) + t;
  }

  // who sees a news: aud_staff (ครูและบุคลากร) + aud_grades (นักเรียน ม.x); old rows without the columns = staff only
  const gradesText = (gs) => { const g = [...(gs || [])].map(Number).sort((x, y) => x - y);
    if (g.length === 6) return 'นักเรียนทุกระดับ'; if (g.join() === '1,2,3') return 'นักเรียน ม.ต้น'; if (g.join() === '4,5,6') return 'นักเรียน ม.ปลาย';
    return g.length ? 'นักเรียน ' + g.map((x) => 'ม.' + x).join(' ') : ''; };
  const audText = (n) => [n.aud_staff !== false ? 'ครูและบุคลากร' : n.aud_members ? 'สมาชิกวิชาการ' : '', gradesText(n.aud_grades)].filter(Boolean).join(' · ');
  const audHtml = (n) => `<div class="nw-aud">${['1', '2', '3', '4', '5', '6'].map((g) => `<label class="nw-g"><input type="checkbox" name="g${g}" value="${g}"${(n ? n.aud_grades || [] : []).map(String).includes(g) ? ' checked' : ''}> ม.${g}</label>`).join('')}
    <span class="nw-quick"><button type="button" class="btn ghost sm" data-aud="1,2,3,4,5,6">ทุกระดับ</button><button type="button" class="btn ghost sm" data-aud="1,2,3">ม.ต้น</button><button type="button" class="btn ghost sm" data-aud="4,5,6">ม.ปลาย</button><button type="button" class="btn ghost sm" data-aud="">ไม่ให้นักเรียนเห็น</button></span></div>`;

  /* ---------- data ---------- */
  const norm = (x) => String(x || '').replace(/^(นางสาว|นาง|นาย|น\.ส\.|ดร\.)\s*/, '').replace(/\s+/g, '').toLowerCase();
  const canPost = () => Store.isAdmin('news') || (editors || []).some((e) => e.user_id === Store.profile.id);   // DB: private.acad_editor()
  async function loadEditors() {
    if (editors) return editors;
    const { data, error } = await Store.sb.from('acad_editors').select('user_id');
    if (error) throw error;
    return (editors = data || []);
  }
  async function loadNews(limit = 200) {
    const { data, error } = await Store.sb.from('acad_news').select('*').order('pinned', { ascending: false }).order('at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data || [];
  }
  async function loadEvents(from, to) {
    const { data, error } = await Store.sb.from('acad_events').select('*').lte('start_date', to).gte('end_date', from).order('start_date').order('start_time');
    if (error) throw error;
    return data || [];
  }

  /* ---------- drawing ---------- */
  const kindBadge = (k) => `<span class="nw-kind k-${esc(k)}">${esc(KIND[k] || KIND.other)}</span>`;
  function newsCard(n, full) {
    const imgs = (n.files || []).filter((f) => f.type !== 'pdf'), pdfs = (n.files || []).filter((f) => f.type === 'pdf');
    const body = full || (n.body || '').length <= 280 ? n.body || '' : (n.body || '').slice(0, 280) + '…';
    return `<article class="card nw-card${n.pinned ? ' pin' : ''}" id="nw-${esc(n.id)}"><div class="card-body">
      <div class="nw-head">${n.pinned ? `<span class="badge b-warning">${icon('pin', 'i16')}ปักหมุด</span>` : ''}<h3>${esc(n.title)}</h3></div>
      <div class="muted small">${esc(UI.fmtDate(String(n.at).slice(0, 10)))} · ${esc(n.by_name || '')}${full === 'stu' ? '' : ` · ${icon('eye', 'i16')} ${esc(audText(n))}`}</div>
      ${body ? `<div class="nw-body">${esc(body)}</div>` : ''}
      ${full || (n.body || '').length <= 280 ? '' : `<a class="small" href="#/news?id=${esc(n.id)}">อ่านต่อ</a>`}
      ${imgs.length ? `<div class="nw-imgs">${imgs.map((f) => `<button type="button" class="nw-img" data-nw-pic="${esc(f.path)}" aria-label="ดูรูป ${esc(f.name)}">${UI.picImg(BUCKET, f.path, `alt="${esc(f.name)}" loading="lazy"`)}</button>`).join('')}</div>` : ''}
      ${pdfs.length ? `<div class="nw-files">${pdfs.map((f) => `<a class="btn secondary sm" data-nw-f="${esc(f.path)}" href="#">${icon('file-text', 'i16')}${esc(f.name)}</a>`).join('')}</div>` : ''}
      ${canPost() ? `<div class="nw-acts"><button type="button" class="btn ghost sm" data-nw-edit="${esc(n.id)}">${icon('pencil', 'i16')}แก้ไข</button>
        <button type="button" class="btn ghost sm" data-nw-del="${esc(n.id)}">${icon('trash-2', 'i16')}ลบ</button></div>` : ''}
    </div></article>`;
  }
  // PDFs open in a tab made inside the click (pop-up blockers); pictures open full size in a dialog
  function bindFiles(root) {
    root.querySelectorAll('[data-nw-f]').forEach((a) => a.addEventListener('click', async (e) => {
      e.preventDefault();
      const w = window.open('', '_blank');
      if (w) { w.opener = null; w.document.write('<p style="font-family:sans-serif">กำลังเปิดไฟล์…</p>'); }
      try {
        const u = (await Store.signedUrls(BUCKET, [a.dataset.nwF])).get(a.dataset.nwF);
        if (!u) throw new Error('เปิดไฟล์ไม่สำเร็จ');
        if (w) w.location.href = u; else location.href = u;
      } catch (err) { if (w) w.close(); UI.toast(err.message, 'error'); }
    }));
    root.querySelectorAll('[data-nw-pic]').forEach((b) => b.addEventListener('click', () => {
      const d = UI.dialog({ title: 'รูปประกอบข่าว', cancelLabel: 'ปิด', body: `<div class="nw-full">${UI.picImg(BUCKET, b.dataset.nwPic, 'alt=""')}</div>` });
      UI.hydratePhotos(d.form);
    }));
    UI.hydratePhotos(root);
  }

  /* ---------- ข่าวสารและประกาศ ---------- */
  let newsList = [];
  const newsTabs = (cur) => `<div class="tabs"><a href="#/news" class="${cur === 'list' ? 'on' : ''}">ข่าวทั้งหมด</a>${Store.isAdmin('news') ? `<a href="#/news?tab=settings" class="${cur === 'settings' ? 'on' : ''}">ผู้ลงข่าว / สมาชิกวิชาการ</a>` : ''}${CL.tab('#/news?tab=history', cur === 'history')}</div>`;
  const newsOut = (cur, html) => App.setPage('ข่าวสารและประกาศ', `${newsTabs(cur)}<div style="margin-top:12px">${html}</div>`);
  async function newsPage(q) {
    const tab = q.get('tab') || 'list';
    if (tab === 'history') return newsOut('history', CL.html('news'));
    if (tab === 'settings') return Store.isAdmin('news') ? editorsPage() : newsOut('settings', UI.empty('เฉพาะผู้ดูแล TK-Academic', 'lock'));
    newsOut('list', '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    try { await loadEditors(); newsList = await loadNews(); }
    catch (e) { return newsOut('list', `<div class="card"><div class="card-body">${missing(e) ? NOT_READY_() : UI.empty('โหลดไม่สำเร็จ: ' + (e.message || ''), 'triangle-alert')}</div></div>`); }
    const id = q.get('id'), s = (q.get('q') || '').trim();
    if (id && /^[0-9a-f-]{36}$/.test(id) && !newsList.some((n) => n.id === id)) {
      // older than the newest 200: fetch that one news through RLS (not visible = nothing)
      const { data } = await Store.sb.from('acad_news').select('*').eq('id', id).maybeSingle();
      if (data) newsList = [data].concat(newsList);
    }
    const list = newsList.filter((n) => !s || (n.title + ' ' + (n.body || '')).includes(s));
    newsOut('list', `<div class="toolbar nw-bar"><input class="input" type="search" id="nw-q" placeholder="ค้นหาข่าว" value="${esc(s)}" aria-label="ค้นหาข่าว">
        ${canPost() ? `<button type="button" class="btn primary" id="nw-new">${icon('megaphone')}ลงข่าว</button>` : ''}</div>
      ${list.length ? `<div class="nw-list">${list.map((n) => newsCard(n, n.id === id)).join('')}</div>` : `<div class="card"><div class="card-body">${UI.empty(s ? 'ไม่พบข่าวที่ค้นหา' : 'ยังไม่มีข่าวสารและประกาศ', 'megaphone')}</div></div>`}`);
    const root = $('.nw-list');
    if (root) bindFiles(root);
    $('#nw-q').addEventListener('change', (e) => App.go('#/news' + (e.target.value.trim() ? '?q=' + encodeURIComponent(e.target.value.trim()) : '')));
    const nb = $('#nw-new'); if (nb) nb.addEventListener('click', () => newsDialog(null));
    document.querySelectorAll('[data-nw-edit]').forEach((b) => b.addEventListener('click', () => newsDialog(newsList.find((n) => n.id === b.dataset.nwEdit))));
    document.querySelectorAll('[data-nw-del]').forEach((b) => b.addEventListener('click', async () => {
      const n = newsList.find((x) => x.id === b.dataset.nwDel);
      if (!(await UI.confirm(`ลบข่าว "${n.title}"? ลบแล้วกู้คืนไม่ได้`, { title: 'ลบข่าว?', tone: 'danger', ok: 'ลบข่าว' }))) return;
      try { await Store.rpc('acad_news_delete', { p_id: n.id }); UI.toast('ลบข่าวแล้ว', 'success'); newsPage(q); } catch (e) { UI.toast(e.message, 'error'); }
    }));
    if (id) { const el = document.getElementById('nw-' + id); if (el) { el.classList.add('hl'); el.scrollIntoView({ block: 'start' }); } }
  }
  function newsDialog(n) {
    const id = n ? n.id : crypto.randomUUID(), keep = n ? [...(n.files || [])] : [], before = keep.map((f) => f.path);
    const keptHtml = () => keep.map((f, i) => `<span class="chip">${icon(f.type === 'pdf' ? 'file-text' : 'image', 'i16')}${esc(f.name)}<button type="button" class="icon-btn" data-nw-rm="${i}" aria-label="เอาไฟล์ ${esc(f.name)} ออก">${icon('x', 'i16')}</button></span>`).join(' ');
    const d = UI.dialog({ title: n ? 'แก้ไขข่าว' : 'ลงข่าวสารและประกาศ', submitLabel: n ? 'บันทึก' : 'ลงข่าว',
      body: `<div class="field"><label>หัวข้อ</label><input class="input" name="title" required maxlength="150" value="${esc(n ? n.title : '')}"></div>
        <div class="field"><label>เนื้อหา</label><textarea class="input" name="body" rows="7" maxlength="5000">${esc(n ? n.body : '')}</textarea></div>
        <fieldset class="nw-fs"><legend>ใครเห็นประกาศนี้</legend>
          <label class="nw-check"><input type="checkbox" name="aud_staff"${!n || n.aud_staff !== false ? ' checked' : ''}> ครูและบุคลากร (ทุกคน)</label>
          <label class="nw-check"><input type="checkbox" name="aud_members"${n && n.aud_members ? ' checked' : ''}> สมาชิกวิชาการ <span class="muted small" id="nw-mc"></span></label>
          <div class="muted small">เลือก "สมาชิกวิชาการ" โดยไม่ติ๊ก "ครูและบุคลากร" = เห็นเฉพาะสมาชิกวิชาการ (รายชื่ออยู่ที่แท็บ ผู้ลงข่าว / สมาชิกวิชาการ)</div>
          <div class="muted small">นักเรียน (เห็นเมื่อเข้า TK-Academic ด้วยรหัสนักเรียน)</div>${audHtml(n)}</fieldset>
        <label class="nw-check"><input type="checkbox" name="pinned"${n && n.pinned ? ' checked' : ''}> ปักหมุดไว้บนสุด</label>
        ${n ? '' : '<label class="nw-check"><input type="checkbox" name="notify" checked> ส่งแจ้งเตือนถึงทุกคนที่เลือก (ครู / สมาชิกวิชาการ / นักเรียนระดับที่เลือก)</label>'}
        <div class="field" style="margin-top:10px"><label>แนบรูป (JPG / PNG) หรือ PDF ได้ไม่เกิน 5 ไฟล์ · PDF ไม่เกิน 10 MB</label>
          <input class="input" type="file" name="files" multiple accept="image/*,application/pdf"><div id="nw-kept" style="margin-top:6px">${keptHtml()}</div>
          <div class="muted small">ไฟล์แนบเก็บใน Google Drive ของโรงเรียน เปิดดูได้เฉพาะคนที่เห็นประกาศนี้</div></div>`,
      onSubmit: async (v, form) => {
        const picked = [...form.querySelector('[name=files]').files];
        if (keep.length + picked.length > 5) { UI.toast('แนบได้ไม่เกิน 5 ไฟล์'); return false; }
        const bad = picked.find((f) => !(f.type === 'application/pdf' || /^image\//.test(f.type)) || (f.type === 'application/pdf' && f.size > 10 * 1048576));
        if (bad) { UI.toast(`ไฟล์ ${bad.name}: ต้องเป็นรูปหรือ PDF ไม่เกิน 10 MB`); return false; }
        const grades = [...form.querySelectorAll('.nw-g input:checked')].map((x) => Number(x.value));
        if (!v.aud_staff && !v.aud_members && !grades.length) { UI.toast('เลือกผู้เห็นประกาศอย่างน้อย 1 กลุ่ม'); return false; }
        const added = [];
        try {
        for (const f of picked) {
          const pdf = f.type === 'application/pdf', path = `${id}/${crypto.randomUUID().slice(0, 8)}-${Date.now().toString(36)}.${pdf ? 'pdf' : 'jpg'}`;
          const blob = pdf ? f : await UI.shrinkImage(f, 1600, 0.85);
          const { error } = await Store.sb.storage.from(BUCKET).upload(path, blob, { contentType: pdf ? 'application/pdf' : 'image/jpeg', upsert: false });
          if (error) throw new Error('อัปโหลด ' + f.name + ' ไม่สำเร็จ: ' + error.message);
          added.push({ path, name: f.name.slice(0, 120) });
        }
        await Store.rpc('acad_news_save', { p: { id, title: v.title, body: v.body || '', pinned: !!v.pinned, notify: !!v.notify, aud_staff: !!v.aud_staff, aud_members: !!v.aud_members, aud_grades: grades, files: keep.concat(added).map((f) => ({ path: f.path, name: f.name })) } });
        } catch (e) {   // nothing saved: take back the files this try uploaded (they count against the 60-a-day cap)
          if (added.length) {
            const { data: rm, error: rmErr } = await Store.sb.storage.from(BUCKET).remove(added.map((f) => f.path)).catch((x) => ({ error: x }));
            if (rmErr || (rm || []).length < added.length) console.warn('acad-news: uploaded files not removed', rmErr ? rmErr.message : `${(rm || []).length} of ${added.length}`);
          }
          throw e;
        }
        // files taken off the news: drop the bucket copy if one is still there (the Drive copy stays as the archive)
        const gone = before.filter((p) => !keep.some((f) => f.path === p));
        // shortcut: a file another editor uploaded (or one already moved to Drive) is not in the bucket for us = nothing removed, which is fine
        if (gone.length) Store.sb.storage.from(BUCKET).remove(gone).then(({ data: rm, error: rmErr }) => { if (rmErr) console.warn('acad-news: old files not removed', rmErr.message); else if ((rm || []).length < gone.length) console.info('acad-news: bucket copies removed', `${(rm || []).length} of ${gone.length}`); });
        added.forEach((f) => Store.driveSync(f.path, BUCKET));
        App.render();
      } });
    loadMembers().then((m) => { const el = d.form.querySelector('#nw-mc'); if (el) el.textContent = `(${m.length} คน)`; }, () => {});
    d.form.addEventListener('click', (e) => {
      const q = e.target.closest('[data-aud]');
      if (q) { const on = q.dataset.aud.split(','); d.form.querySelectorAll('.nw-g input').forEach((x) => { x.checked = on.includes(x.value); }); return; }
      const b = e.target.closest('[data-nw-rm]'); if (!b) return;
      keep.splice(Number(b.dataset.nwRm), 1); $('#nw-kept', d.form).innerHTML = keptHtml(); UI.refreshIcons();
    });
  }
  async function editorsPage() {
    newsOut('settings', '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    let staff, waitN = 0;
    try { editors = null; await loadEditors(); [staff, waitN] = await Promise.all([Store.rpc('sv_staff_list').then((x) => x || []), Store.rpc('acad_member_wait_count').catch(() => 0), loadMembers(true).catch(() => null)]); }
    catch (e) { return newsOut('settings', `<div class="card"><div class="card-body">${missing(e) ? NOT_READY_() : UI.empty('โหลดไม่สำเร็จ: ' + (e.message || ''), 'triangle-alert')}</div></div>`); }
    const name = new Map(staff.map((s) => [s.id, s.name || s.email]));
    newsOut('settings', `<div class="card"><div class="card-body"><h4 style="margin:0 0 6px">ผู้ลงข่าว / ปฏิทิน</h4>
      <div class="muted small" style="margin-bottom:8px">ผู้ดูแล TK-Academic ลงข่าวและกิจกรรมได้อยู่แล้ว · คนที่เพิ่มที่นี่ลงข่าว แก้ ลบ และเพิ่มกิจกรรมในปฏิทินได้</div>
      <div>${editors.map((e) => `<span class="chip">${esc(name.get(e.user_id) || 'บัญชีที่ถูกลบ')}<button type="button" class="icon-btn" data-ed-rm="${esc(e.user_id)}" aria-label="เอาสิทธิ์ออก">${icon('x', 'i16')}</button></span>`).join(' ') || '<span class="muted small">ยังไม่มี</span>'}</div>
      <div class="ed-find"><input class="input" type="search" id="ed-q" placeholder="พิมพ์ชื่อหรืออีเมลเพื่อค้นหา แล้วกด เพิ่ม" aria-label="ค้นหาครูเพื่อเพิ่มเป็นผู้ลงข่าว" autocomplete="off">
        <div id="ed-res" class="ed-res" aria-live="polite"></div></div>
    </div></div>${memberCard(staff, waitN)}`);
    bindMembers(staff);
    const set = async (u, on) => { try { await Store.rpc('acad_editor_set', { p_user: u, p_on: on }); UI.toast(on ? 'ให้สิทธิ์แล้ว' : 'เอาสิทธิ์ออกแล้ว', 'success'); editorsPage(); } catch (e) { UI.toast(e.message, 'error'); } };
    // search box instead of a 250-name select (owner, 13 Dec 2026: "เลือกยาก"); titles นาย / นาง / นางสาว ignored when matching
    const pool = staff.filter((s) => !editors.some((e) => e.user_id === s.id));
    const draw = () => {
      const t = norm($('#ed-q').value);
      const hit = t ? pool.filter((s) => norm(s.name).includes(t) || String(s.email || '').toLowerCase().includes(t)).slice(0, 12) : [];
      $('#ed-res').innerHTML = !t ? '' : hit.length ? hit.map((s) => `<div class="ed-row"><span><b>${esc(s.name || s.email)}</b><span class="muted small"> ${esc(s.email || '')}</span></span>
        <button type="button" class="btn primary sm" data-ed-add="${esc(s.id)}">${icon('plus', 'i16')}เพิ่ม</button></div>`).join('') : '<div class="muted small">ไม่พบชื่อนี้</div>';
      UI.refreshIcons();
    };
    $('#ed-q').addEventListener('input', draw);
    $('#ed-res').addEventListener('click', (e) => { const b = e.target.closest('[data-ed-add]'); if (b) { b.disabled = true; set(b.dataset.edAdd, true); } });
    document.querySelectorAll('[data-ed-rm]').forEach((b) => b.addEventListener('click', async () => {
      if (await UI.confirm(`เอาสิทธิ์ผู้ลงข่าว / ปฏิทินของ ${name.get(b.dataset.edRm) || 'บัญชีนี้'} ออก?`, { title: 'เอาสิทธิ์ออก?', ok: 'เอาออก' })) set(b.dataset.edRm, false);
    }));
  }

  /* ---------- สมาชิกวิชาการ (admins tick many, then save once) ---------- */
  function memberCard(staff, waitN) {
    if (!members) return `<div class="card" style="margin-top:12px"><div class="card-body">${NOT_READY_()}</div></div>`;
    const on = new Set(members.map((m) => m.user_id));
    const rows = staff.filter((s) => !['pending', 'parent', 'security'].includes(s.role)).sort((a, b) => (on.has(b.id) - on.has(a.id)) || String(a.name || a.email).localeCompare(String(b.name || b.email), 'th'));
    return `<div class="card" style="margin-top:12px"><div class="card-body"><h4 style="margin:0 0 6px">สมาชิกวิชาการ (${on.size} คน)</h4>
      <div class="muted small" style="margin-bottom:8px">ตอนลงข่าว ติ๊ก "สมาชิกวิชาการ" แล้วข่าวนั้นเห็นและแจ้งเตือนเฉพาะคนที่ติ๊กไว้ที่นี่ · ติ๊กหลายคนแล้วกดบันทึกครั้งเดียว</div>
      ${waitN ? `<div class="notice info" style="margin-bottom:8px">${icon('user-plus', 'i16')}<div>รอลงทะเบียน ${Number(waitN)} คน (จากรายชื่อกลุ่มบริหารวิชาการ) · เมื่อลงทะเบียนและได้รับอนุมัติ ระบบเพิ่มเป็นสมาชิกให้เอง ถ้าชื่อในบัญชีสะกดตรงกับรายชื่อ</div></div>` : ''}
      <div class="toolbar"><div class="field grow"><label for="mb-q">ค้นหา</label><input class="input" id="mb-q" type="search" placeholder="ชื่อหรืออีเมล" autocomplete="off"></div>
        <div class="field"><label for="mb-f">แสดง</label><select class="input" id="mb-f"><option value="">ทุกคน</option><option value="on">สมาชิก</option><option value="off">ไม่ใช่สมาชิก</option></select></div></div>
      <div class="bulk-bar" id="mb-bar" hidden><span id="mb-n"></span><button type="button" class="btn green" id="mb-save">${icon('save')}บันทึก</button><button type="button" class="btn ghost" id="mb-undo">ล้างที่เปลี่ยน</button></div>
      <div class="tbl-wrap"><table class="tbl" id="mb-t"><thead><tr><th>สมาชิก</th><th>ชื่อ</th></tr></thead><tbody>
      ${rows.map((s) => `<tr data-s="${esc(norm(s.name) + ' ' + String(s.email || '').toLowerCase())}"><td><label class="nw-check" style="margin:0"><input type="checkbox" data-mb="${esc(s.id)}" data-orig="${on.has(s.id) ? 1 : 0}"${on.has(s.id) ? ' checked' : ''} aria-label="สมาชิกวิชาการ ${esc(s.name || s.email)}"></label></td>
        <td><b>${esc(s.name || s.email)}</b><div class="muted small">${esc(s.email || '')}</div></td></tr>`).join('')}</tbody></table></div></div></div>`;
  }
  function bindMembers(staff) {
    const t = document.getElementById('mb-t'); if (!t) return;
    const boxes = () => [...t.querySelectorAll('[data-mb]')];
    const diff = () => boxes().filter((x) => x.checked !== (x.dataset.orig === '1'));
    const upd = () => { const d = diff(), add = d.filter((x) => x.checked).length; $('#mb-bar').hidden = !d.length; $('#mb-n').textContent = `เพิ่ม ${add} · เอาออก ${d.length - add} คน`; };
    const filt = () => { const q = norm($('#mb-q').value), f = $('#mb-f').value;
      UI.filterRows(t, (tr) => { const c = tr.querySelector('[data-mb]').checked; return !((!!q && !tr.dataset.s.includes(q)) || (f === 'on' && !c) || (f === 'off' && c)); }); };
    t.addEventListener('change', upd);
    $('#mb-q').addEventListener('input', filt); $('#mb-f').addEventListener('change', filt);
    $('#mb-undo').addEventListener('click', () => { boxes().forEach((x) => { x.checked = x.dataset.orig === '1'; }); upd(); });
    $('#mb-save').addEventListener('click', async (e) => {
      const d = diff(), add = d.filter((x) => x.checked).map((x) => x.dataset.mb), rm = d.filter((x) => !x.checked).map((x) => x.dataset.mb), b = e.currentTarget;
      if (!d.length) return;
      if (rm.length && !(await UI.confirm(`เอาออกจากสมาชิกวิชาการ ${rm.length} คน? คนที่เอาออกจะไม่เห็นข่าวที่ลงเฉพาะสมาชิกวิชาการ`, { title: 'บันทึกสมาชิกวิชาการ', ok: 'บันทึก', tone: 'warn' }))) return;
      b.disabled = true;
      try {
        await Store.rpc('acad_member_apply', { p_add: add, p_remove: rm });   // one transaction: all or nothing
        UI.toast(`บันทึกแล้ว · เพิ่ม ${add.length} เอาออก ${rm.length} คน`, 'success'); editorsPage();
      } catch (err) { UI.toast(err.message, 'error'); b.disabled = false; }
    });
  }

  /* ---------- ปฏิทิน ---------- */
  const calOut = (cur, html) => App.setPage('ปฏิทิน', `<div class="tabs"><a href="#/cal" class="${cur === 'cal' ? 'on' : ''}">ปฏิทิน</a>${CL.tab('#/cal?tab=history', cur === 'history')}</div><div style="margin-top:12px">${html}</div>`);
  let calEvents = [];
  async function calPage(q) {
    if (q.get('tab') === 'history') return calOut('history', CL.html('cal'));
    const ym = /^\d{4}-\d{2}$/.test(q.get('m') || '') ? q.get('m') : today().slice(0, 7), grid = monthGrid(ym);
    calOut('cal', '<div class="card"><div class="card-body">กำลังโหลด…</div></div>');
    try { await loadEditors(); calEvents = await loadEvents(ym + '-01', addDays(shiftMonth(ym, 1) + '-01', -1)); }
    catch (e) { return calOut('cal', `<div class="card"><div class="card-body">${missing(e) ? NOT_READY_() : UI.empty('โหลดไม่สำเร็จ: ' + (e.message || ''), 'triangle-alert')}</div></div>`); }
    const t = today(), chip = (e) => `<button type="button" class="nw-ev k-${esc(e.kind)}" data-ev="${esc(e.id)}" title="${esc(e.title)}">${esc(e.title)}</button>`;
    calOut('cal', `<div class="toolbar nw-bar"><div class="nw-month"><a class="btn secondary sm" href="#/cal?m=${shiftMonth(ym, -1)}" aria-label="เดือนก่อน">${icon('chevron-left', 'i16')}</a>
        <h3>${esc(monthTh(ym))}</h3><a class="btn secondary sm" href="#/cal?m=${shiftMonth(ym, 1)}" aria-label="เดือนถัดไป">${icon('chevron-right', 'i16')}</a>
        ${ym === t.slice(0, 7) ? '' : '<a class="btn ghost sm" href="#/cal">เดือนนี้</a>'}</div>
        ${canPost() ? `<button type="button" class="btn primary" id="ev-new">${icon('calendar-plus')}เพิ่มกิจกรรม</button>` : ''}</div>
      <div class="card"><div class="nw-cal" role="table" aria-label="ปฏิทิน ${esc(monthTh(ym))}">
        <div class="nw-wk" role="row">${['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'].map((d) => `<div role="columnheader">${d}</div>`).join('')}</div>
        ${grid.map((w) => `<div class="nw-wk" role="row">${w.map((d) => { const events = d ? onDay(calEvents, d) : []; return d ? `<div role="cell" class="nw-day${d === t ? ' today' : ''}"><span class="nw-dn">${Number(d.slice(8))}</span>${events.slice(0, 3).map(chip).join('')}${events.length > 3 ? `<span class="muted small">+${events.length - 3}</span>` : ''}</div>` : '<div role="cell" class="nw-day off"></div>'; }).join('')}</div>`).join('')}
      </div></div>
      <div class="nw-legend small">${Object.keys(KIND).map(kindBadge).join(' ')}</div>
      <div class="card" style="margin-top:12px"><div class="card-head"><h3>${icon('list')} กิจกรรมเดือนนี้ (${calEvents.length})</h3></div>
        ${calEvents.length ? `<div class="nw-evlist">${calEvents.map((e) => `<button type="button" class="nw-row" data-ev="${esc(e.id)}">${kindBadge(e.kind)}<b>${esc(e.title)}</b><span class="muted small">${esc(when(e))}${e.place ? ' · ' + esc(e.place) : ''}</span></button>`).join('')}</div>` : `<div class="card-body">${UI.empty('เดือนนี้ยังไม่มีกิจกรรม', 'calendar')}</div>`}</div>`);
    const nb = $('#ev-new'); if (nb) nb.addEventListener('click', () => eventDialog(null, ym === t.slice(0, 7) ? t : ym + '-01'));
    document.querySelectorAll('[data-ev]').forEach((b) => b.addEventListener('click', () => eventView(calEvents.find((e) => e.id === b.dataset.ev))));
  }
  function eventView(e) {
    if (!e) return;
    const d = UI.dialog({ title: e.title, cancelLabel: 'ปิด',
      body: `<div style="display:grid;gap:6px">${kindBadge(e.kind)}<div>${icon('calendar', 'i16')} ${esc(when(e))}</div>${e.place ? `<div>${icon('map-pin', 'i16')} ${esc(e.place)}</div>` : ''}
        ${e.detail ? `<div class="nw-body">${esc(e.detail)}</div>` : ''}<div class="muted small">ลงโดย ${esc(e.by_name || '')}</div>
        ${canPost() ? `<div class="nw-acts"><button type="button" class="btn secondary sm" data-ev-edit>${icon('pencil', 'i16')}แก้ไข</button><button type="button" class="btn ghost sm" data-ev-del>${icon('trash-2', 'i16')}ลบ</button></div>` : ''}</div>` });
    const ed = d.form.querySelector('[data-ev-edit]'), del = d.form.querySelector('[data-ev-del]');
    if (ed) ed.addEventListener('click', () => { d.form.querySelector('[data-close]').click(); eventDialog(e); });
    if (del) del.addEventListener('click', async () => {
      if (!(await UI.confirm(`ลบกิจกรรม "${e.title}"? ลบแล้วกู้คืนไม่ได้`, { title: 'ลบกิจกรรม?', tone: 'danger', ok: 'ลบกิจกรรม' }))) return;
      try { await Store.rpc('acad_event_delete', { p_id: e.id }); d.form.querySelector('[data-close]').click(); UI.toast('ลบกิจกรรมแล้ว', 'success'); App.render(); } catch (err) { UI.toast(err.message, 'error'); }
    });
  }
  function eventDialog(e, day) {
    const v0 = e || { start_date: day, end_date: day, kind: 'activity' };
    const d = UI.dialog({ title: e ? 'แก้ไขกิจกรรม' : 'เพิ่มกิจกรรมในปฏิทิน',
      body: `<div class="field"><label>ชื่อกิจกรรม</label><input class="input" name="title" required maxlength="150" value="${esc(v0.title || '')}"></div>
        <div class="form-grid"><div class="field"><label>วันเริ่ม</label><input class="input" type="date" name="start_date" required value="${esc(v0.start_date)}"></div>
          <div class="field"><label>วันสิ้นสุด</label><input class="input" type="date" name="end_date" required value="${esc(v0.end_date)}"></div>
          <div class="field"><label>เวลาเริ่ม (ไม่บังคับ)</label><input class="input" type="time" name="start_time" value="${esc((v0.start_time || '').slice(0, 5))}"></div>
          <div class="field"><label>เวลาสิ้นสุด (ไม่บังคับ)</label><input class="input" type="time" name="end_time" value="${esc((v0.end_time || '').slice(0, 5))}"></div>
          <div class="field"><label>ประเภท</label><select class="input" name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}"${v0.kind === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="field"><label>สถานที่ (ไม่บังคับ)</label><input class="input" name="place" maxlength="150" value="${esc(v0.place || '')}"></div></div>
        <div class="field"><label>รายละเอียด (ไม่บังคับ)</label><textarea class="input" name="detail" rows="4" maxlength="2000">${esc(v0.detail || '')}</textarea></div>
        <div class="notice info">${icon('bell', 'i16')}<div>ระบบแจ้งเตือนครูทุกคนให้เอง ก่อนเริ่ม 1 วัน และก่อนเริ่ม 1 ชั่วโมง · ไม่ใส่เวลาเริ่ม นับจาก 08:00 น.</div></div>`,
      onSubmit: async (v) => {
        if (v.end_date < v.start_date) { UI.toast('วันสิ้นสุดต้องไม่ก่อนวันเริ่ม'); return false; }
        await Store.rpc('acad_event_save', { p: { ...v, id: e ? e.id : null } });
        App.render();
      } });
    const s = d.form.querySelector('[name=start_date]'), en = d.form.querySelector('[name=end_date]');
    s.addEventListener('change', () => { if (!en.value || en.value < s.value) en.value = s.value; });
  }

  /* ---------- data for the home-page slider (js/home.js); null while the tables are not installed ---------- */
  async function homeData() {
    const t = today();
    try {
      const [news, events] = await Promise.all([loadNews(20), loadEvents(t, addDays(t, 30))]);
      const wk = Date.now() - 7 * 864e5;
      return { news, events, week: news.filter((n) => Date.parse(n.at) >= wk).length, pinned: news.filter((n) => n.pinned).length,
        soon: events.filter((e) => e.start_date <= addDays(t, 7)).length };
    } catch (e) { return missing(e) ? null : { news: [], events: [], week: 0, pinned: 0, soon: 0 }; }
  }

  window.News = { monthGrid, shiftMonth, monthTh, newsPage, calPage, homeData, when, audText, _test: { onDay, monthGrid, shiftMonth, monthTh, when, newsCard, norm, audText, gradesText } };
})();
