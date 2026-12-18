/* TK-Academic · student module (14 Dec 2026). The student part of TK-Academic as ONE file that another site
   (TK Life, https://student69-debug.github.io/TK-Life/) can load and call, like Student Life's Parent.render.

   Contract with TK Life (see CLAUDE.md "Student module for TK Life" — never rename without telling TK Life):
   - files js/student-module.js + css/student-module.css (with ?v=), no other TK-Academic file needed
   - window.AcadStudent.render(el, { sb, newsId, shortcuts }) draws everything TK-Academic shows students into el
     sb = the Supabase client of the signed-in student (role parent); newsId = optional news to open;
     shortcuts: false = leave out the sections that are shortcuts (TK Life puts them in its own icon row)
   - window.AcadStudent.shortcuts(sb) → [{ id, label, svg, href }] (today: each class's LINE group, https://line.me only; ศูนย์สอบจำลอง → TK-Academic #/mx);
     a new shortcut = a new entry in SHORTCUTS below
   - every class starts with acs- ; nothing styles body / .btn / other global names
   - rights live in the database only (RLS on acad_news, function ol_my_class); nothing to show = el left empty
   - a new student feature = a new entry in SECTIONS below; TK Life shows it without any change on its side
   Every value from the database goes through esc(). */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const fmtDate = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + (d.getFullYear() + 543); };
  const SVG = (p) => `<svg class="acs-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const IC = {
    news: SVG('<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>'),
    chat: SVG('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/>'),
    copy: SVG('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'),
    file: SVG('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>'),
    pin: SVG('<path d="M12 17v5"/><path d="M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9A2 2 0 0 1 15 10.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>'),
    x: SVG('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    next: SVG('<path d="m9 18 6-6-6-6"/>'),
    exam: SVG('<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>'),
    book: SVG('<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>'),
  };

  // computers open the LINE PC app (line://…); phones keep https (the LINE app takes it). Same rule as TK-Academic's own page.
  const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent || ''));
  const appHref = (u, phone) => { const m = !phone && /^https:\/\/line\.me\/(?:R\/)?(ti\/.+)$/.exec(u || ''); return m ? 'line://' + m[1] : u; };
  const okUrl = (u) => /^https:\/\/line\.me\/[A-Za-z0-9/_.~?=&%+-]+$/.test(u || '');   // only LINE links become buttons (the DB checks the same)

  /* ---------- files: news attachments live in Google Drive, read through the edge function acad-drive (same right check as RLS) ---------- */
  const urls = new Map(), waits = new Map();   // path → blob / signed URL, kept 50 minutes; downloads under way
  function fileUrl(sb, path) {
    const c = urls.get(path);
    if (c && c.t > Date.now()) return Promise.resolve(c.u);
    // one download per file at a time: the slider and the reader asking together share it
    if (!waits.has(path)) waits.set(path, fetchUrl(sb, path, c).finally(() => waits.delete(path)));
    return waits.get(path);
  }
  // render() and shortcuts() run together in TK Life: the same read is shared for a few seconds instead of sent twice
  const memo = new Map();
  function readOnce(sb, fn) {
    const m = memo.get(fn);
    if (m && m.sb === sb && Date.now() - m.t < 5000) return m.p;
    const p = sb.rpc(fn);
    memo.set(fn, { sb, t: Date.now(), p });
    return p;
  }
  async function fetchUrl(sb, path, c) {
    let u = null;
    try {
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch(sb.supabaseUrl + '/functions/v1/acad-drive', { method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: sb.supabaseKey, Authorization: 'Bearer ' + (session ? session.access_token : '') },
        body: JSON.stringify({ action: 'get', bucket: 'acad-news', path }) });
      if (res.ok) u = URL.createObjectURL(await res.blob());
    } catch (e) { /* falls back to a signed link below */ }
    if (!u) { const { data } = await sb.storage.from('acad-news').createSignedUrl(path, 3600); u = data && data.signedUrl; }
    if (!u) throw new Error('เปิดไฟล์ไม่สำเร็จ');
    if (c && /^blob:/.test(c.u)) URL.revokeObjectURL(c.u);   // replaced after 50 min: free the old copy
    urls.set(path, { u, t: Date.now() + 50 * 6e4 });
    return u;
  }
  async function fillPics(root, sb) {
    const todo = [...root.querySelectorAll('img[data-acs-pic]')];
    await Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => {
      for (let img; (img = todo.shift());) { try { img.src = await fileUrl(sb, img.dataset.acsPic); } catch (e) { img.closest('.acs-pic').hidden = true; } }
    }));
  }

  /* ---------- sections: each returns '' when there is nothing for this student ---------- */
  const pics = (n) => (Array.isArray(n.files) ? n.files : []).filter((f) => f && f.path && f.type !== 'pdf');
  const pdfs = (n) => (Array.isArray(n.files) ? n.files : []).filter((f) => f && f.path && f.type === 'pdf');
  const byLine = (n) => esc(fmtDate(n.at)) + (n.by_name ? ' · ' + esc(n.by_name) : '');
  // ข่าวสารและประกาศ as a slider (TK Life, 14 Dec 2026): newest 5, pinned first; pictures load only for the slide on screen
  const slide = (n, k) => { const pic = pics(n)[0];
    return `<article class="acs-slide" id="acs-n-${esc(n.id)}" data-acs-i="${k}" aria-roledescription="slide"><div class="acs-st">
      <span class="acs-pill">${n.pinned ? IC.pin + 'ประกาศสำคัญ' : IC.news + 'ข่าวสารและประกาศ'} · ฝ่ายวิชาการ</span>
      <h3 class="acs-stitle">${esc(n.title)}</h3><p class="acs-ssub">${byLine(n)}</p>
      <button type="button" class="acs-btn acs-main" data-acs-read="${esc(n.id)}">${IC.book}<span>อ่านข่าวนี้</span></button></div>
      ${pic ? `<div class="acs-sbg"><img data-acs-lazy="${esc(pic.path)}" alt=""></div>` : ''}</article>`; };
  const sliderHtml = (list) => `<section class="acs-sec acs-hs${list.length < 2 ? ' acs-one' : ''}" aria-roledescription="carousel" aria-label="ข่าวสารและประกาศ ฝ่ายวิชาการ">
    <div class="acs-track">${list.map(slide).join('')}</div><div class="acs-dots"></div>
    <button type="button" class="acs-next" aria-label="ข่าวถัดไป">${IC.next}</button></section>`;
  /* ศูนย์สอบจำลอง: register / confirm (2 days before … the day before) / cancel; results + certificate once published.
     Every rule is checked again in the database (mx_register, mx_reg_action). */
  const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
  const timeLine = (x) => esc(fmtDate(x.date)) + ' · ' + esc(x.s) + '–' + esc(x.e) + ' น. · ' + esc(x.place);
  function mxMine(x, today) {
    const left = dayDiff(x.date, today), past = left <= 0;
    let st, acts = '';
    if (x.results) {
      st = x.attended ? `<span class="acs-tag acs-ok">มาสอบ</span>${x.score != null ? `<span class="acs-score">คะแนน <b>${esc(x.score)}</b>${x.full != null ? ' / ' + esc(x.full) : ''}</span>` : ''}` : '<span class="acs-tag">ไม่ได้เข้าสอบ</span>';
      if (x.attended) acts = `<button type="button" class="acs-btn acs-ghost" data-acs-mx="cert" data-id="${esc(x.id)}">${IC.file}<span>พิมพ์เกียรติบัตร</span></button>`;
    } else if (past) st = '<span class="acs-tag">รอประกาศผล</span>';
    else {
      st = x.status === 'confirmed' ? '<span class="acs-tag acs-ok">ยืนยันสิทธิ์แล้ว</span>' : '<span class="acs-tag acs-warn">ยังไม่ยืนยันสิทธิ์</span>';
      if (x.status !== 'confirmed') acts += left <= 2 ? `<button type="button" class="acs-btn acs-green" data-acs-mx="confirm" data-id="${esc(x.id)}"><span>ยืนยันสิทธิ์เข้าสอบ</span></button>`
        : `<span class="acs-muted">กดยืนยันสิทธิ์ได้ตั้งแต่ 2 วันก่อนสอบ</span>`;
      acts += `<button type="button" class="acs-btn acs-ghost" data-acs-mx="cancel" data-id="${esc(x.id)}"><span>ยกเลิกการสมัคร</span></button>`;
    }
    return `<div class="acs-room"><div class="acs-room-h"><b>${esc(x.subject)}</b><span class="acs-muted">${esc(x.title)}</span></div>
      <div class="acs-muted">${timeLine(x)}</div><div class="acs-acts">${st}</div>${acts ? `<div class="acs-acts">${acts}</div>` : ''}</div>`;
  }
  function mxOpen(r, k, mine) {
    const done = mine.some((m) => m.round === r.id), full = r.taken >= r.seats, pct = Math.min(100, Math.round(r.taken * 100 / r.seats));
    return `<div class="acs-room"><div class="acs-room-h"><b>${esc(r.subject)}</b><span class="acs-muted">${esc(r.title)}</span></div>
      <div class="acs-muted">${timeLine(r)}</div>${r.note ? `<div class="acs-muted">${esc(r.note)}</div>` : ''}
      <div class="acs-seat"><span>สมัครแล้ว ${esc(r.taken)}/${esc(r.seats)}</span><span>${full ? 'เต็ม' : 'ว่าง ' + esc(r.seats - r.taken) + ' ที่นั่ง'}</span></div>
      <div class="acs-bar"><span style="width:${pct}%"></span></div>
      <div class="acs-acts">${done ? '<span class="acs-tag acs-ok">คุณสมัครรอบนี้แล้ว</span>' : full ? '<span class="acs-tag">ที่นั่งเต็ม</span>'
        : `<button type="button" class="acs-btn acs-green" data-acs-mx="reg" data-id="${esc(r.id)}" data-sid="${esc(k.sid)}"><span>สมัครรอบนี้</span></button>`}</div></div>`;
  }
  const mxKids = (data) => (data && Array.isArray(data.kids) ? data.kids : []).filter((k) => (k.rounds || []).length || (k.mine || []).length || Number(k.g) >= 4);
  const mxHtml = (data, kids) => `<section class="acs-sec acs-mx" id="acs-mx"><h3 class="acs-h">${IC.exam}ศูนย์สอบจำลอง</h3>
    ${data.intro ? `<details class="acs-room"><summary>รายละเอียดโครงการ</summary><div class="acs-body">${esc(data.intro)}</div></details>` : ''}
    <div class="acs-msg" role="status" aria-live="polite"></div>
    ${kids.map((k) => `${kids.length > 1 ? `<div class="acs-muted"><b>${esc(k.name)}</b> ม.${esc(k.g)}/${esc(k.r)}</div>` : ''}
      ${(k.mine || []).length ? `<div class="acs-sub">การสมัครของฉัน</div>${k.mine.map((x) => mxMine(x, data.today)).join('')}` : ''}
      ${(k.rounds || []).length ? `<div class="acs-sub">รอบที่เปิดรับสมัคร</div>${k.rounds.map((r) => mxOpen(r, k, k.mine || [])).join('')}` : '<div class="acs-room acs-off"><div class="acs-muted">ยังไม่มีรอบที่เปิดรับสมัคร ติดตามประกาศจากฝ่ายวิชาการ เมื่อเปิดรับสมัครจะขึ้นที่นี่</div></div>'}`).join('')}</section>`;
  // certificate: drawn in a new window from the data on screen and printed there (the host page is never printed)
  // TK-Academic's own address, from this file's URL (TK Life loads it from there): the icon opens the student page at #/mx
  const BASE = (() => { try { return new URL('../', document.currentScript.src).href; } catch (e) { return 'https://student69-debug.github.io/THK-Academic/'; } })();
  const LOGO = (() => { try { return new URL('../img/school.png?v=20261218f', document.currentScript.src).href; } catch (e) { return ''; } })();
  function certificate(data, regId) {
    let k, x;
    (data.kids || []).forEach((kk) => (kk.mine || []).forEach((m) => { if (m.id === regId) { k = kk; x = m; } }));
    if (!x || !x.results || !x.attended) return false;
    const w = window.open('', '_blank');
    if (!w) return null;   // blocked: the caller says so
    w.opener = null;
    w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>เกียรติบัตร · ${esc(x.subject)} · TK-Academic</title>
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap">
      <style>@page{size:A4 landscape;margin:0}body{margin:0;font-family:"Sarabun",sans-serif;color:#1e2733}
      .c{box-sizing:border-box;width:297mm;height:209mm;padding:18mm 22mm;border:6mm solid #2c5a86;outline:1.5mm solid #e07a5f;outline-offset:-10mm;text-align:center;display:flex;flex-direction:column;justify-content:center;gap:5mm}
      img{width:28mm;margin:0 auto}h1{margin:0;font-size:30pt;color:#2c5a86}.n{font-size:${String(k.name).length > 40 ? 18 : 26}pt;font-weight:700;overflow-wrap:anywhere}p{margin:0;font-size:${String(x.title).length > 60 ? 13 : 16}pt;line-height:1.5;overflow-wrap:anywhere}.c{overflow:hidden}</style></head>
      <body><div class="c">${LOGO ? `<img src="${esc(LOGO)}" alt="">` : ''}<p>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม · กลุ่มบริหารวิชาการ</p><h1>เกียรติบัตร</h1>
      <p>ให้ไว้เพื่อแสดงว่า</p><div class="n">${esc(k.name)}</div><p>นักเรียนชั้นมัธยมศึกษาปีที่ ${esc(k.g)}/${esc(k.r)}</p>
      <p>ได้เข้าร่วมกิจกรรมศูนย์สอบจำลอง (Mock Exam Center) วิชา ${esc(x.subject)} ${esc(x.title)}</p>
      <p>เมื่อวันที่ ${esc(fmtDate(x.date))} ณ ${esc(x.place)}</p></div>
      <script>window.onload=function(){(document.fonts?document.fonts.ready:Promise.resolve()).then(function(){setTimeout(function(){window.print()},200)})}<\/script></body></html>`);
    w.document.close();
    return true;
  }
  const SECTIONS = [
    { id: 'news', async html(sb, st) {   // RLS gives a student only news for their own grade
      const { data, error } = await sb.from('acad_news').select('id,at,title,body,pinned,files,by_name')
        .order('pinned', { ascending: false }).order('at', { ascending: false }).limit(20);
      if (error || !data || !data.length) return '';
      st.news = data;
      return sliderHtml(data.slice(0, 5));
    } },
    { id: 'mx', shortcut: true, async html(sb, st) {   // TK Life shows it as an icon (SHORTCUTS) instead   // ศูนย์สอบจำลอง: mx_student_view answers only for role parent (own linked children)
      const { data, error } = await readOnce(sb, 'mx_student_view');
      if (error || !data || !Array.isArray(data.kids)) return '';
      // ม.4–ม.6 always see the card (it says when nothing is open); other grades only when a round is open for them or they registered
      const kids = mxKids(data);
      if (!kids.length) return '';
      st.mx = data;
      return mxHtml(data, kids);
    } },
    { id: 'line', shortcut: true, async html(sb) {   // กลุ่ม LINE ห้องเรียน: ol_my_class answers only for role parent (own linked children)
      const { data, error } = await readOnce(sb, 'ol_my_class');
      if (error || !Array.isArray(data) || !data.length) return '';
      const phone = isPhone();
      return `<section class="acs-sec"><h3 class="acs-h">${IC.chat}กลุ่ม LINE ห้องเรียน</h3>${data.map((x) => {
        const url = okUrl(x.url) ? x.url : '', href = url && appHref(url, phone);
        return `<div class="acs-room${url ? '' : ' acs-off'}"><div class="acs-room-h"><b>ม.${esc(x.g)}/${esc(x.r)}</b>${data.length > 1 ? `<span class="acs-muted">${esc(x.name)}</span>` : ''}</div>
          ${url ? `<div class="acs-acts"><a class="acs-btn acs-green" href="${esc(href)}"${href === url ? ' target="_blank" rel="noopener noreferrer"' : ''}>${IC.chat}<span>เข้ากลุ่ม LINE ห้องเรียน</span></a>
            <button type="button" class="acs-btn acs-ghost" data-acs-copy="${esc(url)}">${IC.copy}<span>คัดลอกลิงก์</span></button></div>`
            : '<div class="acs-muted">ครูที่ปรึกษายังไม่ได้ใส่ลิงก์กลุ่ม LINE ของห้อง ลองเข้ามาดูใหม่ภายหลัง</div>'}</div>`;
      }).join('')}</section>`;
    } },
  ];

  /* ---------- shortcuts for TK Life's icon row: [{ id, label, svg, href }]; plain values, TK Life escapes / places them ---------- */
  const SHORTCUTS = [
    async (sb) => {   // one per class whose LINE link is set (https://line.me only; computers get line://)
      const { data, error } = await readOnce(sb, 'ol_my_class');
      if (error || !Array.isArray(data)) return [];
      const ok = data.filter((x) => okUrl(x.url)), phone = isPhone();
      return ok.map((x) => ({ id: `line-${x.g}-${x.r}`, label: 'กลุ่ม LINE ห้องเรียน' + (ok.length > 1 ? ` ม.${x.g}/${x.r}` : ''), svg: IC.chat, href: appHref(x.url, phone) }));
    },
  ];
  SHORTCUTS.push(async (sb) => {   // ศูนย์สอบจำลอง: ม.4–ม.6, or anyone with an open round / a registration
    const { data, error } = await readOnce(sb, 'mx_student_view');
    if (error || !mxKids(data).length) return [];
    // count only rounds the student can still register for (not full, not already registered)
    const open = mxKids(data).reduce((n, k) => n + (k.rounds || []).filter((r) => r.taken < r.seats && !(k.mine || []).some((m) => m.round === r.id)).length, 0);
    return [{ id: 'mx', label: 'ศูนย์สอบจำลอง' + (open ? ` (${open})` : ''), svg: IC.exam, href: BASE + '#/mx' }];
  });
  async function shortcuts(sb) {
    if (!sb) return [];
    const all = await Promise.all(SHORTCUTS.map((f) => f(sb).catch(() => [])));
    return [].concat(...all);
  }

  /* ---------- slider: dots / › / swipe; turns every 7 s unless pointed at, touched, tab hidden, or less motion asked for ---------- */
  function carousel(root, sb) {
    const all = [...root.querySelectorAll('.acs-slide')], dots = root.querySelector('.acs-dots');
    let i = 0, hold = false;
    const show = (n) => {
      i = (n + all.length) % all.length;
      all.forEach((el, k) => { el.classList.toggle('acs-on', k === i); el.setAttribute('aria-label', `${k + 1} จาก ${all.length}`); el.inert = k !== i; });
      all[i].querySelectorAll('img[data-acs-lazy]').forEach((im) => { const p = im.dataset.acsLazy; im.removeAttribute('data-acs-lazy');
        fileUrl(sb, p).then((u) => { im.src = u; }, () => im.closest('.acs-sbg').remove()); });
      // toggle the existing dots (re-drawing them would drop the keyboard focus)
      [...dots.children].forEach((d, k) => { d.classList.toggle('acs-on', k === i); if (k === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    };
    dots.innerHTML = all.map((_, k) => `<button type="button" class="acs-dot" aria-label="ข่าวที่ ${k + 1}"></button>`).join('');
    dots.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show([...dots.children].indexOf(b)); });
    root.querySelector('.acs-next').addEventListener('click', () => show(i + 1));
    ['mouseenter', 'focusin'].forEach((ev) => root.addEventListener(ev, () => { hold = true; }));
    ['mouseleave', 'focusout'].forEach((ev) => root.addEventListener(ev, () => { hold = false; }));
    let x0 = null;
    root.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; hold = true; }, { passive: true });
    root.addEventListener('touchcancel', () => { x0 = null; hold = false; }, { passive: true });
    root.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - (x0 == null ? 0 : x0); if (Math.abs(dx) > 40) show(i + (dx < 0 ? 1 : -1)); x0 = null; hold = false; }, { passive: true });
    show(0);
    root.__acsShow = (id) => { const k = all.findIndex((el) => el.id === 'acs-n-' + id); if (k >= 0) show(k); };
    if (all.length < 2 || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const t = setInterval(() => { if (!root.isConnected) return clearInterval(t); if (!hold && !document.hidden) show(i + 1); }, 7000);
  }

  /* ---------- overlays (own, close with ✕ / Esc only): picture viewer and full news ---------- */
  function overlay(cls, label, inner) {
    const ov = document.createElement('div'), back = document.activeElement;
    ov.className = 'acs-ov ' + cls;
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', label);
    ov.innerHTML = `<button type="button" class="acs-close" aria-label="ปิด">${IC.x}</button>${inner}`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', key); if (back && back.focus) back.focus(); };
    const key = (e) => {
      if (ov !== [...document.querySelectorAll('.acs-ov')].pop()) return;   // only the top overlay answers
      if (e.key === 'Escape') return close();
      if (e.key !== 'Tab') return;   // keep Tab inside the overlay
      const f = [...ov.querySelectorAll('button,a[href],[tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.getClientRects().length);   // fixed elements (the ✕) have no offsetParent
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1], inside = ov.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
    };
    ov.__acsClose = close;
    ov.querySelector('.acs-close').addEventListener('click', close);
    document.addEventListener('keydown', key);
    document.body.appendChild(ov);
    ov.querySelector('.acs-close').focus();
    return { ov, close };
  }
  function view(sb, path) {
    const { ov, close } = overlay('acs-viewer', 'รูปประกอบข่าว', '<img alt="รูปประกอบข่าว">');
    fileUrl(sb, path).then((u) => { ov.querySelector('img').src = u; }).catch(() => close());
  }
  function read(sb, n) {
    document.querySelectorAll('.acs-ov').forEach((o) => o.__acsClose && o.__acsClose());   // another news from a notification replaces the open one
    const ps = pics(n), fs = pdfs(n);
    const { ov } = overlay('acs-reader', n.title || 'ข่าวสารและประกาศ', `<div class="acs acs-rd">
      <span class="acs-pill">${n.pinned ? IC.pin + 'ประกาศสำคัญ' : IC.news + 'ข่าวสารและประกาศ'} · ฝ่ายวิชาการ</span>
      <h3 class="acs-rtitle">${esc(n.title)}</h3><div class="acs-muted">${byLine(n)}</div>
      ${n.body ? `<div class="acs-body">${esc(n.body)}</div>` : ''}
      ${ps.length ? `<div class="acs-pics">${ps.map((f) => `<button type="button" class="acs-pic" data-acs-view="${esc(f.path)}" aria-label="ดูรูป ${esc(f.name || '')}"><img data-acs-pic="${esc(f.path)}" alt="${esc(f.name || 'รูปประกอบข่าว')}"></button>`).join('')}</div>` : ''}
      ${fs.length ? `<div class="acs-files">${fs.map((f) => `<button type="button" class="acs-btn acs-ghost" data-acs-file="${esc(f.path)}">${IC.file}<span>${esc(f.name || 'ไฟล์ PDF')}</span></button>`).join('')}</div>` : ''}</div>`);
    ov.__acsSb = sb; bind(ov);
    fillPics(ov, sb);
  }
  async function mxAct(el, b) {
    const what = b.dataset.acsMx, id = b.dataset.id, msg = el.querySelector('.acs-msg');
    if (what === 'cert') { if (certificate(el.__acsMx || {}, id) === null && msg) msg.textContent = 'เบราว์เซอร์กันหน้าต่างใหม่ไว้ อนุญาตป๊อปอัปของเว็บนี้แล้วกด "พิมพ์เกียรติบัตร" อีกครั้ง'; return; }
    if (what === 'cancel' && b.dataset.sure !== '1') {   // tap twice (no browser pop-up inside another site)
      b.dataset.sure = '1'; b.querySelector('span').textContent = 'แตะอีกครั้งเพื่อยกเลิกการสมัคร';
      setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.querySelector('span').textContent = 'ยกเลิกการสมัคร'; } }, 4000);
      return;
    }
    b.disabled = true;
    const sb = el.__acsSb;
    const { error } = what === 'reg' ? await sb.rpc('mx_register', { p_round: id, p_student: b.dataset.sid })
      : await sb.rpc('mx_reg_action', { p_reg: id, p_action: what });
    if (error) { b.disabled = false; if (msg) msg.textContent = error.message || 'ทำรายการไม่สำเร็จ'; return; }
    memo.clear();   // the next draw must read the new registration
    await render(el, Object.assign({}, el.__acsOpts, { newsId: null }));
    const m2 = el.querySelector('.acs-msg');
    if (m2) m2.textContent = what === 'reg' ? 'สมัครแล้ว อย่าลืมกดยืนยันสิทธิ์ 1–2 วันก่อนสอบ' : what === 'confirm' ? 'ยืนยันสิทธิ์เข้าสอบแล้ว' : 'ยกเลิกการสมัครแล้ว';
  }
  function bind(el) {
    if (el.__acsBound) return;   // one listener per element, even when render() is called again
    el.__acsBound = true;
    el.addEventListener('click', async (e) => {
      const mx = e.target.closest('[data-acs-mx]');
      if (mx) return mxAct(el, mx);
      const c = e.target.closest('[data-acs-copy]'), f = e.target.closest('[data-acs-file]'), p = e.target.closest('[data-acs-view]'), r = e.target.closest('[data-acs-read]');
      if (r) { const n = (el.__acsNews || []).find((x) => String(x.id) === r.dataset.acsRead); if (n) read(el.__acsSb, n); }
      else if (c) {
        const span = c.querySelector('span'), was = span.textContent;
        try { await navigator.clipboard.writeText(c.dataset.acsCopy); span.textContent = 'คัดลอกแล้ว'; } catch (err) { span.textContent = 'คัดลอกไม่ได้'; }
        setTimeout(() => { span.textContent = was; }, 1800);
      } else if (f) {
        const w = window.open('', '_blank');   // opened inside the click so pop-up blockers allow it
        if (w) { w.opener = null; w.document.write('<p style="font-family:sans-serif">กำลังเปิดไฟล์…</p>'); }
        try { const u = await fileUrl(el.__acsSb, f.dataset.acsFile); if (w) w.location.href = u; else location.href = u; }
        catch (err) { if (w) w.close(); }
      } else if (p) view(el.__acsSb, p.dataset.acsView);
    });
  }

  async function render(el, opts) {
    const sb = opts && opts.sb;
    if (!el || !sb) return { shown: 0 };
    const seq = (el.__acsSeq || 0) + 1, st = {};
    el.__acsSeq = seq; el.__acsSb = sb; el.__acsOpts = opts;
    const list = SECTIONS.filter((s) => !(opts.shortcuts === false && s.shortcut));
    const parts = await Promise.all(list.map((s) => s.html(sb, st).catch(() => '')));
    if (el.__acsSeq !== seq) return { shown: 0 };   // a newer render() took over
    const html = parts.filter(Boolean);
    el.innerHTML = html.length ? `<div class="acs">${html.join('')}</div>` : '';   // nothing for this student = nothing drawn
    if (!html.length) return { shown: 0 };
    el.__acsNews = st.news || []; el.__acsMx = st.mx || null;
    bind(el);
    const hs = el.querySelector('.acs-hs');
    if (hs) carousel(hs, sb);
    let n = opts.newsId && el.__acsNews.find((x) => String(x.id) === String(opts.newsId));
    if (opts.newsId && !n) {   // older than the newest 20: ask for that one news (RLS still decides)
      try { const { data } = await sb.from('acad_news').select('id,at,title,body,pinned,files,by_name').eq('id', String(opts.newsId)).maybeSingle(); n = data || null; } catch (e) { n = null; }
      if (el.__acsSeq !== seq) return { shown: html.length };
    }
    if (n) { if (hs && hs.__acsShow) hs.__acsShow(n.id); read(sb, n); }   // from a notification: open that news
    return { shown: html.length };
  }

  window.AcadStudent = { render, shortcuts, version: 2, _test: { esc, sliderHtml, appHref, okUrl, mxHtml, mxMine, mxKids, sections: () => SECTIONS.map((s) => s.id) } };
})();
