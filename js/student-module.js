/* TK-Academic · student module (14 Dec 2026). The student part of TK-Academic as ONE file that another site
   (TK Life, https://student69-debug.github.io/TK-Life/) can load and call, like Student Life's Parent.render.

   Contract with TK Life (see CLAUDE.md "Student module for TK Life" — never rename without telling TK Life):
   - files js/student-module.js + css/student-module.css (with ?v=), no other TK-Academic file needed
   - window.AcadStudent.render(el, { sb, newsId }) draws everything TK-Academic shows students into el
     sb = the Supabase client of the signed-in student (role parent); newsId = optional news to highlight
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
  };

  // computers open the LINE PC app (line://…); phones keep https (the LINE app takes it). Same rule as TK-Academic's own page.
  const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent || ''));
  const appHref = (u, phone) => { const m = !phone && /^https:\/\/line\.me\/(?:R\/)?(ti\/.+)$/.exec(u || ''); return m ? 'line://' + m[1] : u; };
  const okUrl = (u) => /^https:\/\/line\.me\/[A-Za-z0-9/_.~?=&%+-]+$/.test(u || '');   // only LINE links become buttons (the DB checks the same)

  /* ---------- files: news attachments live in Google Drive, read through the edge function acad-drive (same right check as RLS) ---------- */
  const urls = new Map();   // path → blob / signed URL, kept 50 minutes
  async function fileUrl(sb, path) {
    const c = urls.get(path);
    if (c && c.t > Date.now()) return c.u;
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
  function newsCard(n) {
    const files = Array.isArray(n.files) ? n.files : [], imgs = files.filter((f) => f.type !== 'pdf'), pdfs = files.filter((f) => f.type === 'pdf');
    return `<article class="acs-news${n.pinned ? ' acs-pin' : ''}" id="acs-n-${esc(n.id)}">
      <div class="acs-news-h">${n.pinned ? `<span class="acs-badge">${IC.pin}ประกาศสำคัญ</span>` : ''}<h4>${esc(n.title)}</h4></div>
      <div class="acs-muted">${esc(fmtDate(n.at))}${n.by_name ? ' · ' + esc(n.by_name) : ''}</div>
      ${n.body ? `<div class="acs-body">${esc(n.body)}</div>` : ''}
      ${imgs.length ? `<div class="acs-pics">${imgs.map((f) => `<button type="button" class="acs-pic" data-acs-view="${esc(f.path)}" aria-label="ดูรูป ${esc(f.name || '')}"><img data-acs-pic="${esc(f.path)}" alt="${esc(f.name || '')}" loading="lazy"></button>`).join('')}</div>` : ''}
      ${pdfs.length ? `<div class="acs-files">${pdfs.map((f) => `<button type="button" class="acs-btn acs-ghost" data-acs-file="${esc(f.path)}">${IC.file}<span>${esc(f.name || 'ไฟล์แนบ')}</span></button>`).join('')}</div>` : ''}
    </article>`;
  }
  const SECTIONS = [
    { id: 'news', async html(sb) {   // ข่าวสารและประกาศ: RLS gives a student only news for their own grade
      const { data, error } = await sb.from('acad_news').select('id,at,title,body,pinned,files,by_name')
        .order('pinned', { ascending: false }).order('at', { ascending: false }).limit(20);
      if (error || !data || !data.length) return '';
      return `<section class="acs-sec"><h3 class="acs-h">${IC.news}ข่าวสารและประกาศ</h3><div class="acs-list">${data.map(newsCard).join('')}</div></section>`;
    } },
    { id: 'line', async html(sb) {   // กลุ่ม LINE ห้องเรียน: ol_my_class answers only for role parent (own linked children)
      const { data, error } = await sb.rpc('ol_my_class');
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

  /* ---------- picture viewer (own overlay, closes with ✕ / Esc only) ---------- */
  function view(sb, path) {
    const ov = document.createElement('div');
    ov.className = 'acs-viewer';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'รูปประกอบข่าว');
    ov.innerHTML = `<button type="button" class="acs-close" aria-label="ปิด">${IC.x}</button><img alt="รูปประกอบข่าว">`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', key); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    ov.querySelector('.acs-close').addEventListener('click', close);
    document.addEventListener('keydown', key);
    document.body.appendChild(ov);
    ov.querySelector('.acs-close').focus();
    fileUrl(sb, path).then((u) => { ov.querySelector('img').src = u; }).catch(() => close());
  }
  function bind(el, sb) {
    if (el.__acsBound) return;   // one listener per element, even when render() is called again
    el.__acsBound = true;
    el.addEventListener('click', async (e) => {
      const c = e.target.closest('[data-acs-copy]'), f = e.target.closest('[data-acs-file]'), p = e.target.closest('[data-acs-view]');
      if (c) {
        const span = c.querySelector('span'), was = span.textContent;
        try { await navigator.clipboard.writeText(c.dataset.acsCopy); span.textContent = 'คัดลอกแล้ว'; } catch (err) { span.textContent = 'คัดลอกไม่ได้'; }
        setTimeout(() => { span.textContent = was; }, 1800);
      } else if (f) {
        const w = window.open('', '_blank');   // opened inside the click so pop-up blockers allow it
        if (w) w.document.write('<p style="font-family:sans-serif">กำลังเปิดไฟล์…</p>');
        try { const u = await fileUrl(el.__acsSb, f.dataset.acsFile); if (w) w.location.href = u; else location.href = u; }
        catch (err) { if (w) w.close(); }
      } else if (p) view(el.__acsSb, p.dataset.acsView);
    });
  }

  async function render(el, opts) {
    const sb = opts && opts.sb;
    if (!el || !sb) return { shown: 0 };
    const seq = (el.__acsSeq || 0) + 1;
    el.__acsSeq = seq; el.__acsSb = sb;
    const parts = await Promise.all(SECTIONS.map((s) => s.html(sb).catch(() => '')));
    if (el.__acsSeq !== seq) return { shown: 0 };   // a newer render() took over
    const html = parts.filter(Boolean);
    el.innerHTML = html.length ? `<div class="acs">${html.join('')}</div>` : '';   // nothing for this student = nothing drawn
    if (!html.length) return { shown: 0 };
    bind(el, sb);
    fillPics(el, sb);
    const hit = opts.newsId && el.querySelector('#acs-n-' + CSS.escape(String(opts.newsId)));
    if (hit) { hit.classList.add('acs-hl'); hit.scrollIntoView({ block: 'start' }); }
    return { shown: html.length };
  }

  window.AcadStudent = { render, version: 1, _test: { esc, newsCard, appHref, okUrl, sections: () => SECTIONS.map((s) => s.id) } };
})();
